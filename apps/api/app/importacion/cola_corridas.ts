import { randomUUID } from 'node:crypto'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { Queue, Worker, type RedisOptions } from 'bullmq'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import type { ContextoAccion } from '#shared/contexto'
import { ClavesPendientes, importar } from '#importacion/importador'
import { leerOrigen } from '#importacion/origenes/index'
import { leerSaldosAFavor } from '#importacion/origenes/wisphub'
import { ErrorWisphub } from '#importacion/origenes/wisphub_api'
import { clienteDeConexion, leerConexion } from '#importacion/conexiones'
import {
    aEntero,
    AvanceCorrida,
    existeEnAlmacenamiento,
    leerArchivo,
    leerArchivoCsv,
    leerCorrida,
    leerDelAlmacenamiento,
    conArchivoLocal,
    TABLA_CORRIDAS,
    type FilaCorrida,
} from '#importacion/corridas'
import type { Entidad } from '#importacion/canonico'
import { decimalDe, FORMATO_PUNTO } from '#importacion/montos'
import { ARCHIVOS, fuenteDeTablas, type TablaLeida } from '#importacion/origenes/csv'
import IniciarCorrida from '#importacion/actions/iniciar_corrida'
import TerminarCorrida from '#importacion/actions/terminar_corrida'
import { exportacionesPendientes, procesarExportacion } from '#importacion/exportacion/procesar'

/**
 * Cola BullMQ `importacion` (`node ace importacion:worker`, contenedor `importacion-worker`):
 *
 * | Job | Cuándo | Qué hace |
 * | --- | --- | --- |
 * | `corrida` | al pedirla (`POST /importacion/corridas`) | `IniciarCorrida` → importador (en seco o real) → `TerminarCorrida` |
 * | `exportacion` | al pedirla (`POST /exportaciones`, fase X) | `procesarExportacion`: genera el .zip portable de una empresa |
 * | `pendientes` | cada 30 s (`IMPORTACION_PENDIENTES_CADA_MS`) | corridas y exportaciones `en_cola` que Redis perdió y `corriendo`/`generando` cuyo worker murió |
 *
 * Lock: cada corrida toma un advisory lock de Postgres (`LOCK_CORRIDA`, id) mientras corre; si otra
 * instancia lo tiene, el disparo se omite (CLAUDE.md §6 y §14). Una corrida `corriendo` sin dueño del
 * lock es de un worker que murió: se cierra `fallida` (`interrumpida`; la importación es una sola
 * transacción, así que no guardó nada). Los jobs solo llaman acciones y el importador (regla 1).
 */

export const NOMBRE_COLA_IMPORTACION = 'importacion'
const LOCK_CORRIDA = 4171
const LOCK_CRON = 4172

function conexion(): RedisOptions {
    return {
        host: env.get('REDIS_HOST') ?? '127.0.0.1',
        port: env.get('REDIS_PORT') ?? 6379,
        password: env.get('REDIS_PASSWORD') || undefined,
        maxRetriesPerRequest: null,
    }
}

function prefijo() {
    return env.get('COLAS_PREFIJO') ?? 'argosisp'
}

let cola: Queue | null = null

function colaImportacion(): Queue {
    cola ??= new Queue(NOMBRE_COLA_IMPORTACION, { connection: conexion(), prefix: prefijo() })
    return cola
}

/** Despierta al worker para una corrida recién pedida. Si Redis falla, el barrido la toma igual. */
export async function encolarCorrida(id: number): Promise<void> {
    if (process.env.IMPORTACION_SIN_COLA === 'true') return
    try {
        await colaImportacion().add(
            'corrida',
            { id },
            {
                jobId: `corrida-${id}-${randomUUID()}`,
                removeOnComplete: { count: 100 },
                removeOnFail: { count: 200 },
            },
        )
    } catch (error) {
        logger.warn({ err: error, corrida: id }, 'importacion: no se pudo encolar; la toma el barrido')
    }
}

async function conLock<T>(clase: number, id: number, trabajo: () => Promise<T>): Promise<T | null> {
    return db.transaction(async (trx) => {
        const { rows } = (await trx.rawQuery('SELECT pg_try_advisory_xact_lock(?, ?) AS ok', [
            clase,
            id,
        ])) as {
            rows: Array<{ ok: boolean }>
        }
        if (!rows[0]?.ok) return null
        return trabajo()
    })
}

/** Quien pidió la corrida (su auditoría dice quién), canal `worker`, la empresa de la corrida. */
function contextoCorrida(c: FilaCorrida, paso: string): ContextoAccion {
    return {
        actor:
            c.creada_por === null
                ? { tipo: 'sistema', id: null }
                : { tipo: 'usuario', id: Number(c.creada_por) },
        canal: 'worker',
        requestId: `${c.request_id ?? 'importacion'}:corrida-${c.id}-${paso}`,
        empresaId: Number(c.empresa_id),
        empresasPermitidas: null,
    }
}

/** Código y mensaje de un error de la corrida para el panel. */
function errorDe(error: unknown): { codigo: string; mensaje: string } {
    if (error instanceof ClavesPendientes) return { codigo: 'claves_pendientes', mensaje: error.message }
    if (error instanceof ErrorWisphub) return { codigo: error.codigo, mensaje: error.message }
    const e = error as { code?: string; message?: string }
    if (e?.code === 'ENOENT') {
        return {
            codigo: 'archivo_no_disponible',
            mensaje: 'El archivo subido ya no está en el almacenamiento',
        }
    }
    return { codigo: 'error', mensaje: mensajeErrorSeguro(error) }
}

/** Lee el origen de la corrida (volcado del almacenamiento o la API de WispHub). */
async function leerFuenteCorrida(c: FilaCorrida, avance: AvanceCorrida) {
    avance.avanzar('leyendo', null, null)
    if (c.origen === 'csv') return leerArchivosCorrida(c, avance)
    if (c.origen !== 'wisphub') {
        const archivo = await leerArchivo(Number(c.volcado_id))
        if (!archivo || !(await existeEnAlmacenamiento(archivo.ruta))) {
            throw Object.assign(new Error('El volcado subido ya no está en el almacenamiento'), {
                code: 'ENOENT',
            })
        }
        const origen = c.origen
        const fuente = await conArchivoLocal(archivo.ruta, (ruta) => leerOrigen(origen, ruta))
        return { fuente, nombre: archivo.nombre }
    }
    const conexionGuardada = await leerConexion(db, Number(c.empresa_id), 'wisphub')
    if (!conexionGuardada) {
        throw new ErrorWisphub('wisphub_sin_conexion', 'La empresa ya no tiene conexión a WispHub guardada')
    }
    let saldosAFavor
    if (c.saldos_a_favor_id !== null) {
        const archivo = await leerArchivo(aEntero(c.saldos_a_favor_id)!)
        if (!archivo) throw Object.assign(new Error('El CSV de saldos ya no existe'), { code: 'ENOENT' })
        saldosAFavor = leerSaldosAFavor(await leerDelAlmacenamiento(archivo.ruta))
    }
    const desde = c.desde === null ? null : new Date(c.desde).toISOString().slice(0, 10)
    const fuente = await leerOrigen('wisphub', 'wisphub-api', {
        api: {
            cliente: clienteDeConexion(conexionGuardada),
            desde,
            inferirRedes: c.inferir_redes === null ? null : Number(c.inferir_redes),
            saldosAFavor,
            alAvanzar: (m) => avance.avanzar('leyendo', null, null, m),
        },
    })
    return { fuente, nombre: 'wisphub-api' }
}

/**
 * Origen `csv`: lee cada archivo subido (.csv o .xlsx) con el separador decimal de su archivo y arma
 * la fuente igual que `--origen=csv` por consola (`fuenteDeTablas`).
 */
async function leerArchivosCorrida(c: FilaCorrida, avance: AvanceCorrida) {
    const decimal = c.decimales ?? FORMATO_PUNTO
    const entradas = Object.entries(c.archivos ?? {}) as Array<[Entidad, number]>
    const tablas: Partial<Record<Entidad, TablaLeida>> = {}
    for (const [i, [entidad, id]] of entradas.entries()) {
        avance.avanzar('leyendo', i, entradas.length, ARCHIVOS[entidad])
        const archivo = await leerArchivo(Number(id))
        if (!archivo || archivo.entidad !== entidad || !(await existeEnAlmacenamiento(archivo.ruta))) {
            throw Object.assign(new Error(`${ARCHIVOS[entidad]} ya no está en el almacenamiento`), {
                code: 'ENOENT',
            })
        }
        tablas[entidad] = await leerArchivoCsv(
            { ruta: archivo.ruta, nombre: archivo.nombre, entidad },
            decimalDe(decimal, ARCHIVOS[entidad]),
        )
    }
    return { fuente: fuenteDeTablas(tablas, decimal), nombre: `archivos de ${c.sistema}` }
}

/**
 * Corre una corrida hasta el final (worker, barrido y pruebas). Devuelve su estado final, o null si
 * otra instancia la tiene.
 */
export async function procesarCorrida(
    id: number,
    opciones: {
        /** pruebas: la importación corre en un savepoint de esta transacción (quien llama la revierte) */
        trx?: TransactionClientContract
    } = {},
): Promise<string | null> {
    return conLock(LOCK_CORRIDA, id, async () => {
        const c = await leerCorrida(id)
        if (!c) return null
        if (c.estado === 'corriendo') {
            // tenemos el lock y sigue corriendo: su worker murió a media corrida
            await new TerminarCorrida().execute(
                {
                    id,
                    estado: 'fallida',
                    error_codigo: 'interrumpida',
                    error: 'Se detuvo a media corrida: nada se guardó. Vuelve a correrla',
                },
                contextoCorrida(c, 'interrumpida'),
            )
            return 'fallida'
        }
        if (c.estado !== 'en_cola') return c.estado
        const inicio = await new IniciarCorrida().execute({ id }, contextoCorrida(c, 'iniciar'))
        if (!inicio.iniciada) {
            const ahora = await leerCorrida(id)
            return ahora?.estado ?? null
        }

        const avance = new AvanceCorrida(id)
        try {
            const { fuente, nombre } = await leerFuenteCorrida(c, avance)
            const reporte = await importar(fuente, {
                sistema: c.sistema ?? c.origen,
                dryRun: c.en_seco,
                fuente: nombre,
                aceptarClavesNuevas: c.aceptar_claves_nuevas,
                empresa: Number(c.empresa_id),
                alAvanzar: (fase, hechos, cuantos) => avance.avanzar(fase, hechos, cuantos),
                contexto: contextoCorrida(c, 'importar'),
                trx: opciones.trx,
            })
            await avance.fin()
            await new TerminarCorrida().execute(
                { id, estado: 'terminada', reporte },
                contextoCorrida(c, 'terminar'),
            )
            return 'terminada'
        } catch (error) {
            await avance.fin()
            const e = errorDe(error)
            logger.warn({ corrida: id, codigo: e.codigo, err: error }, 'importacion: corrida fallida')
            await new TerminarCorrida().execute(
                { id, estado: 'fallida', error_codigo: e.codigo, error: e.mensaje },
                contextoCorrida(c, 'fallar'),
            )
            return 'fallida'
        }
    })
}

/** Despierta al worker para una exportación recién pedida. Si Redis falla, el barrido la toma igual. */
export async function encolarExportacion(id: number): Promise<void> {
    if (process.env.IMPORTACION_SIN_COLA === 'true') return
    try {
        await colaImportacion().add(
            'exportacion',
            { id },
            {
                jobId: `exportacion-${id}-${randomUUID()}`,
                removeOnComplete: { count: 100 },
                removeOnFail: { count: 200 },
            },
        )
    } catch (error) {
        logger.warn({ err: error, exportacion: id }, 'exportaciones: no se pudo encolar; la toma el barrido')
    }
}

/**
 * «Todo lo pendiente hasta ahora» (regla 6): corridas en cola y corriendo sin dueño, la más vieja
 * primero, y después las exportaciones en cola o generándose sin dueño.
 */
export async function procesarPendientesImportacion(): Promise<number> {
    const r = await conLock(LOCK_CRON, 0, async () => {
        const filas = (await db
            .from(TABLA_CORRIDAS)
            .whereIn('estado', ['en_cola', 'corriendo'])
            .orderBy('id')
            .limit(20)
            .select('id')) as Array<{ id: number }>
        for (const f of filas) await procesarCorrida(Number(f.id))
        const exportaciones = await exportacionesPendientes()
        for (const id of exportaciones) await procesarExportacion(id)
        return filas.length + exportaciones.length
    })
    return r ?? 0
}

/**
 * Un worker de la cola `importacion`. Puede haber varias instancias: el lock por corrida impide que
 * dos corran la misma y el índice único deja una sola activa por empresa.
 */
export function crearWorkerImportacion(): Worker {
    const worker = new Worker(
        NOMBRE_COLA_IMPORTACION,
        async (job) => {
            if (job.name === 'pendientes') return procesarPendientesImportacion()
            const id = Number((job.data as { id?: unknown }).id)
            if (!Number.isSafeInteger(id) || id <= 0) return null
            if (job.name === 'exportacion') return procesarExportacion(id)
            return procesarCorrida(id)
        },
        // una corrida a la vez por instancia: pesa en memoria
        { connection: conexion(), prefix: prefijo(), concurrency: 1, lockDuration: 120_000 },
    )
    worker.on('failed', (job, error) =>
        logger.warn({ jobId: job?.id, tipo: job?.name, err: error }, 'importacion: job fallido'),
    )
    worker.on('error', (error) => logger.error({ err: error }, 'Worker de importacion'))
    return worker
}

export async function iniciarWorkerImportacion(opciones: { cadaMs?: number } = {}) {
    const q = colaImportacion()
    await q.upsertJobScheduler(
        'pendientes',
        { every: opciones.cadaMs ?? env.get('IMPORTACION_PENDIENTES_CADA_MS') ?? 30_000 },
        {
            name: 'pendientes',
            data: {},
            opts: { removeOnComplete: { count: 50 }, removeOnFail: { count: 200 } },
        },
    )
    return { cola: q, worker: crearWorkerImportacion() }
}

export async function cerrarColaImportacion() {
    if (cola) await cola.close()
    cola = null
}
