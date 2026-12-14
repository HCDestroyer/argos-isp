import type { Schema, paths } from '@argosisp/contracts'

export type ConstanciaPorRecibir = Schema<'ConstanciaPorRecibir'>
type QueryPorRecibir = NonNullable<paths['/api/v1/constancias/por-recibir']['get']['parameters']['query']>
export type EstadoPorRecibir = NonNullable<QueryPorRecibir['estado']>
export type ImpuestoRetencion = NonNullable<QueryPorRecibir['impuesto']>

/** Días desde el pago a partir de los cuales una constancia pendiente se avisa en ámbar (PM, 14 dic). */
export const DIAS_AVISO_CONSTANCIA = 30

/**
 * Constancias de retención por recibir (B10, tablero ContaB10Constancias): retenciones de clientes
 * que pagaron sin traer la constancia. Se marcan recibidas con número y fecha.
 */
export function useConstanciasPorRecibir() {
    const api = useApi()

    /** `GET /constancias/por-recibir` (`compras.ver`). */
    function listar(filtros: { estado?: EstadoPorRecibir, impuesto?: ImpuestoRetencion, cliente_id?: number } = {}, cursor?: string, limit = 100): Promise<Resultado<Pagina<ConstanciaPorRecibir>>> {
        const query: QueryPorRecibir = { limit, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/constancias/por-recibir', { params: { query } }))
    }

    /**
     * `POST /constancias/por-recibir/:id/recibir` (`constancias.marcar_recibida`). 409
     * `constancia_duplicada`, `constancia_ya_recibida`, `pago_anulado`.
     */
    function recibir(id: number, datos: { numero: string, fecha?: string | null }, claveIdempotencia: string): Promise<Resultado<ConstanciaPorRecibir>> {
        return resolver(api.POST('/api/v1/constancias/por-recibir/{id}/recibir', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    return { listar, recibir }
}
