import { DateTime } from 'luxon'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { dteVigente, finPlazoAnulacion, type DteFila } from '#fiscal/fel/dte'
import { valorParametro } from '#fiscal/parametros'
import { ZONA_NEGOCIO, hoyGuatemala } from '#ledger/fechas'

/**
 * Plazos de la SAT de una factura con DTE certificado (contrato de localización fiscal §8.3):
 *
 * - `anulable_hasta`: último día para anular el DTE (`finPlazoAnulacion` desde la emisión de la factura,
 *   como `facturas.anular`);
 * - `nota_hasta`: último día de la ventana de notas de crédito (`nota_ventana_meses` desde la
 *   certificación, como `facturas.nota_credito`).
 *
 * Sin DTE certificado (o en anulación) los dos son null: no hay nada que anular en la SAT.
 */
export interface PlazosSat {
    dte: DteFila | null
    anulable_hasta: string | null
    nota_hasta: string | null
}

export async function plazosSat(
    cliente: QueryClientContract,
    factura: { id: number; tipo: string; empresa_id: number; emitida_en: Date | string },
): Promise<PlazosSat> {
    const dte = await dteVigente(cliente, factura.tipo === 'mora' ? 'nota_debito' : 'factura', factura.id)
    if (!dte || !['certificado', 'anulacion_pendiente'].includes(dte.estado)) {
        return { dte, anulable_hasta: null, nota_hasta: null }
    }
    const anulableHasta = finPlazoAnulacion(new Date(factura.emitida_en))
    let notaHasta: string | null = null
    try {
        const meses = await valorParametro<number>(
            Number(factura.empresa_id),
            'nota_ventana_meses',
            hoyGuatemala(),
            cliente,
        )
        if (meses !== null && meses !== undefined) {
            notaHasta = DateTime.fromJSDate(new Date(dte.certificado_en ?? dte.fecha_emision))
                .setZone(ZONA_NEGOCIO)
                .plus({ months: Number(meses) })
                .toISODate()
        }
    } catch {
        notaHasta = null
    }
    return { dte, anulable_hasta: anulableHasta, nota_hasta: notaHasta }
}
