import { randomBytes } from 'node:crypto'

/**
 * UUID v7 (RFC 9562 §5.7): 48 bits con los milisegundos Unix, versión 7, 74 bits al azar y variante
 * `10xx`. Se ordenan por fecha de creación. Lo usan `core.instalacion.servidor_uid` y el
 * `X-Directorio-Id` de cada petición entre servidores Argos (contrato Iris 0.20.0 §16.9).
 */
export function uuidV7(ahora: number = Date.now()): string {
    const bytes = randomBytes(16)
    const ms = BigInt(ahora)
    for (let i = 0; i < 6; i++) bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn)
    bytes[6] = (bytes[6]! & 0x0f) | 0x70
    bytes[8] = (bytes[8]! & 0x3f) | 0x80
    const hex = bytes.toString('hex')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** UUID v7 en minúsculas (versión 7, variante `10xx`). */
export const FORMATO_UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** Cualquier UUID en minúsculas o mayúsculas (para comparar uids que vienen de otro servidor). */
export const FORMATO_UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
