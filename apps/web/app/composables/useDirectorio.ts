/**
 * Buscador del directorio de clientes (contrato Iris §16.4–§16.5 bis, `directorio.buscar`): buscar en
 * todos los servidores, leer la ficha de un resultado y los servidores del alcance de la persona.
 * Cada búsqueda pregunta a todos los servidores y cuenta para el tope por minuto: la pantalla solo
 * llama a `buscar` cuando la persona pulsa «Buscar» o Enter (decisión del PM, 26 dic).
 */
export interface PeticionBusqueda {
    q: string
    /** Solo estos servidores (Reintentar los que faltan); sin él, todos los del alcance. */
    servidores?: number[]
}

export interface PeticionFicha {
    servidorId: number
    empresaId: number
    clienteId: number
    nivel: 'basica' | 'servicios'
}

export function useDirectorio() {
    const api = useApi()

    /** `POST /directorio/buscar`: el texto nunca va en la URL. */
    function buscar(peticion: PeticionBusqueda): Promise<Resultado<BusquedaDirectorio>> {
        const body: { q: string, servidores?: number[] } = { q: peticion.q.trim() }
        if (peticion.servidores?.length) {
            body.servidores = peticion.servidores
        }
        return resolver(api.POST('/api/v1/directorio/buscar', { body }))
    }

    /** `POST /directorio/clientes/leer` con el id de la conexión de esta sesión. */
    function leer(peticion: PeticionFicha): Promise<Resultado<FichaDirectorio>> {
        return resolver(api.POST('/api/v1/directorio/clientes/leer', {
            body: { servidor_id: peticion.servidorId, empresa_id: peticion.empresaId, cliente_id: peticion.clienteId, nivel: peticion.nivel },
        }))
    }

    /** `GET /directorio/servidores`: los del alcance con su nivel y último estado, sin consultar a nadie. */
    function servidores(): Promise<Resultado<ServidorAlcance[]>> {
        return resolver(api.GET('/api/v1/directorio/servidores')).then(r => (r.ok ? { ok: true, data: r.data.data } : r))
    }

    return { buscar, leer, servidores }
}
