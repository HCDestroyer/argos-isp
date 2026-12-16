import type { Schema, paths } from '@argosisp/contracts'

export type Pago = Schema<'Pago'>
export type MetodoPago = Pago['metodo']
export type EstadoPago = Pago['estado']
/** Cuerpo exacto de `POST /pagos` según `packages/contracts` (A3). */
export type DatosPago = paths['/api/v1/pagos']['post']['requestBody']['content']['application/json']
export type DiferenciaCerrada = Schema<'DiferenciaCerrada'>
export type FiltrosPagos = Omit<NonNullable<paths['/api/v1/pagos']['get']['parameters']['query']>, 'cursor'>

/** Una parte de un pago que sale de una factura (al saldo a favor o a otra factura). */
export type MovimientoPago = Schema<'MovimientoPago'>
export type DatosDesaplicarPago = paths['/api/v1/pagos/{id}/desaplicar']['post']['requestBody']['content']['application/json']
export type DatosReasignarPago = paths['/api/v1/pagos/{id}/reasignar']['post']['requestBody']['content']['application/json']

export const LIMITE_PAGOS = 25

/** Pagos: registro (cobro), consulta y anulación. */
export function usePagos() {
    const api = useApi()

    /**
     * `POST /pagos` con `Idempotency-Key`: una clave por formulario abierto, así un doble clic o
     * un reintento tras un corte de red no cobra dos veces. La API aplica a la factura más
     * antigua y, por evento, reactiva el servicio si ya no debe facturas vencidas. `signal`
     * corta la espera (el cobro usa un tiempo máximo y reintenta con la misma clave).
     */
    function registrar(datos: DatosPago, claveIdempotencia: string, opciones: { signal?: AbortSignal } = {}): Promise<Resultado<Pago>> {
        return resolver(api.POST('/api/v1/pagos', {
            body: datos,
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            ...(opciones.signal ? { signal: opciones.signal } : {}),
        }))
    }

    /** Recibo de un cobro repartido por empresa (`GET /cobros/:id`, A3). */
    function cobro(id: number): Promise<Resultado<Schema<'Cobro'>>> {
        return resolver(api.GET('/api/v1/cobros/{id}', { params: { path: { id } } }))
    }

    function ver(id: number): Promise<Resultado<Pago>> {
        return resolver(api.GET('/api/v1/pagos/{id}', { params: { path: { id } } }))
    }

    function listar(filtros: FiltrosPagos = {}, cursor?: string): Promise<Resultado<Pagina<Pago>>> {
        const query: FiltrosPagos & { cursor?: string } = { limit: LIMITE_PAGOS, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/pagos', { params: { query } }))
    }

    /**
     * `POST /pagos/:id/anular` con motivo (`pagos.anular`): la API revierte el asiento, devuelve
     * el saldo a las facturas y vuelve a evaluar los servicios.
     */
    function anular(id: number, motivo: string, claveIdempotencia: string): Promise<Resultado<Pago>> {
        return resolver(api.POST('/api/v1/pagos/{id}/anular', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: { motivo },
        }))
    }

    /**
     * Pagos que aplicaron a una factura. `GET /pagos` no filtra por factura (pedido a A3), así
     * que se leen los últimos 200 del cliente y se filtran por `aplicaciones[].factura_id`.
     */
    async function deFactura(clienteId: number, facturaId: number): Promise<Resultado<Pago[]>> {
        const resultado = await listar({ cliente_id: clienteId, limit: 200 })
        if (!resultado.ok) {
            return resultado
        }
        return { ok: true, data: resultado.data.data.filter(p => p.aplicaciones.some(a => a.factura_id === facturaId)) }
    }

    /**
     * `POST /pagos/:id/cerrar-diferencia` (`pagos.cerrar_diferencia`): cierra como gasto (decisión B,
     * asiento `diferencia_cobro`) el saldo pequeño que dejó el pago en cada factura, hasta
     * `diferencia_cobro_tope`; responde `diferencias[]`. 422 `diferencia_sobre_tope`, 409
     * `sin_diferencia`, `pago_anulado` y `anulacion_en_proceso`.
     */
    function cerrarDiferencia(id: number, motivo: string | null, claveIdempotencia: string): Promise<Resultado<DiferenciaCerrada>> {
        return resolver(api.POST('/api/v1/pagos/{id}/cerrar-diferencia', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: motivo ? { motivo } : {},
        }))
    }

    /**
     * `POST /pagos/:id/desaplicar` (`pagos.desaplicar`): lo que el pago aplicó a una factura (o una
     * parte) pasa al saldo a favor del cliente, que se aplica enseguida a sus otras facturas. 409
     * `saldo_a_favor_con_deuda`; 422 `pago_de_tercero`, `pago_con_retencion`.
     */
    function desaplicar(id: number, datos: DatosDesaplicarPago, claveIdempotencia: string): Promise<Resultado<MovimientoPago>> {
        return resolver(api.POST('/api/v1/pagos/{id}/desaplicar', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /**
     * `POST /pagos/:id/reasignar` (`pagos.reasignar`): pasa lo aplicado a una factura a otra del
     * mismo cliente y empresa (hasta su saldo). 422 `factura_destino_invalida`,
     * `pago_caja_sin_factura`, `pago_de_tercero`, `pago_con_retencion`.
     */
    function reasignar(id: number, datos: DatosReasignarPago, claveIdempotencia: string): Promise<Resultado<MovimientoPago>> {
        return resolver(api.POST('/api/v1/pagos/{id}/reasignar', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    return { registrar, ver, listar, anular, deFactura, cobro, cerrarDiferencia, desaplicar, reasignar }
}
