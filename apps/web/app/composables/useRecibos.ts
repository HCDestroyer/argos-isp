import type { Schema, paths } from '@argosisp/contracts'

export type PaginaRecibos = Schema<'PaginaRecibos'>
export type FiltrosRecibos = NonNullable<paths['/api/v1/recibos']['get']['parameters']['query']>

/**
 * Recibos de pago (B11, A3): lo que se entrega al cobrar en una caja sin factura o al cubrir un cargo
 * que no se factura. No es factura: número propio por empresa, sin saltos; un pago anulado deja su
 * recibo como historia (`anulado`).
 */
export function useRecibos() {
    const api = useApi()

    /**
     * `GET /recibos` (`contabilidad.ver_cuentas_internas`): el reporte «Cobros en cajas sin factura»,
     * con filtros de periodo (fecha de Guatemala), caja, cliente y motivo, paginado por cursor, y el
     * `resumen` de todo el filtro (total vigente, anulados y cantidades; decisión 7 del PM).
     */
    function listar(filtros: FiltrosRecibos): Promise<Resultado<PaginaRecibos>> {
        return resolver(api.GET('/api/v1/recibos', { params: { query: filtros } }))
    }

    /** `GET /recibos/:id`: un recibo (detalle del reporte). */
    function ver(id: number): Promise<Resultado<Recibo>> {
        return resolver(api.GET('/api/v1/recibos/{id}', { params: { path: { id } } }))
    }

    /** `GET /pagos/:id/recibo` (`pagos.ver`): el recibo de un pago; 404 si el pago no tiene recibo. */
    function dePago(pagoId: number): Promise<Resultado<Recibo>> {
        return resolver(api.GET('/api/v1/pagos/{id}/recibo', { params: { path: { id: pagoId } } }))
    }

    return { listar, ver, dePago }
}
