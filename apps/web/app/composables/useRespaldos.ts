import type { Schema, paths } from '@argosisp/contracts'

export type Respaldo = Schema<'Respaldo'>
export type RespaldosPagina = Schema<'RespaldosPagina'>
export type ServicioRespaldos = Schema<'ServicioRespaldos'>
/** Filtro de la lista: sin filtro, los vigentes (solicitado, en curso, listo y fallido). */
export type EstadoFiltroRespaldo = NonNullable<NonNullable<paths['/api/v1/respaldos']['get']['parameters']['query']>['estado']>
export type ParteRespaldo = 'dump' | 'comprobantes'

/**
 * Respaldos desde el panel (A6, fase E de `contratos/respaldos-y-migracion.md`;
 * `apps/api/start/routes/respaldos.ts`). La API no hace el respaldo: se lo pide al servicio
 * `backup` y la lista trae su estado (`servicio`). Todo es solo del admin (`respaldos.*`).
 */
export function useRespaldos() {
    const api = useApi()
    const config = useRuntimeConfig()

    /** `GET /respaldos` (`respaldos.ver`): se sincroniza con el servicio antes de leer. */
    function listar(filtros: { cursor?: string, estado?: EstadoFiltroRespaldo } = {}): Promise<Resultado<RespaldosPagina>> {
        const query: { limit: number, cursor?: string, estado?: EstadoFiltroRespaldo } = { limit: 50 }
        if (filtros.cursor) {
            query.cursor = filtros.cursor
        }
        if (filtros.estado) {
            query.estado = filtros.estado
        }
        return resolver(api.GET('/api/v1/respaldos', { params: { query } }))
    }

    /**
     * `POST /respaldos` (`respaldos.crear`): 202 con el respaldo `en_curso` o `solicitado` (con su
     * `aviso`). 409 `respaldo_en_curso` si ya hay uno manual; 503 si el servicio no responde.
     */
    function crear(claveIdempotencia: string): Promise<Resultado<Respaldo>> {
        return resolver(api.POST('/api/v1/respaldos', { params: { header: { 'Idempotency-Key': claveIdempotencia } } }))
    }

    function ver(id: number): Promise<Resultado<Respaldo>> {
        return resolver(api.GET('/api/v1/respaldos/{id}', { params: { path: { id } } }))
    }

    /**
     * `POST /respaldos/:id/borrar` (`respaldos.borrar`, nivel 3): solo manuales y listos;
     * `confirmacion` es la `clave` del respaldo y `motivo` (5 a 500 caracteres) va a la bitácora y a
     * `respaldo.borrado` (422 si no coincide o falta).
     */
    function borrar(id: number, datos: { confirmacion: string, motivo: string }, claveIdempotencia: string): Promise<Resultado<Respaldo>> {
        return resolver(api.POST('/api/v1/respaldos/{id}/borrar', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    function base(): string {
        return String(config.public.apiBase).replace(/\/$/, '')
    }

    /**
     * Enlace de descarga (`respaldos.descargar`): el navegador baja el archivo en flujo con la cookie
     * de sesión y lo reanuda si se corta (`Range`); nunca entero en memoria.
     */
    function urlDescarga(id: number, parte: ParteRespaldo = 'dump'): string {
        return `${base()}/api/v1/respaldos/${id}/descarga${parte === 'dump' ? '' : `?parte=${parte}`}`
    }

    /** El `.sha256` para `sha256sum -c` (`respaldos.ver`). */
    function urlSha256(id: number, parte: ParteRespaldo = 'dump'): string {
        return `${base()}/api/v1/respaldos/${id}/sha256${parte === 'dump' ? '' : `?parte=${parte}`}`
    }

    return { listar, crear, ver, borrar, urlDescarga, urlSha256 }
}
