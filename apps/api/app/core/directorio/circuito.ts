import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { prefijoColas, redis } from '#shared/redis'
import type {
    EstadoServidor,
    MotivoServidor,
    OrigenIntento,
    ResultadoIntento,
} from '#core/directorio/errores'

/**
 * Interruptor de circuito y último estado conocido de cada servidor del directorio (contrato Iris 0.20.0
 * §16.5 bis y §16.9), en Redis y compartidos por todas las copias de la API (regla 14).
 *
 * - Tras 3 `sin_respuesta` seguidos, el servidor se salta 30 s (`en_pausa` / `circuito_abierto`). Al
 *   terminar la pausa va **una sola** petición de prueba (candado `SET NX`); las demás búsquedas lo siguen
 *   viendo `en_pausa` mientras tanto. Si la prueba responde, el circuito se cierra; si no, otra pausa.
 * - La expiración de la pausa es disponibilidad, no consistencia: no es una caché de datos (regla 5).
 * - El último estado conocido (resultado, motivo, último intento, último éxito y contrato) vive en Postgres,
 *   `core.directorio_servidores_estado`: lo escribe cada intento real («Probar», búsqueda o lectura)
 *   y lo reemplaza el siguiente, sin TTL; no guarda nada de ningún cliente. Lo leen
 *   `GET /directorio/servidores` (solo `estado`) y `GET /directorio/conexiones` (`ultimo_estado` completo).
 */

export const FALLOS_PARA_ABRIR = 3
export const PAUSA_MS = 30_000
/** Vida del candado de la petición de prueba (más que el tope de una consulta). */
const SONDA_MS = 5_000

function clave(servidorId: number, parte: string): string {
    return `${prefijoColas()}:directorio:servidor:${servidorId}:${parte}`
}

export function clavePausa(servidorId: number): string {
    return clave(servidorId, 'pausa')
}

export type Paso = 'consultar' | 'en_pausa'

/** ¿Se consulta este servidor ahora o está en pausa? */
export async function pasoCircuito(servidorId: number): Promise<Paso> {
    const r = redis()
    const [pausa, fallos] = await Promise.all([
        r.exists(clavePausa(servidorId)),
        r.get(clave(servidorId, 'fallos')),
    ])
    if (pausa) return 'en_pausa'
    if (Number(fallos ?? 0) < FALLOS_PARA_ABRIR) return 'consultar'
    // medio abierto: una sola petición de prueba entre todas las copias
    const sonda = await r.set(clave(servidorId, 'sonda'), '1', 'PX', SONDA_MS, 'NX')
    return sonda === 'OK' ? 'consultar' : 'en_pausa'
}

/** Resultado de un intento real contra el dueño (los saltados por el circuito no cuentan). */
export type { OrigenIntento, ResultadoIntento }

export interface Intento {
    /** `error_negocio`: el dueño respondió con un 4xx de negocio (cliente que no existe…); cuenta como éxito. */
    resultado: ResultadoIntento
    motivo: MotivoServidor | null
    /** Código del problema del dueño en un `error_negocio` (`cliente_no_encontrado`…). */
    problema?: string | null
    origen: OrigenIntento
    /** Contrato del directorio que dijo hablar el dueño (`X-Directorio-Contrato` o el cuerpo). */
    contrato?: string | null
}

/**
 * Registra un intento real: el circuito en Redis (solo `sin_respuesta` cuenta como fallo; un 4xx de negocio
 * lo cierra, §16.9) y el último estado en Postgres. Va por su propia conexión (no en la transacción de quien
 * llama): el intento ocurrió aunque la acción se revierta después.
 */
export async function registrarResultado(servidorId: number, intento: Intento): Promise<void> {
    const r = redis()
    if (intento.resultado === 'sin_respuesta') {
        const fallos = await r.incr(clave(servidorId, 'fallos'))
        if (fallos >= FALLOS_PARA_ABRIR) {
            await r.set(clavePausa(servidorId), '1', 'PX', PAUSA_MS)
            await r.del(clave(servidorId, 'sonda'))
        }
    } else {
        await r.del(clave(servidorId, 'fallos'), clave(servidorId, 'sonda'))
    }
    await guardarIntento(servidorId, intento)
}

/** Escribe el último estado (upsert, el más reciente gana entre copias de la API). */
async function guardarIntento(
    servidorId: number,
    intento: Intento,
    cliente: QueryClientContract = db.connection(),
): Promise<void> {
    const respondio = intento.resultado === 'ok' || intento.resultado === 'error_negocio'
    await cliente.rawQuery(
        `INSERT INTO core.directorio_servidores_estado AS e
             (servidor_id, resultado, motivo, problema, origen, contrato_directorio,
              ultimo_intento_en, ultimo_exito_en)
         VALUES (?, ?, ?, ?, ?, ?, clock_timestamp(), CASE WHEN ? THEN clock_timestamp() END)
         ON CONFLICT (servidor_id) DO UPDATE SET
             resultado = EXCLUDED.resultado,
             motivo = EXCLUDED.motivo,
             problema = EXCLUDED.problema,
             origen = EXCLUDED.origen,
             contrato_directorio = coalesce(EXCLUDED.contrato_directorio, e.contrato_directorio),
             ultimo_intento_en = EXCLUDED.ultimo_intento_en,
             ultimo_exito_en = coalesce(EXCLUDED.ultimo_exito_en, e.ultimo_exito_en)
         WHERE e.ultimo_intento_en <= EXCLUDED.ultimo_intento_en`,
        [
            servidorId,
            intento.resultado,
            intento.motivo,
            intento.problema ?? null,
            intento.origen,
            intento.contrato ?? null,
            respondio,
        ] as never,
    )
}

export type EstadoCircuito = 'cerrado' | 'abierto' | 'medio_abierto'

/** Último estado conocido de una conexión (sin consultar al dueño). */
export interface UltimoEstadoConexion {
    resultado: ResultadoIntento
    motivo: MotivoServidor | null
    problema: string | null
    origen: OrigenIntento
    contrato_directorio: string | null
    ultimo_intento_en: string
    ultimo_exito_en: string | null
    circuito: EstadoCircuito
    fallos_seguidos: number
    pausa_hasta: string | null
}

interface FilaEstado {
    servidor_id: number | string
    resultado: ResultadoIntento
    motivo: MotivoServidor | null
    problema: string | null
    origen: OrigenIntento
    contrato_directorio: string | null
    ultimo_intento_en: Date
    ultimo_exito_en: Date | null
}

/** Último estado de varias conexiones (una consulta y un pipeline de Redis); sin fila = nunca intentado. */
export async function leerUltimosEstados(
    ids: number[],
    cliente: QueryClientContract = db.connection(),
): Promise<Map<number, UltimoEstadoConexion>> {
    const salida = new Map<number, UltimoEstadoConexion>()
    if (ids.length === 0) return salida
    const filas = (await cliente
        .from('core.directorio_servidores_estado')
        .whereIn('servidor_id', ids)
        .select('*')) as FilaEstado[]
    if (filas.length === 0) return salida
    const r = redis()
    const tubo = r.pipeline()
    for (const f of filas) {
        tubo.pttl(clavePausa(Number(f.servidor_id)))
        tubo.get(clave(Number(f.servidor_id), 'fallos'))
    }
    const respuestas = (await tubo.exec()) ?? []
    filas.forEach((f, i) => {
        const pttl = Number(respuestas[i * 2]?.[1] ?? -2)
        const fallos = Number(respuestas[i * 2 + 1]?.[1] ?? 0) || 0
        const circuito: EstadoCircuito =
            pttl > 0 ? 'abierto' : fallos >= FALLOS_PARA_ABRIR ? 'medio_abierto' : 'cerrado'
        salida.set(Number(f.servidor_id), {
            resultado: f.resultado,
            motivo: f.motivo,
            problema: f.problema,
            origen: f.origen,
            contrato_directorio: f.contrato_directorio,
            ultimo_intento_en: new Date(f.ultimo_intento_en).toISOString(),
            ultimo_exito_en: f.ultimo_exito_en ? new Date(f.ultimo_exito_en).toISOString() : null,
            circuito,
            fallos_seguidos: fallos,
            pausa_hasta: pttl > 0 ? new Date(Date.now() + pttl).toISOString() : null,
        })
    })
    return salida
}

/** Estado del último intento como lo publica `GET /directorio/servidores` (un 4xx de negocio = `ok`). */
export function estadoDeIntento(u: UltimoEstadoConexion): EstadoServidor {
    if (u.circuito === 'abierto') return 'en_pausa'
    return u.resultado === 'error_negocio' ? 'ok' : u.resultado
}

/** Último estado conocido (sin consultar al dueño), o null si nadie lo consultó desde que se conectó. */
export async function ultimoEstado(servidorId: number): Promise<EstadoServidor | null> {
    const estados = await leerUltimosEstados([servidorId])
    const u = estados.get(servidorId)
    if (u) return estadoDeIntento(u)
    // un servidor sin intentos guardados no puede estar en pausa, salvo por una prueba manual de Redis
    return (await redis().exists(clavePausa(servidorId))) ? 'en_pausa' : null
}

/** Borra el circuito de un servidor (al conectarlo o darlo de baja). El último estado queda en Postgres. */
export async function olvidarServidor(servidorId: number): Promise<void> {
    await redis().del(
        clave(servidorId, 'estado'),
        clave(servidorId, 'fallos'),
        clave(servidorId, 'sonda'),
        clavePausa(servidorId),
    )
}
