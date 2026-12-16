import { randomUUID } from 'node:crypto'
import { directorioLocal, espacio } from '#shared/almacenamiento/index'

/**
 * Archivos de los comprobantes de depósito. Viven en el almacenamiento compartido
 * (`#shared/almacenamiento`: `COMPROBANTES_DIR` en local o un bucket S3), nunca en la base: la fila guarda la ruta relativa
 * (`2026/10/<uuid>.jpg`), el tipo y el tamaño.
 *
 * El tipo se decide por los primeros bytes del contenido (firma), no por la extensión ni por el
 * `Content-Type` que mande el navegador. Solo se aceptan fotos JPG, PNG o WebP y PDF.
 */

export const TAMANO_MAXIMO_COMPROBANTE = 5 * 1024 * 1024

export const TIPOS_COMPROBANTE = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const
export type TipoComprobante = (typeof TIPOS_COMPROBANTE)[number]

const EXTENSIONES: Record<TipoComprobante, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
}

function empiezaCon(contenido: Uint8Array, firma: number[], desde = 0): boolean {
    if (contenido.length < desde + firma.length) return false
    return firma.every((byte, i) => contenido[desde + i] === byte)
}

const ascii = (texto: string) => [...texto].map((c) => c.charCodeAt(0))

/** Tipo del archivo por su firma; null si no es JPG, PNG, WebP ni PDF. */
export function detectarTipoComprobante(contenido: Uint8Array): TipoComprobante | null {
    if (empiezaCon(contenido, [0xff, 0xd8, 0xff])) return 'image/jpeg'
    if (empiezaCon(contenido, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
    if (empiezaCon(contenido, ascii('RIFF')) && empiezaCon(contenido, ascii('WEBP'), 8)) return 'image/webp'
    if (empiezaCon(contenido, ascii('%PDF-'))) return 'application/pdf'
    return null
}

export function extensionComprobante(tipo: TipoComprobante): string {
    return EXTENSIONES[tipo]
}

/**
 * Carpeta raíz del almacenamiento local (`COMPROBANTES_DIR`, absoluta). Con el controlador `s3` solo
 * la usa la migración de archivos y el chequeo de disco; los módulos leen y escriben por
 * `#shared/almacenamiento`.
 */
export function directorioComprobantes(): string {
    return directorioLocal()
}

/** Ruta relativa nueva para un comprobante: `AAAA/MM/<uuid>.<ext>`. */
export function nuevaRutaComprobante(tipo: TipoComprobante, ahora = new Date()): string {
    const anio = String(ahora.getUTCFullYear())
    const mes = String(ahora.getUTCMonth() + 1).padStart(2, '0')
    return `${anio}/${mes}/${randomUUID()}.${extensionComprobante(tipo)}`
}

const archivos = espacio('', {
    invalida: 'El archivo del comprobante no existe',
    noEsta: 'El archivo del comprobante no está en el almacenamiento',
})

/** Escribe el archivo (falla si ya existe: las rutas son únicas). */
export async function guardarArchivoComprobante(ruta: string, contenido: Uint8Array): Promise<void> {
    await archivos.guardar(ruta, contenido, { tipo: tipoPorExtension(ruta) })
}

export async function leerArchivoComprobante(ruta: string): Promise<Buffer> {
    return archivos.leer(ruta)
}

/** Borra un archivo que quedó huérfano (la transacción que lo registraba falló). */
export async function borrarArchivoComprobante(ruta: string): Promise<void> {
    await archivos.borrar(ruta)
}

function tipoPorExtension(ruta: string): string | undefined {
    const ext = ruta.split('.').at(-1)
    return (Object.entries(EXTENSIONES) as Array<[TipoComprobante, string]>).find(([, e]) => e === ext)?.[0]
}
