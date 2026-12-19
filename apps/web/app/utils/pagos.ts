import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import Decimal from 'decimal.js'

/**
 * Facturación › Pagos (diseño del 16 dic aprobado por el PM con las 8 recomendaciones; tableros
 * `Pagos1216*`; API #449): textos de la lista, la vista rápida y la ficha del pago.
 */
type PagoVista = Schema<'Pago'>
type SatPago = NonNullable<PagoVista['sat']>

/** Columna «SAT»: estado con ícono, texto y color, y la línea de abajo («0 de 2», «caja sin factura»). */
export function presentacionSat(sat: SatPago | undefined, anulado = false): { etiqueta: string, color: NonNullable<BadgeProps['color']>, icono: string, detalle: string } | null {
    if (!sat) {
        return null
    }
    if (anulado && sat.certificadas > 0) {
        return { etiqueta: 'Sigue certificada', color: 'neutral', icono: 'i-lucide-circle-x', detalle: 'la factura no cambia' }
    }
    switch (sat.estado) {
        case 'certificada':
            return { etiqueta: 'Certificada', color: 'success', icono: 'i-lucide-check', detalle: `${sat.certificadas} de ${sat.facturas}` }
        case 'sin_certificar':
            return { etiqueta: 'Sin certificar', color: 'warning', icono: 'i-lucide-clock', detalle: `${sat.certificadas} de ${sat.facturas}` }
        case 'rechazada':
            return { etiqueta: 'Rechazada', color: 'error', icono: 'i-lucide-circle-x', detalle: `${sat.certificadas} de ${sat.facturas}` }
        case 'solo_recibo':
            return { etiqueta: 'Solo recibo', color: 'neutral', icono: 'i-lucide-receipt', detalle: 'caja sin factura' }
        case 'sin_facturas':
            return { etiqueta: 'Sin facturas', color: 'neutral', icono: 'i-lucide-wallet', detalle: 'todo a saldo a favor' }
        default:
            return null
    }
}

/** Método en una pastilla y la referencia abajo («boleta 88213490», «ref. 55120111»). */
export function referenciaPago(pago: Pick<PagoVista, 'metodo' | 'referencia' | 'pasarela'>): string | null {
    if (!pago.referencia) {
        return pago.metodo === 'pasarela' ? (pago.pasarela ?? null) : null
    }
    switch (pago.metodo) {
        case 'deposito':
            return `boleta ${pago.referencia}`
        case 'remesa':
            return pago.referencia
        case 'debito':
            return `aut. ${pago.referencia}`
        case 'ach':
            return `ACH ${pago.referencia}`
        default:
            return `ref. ${pago.referencia}`
    }
}

export const ICONOS_METODO: Record<PagoVista['metodo'], string> = {
    caja: 'i-lucide-banknote',
    deposito: 'i-lucide-landmark',
    transferencia: 'i-lucide-zap',
    ach: 'i-lucide-zap',
    remesa: 'i-lucide-landmark',
    agente: 'i-lucide-store',
    debito: 'i-lucide-credit-card',
    pasarela: 'i-lucide-globe',
}

/** Número que identifica el pago en la lista: el recibo si lo tiene, si no «Pago #N». */
export function identidadPago(pago: Pick<PagoVista, 'id' | 'recibo_numero'>): string {
    return pago.recibo_numero ? `Recibo #${pago.recibo_numero}` : `Pago #${pago.id}`
}

/** «Caja Central» / «Karla Ruiz», o la procedencia sin caja («En línea · Portal»). */
export function cajaOCajero(pago: Pick<PagoVista, 'caja_nombre' | 'cajero_nombre' | 'procedencia' | 'caja_id'>): { linea: string, sub: string | null } {
    const linea = pago.caja_nombre ?? pago.procedencia?.texto ?? (pago.caja_id ? `Caja #${pago.caja_id}` : '—')
    return { linea, sub: pago.cajero_nombre ?? null }
}

/** Cuánto dejó el pago como saldo a favor (lo que no aplicó a facturas). */
export function saldoAFavorPago(pago: Pick<PagoVista, 'monto' | 'aplicaciones' | 'retenido'>): Decimal {
    const aplicado = pago.aplicaciones.reduce((suma, a) => suma.plus(a.monto), new Decimal(0))
    const resto = new Decimal(pago.monto).plus(pago.retenido ?? '0').minus(aplicado)
    return resto.gt(0) ? resto : new Decimal(0)
}

/** La acción de `GET /pagos/:id` (#449): `undefined` si el rol no la tiene. */
export function accionDePago(acciones: readonly Schema<'AccionPago'>[] | undefined, nombre: Schema<'AccionPago'>['accion']): Schema<'AccionPago'> | undefined {
    return acciones?.find(a => a.accion === nombre)
}

/** Acciones del pago que se abren en una ventana (`PagoAccionesModales`). */
export type AccionModalPago = 'anular' | 'diferencia' | 'certificar' | 'adjuntar' | 'reemplazar'
