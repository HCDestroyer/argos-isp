import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { directorioComprobantes } from '#billing/comprobantes_archivos'
import { espacio } from '#shared/almacenamiento/index'
import { ValidacionFallida } from '#shared/errores'
import { SvgInvalido, sanearSvg } from '#core/svg'

/**
 * Logos de las empresas. Mismo almacenamiento compartido que los comprobantes de depósito
 * (`#shared/almacenamiento`), subcarpeta `logos/`, nunca en la base. La fila guarda la ruta relativa (`empresas/<id>/<uuid>.png`), el tipo y el ETag
 * (sha256 del contenido).
 *
 * Solo PNG (por firma) o SVG saneado (`#core/svg`), hasta 512 KB.
 */

export const TAMANO_MAXIMO_LOGO = 512 * 1024

export type TipoLogo = 'image/png' | 'image/svg+xml'

const FIRMA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

export interface LogoPreparado {
    contenido: Buffer
    tipo: TipoLogo
    etag: string
}

function errorLogo(message: string, rule: string): ValidacionFallida {
    return new ValidacionFallida([{ field: 'logo', message, rule }])
}

/**
 * Valida y normaliza el archivo subido: PNG por firma; si no, se intenta como SVG y se sanea
 * (scripts, eventos, estilos y referencias externas fuera). 422 en `logo` si no es ninguno.
 */
export function prepararLogo(contenido: Uint8Array): LogoPreparado {
    if (contenido.length === 0) throw errorLogo('Falta el archivo del logo', 'required')
    if (contenido.length > TAMANO_MAXIMO_LOGO) {
        throw errorLogo(
            `El logo pesa ${Math.ceil(contenido.length / 1024)} KB; el máximo es 512 KB`,
            'tamano',
        )
    }
    const buffer = Buffer.from(contenido)
    if (FIRMA_PNG.every((byte, i) => buffer[i] === byte)) {
        return { contenido: buffer, tipo: 'image/png', etag: huella(buffer) }
    }

    const texto = buffer.toString('utf8')
    if (!/<svg[\s>/]/i.test(texto)) throw errorLogo('El logo debe ser PNG o SVG', 'tipo')
    let saneado: string
    try {
        saneado = sanearSvg(texto)
    } catch (error) {
        if (error instanceof SvgInvalido) throw errorLogo(`El SVG no es válido: ${error.message}`, 'svg')
        throw error
    }
    const limpio = Buffer.from(saneado, 'utf8')
    return { contenido: limpio, tipo: 'image/svg+xml', etag: huella(limpio) }
}

function huella(contenido: Buffer): string {
    return createHash('sha256').update(contenido).digest('hex')
}

export function directorioLogos(): string {
    return join(directorioComprobantes(), 'logos')
}

export function nuevaRutaLogo(empresaId: number, tipo: TipoLogo): string {
    return `empresas/${empresaId}/${randomUUID()}.${tipo === 'image/png' ? 'png' : 'svg'}`
}

const logos = espacio('logos', {
    invalida: 'El logo no existe',
    noEsta: 'El logo no está en el almacenamiento',
})

export async function guardarArchivoLogo(ruta: string, contenido: Uint8Array): Promise<void> {
    await logos.guardar(ruta, contenido, { tipo: ruta.endsWith('.png') ? 'image/png' : 'image/svg+xml' })
}

export async function leerArchivoLogo(ruta: string): Promise<Buffer> {
    return logos.leer(ruta)
}

export async function borrarArchivoLogo(ruta: string): Promise<void> {
    await logos.borrar(ruta)
}
