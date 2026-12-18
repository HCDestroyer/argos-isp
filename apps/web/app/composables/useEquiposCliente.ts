import type { Schema, paths } from '@argosisp/contracts'

export type EquipoCliente = Schema<'EquipoCliente'>
export type ClaveEquipoCliente = Schema<'ClaveEquipoCliente'>
export type DatosNuevoEquipoCliente = paths['/api/v1/servicios/{id}/equipos-cliente']['post']['requestBody']['content']['application/json']
/** Los roles que se agregan a mano (el decodificador lo reporta Nodo). */
export type RolEquipoCliente = DatosNuevoEquipoCliente['rol']
export type CambiosEquipoCliente = paths['/api/v1/servicios/{id}/equipos-cliente/{equipoId}']['put']['requestBody']['content']['application/json']

/**
 * Equipos en casa del cliente y sus claves (`contratos/equipos-olt-acs.md` §10.15, PM 4 dic 2026):
 * antena y router del cliente, o la ONU y el router propio. La clave nunca viene en la lista: se ve con
 * `ver-clave` (auditado) y se anota con `clave`. Cada acción con su permiso `equipos_cliente.*`.
 */
export function useEquiposCliente() {
    const api = useApi()

    /** `GET …/equipos-cliente` (`equipos_cliente.ver`). */
    function listar(servicioId: number): Promise<Resultado<{ data: EquipoCliente[] }>> {
        return resolver(api.GET('/api/v1/servicios/{id}/equipos-cliente', { params: { path: { id: servicioId } } }))
    }

    /** `POST …/equipos-cliente` (`equipos_cliente.agregar`): 409 `equipo_cliente_repetido`; 422 en el campo. */
    function agregar(servicioId: number, datos: DatosNuevoEquipoCliente, clave: string): Promise<Resultado<EquipoCliente>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipos-cliente', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': clave } }, body: datos }))
    }

    /** `PUT …/equipos-cliente/:equipo_id` (`equipos_cliente.editar`), con `version` (409). */
    function editar(servicioId: number, equipoId: number, cambios: CambiosEquipoCliente, clave: string): Promise<Resultado<EquipoCliente>> {
        return resolver(api.PUT('/api/v1/servicios/{id}/equipos-cliente/{equipoId}', { params: { path: { id: servicioId, equipoId }, header: { 'Idempotency-Key': clave } }, body: cambios }))
    }

    /** `POST …/equipos-cliente/clave` (`equipos_cliente.fijar_clave`): anota usuario y clave; la clave nunca vuelve. */
    function fijarClave(servicioId: number, equipo: Pick<EquipoCliente, 'id' | 'version'>, usuario: string | null, clave: string, idem: string): Promise<Resultado<EquipoCliente>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipos-cliente/clave', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': idem } }, body: { equipo_id: equipo.id, version: equipo.version, usuario, clave } }))
    }

    /** `POST …/:equipo_id/ver-clave` (`equipos_cliente.ver_clave`): en claro y auditado; 404 sin clave. */
    function verClave(servicioId: number, equipoId: number): Promise<Resultado<ClaveEquipoCliente>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipos-cliente/{equipoId}/ver-clave', { params: { path: { id: servicioId, equipoId } } }))
    }

    return { listar, agregar, editar, fijarClave, verClave }
}
