import type { LookupAddress } from 'node:dns'
import { lookup as dnsLookup } from 'node:dns/promises'
import { request as solicitudHttpSegura } from 'node:http'
import { request as solicitudHttpsSegura } from 'node:https'
import { isIP, type LookupFunction } from 'node:net'

/**
 * Destinos que una URL configurada desde el panel nunca puede tener (auditoría de seguridad 2026-12,
 * INF-4): la propia máquina (loopback, `localhost`), la dirección «sin especificar» y las de enlace
 * local, donde viven los servicios de metadatos de las nubes (`169.254.169.254`, `fd00:ec2::254`,
 * `metadata.google.internal`). Una URL así solo sirve para que Argos le hable a sí mismo o a su
 * proveedor de nube con sus credenciales (SSRF); ningún SmartOLT, GenieACS, Nodo, Horus ni Iris real
 * vive ahí.
 *
 * `errorDestinoProhibido` revisa el **literal** del host (y los nombres reservados), sin DNS: sirve para
 * validar al guardar. Al conectar, `fetchSeguro`/`crearFetchSeguro` y `lookupSeguro` (abajo, INF-16)
 * resuelven el nombre y rechazan si alguna dirección cae en un rango prohibido. Las redes privadas
 * (10/8, 172.16/12, 192.168/16, fc00::/7) siguen permitidas: un GenieACS o un Nodo en la LAN o por VPN
 * es lo normal. El modo laboratorio de cada integración (`*_PERMITIR_HTTP`) lo desactiva, porque ahí
 * los simulados escuchan en `127.0.0.1`; `INTEGRACIONES_DESTINO_LOCAL=true` también (pruebas con un
 * simulado HTTPS en `127.0.0.1`; nunca en producción).
 */

const NOMBRES_PROHIBIDOS = new Set(['localhost', 'metadata.google.internal', 'metadata', 'instance-data'])

function ipv4Prohibida(ip: string): boolean {
    const [a, b] = ip.split('.').map(Number) as [number, number]
    return (
        a === 127 || // loopback
        a === 0 || // «esta red»
        (a === 169 && b === 254) || // enlace local: metadatos de AWS, GCP, Azure, OpenStack
        ip === '100.100.100.200' // metadatos de Alibaba Cloud
    )
}

function ipv6Prohibida(ip: string): boolean {
    const v = ip.toLowerCase()
    if (v === '::1' || v === '::') return true
    // IPv4 mapeada (::ffff:127.0.0.1 o ::ffff:7f00:1): se revisa la IPv4
    const mapeada = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v)
    if (mapeada) return ipv4Prohibida(mapeada[1]!)
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v)
    if (hex) {
        const alto = Number.parseInt(hex[1]!, 16)
        const bajo = Number.parseInt(hex[2]!, 16)
        return ipv4Prohibida(`${alto >> 8}.${alto & 255}.${bajo >> 8}.${bajo & 255}`)
    }
    if (/^fe[89ab][0-9a-f]:/.test(v)) return true // enlace local fe80::/10
    return v === 'fd00:ec2::254' // metadatos de AWS por IPv6
}

/**
 * Mensaje para la persona si el host de la URL es un destino prohibido; null si se puede usar.
 * `hostname` como lo da `URL` (las IPv6 entre corchetes).
 */
export function errorDestinoProhibido(hostname: string): string | null {
    const local = process.env.INTEGRACIONES_DESTINO_LOCAL
    if (local === 'true' || local === '1') return null
    const host = hostname
        .replace(/^\[|\]$/g, '')
        .replace(/\.$/, '')
        .toLowerCase()
    const prohibido =
        NOMBRES_PROHIBIDOS.has(host) ||
        host.endsWith('.localhost') ||
        (isIP(host) === 4 && ipv4Prohibida(host)) ||
        (isIP(host) === 6 && ipv6Prohibida(host))
    return prohibido ? MENSAJE_DESTINO_PROHIBIDO : null
}

// ---------------------------------------------------------------------------------------------------
// INF-16 (auditoría de seguridad 2026-12): resolución de DNS al conectar.
//
// `errorDestinoProhibido` solo mira el literal: un nombre que resuelve a 127.0.0.1, ::1 o 169.254.x.x
// pasaba el control (SSRF por DNS). Lo de abajo resuelve **todas** las direcciones A/AAAA del host al
// momento de conectar y rechaza si alguna cae en un rango prohibido. La conexión usa la dirección ya
// validada (es el `lookup` del socket), así que un DNS que cambia de respuesta entre la validación y la
// conexión (rebinding) no sirve: no hay una segunda resolución.
// ---------------------------------------------------------------------------------------------------

export const MENSAJE_DESTINO_PROHIBIDO =
    'La URL no puede apuntar al propio servidor ni a direcciones de enlace local (169.254.x.x, ::1, localhost)'

/** El host resolvió a una dirección prohibida (`cause` del `TypeError('fetch failed')` o error del socket). */
export class DestinoProhibido extends Error {
    readonly code = 'EDESTINO_PROHIBIDO'
    constructor(readonly host: string) {
        super(MENSAJE_DESTINO_PROHIBIDO)
        this.name = 'DestinoProhibido'
    }
}

/** true si la IP (v4 o v6, sin corchetes) está en un rango prohibido. Un texto que no es IP: false. */
export function direccionProhibida(ip: string): boolean {
    const v = isIP(ip)
    if (v === 4) return ipv4Prohibida(ip)
    if (v === 6) return ipv6Prohibida(ip)
    return false
}

/** Resolución de DNS (todas las direcciones). Las pruebas la reemplazan para no depender de la red. */
export type ResolutorDns = (host: string) => Promise<LookupAddress[]>

const resolutorDelSistema: ResolutorDns = (host) => dnsLookup(host, { all: true, order: 'verbatim' })
let resolutor: ResolutorDns = resolutorDelSistema

export function fijarResolutorDns(fn?: ResolutorDns): void {
    resolutor = fn ?? resolutorDelSistema
}

function destinoLocalGlobal(): boolean {
    const local = process.env.INTEGRACIONES_DESTINO_LOCAL
    return local === 'true' || local === '1'
}

function normalizarHost(hostname: string): string {
    return hostname
        .replace(/^\[|\]$/g, '')
        .replace(/\.$/, '')
        .toLowerCase()
}

/**
 * Resuelve el host y devuelve sus direcciones si **ninguna** está prohibida; si alguna lo está, lanza
 * `DestinoProhibido` (también con un literal o un nombre reservado). `familia` 4 o 6 filtra lo que se
 * devuelve, pero la revisión mira siempre todas las direcciones del nombre.
 * Con `INTEGRACIONES_DESTINO_LOCAL` no revisa (pruebas; nunca en producción).
 */
export async function resolverDestinoSeguro(hostname: string, familia?: number): Promise<LookupAddress[]> {
    const host = normalizarHost(hostname)
    const revisar = !destinoLocalGlobal()
    const version = isIP(host)
    let direcciones: LookupAddress[]
    if (version) {
        direcciones = [{ address: host, family: version }]
    } else {
        if (revisar && errorDestinoProhibido(host)) throw new DestinoProhibido(host)
        direcciones = await resolutor(host)
    }
    if (revisar && direcciones.some((d) => direccionProhibida(d.address))) throw new DestinoProhibido(host)
    const filtradas =
        familia === 4 || familia === 6 ? direcciones.filter((d) => d.family === familia) : direcciones
    if (filtradas.length === 0) {
        throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND', hostname: host })
    }
    return filtradas
}

/**
 * Mensaje para la persona si el host resuelve (alguna de sus direcciones) a un destino prohibido; null si
 * se puede usar o si no resuelve (eso lo dirá la conexión). Para revisar una URL antes de guardarla.
 */
export async function errorDestinoResuelto(hostname: string): Promise<string | null> {
    try {
        await resolverDestinoSeguro(hostname)
        return null
    } catch (error) {
        return error instanceof DestinoProhibido ? error.message : null
    }
}

/**
 * `lookup` para `net`, `http.request` y los `Agent` de `node:http(s)`: la conexión va a la dirección
 * que se validó aquí. Ojo: `net` no llama `lookup` con un host que ya es IP; ese caso lo cubre
 * `errorDestinoProhibido` (validación al guardar y `fetchSeguro`).
 */
export const lookupSeguro: LookupFunction = (hostname, opciones, callback) => {
    resolverDestinoSeguro(hostname, opciones.family as number | undefined).then(
        (direcciones) => {
            if (opciones.all) callback(null, direcciones)
            else callback(null, direcciones[0]!.address, direcciones[0]!.family)
        },
        (error: NodeJS.ErrnoException) => callback(error, '', 0),
    )
}

const ESTADOS_SIN_CUERPO = new Set([101, 103, 204, 205, 304])
const ESTADOS_REDIRECCION = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECCIONES = 20

interface PeticionCruda {
    url: URL
    metodo: string
    cabeceras: Record<string, string>
    cuerpo: Buffer | null
    signal: AbortSignal | null
}

function fallo(causa: unknown): TypeError {
    return new TypeError('fetch failed', { cause: causa })
}

async function cuerpoComoBuffer(cuerpo: unknown, cabeceras: Headers): Promise<Buffer | null> {
    if (cuerpo === undefined || cuerpo === null) return null
    if (typeof cuerpo === 'string') {
        if (!cabeceras.has('content-type')) cabeceras.set('content-type', 'text/plain;charset=UTF-8')
        return Buffer.from(cuerpo, 'utf8')
    }
    if (cuerpo instanceof URLSearchParams) {
        if (!cabeceras.has('content-type')) {
            cabeceras.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8')
        }
        return Buffer.from(cuerpo.toString(), 'utf8')
    }
    if (cuerpo instanceof ArrayBuffer) return Buffer.from(cuerpo)
    if (ArrayBuffer.isView(cuerpo)) return Buffer.from(cuerpo.buffer, cuerpo.byteOffset, cuerpo.byteLength)
    if (cuerpo instanceof Blob) return Buffer.from(await cuerpo.arrayBuffer())
    throw fallo(new Error('fetchSeguro: tipo de cuerpo no soportado'))
}

function enviarCrudo(
    p: PeticionCruda,
): Promise<{ status: number; statusText: string; cabeceras: Headers; cuerpo: Buffer }> {
    return new Promise((resolver, rechazar) => {
        if (p.signal?.aborted) {
            rechazar(p.signal.reason)
            return
        }
        const cabeceras = { ...p.cabeceras }
        if (p.cuerpo) cabeceras['content-length'] = String(p.cuerpo.length)
        const solicitar = p.url.protocol === 'https:' ? solicitudHttpsSegura : solicitudHttpSegura
        let terminado = false
        const alAbortar = () => {
            if (terminado) return
            terminado = true
            req.destroy()
            rechazar(p.signal!.reason)
        }
        const req = solicitar(
            p.url,
            { method: p.metodo, headers: cabeceras, lookup: lookupSeguro },
            (res) => {
                const partes: Buffer[] = []
                res.on('data', (c: Buffer) => partes.push(c))
                res.on('end', () => {
                    if (terminado) return
                    terminado = true
                    p.signal?.removeEventListener('abort', alAbortar)
                    const h = new Headers()
                    for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) {
                        h.append(res.rawHeaders[i]!, res.rawHeaders[i + 1]!)
                    }
                    resolver({
                        status: res.statusCode ?? 0,
                        statusText: res.statusMessage ?? '',
                        cabeceras: h,
                        cuerpo: Buffer.concat(partes),
                    })
                })
                res.on('error', (e) => {
                    if (terminado) return
                    terminado = true
                    p.signal?.removeEventListener('abort', alAbortar)
                    rechazar(fallo(e))
                })
            },
        )
        p.signal?.addEventListener('abort', alAbortar, { once: true })
        req.on('error', (e) => {
            if (terminado) return
            terminado = true
            p.signal?.removeEventListener('abort', alAbortar)
            rechazar(fallo(e))
        })
        if (p.cuerpo) req.write(p.cuerpo)
        req.end()
    })
}

/**
 * `fetch` con el destino fijado a la dirección validada (`lookupSeguro`), sobre `node:http(s)`: sin
 * dependencias nuevas y con la misma forma que `fetch` (rechaza con `TypeError('fetch failed', { cause })`,
 * o con `signal.reason` al abortar). Revisa cada salto de una redirección igual que el primero.
 * Soporta lo que usan las integraciones: método, cabeceras, cuerpo de texto o binario, `signal` y
 * `redirect`. No pide compresión (el servidor responde sin comprimir).
 */
async function fetchFijado(entrada: string | URL | Request, init: RequestInit = {}): Promise<Response> {
    const esRequest = typeof Request !== 'undefined' && entrada instanceof Request
    let url = new URL(esRequest ? (entrada as Request).url : String(entrada))
    let metodo = (init.method ?? (esRequest ? (entrada as Request).method : 'GET')).toUpperCase()
    const cabeceras = new Headers(esRequest ? (entrada as Request).headers : undefined)
    new Headers(init.headers).forEach((valor, clave) => cabeceras.set(clave, valor))
    const cuerpoInit =
        init.body ??
        (esRequest && (entrada as Request).body ? await (entrada as Request).arrayBuffer() : null)
    let cuerpo = await cuerpoComoBuffer(cuerpoInit, cabeceras)
    const signal = init.signal ?? (esRequest ? (entrada as Request).signal : null)
    const redireccion = init.redirect ?? 'follow'

    for (let salto = 0; ; salto++) {
        if (url.protocol !== 'https:' && url.protocol !== 'http:') {
            throw fallo(new Error('fetchSeguro: protocolo no soportado'))
        }
        if (url.username || url.password) throw fallo(new Error('fetchSeguro: la URL no lleva credenciales'))
        // `net` no llama `lookup` con una IP literal: aquí se revisa
        if (errorDestinoProhibido(url.hostname)) {
            throw fallo(new DestinoProhibido(normalizarHost(url.hostname)))
        }
        const planas: Record<string, string> = {}
        cabeceras.forEach((valor, clave) => (planas[clave] = valor))
        const r = await enviarCrudo({ url, metodo, cabeceras: planas, cuerpo, signal: signal ?? null })
        const destino = r.cabeceras.get('location')
        if (ESTADOS_REDIRECCION.has(r.status) && destino && redireccion !== 'manual') {
            if (redireccion === 'error') throw fallo(new Error('unexpected redirect'))
            if (salto >= MAX_REDIRECCIONES) throw fallo(new Error('redirect count exceeded'))
            const siguiente = new URL(destino, url)
            if (r.status === 303 || ((r.status === 301 || r.status === 302) && metodo === 'POST')) {
                if (metodo !== 'HEAD') metodo = 'GET'
                cuerpo = null
                for (const c of [
                    'content-type',
                    'content-length',
                    'content-encoding',
                    'content-language',
                    'content-location',
                ]) {
                    cabeceras.delete(c)
                }
            }
            if (siguiente.origin !== url.origin) {
                cabeceras.delete('authorization')
                cabeceras.delete('cookie')
                cabeceras.delete('proxy-authorization')
            }
            url = siguiente
            continue
        }
        const sinCuerpo = ESTADOS_SIN_CUERPO.has(r.status) || metodo === 'HEAD'
        return new Response(sinCuerpo ? null : r.cuerpo, {
            status: r.status,
            statusText: r.statusText,
            headers: r.cabeceras,
        })
    }
}

/** `fetch` del proceso al cargar el módulo; si alguien lo reemplaza (pruebas), se respeta (abajo). */
const fetchNativo = globalThis.fetch

async function validarSinFijar(entrada: string | URL | Request): Promise<void> {
    const url = new URL(
        typeof Request !== 'undefined' && entrada instanceof Request ? entrada.url : String(entrada),
    )
    try {
        await resolverDestinoSeguro(url.hostname)
    } catch (error) {
        if (error instanceof DestinoProhibido) throw fallo(error)
        // un nombre que no resuelve lo decide el `fetch` reemplazado (las pruebas usan `*.invalid`)
    }
}

/**
 * `fetch` para URLs que configura un usuario (§15 de CLAUDE.md). `permitirLocal` es el modo laboratorio
 * de la integración (`HORUS_PERMITIR_HTTP`, `IRIS_PERMITIR_HTTP`…): con él, y con
 * `INTEGRACIONES_DESTINO_LOCAL`, usa el `fetch` global sin revisar (los simulados escuchan en
 * `127.0.0.1`). Se lee en cada llamada.
 *
 * Si `globalThis.fetch` ya no es el nativo (una prueba lo reemplazó por un doble), se valida el destino
 * con DNS y se llama a ese `fetch`: la conexión no queda fijada, pero el doble no conecta a nada.
 */
export function crearFetchSeguro(permitirLocal: () => boolean = () => false): typeof fetch {
    return (async (entrada: string | URL | Request, init?: RequestInit) => {
        if (permitirLocal() || destinoLocalGlobal()) return globalThis.fetch(entrada, init)
        if (globalThis.fetch !== fetchNativo) {
            await validarSinFijar(entrada)
            return globalThis.fetch(entrada, init)
        }
        return fetchFijado(entrada, init)
    }) as typeof fetch
}

/** `fetchSeguro` sin modo laboratorio propio (solo `INTEGRACIONES_DESTINO_LOCAL`). */
export const fetchSeguro: typeof fetch = crearFetchSeguro()
