import type { Schema, paths } from '@argosisp/contracts'

export type DevolucionSaldo = Schema<'DevolucionSaldo'>
export type DatosDevolverSaldo = paths['/api/v1/clientes/{id}/devolver-saldo']['post']['requestBody']['content']['application/json']
export type EstadoDevolucion = DevolucionSaldo['estado']

/**
 * Devoluciones de saldo a favor (B5, tableros ContaB5DevolverFicha y ContaB5Devoluciones): devolver
 * al cliente su saldo a favor por transferencia o cheque y anular una devolución.
 */
export function useDevolucionesSaldo() {
    const api = useApi()

    /** `GET /devoluciones-saldo` (`pagos.ver`), por cliente y estado. */
    function listar(filtros: { cliente_id?: number, estado?: EstadoDevolucion } = {}, cursor?: string, limit = 100): Promise<Resultado<Pagina<DevolucionSaldo>>> {
        const query: NonNullable<paths['/api/v1/devoluciones-saldo']['get']['parameters']['query']> = { limit, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/devoluciones-saldo', { params: { query } }))
    }

    /** `GET /devoluciones-saldo/:id`, con sus fuentes (de dónde salió). */
    function ver(id: number): Promise<Resultado<DevolucionSaldo>> {
        return resolver(api.GET('/api/v1/devoluciones-saldo/{id}', { params: { path: { id } } }))
    }

    /**
     * `POST /clientes/:id/devolver-saldo` (`pagos.devolver_saldo`). 422 `devolucion_excede_saldo` y
     * `saldo_sin_documento` (en `monto`); 409 `devolucion_duplicada` (la referencia ya está registrada).
     */
    function devolver(clienteId: number, datos: DatosDevolverSaldo, claveIdempotencia: string): Promise<Resultado<DevolucionSaldo>> {
        return resolver(api.POST('/api/v1/clientes/{id}/devolver-saldo', {
            params: { path: { id: clienteId }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /** `POST /devoluciones-saldo/:id/anular` (`pagos.anular_devolucion`, motivo). 409 `devolucion_conciliada`. */
    function anular(id: number, motivo: string, claveIdempotencia: string): Promise<Resultado<DevolucionSaldo>> {
        return resolver(api.POST('/api/v1/devoluciones-saldo/{id}/anular', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: { motivo },
        }))
    }

    return { listar, ver, devolver, anular }
}
