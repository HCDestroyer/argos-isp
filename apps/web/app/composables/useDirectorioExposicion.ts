/**
 * Este servidor comparte (Ajustes › Directorio de clientes › Este servidor comparte,
 * `directorio.exponer`): exponer sí o no, el código de conexión de un solo uso y las credenciales que
 * este servidor dio a otros directorios, con «Revocar».
 */
export interface PeticionCodigo {
    empresas: number[]
    nivel_maximo: NivelDirectorio
    limite_por_minuto?: number
}

export function useDirectorioExposicion() {
    const api = useApi()

    /** `PUT /directorio/exposicion` con la `version` de los ajustes. */
    function exponer(expone: boolean, version: number): Promise<Resultado<AjustesDirectorio>> {
        return resolver(api.PUT('/api/v1/directorio/exposicion', { body: { expone, version } }))
    }

    /** El enlace llega una sola vez (la API solo guarda su huella). */
    function generarCodigo(peticion: PeticionCodigo): Promise<Resultado<CodigoDirectorio>> {
        return resolver(api.POST('/api/v1/directorio/exposicion/codigos', { body: peticion }))
    }

    function credenciales(): Promise<Resultado<CredencialDirectorio[]>> {
        return resolver(api.GET('/api/v1/directorio/exposicion/credenciales')).then(r => (r.ok ? { ok: true, data: r.data.data } : r))
    }

    /** 204: el directorio recibe 401 desde su siguiente petición. */
    function revocar(id: number): Promise<Resultado<null>> {
        return resolverSinCuerpo(api.POST('/api/v1/directorio/exposicion/credenciales/{id}/revocar', { params: { path: { id } } }))
    }

    return { exponer, generarCodigo, credenciales, revocar }
}
