import type { Schema, paths } from '@argosisp/contracts'

export type ModeloCatv = Schema<'ModeloCatvAcs'>
export type PruebaModeloCatv = Schema<'PruebaModeloCatv'>
export type PruebaRutaCatv = Schema<'PruebaRutaCatv'>
export type ModeloVistoAcs = Schema<'ModeloVistoAcs'>
export type DatosModeloCatv = paths['/api/v1/integraciones/acs/modelos-catv']['post']['requestBody']['content']['application/json']
export type CambiosModeloCatv = paths['/api/v1/integraciones/acs/modelos-catv/{id}']['put']['requestBody']['content']['application/json']
export type DatosPruebaRutaCatv = paths['/api/v1/integraciones/acs/modelos-catv/probar']['post']['requestBody']['content']['application/json']
export type ModelosVistosAcs = paths['/api/v1/integraciones/acs/modelos-vistos']['get']['responses']['200']['content']['application/json']

/**
 * Cable por modelo de ONU en el ACS (A6, `contratos/tipos-servicio.md` §5 bis; tablero `TvCatvModelos`,
 * aprobado el 18 dic 2026): la ruta TR-069 del interruptor del cable de cada modelo, probarla antes de
 * guardar o en vivo con un servicio (solo lee) y los modelos que el ACS conoce y aún no tienen ruta.
 */
export function useModelosCatv() {
    const api = useApi()

    /** `GET /integraciones/acs/modelos-catv` (`acs.ver`), con `servicios_cable` por modelo. */
    function listar(): Promise<Resultado<{ data: ModeloCatv[] }>> {
        return resolver(api.GET('/api/v1/integraciones/acs/modelos-catv'))
    }

    /** `POST /integraciones/acs/modelos-catv` (`acs.guardar_modelo_catv`): 409 modelo repetido. */
    function crear(datos: DatosModeloCatv): Promise<Resultado<ModeloCatv>> {
        return resolver(api.POST('/api/v1/integraciones/acs/modelos-catv', { body: datos }))
    }

    /** `PUT …/:id` (`acs.guardar_modelo_catv`, con `version`: 409). */
    function editar(id: number, cambios: CambiosModeloCatv): Promise<Resultado<ModeloCatv>> {
        return resolver(api.PUT('/api/v1/integraciones/acs/modelos-catv/{id}', { params: { path: { id } }, body: cambios }))
    }

    /** `DELETE …/:id` (`acs.eliminar_modelo_catv`). */
    function eliminar(id: number): Promise<Resultado<null>> {
        return resolverSinCuerpo(api.DELETE('/api/v1/integraciones/acs/modelos-catv/{id}', { params: { path: { id } } }))
    }

    /** `POST …/:id/probar` (`acs.probar_modelo_catv`): la guardada, en vivo con `servicio_id`. */
    function probar(id: number, servicioId: number | null = null): Promise<Resultado<PruebaModeloCatv>> {
        return resolver(api.POST('/api/v1/integraciones/acs/modelos-catv/{id}/probar', { params: { path: { id } }, body: { servicio_id: servicioId } }))
    }

    /** `POST …/modelos-catv/probar` (`acs.probar_modelo_catv`): la ruta escrita, sin guardarla. */
    function probarSinGuardar(datos: DatosPruebaRutaCatv): Promise<Resultado<PruebaRutaCatv>> {
        return resolver(api.POST('/api/v1/integraciones/acs/modelos-catv/probar', { body: datos }))
    }

    /** `GET /integraciones/acs/modelos-vistos` (`acs.ver`): modelos del ACS sin ruta. */
    function vistos(): Promise<Resultado<ModelosVistosAcs>> {
        return resolver(api.GET('/api/v1/integraciones/acs/modelos-vistos'))
    }

    return { listar, crear, editar, eliminar, probar, probarSinGuardar, vistos }
}
