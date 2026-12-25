import { isIP } from 'node:net'

/**
 * Destinos que una URL configurada desde el panel nunca puede tener (auditoría de seguridad 2026-12,
 * INF-4): la propia máquina (loopback, `localhost`), la dirección «sin especificar» y las de enlace
 * local, donde viven los servicios de metadatos de las nubes (`169.254.169.254`, `fd00:ec2::254`,
 * `metadata.google.internal`). Una URL así solo sirve para que Argos le hable a sí mismo o a su
 * proveedor de nube con sus credenciales (SSRF); ningún SmartOLT, GenieACS, Nodo, Horus ni Iris real
 * vive ahí.
 *
 * Se revisa el **literal** del host (y los nombres reservados); no se resuelve DNS. Las redes privadas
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
    return prohibido
        ? 'La URL no puede apuntar al propio servidor ni a direcciones de enlace local (169.254.x.x, ::1, localhost)'
        : null
}
