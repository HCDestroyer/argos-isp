import type { Schema } from '@argosisp/contracts'

type Cuenta = Schema<'Cuenta'>

/** Fila de `billing.cuentas_ingreso` (defecto, plan y adicional; los conceptos guardan la suya en el concepto). */
export interface AsignacionIngresoFila {
    empresa_id: number
    ambito: 'defecto' | 'plan' | 'adicional'
    /** Solo en `defecto`: internet, cable, iptv, adicional, concepto. */
    clave: 'internet' | 'cable' | 'iptv' | 'adicional' | 'concepto' | null
    referencia_id: number | null
    componente: 'internet' | 'cable' | 'iptv' | null
    /** null = la de siempre (en `defecto`, la de fábrica). */
    cuenta_id: number | null
    version: number
    actualizado_por: { id: number, nombre: string } | null
    actualizado_en: string | null
}

export interface CuentasIngresoFixtures {
    asignaciones: AsignacionIngresoFila[]
    /** Quién y cuándo cambió la cuenta de cada concepto (la cuenta vive en `conceptosCargo`). */
    conceptos: Record<number, { actualizado_por: { id: number, nombre: string }, actualizado_en: string }>
}

const CREADA = '2026-08-01T12:00:00.000Z'
const ANA = { id: 7, nombre: 'Ana Contreras' }

function cuenta(id: number, codigo: string, nombre: string, padre: number, datos: Partial<Cuenta> = {}): Cuenta {
    return {
        empresa_id: null,
        id,
        codigo,
        nombre,
        tipo: 'ingreso',
        padre_id: padre,
        imputable: true,
        auxiliar_cliente: false,
        activa: true,
        pais: 'GT',
        naturaleza: 'acreedora',
        contracuenta: false,
        reinicia_anual: true,
        auxiliar_proveedor: false,
        categoria_fiscal: null,
        libro_inventario: false,
        categoria_flujo: 'operacion',
        interna: false,
        movimientos: null,
        ultimo_movimiento: null,
        version: 1,
        created_at: CREADA,
        updated_at: CREADA,
        ...datos,
    }
}

/**
 * Cuentas de ingreso del tablero `CuentasIngreso`: las del sistema que faltaban en el plan de los
 * fixtures (sobrantes 4.1.04, puntos 4.1.06 y la interna 4.3.01) y tres subcuentas de ArgosNet
 * (empresa 1) dentro de `4.1` (id 911, `contaB5b10/datos.ts`).
 */
export function cuentasIngresoIniciales(): Cuenta[] {
    return [
        cuenta(924, '4.1.04', 'Sobrantes de caja', 911),
        cuenta(925, '4.1.06', 'Ingresos por puntos de lealtad', 911),
        cuenta(926, '4.3.01', 'Ingresos por recibos internos', 11, { interna: true }),
        cuenta(921, '4.1.07', 'Ingresos por instalación', 911, { empresa_id: 1, movimientos: 0 }),
        cuenta(922, '4.1.08', 'Ingresos por streaming y TV', 911, { empresa_id: 1, movimientos: 0 }),
        cuenta(923, '4.1.09', 'Enlaces dedicados', 911, { empresa_id: 1, movimientos: 0 }),
    ]
}

/** El plan Pyme (3) a «Enlaces dedicados» y el usuario de IPTV (adicional 2) a streaming, en ArgosNet. */
export function cuentasIngresoAsignaciones(): CuentasIngresoFixtures {
    return {
        asignaciones: [
            { empresa_id: 1, ambito: 'plan', clave: null, referencia_id: 3, componente: 'internet', cuenta_id: 923, version: 1, actualizado_por: ANA, actualizado_en: '2026-12-12T16:00:00.000Z' },
            { empresa_id: 1, ambito: 'adicional', clave: null, referencia_id: 2, componente: null, cuenta_id: 922, version: 1, actualizado_por: ANA, actualizado_en: '2026-12-12T16:05:00.000Z' },
        ],
        conceptos: {},
    }
}
