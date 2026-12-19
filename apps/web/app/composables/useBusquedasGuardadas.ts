import type { Schema, paths } from '@argosisp/contracts'

export type BusquedaGuardada = Schema<'BusquedaGuardada'>
export type ListaBusquedaGuardada = BusquedaGuardada['lista']
export type CriteriosBusqueda = paths['/api/v1/busquedas-guardadas']['post']['requestBody']['content']['application/json']['criterios']

/**
 * Búsquedas guardadas (búsqueda avanzada, recomendación 2 del PM): las mías y las que el equipo
 * comparte. Se guardan los criterios, nunca los resultados. Guardar, renombrar, cambiar criterios y
 * borrar las propias piden `busquedas.guardar`, `busquedas.renombrar`, `busquedas.cambiar_criterios`
 * y `busquedas.eliminar`; compartir, `busquedas.compartir`. Editar lleva `version` (409 si cambió).
 */
export function useBusquedasGuardadas() {
    const api = useApi()

    function listar(lista: ListaBusquedaGuardada = 'clientes'): Promise<Resultado<BusquedaGuardada[]>> {
        return resolver(api.GET('/api/v1/busquedas-guardadas', { params: { query: { lista } } }))
    }

    /** 409 `busqueda_repetida` si ya tienes una con ese nombre. */
    function guardar(datos: { lista: ListaBusquedaGuardada, nombre: string, criterios: CriteriosBusqueda, compartida: boolean }, claveIdempotencia: string): Promise<Resultado<BusquedaGuardada>> {
        return resolver(api.POST('/api/v1/busquedas-guardadas', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    function renombrar(busqueda: Pick<BusquedaGuardada, 'id' | 'version'>, nombre: string): Promise<Resultado<BusquedaGuardada>> {
        return resolver(api.POST('/api/v1/busquedas-guardadas/{id}/renombrar', {
            params: { path: { id: busqueda.id } },
            body: { version: busqueda.version, nombre },
        }))
    }

    function cambiarCriterios(busqueda: Pick<BusquedaGuardada, 'id' | 'version'>, criterios: CriteriosBusqueda): Promise<Resultado<BusquedaGuardada>> {
        return resolver(api.POST('/api/v1/busquedas-guardadas/{id}/criterios', {
            params: { path: { id: busqueda.id } },
            body: { version: busqueda.version, criterios },
        }))
    }

    function compartir(busqueda: Pick<BusquedaGuardada, 'id' | 'version'>, compartida: boolean): Promise<Resultado<BusquedaGuardada>> {
        return resolver(api.POST('/api/v1/busquedas-guardadas/{id}/compartir', {
            params: { path: { id: busqueda.id } },
            body: { version: busqueda.version, compartida },
        }))
    }

    function eliminar(busqueda: Pick<BusquedaGuardada, 'id' | 'version'>): Promise<Resultado<null>> {
        return resolverSinCuerpo(api.DELETE('/api/v1/busquedas-guardadas/{id}', {
            params: { path: { id: busqueda.id }, query: { version: busqueda.version } },
        }))
    }

    return { listar, guardar, renombrar, cambiarCriterios, compartir, eliminar }
}
