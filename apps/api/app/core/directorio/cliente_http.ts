import { firmarV2 } from '#integraciones/horus/firma'
import {
    DestinoProhibido,
    MENSAJE_DESTINO_PROHIBIDO,
    crearFetchSeguro,
    errorDestinoProhibido,
} from '#integraciones/destino_seguro'
import { CONTRATO_DIRECTORIO } from '#core/directorio/ajustes'
import { uuidV7 } from '#shared/uuid_v7'

/**
 * Cliente HTTP del Argos directorio hacia un servidor dueño (contrato Iris 0.20.0 §16.9).
 *
 * - Tiempos: 2 s en total por servidor. No sigue redirecciones y corta respuestas de más de 1 MiB.
 * - Toda llamada (canje, version, buscar, leer, revocar) va por `fetchSeguro` (INF-17): DNS validado e IP
 *   fijada en cada conexión.
 * - Cada petición lleva `Authorization: Bearer atk_…`, `X-Directorio-Contrato`, `X-Directorio-Id` (UUID
 *   v7), `X-Directorio-Timestamp` y `X-Directorio-Firma: v2=<hex(HMAC-SHA256(secreto, id.timestamp.cuerpo))>`
 *   (formato v2 de `propuesta-firma-v2.md`, `firmarV2`).
 * - Toda URL pasa por `errorDestinoProhibido` (`destino_seguro.ts`), salvo en el modo laboratorio
 *   (`DIRECTORIO_PERMITIR_HTTP`), que también admite `http://`.
 */

export const TOTAL_MS = 2_000
const MAXIMO_BYTES = 1024 * 1024

/** `http://` y destinos locales solo con `DIRECTORIO_PERMITIR_HTTP=true` (laboratorio y pruebas). */
export function permiteHttpDirectorio(): boolean {
    const valor = process.env.DIRECTORIO_PERMITIR_HTTP
    return valor === 'true' || valor === '1'
}

/**
 * Normaliza la URL base de un servidor Argos: `https://host[:puerto][/ruta]` sin consulta, fragmento,
 * credenciales, `/api/v1` ni `/` final.
 */
export function normalizarUrlServidor(
    valor: string,
): { url: string; error: null } | { url: null; error: string } {
    let url: URL
    try {
        url = new URL(valor)
    } catch {
        return { url: null, error: 'No es una URL válida' }
    }
    if (url.protocol === 'http:' && !permiteHttpDirectorio()) {
        return {
            url: null,
            error: 'Solo https:// (http:// solo en laboratorio con DIRECTORIO_PERMITIR_HTTP)',
        }
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return { url: null, error: 'Solo https://' }
    if (url.username || url.password) return { url: null, error: 'La URL no lleva usuario ni contraseña' }
    const destino = permiteHttpDirectorio() ? null : errorDestinoProhibido(url.hostname)
    if (destino) return { url: null, error: destino }
    const ruta = url.pathname.replace(/\/+$/, '').replace(/\/api\/v1$/, '')
    return { url: `${url.origin}${ruta}`, error: null }
}

export interface RespuestaDueno {
    status: number
    cabeceras: Record<string, string | undefined>
    cuerpo: unknown
}

export class FalloConexion extends Error {
    constructor(readonly tipo: 'timeout' | 'error' | 'destino_prohibido') {
        super(
            tipo === 'timeout'
                ? 'El servidor no respondió a tiempo'
                : tipo === 'destino_prohibido'
                  ? MENSAJE_DESTINO_PROHIBIDO
                  : 'No se pudo conectar con el servidor',
        )
    }
}

/**
 * `fetch` del directorio hacia los dueños (INF-17): resuelve el DNS, rechaza si alguna dirección es
 * loopback, «sin especificar» o de enlace local y fija la conexión a la IP validada (`fetchSeguro`). El
 * modo laboratorio (`DIRECTORIO_PERMITIR_HTTP`) y `INTEGRACIONES_DESTINO_LOCAL` lo desactivan.
 */
const fetchDirectorio = crearFetchSeguro(permiteHttpDirectorio)

function esDestinoProhibido(error: unknown): boolean {
    let actual: unknown = error
    for (let i = 0; i < 5 && actual; i++) {
        if (actual instanceof DestinoProhibido) return true
        actual = (actual as { cause?: unknown }).cause
    }
    return false
}

/**
 * Petición HTTP por `fetchSeguro`, con tope total (2 s por defecto), sin seguir redirecciones y con tope
 * de 1 MiB en la respuesta. `fetchSeguro` no expone el tiempo de conexión aparte: el tope de 1 s para
 * conectar queda dentro del total de 2 s. Lanza `FalloConexion` si no hubo respuesta completa.
 */
export async function peticionHttp(opciones: {
    url: string
    metodo: 'GET' | 'POST'
    cabeceras: Record<string, string>
    cuerpo?: string
    totalMs?: number
}): Promise<RespuestaDueno> {
    const control = new AbortController()
    let vencido = false
    const timer = setTimeout(() => {
        vencido = true
        control.abort()
    }, opciones.totalMs ?? TOTAL_MS)
    try {
        const r = await fetchDirectorio(opciones.url, {
            method: opciones.metodo,
            headers: opciones.cabeceras,
            body: opciones.metodo === 'POST' ? (opciones.cuerpo ?? '') : undefined,
            redirect: 'manual',
            signal: control.signal,
        })
        if (Number(r.headers.get('content-length') ?? 0) > MAXIMO_BYTES) throw new FalloConexion('error')
        const bytes = Buffer.from(await r.arrayBuffer())
        if (bytes.length > MAXIMO_BYTES) throw new FalloConexion('error')
        const texto = bytes.toString('utf8')
        let cuerpo: unknown = null
        try {
            cuerpo = texto ? JSON.parse(texto) : null
        } catch {
            cuerpo = null
        }
        const cabeceras: Record<string, string | undefined> = {}
        r.headers.forEach((valor, clave) => (cabeceras[clave.toLowerCase()] = valor))
        return { status: r.status, cabeceras, cuerpo }
    } catch (error) {
        if (error instanceof FalloConexion) throw error
        if (esDestinoProhibido(error)) throw new FalloConexion('destino_prohibido')
        throw new FalloConexion(vencido ? 'timeout' : 'error')
    } finally {
        clearTimeout(timer)
    }
}

/** Cabeceras firmadas de una petición del directorio al dueño (§16.9). */
export function cabecerasDirectorio(
    credencial: string,
    secreto: string,
    cuerpo: string,
    ahora: Date = new Date(),
    id: string = uuidV7(ahora.getTime()),
): Record<string, string> {
    const timestamp = Math.floor(ahora.getTime() / 1000)
    return {
        authorization: `Bearer ${credencial}`,
        'content-type': 'application/json',
        accept: 'application/json',
        'x-directorio-contrato': CONTRATO_DIRECTORIO,
        'x-directorio-id': id,
        'x-directorio-timestamp': String(timestamp),
        'x-directorio-firma': firmarV2(secreto, id, timestamp, cuerpo),
    }
}

/** Llama a una ruta del dueño (`/api/v1/directorio/...`) con la firma del directorio. */
export function llamarDueno(opciones: {
    urlBase: string
    ruta: string
    metodo: 'GET' | 'POST'
    credencial: string
    secreto: string
    cuerpo?: unknown
    totalMs?: number
}): Promise<RespuestaDueno> {
    const texto = opciones.cuerpo === undefined ? '' : JSON.stringify(opciones.cuerpo)
    return peticionHttp({
        url: `${opciones.urlBase}/api/v1/directorio${opciones.ruta}`,
        metodo: opciones.metodo,
        cabeceras: cabecerasDirectorio(opciones.credencial, opciones.secreto, texto),
        cuerpo: opciones.metodo === 'POST' ? texto : undefined,
        totalMs: opciones.totalMs,
    })
}
