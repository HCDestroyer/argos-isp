import { rm } from 'node:fs/promises'
import logger from '@adonisjs/core/services/logger'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { ENTIDADES, type Entidad } from '#importacion/canonico'
import type { TotalesExportacion } from '#importacion/exportacion/generador'
import {
    EXPORTACIONES_CONSERVADAS,
    rutaAbsolutaExportacion,
    TABLA_EXPORTACIONES,
    type FilaExportacion,
} from '#importacion/exportacion/registro'

export type EntradaTerminarExportacion =
    | {
          id: number
          estado: 'lista'
          archivo: string
          ruta: string
          tamano_bytes: number
          sha256: string
          filas: Record<Entidad, number>
          totales: TotalesExportacion
      }
    | { id: number; estado: 'fallida'; error_codigo: string; error: string }

/**
 * `exportaciones.terminar` (sistema; worker `importacion` o `pnpm exportar`): cierra una exportación
 * `generando` como `lista` (archivo, tamaño, sha256, filas por entidad y totales) o `fallida` (código y
 * mensaje; el archivo a medias ya se borró).
 *
 * - `lista` emite `exportacion.generada` (sin contenido: empresa, filas por entidad, tamaño) en la misma
 *   transacción y deja `expirada` las listas de la empresa que pasen de las `EXPORTACIONES_CONSERVADAS`
 *   más nuevas; sus archivos se borran después del COMMIT (si falla, solo queda el aviso en el log).
 * - Repetirla sobre una ya terminada no cambia nada.
 */
export default class TerminarExportacion extends DomainAction<
    EntradaTerminarExportacion,
    { estado: string; expiradas: number }
> {
    readonly nombre = 'exportaciones.terminar'
    protected override readonly camposEntradaOcultos = ['ruta']

    protected async handle(
        input: EntradaTerminarExportacion,
        t: Transaccion,
    ): Promise<{ estado: string; expiradas: number }> {
        t.fijarEntidad('exportacion', input.id)
        const fila = (await t.trx
            .from(TABLA_EXPORTACIONES)
            .where('id', input.id)
            .forUpdate()
            .first()) as FilaExportacion | null
        if (!fila) throw new NoEncontrado(`La exportación ${input.id} no existe`)
        const empresaId = Number(fila.empresa_id)
        t.fijarEmpresa(empresaId)
        if (fila.estado !== 'en_cola' && fila.estado !== 'generando') {
            return { estado: fila.estado, expiradas: 0 }
        }
        const ahora = new Date()
        if (input.estado === 'fallida') {
            await t.trx.from(TABLA_EXPORTACIONES).where('id', input.id).update({
                estado: 'fallida',
                error_codigo: input.error_codigo,
                error: input.error,
                terminada_en: ahora,
                updated_at: ahora,
            })
            return { estado: 'fallida', expiradas: 0 }
        }

        await t.trx
            .from(TABLA_EXPORTACIONES)
            .where('id', input.id)
            .update({
                estado: 'lista',
                archivo: input.archivo,
                ruta: input.ruta,
                tamano_bytes: input.tamano_bytes,
                sha256: input.sha256,
                filas: JSON.stringify(input.filas),
                totales: JSON.stringify(input.totales),
                terminada_en: ahora,
                updated_at: ahora,
            })
        await t.emit('exportacion.generada', {
            exportacion_id: input.id,
            empresa_id: empresaId,
            formato: fila.formato,
            entidades: [...ENTIDADES],
            filas: input.filas,
            tamano_bytes: input.tamano_bytes,
            usuario_id: fila.solicitada_por === null ? null : Number(fila.solicitada_por),
        })

        const viejas = (await t.trx
            .from(TABLA_EXPORTACIONES)
            .where('empresa_id', empresaId)
            .where('estado', 'lista')
            .orderBy('id', 'desc')
            .offset(EXPORTACIONES_CONSERVADAS)
            .select('id', 'ruta')) as Array<{ id: number; ruta: string | null }>
        if (viejas.length > 0) {
            await t.trx
                .from(TABLA_EXPORTACIONES)
                .whereIn(
                    'id',
                    viejas.map((v) => v.id),
                )
                .update({ estado: 'expirada', expirada_en: ahora, updated_at: ahora })
            const rutas = viejas.map((v) => v.ruta).filter((r): r is string => r !== null)
            t.alConfirmar(async () => {
                for (const ruta of rutas) {
                    try {
                        await rm(rutaAbsolutaExportacion(ruta), { force: true })
                    } catch (error) {
                        logger.warn(
                            { err: error, ruta },
                            'exportaciones: no se pudo borrar un archivo expirado',
                        )
                    }
                }
            })
        }
        t.anotarAuditoria({ tamano_bytes: input.tamano_bytes, expiradas: viejas.map((v) => Number(v.id)) })
        return { estado: 'lista', expiradas: viejas.length }
    }
}
