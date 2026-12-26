import { Queue, Worker, type Job, type RedisOptions } from 'bullmq'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import { contextoSistema } from '#shared/contexto'
import EnviarCodigoPortal, {
    type EntradaEnviarCodigo,
    type ResultadoEnviarCodigo,
} from '#portal/actions/enviar_codigo'

/**
 * Cola BullMQ `portal-codigos` (PORTAL-6, auditoría de dic. 2026). `POST /portal/codigo` con
 * `identificador` ya no envía el código dentro de la petición: si el identificador es de un cliente
 * encola `enviar` y responde la solicitud ciega, igual que cuando no existe. El worker (dentro de
 * `node ace notify:worker`, que ya carga la configuración de canales) corre `portal.enviar_codigo`:
 * genera el código, guarda su hash con la `solicitud` de la respuesta y lo manda al destino registrado.
 *
 * - `jobId = codigo-<solicitud>`: encolar dos veces no duplica el job y BullMQ lo procesa en una sola
 *   instancia a la vez (lock del job). La acción además es idempotente por `solicitud` (UNIQUE en
 *   `core.portal_codigos`): un reintento después de un envío que sí salió no manda otro código.
 * - El código nunca viaja por Redis: el job solo lleva el cliente, la solicitud, el vencimiento y la IP.
 * - Si el canal falla, la acción audita el error (regla 9) y el job se reintenta
 *   (`PORTAL_CODIGO_ENVIO_INTENTOS`, 3 por defecto, backoff exponencial desde 5 s); vencida la
 *   solicitud ya no se envía.
 */

export const NOMBRE_COLA_CODIGOS = 'portal-codigos'

/** Lo que lleva cada job (nunca el código). */
export interface DatosEnvioCodigo extends EntradaEnviarCodigo {
    /** request_id de la petición que lo pidió: une las filas de auditoría de los dos lados */
    request_id: string
}

/** Tope de espera de Redis al encolar: la petición no se cuelga si Redis no responde. */
const ESPERA_REDIS_MS = 1000

function conexion(): RedisOptions {
    return {
        host: env.get('REDIS_HOST') ?? '127.0.0.1',
        port: env.get('REDIS_PORT') ?? 6379,
        password: env.get('REDIS_PASSWORD') || undefined,
        maxRetriesPerRequest: null,
    }
}

function prefijo(): string {
    return env.get('COLAS_PREFIJO') ?? 'argosisp'
}

let cola: Queue | null = null

export function colaCodigosPortal(): Queue {
    if (!cola) {
        cola = new Queue(NOMBRE_COLA_CODIGOS, { connection: conexion(), prefix: prefijo() })
        app.terminating(() => cerrarColaCodigosPortal())
    }
    return cola
}

export function jobIdCodigo(solicitud: string): string {
    return `codigo-${solicitud}`
}

function intentos(): number {
    const valor = Number(process.env.PORTAL_CODIGO_ENVIO_INTENTOS ?? 3)
    return Number.isSafeInteger(valor) && valor >= 1 ? valor : 3
}

function conTope<T>(promesa: Promise<T>): Promise<T> {
    let temporizador: NodeJS.Timeout | undefined
    const tope = new Promise<never>((_, rechazar) => {
        temporizador = setTimeout(() => rechazar(new Error('Redis no respondió a tiempo')), ESPERA_REDIS_MS)
    })
    return Promise.race([promesa, tope]).finally(() => clearTimeout(temporizador))
}

export type ResultadoEncolar = 'encolado' | 'sin_cliente' | 'no_encolado'

/**
 * Encola el envío si hay cliente. Sin cliente hace igual una ida y vuelta a la misma cola (busca un
 * job que no existe) para que las dos respuestas tarden lo mismo. Nunca lanza: si Redis falla lo
 * registra y la petición responde igual (sin enumeración).
 */
export async function encolarEnvioCodigo(
    datos: DatosEnvioCodigo | null,
    solicitud: string,
): Promise<ResultadoEncolar> {
    try {
        if (!datos) {
            await conTope(colaCodigosPortal().getJob(jobIdCodigo(solicitud)))
            return 'sin_cliente'
        }
        await conTope(
            colaCodigosPortal().add('enviar', datos, {
                jobId: jobIdCodigo(datos.solicitud),
                attempts: intentos(),
                backoff: { type: 'exponential', delay: 5000 },
                removeOnComplete: { age: 24 * 3600, count: 1000 },
                removeOnFail: { age: 7 * 24 * 3600 },
            }),
        )
        return 'encolado'
    } catch (error) {
        logger.error({ err: error, solicitud }, 'portal: no se pudo encolar el envío del código')
        return datos ? 'no_encolado' : 'sin_cliente'
    }
}

/** Lo que hace el worker con cada job (también lo usan las pruebas para procesarlo en el proceso). */
export async function procesarEnvioCodigo(datos: DatosEnvioCodigo): Promise<ResultadoEnviarCodigo> {
    const { request_id: requestId, ...entrada } = datos
    // Actor sistema y canal `portal`: el cliente lo pidió desde el portal; el request_id es el de la petición.
    return new EnviarCodigoPortal().execute(entrada, contextoSistema('portal', requestId))
}

export function crearWorkerCodigosPortal(opciones: { concurrencia?: number } = {}): Worker {
    const worker = new Worker(
        NOMBRE_COLA_CODIGOS,
        async (job: Job<DatosEnvioCodigo>) => {
            if (job.name !== 'enviar') return null
            return procesarEnvioCodigo(job.data)
        },
        { connection: conexion(), prefix: prefijo(), concurrency: opciones.concurrencia ?? 4 },
    )
    worker.on('failed', (job, error) =>
        logger.warn(
            { jobId: job?.id, intento: job?.attemptsMade, err: error },
            'portal: envío del código fallido',
        ),
    )
    worker.on('error', (error) => logger.error({ err: error }, 'Worker de códigos del portal'))
    return worker
}

/** Pruebas: cierra la cola abierta (otro prefijo o fin de la suite). */
export async function cerrarColaCodigosPortal(): Promise<void> {
    if (cola) await cola.close()
    cola = null
}
