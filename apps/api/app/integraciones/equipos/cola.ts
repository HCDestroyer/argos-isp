import { randomUUID } from 'node:crypto'
import { Queue, Worker, type RedisOptions } from 'bullmq'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import { contextoSistema } from '#shared/contexto'
import { Problema } from '#shared/errores'
import PrepararAprovisionamiento from '#integraciones/equipos/actions/preparar_aprovisionamiento'
import ActivarAprovisionamiento from '#integraciones/equipos/actions/activar_aprovisionamiento'
import FallarAprovisionamiento from '#integraciones/equipos/actions/fallar_aprovisionamiento'
import ResolverPasoIptv from '#integraciones/equipos/actions/resolver_paso_iptv'
import { leerAprovisionamiento } from '#integraciones/equipos/aprovisionamientos'
import { resultadoPasoNodo } from '#core/iptv_aprovisionamiento'
import AplicarWifi from '#integraciones/equipos/actions/aplicar_wifi'
import TraerElementoSmartOlt from '#integraciones/equipos/actions/traer_elemento_smartolt'
import CerrarTraidaSmartOlt from '#integraciones/equipos/actions/cerrar_traida_smartolt'
import { elementosDe, leerTraida, type FilaTraida } from '#integraciones/equipos/smartolt_traidas'
import ProcesarOrdenesCatv from '#integraciones/equipos/actions/procesar_ordenes_catv'
import type { ContextoAccion } from '#shared/contexto'

/**
 * Cola BullMQ `equipos` (`node ace equipos:worker`):
 *
 * | Job | Cuándo | Qué hace |
 * | --- | --- | --- |
 * | `aprovisionar` | al aceptar (`jobId` `aprov-<id>`) | `PrepararAprovisionamiento` → `ActivarAprovisionamiento` (o `FallarAprovisionamiento`); con paso Nodo (0.17.0), después `ResolverPasoIptv` cuando sus envíos a Nodo terminan |
 * | `wifi` | al aceptar (`jobId` `wifi-<id>`) | `AplicarWifi` |
 * | `traer` | al aceptar o reintentar una traída de SmartOLT (`jobId` `traer-<id>`) | `TraerElementoSmartOlt` por cada elemento pendiente → `CerrarTraidaSmartOlt` |
 * | `catv` | al crear una orden de CATV (`jobId` `catv-0-…`) | `procesarCatv`: las órdenes de CATV vencidas (T3b/T3c) |
 * | `pendientes` | cada 30 s (`EQUIPOS_PENDIENTES_CADA_MS`) | todo lo `en_proceso` con `proximo_intento_en` vencido (reintentos, traídas y lo que se perdió en Redis) |
 *
 * Lock: cada pedido toma un advisory lock de Postgres (`LOCK_EQUIPOS`, id del pedido); si otra
 * instancia lo tiene, el disparo se omite. El cron toma además su propio lock. Los jobs solo llaman
 * acciones (regla 1).
 */

export const NOMBRE_COLA_EQUIPOS = 'equipos'
const LOCK_EQUIPOS = 4161
const LOCK_WIFI = 4162
const LOCK_CRON = 4163
const LOCK_TRAIDA = 4164
const LOCK_CATV = 4165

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
export async function fijarPrefijoColaEquipos(p: string | null) {
    prefijoFijado = p
    if (cola) await cola.close()
    cola = null
}

function colaEquipos(): Queue {
    cola ??= new Queue(NOMBRE_COLA_EQUIPOS, { connection: conexion(), prefix: prefijo() })
    return cola
}

/** Despierta al worker para un pedido recién aceptado. Si Redis falla, el cron lo toma igual. */
export async function encolarEquipos(
    tipo: 'aprovisionar' | 'wifi' | 'traer' | 'catv',
    id: number,
): Promise<void> {
    if (process.env.EQUIPOS_SIN_COLA === 'true') return
    await colaEquipos().add(
        tipo,
        { id },
        {
            jobId: `${tipo === 'aprovisionar' ? 'aprov' : tipo}-${id}-${randomUUID()}`,
            removeOnComplete: { count: 200 },
            removeOnFail: { count: 500 },
        },
    )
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

/** Lleva un aprovisionamiento lo más lejos que se pueda ahora (worker, cron y pruebas). */
export async function procesarAprovisionamiento(id: number): Promise<string | null> {
    return conLock(LOCK_EQUIPOS, id, async () => {
        const ctx = contextoSistema('worker', `aprovisionamiento-${id}-${Date.now()}`)
        // 0.17.0: ya activado y esperando a Nodo. Mientras los envíos siguen en la cola solo se lee (sin
        // auditoría por vuelta); con el resultado final, `equipos.resolver_paso_iptv` lo cierra
        const fila = await leerAprovisionamiento(id)
        if (fila?.estado === 'en_proceso' && fila.iptv?.envios && fila.iptv.desde) {
            const r = await resultadoPasoNodo(db.connection(), fila.iptv.envios, new Date(fila.iptv.desde))
            if (r.estado === 'pendiente') return 'esperando_nodo'
            const resuelto = await new ResolverPasoIptv().execute({ id }, ctx)
            return resuelto.estado
        }
        const r = await new PrepararAprovisionamiento().execute({ id }, ctx)
        if (r.resultado !== 'activar') return r.resultado
        try {
            // `en_proceso` (0.17.0): activado, esperando el paso Nodo
            const activado = await new ActivarAprovisionamiento().execute({ id }, ctx)
            return activado.estado
        } catch (error) {
            // solo errores de negocio (Problema): uno inesperado se relanza y el cron reintenta
            if (!(error instanceof Problema) || error.status >= 500) throw error
            await new FallarAprovisionamiento().execute(
                { id, codigo: error.tipo.split(':').pop() ?? null, detalle: error.detalle ?? error.message },
                ctx,
            )
            return 'fallido'
        }
    })
}

export async function procesarWifi(id: number): Promise<string | null> {
    return conLock(LOCK_WIFI, id, async () => {
        const ctx = contextoSistema('worker', `wifi-${id}-${Date.now()}`)
        const r = await new AplicarWifi().execute({ id }, ctx)
        return r.resultado
    })
}

/**
 * El contexto de una traída en el worker: quien la pidió (su auditoría dice quién), canal `worker` y la
 * empresa activa de entonces. El alcance se revisó al aceptar.
 */
function contextoTraida(traida: FilaTraida): ContextoAccion {
    return {
        actor:
            traida.creada_por_id === null
                ? { tipo: 'sistema', id: null }
                : { tipo: 'usuario', id: Number(traida.creada_por_id) },
        canal: 'worker',
        requestId: `${traida.request_id ?? 'traida'}:traer-${traida.id}-${Date.now()}`,
        empresaId: Number(traida.empresa_activa_id),
        empresasPermitidas: null,
    }
}

/** Lleva una traída de SmartOLT hasta el final (worker, cron y pruebas): un elemento a la vez, en orden. */
export async function procesarTraida(id: number): Promise<string | null> {
    return conLock(LOCK_TRAIDA, id, async () => {
        const traida = await leerTraida(id)
        if (!traida || traida.estado !== 'en_proceso') return traida?.estado ?? null
        const ctx = contextoTraida(traida)
        for (const e of await elementosDe(id)) {
            if (e.estado !== 'pendiente') continue
            await new TraerElementoSmartOlt().execute({ elemento_id: e.id }, ctx)
        }
        const r = await new CerrarTraidaSmartOlt().execute({ id }, ctx)
        return r.estado
    })
}

/**
 * Órdenes de CATV vencidas (lotes T3b y T3c, `contratos/tipos-servicio.md` §5.2): un solo worker a la vez
 * (advisory lock `LOCK_CATV`; otra copia lo omite) y, dentro, `FOR UPDATE SKIP LOCKED` por orden. Una
 * llamada a `catv.procesar_ordenes` por instancia de SmartOLT (para mandar en lote) y una por orden del ACS.
 */
export async function procesarCatv(ahora = new Date()): Promise<number | null> {
    return conLock(LOCK_CATV, 0, async () => {
        const filas = (await db
            .from('integraciones.catv_ordenes')
            .whereIn('estado', ['pendiente', 'en_curso'])
            .where('proximo_intento_en', '<=', ahora)
            .orderBy('id')
            .limit(5000)
            .select('id', 'via', 'smartolt_instancia_id')) as Array<{
            id: number
            via: 'smartolt' | 'acs'
            smartolt_instancia_id: number | null
        }>
        const grupos = new Map<string, number[]>()
        for (const f of filas) {
            const clave = f.via === 'acs' ? `acs-${f.id}` : `smartolt-${f.smartolt_instancia_id ?? 0}`
            grupos.set(clave, [...(grupos.get(clave) ?? []), Number(f.id)])
        }
        for (const [clave, ids] of grupos) {
            const ctx = contextoSistema('worker', `catv-${clave}-${Date.now()}`)
            try {
                await new ProcesarOrdenesCatv().execute({ orden_ids: ids }, ctx)
            } catch (error) {
                // una instancia o un equipo que falla no detiene a los demás; el cron vuelve a intentarlo
                logger.warn({ err: error, grupo: clave }, 'catv: no se pudieron procesar las órdenes')
            }
        }
        return filas.length
    })
}

/** «Todo lo pendiente hasta ahora» (regla 6): pedidos `en_proceso` con su próximo intento vencido. */
export async function procesarPendientesEquipos(
    ahora = new Date(),
): Promise<{ aprovisionamientos: number; wifi: number; traidas: number; catv: number }> {
    const r = await conLock(LOCK_CRON, 0, async () => {
        const aprov = (await db
            .from('integraciones.aprovisionamientos')
            .where('estado', 'en_proceso')
            .where('proximo_intento_en', '<=', ahora)
            .orderBy('proximo_intento_en')
            .limit(50)
            .select('id')) as Array<{ id: number }>
        for (const a of aprov) await procesarAprovisionamiento(Number(a.id))
        const wifi = (await db
            .from('integraciones.wifi_solicitudes')
            .where('estado', 'en_proceso')
            .where('proximo_intento_en', '<=', ahora)
            .orderBy('proximo_intento_en')
            .limit(50)
            .select('id')) as Array<{ id: number }>
        for (const w of wifi) await procesarWifi(Number(w.id))
        const traidas = (await db
            .from('integraciones.smartolt_traidas')
            .where('estado', 'en_proceso')
            .where('proximo_intento_en', '<=', ahora)
            .orderBy('proximo_intento_en')
            .limit(20)
            .select('id')) as Array<{ id: number }>
        for (const t of traidas) await procesarTraida(Number(t.id))
        const catv = (await procesarCatv(ahora)) ?? 0
        return { aprovisionamientos: aprov.length, wifi: wifi.length, traidas: traidas.length, catv }
    })
    return r ?? { aprovisionamientos: 0, wifi: 0, traidas: 0, catv: 0 }
}

/**
 * Un worker de la cola `equipos`. Puede haber varias instancias (varios contenedores
 * `equipos-worker`, crecimiento horizontal): BullMQ reparte los jobs y el advisory lock por pedido
 * impide que dos instancias trabajen el mismo pedido a la vez (la segunda lo omite).
 */
export function crearWorkerEquipos(opciones: { concurrencia?: number } = {}): Worker {
    const worker = new Worker(
        NOMBRE_COLA_EQUIPOS,
        async (job) => {
            if (job.name === 'pendientes') return procesarPendientesEquipos()
            if (job.name === 'catv') return procesarCatv()
            const id = Number((job.data as { id?: unknown }).id)
            if (!Number.isSafeInteger(id) || id <= 0) return null
            if (job.name === 'traer') return procesarTraida(id)
            return job.name === 'wifi' ? procesarWifi(id) : procesarAprovisionamiento(id)
        },
        { connection: conexion(), prefix: prefijo(), concurrency: opciones.concurrencia ?? 2 },
    )
    worker.on('failed', (job, error) =>
        logger.warn({ jobId: job?.id, tipo: job?.name, err: error }, 'equipos: job fallido'),
    )
    worker.on('error', (error) => logger.error({ err: error }, 'Worker de equipos'))
    return worker
}

export async function iniciarWorkerEquipos(opciones: { cadaMs?: number } = {}) {
    const q = colaEquipos()
    await q.upsertJobScheduler(
        'pendientes',
        { every: opciones.cadaMs ?? Number(process.env.EQUIPOS_PENDIENTES_CADA_MS ?? 30_000) },
        {
            name: 'pendientes',
            data: {},
            opts: { removeOnComplete: { count: 50 }, removeOnFail: { count: 200 } },
        },
    )
    return { cola: q, worker: crearWorkerEquipos() }
}
