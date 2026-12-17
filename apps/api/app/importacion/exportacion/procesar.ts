import { createHash } from 'node:crypto'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { PassThrough, Transform } from 'node:stream'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { ContextoAccion } from '#shared/contexto'
import { escribirExportacion } from '#importacion/exportacion/generador'
import { ZipMuyGrande } from '#importacion/exportacion/zip'
import {
    leerExportacion,
    archivosExportacion,
    rutaNueva,
    TABLA_EXPORTACIONES,
    type FilaExportacion,
} from '#importacion/exportacion/registro'
import IniciarExportacion from '#importacion/actions/iniciar_exportacion'
import TerminarExportacion from '#importacion/actions/terminar_exportacion'

/**
 * Genera una exportación pedida (`exportar.datos`): la corren el worker de la cola `importacion` (job
 * `exportacion` y el barrido `pendientes`), `pnpm exportar` y las pruebas.
 *
 * - Lock: advisory lock de Postgres por exportación mientras se genera; otra instancia la omite. Una
 *   `generando` sin dueño del lock es de un worker que murió: se cierra `fallida` (`interrumpida`).
 * - El archivo va en flujo al almacenamiento compartido y solo aparece al terminar bien (§9 del
 *   contrato: un archivo incompleto nunca se entrega); si falla, se borra.
 * - Toda la lectura en una transacción `REPEATABLE READ READ ONLY`: una sola foto de la empresa.
 */

const LOCK_EXPORTACION = 4173

/** Quien la pidió (su auditoría dice quién), canal `worker`, la empresa de la exportación. */
function contexto(f: FilaExportacion, paso: string): ContextoAccion {
    return {
        actor:
            f.solicitada_por === null
                ? { tipo: 'sistema', id: null }
                : { tipo: 'usuario', id: Number(f.solicitada_por) },
        canal: 'worker',
        requestId: `${f.request_id ?? 'exportacion'}:exportacion-${f.id}-${paso}`,
        empresaId: Number(f.empresa_id),
        empresasPermitidas: null,
    }
}

function errorDe(error: unknown): { codigo: string; mensaje: string } {
    if (error instanceof ZipMuyGrande) return { codigo: 'exportacion_muy_grande', mensaje: error.message }
    const e = error as { code?: string; message?: string }
    if (e?.code === 'ENOSPC') {
        return { codigo: 'sin_espacio', mensaje: 'No hay espacio en el almacenamiento para la exportación' }
    }
    return { codigo: 'error', mensaje: mensajeErrorSeguro(error) }
}

/** Corre una exportación hasta el final. Devuelve su estado final, o null si otra instancia la tiene. */
export async function procesarExportacion(id: number, ahora = new Date()): Promise<string | null> {
    return db.transaction(async (lock) => {
        const { rows } = (await lock.rawQuery('SELECT pg_try_advisory_xact_lock(?, ?) AS ok', [
            LOCK_EXPORTACION,
            id,
        ])) as { rows: Array<{ ok: boolean }> }
        if (!rows[0]?.ok) return null
        const f = await leerExportacion(id)
        if (!f) return null
        if (f.estado === 'generando') {
            await new TerminarExportacion().execute(
                {
                    id,
                    estado: 'fallida',
                    error_codigo: 'interrumpida',
                    error: 'Se detuvo a medio generar; vuelve a pedirla',
                },
                contexto(f, 'interrumpida'),
            )
            return 'fallida'
        }
        if (f.estado !== 'en_cola') return f.estado
        const inicio = await new IniciarExportacion().execute({ id }, contexto(f, 'iniciar'))
        if (!inicio.iniciada) {
            const actual = await leerExportacion(id)
            return actual?.estado ?? null
        }

        const { ruta, archivo } = rutaNueva(Number(f.empresa_id), id, ahora)
        let subida: Promise<number> | null = null
        try {
            // El .zip va en flujo al almacenamiento compartido mientras se escribe, con su sha256
            // (el del manifiesto es por archivo de dentro). El controlador solo publica el archivo
            // cuando el flujo termina bien (local: `.parcial` + enlace; S3: al completar la subida).
            const hash = createHash('sha256')
            const salida = new PassThrough()
            const conHash = new Transform({
                transform(trozo: Buffer, _c, listo) {
                    hash.update(trozo)
                    listo(null, trozo)
                },
            })
            // el generador destruye `salida` sin error si algo falla: la subida tiene que enterarse
            salida.once('error', (e) => conHash.destroy(e))
            salida.once('close', () => {
                if (!salida.writableFinished) conHash.destroy(new Error('La exportación se interrumpió'))
            })
            subida = archivosExportacion.guardar(ruta, salida.pipe(conHash), { tipo: 'application/zip' })
            subida.catch(() => undefined)
            const lectura = await db.transaction({ isolationLevel: 'repeatable read' })
            let resultado
            try {
                await lectura.rawQuery('SET TRANSACTION READ ONLY')
                resultado = await escribirExportacion(lectura, Number(f.empresa_id), salida, ahora)
            } catch (error) {
                salida.destroy(error as Error)
                throw error
            } finally {
                await lectura.rollback()
            }
            await subida
            await new TerminarExportacion().execute(
                {
                    id,
                    estado: 'lista',
                    archivo,
                    ruta,
                    tamano_bytes: resultado.tamano_bytes,
                    sha256: hash.digest('hex'),
                    filas: resultado.manifiesto.filas,
                    totales: resultado.manifiesto.totales,
                },
                contexto(f, 'terminar'),
            )
            return 'lista'
        } catch (error) {
            if (subida) await subida.catch(() => undefined)
            await archivosExportacion.borrar(ruta).catch(() => undefined)
            const e = errorDe(error)
            logger.warn({ exportacion: id, codigo: e.codigo, err: error }, 'exportaciones: fallida')
            await new TerminarExportacion().execute(
                { id, estado: 'fallida', error_codigo: e.codigo, error: e.mensaje },
                contexto(f, 'fallar'),
            )
            return 'fallida'
        }
    })
}

/** Exportaciones en cola y generándose sin dueño, la más vieja primero (barrido del worker). */
export async function exportacionesPendientes(): Promise<number[]> {
    const filas = (await db
        .from(TABLA_EXPORTACIONES)
        .whereIn('estado', ['en_cola', 'generando'])
        .orderBy('id')
        .limit(20)
        .select('id')) as Array<{ id: number }>
    return filas.map((f) => Number(f.id))
}
