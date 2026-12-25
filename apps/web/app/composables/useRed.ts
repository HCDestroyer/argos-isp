import type { Schema, paths } from '@argosisp/contracts'

export type EventoRed = Schema<'EventoRed'>
export type NasDistintos = Schema<'NasDistintos'>
export type FiltrosEventosRed = Omit<NonNullable<paths['/api/v1/red/eventos']['get']['parameters']['query']>, 'cursor'>

/**
 * Eventos de red (A2, `red.ver`): lectura de `audit.red`, cada CoA, Disconnect o comando a
 * RouterOS con la respuesta del equipo, el más reciente primero; y el diagnóstico de clientes que
 * entran por otro router (RADIUS-9).
 */
export function useRed() {
    const api = useApi()

    function eventos(filtros: FiltrosEventosRed = {}, cursor?: string): Promise<Resultado<Pagina<EventoRed>>> {
        const query: FiltrosEventosRed & { cursor?: string } = { limit: 25, ...filtros }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/red/eventos', { params: { query } }))
    }

    /**
     * `GET /red/nas-distintos?dias=` (A2, RADIUS-9, `routers.ver`): servicios que entraron por un NAS
     * que no es su router, por el router actual del servicio, con el modo `RADIUS_NAS_MODO` vigente.
     */
    function nasDistintos(dias = 7): Promise<Resultado<NasDistintos>> {
        return resolver(api.GET('/api/v1/red/nas-distintos', { params: { query: { dias } } }))
    }

    return { eventos, nasDistintos }
}
