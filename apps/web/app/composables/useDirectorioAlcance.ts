/**
 * Quién puede buscar en el directorio (Ajustes › Directorio de clientes › Quién puede buscar,
 * `directorio.alcance`): servidor × empresa × nivel por rol y por persona. En una persona, `ninguno`
 * quita un par que le da su rol y `excluir_propio: null` hereda lo de sus roles.
 */
export type SujetoAlcance = 'rol' | 'usuario'

export interface CambiosAlcance {
    excluir_propio: boolean | null
    pares: AlcanceDirectorio['pares']
    version: number
}

export function useDirectorioAlcance() {
    const api = useApi()

    function ver(sujeto: SujetoAlcance, id: number): Promise<Resultado<AlcanceDirectorio>> {
        return sujeto === 'rol'
            ? resolver(api.GET('/api/v1/directorio/alcances/roles/{id}', { params: { path: { id } } }))
            : resolver(api.GET('/api/v1/directorio/alcances/usuarios/{id}', { params: { path: { id } } }))
    }

    /** `PUT` con la `version` leída (0 si no existía); 409 si otra persona lo cambió. */
    function fijar(sujeto: SujetoAlcance, id: number, cambios: CambiosAlcance): Promise<Resultado<AlcanceDirectorio>> {
        return sujeto === 'rol'
            ? resolver(api.PUT('/api/v1/directorio/alcances/roles/{id}', { params: { path: { id } }, body: cambios }))
            : resolver(api.PUT('/api/v1/directorio/alcances/usuarios/{id}', { params: { path: { id } }, body: cambios }))
    }

    return { ver, fijar }
}
