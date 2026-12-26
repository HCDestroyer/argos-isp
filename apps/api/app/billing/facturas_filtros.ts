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

/** Tipo del DTE de la factura (alias): `nota_debito` para las moras, `factura` para el resto. */
function sqlTipoDte(alias: string): string {
    return `case when ${alias}.tipo = 'mora' then 'nota_debito' else 'factura' end`
}

/**
 * El DTE que se muestra de la factura es el vigente (a lo sumo uno no rechazado: índice único
 * `dte_documento_vigente`) o, si no hay, el último rechazado. Cada filtro se escribe con `EXISTS`
 * sobre esa regla en vez de una subconsulta correlacionada ordenada por fila (240 000 facturas →
 * 240 000 lecturas de `fiscal.dte`):
 *
 *  - «el que se muestra está en `estados`» (sin `rechazado`) = existe un DTE vigente en esos estados;
 *  - «el que se muestra está rechazado» = no hay vigente y hay un rechazado (índice parcial
 *    `dte_documento_rechazado`);
 *  - «no tiene DTE» = no existe ninguno.
 */
function sqlDteVigenteEn(alias: string, estados: string[]): string {
    return `EXISTS (SELECT 1 FROM fiscal.dte d
        WHERE d.documento_id = ${alias}.id AND d.documento_tipo = ${sqlTipoDte(alias)}
          AND d.estado <> 'rechazado' AND d.estado IN (${estados.map((e) => `'${e}'`).join(', ')}))`
}

function sqlDteRechazado(alias: string): string {
    return `(EXISTS (SELECT 1 FROM fiscal.dte d
        WHERE d.documento_id = ${alias}.id AND d.estado = 'rechazado' AND d.documento_tipo = ${sqlTipoDte(alias)})
      AND NOT EXISTS (SELECT 1 FROM fiscal.dte d
        WHERE d.documento_id = ${alias}.id AND d.documento_tipo = ${sqlTipoDte(alias)} AND d.estado <> 'rechazado'))`
}

function sqlSinDte(alias: string): string {
    return `NOT EXISTS (SELECT 1 FROM fiscal.dte d
        WHERE d.documento_id = ${alias}.id AND d.documento_tipo = ${sqlTipoDte(alias)})`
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
    switch (filtro) {
        case 'por_resolver':
            return `(${sqlDteRechazado(alias)} AND ${alias}.estado <> 'anulada' AND NOT ${sqlNoFiscal(alias)})`
        case 'certificada':
            return `(${sqlDteVigenteEn(alias, ['certificado'])})`
        case 'en_proceso':
            return `(${sqlDteVigenteEn(alias, ['pendiente', 'enviando', 'error_temporal', 'contingencia'])} OR ${alias}.estado = 'por_certificar')`
        case 'anulacion_en_proceso':
            return `(${sqlDteVigenteEn(alias, ['anulacion_pendiente'])})`
        case 'anulada_sat':
            return `(${sqlDteVigenteEn(alias, ['anulado'])})`
        case 'al_cobrar':
            return `(${sqlModo(alias)} <> 'desactivada' AND ${sqlSinDte(alias)}
                AND ${alias}.estado NOT IN ('anulada', 'castigada', 'acreditada', 'pagada', 'por_certificar')
                AND ${alias}.total > 0 AND NOT ${sqlNoFiscal(alias)})`
        case 'no_fiscal':
            return `(${sqlNoFiscal(alias)})`
        case 'sin_fel':
            return `(${sqlModo(alias)} = 'desactivada' AND ${sqlSinDte(alias)})`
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
