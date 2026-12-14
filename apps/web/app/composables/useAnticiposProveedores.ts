import type { Schema, paths } from '@argosisp/contracts'

export type AnticipoProveedor = Schema<'AnticipoProveedor'>
export type AplicacionAnticipo = AnticipoProveedor['aplicaciones'][number]
export type DatosAnticipo = paths['/api/v1/anticipos-proveedores']['post']['requestBody']['content']['application/json']
export type DatosAplicarAnticipo = paths['/api/v1/anticipos-proveedores/{id}/aplicar']['post']['requestBody']['content']['application/json']
type QueryAnticipos = NonNullable<paths['/api/v1/anticipos-proveedores']['get']['parameters']['query']>

/**
 * Anticipos a proveedores (B8, tablero ContaB8Anticipos): pagar por adelantado (banco o cuenta
 * bancaria; «Caja» queda apagado por decisión del PM), aplicar a compras, anular y deshacer una
 * aplicación.
 */
export function useAnticiposProveedores() {
    const api = useApi()

    /** `GET /anticipos-proveedores` (`compras.ver`). */
    function listar(filtros: Omit<QueryAnticipos, 'cursor' | 'limit' | 'empresas'> = {}, cursor?: string, limit = 100): Promise<Resultado<Pagina<AnticipoProveedor>>> {
        const query: QueryAnticipos = { limit, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/anticipos-proveedores', { params: { query } }))
    }

    /** `POST /anticipos-proveedores` (`compras.registrar_anticipo`). 422 `cuenta_de_otra_empresa`. */
    function registrar(datos: DatosAnticipo, claveIdempotencia: string): Promise<Resultado<AnticipoProveedor>> {
        return resolver(api.POST('/api/v1/anticipos-proveedores', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /** `POST /anticipos-proveedores/:id/aplicar` (`compras.aplicar_anticipo`). 422 `proveedor_sin_compras`, `aplicacion_anterior`. */
    function aplicar(id: number, datos: DatosAplicarAnticipo, claveIdempotencia: string): Promise<Resultado<AnticipoProveedor>> {
        return resolver(api.POST('/api/v1/anticipos-proveedores/{id}/aplicar', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /** `POST /anticipos-proveedores/:id/anular` (`compras.anular_anticipo`, motivo). 409 `anticipo_aplicado`. */
    function anular(id: number, motivo: string, claveIdempotencia: string): Promise<Resultado<AnticipoProveedor>> {
        return resolver(api.POST('/api/v1/anticipos-proveedores/{id}/anular', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: { motivo },
        }))
    }

    /** `POST /anticipos-proveedores/aplicaciones/:id/anular` (`compras.anular_aplicacion_anticipo`, motivo). */
    function anularAplicacion(aplicacionId: number, motivo: string, claveIdempotencia: string): Promise<Resultado<AnticipoProveedor>> {
        return resolver(api.POST('/api/v1/anticipos-proveedores/aplicaciones/{id}/anular', {
            params: { path: { id: aplicacionId }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: { motivo },
        }))
    }

    return { listar, registrar, aplicar, anular, anularAplicacion }
}
