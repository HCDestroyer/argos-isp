import type { Schema, paths } from '@argosisp/contracts'

/**
 * Certificación opcional al cobrar (contrato `certificacion-en-caja.md`, aprobado por el PM el 16 dic
 * 2026; API #446). Manda el más estricto: la empresa (FEL obligatoria, opcional o apagada), la caja
 * (Automática, El cajero elige o Después) y el permiso `pagos.elegir_certificacion`.
 */
type CajaCertificacion = Pick<Schema<'Caja'>, 'id' | 'fiscal' | 'tipo' | 'certificacion' | 'certificar_por_defecto' | 'fel_modo'>
export type CertificacionCaja = NonNullable<Schema<'Caja'>['certificacion']>
type CuerpoPago = paths['/api/v1/pagos']['post']['requestBody']['content']['application/json']
export type MotivoNoCertificar = NonNullable<CuerpoPago['motivo_no_certificar']>

/**
 * Qué muestra la confirmación del cobro (tablero `CertCajaCobrar`):
 * - `nada`: FEL apagada, caja sin factura o sin caja: no se dice nada de la factura.
 * - `interruptor`: empresa opcional, caja «El cajero elige» y el permiso: el cajero decide.
 * - `al_cobrar`: FEL obligatoria o caja automática: «La factura se certifica al cobrar».
 * - `despues`: caja «Después» (o «El cajero elige» que viene apagado, sin el permiso).
 * - `sin_permiso`: caja «El cajero elige» sin el permiso: manda lo que diga la caja.
 */
export type ModoCertificacion = 'nada' | 'interruptor' | 'al_cobrar' | 'despues' | 'sin_permiso'

export function modoCertificacion(caja: CajaCertificacion | null | undefined, puedeElegir: boolean): ModoCertificacion {
    if (!caja || caja.fiscal === false || caja.tipo === 'gastos' || !caja.fel_modo || caja.fel_modo === 'desactivada') {
        return 'nada'
    }
    if (caja.fel_modo === 'obligatoria' || (caja.certificacion ?? 'automatica') === 'automatica') {
        return 'al_cobrar'
    }
    if (caja.certificacion === 'manual') {
        return 'despues'
    }
    if (puedeElegir) {
        return 'interruptor'
    }
    return caja.certificar_por_defecto === false ? 'despues' : 'sin_permiso'
}

/** Cómo viene el interruptor: lo que diga la caja (de fábrica, encendido). */
export function interruptorPorDefecto(caja: CajaCertificacion | null | undefined): boolean {
    return caja?.certificar_por_defecto !== false
}

/** La caja entra en juego (se envía `caja_id` aunque el método no sea efectivo). */
export function cajaDecideCertificacion(caja: CajaCertificacion | null | undefined): boolean {
    return Boolean(caja && caja.fel_modo === 'opcional' && caja.fiscal !== false && caja.certificacion && caja.certificacion !== 'automatica')
}

/** Motivo corto y opcional al no certificar (lista fija aprobada por el PM). */
export const MOTIVOS_NO_CERTIFICAR: { valor: MotivoNoCertificar, etiqueta: string }[] = [
    { valor: 'no_la_pidio', etiqueta: 'No la pidió' },
    { valor: 'certificar_luego', etiqueta: 'La certifico luego' },
    { valor: 'falta_nit', etiqueta: 'Falta el NIT' },
]

export const OPCIONES_CERTIFICACION_CAJA: { valor: CertificacionCaja, etiqueta: string, descripcion: string }[] = [
    { valor: 'automatica', etiqueta: 'Automática', descripcion: 'Certifica al cobrar, como siempre.' },
    { valor: 'elige_operador', etiqueta: 'El cajero elige', descripcion: 'Quien tiene el permiso decide en cada cobro con el interruptor «Certificar factura (FEL)».' },
    { valor: 'manual', etiqueta: 'Después', descripcion: 'No certifica al cobrar: el cliente se lleva su recibo y la factura queda en Fiscal › Por certificar.' },
]

export function etiquetaCertificacionCaja(valor: CertificacionCaja | null | undefined): string {
    return OPCIONES_CERTIFICACION_CAJA.find(o => o.valor === (valor ?? 'automatica'))?.etiqueta ?? 'Automática'
}
