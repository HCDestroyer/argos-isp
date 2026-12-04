import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, Problema, ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { leerConexion } from '#importacion/conexiones'
import { leerArchivo, TABLA_CORRIDAS, type FilaCorrida, type OrigenPanel } from '#importacion/corridas'

export interface EntradaCorrerImportacion {
    origen: OrigenPanel
    /** vista previa: todo en una transacción que se revierte (`--dry-run`) */
    en_seco: boolean
    /** WispHub: primer día de facturas (AAAA-MM-DD) */
    desde?: string | null
    /** WispHub: prefijo para inferir las redes IPv4 (16 a 30); null = usar las de ArgosIsp */
    inferir_redes?: number | null
    /** importación real aunque haya routers que dejarían servicios sin clave PPPoE (§5) */
    aceptar_claves_nuevas?: boolean
    /** Mikrowisp y SmartISP: el volcado subido (`POST /importacion/archivos`) */
    volcado_id?: number | null
    /** WispHub: el CSV de saldos a favor subido (opcional) */
    saldos_a_favor_id?: number | null
}

export interface SalidaCorrerImportacion {
    id: number
    estado: 'en_cola'
}

/**
 * `importacion.correr` (`POST /importacion/corridas`, solo admin; `contratos/importar-otros.md` §7):
 * pide una corrida del importador en la empresa activa (vista previa con `en_seco` o real). La deja
 * `en_cola` y la ruta la encola en BullMQ (`importacion-worker`), que la corre con lock. Una sola
 * corrida en cola o corriendo por empresa (`409 importacion_en_curso`).
 *
 * - Mikrowisp y SmartISP piden `volcado_id`; WispHub, la conexión guardada (`409
 *   wisphub_sin_conexion`) y admite `desde`, `inferir_redes` y `saldos_a_favor_id`.
 * - Los archivos deben ser de la empresa activa y del tipo que toca (`422`).
 * - **Nunca cambia el modo del router** (`radius` o `api`): no hay opción para eso; lo elige el
 *   administrador por router (respuesta del PM).
 */
export default class CorrerImportacion extends DomainAction<
    EntradaCorrerImportacion,
    SalidaCorrerImportacion
> {
    readonly nombre = 'importacion.correr'

    protected async handle(
        input: EntradaCorrerImportacion,
        t: Transaccion,
    ): Promise<SalidaCorrerImportacion> {
        const empresaId = exigirEmpresaActivaDelContexto(t.ctx)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?), ?::int)', [TABLA_CORRIDAS, empresaId])

        const errores: ErrorCampo[] = []
        const wisphub = input.origen === 'wisphub'
        if (!wisphub) {
            for (const campo of ['desde', 'inferir_redes', 'saldos_a_favor_id'] as const) {
                if (input[campo] !== undefined && input[campo] !== null) {
                    errores.push({ field: campo, rule: 'origen', message: 'Solo aplica a WispHub' })
                }
            }
        } else if (input.volcado_id !== undefined && input.volcado_id !== null) {
            errores.push({
                field: 'volcado_id',
                rule: 'origen',
                message: 'WispHub se lee de su API, sin volcado',
            })
        }
        const exigirArchivo = async (campo: 'volcado_id' | 'saldos_a_favor_id', tipo: string) => {
            const id = input[campo]
            if (id === undefined || id === null) return
            const archivo = await leerArchivo(id, t.trx)
            if (!archivo || Number(archivo.empresa_id) !== empresaId) {
                errores.push({
                    field: campo,
                    rule: 'existe',
                    message: 'El archivo no existe en esta empresa',
                })
            } else if (archivo.tipo !== tipo) {
                errores.push({
                    field: campo,
                    rule: 'tipo',
                    message: `El archivo no es un ${tipo.replaceAll('_', ' ')}`,
                })
            }
        }
        if (!wisphub && (input.volcado_id === undefined || input.volcado_id === null)) {
            errores.push({ field: 'volcado_id', rule: 'required', message: 'Sube el volcado SQL del origen' })
        }
        if (!wisphub) await exigirArchivo('volcado_id', 'volcado')
        if (wisphub) await exigirArchivo('saldos_a_favor_id', 'saldos_a_favor')
        if (errores.length > 0) throw new ValidacionFallida(errores)

        if (wisphub && !(await leerConexion(t.trx, empresaId, 'wisphub'))) {
            throw new Problema(
                409,
                'wisphub_sin_conexion',
                'Sin conexión a WispHub',
                'Guarda la URL y la clave de API de WispHub antes de importar',
            )
        }
        const activa = (await t.trx
            .from(TABLA_CORRIDAS)
            .where('empresa_id', empresaId)
            .whereIn('estado', ['en_cola', 'corriendo'])
            .select('id')
            .first()) as { id: number } | null
        if (activa) {
            throw new Conflicto(
                `La corrida ${activa.id} de esta empresa todavía no termina: espera a que termine`,
                'importacion_en_curso',
                'Hay una importación en curso',
            )
        }

        const [fila] = (await t.trx
            .knexQuery()
            .table(TABLA_CORRIDAS)
            .insert({
                empresa_id: empresaId,
                origen: input.origen,
                en_seco: input.en_seco,
                desde: wisphub ? (input.desde ?? null) : null,
                inferir_redes: wisphub ? (input.inferir_redes ?? null) : null,
                aceptar_claves_nuevas: input.aceptar_claves_nuevas === true,
                volcado_id: wisphub ? null : input.volcado_id,
                saldos_a_favor_id: wisphub ? (input.saldos_a_favor_id ?? null) : null,
                estado: 'en_cola',
                creada_por: usuarioDelActor(t.ctx.actor),
                request_id: t.ctx.requestId,
            })
            .returning('*')) as FilaCorrida[]
        const id = Number(fila!.id)
        t.fijarEntidad('corrida_importacion', id)
        return { id, estado: 'en_cola' }
    }
}
