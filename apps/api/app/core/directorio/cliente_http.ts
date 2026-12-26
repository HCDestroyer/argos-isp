import http from 'node:http'
import https from 'node:https'
import { firmarV2 } from '#integraciones/horus/firma'
import { errorDestinoProhibido } from '#integraciones/destino_seguro'
import { CONTRATO_DIRECTORIO } from '#core/directorio/ajustes'
import { uuidV7 } from '#shared/uuid_v7'

/**
 * Cliente HTTP del Argos directorio hacia un servidor dueño (contrato Iris 0.20.0 §16.9).
 *
 * - Tiempos: 1 s para conectar y 2 s en total por servidor (`node:http`, sin dependencias nuevas). No
 *   sigue redirecciones y corta respuestas de más de 1 MiB.
 * - Cada petición lleva `Authorization: Bearer atk_…`, `X-Directorio-Contrato`, `X-Directorio-Id` (UUID
 *   v7), `X-Directorio-Timestamp` y `X-Directorio-Firma: v2=<hex(HMAC-SHA256(secreto, id.timestamp.cuerpo))>`
 *   (formato v2 de `propuesta-firma-v2.md`, `firmarV2`).
 * - Toda URL pasa por `errorDestinoProhibido` (`destino_seguro.ts`), salvo en el modo laboratorio
 *   (`DIRECTORIO_PERMITIR_HTTP`), que también admite `http://`.
 */

export const CONECTAR_MS = 1_000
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
    constructor(readonly tipo: 'timeout' | 'error') {
        super(
            tipo === 'timeout' ? 'El servidor no respondió a tiempo' : 'No se pudo conectar con el servidor',
        )
    }
}

/** Petición HTTP con tope de conexión y total. Lanza `FalloConexion` si no hubo respuesta completa. */
export function peticionHttp(opciones: {
    url: string
    metodo: 'GET' | 'POST'
    cabeceras: Record<string, string>
    cuerpo?: string
    conectarMs?: number
    totalMs?: number
}): Promise<RespuestaDueno> {
    const destino = new URL(opciones.url)
    const modulo = destino.protocol === 'https:' ? https : http
    return new Promise((resolver, rechazar) => {
        let terminado = false
        const fallar = (tipo: 'timeout' | 'error') => {
            if (terminado) return
            terminado = true
            clearTimeout(total)
            clearTimeout(conectar)
            peticion.destroy()
            rechazar(new FalloConexion(tipo))
        }
        const total = setTimeout(() => fallar('timeout'), opciones.totalMs ?? TOTAL_MS)
        const conectar = setTimeout(() => fallar('timeout'), opciones.conectarMs ?? CONECTAR_MS)
        const peticion = modulo.request(
            destino,
            {
                method: opciones.metodo,
                headers: {
                    ...opciones.cabeceras,
                    ...(opciones.cuerpo !== undefined
                        ? { 'content-length': String(Buffer.byteLength(opciones.cuerpo)) }
                        : {}),
                },
            },
            (respuesta) => {
                const partes: Buffer[] = []
                let bytes = 0
                respuesta.on('data', (parte: Buffer) => {
                    bytes += parte.length
                    if (bytes > MAXIMO_BYTES) fallar('error')
                    else partes.push(parte)
                })
                respuesta.on('end', () => {
                    if (terminado) return
                    terminado = true
                    clearTimeout(total)
                    clearTimeout(conectar)
                    const texto = Buffer.concat(partes).toString('utf8')
                    let cuerpo: unknown = null
                    try {
                        cuerpo = texto ? JSON.parse(texto) : null
                    } catch {
                        cuerpo = null
                    }
                    const cabeceras: Record<string, string | undefined> = {}
                    for (const [k, v] of Object.entries(respuesta.headers)) {
                        cabeceras[k.toLowerCase()] = Array.isArray(v) ? v.join(',') : v
                    }
                    resolver({ status: respuesta.statusCode ?? 0, cabeceras, cuerpo })
                })
                respuesta.on('error', () => fallar('error'))
            },
        )
        peticion.on('socket', (socket) => {
            if (!socket.connecting) clearTimeout(conectar)
            else socket.once('connect', () => clearTimeout(conectar))
        })
        peticion.on('error', () => fallar('error'))
        if (opciones.cuerpo !== undefined) peticion.write(opciones.cuerpo)
        peticion.end()
    })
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
    conectarMs?: number
    totalMs?: number
}): Promise<RespuestaDueno> {
    const texto = opciones.cuerpo === undefined ? '' : JSON.stringify(opciones.cuerpo)
    return peticionHttp({
        url: `${opciones.urlBase}/api/v1/directorio${opciones.ruta}`,
        metodo: opciones.metodo,
        cabeceras: cabecerasDirectorio(opciones.credencial, opciones.secreto, texto),
        cuerpo: opciones.metodo === 'POST' ? texto : undefined,
        conectarMs: opciones.conectarMs,
        totalMs: opciones.totalMs,
    })
}
