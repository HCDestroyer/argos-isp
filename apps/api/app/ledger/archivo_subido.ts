import { readFile } from 'node:fs/promises'
import type { HttpContext } from '@adonisjs/core/http'
import { ValidacionFallida } from '#shared/errores'
import { TAMANO_MAXIMO_COMPROBANTE } from '#billing/comprobantes_archivos'

/** Archivo `archivo` de un multipart (uno, hasta 5 MB); null si no vino (la acción decide si es 422). */
export async function archivoSubido(
    ctx: HttpContext,
): Promise<{ contenido: Uint8Array; nombre: string | null } | null> {
    const archivos = ctx.request.files('archivo')
    if (archivos.length > 1) {
        throw new ValidacionFallida([{ field: 'archivo', message: 'Adjunta un solo archivo', rule: 'uno' }])
    }
    const archivo = archivos[0]
    if (!archivo?.tmpPath) return null
    if (archivo.size > TAMANO_MAXIMO_COMPROBANTE) {
        throw new ValidacionFallida([{ field: 'archivo', message: 'El máximo es 5 MB', rule: 'tamano' }])
    }
    return { contenido: await readFile(archivo.tmpPath), nombre: archivo.clientName }
}
