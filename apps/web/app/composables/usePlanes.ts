import type { Schema, paths } from '@argosisp/contracts'

export type Plan = Schema<'Plan'>
export type FiltrosPlanes = Omit<NonNullable<paths['/api/v1/planes']['get']['parameters']['query']>, 'cursor'>
export type DatosPlan = paths['/api/v1/planes']['post']['requestBody']['content']['application/json']
export type CambiosPlan = paths['/api/v1/planes/{id}']['put']['requestBody']['content']['application/json']
export type AdicionalPlan = Schema<'AdicionalPlan'>
export type PlanRouter = Schema<'PlanRouter'>
export type DatosPlanRouter = paths['/api/v1/planes/{id}/routers/{routerId}']['put']['requestBody']['content']['application/json']
export type ListaAdicionalesPlan = paths['/api/v1/planes/{id}/adicionales']['put']['requestBody']['content']['application/json']['adicionales']

/** Planes de velocidad: lista, alta y edición (con `version`; 409 si alguien lo cambió). */
export function usePlanes() {
    const api = useApi()

    function listar(filtros: FiltrosPlanes = {}, cursor?: string): Promise<Resultado<Pagina<Plan>>> {
        const query: FiltrosPlanes & { cursor?: string } = { limit: 200, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/planes', { params: { query } }))
    }

    function ver(id: number): Promise<Resultado<Plan>> {
        return resolver(api.GET('/api/v1/planes/{id}', { params: { path: { id } } }))
    }

    /** `POST /planes` (`planes.crear`); 422 por campo, también las reglas cruzadas de velocidad. */
    function crear(datos: DatosPlan): Promise<Resultado<Plan>> {
        return resolver(api.POST('/api/v1/planes', { body: datos }))
    }

    /** `PUT /planes/:id` (`planes.editar`) con la `version` leída. */
    function editar(id: number, cambios: CambiosPlan): Promise<Resultado<Plan>> {
        return resolver(api.PUT('/api/v1/planes/{id}', { params: { path: { id } }, body: cambios }))
    }

    /**
     * `POST /planes/vista-previa` (`planes.ver`): el rate-limit activo y limitado y la cola padre
     * con `activos` servicios, calculados por la API con la misma función que usan aaa y el
     * dispatcher. No guarda nada; 422 por campo con las reglas de crear el plan.
     */
    function vistaPrevia(datos: DatosVistaPreviaPlan): Promise<Resultado<VistaPreviaVelocidad>> {
        return resolver(api.POST('/api/v1/planes/vista-previa', { body: datos }))
    }

    /** `GET /planes/:id/adicionales` (`planes.ver`): los que trae el plan, de cualquier empresa, con su `cantidad`. */
    function adicionales(id: number): Promise<Resultado<AdicionalPlan[]>> {
        return resolver(api.GET('/api/v1/planes/{id}/adicionales', { params: { path: { id } } }))
    }

    /**
     * `PUT /planes/:id/adicionales` (`planes.editar`): reemplaza la lista con la `version` del plan
     * (la sube; 409 si cambió). No toca los servicios existentes: aplica al próximo alta o cambio de plan.
     */
    function definirAdicionales(id: number, version: number, lista: ListaAdicionalesPlan): Promise<Resultado<AdicionalPlan[]>> {
        return resolver(api.PUT('/api/v1/planes/{id}/adicionales', { params: { path: { id } }, body: { version, adicionales: lista } }))
    }

    /** `GET /planes/:id/routers` (`planes.ver`): la implementación del plan en cada router (profile, pools, excepciones de velocidad). */
    function implementaciones(id: number): Promise<Resultado<PlanRouter[]>> {
        return resolver(api.GET('/api/v1/planes/{id}/routers', { params: { path: { id } } }))
    }

    /**
     * `PUT /planes/:id/routers/:routerId` (`planes.editar`): crea la implementación (sin `version`) o
     * la edita (con la `version` leída; 409 si cambió). Los `null` heredan del plan.
     */
    function implementar(id: number, routerId: number, datos: DatosPlanRouter): Promise<Resultado<PlanRouter>> {
        return resolver(api.PUT('/api/v1/planes/{id}/routers/{routerId}', { params: { path: { id, routerId } }, body: datos }))
    }

    /** `POST /planes/:id/sincronizar-nodo` (`planes.sincronizar_nodo`): «Reintentar» o «Enviar a Nodo». */
    function sincronizarNodo(id: number, clave: string): Promise<Resultado<{ plan: Plan, encolado: boolean }>> {
        return resolver(api.POST('/api/v1/planes/{id}/sincronizar-nodo', { params: { path: { id }, header: { 'Idempotency-Key': clave } } }))
    }

    return { listar, ver, crear, editar, vistaPrevia, adicionales, definirAdicionales, implementaciones, implementar, sincronizarNodo }
}
