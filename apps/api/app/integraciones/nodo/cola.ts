import { randomUUID } from 'node:crypto'
import { Queue, Worker, type RedisOptions } from 'bullmq'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import { procesarClaveNodo, procesarPendientesNodo } from '#integraciones/nodo/envios'

/**
 * Cola BullMQ `nodo` (`node ace nodo:worker`):
 *
 * | Job | Cuándo | Qué hace |
 * | --- | --- | --- |
 * | `clave` | al confirmar la transacción que encoló una llamada | entrega en orden lo pendiente de esa clave (`servicio:<id>` o `plan:<id>`) |
 * | `pendientes` | cada 30 s (`NODO_PENDIENTES_CADA_MS`), un solo job por repetición (scheduler de BullMQ) | todo lo pendiente con su reintento vencido y lo que se perdió en Redis |
 *
 * Varias instancias (regla 14): BullMQ reparte los jobs y el advisory lock por clave de
 * `procesarClaveNodo` impide que dos trabajen la misma clave a la vez. La fila en Postgres es la
 * fuente de verdad: si Redis falla al encolar, `pendientes` la toma.
 */

export const NOMBRE_COLA_NODO = 'nodo'

function conexion(): RedisOptions {
    return {
        host: env.get('REDIS_HOST') ?? '127.0.0.1',
        port: env.get('REDIS_PORT') ?? 6379,
        password: env.get('REDIS_PASSWORD') || undefined,
        maxRetriesPerRequest: null,
    }
}

let prefijoFijado: string | null = null

function prefijo() {
    return prefijoFijado ?? env.get('COLAS_PREFIJO') ?? 'argosisp'
}

let cola: Queue | null = null

/** Pruebas: otro prefijo de Redis para la cola (y cierra la cola abierta con el anterior). */
export async function fijarPrefijoColaNodo(p: string | null) {
    prefijoFijado = p
    if (cola) await cola.close()
    cola = null
}

export function colaNodo(): Queue {
    cola ??= new Queue(NOMBRE_COLA_NODO, { connection: conexion(), prefix: prefijo() })
    return cola
}

/** Despierta al worker para una clave recién encolada. Si Redis falla, `pendientes` la toma igual. */
export async function despertarNodo(empresaId: number, clave: string): Promise<void> {
    if (process.env.NODO_SIN_COLA === 'true') return
    try {
        await colaNodo().add(
            'clave',
            { empresa_id: empresaId, clave },
            {
                jobId: `clave-${empresaId}-${clave.replace(/:/g, '-')}-${randomUUID()}`,
                removeOnComplete: { count: 200 },
                removeOnFail: { count: 500 },
            },
        )
    } catch (error) {
        logger.warn({ err: error, empresa_id: empresaId, clave }, 'nodo: no se pudo despertar al worker')
    }
}

export function crearWorkerNodo(opciones: { concurrencia?: number } = {}): Worker {
    const worker = new Worker(
        NOMBRE_COLA_NODO,
        async (job) => {
            if (job.name === 'pendientes') return procesarPendientesNodo()
            const datos = job.data as { empresa_id?: unknown; clave?: unknown }
            const empresaId = Number(datos.empresa_id)
            if (!Number.isSafeInteger(empresaId) || empresaId <= 0 || typeof datos.clave !== 'string') {
                return null
            }
            return procesarClaveNodo(empresaId, datos.clave)
        },
        { connection: conexion(), prefix: prefijo(), concurrency: opciones.concurrencia ?? 4 },
    )
    worker.on('failed', (job, error) =>
        logger.warn({ jobId: job?.id, tipo: job?.name, err: error }, 'nodo: job fallido'),
    )
    worker.on('error', (error) => logger.error({ err: error }, 'Worker de nodo'))
    return worker
}

/**
 * Agenda el job repetible `pendientes` (scheduler de BullMQ) en una cola propia, con el prefijo que se
 * pida. La usa el worker al arrancar y la prueba del catálogo de crons.
 */
export async function programarCronsNodo(
    opciones: { prefijo?: string; cadaMs?: number } = {},
): Promise<Queue> {
    const q = new Queue(NOMBRE_COLA_NODO, {
        connection: conexion(),
        prefix: opciones.prefijo ?? prefijo(),
    })
    await q.upsertJobScheduler(
        'pendientes',
        { every: opciones.cadaMs ?? Number(process.env.NODO_PENDIENTES_CADA_MS ?? 30_000) },
        {
            name: 'pendientes',
            data: {},
            opts: { removeOnComplete: { count: 50 }, removeOnFail: { count: 200 } },
        },
    )
    return q
}

export async function iniciarWorkerNodo(opciones: { cadaMs?: number } = {}) {
    const programada = await programarCronsNodo({ cadaMs: opciones.cadaMs })
    await programada.close()
    return { cola: colaNodo(), worker: crearWorkerNodo() }
}
