import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, ReglaNegocio, ValidacionFallida } from '#shared/errores'
import { cifrar } from '#shared/cifrado'
import { usuarioDelActor } from '#shared/contexto'
import { FORMATO_UUID } from '#shared/uuid_v7'
import { urlPublicaApi } from '#integraciones/horus/panel'
import { versionInstalada } from '#monitoreo/version'
import { CONTRATO_DIRECTORIO, leerAjustesDirectorio } from '#core/directorio/ajustes'
import {
    FalloConexion,
    cabecerasDirectorio,
    normalizarUrlServidor,
    peticionHttp,
} from '#core/directorio/cliente_http'
import { olvidarServidor } from '#core/directorio/circuito'
import { ContratoIncompatible, esNivel } from '#core/directorio/errores'
import {
    contratoCompatible,
    servidorPorId,
    vistaServidor,
    type VistaServidor,
} from '#core/directorio/servidores'

export interface EntradaConectarServidor {
    /** `https://<dueño>/conectar#<codigo>` */
    enlace: string
    nombre?: string
}

/** Separa el enlace en la URL base del dueño y el código del fragmento. */
export function leerEnlace(enlace: string): { base: string; codigo: string } {
    const error = (message: string) => new ValidacionFallida([{ field: 'enlace', rule: 'enlace', message }])
    let url: URL
    try {
        url = new URL(enlace.trim())
    } catch {
        throw error('El enlace no es una URL válida')
    }
    const codigo = url.hash.replace(/^#/, '')
    if (!/^[A-Za-z0-9_-]{16,200}$/.test(codigo)) throw error('Al enlace le falta el código (después de #)')
    const ruta = url.pathname.replace(/\/+$/, '')
    if (!ruta.endsWith('/conectar')) throw error('El enlace termina en /conectar#<código>')
    url.hash = ''
    url.search = ''
    const normalizada = normalizarUrlServidor(`${url.origin}${ruta.slice(0, -'/conectar'.length)}`)
    if (normalizada.error !== null) throw error(normalizada.error)
    return { base: normalizada.url, codigo }
}

const TOTAL_CANJE_MS = 10_000

/**
 * `directorio.conectar_servidor` (permiso `directorio.conexiones`, contrato Iris 0.20.0 §16.9): el admin del
 * Argos directorio pega el enlace del dueño y este Argos lo canjea de servidor a servidor. Guarda cifrados
 * la credencial y el secreto de firma (nunca se muestran ni se auditan: la entrada solo lleva el enlace
 * sin el código), el `servidor_uid`, las empresas que expuso el dueño, su nivel máximo y su tope.
 *
 * - La URL pasa por `errorDestinoProhibido` y debe ser `https://` (salvo `DIRECTORIO_PERMITIR_HTTP`).
 * - `409 servidor_uid_duplicado` si ese uid ya tiene otra conexión viva (dos máquinas con la misma base):
 *   la credencial recién canjeada se devuelve al dueño (`…/conexion/revocar`).
 * - `422` con el código del dueño si el canje falla (`codigo_no_valido`, `directorio_no_expuesto`…) o
 *   `servidor_no_disponible` si no responde.
 */
export default class ConectarServidorDirectorio extends DomainAction<EntradaConectarServidor, VistaServidor> {
    readonly nombre = 'directorio.conectar_servidor'

    protected override ajustarEntradaAuditada(entrada: unknown): unknown {
        const e = entrada as EntradaConectarServidor
        return {
            enlace: typeof e.enlace === 'string' ? e.enlace.replace(/#.*$/, '#***') : null,
            nombre: e.nombre ?? null,
        }
    }

    protected async handle(input: EntradaConectarServidor, t: Transaccion): Promise<VistaServidor> {
        t.fijarEmpresa(null)
        const { base, codigo } = leerEnlace(input.enlace)
        const ajustes = await leerAjustesDirectorio(t.trx)
        const version = await versionInstalada()
        const cuerpo = JSON.stringify({
            codigo,
            directorio: {
                nombre: ajustes.nombre_servidor,
                url_base: urlPublicaApi(),
                version_argos: version.version,
                contrato_directorio: CONTRATO_DIRECTORIO,
            },
        })
        let respuesta
        try {
            respuesta = await peticionHttp({
                url: `${base}/api/v1/directorio/conexion/canjear`,
                metodo: 'POST',
                cabeceras: { 'content-type': 'application/json', accept: 'application/json' },
                cuerpo,
                totalMs: TOTAL_CANJE_MS,
            })
        } catch (error) {
            // INF-17: el nombre resuelve a loopback, «sin especificar» o enlace local
            if (error instanceof FalloConexion && error.tipo === 'destino_prohibido') {
                throw new ValidacionFallida([
                    { field: 'enlace', rule: 'destino_prohibido', message: error.message },
                ])
            }
            throw new ReglaNegocio(
                error instanceof FalloConexion && error.tipo === 'timeout'
                    ? 'El servidor dueño no respondió a tiempo'
                    : 'No se pudo conectar con el servidor dueño',
                'servidor_no_disponible',
            )
        }
        if (respuesta.status !== 201) {
            const tipo = (respuesta.cuerpo as { type?: unknown } | null)?.type
            const codigoDueno = typeof tipo === 'string' ? tipo.replace(/^urn:argosisp:problema:/, '') : null
            const conocido = [
                'codigo_no_valido',
                'directorio_no_expuesto',
                'contrato_incompatible',
                'uid_por_confirmar',
            ]
            throw new ReglaNegocio(
                `El servidor dueño rechazó el canje (${respuesta.status})`,
                codigoDueno && conocido.includes(codigoDueno) ? codigoDueno : 'canje_fallido',
            )
        }
        const r = (respuesta.cuerpo ?? {}) as Record<string, any>
        const uid = typeof r.servidor?.servidor_uid === 'string' ? r.servidor.servidor_uid.toLowerCase() : ''
        if (
            typeof r.credencial !== 'string' ||
            !/^atk_/.test(r.credencial) ||
            typeof r.secreto_firma !== 'string' ||
            r.secreto_firma.length < 16 ||
            !FORMATO_UUID.test(uid) ||
            !esNivel(r.nivel_maximo) ||
            !Array.isArray(r.empresas)
        ) {
            throw new ReglaNegocio(
                'La respuesta del canje no tiene la forma del contrato del directorio',
                'canje_fallido',
            )
        }
        const contrato =
            typeof r.servidor.contrato_directorio === 'string' ? r.servidor.contrato_directorio : null
        if (!contratoCompatible(contrato) || !contrato) {
            await this.devolverCredencial(base, r.credencial, r.secreto_firma)
            throw new ContratoIncompatible(contrato)
        }
        const duplicado = await t.trx
            .from('core.directorio_servidores')
            .where('servidor_uid', uid)
            .whereNull('dado_de_baja_en')
            .where('propio', false)
            .first()
        if (duplicado) {
            await this.devolverCredencial(base, r.credencial, r.secreto_firma)
            throw new Conflicto(
                'Ese servidor_uid ya tiene otra conexión viva (¿dos máquinas con la misma base?)',
                'servidor_uid_duplicado',
            )
        }
        const empresas = (r.empresas as unknown[])
            .map((e) => e as Record<string, unknown>)
            .filter((e) => Number.isSafeInteger(e.id) && Number(e.id) > 0)
            .map((e) => ({ id: Number(e.id), nombre: String(e.nombre ?? ''), es_demo: e.es_demo === true }))
        const nombre = (
            input.nombre ??
            (typeof r.servidor.nombre === 'string' ? r.servidor.nombre : '') ??
            ''
        ).slice(0, 80)
        const [fila] = (await t.trx
            .table('core.directorio_servidores')
            .insert({
                propio: false,
                nombre: nombre || base,
                url_base: base,
                servidor_uid: uid,
                credencial_cifrada: cifrar(r.credencial),
                secreto_firma_cifrado: cifrar(r.secreto_firma),
                conexion_remota_id: Number.isSafeInteger(r.conexion_id) ? r.conexion_id : null,
                version_argos: typeof r.servidor.version_argos === 'string' ? r.servidor.version_argos : null,
                contrato_directorio: contrato,
                empresas: JSON.stringify(empresas),
                nivel_maximo: r.nivel_maximo,
                limite_por_minuto: Number.isSafeInteger(r.limite_por_minuto) ? r.limite_por_minuto : null,
                conectado_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('id')) as Array<{ id: number }>
        const id = Number(fila!.id)
        t.fijarEntidad('directorio_servidor', id)
        const servidor = (await servidorPorId(id, t.trx))!
        await t.registrarCambios({ tipo: 'directorio_servidor', id }, null, {
            nombre: servidor.nombre,
            url_base: base,
            servidor_uid: uid,
            credencial: '***',
            secreto_firma: '***',
            empresas: empresas.map((e) => e.id),
            nivel_maximo: servidor.nivel_maximo,
        })
        await t.emit('directorio.conexion_cambiada', { servidor_id: id, accion: 'conectada', campos: [] })
        // el canje no es una consulta del directorio: `ultimo_estado` nace null (§16.5 bis, «null antes de la
        // primera consulta») hasta «Probar» o la primera búsqueda o lectura
        t.alConfirmar(() => olvidarServidor(id))
        return vistaServidor(servidor, null)
    }

    /** Devuelve al dueño una credencial que no se va a guardar (mejor esfuerzo). */
    private async devolverCredencial(base: string, credencial: string, secreto: string) {
        try {
            await peticionHttp({
                url: `${base}/api/v1/directorio/conexion/revocar`,
                metodo: 'POST',
                cabeceras: cabecerasDirectorio(credencial, secreto, '{}'),
                cuerpo: '{}',
            })
        } catch {
            // el admin del dueño la puede revocar en su panel
        }
    }
}
