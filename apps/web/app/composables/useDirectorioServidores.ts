/**
 * Servidores del directorio (Ajustes › Directorio de clientes › Servidores, `directorio.conexiones`):
 * ajustes (encender, nombre y topes), conexiones con otros Argos, «Probar» y «Dar de baja».
 */
export type CambiosAjustesDirectorio = {
    activo?: boolean
    nombre_servidor?: string
    busquedas_persona_minuto?: number
    busquedas_persona_dia?: number
    lecturas_persona_minuto?: number
    busquedas_conector_minuto?: number
    version: number
}

export function useDirectorioServidores() {
    const api = useApi()

    function ajustes(): Promise<Resultado<AjustesDirectorio>> {
        return resolver(api.GET('/api/v1/directorio/ajustes'))
    }

    /** `PUT /directorio/ajustes` con la `version` leída (409 si otra persona los cambió). */
    function cambiarAjustes(cambios: CambiosAjustesDirectorio): Promise<Resultado<AjustesDirectorio>> {
        return resolver(api.PUT('/api/v1/directorio/ajustes', { body: cambios }))
    }

    /** Conexiones, el servidor propio primero; nunca credenciales (`***`). */
    function conexiones(): Promise<Resultado<ConexionDirectorio[]>> {
        return resolver(api.GET('/api/v1/directorio/conexiones')).then(r => (r.ok ? { ok: true, data: r.data.data } : r))
    }

    /** `POST /directorio/conexiones`: canje de servidor a servidor con el enlace pegado. */
    function conectar(enlace: string, nombre?: string): Promise<Resultado<ConexionDirectorio>> {
        const body: { enlace: string, nombre?: string } = { enlace: enlace.trim() }
        if (nombre?.trim()) {
            body.nombre = nombre.trim()
        }
        return resolver(api.POST('/api/v1/directorio/conexiones', { body }))
    }

    function probar(id: number): Promise<Resultado<PruebaConexionDirectorio>> {
        return resolver(api.POST('/api/v1/directorio/conexiones/{id}/probar', { params: { path: { id } } }))
    }

    function darDeBaja(id: number): Promise<Resultado<ConexionDirectorio>> {
        return resolver(api.POST('/api/v1/directorio/conexiones/{id}/baja', { params: { path: { id } } }))
    }

    return { ajustes, cambiarAjustes, conexiones, conectar, probar, darDeBaja }
}
