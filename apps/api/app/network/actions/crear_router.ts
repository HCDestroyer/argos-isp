import { DomainAction, type Transaccion } from '#shared/domain_action'
import { cifrarOpcional } from '#shared/cifrado'
import { verRouter, type RouterVista } from '#network/consultas/routers'
import type { ControlVelocidad } from '#network/velocidad'
import { vincularExterno, type IdExterno } from '#core/ids_externos'
import { exigirEmpresaActiva } from '#core/empresas'
import { exigirRouterUnico } from '#network/routers_duplicados'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { ValidacionFallida } from '#shared/errores'
import { motivoSecretoRadiusInvalido } from '#network/secreto_radius'
import { X509Certificate } from 'node:crypto'
import { MENSAJE_PROPOSITO } from '#network/diagnostico_routeros'
import { MENSAJE_NAS_IP_REQUERIDA } from '#network/validators'
import { errorDestinoRouter } from '#network/routeros/router'

/**
 * La `api_ca` debe ser el certificado de una CA (`basicConstraints CA:TRUE`): pegar el del servicio
 * (`argosisp-api`) hace fallar la verificación con `unsuitable certificate purpose` (caso real del PM).
 * 422 en `api_ca` con lo que hay que revisar.
 */
export function exigirCaValida(pem: string | null | undefined) {
    if (!pem) return
    let esCa: boolean
    try {
        esCa = new X509Certificate(pem).ca
    } catch {
        throw new ValidacionFallida([
            {
                field: 'api_ca',
                rule: 'pem',
                message: 'No es un certificado PEM válido (-----BEGIN CERTIFICATE-----)',
            },
        ])
    }
    if (!esCa) throw new ValidacionFallida([{ field: 'api_ca', rule: 'ca', message: MENSAJE_PROPOSITO }])
}

/**
 * 422 si la URL REST del router (`api_url`, o `host` sin ella) apunta al propio servidor o a enlace local
 * (`errorDestinoRouter`, auditoría de seguridad dic-2026). El campo del error es el que decide la URL.
 */
export function exigirDestinoRouter(router: { host: string; api_url: string | null }) {
    const error = errorDestinoRouter(router)
    if (!error) return
    throw new ValidacionFallida([
        { field: router.api_url ? 'api_url' : 'host', rule: 'destino_seguro', message: error },
    ])
}

/** 422 en `zona_id` si la zona no existe. */
export async function exigirZona(trx: TransactionClientContract, zonaId: number | null | undefined) {
    if (!zonaId) return
    const zona = await trx.from('core.zonas').where('id', zonaId).select('id').first()
    if (!zona) {
        throw new ValidacionFallida([
            { field: 'zona_id', rule: 'existe', message: `La zona ${zonaId} no existe` },
        ])
    }
}

export interface DatosRouter {
    nombre?: string
    host?: string
    api_usuario?: string | null
    api_password?: string | null
    radius_secret?: string | null
    /** null o ausente solo en un router sin RADIUS (`modo_seguridad = 'api'`) */
    nas_ip?: string | null
    modo_seguridad?: 'radius' | 'api'
    /**
     * Tipo de conexión de los servicios del router (`pppoe` por defecto; `contratos/tipo-conexion-router.md`).
     * En la edición solo si ningún servicio cambia; si no, `routers.cambiar_tipo_conexion`.
     */
    tipo_conexion?: 'pppoe' | 'ip_estatica' | 'dhcp_fija'
    /** `ip` (por defecto) o `codigo` (exige la API; `contratos/corte-identificacion.md`) */
    corte_identificacion?: 'ip' | 'codigo'
    /** «No usar IPv6 en este router» (decisión del PM, 17 dic): apaga los avisos de IPv6 del direccionamiento */
    ipv6_desactivado?: boolean
    /**
     * RADIUS-9 (auditoría dic-2026): sus clientes pueden autorizarse también desde otro NAS registrado
     * (varios concentradores que comparten clientes). Por defecto false: solo desde este router.
     */
    permitir_otros_nas?: boolean
    capacidad_bajada_kbps?: number | null
    capacidad_subida_kbps?: number | null
    api_url?: string | null
    api_tls_verificar?: boolean
    api_ca?: string | null
    dhcp_servidor?: string | null
    interfaz_clientes?: string | null
    /** empresa sugerida para los servicios nuevos del router (multiempresa) */
    empresa_sugerida_id?: number | null
    /** zona del router (opcional) */
    zona_id?: number | null
    /** ubicación `"lat,lng"` (Iris 0.3.1), en `network.routers.coordenadas`; null la quita */
    coordenadas?: string | null
    activo?: boolean
}

export interface EntradaCrearRouter extends DatosRouter {
    /** en el alta; después solo con `CambiarControlVelocidad` */
    control_velocidad?: ControlVelocidad
    /** id en un sistema de origen (importador); 409 `externo_duplicado` si ya está vinculado */
    externo?: IdExterno
    nombre: string
    host: string
}

/** `"lat, lng"` → `"lat,lng"` (sin espacio), tal como sale en la API. El validador ya revisó el rango. */
export function normalizarCoordenadas(coordenadas: string | null): string | null {
    return coordenadas === null ? null : coordenadas.replace(/\s+/g, '')
}

/** Nunca se guarda una credencial vacía cifrada. */
const CREDENCIALES = new Set(['api_password', 'radius_secret'])

/**
 * Columnas a escribir: `api_password` y `radius_secret` se cifran (formato v1, `AAA_PPP_KEY`). Una
 * credencial vacía (`""`, si llega sin pasar por el bodyparser) no se escribe.
 */
export function columnasRouter(datos: DatosRouter): Record<string, unknown> {
    const columnas: Record<string, unknown> = {}
    for (const [clave, valor] of Object.entries(datos)) {
        if (valor === undefined) continue
        if (clave === 'coordenadas') {
            columnas.coordenadas = normalizarCoordenadas(valor as string | null)
            continue
        }
        if (CREDENCIALES.has(clave) && valor === '') continue
        // también fuera de HTTP (importación, consola): FreeRADIUS no arrancaría (NUC-7)
        if (clave === 'radius_secret' && typeof valor === 'string') {
            const motivo = motivoSecretoRadiusInvalido(valor)
            if (motivo) {
                throw new ValidacionFallida([
                    { field: 'radius_secret', rule: 'secreto_radius', message: motivo },
                ])
            }
        }
        columnas[clave] =
            clave === 'api_password' || clave === 'radius_secret'
                ? cifrarOpcional(valor as string | null)
                : valor
    }
    return columnas
}

/**
 * Instantánea auditable: las credenciales y la CA se registran solo como "definida" o null (y
 * `registrarCambios` las guarda como `***`, `esCampoSensible`). Telemetría (`en_linea`,
 * `ultimo_contacto`) y derivados no se auditan.
 */
export function auditableRouter(router: RouterVista) {
    const {
        tiene_api_password: api,
        tiene_radius_secret: secreto,
        tiene_api_ca: ca,
        modo_velocidad: derivado,
        en_linea: enLinea,
        ultimo_contacto: contacto,
        corte_por_tunel: porTunel,
        corte_por_tunel_motivo: motivoTunel,
        ...resto
    } = router
    // derivados (contacto, configuración del servidor): no son cambios del router
    void [derivado, enLinea, contacto, porTunel, motivoTunel]
    return {
        ...resto,
        api_password: api ? 'definida' : null,
        radius_secret: secreto ? 'definido' : null,
        api_ca: ca ? 'definida' : null,
    }
}

/**
 * Un router `radius` necesita su `nas_ip` (FreeRADIUS lo reconoce por ella y el CoA va a ella); uno
 * `api` (sin RADIUS) no. 422 en `nas_ip`. La base lo respalda con `routers_nas_ip_radius_check`.
 */
export function exigirNasIpSiRadius(modo: 'radius' | 'api', nasIp: string | null | undefined) {
    if (modo === 'radius' && !nasIp) {
        throw new ValidacionFallida([
            { field: 'nas_ip', rule: 'required', message: MENSAJE_NAS_IP_REQUERIDA },
        ])
    }
}

/**
 * El modo `codigo` escribe reglas por servicio en el router: necesita su API (usuario y clave). 422
 * `corte_codigo_sin_api` en `corte_identificacion` (decisión del PM P1).
 */
export function exigirApiSiCodigo(
    modo: 'ip' | 'codigo',
    apiUsuario: string | null | undefined,
    tieneClave: boolean,
) {
    if (modo !== 'codigo' || (apiUsuario && tieneClave)) return
    throw new ValidacionFallida([
        {
            field: 'corte_identificacion',
            rule: 'corte_codigo_sin_api',
            message:
                'La identificación por código necesita la API del router (usuario y clave): Argos escribe en el router ' +
                'la regla de cada suspendido. Sin API, usa «ip»',
        },
    ])
}

/** Campos del router que FreeRADIUS necesita (dirección del NAS y secreto). */
const CAMPOS_RADIUS = ['nas_ip', 'radius_secret'] as const

/** En la edición también el modo: pasar a `api` saca al router de los clients de FreeRADIUS. */
export const CAMPOS_RADIUS_EDICION = [...CAMPOS_RADIUS, 'modo_seguridad'] as const

export type CampoRadius = (typeof CAMPOS_RADIUS_EDICION)[number]

/**
 * Emite `router.radius_cambiado` si entre los campos auditados (`registrarCambios`) cambió
 * `nas_ip` o `radius_secret` (en la edición, también `modo_seguridad`): A2 regenera los clientes de
 * FreeRADIUS, que solo incluyen routers `radius`. Nunca lleva el secreto.
 */
export async function avisarRadius(
    t: Transaccion,
    router: RouterVista,
    cambiados: string[],
    vigilados: readonly CampoRadius[] = CAMPOS_RADIUS,
) {
    const campos = vigilados.filter((campo) => cambiados.includes(campo))
    if (campos.length === 0) return
    await t.emit('router.radius_cambiado', {
        router_id: router.id,
        empresa_id: router.empresa_sugerida_id,
        campos,
    })
}

/**
 * Alta de un router MikroTik (NAS RADIUS y API REST), con su ubicación opcional (`coordenadas`).
 * Con `modo_seguridad = 'api'` es un router sin RADIUS: `nas_ip` y `radius_secret` son opcionales;
 * con `radius` (por defecto) la `nas_ip` es obligatoria (422).
 * 409 `router_duplicado` si otro router activo tiene el mismo extremo de la API (`host`/`api_url`
 * con su puerto) o cualquiera la misma `nas_ip` (`contratos/routers.md`): el mismo equipo no se
 * registra dos veces.
 */
export default class CrearRouter extends DomainAction<EntradaCrearRouter, RouterVista> {
    readonly nombre = 'routers.crear'

    protected async handle(input: EntradaCrearRouter, t: Transaccion): Promise<RouterVista> {
        const { externo, ...datos } = input
        if (datos.empresa_sugerida_id) {
            await exigirEmpresaActiva(t.trx, datos.empresa_sugerida_id, 'empresa_sugerida_id')
        }
        await exigirZona(t.trx, datos.zona_id)
        exigirCaValida(datos.api_ca)
        exigirNasIpSiRadius(datos.modo_seguridad ?? 'radius', datos.nas_ip)
        exigirDestinoRouter({ host: datos.host, api_url: datos.api_url ?? null })
        exigirApiSiCodigo(datos.corte_identificacion ?? 'ip', datos.api_usuario, Boolean(datos.api_password))
        // 409 `router_duplicado` si ese MikroTik ya está registrado (`contratos/routers.md`)
        await exigirRouterUnico(
            t.trx,
            { host: datos.host, api_url: datos.api_url ?? null, nas_ip: datos.nas_ip ?? null, serial: null },
            { api: datos.activo !== false, nas_ip: true, serial: false },
        )
        const [fila] = (await t.trx
            .insertQuery()
            .table('network.routers')
            .insert(columnasRouter(datos))
            .returning('id')) as Array<{ id: number }>
        const id = fila!.id
        t.fijarEntidad('router', id)
        await vincularExterno(t.trx, 'router', id, externo)
        const router = await verRouter(id, t.trx)
        const cambiados = await t.registrarCambios({ tipo: 'router', id }, null, auditableRouter(router))
        await avisarRadius(t, router, cambiados)
        if (router.corte_identificacion === 'codigo') {
            await t.emit('portal.config_cambiada', {
                empresa_id: null,
                campos: ['corte_identificacion'],
                router_id: id,
            })
        }
        return router
    }
}
