/**
 * Filtros de la lista de facturas del tablero `PlanFacturaEstados` (aprobado por el PM el 30 nov 2026):
 * pestañas con su conteo y el filtro «SAT». Sin dependencias para que los validadores los importen.
 */

export const PESTANAS_FACTURAS = [
    'todas',
    'pendientes',
    'vencidas',
    'pagadas',
    'sat_por_resolver',
    'anuladas',
] as const
export type PestanaFacturas = (typeof PESTANAS_FACTURAS)[number]

export const FILTROS_SAT = [
    'por_resolver',
    'certificada',
    'en_proceso',
    'anulacion_en_proceso',
    'anulada_sat',
    'al_cobrar',
    'no_fiscal',
    'sin_fel',
] as const
export type FiltroSat = (typeof FILTROS_SAT)[number]

/** Estado del DTE de la factura que se muestra (vigente o, si no hay, el último rechazado). */
function sqlDte(alias: string): string {
    return `coalesce((select d.estado from fiscal.dte d
        where d.documento_id = ${alias}.id
          and d.documento_tipo = case when ${alias}.tipo = 'mora' then 'nota_debito' else 'factura' end
        order by (d.estado = 'rechazado'), d.id desc limit 1), '')`
}

function sqlModo(alias: string): string {
    return `coalesce((select fc.modo from fiscal.fel_configuracion fc where fc.empresa_id = ${alias}.empresa_id), 'desactivada')`
}

function sqlNoFiscal(alias: string): string {
    return `EXISTS (SELECT 1 FROM billing.facturas_no_fiscales nf WHERE nf.factura_id = ${alias}.id
        AND NOT EXISTS (SELECT 1 FROM billing.facturas_no_fiscales_anulaciones nx WHERE nx.no_fiscal_id = nf.id))`
}

/** Condición SQL (para `whereRaw`) de cada valor del filtro `sat`. */
export function sqlFiltroSat(filtro: FiltroSat, alias = 'f'): string {
    const dte = sqlDte(alias)
    switch (filtro) {
        case 'por_resolver':
            return `(${dte} = 'rechazado' AND ${alias}.estado <> 'anulada' AND NOT ${sqlNoFiscal(alias)})`
        case 'certificada':
            return `(${dte} = 'certificado')`
        case 'en_proceso':
            return `(${dte} IN ('pendiente', 'enviando', 'error_temporal', 'contingencia') OR ${alias}.estado = 'por_certificar')`
        case 'anulacion_en_proceso':
            return `(${dte} = 'anulacion_pendiente')`
        case 'anulada_sat':
            return `(${dte} = 'anulado')`
        case 'al_cobrar':
            return `(${sqlModo(alias)} <> 'desactivada' AND ${dte} = ''
                AND ${alias}.estado NOT IN ('anulada', 'castigada', 'acreditada', 'pagada', 'por_certificar')
                AND ${alias}.total > 0 AND NOT ${sqlNoFiscal(alias)})`
        case 'no_fiscal':
            return `(${sqlNoFiscal(alias)})`
        case 'sin_fel':
            return `(${sqlModo(alias)} = 'desactivada' AND ${dte} = '')`
    }
}

/** Condición SQL de cada pestaña. */
export function sqlPestana(pestana: PestanaFacturas, alias = 'f'): string {
    switch (pestana) {
        case 'todas':
            return 'true'
        case 'pendientes':
            return `${alias}.estado IN ('emitida', 'parcial')`
        case 'vencidas':
            return `${alias}.estado = 'vencida'`
        case 'pagadas':
            return `${alias}.estado IN ('pagada', 'acreditada')`
        case 'sat_por_resolver':
            return sqlFiltroSat('por_resolver', alias)
        case 'anuladas':
            return `${alias}.estado = 'anulada'`
    }
}
