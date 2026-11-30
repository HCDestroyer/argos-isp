import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado, ValidacionFallida } from '#shared/errores'
import {
    TAMANO_MAXIMO_COMPROBANTE,
    detectarTipoComprobante,
    nuevaRutaComprobante,
    type TipoComprobante,
} from '#billing/comprobantes_archivos'
import type { ArchivoSubido } from '#ledger/comprobantes_egreso'

/**
 * Foto o PDF de la boleta de un depósito (pedido de A4, 27 nov 2026). Opcional. Vive en el
 * almacenamiento compartido de los comprobantes (`COMPROBANTES_DIR/depositos/…`, regla 14); la fila
 * de `ledger.depositos` guarda la ruta, el tipo, el tamaño y el nombre.
 */

/** null si no vino archivo; 422 en `archivo` (tamano o tipo) si vino y no sirve. */
export function validarArchivoBoleta(
    archivo: ArchivoSubido | null | undefined,
): { tipo: TipoComprobante; ruta: string } | null {
    const contenido = archivo?.contenido
    if (!contenido || contenido.length === 0) return null
    if (contenido.length > TAMANO_MAXIMO_COMPROBANTE) {
        throw new ValidacionFallida([{ field: 'archivo', message: 'El máximo es 5 MB', rule: 'tamano' }])
    }
    const tipo = detectarTipoComprobante(contenido)
    if (!tipo) {
        throw new ValidacionFallida([
            { field: 'archivo', message: 'Solo fotos JPG, PNG o WebP, o un PDF', rule: 'tipo' },
        ])
    }
    return { tipo, ruta: `depositos/${nuevaRutaComprobante(tipo)}` }
}

export async function archivoDeDeposito(
    depositoId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<{ archivo: string; tipo: TipoComprobante; empresa_id: number; caja_id: number | null }> {
    const fila = (await cliente
        .from('ledger.depositos')
        .where('id', depositoId)
        .select('empresa_id', 'caja_id', 'archivo', 'archivo_tipo')
        .first()) as {
        empresa_id: number
        caja_id: number | null
        archivo: string | null
        archivo_tipo: TipoComprobante | null
    } | null
    if (!fila) throw new NoEncontrado(`El depósito ${depositoId} no existe`)
    if (!fila.archivo || !fila.archivo_tipo) {
        throw new NoEncontrado(`El depósito ${depositoId} no tiene archivo de la boleta`)
    }
    return {
        archivo: fila.archivo,
        tipo: fila.archivo_tipo,
        empresa_id: Number(fila.empresa_id),
        caja_id: fila.caja_id === null ? null : Number(fila.caja_id),
    }
}
