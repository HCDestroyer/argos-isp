import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { datosFiscales, resolver } from '#fiscal/parametros'
import { FRASES_POR_DESIGNACION_GT } from '#fiscal/l10n/gt/index'

/**
 * Marca «agente de retención del IVA» de la empresa (designación de la SAT).
 *
 * Es el parámetro `agente_retencion_iva` (alcance E, con vigencia) de `fiscal.parametros_valores`:
 * lo marca `fiscal.marcar_agente_retenedor` (con la resolución en la columna `resolucion`) y también
 * lo leen el calendario fiscal y las retenciones de compras. Con la marca vigente en la fecha del
 * documento, la frase tipo 2 escenario 1 se deriva sola (`frasesDeDesignacion` de `#fiscal/frases`)
 * y el envío de un DTE la exige (`frasesObligatoriasFaltantes`).
 */

export const CLAVE_AGENTE_RETENEDOR = 'agente_retencion_iva'

/** Frase que exige la marca (tipo 2, escenario 1). */
export const FRASE_AGENTE_RETENEDOR = FRASES_POR_DESIGNACION_GT.agente_retencion_iva[0]!

export interface ResolucionDesignacion {
    numero: string | null
    fecha: string | null
}

export interface MarcaAgenteRetenedor {
    valor_id: number | null
    activo: boolean
    vigente_desde: string
    origen: string
    resolucion: ResolucionDesignacion | null
    motivo: string | null
    creado_por: number | null
    created_at: string
}

export interface AgenteRetenedorIva {
    /** vigente en `fecha` */
    activo: boolean
    fecha: string
    /** desde cuándo rige el valor vigente (null si nunca se marcó en la empresa) */
    desde: string | null
    resolucion: ResolucionDesignacion | null
    frase: {
        tipo_frase: number
        escenario: number
        texto: string
        tipos_dte: string[]
        confirmar_contador: boolean
    }
    /** valores de la empresa (sin los del paquete), el más antiguo primero */
    historial: MarcaAgenteRetenedor[]
}

/** Marca vigente en `fecha` e historial de la empresa. */
export async function agenteRetenedorDe(
    empresaId: number,
    fecha: string,
    cliente: QueryClientContract = db.connection(),
): Promise<AgenteRetenedorIva> {
    const datos = await datosFiscales(empresaId, cliente)
    const filas = (await cliente
        .from('fiscal.parametros_valores')
        .where('empresa_id', empresaId)
        .where('clave', CLAVE_AGENTE_RETENEDOR)
        .orderBy([
            { column: 'vigente_desde', order: 'asc' },
            { column: 'id', order: 'asc' },
        ])
        .select(
            'id',
            'valor',
            db.raw(`to_char(vigente_desde, 'YYYY-MM-DD') as vigente_desde`),
            'origen',
            'resolucion',
            'motivo',
            'creado_por',
            'created_at',
        )) as Array<Record<string, unknown>>
    const historial: MarcaAgenteRetenedor[] = filas.map((f) => ({
        valor_id: Number(f.id),
        activo: f.valor === true,
        vigente_desde: String(f.vigente_desde),
        origen: String(f.origen),
        resolucion: (f.resolucion as ResolucionDesignacion | null) ?? null,
        motivo: (f.motivo as string | null) ?? null,
        creado_por: f.creado_por === null ? null : Number(f.creado_por),
        created_at: new Date(f.created_at as string).toISOString(),
    }))
    const vigente = resolver(datos.filas, CLAVE_AGENTE_RETENEDOR, fecha)
    const propia = vigente?.valor_id ? historial.find((h) => h.valor_id === vigente.valor_id) : undefined
    return {
        activo: vigente?.valor === true,
        fecha,
        desde: propia?.vigente_desde ?? null,
        resolucion: propia?.resolucion ?? null,
        frase: {
            tipo_frase: FRASE_AGENTE_RETENEDOR.tipo_frase!,
            escenario: FRASE_AGENTE_RETENEDOR.escenario!,
            texto: FRASE_AGENTE_RETENEDOR.texto,
            tipos_dte: [...FRASE_AGENTE_RETENEDOR.tipos_dte],
            confirmar_contador: FRASE_AGENTE_RETENEDOR.confirmar_contador,
        },
        historial,
    }
}

/** Mensaje claro (en lugar del texto crudo del certificador) cuando falta la frase 2-1. */
export const ERROR_FALTA_FRASE_AGENTE_RETENEDOR =
    'frase_agente_retenedor: la empresa es agente de retención del IVA (designación de la SAT) y el DTE debe llevar la frase «Agente de Retención del IVA» (tipo 2, escenario 1). Revisa la marca y sus frases en Configuración › Fiscal (agente de retención del IVA) y luego reintenta el DTE'

/**
 * Frases obligatorias que no van en el DTE (vacío si está completo). Hoy: la frase 2-1 cuando la
 * empresa está marcada como agente de retención del IVA en `fecha` y el tipo de DTE la lleva.
 */
export async function frasesObligatoriasFaltantes(
    empresaId: number,
    fecha: string,
    tipoDte: string,
    frases: Array<{ tipo: number; escenario: number }>,
    cliente?: QueryClientContract,
): Promise<string[]> {
    if (!FRASE_AGENTE_RETENEDOR.tipos_dte.includes(tipoDte)) return []
    const datos = await datosFiscales(empresaId, cliente)
    if (resolver(datos.filas, CLAVE_AGENTE_RETENEDOR, fecha)?.valor !== true) return []
    const va = frases.some(
        (f) =>
            f.tipo === FRASE_AGENTE_RETENEDOR.tipo_frase && f.escenario === FRASE_AGENTE_RETENEDOR.escenario,
    )
    return va ? [] : [ERROR_FALTA_FRASE_AGENTE_RETENEDOR]
}

/**
 * Traduce los errores del certificador que tienen un significado conocido. INFILE/SAT: «El Tipo de
 * Frase "Agente de Retención del IVA" debe estar presente. (2615)» (FEL-GUI-30, 2.6.1 No. 5).
 * El texto crudo queda en `fiscal.dte_intentos` (la respuesta del certificador).
 */
export function traducirErroresCertificador(errores: string[]): string[] {
    return errores.map((e) =>
        /\(2615\)|Agente de Retenci[oó]n del IVA.{0,10}debe estar presente/i.test(e)
            ? `${ERROR_FALTA_FRASE_AGENTE_RETENEDOR} (rechazo 2615 del certificador)`
            : e,
    )
}
