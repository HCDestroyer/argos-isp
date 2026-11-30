import type { paths } from '@argosisp/contracts'

export type DatosConceptoCargo = paths['/api/v1/conceptos-cargo']['post']['requestBody']['content']['application/json']
export type CambiosConceptoCargo = paths['/api/v1/conceptos-cargo/{id}']['put']['requestBody']['content']['application/json']

/**
 * Catálogo de conceptos de cargo único por empresa (Ajustes › Conceptos y adicionales; tablero
 * B11CargoNoFacturable): cuenta de ingreso, IVA y si se factura (B11: un concepto que no se factura
 * se cobra con un recibo, sin DTE ni IVA, y su ingreso va a la cuenta interna 4.3.01).
 */
export function useConceptosCargo() {
    const api = useApi()

    /** `GET /conceptos-cargo` (`facturas.ver`): activos e inactivos de la empresa activa. */
    function listar(): Promise<Resultado<ConceptoCargo[]>> {
        return resolver(api.GET('/api/v1/conceptos-cargo'))
    }

    /** `POST /conceptos-cargo` (`facturas.configurar_conceptos`): 409 `concepto_cargo_duplicado`, 422 `cuenta_codigo`. */
    function crear(datos: DatosConceptoCargo): Promise<Resultado<ConceptoCargo>> {
        return resolver(api.POST('/api/v1/conceptos-cargo', { body: datos }))
    }

    /** `PUT /conceptos-cargo/:id` (`facturas.configurar_conceptos`): solo lo que cambia, con `version` (409). */
    function editar(id: number, cambios: CambiosConceptoCargo): Promise<Resultado<ConceptoCargo>> {
        return resolver(api.PUT('/api/v1/conceptos-cargo/{id}', {
            params: { path: { id } },
            body: cambios,
        }))
    }

    return { listar, crear, editar }
}
