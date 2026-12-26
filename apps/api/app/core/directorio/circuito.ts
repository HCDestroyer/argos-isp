import { prefijoColas, redis } from '#shared/redis'
import { ESTADOS_SERVIDOR, type EstadoServidor } from '#core/directorio/errores'

/**
 * Interruptor de circuito y último estado conocido de cada servidor del directorio (contrato Iris 0.20.0
 * §16.5 bis y §16.9), en Redis y compartidos por todas las copias de la API (regla 14).
 *
 * - Tras 3 `sin_respuesta` seguidos, el servidor se salta 30 s (`en_pausa` / `circuito_abierto`). Al
 *   terminar la pausa va **una sola** petición de prueba (candado `SET NX`); las demás búsquedas lo siguen
 *   viendo `en_pausa` mientras tanto. Si la prueba responde, el circuito se cierra; si no, otra pausa.
 * - La expiración de la pausa es disponibilidad, no consistencia: no es una caché de datos (regla 5).
 * - El último estado (`ok`, `sin_respuesta`…) lo escribe cada respuesta y lo reemplaza la siguiente; no
 *   guarda nada de ningún cliente. Lo lee `GET /directorio/servidores`.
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

/** Registra el resultado de una consulta real (no las saltadas por el circuito). */
export async function registrarResultado(servidorId: number, estado: EstadoServidor): Promise<void> {
    const r = redis()
    if (estado === 'sin_respuesta') {
        const fallos = await r.incr(clave(servidorId, 'fallos'))
        if (fallos >= FALLOS_PARA_ABRIR) {
            await r.set(clavePausa(servidorId), '1', 'PX', PAUSA_MS)
            await r.del(clave(servidorId, 'sonda'))
        }
    } else {
        await r.del(clave(servidorId, 'fallos'), clave(servidorId, 'sonda'))
    }
    await r.set(clave(servidorId, 'estado'), estado)
}

/** Último estado conocido (sin consultar al dueño), o null si nadie lo consultó desde que se conectó. */
export async function ultimoEstado(servidorId: number): Promise<EstadoServidor | null> {
    const r = redis()
    if (await r.exists(clavePausa(servidorId))) return 'en_pausa'
    const valor = await r.get(clave(servidorId, 'estado'))
    return valor && (ESTADOS_SERVIDOR as readonly string[]).includes(valor) ? (valor as EstadoServidor) : null
}

/** Borra el estado de un servidor (al conectarlo o darlo de baja: el id nuevo empieza en null). */
export async function olvidarServidor(servidorId: number): Promise<void> {
    await redis().del(
        clave(servidorId, 'estado'),
        clave(servidorId, 'fallos'),
        clave(servidorId, 'sonda'),
        clavePausa(servidorId),
    )
}
