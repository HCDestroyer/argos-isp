import { Queue, Worker, type Job, type RedisOptions } from 'bullmq'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import env from '#start/env'
import { contextoSistema } from '#shared/contexto'
import { planesTemporalesPendientes } from '#core/planes_temporales'
import IniciarPlanTemporal from '#core/actions/iniciar_plan_temporal'
import TerminarPlanTemporal from '#core/actions/terminar_plan_temporal'
import VencerCanjeIris, { type SalidaVencerCanjeIris } from '#integraciones/iris/actions/vencer_canje_iris'
import { canjeIrisPorRevisar } from '#integraciones/iris/desconexion'
import VencerReservaIp, { reservasIpVencidas } from '#core/actions/vencer_reserva_ip'
import { promocionesPendientes } from '#core/promociones_velocidad'
import AbrirTramoPromocion from '#core/actions/abrir_tramo_promocion'
import CerrarTramoPromocion from '#core/actions/cerrar_tramo_promocion'
import EvaluarFallasGenerales, {
    type SalidaEvaluarFallasGenerales,
} from '#network/actions/evaluar_fallas_generales'
import BorrarIdentidadesCliente, {
    clientesConIdentidadVencida,
} from '#core/actions/borrar_identidades_cliente'
import { correrJobCron } from '#monitoreo/crons/corridas'
import { procesarMovimientosPuntos } from '#network/red_acceso/cola_movimientos'

/**
 * Crons del núcleo (A1) con BullMQ. Los atiende `node ace eventos:relay` (proceso de A1 que ya
 * corre en cada instalación); `--sin-crons` los apaga en ese proceso.
 *
 * | Job | Cada | Qué hace |
 * | --- | --- | --- |
 * | `planes_temporales` | 1 min | Termina los planes temporales activos con `fin ≤ ahora` y luego inicia los programados con `inicio ≤ ahora` (todo lo pendiente hasta ahora, nunca "los de hoy") |
 * | `reservas_ip_vencidas` | 1 h | Contrato Iris 0.10.0 §3.4.1 (A38): libera la IP reservada en sitio de los servicios que siguen pendientes 30 días después (`servicios.vencer_reserva_ip`, uno por servicio) |
 * | `identidades_vencidas` | 24 h | Contrato Iris 0.10.0 §3.4.3 (A41): borra la identidad (fotos y documento) de los clientes retirados hace más de 12 meses (`clientes.borrar_identidades`) |
 * | `promociones_velocidad` | 1 min | Decisión del PM 18: cierra los tramos de promociones de velocidad con `fin ≤ ahora` y abre el tramo de ahora de cada asignación vigente que aún no se abrió (clave única `promocion + servicio + inicio`) |
 * | `fallas_generales` | 1 min | Decisión del PM 31: abre, amplía y cierra incidentes de falla general (`incidentes_red.evaluar`) |
 * | `puntos_acceso_movimientos` | 30 s (y al aceptar uno) | `contratos/antenas.md` §8: mueve a su router nuevo los servicios pendientes de cada movimiento de punto de acceso en curso (`puntos_acceso.mover_servicio`, uno por servicio, lock por punto) y cierra el movimiento (`puntos_acceso.cerrar_movimiento`) |
 * | `iris_canjes_sin_uso` | 5 min | Contrato Iris 0.6.3: confirma el canje del conector Iris cuyo `atk_` ya se usó y revoca (desconectando el conector) el que lleva 24 h sin uso. Solo llama a `iris.vencer_canje` si hay algo que hacer |
 *
 * Lock: el worker tiene concurrencia 1 y el job toma un advisory lock de Postgres
 * (`pg_try_advisory_xact_lock`) mientras corre; si otra instancia lo tiene, el disparo se omite.
 * Idempotencia: cada plan temporal es su propia clave (`plan_temporal:<id>` + su estado): la acción
 * solo actúa si la fila sigue `programado`/`activo`, así repetir la corrida no duplica eventos.
 * Cada plan va en su propia transacción: uno que falla queda auditado y no frena a los demás.
 */

export const NOMBRE_COLA_CORE = 'core-cron'

export const CRONS_CORE = {
    planes_temporales: 60_000,
    promociones_velocidad: 60_000,
    fallas_generales: 60_000,
    puntos_acceso_movimientos: 30_000,
    iris_canjes_sin_uso: 5 * 60_000,
    reservas_ip_vencidas: 60 * 60_000,
    identidades_vencidas: 24 * 60 * 60_000,
} as const
export type NombreCronCore = keyof typeof CRONS_CORE

export interface OpcionesColaCore {
    conexion?: RedisOptions
    /** prefijo de claves en Redis; las pruebas usan uno propio */
    prefijo?: string
}

function conexionRedis(): RedisOptions {
    return {
        host: env.get('REDIS_HOST') ?? '127.0.0.1',
        port: env.get('REDIS_PORT') ?? 6379,
        password: env.get('REDIS_PASSWORD') || undefined,
        maxRetriesPerRequest: null,
    }
}

function prefijo(opciones: OpcionesColaCore) {
    return opciones.prefijo ?? env.get('COLAS_PREFIJO') ?? 'argosisp'
}

/** Registra (o actualiza) los job schedulers del núcleo. Devuelve la cola para cerrarla al salir. */
export async function programarCronsCore(opciones: OpcionesColaCore = {}): Promise<Queue> {
    const cola = new Queue(NOMBRE_COLA_CORE, {
        connection: opciones.conexion ?? conexionRedis(),
        prefix: prefijo(opciones),
    })
    for (const [nombre, cada] of Object.entries(CRONS_CORE)) {
        await cola.upsertJobScheduler(
            nombre,
            { every: cada },
            {
                name: nombre,
                data: {},
                opts: { removeOnComplete: { count: 100 }, removeOnFail: { count: 500 } },
            },
        )
    }
    return cola
}

/** Espacio de los advisory locks de los crons del núcleo. */
const LOCK_CRON_CORE = 4001

async function conLock<T>(
    nombre: string,
    trabajo: () => Promise<T>,
): Promise<{ omitido: boolean; resultado?: T }> {
    return db.transaction(async (trx) => {
        const { rows } = (await trx.rawQuery('SELECT pg_try_advisory_xact_lock(?, hashtext(?)) AS ok', [
            LOCK_CRON_CORE,
            nombre,
        ])) as { rows: Array<{ ok: boolean }> }
        if (!rows[0]?.ok) return { omitido: true }
        return { omitido: false, resultado: await trabajo() }
    })
}

export interface ResultadoPlanesTemporales {
    terminados: number[]
    iniciados: number[]
    fallidos: number[]
}

/**
 * Procesa los planes temporales pendientes hasta `ahora`: primero termina (el servicio vuelve a su
 * plan base) y después inicia. Solo llama acciones (regla 1).
 */
export async function procesarPlanesTemporales(ahora: Date = new Date()): Promise<ResultadoPlanesTemporales> {
    const ctx = contextoSistema('cron', `core-planes_temporales-${ahora.toISOString()}`)
    const { porTerminar, porIniciar } = await planesTemporalesPendientes(ahora)
    const resultado: ResultadoPlanesTemporales = { terminados: [], iniciados: [], fallidos: [] }
    for (const id of porTerminar) {
        try {
            const salida = await new TerminarPlanTemporal().execute({ id, ahora }, ctx)
            if (salida.estado === 'terminado') resultado.terminados.push(id)
        } catch (error) {
            resultado.fallidos.push(id)
            logger.error({ err: error, plan_temporal_id: id }, 'No se pudo terminar el plan temporal')
        }
    }
    for (const id of porIniciar) {
        try {
            const salida = await new IniciarPlanTemporal().execute({ id, ahora }, ctx)
            if (salida.estado === 'activo') resultado.iniciados.push(id)
        } catch (error) {
            resultado.fallidos.push(id)
            logger.error({ err: error, plan_temporal_id: id }, 'No se pudo iniciar el plan temporal')
        }
    }
    return resultado
}

export interface ResultadoPromociones {
    abiertos: number[]
    cerrados: number[]
    fallidos: string[]
}

/** Tramos de promociones de velocidad pendientes hasta `ahora`: primero cierra y después abre. */
export async function procesarPromocionesVelocidad(ahora: Date = new Date()): Promise<ResultadoPromociones> {
    const ctx = contextoSistema('cron', `core-promociones_velocidad-${ahora.toISOString()}`)
    const { porCerrar, porAbrir } = await promocionesPendientes(ahora)
    const resultado: ResultadoPromociones = { abiertos: [], cerrados: [], fallidos: [] }
    for (const id of porCerrar) {
        try {
            const salida = await new CerrarTramoPromocion().execute(
                { tramo_id: id, motivo: 'fin', ahora },
                ctx,
            )
            if (salida.cerrado) resultado.cerrados.push(id)
        } catch (error) {
            resultado.fallidos.push(`tramo:${id}`)
            logger.error({ err: error, tramo_id: id }, 'No se pudo cerrar el tramo de promoción')
        }
    }
    for (const p of porAbrir) {
        try {
            const salida = await new AbrirTramoPromocion().execute(
                { promocion_id: p.promocion_id, servicio_id: p.servicio_id, ahora },
                ctx,
            )
            if (salida.tramo_id) resultado.abiertos.push(salida.tramo_id)
        } catch (error) {
            resultado.fallidos.push(`${p.promocion_id}:${p.servicio_id}`)
            logger.error({ err: error, ...p }, 'No se pudo abrir el tramo de promoción')
        }
    }
    return resultado
}

/** Fallas generales de red hasta `ahora` (una acción: abre, amplía y cierra incidentes). */
export async function procesarFallasGenerales(
    ahora: Date = new Date(),
): Promise<SalidaEvaluarFallasGenerales> {
    const ctx = contextoSistema('cron', `core-fallas_generales-${ahora.toISOString()}`)
    return new EvaluarFallasGenerales().execute({ ahora }, ctx)
}

/**
 * Canje del conector Iris pendiente de confirmar hasta `ahora` (contrato Iris 0.6.3). La fila es
 * una sola; la acción vuelve a leerla bloqueada. null si no había nada que hacer.
 */
export async function procesarCanjesIrisSinUso(
    ahora: Date = new Date(),
): Promise<SalidaVencerCanjeIris | null> {
    if (!(await canjeIrisPorRevisar(ahora))) return null
    const ctx = contextoSistema('cron', `core-iris_canjes_sin_uso-${ahora.toISOString()}`)
    return new VencerCanjeIris().execute({ ahora }, ctx)
}

export interface ResultadoReservasIp {
    liberadas: number[]
    fallidas: number[]
}

/** Reservas de IP en sitio vencidas hasta `ahora` (todo lo pendiente, nunca «las de hoy»). */
export async function procesarReservasIpVencidas(ahora: Date = new Date()): Promise<ResultadoReservasIp> {
    const ctx = contextoSistema('cron', `core-reservas_ip_vencidas-${ahora.toISOString()}`)
    const resultado: ResultadoReservasIp = { liberadas: [], fallidas: [] }
    for (const id of await reservasIpVencidas(ahora)) {
        try {
            const salida = await new VencerReservaIp().execute({ id, ahora }, ctx)
            if (salida.liberada) resultado.liberadas.push(id)
        } catch (error) {
            resultado.fallidas.push(id)
            logger.error({ err: error, servicio_id: id }, 'No se pudo liberar la reserva de IP')
        }
    }
    return resultado
}

/** Identidades de clientes retirados hace más de 12 meses (todo lo vencido hasta `ahora`). */
export async function procesarIdentidadesVencidas(ahora: Date = new Date()): Promise<{ clientes: number[] }> {
    const ctx = contextoSistema('cron', `core-identidades_vencidas-${ahora.toISOString()}`)
    const clientes: number[] = []
    for (const id of await clientesConIdentidadVencida(ahora)) {
        try {
            const salida = await new BorrarIdentidadesCliente().execute({ cliente_id: id, ahora }, ctx)
            if (salida.borradas > 0) clientes.push(id)
        } catch (error) {
            logger.error({ err: error, cliente_id: id }, 'No se pudo borrar la identidad del cliente')
        }
    }
    return { clientes }
}

/** Ejecuta un cron del núcleo por nombre con su lock (lo usa el worker; las pruebas lo llaman directo). */
export async function ejecutarCronCore(
    nombre: 'planes_temporales',
    ahora?: Date,
): Promise<{ omitido: boolean; resultado?: ResultadoPlanesTemporales }>
export async function ejecutarCronCore(
    nombre: 'iris_canjes_sin_uso',
    ahora?: Date,
): Promise<{ omitido: boolean; resultado?: SalidaVencerCanjeIris | null }>
export async function ejecutarCronCore(
    nombre: string,
    ahora?: Date,
): Promise<{ omitido: boolean; resultado?: unknown }>
export async function ejecutarCronCore(nombre: string, ahora: Date = new Date()) {
    switch (nombre) {
        case 'planes_temporales':
            return conLock(nombre, () => procesarPlanesTemporales(ahora))
        case 'promociones_velocidad':
            return conLock(nombre, () => procesarPromocionesVelocidad(ahora))
        case 'fallas_generales':
            return conLock(nombre, () => procesarFallasGenerales(ahora))
        case 'iris_canjes_sin_uso':
            return conLock(nombre, () => procesarCanjesIrisSinUso(ahora))
        case 'reservas_ip_vencidas':
            return conLock(nombre, () => procesarReservasIpVencidas(ahora))
        case 'identidades_vencidas':
            return conLock(nombre, () => procesarIdentidadesVencidas(ahora))
        case 'puntos_acceso_movimientos':
            // el lock fino es por punto de acceso (`procesarMovimiento`); este evita dos barridos a la vez
            return conLock(nombre, () => procesarMovimientosPuntos())
        default:
            throw new Error(`Cron del núcleo desconocido: ${nombre}`)
    }
}

export function crearWorkerCore(opciones: OpcionesColaCore = {}) {
    const worker = new Worker(
        NOMBRE_COLA_CORE,
        // corrida anotada en «Tareas programadas» (`core.cron_corridas`)
        (job: Job) => correrJobCron(NOMBRE_COLA_CORE, job, () => ejecutarCronCore(job.name)),
        {
            connection: opciones.conexion ?? conexionRedis(),
            prefix: prefijo(opciones),
            concurrency: 1,
        },
    )
    worker.on('completed', (job, salida) =>
        logger.debug({ cron: job.name, salida }, 'Cron del núcleo terminado'),
    )
    worker.on('failed', (job, error) =>
        logger.error({ cron: job?.name, err: error }, 'Cron del núcleo falló'),
    )
    worker.on('error', (error) => logger.error({ err: error }, 'Worker del núcleo'))
    return worker
}
