import { PLAN_CUENTAS } from '#ledger/plan_cuentas'
import type { CategoriaFlujo, DefinicionCuentaPaquete } from '#fiscal/localizacion'

/**
 * Cuentas de Guatemala que agrega `gt-2026.1` (contrato §6.1). Se respetan los códigos actuales
 * (`1.1.03` es CxC, `2.1.02` es IVA débito); no se copian los de Odoo (inv. D.1).
 *
 * El paquete parte del plan base de `#ledger/plan_cuentas` (que siembra el seeder): en una base
 * nueva la migración corre antes que el seeder y las cuentas GT necesitan a sus padres.
 */

export const CUENTAS_GT = {
    IVA_CREDITO: '1.1.04',
    IVA_RETENIDO_CLIENTES: '1.1.05',
    ISR_RETENIDO_CLIENTES: '1.1.06',
    ISR_PAGOS_TRIMESTRALES: '1.1.07',
    ISO_POR_ACREDITAR: '1.1.08',
    PAGOS_ANTICIPADOS_IMPUESTOS: '1.1.09',
    COBROS_POR_LIQUIDAR: '1.1.10',
    FONDOS_EN_TRANSITO: '1.1.11',
    ESTIMACION_INCOBRABLES: '1.1.12',
    GASTOS_PAGADOS_ANTICIPADO: '1.1.13',
    /** gt-2026.4 (inventario, `contratos/inventario.md` §3): valor del kardex de la empresa */
    INVENTARIOS: '1.1.14',
    /**
     * gt-2026.6 (B1 del plan de contabilidad, §5.7): efectivo que ya salió de una caja de cobros y
     * aún no llega al banco, a nombre de quien dijo «Recibí» (el auxiliar es por persona, en
     * `ledger.entregas` y `ledger.depositos`). Código por confirmar con el contador.
     */
    EFECTIVO_EN_CUSTODIA: '1.1.15',
    /**
     * gt-2026.8 (B8 del plan de contabilidad): lo pagado a un proveedor antes de su factura, con
     * auxiliar por proveedor; se aplica a sus compras al crédito. Código por confirmar con el contador.
     */
    ANTICIPOS_PROVEEDORES: '1.1.16',
    /**
     * gt-2026.7 (B11, caja sin factura; decisión del PM del 25 nov 2026): cuentas **internas**
     * (`interna = true`): fuera de los libros fiscales y de las declaraciones; las ve quien tiene
     * `contabilidad.ver_cuentas_internas`. Códigos por confirmar con el contador.
     */
    INGRESOS_INTERNOS: '4.3.01',
    GASTOS_INTERNOS: '5.7.01',
    PROPIEDAD_PLANTA_EQUIPO: '1.2.01',
    DEPRECIACION_ACUMULADA: '1.2.02',
    PROVEEDORES: '2.1.03',
    RETENCIONES_IVA_POR_PAGAR: '2.1.04',
    RETENCIONES_ISR_POR_PAGAR: '2.1.05',
    IVA_POR_PAGAR: '2.1.06',
    ISR_POR_PAGAR: '2.1.07',
    ISO_POR_PAGAR: '2.1.08',
    PC_POR_PAGAR: '2.1.09',
    PASIVO_LEALTAD: '2.1.10',
    IVA_POR_CERTIFICAR: '2.1.11',
    INGRESOS_COBRADOS_ANTICIPADO: '2.1.12',
    CAPITAL_SOCIAL: '3.1.01',
    RESERVA_LEGAL: '3.2.01',
    UTILIDADES_ACUMULADAS: '3.3.01',
    RESULTADO_EJERCICIO: '3.3.02',
    PERDIDAS_GANANCIAS: '3.3.03',
    INGRESOS_DIFERIDOS_LEALTAD: '4.1.05',
    INGRESOS_PUNTOS: '4.1.06',
    DIFERENCIAL_CAMBIARIO: '4.2.01',
    GANANCIA_VENTA_ACTIVOS: '4.2.02',
    /** gt-2026.2 (fase 4, decisión g del líder): lo cobrado después de un castigo */
    RECUPERACION_INCOBRABLES: '4.2.03',
    /** gt-2026.4 (inventario §3): conteo con sobrante y ajuste positivo */
    SOBRANTES_INVENTARIO: '4.2.04',
    PREMIOS_PROMOCIONES: '5.1.03',
    DEPRECIACIONES: '5.3.01',
    CUENTAS_INCOBRABLES: '5.3.02',
    IMPUESTOS_DEDUCIBLES: '5.3.03',
    IMPUESTO_PC: '5.3.04',
    DIFERENCIAS_COBRO: '5.3.05',
    PERDIDA_BAJA_ACTIVOS: '5.3.06',
    GASTOS_BANCARIOS: '5.3.07',
    GASTOS_NO_DEDUCIBLES: '5.4.01',
    MULTAS_TRIBUTARIAS: '5.4.02',
    IMPUESTO_SOBRE_RENTA: '5.5.01',
    /** gt-2026.4 (inventario §3) */
    MATERIALES_INSTALACION: '5.2.07',
    COSTO_VENTAS: '5.6',
    COSTO_EQUIPO_VENDIDO: '5.6.01',
    MERMAS_INVENTARIO: '5.6.02',
} as const

/**
 * H39 (auditor, inventario fase A): cuentas que solo mueve el kardex (`#inventario/kardex`), nunca una
 * contrapartida elegida por el usuario (asiento manual, extracto, regla de conciliación, premio,
 * línea de compra sin producto). Así 1.1.14 siempre cuadra con el kardex (§8.1).
 */
export const CUENTAS_DEL_KARDEX: readonly string[] = ['1.1.14']

/** ¿Es una cuenta del kardex (o una hija suya)? */
export function esCuentaDelKardex(codigo: string): boolean {
    return CUENTAS_DEL_KARDEX.some((c) => codigo === c || codigo.startsWith(`${c}.`))
}

/** Clases de activo fijo: una cuenta de costo y una de depreciación acumulada por clase. */
export const CLASES_ACTIVO = [
    { sufijo: '01', clave: 'equipo_red', nombre: 'Equipo de red' },
    { sufijo: '02', clave: 'computacion', nombre: 'Equipo de computación' },
    { sufijo: '03', clave: 'mobiliario', nombre: 'Mobiliario y equipo de oficina' },
    { sufijo: '04', clave: 'vehiculos', nombre: 'Vehículos' },
    { sufijo: '05', clave: 'herramientas', nombre: 'Herramientas' },
    { sufijo: '06', clave: 'edificios', nombre: 'Edificios e instalaciones' },
    { sufijo: '07', clave: 'otros', nombre: 'Otros bienes muebles' },
] as const

const hoja = (
    codigo: string,
    nombre: string,
    tipo: DefinicionCuentaPaquete['tipo'],
    padre: string,
    extra: Partial<DefinicionCuentaPaquete> = {},
): DefinicionCuentaPaquete => ({ codigo, nombre, tipo, padre, imputable: true, ...extra })

const grupo = (
    codigo: string,
    nombre: string,
    tipo: DefinicionCuentaPaquete['tipo'],
    padre: string | null,
    extra: Partial<DefinicionCuentaPaquete> = {},
): DefinicionCuentaPaquete => ({ codigo, nombre, tipo, padre, imputable: false, ...extra })

const C = CUENTAS_GT

/** En orden: cada padre antes que sus hijas. */
const AGREGADAS: readonly DefinicionCuentaPaquete[] = [
    hoja(C.IVA_CREDITO, 'IVA crédito fiscal', 'activo', '1.1'),
    hoja(C.IVA_RETENIDO_CLIENTES, 'IVA retenido por clientes', 'activo', '1.1'),
    hoja(C.ISR_RETENIDO_CLIENTES, 'ISR retenido por clientes', 'activo', '1.1'),
    hoja(C.ISR_PAGOS_TRIMESTRALES, 'ISR pagos trimestrales', 'activo', '1.1'),
    hoja(C.ISO_POR_ACREDITAR, 'ISO por acreditar', 'activo', '1.1'),
    hoja(C.PAGOS_ANTICIPADOS_IMPUESTOS, 'Pagos anticipados de impuestos', 'activo', '1.1'),
    // contabilidad completa (contrato §10): una subcuenta 1.1.10.NN por proveedor de cobro
    grupo(C.COBROS_POR_LIQUIDAR, 'Cobros por liquidar', 'activo', '1.1'),
    hoja(C.FONDOS_EN_TRANSITO, 'Fondos en tránsito', 'activo', '1.1'),
    hoja(C.ESTIMACION_INCOBRABLES, 'Estimación para cuentas incobrables', 'activo', '1.1', {
        contracuenta: true,
    }),
    hoja(C.GASTOS_PAGADOS_ANTICIPADO, 'Gastos pagados por anticipado', 'activo', '1.1'),
    grupo('1.2', 'Activo no corriente', 'activo', '1'),
    grupo(C.PROPIEDAD_PLANTA_EQUIPO, 'Propiedad, planta y equipo', 'activo', '1.2'),
    ...CLASES_ACTIVO.map((clase) =>
        hoja(
            `${C.PROPIEDAD_PLANTA_EQUIPO}.${clase.sufijo}`,
            clase.nombre,
            'activo',
            C.PROPIEDAD_PLANTA_EQUIPO,
            {
                libro_inventario: true,
            },
        ),
    ),
    grupo(C.DEPRECIACION_ACUMULADA, 'Depreciación acumulada', 'activo', '1.2', { contracuenta: true }),
    ...CLASES_ACTIVO.map((clase) =>
        hoja(
            `${C.DEPRECIACION_ACUMULADA}.${clase.sufijo}`,
            `Depreciación acumulada de ${clase.nombre.toLowerCase()}`,
            'activo',
            C.DEPRECIACION_ACUMULADA,
            { contracuenta: true },
        ),
    ),

    hoja(C.PROVEEDORES, 'Proveedores', 'pasivo', '2.1', { auxiliar_proveedor: true }),
    hoja(C.RETENCIONES_IVA_POR_PAGAR, 'Retenciones de IVA por pagar', 'pasivo', '2.1'),
    hoja(C.RETENCIONES_ISR_POR_PAGAR, 'Retenciones de ISR por pagar', 'pasivo', '2.1'),
    hoja(C.IVA_POR_PAGAR, 'IVA por pagar', 'pasivo', '2.1'),
    hoja(C.ISR_POR_PAGAR, 'ISR por pagar', 'pasivo', '2.1'),
    hoja(C.ISO_POR_PAGAR, 'ISO por pagar', 'pasivo', '2.1'),
    hoja(C.PC_POR_PAGAR, 'Impuesto de pequeño contribuyente por pagar', 'pasivo', '2.1'),
    hoja(C.PASIVO_LEALTAD, 'Pasivo del programa de lealtad', 'pasivo', '2.1'),
    hoja(C.IVA_POR_CERTIFICAR, 'IVA por certificar', 'pasivo', '2.1'),
    hoja(C.INGRESOS_COBRADOS_ANTICIPADO, 'Ingresos cobrados por anticipado', 'pasivo', '2.1'),

    grupo('3', 'Patrimonio', 'patrimonio', null),
    grupo('3.1', 'Capital', 'patrimonio', '3'),
    hoja(C.CAPITAL_SOCIAL, 'Capital social', 'patrimonio', '3.1'),
    grupo('3.2', 'Reservas', 'patrimonio', '3'),
    hoja(C.RESERVA_LEGAL, 'Reserva legal', 'patrimonio', '3.2'),
    grupo('3.3', 'Resultados', 'patrimonio', '3'),
    hoja(C.UTILIDADES_ACUMULADAS, 'Utilidades acumuladas', 'patrimonio', '3.3'),
    hoja(C.RESULTADO_EJERCICIO, 'Resultado del ejercicio', 'patrimonio', '3.3'),
    hoja(C.PERDIDAS_GANANCIAS, 'Pérdidas y ganancias', 'patrimonio', '3.3'),

    hoja(C.INGRESOS_DIFERIDOS_LEALTAD, 'Ingresos diferidos por lealtad', 'ingreso', '4.1', {
        contracuenta: true,
    }),
    hoja(C.INGRESOS_PUNTOS, 'Ingresos por puntos canjeados o vencidos', 'ingreso', '4.1'),
    grupo('4.2', 'Ingresos no operativos', 'ingreso', '4'),
    hoja(C.DIFERENCIAL_CAMBIARIO, 'Diferencial cambiario', 'ingreso', '4.2'),
    hoja(C.GANANCIA_VENTA_ACTIVOS, 'Ganancia en venta de activos', 'ingreso', '4.2'),

    // decisión del PM (19 oct): premios y regalos son gasto deducible (`categoria_fiscal = deducible`).
    // Lo pone la migración create_billing_bonificaciones: el paquete se instala en una migración anterior
    // a la que agrega ese valor al CHECK de ledger.cuentas
    hoja(C.PREMIOS_PROMOCIONES, 'Premios y promociones', 'gasto', '5.1'),
    grupo('5.3', 'Depreciaciones, reservas e impuestos', 'gasto', '5'),
    hoja(C.DEPRECIACIONES, 'Depreciaciones', 'gasto', '5.3', { categoria_fiscal: 'depreciacion' }),
    hoja(C.CUENTAS_INCOBRABLES, 'Cuentas incobrables', 'gasto', '5.3'),
    hoja(C.IMPUESTOS_DEDUCIBLES, 'Impuestos y tasas deducibles', 'gasto', '5.3'),
    hoja(C.IMPUESTO_PC, 'Impuesto de pequeño contribuyente', 'gasto', '5.3'),
    hoja(C.DIFERENCIAS_COBRO, 'Diferencias de cobro', 'gasto', '5.3'),
    hoja(C.PERDIDA_BAJA_ACTIVOS, 'Pérdida en baja de activos', 'gasto', '5.3'),
    hoja(C.GASTOS_BANCARIOS, 'Gastos y comisiones bancarias', 'gasto', '5.3'),
    grupo('5.4', 'Gastos no deducibles', 'gasto', '5'),
    hoja(C.GASTOS_NO_DEDUCIBLES, 'Gastos no deducibles', 'gasto', '5.4', {
        categoria_fiscal: 'no_deducible',
    }),
    // inv. E.2 y A.2 (LAT, art. 21.15): multas, recargos e intereses tributarios no son deducibles
    hoja(C.MULTAS_TRIBUTARIAS, 'Multas, recargos e intereses tributarios', 'gasto', '5.4', {
        categoria_fiscal: 'no_deducible',
    }),
    grupo('5.5', 'Impuesto sobre la renta', 'gasto', '5'),
    // inv. A.2 (LAT, art. 21.15): el ISR no es deducible
    hoja(C.IMPUESTO_SOBRE_RENTA, 'Impuesto sobre la renta', 'gasto', '5.5', {
        categoria_fiscal: 'no_deducible',
    }),
]

/**
 * Flujo de efectivo por cuenta (método indirecto; estudio de Odoo, tabla final #1). Propuesta de A3
 * por prefijo, a revisar con el contador: cajas y bancos son el efectivo; propiedad, planta y
 * equipo es inversión; capital y reservas, financiamiento; la depreciación acumulada es un ajuste
 * de operación; los resultados (3.3) son el punto de partida del método y las transitorias de
 * importación (2.9) no mueven efectivo (sin categoría).
 */
export function categoriaFlujoGt(codigo: string): CategoriaFlujo | undefined {
    const empieza = (prefijo: string) => codigo === prefijo || codigo.startsWith(`${prefijo}.`)
    if (['1', '1.1', '1.2', '2', '2.1', '3', '4', '5'].includes(codigo)) return undefined
    // cajas, bancos y fondos en tránsito (depósitos de caja aún no acreditados)
    if (
        empieza('1.1.01') ||
        empieza('1.1.02') ||
        empieza(C.FONDOS_EN_TRANSITO) ||
        empieza(C.EFECTIVO_EN_CUSTODIA)
    ) {
        return 'efectivo'
    }
    if (empieza(C.PROPIEDAD_PLANTA_EQUIPO)) return 'inversion'
    if (empieza(C.DEPRECIACION_ACUMULADA)) return 'operacion'
    if (empieza('3.1') || empieza('3.2')) return 'financiamiento'
    if (empieza('3.3') || empieza('2.9')) return undefined
    return 'operacion'
}

/** Plan base + cuentas GT, en orden de inserción, con su categoría de flujo. */
export const CUENTAS_PAQUETE_GT: readonly DefinicionCuentaPaquete[] = [...PLAN_CUENTAS, ...AGREGADAS].map(
    (cuenta) => {
        const flujo = categoriaFlujoGt(cuenta.codigo)
        return flujo ? { ...cuenta, categoria_flujo: flujo } : cuenta
    },
)

/** Solo las que agrega GT sobre el plan base. */
export const CUENTAS_AGREGADAS_GT = AGREGADAS

/**
 * gt-2026.2 (fase 4, decisión (g) del líder, contrato §18): `4.2.03 Recuperación de cuentas
 * incobrables`, el ingreso de lo que un cliente paga después de un castigo. La versión 2026.1 no
 * cambia (su checksum es el publicado).
 */
export const CUENTAS_PAQUETE_GT_2026_2: readonly DefinicionCuentaPaquete[] = [
    ...CUENTAS_PAQUETE_GT,
    {
        ...hoja(C.RECUPERACION_INCOBRABLES, 'Recuperación de cuentas incobrables', 'ingreso', '4.2'),
        categoria_flujo: categoriaFlujoGt(C.RECUPERACION_INCOBRABLES),
    },
]

/**
 * gt-2026.4 (inventario interno, `contratos/inventario.md` §3): las cuentas del kardex. Las cuentas
 * de 2026.2 (2026.3 solo agrega un parámetro) más estas seis; instalarla sobre 2026.3 solo las agrega. El plan base (`PLAN_CUENTAS`) no
 * cambia: forma parte del checksum publicado de 2026.1 y 2026.2.
 */
export const CUENTAS_INVENTARIO_GT: readonly DefinicionCuentaPaquete[] = [
    hoja(C.INVENTARIOS, 'Inventarios', 'activo', '1.1', { libro_inventario: true }),
    hoja(C.MATERIALES_INSTALACION, 'Materiales de instalación y mantenimiento', 'gasto', '5.2'),
    hoja(C.SOBRANTES_INVENTARIO, 'Sobrantes de inventario', 'ingreso', '4.2'),
    grupo(C.COSTO_VENTAS, 'Costo de ventas', 'gasto', '5'),
    hoja(C.COSTO_EQUIPO_VENDIDO, 'Costo de equipo y materiales vendidos', 'gasto', C.COSTO_VENTAS),
    hoja(C.MERMAS_INVENTARIO, 'Mermas y faltantes de inventario', 'gasto', C.COSTO_VENTAS),
].map((cuenta) => {
    const flujo = categoriaFlujoGt(cuenta.codigo)
    return flujo ? { ...cuenta, categoria_flujo: flujo } : cuenta
})

export const CUENTAS_PAQUETE_GT_2026_4: readonly DefinicionCuentaPaquete[] = [
    ...CUENTAS_PAQUETE_GT_2026_2,
    ...CUENTAS_INVENTARIO_GT,
]

/**
 * gt-2026.6 (B1 del plan de contabilidad, §5.7, decisión del PM del 26 nov 2026): `1.1.15 Efectivo
 * en custodia`, el lugar entre la caja de cobros y el banco. Instalarla sobre 2026.5 solo agrega
 * esa cuenta.
 */
export const CUENTAS_CUSTODIA_GT: readonly DefinicionCuentaPaquete[] = [
    hoja(C.EFECTIVO_EN_CUSTODIA, 'Efectivo en custodia', 'activo', '1.1'),
].map((cuenta) => {
    const flujo = categoriaFlujoGt(cuenta.codigo)
    return flujo ? { ...cuenta, categoria_flujo: flujo } : cuenta
})

export const CUENTAS_PAQUETE_GT_2026_6: readonly DefinicionCuentaPaquete[] = [
    ...CUENTAS_PAQUETE_GT_2026_4,
    ...CUENTAS_CUSTODIA_GT,
]

/**
 * gt-2026.7 (B11 del plan de contabilidad, caja sin factura; decisiones del PM del 25 y 26 nov 2026):
 * `4.3 / 4.3.01 Ingresos por recibos internos (caja sin factura)` y `5.7 / 5.7.01 Gastos internos sin
 * factura` (no deducible), las dos `interna`: cobros y pagos reales que no llevan factura (paso por un
 * camino, permiso de un poste) y que no se mezclan con la declaración. Instalarla sobre 2026.6 solo
 * agrega estas cuatro.
 */
export const CUENTAS_INTERNAS_GT: readonly DefinicionCuentaPaquete[] = [
    grupo('4.3', 'Ingresos internos (sin factura)', 'ingreso', '4', { interna: true }),
    hoja(C.INGRESOS_INTERNOS, 'Ingresos por recibos internos (caja sin factura)', 'ingreso', '4.3', {
        interna: true,
    }),
    grupo('5.7', 'Gastos internos (sin factura)', 'gasto', '5', { interna: true }),
    hoja(C.GASTOS_INTERNOS, 'Gastos internos sin factura', 'gasto', '5.7', {
        interna: true,
        categoria_fiscal: 'no_deducible',
    }),
]

export const CUENTAS_PAQUETE_GT_2026_7: readonly DefinicionCuentaPaquete[] = [
    ...CUENTAS_PAQUETE_GT_2026_6,
    ...CUENTAS_INTERNAS_GT,
]

/** Códigos de las cuentas internas de Guatemala (las que marca `interna`). */
export const CODIGOS_INTERNOS_GT: readonly string[] = CUENTAS_INTERNAS_GT.map((c) => c.codigo)

/**
 * gt-2026.8 (B8 del plan de contabilidad, decisión 8 del PM): `1.1.16 Anticipos a proveedores`, con
 * auxiliar por proveedor (`ledger.anticipos_proveedores`). Instalarla sobre 2026.7 solo agrega esa
 * cuenta.
 */
export const CUENTAS_ANTICIPOS_PROVEEDORES_GT: readonly DefinicionCuentaPaquete[] = [
    hoja(C.ANTICIPOS_PROVEEDORES, 'Anticipos a proveedores', 'activo', '1.1', { auxiliar_proveedor: true }),
].map((cuenta) => {
    const flujo = categoriaFlujoGt(cuenta.codigo)
    return flujo ? { ...cuenta, categoria_flujo: flujo } : cuenta
})

export const CUENTAS_PAQUETE_GT_2026_8: readonly DefinicionCuentaPaquete[] = [
    ...CUENTAS_PAQUETE_GT_2026_7,
    ...CUENTAS_ANTICIPOS_PROVEEDORES_GT,
]
