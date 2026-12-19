import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { Transaccion } from '#shared/domain_action'
import { Problema, type ErrorCampo } from '#shared/errores'
import { conectorListo, configNodo } from '#integraciones/nodo/configuracion'
import {
    conectoresPorNodo,
    insertarEnvioNodo,
    siguienteVersionNodo,
    type EnvioEncolado,
    type NuevoEnvioNodo,
} from '#integraciones/nodo/envios'
import { despertarNodo } from '#integraciones/nodo/cola'
import { NodoNoConfigurado, leerDeNodo } from '#integraciones/nodo/http'

/**
 * Cliente Argos → Nodo para A1 (`contratos/nodo-iptv.md` §4.1). Quién decide **cuándo** llamar es A1
 * (N-A2 credenciales, N-A3 planes, N-A6 aprovisionamiento); este módulo solo pone la llamada en la
 * cola con su `version`, su firma y sus reintentos.
 *
 * Las funciones que cambian algo reciben la `Transaccion` de la acción de A1 (o null para abrir una
 * propia): la fila de la cola y la `version` se escriben en la **misma transacción** que el cambio y
 * el worker se despierta solo si la transacción confirma. Devuelven null si el conector de la empresa
 * está apagado o incompleto (no se encola nada: la conciliación de §8 pondrá a Nodo al día cuando se
 * encienda). Las lecturas (GET) son síncronas y lanzan 503 `nodo_no_configurado`, 502
 * `nodo_no_disponible` o 502 `nodo_rechazo`.
 *
 * La contraseña de TV nunca entra en el log, la auditoría ni el outbox: va cifrada en la cola y solo
 * se pone en claro al mandar.
 */

/** `estado` hacia Nodo (§6). */
export type EstadoAbonadoNodo = 'pendiente' | 'activo' | 'corte' | 'baja'

/**
 * Estado de Argos → `estado` hacia Nodo (§6). En IPTV no hay `limitado`; si llegara, se trata como
 * activo (con su `aviso_mora`). La bandera `promesa_activa` no cambia nada: el servicio sigue `activo`.
 */
export function estadoAbonadoNodo(estado: string): EstadoAbonadoNodo {
    switch (estado) {
        case 'pendiente_instalacion':
            return 'pendiente'
        case 'suspendido':
            return 'corte'
        case 'retirado':
            return 'baja'
        default:
            return 'activo'
    }
}

/** Formato de las credenciales de TV (§7, confirmado por Nodo en 0.4.1). */
export const REGEX_USUARIO_IPTV = /^[a-z0-9._-]{4,32}$/
export const REGEX_CONTRASENA_IPTV = /^[!-~]{8,64}$/

/** 422 `credenciales_invalidas` con `errors[]` en `iptv.usuario` o `iptv.contrasena` (§7). */
export class CredencialesIptvInvalidas extends Problema {
    constructor(errores: ErrorCampo[]) {
        super(
            422,
            'credenciales_invalidas',
            'Credenciales de TV inválidas',
            'El usuario o la contraseña de TV no cumplen el formato',
            errores,
        )
    }
}

/** Valida el formato; lanza `CredencialesIptvInvalidas`. No revisa si el usuario está ocupado (A1). */
export function validarCredencialesIptv(credenciales: {
    usuario?: string | null
    contrasena?: string | null
}) {
    const errores: ErrorCampo[] = []
    if (credenciales.usuario !== undefined && !REGEX_USUARIO_IPTV.test(credenciales.usuario ?? '')) {
        errores.push({
            field: 'iptv.usuario',
            rule: 'regex',
            message: 'De 4 a 32 caracteres: minúsculas, números, punto, guion o guion bajo',
        })
    }
    if (credenciales.contrasena !== undefined && !REGEX_CONTRASENA_IPTV.test(credenciales.contrasena ?? '')) {
        errores.push({
            field: 'iptv.contrasena',
            rule: 'regex',
            message: 'De 8 a 64 caracteres ASCII imprimibles, sin espacios',
        })
    }
    if (errores.length > 0) throw new CredencialesIptvInvalidas(errores)
}

export interface CredencialesIptv {
    usuario: string
    contrasena: string
}

export interface AbonadoNodo {
    servicio_id: number
    cliente_id: number
    empresa_id: number
    nombre: string
    /** contacto del cliente tal como lo pide Nodo (teléfono, correo, dirección…) */
    contacto: Record<string, unknown> | null
    /** zona del servicio (id y nombre) o null */
    zona: { id: number; nombre: string } | null
    /** el plan de Argos (= paquete en Nodo, §5) */
    plan_id: number
    estado: EstadoAbonadoNodo
    aviso_mora: boolean
    /** solo en el alta y al restablecer */
    credenciales?: CredencialesIptv | null
    /** campos extra que Nodo acepte (Nodo ignora los que no conoce) */
    extra?: Record<string, unknown>
}

export interface PaqueteNodo {
    plan_id: number
    /** null = plan compartido: va a cada Nodo distinto con un conector encendido */
    empresa_id: number | null
    nombre: string
    pantallas: number
    equipos_max: number | null
    /** ids de grupos de canales de Nodo */
    grupos: Array<string | number>
    activo: boolean
}

/** Corre `trabajo` en la transacción de la acción (o en una propia) y despierta al worker al confirmar. */
async function enTransaccion<T>(
    t: Transaccion | null,
    trabajo: (
        trx: TransactionClientContract,
        requestId: string | null,
    ) => Promise<{ valor: T; claves: Array<[number, string]> }>,
): Promise<T> {
    if (t) {
        const { valor, claves } = await trabajo(t.trx, t.ctx.requestId)
        if (claves.length > 0) {
            t.alConfirmar(async () => {
                for (const [empresa, clave] of claves) await despertarNodo(empresa, clave)
            })
        }
        return valor
    }
    const { valor, claves } = await db.transaction((trx) => trabajo(trx, null))
    for (const [empresa, clave] of claves) await despertarNodo(empresa, clave)
    return valor
}

async function encolarDeServicio(
    t: Transaccion | null,
    empresaId: number,
    servicioId: number,
    armar: (version: number) => Omit<
        NuevoEnvioNodo,
        'empresaId' | 'claveOrden' | 'servicioId' | 'planId' | 'version'
    > & {
        conVersion: boolean
    },
): Promise<EnvioEncolado | null> {
    return enTransaccion(t, async (trx, requestId) => {
        if (!conectorListo(await configNodo(empresaId, trx))) return { valor: null, claves: [] }
        const clave = `servicio:${servicioId}`
        const version = await siguienteVersionNodo(trx, 'servicio', servicioId)
        const { conVersion, ...envio } = armar(version)
        const encolado = await insertarEnvioNodo(trx, {
            ...envio,
            empresaId,
            claveOrden: clave,
            servicioId,
            planId: null,
            version: conVersion ? version : null,
            requestId,
        })
        return { valor: encolado, claves: [[empresaId, clave]] }
    })
}

/**
 * `PUT /integracion/abonados/{servicio_id}`: alta o cambio de datos o paquete. Con `credenciales`
 * (alta o restablecer) valida su formato (422 `credenciales_invalidas`).
 */
export async function guardarAbonadoNodo(
    t: Transaccion | null,
    abonado: AbonadoNodo,
): Promise<EnvioEncolado | null> {
    if (abonado.credenciales) validarCredencialesIptv(abonado.credenciales)
    return encolarDeServicio(t, abonado.empresa_id, abonado.servicio_id, (version) => ({
        operacion: 'abonado_guardar',
        metodo: 'PUT',
        ruta: `/integracion/abonados/${abonado.servicio_id}`,
        conVersion: true,
        cuerpo: {
            ...abonado.extra,
            servicio_id: abonado.servicio_id,
            cliente_id: abonado.cliente_id,
            empresa_id: abonado.empresa_id,
            nombre: abonado.nombre,
            contacto: abonado.contacto,
            zona: abonado.zona,
            plan_id: abonado.plan_id,
            estado: abonado.estado,
            aviso_mora: abonado.aviso_mora,
            version,
            ...(abonado.credenciales
                ? {
                      credenciales: {
                          usuario: abonado.credenciales.usuario,
                          contrasena: abonado.credenciales.contrasena,
                      },
                  }
                : {}),
        },
        contrasena: abonado.credenciales?.contrasena ?? null,
    }))
}

/** `POST /integracion/abonados/{servicio_id}/estado`: cada cambio de estado o de la marca de mora. */
export async function cambiarEstadoAbonadoNodo(
    t: Transaccion | null,
    datos: { empresa_id: number; servicio_id: number; estado: EstadoAbonadoNodo; aviso_mora: boolean },
): Promise<EnvioEncolado | null> {
    return encolarDeServicio(t, datos.empresa_id, datos.servicio_id, (version) => ({
        operacion: 'abonado_estado',
        metodo: 'POST',
        ruta: `/integracion/abonados/${datos.servicio_id}/estado`,
        conVersion: true,
        cuerpo: { estado: datos.estado, aviso_mora: datos.aviso_mora, version },
    }))
}

/** `POST /integracion/abonados/{servicio_id}/credenciales`: restablecer la contraseña. */
export async function enviarCredencialesNodo(
    t: Transaccion | null,
    datos: { empresa_id: number; servicio_id: number } & CredencialesIptv,
): Promise<EnvioEncolado | null> {
    validarCredencialesIptv(datos)
    return encolarDeServicio(t, datos.empresa_id, datos.servicio_id, (version) => ({
        operacion: 'abonado_credenciales',
        metodo: 'POST',
        ruta: `/integracion/abonados/${datos.servicio_id}/credenciales`,
        conVersion: true,
        cuerpo: { usuario: datos.usuario, contrasena: datos.contrasena, version },
        contrasena: datos.contrasena,
    }))
}

/**
 * `DELETE /integracion/abonados/{servicio_id}`: servicio eliminado sin historial. Sin cuerpo; sube la
 * `version` del servicio igual (sale en orden detrás de lo anterior).
 */
export async function eliminarAbonadoNodo(
    t: Transaccion | null,
    datos: { empresa_id: number; servicio_id: number },
): Promise<EnvioEncolado | null> {
    return encolarDeServicio(t, datos.empresa_id, datos.servicio_id, () => ({
        operacion: 'abonado_eliminar',
        metodo: 'DELETE',
        ruta: `/integracion/abonados/${datos.servicio_id}`,
        conVersion: false,
        cuerpo: null,
    }))
}

/**
 * `PUT /integracion/paquetes/{plan_id}` (§5): al crear o cambiar un plan con IPTV. Una sola `version`
 * del plan para todos los destinos: la empresa del plan o, si es compartido (`empresa_id` null), cada
 * Nodo distinto (por URL) con un conector encendido. Devuelve una llamada por destino (vacío si no hay
 * ninguno).
 */
export async function guardarPaqueteNodo(
    t: Transaccion | null,
    paquete: PaqueteNodo,
): Promise<EnvioEncolado[]> {
    return enTransaccion(t, async (trx, requestId) => {
        const destinos =
            paquete.empresa_id === null
                ? await conectoresPorNodo(trx)
                : conectorListo(await configNodo(paquete.empresa_id, trx))
                  ? [paquete.empresa_id]
                  : []
        if (destinos.length === 0) return { valor: [], claves: [] }
        const clave = `plan:${paquete.plan_id}`
        const version = await siguienteVersionNodo(trx, 'plan', paquete.plan_id)
        const encolados: EnvioEncolado[] = []
        for (const empresaId of destinos) {
            encolados.push(
                await insertarEnvioNodo(trx, {
                    empresaId,
                    operacion: 'paquete_guardar',
                    metodo: 'PUT',
                    ruta: `/integracion/paquetes/${paquete.plan_id}`,
                    claveOrden: clave,
                    servicioId: null,
                    planId: paquete.plan_id,
                    version,
                    requestId,
                    cuerpo: {
                        plan_id: paquete.plan_id,
                        empresa_id: paquete.empresa_id,
                        nombre: paquete.nombre,
                        pantallas: paquete.pantallas,
                        equipos_max: paquete.equipos_max,
                        grupos: paquete.grupos,
                        activo: paquete.activo,
                        version,
                    },
                }),
            )
        }
        return { valor: encolados, claves: destinos.map((e): [number, string] => [e, clave]) }
    })
}

/** Grupo de canales del catálogo de Nodo (`GET /integracion/grupos-canales`). */
export interface GrupoCanalesNodo {
    id: string | number
    nombre: string
    [campo: string]: unknown
}

async function configLista(empresaId: number) {
    const config = await configNodo(empresaId)
    if (!conectorListo(config)) throw new NodoNoConfigurado()
    return config
}

/**
 * `GET /integracion/grupos-canales`: el catálogo de grupos de canales de Nodo, para armar el plan.
 * Acepta la lista tal cual o envuelta en `{ data }`.
 */
export async function leerGruposCanalesNodo(empresaId: number): Promise<GrupoCanalesNodo[]> {
    const json = await leerDeNodo<unknown>(await configLista(empresaId), '/integracion/grupos-canales')
    const lista = Array.isArray(json)
        ? json
        : json && typeof json === 'object' && Array.isArray((json as { data?: unknown }).data)
          ? (json as { data: unknown[] }).data
          : []
    return lista
        .filter((g): g is GrupoCanalesNodo => Boolean(g) && typeof g === 'object' && 'id' in (g as object))
        .map((g) => ({ ...g, canales: cantidadCanales(g) }))
}

/**
 * Cuántos canales trae un grupo del catálogo, si Nodo lo informa (◆6 del diseño «Configuración de TV»).
 * El contrato no fija el campo (pregunta abierta a Nodo en `a6.md`): se acepta `canales` numérico o
 * lista, `canales_total` o `total_canales`. Sin ninguno, null.
 */
export function cantidadCanales(grupo: Record<string, unknown>): number | null {
    for (const clave of ['canales', 'canales_total', 'total_canales']) {
        const v = grupo[clave]
        if (Array.isArray(v)) return v.length
        if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return v
    }
    return null
}

/** Equipo activo del abonado en Nodo (0.4.1). */
export interface EquipoAbonadoNodo {
    equipo_id: string
    mac: string | null
    serie: string | null
    modo: 'stb' | 'app'
    tipo: string | null
    habilitado_en: string | null
    ultima_conexion: string | null
}

/** El abonado en Nodo, para conciliar (§8) y leer equipos y primer ingreso. */
export interface AbonadoLeidoNodo {
    servicio_id: number
    estado?: EstadoAbonadoNodo
    aviso_mora?: boolean
    plan_id?: number | null
    version?: number
    equipos?: EquipoAbonadoNodo[]
    [campo: string]: unknown
}

/**
 * `GET /integracion/abonados/{servicio_id}`. Si Nodo no lo tiene (`404`), devuelve null en vez de
 * lanzar `nodo_rechazo`.
 */
export async function leerAbonadoNodo(
    empresaId: number,
    servicioId: number,
): Promise<AbonadoLeidoNodo | null> {
    try {
        return await leerDeNodo<AbonadoLeidoNodo>(
            await configLista(empresaId),
            `/integracion/abonados/${servicioId}`,
        )
    } catch (error) {
        if (
            error instanceof Problema &&
            'statusNodo' in error &&
            (error as { statusNodo: number }).statusNodo === 404
        ) {
            return null
        }
        throw error
    }
}
