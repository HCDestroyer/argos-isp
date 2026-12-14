/**
 * Semilla de B10 (conciliación con retenciones, tablero `PlanContaConciliar`): el Hotel Posada del
 * Valle (cliente 11) es agente retenedor de IVA (perfil fiscal B4) y tiene una factura de Q3,360.00
 * (IVA Q360.00). Su retención de IVA es el 15 % del IVA (`RET_IVA_ESP`, desde `ret_iva_minimo`
 * Q2,500), Q54.00, y lo que debe llegar al banco es Q3,306.00: esa es la transferencia del extracto
 * de Banrural · Recaudación.
 */
import type { Schema } from '@argosisp/contracts'
import { servicios } from '../servicios/datos'
import { huellaDe, type LineaGuardada, type MovimientoBancoFixture } from '../cobros/datos'

export const CLIENTE_RETENEDOR = 11

/** Perfil fiscal del cliente (B4), como `billing.perfiles_fiscales_cliente`; sin fila = normal. */
export const perfilesFiscales: Record<number, { tipo_impuesto: 'normal' | 'agente_retenedor_iva' | 'exento', retiene_isr: boolean }> = {
    [CLIENTE_RETENEDOR]: { tipo_impuesto: 'agente_retenedor_iva', retiene_isr: false },
}

/** Parámetros de la localización GT que usa `retencionesEsperadas` (empresa en régimen general). */
export const RET_IVA_MINIMO = '2500.00'
export const RET_IVA_ESP_TASA = '15'

const momento = '2026-10-05T15:00:00.000Z'

export const facturaRetencion: Schema<'Factura'> = {
    id: 9601,
    empresa_id: 1,
    empresa_nombre: 'ArgosNet',
    cliente_id: CLIENTE_RETENEDOR,
    cliente_nombre: 'Hotel Posada del Valle',
    servicio_id: servicios.find(s => s.cliente_id === CLIENTE_RETENEDOR)?.id ?? null,
    periodo: '2026-10-05',
    clave_unica: 'cargo-9601',
    emitida_en: momento,
    vence_en: '2026-10-20',
    estado: 'emitida',
    subtotal: '3000.00',
    iva: '360.00',
    total: '3360.00',
    pagado: '0.00',
    acreditado: '0.00',
    fel_uuid: null,
    fel_serie: null,
    fel_numero: null,
    fel_estado: null,
    dte_id: null,
    fel_error: null,
    fel_modo: 'desactivada',
    fel_accion: 'ninguna',
    tipo: 'servicio',
    factura_origen_id: null,
    vencida_en: null,
    anulada_en: null,
    motivo_anulacion: null,
    origen: null,
    id_externo: null,
    cargo_unico: true,
    motivo_sin_costo_id: null,
    motivo_sin_costo_nombre: null,
    motivo_sin_costo_texto: null,
    no_fiscal: null,
    recibo_numero: null,
    recibo_anulado_numero: null,
    abonos: [],
    version: 1,
    created_at: momento,
    updated_at: momento,
}

/** Banrural · Recaudación (cuenta 1.1.02.01, cuenta bancaria 1). */
const CUENTA_RECAUDACION = 6

export const extractoRetencion: Schema<'Extracto'> = {
    id: 2,
    empresa_id: 1,
    cuenta_id: CUENTA_RECAUDACION,
    cuenta_codigo: '1.1.02.01',
    cuenta_nombre: 'Banrural · Recaudación (****4521)',
    cuenta_bancaria_id: 1,
    desde: '2026-10-01',
    hasta: '2026-10-14',
    saldo_inicial: '12000.00',
    saldo_final: '15506.00',
    archivo: 'banrural-recaudacion-oct.csv',
    sha256: '9f2c4e1a7b3d5f60812a4c6e8b0d2f4a6c8e0b2d4f6a8c0e2b4d6f8a0c2e4b6d',
    motivo_no_encadena: null,
    lineas: 2,
    conciliadas: 0,
    importado_por: 1,
    created_at: '2026-10-15T15:00:00.000Z',
}

const LINEAS: [string, string, string | null, string, string][] = [
    ['2026-10-09', 'TRANSFERENCIA HOTEL POSADA DEL VALLE', 'TRF-60231', '3306.00', '15306.00'],
    ['2026-10-12', 'DEPOSITO MONETARIO 0098812', '0098812', '200.00', '15506.00'],
]

export const lineasRetencion: LineaGuardada[] = LINEAS.map(([fecha, descripcion, referencia, monto, saldo], indice) => ({
    id: 101 + indice,
    extracto_id: extractoRetencion.id,
    empresa_id: 1,
    cuenta_id: CUENTA_RECAUDACION,
    orden: indice + 1,
    fecha,
    descripcion,
    referencia,
    monto,
    saldo,
    huella: huellaDe({ fecha, monto, referencia, descripcion }, 1),
}))

/** Saldo de apertura de la cuenta en el libro (el saldo inicial del extracto). */
export const movimientoAperturaRecaudacion: MovimientoBancoFixture = { movimiento_id: 9110, asiento_id: 9001, origen_tipo: 'ajuste', origen_id: null, fecha: '2026-09-30', descripcion: 'Saldo al 30/09/2026', monto: '12000.00', cuenta_id: CUENTA_RECAUDACION, empresa_id: 1 }
