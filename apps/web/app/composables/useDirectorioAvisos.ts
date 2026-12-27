/**
 * Avisos del directorio para la campana (`GET /directorio/avisos`, `directorio.conexiones`, A1):
 * servidores sin acceso, con otro identificador o con versión incompatible; vacío con el directorio
 * apagado. Aparte de `useDirectorioServidores` porque la campana va en el paquete inicial.
 */
export function useDirectorioAvisos() {
    const api = useApi()

    function listar(): Promise<Resultado<AvisoDirectorio[]>> {
        return resolver(api.GET('/api/v1/directorio/avisos')).then(r => (r.ok ? { ok: true, data: r.data.data } : r))
    }

    return { listar }
}
