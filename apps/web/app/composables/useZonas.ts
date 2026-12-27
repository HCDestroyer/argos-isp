import type { Schema, paths } from '@argosisp/contracts'

export type Zona = Schema<'Zona'>

export type CambiosZona = paths['/api/v1/zonas/{id}']['put']['requestBody']['content']['application/json']

export type NuevaZona = paths['/api/v1/zonas']['post']['requestBody']['content']['application/json']

/** Zonas (catálogo pequeño, sin paginación), su municipio (directorio de clientes) y su empresa sugerida (multiempresa). */
export function useZonas() {
    const api = useApi()

    function listar(): Promise<Resultado<Zona[]>> {
        return resolver(api.GET('/api/v1/zonas'))
    }

    /** `POST /zonas` (`zonas.crear`): nombre, municipio opcional y empresa sugerida. */
    function crear(zona: NuevaZona): Promise<Resultado<Zona>> {
        return resolver(api.POST('/api/v1/zonas', { body: zona }))
    }

    /** `PUT /zonas/:id` (`zonas.editar`) con la `version` leída; `empresa_sugerida_id: null` la quita. */
    function editar(id: number, cambios: CambiosZona): Promise<Resultado<Zona>> {
        return resolver(api.PUT('/api/v1/zonas/{id}', { params: { path: { id } }, body: cambios }))
    }

    return { listar, crear, editar }
}
