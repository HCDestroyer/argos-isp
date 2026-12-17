import type { DefinicionFrase, DefinicionTipoDte, PaqueteLocalizacion } from '#fiscal/localizacion'
import {
    CUENTAS_PAQUETE_GT,
    CUENTAS_PAQUETE_GT_2026_2,
    CUENTAS_PAQUETE_GT_2026_4,
    CUENTAS_PAQUETE_GT_2026_6,
    CUENTAS_PAQUETE_GT_2026_7,
    CUENTAS_PAQUETE_GT_2026_8,
} from '#fiscal/l10n/gt/cuentas'
import {
    PARAMETROS_GT,
    PARAMETROS_GT_2026_3,
    PARAMETROS_GT_2026_5,
    PARAMETROS_GT_2026_9,
    REGIMENES_GT,
    type RegimenGt,
} from '#fiscal/l10n/gt/parametros'
import { CUADRICULAS_GT, IMPUESTOS_GT } from '#fiscal/l10n/gt/impuestos'

/**
 * Paquete de localización de Guatemala, versión `gt-2026.1` (contrato §2, §5 y §6).
 *
 * Una versión publicada no se edita: un cambio de ley es otra versión (`gt-2027.1`) que agrega
 * cuentas, parámetros o valores con su `vigente_desde`. El `checksum` se calcula del contenido
 * (`checksumPaquete` de `#fiscal/instalador`) para que una edición accidental de una versión ya
 * instalada se note.
 */

/**
 * Tipos de DTE por régimen (inv. C.1; contrato §6.2). Lista provisional: el catálogo completo de
 * «Reglas y Validaciones» v2.x y la diferencia NABN/NCRE quedan para el contador (§14 #6); NABN no
 * se emite hasta aclararla.
 */
export const TIPOS_DTE_GT: readonly DefinicionTipoDte[] = [
    {
        codigo: 'FACT',
        nombre: 'Factura',
        regimenes: ['utilidades', 'opcional_simplificado'],
        fuente: 'inv. C.1',
    },
    {
        codigo: 'FCAM',
        nombre: 'Factura cambiaria',
        regimenes: ['utilidades', 'opcional_simplificado'],
        fuente: 'inv. C.1',
    },
    {
        codigo: 'FPEQ',
        nombre: 'Factura de pequeño contribuyente',
        regimenes: ['pequeno_contribuyente'],
        fuente: 'inv. C.1 (Ley IVA, art. 29 b)',
    },
    {
        codigo: 'FCAP',
        nombre: 'Factura cambiaria de pequeño contribuyente',
        regimenes: ['pequeno_contribuyente'],
        fuente: 'inv. C.1',
    },
    {
        codigo: 'NCRE',
        nombre: 'Nota de crédito',
        regimenes: ['utilidades', 'opcional_simplificado'],
        fuente: 'inv. C.1 (Ley IVA, art. 29 d)',
    },
    {
        codigo: 'NDEB',
        nombre: 'Nota de débito',
        regimenes: ['utilidades', 'opcional_simplificado'],
        fuente: 'inv. C.1 (Ley IVA, art. 29 c)',
    },
]

/**
 * Frases que se derivan del régimen vigente en la fecha del documento (inv. C.2; contrato §6.2).
 * La de pequeño contribuyente no tiene código de frase verificado (matriz de 2018): queda sin
 * tipo ni escenario y con la marca «confirmar con contador».
 */
export const FRASES_POR_REGIMEN_GT: Readonly<Record<RegimenGt, readonly DefinicionFrase[]>> = {
    utilidades: [
        {
            clave: 'isr_pagos_trimestrales',
            tipo_frase: 1,
            escenario: 1,
            texto: 'Sujeto a pagos trimestrales ISR',
            tipos_dte: ['FACT', 'NCRE', 'NDEB'],
            fuente: 'inv. C.2 (LAT, art. 42.1; Reglas y Validaciones v1.7.3)',
            confirmar_contador: false,
        },
    ],
    opcional_simplificado: [
        {
            clave: 'isr_retencion_definitiva',
            tipo_frase: 1,
            escenario: 2,
            texto: 'Sujeto a retención definitiva ISR',
            tipos_dte: ['FACT', 'NCRE', 'NDEB'],
            fuente: 'inv. C.2 (LAT, art. 49; Reglas y Validaciones v1.7.3)',
            confirmar_contador: false,
        },
    ],
    pequeno_contribuyente: [
        {
            clave: 'pc_sin_credito_fiscal',
            tipo_frase: null,
            escenario: null,
            texto: 'No genera derecho a crédito fiscal',
            tipos_dte: ['FPEQ'],
            fuente: 'inv. C.2 (Ley IVA, art. 49; matriz de frases de 2018); NO VERIFICADO 6',
            confirmar_contador: true,
        },
    ],
}

/**
 * Frases que se derivan de una **designación de la SAT** vigente en la fecha del documento, no del
 * régimen (caso del PM, 30 nov 2026: INFILE rechazó un DTE con «FEL-GUI-30 | 2.6.1 | No. 5 | El Tipo
 * de Frase "Agente de Retención del IVA" debe estar presente (2615)»). La designación es el
 * parámetro `agente_retencion_iva` (alcance E, con vigencia) que marca `fiscal.marcar_agente_retenedor`.
 *
 * No forma parte del paquete versionado (su checksum no cambia): es una regla del FEL que vale para
 * toda versión `gt-*`. Tipos de DTE sin verificar en «Reglas y Validaciones» v2.x: FACT, NCRE y NDEB
 * por analogía con las del régimen; FCAM queda para el contador (§15 #106).
 */
export const FRASES_POR_DESIGNACION_GT: Readonly<Record<'agente_retencion_iva', readonly DefinicionFrase[]>> =
    {
        agente_retencion_iva: [
            {
                clave: 'agente_retencion_iva',
                tipo_frase: 2,
                escenario: 1,
                texto: 'Agente de Retención del IVA',
                tipos_dte: ['FACT', 'NCRE', 'NDEB'],
                fuente: 'FEL Reglas y Validaciones (FEL-GUI-30, 2.6.1 No. 5, rechazo 2615 de INFILE); tipos de DTE NO VERIFICADOS (§15 #106)',
                confirmar_contador: true,
            },
        ],
    }

/** `core.empresas.regimen_isr` (A1) → régimen del paquete (contrato §11.2). */
export const REGIMEN_DESDE_ISR: Readonly<Record<string, RegimenGt>> = {
    sujeto_pagos_trimestrales: 'utilidades',
    retencion_definitiva: 'opcional_simplificado',
    pequeno_contribuyente: 'pequeno_contribuyente',
}

export const PAQUETE_GT_2026_1: PaqueteLocalizacion = {
    codigo: 'gt-2026.1',
    pais: 'GT',
    version: '2026.1.0',
    publicada_en: '2026-10-17',
    cuentas: CUENTAS_PAQUETE_GT,
    parametros: PARAMETROS_GT,
    impuestos: IMPUESTOS_GT,
    cuadriculas: CUADRICULAS_GT,
    regimenes: REGIMENES_GT,
    frases_por_regimen: FRASES_POR_REGIMEN_GT,
    tipos_dte: TIPOS_DTE_GT,
    regimenInicial: (datos) => (datos.regimen_isr ? (REGIMEN_DESDE_ISR[datos.regimen_isr] ?? null) : null),
}

/**
 * `gt-2026.2` (fase 4): igual que 2026.1 más la cuenta `4.2.03 Recuperación de cuentas incobrables`
 * (decisión (g) del líder). Instalarla sobre 2026.1 solo agrega esa cuenta.
 */
export const PAQUETE_GT_2026_2: PaqueteLocalizacion = {
    ...PAQUETE_GT_2026_1,
    codigo: 'gt-2026.2',
    version: '2026.2.0',
    publicada_en: '2026-10-18',
    cuentas: CUENTAS_PAQUETE_GT_2026_2,
}

/**
 * `gt-2026.3` (decisión del PM, egresos de caja del cajero): igual que 2026.2 más el parámetro
 * `egreso_cajero_maximo` (Q500.00 por defecto, editable por empresa). Instalarla sobre 2026.2 solo
 * agrega ese parámetro y su valor.
 */
export const PAQUETE_GT_2026_3: PaqueteLocalizacion = {
    ...PAQUETE_GT_2026_2,
    codigo: 'gt-2026.3',
    version: '2026.3.0',
    publicada_en: '2026-10-24',
    parametros: PARAMETROS_GT_2026_3,
}

/**
 * `gt-2026.4` (inventario interno, `contratos/inventario.md` §3): igual que 2026.3 más `1.1.14
 * Inventarios`, `5.2.07`, `4.2.04` y el grupo `5.6 Costo de ventas` (`5.6.01`, `5.6.02`). Instalarla
 * sobre 2026.3 solo agrega esas cuentas.
 */
export const PAQUETE_GT_2026_4: PaqueteLocalizacion = {
    ...PAQUETE_GT_2026_3,
    codigo: 'gt-2026.4',
    version: '2026.4.0',
    publicada_en: '2026-10-24',
    cuentas: CUENTAS_PAQUETE_GT_2026_4,
}

/**
 * `gt-2026.5` (decisión 12 del PM): igual que 2026.4 con un valor nuevo de `pc_alertas` (80, 95 y 100)
 * vigente desde el 21 nov 2026. Instalarla sobre 2026.4 solo agrega ese valor.
 */
export const PAQUETE_GT_2026_5: PaqueteLocalizacion = {
    ...PAQUETE_GT_2026_4,
    codigo: 'gt-2026.5',
    version: '2026.5.0',
    publicada_en: '2026-11-21',
    parametros: PARAMETROS_GT_2026_5,
}

/**
 * `gt-2026.6` (B1 del plan de contabilidad, §5.7): igual que 2026.5 más `1.1.15 Efectivo en
 * custodia` (caja de cobros → custodia → banco). Instalarla sobre 2026.5 solo agrega esa cuenta.
 */
export const PAQUETE_GT_2026_6: PaqueteLocalizacion = {
    ...PAQUETE_GT_2026_5,
    codigo: 'gt-2026.6',
    version: '2026.6.0',
    publicada_en: '2026-11-26',
    cuentas: CUENTAS_PAQUETE_GT_2026_6,
}

/**
 * `gt-2026.7` (B11 del plan de contabilidad, caja sin factura): igual que 2026.6 más las cuentas
 * internas `4.3 / 4.3.01` y `5.7 / 5.7.01`. Instalarla sobre 2026.6 solo agrega esas cuatro.
 */
export const PAQUETE_GT_2026_7: PaqueteLocalizacion = {
    ...PAQUETE_GT_2026_6,
    codigo: 'gt-2026.7',
    version: '2026.7.0',
    publicada_en: '2026-11-26',
    cuentas: CUENTAS_PAQUETE_GT_2026_7,
}

/**
 * `gt-2026.8` (B8 del plan de contabilidad, anticipo a proveedor): igual que 2026.7 más `1.1.16
 * Anticipos a proveedores`. Instalarla sobre 2026.7 solo agrega esa cuenta.
 */
export const PAQUETE_GT_2026_8: PaqueteLocalizacion = {
    ...PAQUETE_GT_2026_7,
    codigo: 'gt-2026.8',
    version: '2026.8.0',
    publicada_en: '2026-12-13',
    cuentas: CUENTAS_PAQUETE_GT_2026_8,
}

/**
 * `gt-2026.9` (certificación opcional al cobrar, `contratos/certificacion-en-caja.md`): igual que 2026.8
 * más los parámetros `fel_certificar_plazo_dias` (sin valor: lo confirma el contador) y
 * `fel_certificar_alerta_dias` (7). Instalarla sobre 2026.8 solo agrega esos dos.
 */
export const PAQUETE_GT_2026_9: PaqueteLocalizacion = {
    ...PAQUETE_GT_2026_8,
    codigo: 'gt-2026.9',
    version: '2026.9.0',
    publicada_en: '2026-12-16',
    parametros: PARAMETROS_GT_2026_9,
}
