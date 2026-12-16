/**
 * Datos de contabilidad B5–B10 (diseño aprobado por el PM el 14 dic 2026): depósitos anulados y ya en
 * el banco, devoluciones de saldo a favor, subcuentas de gasto e ingreso de la empresa, anticipos a
 * proveedores y constancias de retención por recibir. Tipados con `@argosisp/contracts` y con los
 * mismos valores por defecto que devuelve la API (A3).
 */
import type { Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import { HOY_FIXTURES } from '../facturacion/datos'
import { ASIENTO_DEPOSITO_BASE } from '../cobros/datos'
import { codigoCliente } from '../clientes/datos'

type Deposito = Schema<'Deposito'>
type DevolucionSaldo = Schema<'DevolucionSaldo'>
type AnticipoProveedor = Schema<'AnticipoProveedor'>
type ConstanciaPorRecibir = Schema<'ConstanciaPorRecibir'>
type Cuenta = Schema<'Cuenta'>
type Pago = Schema<'Pago'>

/** Cliente con saldo a favor que se le devuelve (Ferretería San José, empresa ArgosNet). */
export const CLIENTE_SALDO_A_FAVOR = 15
/** Cliente agente retenedor de IVA (Hotel Posada del Valle): cobrar sin la constancia (B10). */
export const CLIENTE_RETENEDOR = 11
/** Proveedor sin compras por pagar (EEGSA): aplicar su anticipo responde 422 `proveedor_sin_compras`. */
export const PROVEEDOR_SIN_COMPRAS = 5

/** Días entre dos fechas `YYYY-MM-DD`. */
export function diasEntre(desde: string, hasta: string): number {
    return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000)
}

/** Pago con excedente del cliente con saldo a favor: Q 550.00 sin facturas (queda a favor). */
export function pagoConExcedente(): Pago {
    return {
        id: 9101,
        empresa_id: 1,
        cobro_id: null,
        cliente_id: CLIENTE_SALDO_A_FAVOR,
        metodo: 'transferencia',
        monto: '550.00',
        comision: '0.00',
        referencia: 'TRX-55120',
        caja_id: null,
        pasarela: null,
        estado: 'registrado',
        nota: 'Pagó el año adelantado y luego retiró el servicio',
        registrado_por: 1,
        historico: false,
        aplicaciones: [],
        anulado_en: null,
        motivo_anulacion: null,
        banco_origen_id: 2,
        banco_origen_nombre: 'Banco Industrial',
        cuenta_bancaria_id: 2,
        cuenta_bancaria_nombre: 'Banco Industrial · Monetaria',
        proveedor_cobro_id: null,
        proveedor_cobro_nombre: null,
        liquidacion_id: null,
        version: 1,
        created_at: '2026-09-03T16:00:00.000Z',
        updated_at: '2026-09-03T16:00:00.000Z',
    }
}

/**
 * Un depósito anulado (la boleta se registró dos veces) y uno que el banco ya muestra. Ids altos y sin
 * custodio ni turno: no cambian la custodia, el esperado de un turno ni lo que está en camino.
 */
export function depositosB5(): Deposito[] {
    const base = {
        empresa_id: 1,
        cuenta_id: 16,
        cuenta_codigo: '1.1.02.02',
        cuenta_nombre: 'Banco Industrial · Monetaria (****3456)',
        cuenta_bancaria_id: 2,
        banco_id: null,
        con_archivo: true,
        archivo_tipo: 'image/jpeg',
        archivo_tamano: 182_400,
        archivo_nombre: 'boleta.jpg',
        registrado_por: 1,
        registrado_por_nombre: 'Ana Administradora',
        turno_cajero_id: null,
        turno_cajero_nombre: null,
        diferencia_pendiente_id: null,
    } as const
    return [
        {
            ...base,
            id: 901,
            caja_id: null,
            caja_nombre: null,
            turno_id: null,
            origen: 'custodia',
            custodio_id: null,
            custodio_nombre: 'Marta Gómez',
            monto: '1200.00',
            boleta: '55100987',
            fecha: '2026-10-09',
            estado: 'en_transito',
            anulado: true,
            acreditado_en: null,
            anulado_en: '2026-10-09T21:02:00.000Z',
            motivo_anulacion: 'La boleta se registró dos veces',
            anulado_por: 1,
            anulado_por_nombre: 'Ana Administradora',
            asiento_id: ASIENTO_DEPOSITO_BASE + 901,
            asiento_reverso_id: ASIENTO_DEPOSITO_BASE + 1901,
            created_at: '2026-10-09T21:00:00.000Z',
        },
        {
            ...base,
            id: 902,
            caja_id: null,
            caja_nombre: null,
            turno_id: null,
            origen: 'custodia',
            custodio_id: null,
            custodio_nombre: 'Sofía Méndez',
            monto: '2980.00',
            boleta: '66001234',
            fecha: '2026-10-11',
            estado: 'acreditado',
            anulado: false,
            acreditado_en: '2026-10-12',
            anulado_en: null,
            motivo_anulacion: null,
            anulado_por: null,
            anulado_por_nombre: null,
            asiento_id: ASIENTO_DEPOSITO_BASE + 902,
            asiento_reverso_id: null,
            created_at: '2026-10-11T18:05:00.000Z',
        },
    ]
}

function devolucion(id: number, datos: Partial<DevolucionSaldo> & Pick<DevolucionSaldo, 'cliente_id' | 'cliente_nombre' | 'monto' | 'metodo' | 'referencia' | 'fecha' | 'motivo'>): DevolucionSaldo {
    return {
        id,
        empresa_id: 1,
        cuenta_bancaria_id: 2,
        cuenta_id: 16,
        cuenta_codigo: '1.1.02.02',
        cuenta_nombre: 'Banco Industrial · Monetaria (****3456)',
        asiento_id: 9800 + id,
        estado: 'vigente',
        anulada_en: null,
        motivo_anulacion: null,
        fuentes: [],
        registrado_por: 1,
        registrado_por_nombre: 'Ana Administradora',
        cliente_codigo: codigoCliente(datos.cliente_id),
        created_at: `${datos.fecha}T21:40:00.000Z`,
        ...datos,
    }
}

/** Devoluciones de saldo: una vigente y una anulada de Ferretería San José, más las de otros clientes. */
export function devolucionesIniciales(): DevolucionSaldo[] {
    return [
        devolucion(1, {
            cliente_id: CLIENTE_SALDO_A_FAVOR,
            cliente_nombre: 'Ferretería San José',
            monto: '200.00',
            metodo: 'transferencia',
            referencia: 'TRX-61877',
            fecha: '2026-10-08',
            motivo: 'Pidió la devolución al retirar el servicio',
            fuentes: [{ tipo: 'pago', id: 9101, monto: '200.00' }],
        }),
        devolucion(2, {
            cliente_id: CLIENTE_SALDO_A_FAVOR,
            cliente_nombre: 'Ferretería San José',
            monto: '200.00',
            metodo: 'cheque',
            referencia: '1042',
            cuenta_bancaria_id: 1,
            cuenta_id: 6,
            cuenta_codigo: '1.1.02.01',
            cuenta_nombre: 'Banco principal',
            fecha: '2026-10-06',
            motivo: 'Pidió la devolución al retirar el servicio',
            estado: 'anulada',
            anulada_en: '2026-10-07T15:10:00.000Z',
            motivo_anulacion: 'El cheque salió a nombre equivocado',
            fuentes: [{ tipo: 'pago', id: 9101, monto: '200.00' }],
        }),
        devolucion(3, {
            cliente_id: 17,
            cliente_nombre: 'Silvia Patricia Orellana',
            monto: '85.00',
            metodo: 'cheque',
            referencia: '1051',
            cuenta_bancaria_id: 1,
            cuenta_id: 6,
            cuenta_codigo: '1.1.02.01',
            cuenta_nombre: 'Banco principal',
            fecha: '2026-10-14',
            motivo: 'Pagó dos veces el mismo mes',
            fuentes: [{ tipo: 'saldo_inicial', id: 4, monto: '85.00' }],
        }),
        devolucion(4, {
            cliente_id: 18,
            cliente_nombre: 'Kevin Alexander Choc',
            monto: '415.00',
            metodo: 'transferencia',
            referencia: 'TRX-70002',
            fecha: '2026-10-05',
            motivo: 'Nota de crédito por instalación no hecha',
            fuentes: [{ tipo: 'nota_credito', id: 7, monto: '415.00' }],
        }),
    ]
}

/** Saldo a favor que ya se devolvió (vigente) a un cliente en una empresa. */
export function devueltoA(devoluciones: readonly DevolucionSaldo[], clienteId: number, empresas: (id: number) => boolean): Decimal {
    return devoluciones
        .filter(d => d.cliente_id === clienteId && d.estado === 'vigente' && empresas(d.empresa_id))
        .reduce((suma, d) => suma.plus(d.monto), new Decimal(0))
}

function cuenta(id: number, codigo: string, nombre: string, tipo: Cuenta['tipo'], padre: number, datos: Partial<Cuenta> = {}): Cuenta {
    return {
        empresa_id: null,
        id,
        codigo,
        nombre,
        tipo,
        padre_id: padre,
        imputable: true,
        auxiliar_cliente: false,
        activa: true,
        pais: 'GT',
        naturaleza: tipo === 'gasto' ? 'deudora' : 'acreedora',
        contracuenta: false,
        reinicia_anual: true,
        auxiliar_proveedor: false,
        categoria_fiscal: tipo === 'gasto' ? 'deducible' : null,
        libro_inventario: false,
        categoria_flujo: 'operacion',
        interna: false,
        // como la API: el uso solo viene en las subcuentas de gasto o ingreso de una empresa
        movimientos: null,
        ultimo_movimiento: null,
        version: 1,
        created_at: '2026-01-02T12:00:00.000Z',
        updated_at: '2026-01-02T12:00:00.000Z',
        ...datos,
    }
}

/**
 * Dos grupos que admiten subcuentas (`5.2 Gastos de operación` y `4.1 Ingresos por servicios`), con
 * cuentas del plan (`empresa_id` null) y subcuentas de ArgosNet (empresa 1), una de ellas inactiva.
 */
export function cuentasB7(): Cuenta[] {
    return [
        cuenta(901, '5.2', 'Gastos de operación', 'gasto', 14, { imputable: false, categoria_fiscal: null }),
        cuenta(902, '5.2.11', 'Sueldos y salarios', 'gasto', 901),
        cuenta(903, '5.2.12', 'Energía de nodos', 'gasto', 901),
        cuenta(904, '5.2.14', 'Alquiler de torres', 'gasto', 901, { empresa_id: 1, movimientos: 10, ultimo_movimiento: '2026-10-01' }),
        cuenta(905, '5.2.15', 'Combustible de cuadrillas', 'gasto', 901, { empresa_id: 1, movimientos: 38, ultimo_movimiento: '2026-10-12' }),
        cuenta(906, '5.2.16', 'Publicidad en radio', 'gasto', 901, { empresa_id: 1, activa: false, categoria_fiscal: 'publicidad', version: 2, movimientos: 14, ultimo_movimiento: '2026-06-30' }),
        cuenta(911, '4.1', 'Ingresos por servicios', 'ingreso', 11, { imputable: false }),
        cuenta(912, '4.1.05', 'Venta de equipos', 'ingreso', 911, { empresa_id: 1, movimientos: 9, ultimo_movimiento: '2026-10-05' }),
    ]
}

/** Saldo del año de las cuentas de B7 (movimientos de 2026; el libro de los fixtures no los trae). */
export const SALDOS_ANIO_B7: Record<number, string> = {
    902: '96400.00',
    903: '14280.00',
    904: '33000.00',
    905: '8915.50',
    906: '0.00',
    912: '18750.00',
}

function anticipo(id: number, datos: Partial<AnticipoProveedor> & Pick<AnticipoProveedor, 'proveedor_id' | 'proveedor_nombre' | 'fecha' | 'monto'>): AnticipoProveedor {
    const aplicado = (datos.aplicaciones ?? []).filter(a => a.estado === 'vigente').reduce((suma, a) => suma.plus(a.monto), new Decimal(0))
    const anulado = datos.estado === 'anulado'
    return {
        id,
        empresa_id: 1,
        metodo: 'cuenta_bancaria',
        caja_id: null,
        turno_id: null,
        banco_id: null,
        cuenta_bancaria_id: 2,
        cuenta_id: 16,
        cuenta_codigo: '1.1.02.02',
        saldo: anulado ? '0.00' : new Decimal(datos.monto).minus(aplicado).toFixed(2),
        aplicado: aplicado.toFixed(2),
        referencia: null,
        descripcion: null,
        asiento_id: 9700 + id,
        estado: 'vigente',
        anulado_en: null,
        motivo_anulacion: null,
        asiento_reverso_id: null,
        registrado_por: 1,
        registrado_por_nombre: 'Ana Administradora',
        created_at: `${datos.fecha}T17:00:00.000Z`,
        aplicaciones: [],
        ...datos,
    }
}

function aplicacion(id: number, compraId: number, documento: string, fecha: string, monto: string, anulada?: { en: string, motivo: string }): AnticipoProveedor['aplicaciones'][number] {
    return {
        id,
        compra_id: compraId,
        documento,
        fecha,
        monto,
        estado: anulada ? 'anulada' : 'vigente',
        anulado_en: anulada?.en ?? null,
        motivo_anulacion: anulada?.motivo ?? null,
        asiento_id: 9750 + id,
        asiento_reverso_id: anulada ? 9790 + id : null,
    }
}

/** Anticipos: por aplicar, parte aplicado (con una aplicación deshecha), aplicado completo y anulado. */
export function anticiposIniciales(): AnticipoProveedor[] {
    return [
        anticipo(1, {
            proveedor_id: 1,
            proveedor_nombre: 'Ciclo Sport, S.A.',
            fecha: '2026-10-10',
            monto: '1500.00',
            referencia: 'TRX-99812',
            descripcion: 'Adelanto de los premios de diciembre',
        }),
        anticipo(2, {
            proveedor_id: 4,
            proveedor_nombre: 'Servicios de Limpieza Ramírez',
            fecha: '2026-10-02',
            monto: '2500.00',
            metodo: 'banco',
            banco_id: 1,
            cuenta_bancaria_id: null,
            cuenta_id: 6,
            cuenta_codigo: '1.1.02.01',
            referencia: '1042',
            descripcion: 'Limpieza de octubre a diciembre',
            aplicaciones: [
                aplicacion(1, 5, 'FACT B-1201', '2026-10-06', '1000.00'),
                aplicacion(2, 5, 'FACT B-1201', '2026-10-05', '400.00', { en: '2026-10-06T15:00:00.000Z', motivo: 'Se aplicó a la compra equivocada' }),
            ],
        }),
        anticipo(3, {
            proveedor_id: PROVEEDOR_SIN_COMPRAS,
            proveedor_nombre: 'Empresa Eléctrica de Guatemala, S.A. (EEGSA)',
            fecha: '2026-10-13',
            monto: '650.00',
            referencia: 'TRX-99901',
            descripcion: 'Depósito de garantía del nodo nuevo',
        }),
        anticipo(4, {
            proveedor_id: 2,
            proveedor_nombre: 'Electrónica Central',
            fecha: '2026-09-05',
            monto: '1200.00',
            metodo: 'banco',
            banco_id: 1,
            cuenta_bancaria_id: null,
            cuenta_id: 6,
            cuenta_codigo: '1.1.02.01',
            referencia: '1031',
            estado: 'anulado',
            anulado_en: '2026-09-08T16:00:00.000Z',
            motivo_anulacion: 'El proveedor nunca cobró el cheque',
            asiento_reverso_id: 9799,
        }),
    ]
}

function porRecibir(id: number, datos: Partial<ConstanciaPorRecibir> & Pick<ConstanciaPorRecibir, 'cliente_id' | 'cliente_nombre' | 'pago_id' | 'impuesto' | 'monto' | 'fecha_pago'>): ConstanciaPorRecibir {
    return {
        id,
        empresa_id: 1,
        factura_id: null,
        impuesto_codigo: datos.impuesto === 'iva' ? 'RET_IVA_ESP' : 'RET_ISR_OPC',
        dias: diasEntre(datos.fecha_pago, HOY_FIXTURES),
        estado: 'por_recibir',
        constancia_id: null,
        numero: null,
        recibida_en: null,
        registrado_por: 2,
        created_at: `${datos.fecha_pago}T17:00:00.000Z`,
        ...datos,
    }
}

/** Constancias por recibir: dos de más de 30 días (ámbar), dos recientes, una recibida y una anulada. */
export function constanciasPorRecibirIniciales(): ConstanciaPorRecibir[] {
    return [
        porRecibir(1, { cliente_id: 3, cliente_nombre: 'Comercial El Progreso, S.A.', pago_id: 8101, factura_id: 309, impuesto: 'iva', monto: '162.86', fecha_pago: '2026-09-03' }),
        porRecibir(2, { cliente_id: 3, cliente_nombre: 'Comercial El Progreso, S.A.', pago_id: 8101, factura_id: 309, impuesto: 'isr', monto: '50.00', fecha_pago: '2026-09-03' }),
        porRecibir(3, { cliente_id: CLIENTE_RETENEDOR, cliente_nombre: 'Hotel Posada del Valle', pago_id: 8102, factura_id: 1109, impuesto: 'iva', monto: '19.29', fecha_pago: '2026-10-03' }),
        porRecibir(4, { cliente_id: 6, cliente_nombre: 'Farmacia La Bendición', pago_id: 8103, factura_id: 609, impuesto: 'iva', monto: '180.35', fecha_pago: '2026-10-10' }),
        porRecibir(5, { cliente_id: 15, cliente_nombre: 'Ferretería San José', pago_id: 8104, factura_id: null, impuesto: 'iva', monto: '96.43', fecha_pago: '2026-08-18', estado: 'recibida', constancia_id: 31, numero: 'CR-2026-003318', recibida_en: '2026-09-03' }),
        porRecibir(6, { cliente_id: 2, cliente_nombre: 'Juan Carlos Ramírez', pago_id: 8105, factura_id: null, impuesto: 'iva', monto: '24.11', fecha_pago: '2026-08-04', estado: 'anulada' }),
    ]
}
