import type { Schema, paths } from '@argosisp/contracts'

export type IptvServicio = Schema<'IptvServicio'>
export type CredencialesIptv = Schema<'CredencialesIptv'>
export type DecodificadorIptv = Schema<'DecodificadorIptv'>
export type EstadoNodoServicio = Schema<'EstadoNodoServicio'>
export type ServicioIptvResumen = Schema<'ServicioIptvResumen'>
export type UsuarioIptvSugerido = paths['/api/v1/iptv/usuario-sugerido']['get']['responses']['200']['content']['application/json']
export type FiltrosUsuarioIptv = NonNullable<paths['/api/v1/iptv/usuario-sugerido']['get']['parameters']['query']>

/**
 * Acceso a la TV de un servicio con IPTV (A1, `contratos/nodo-iptv.md` §7; tableros
 * `ServClienteIptv` y `ServAltaIptv`, 17 dic 2026): el bloque del servicio, ver la contraseña
 * (auditado), restablecerla y el usuario sugerido o comprobado para el alta.
 */
export function useIptv() {
    const api = useApi()

    /** `GET /iptv/usuario-sugerido`: propone uno libre o, con `usuario`, dice si está libre y bien escrito. */
    function usuarioSugerido(filtros: FiltrosUsuarioIptv): Promise<Resultado<UsuarioIptvSugerido>> {
        return resolver(api.GET('/api/v1/iptv/usuario-sugerido', { params: { query: filtros } }))
    }

    /** `GET /servicios/:id/iptv`: usuario, origen de la contraseña, estado en Nodo y decodificadores. */
    function ver(servicioId: number): Promise<Resultado<IptvServicio>> {
        return resolver(api.GET('/api/v1/servicios/{id}/iptv', { params: { path: { id: servicioId } } }))
    }

    /** `POST …/iptv/ver-credenciales` (`iptv.ver_credenciales`): en claro y queda en la bitácora. */
    function verCredenciales(servicioId: number): Promise<Resultado<CredencialesIptv>> {
        return resolver(api.POST('/api/v1/servicios/{id}/iptv/ver-credenciales', { params: { path: { id: servicioId } } }))
    }

    /** `POST …/iptv/restablecer-credenciales` (`iptv.restablecer_credenciales`): genera una nueva y la manda a Nodo. */
    function restablecer(servicioId: number, claveIdempotencia: string, contrasena?: string): Promise<Resultado<IptvServicio>> {
        return resolver(api.POST('/api/v1/servicios/{id}/iptv/restablecer-credenciales', {
            params: { path: { id: servicioId }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: contrasena ? { contrasena } : {},
        }))
    }

    return { usuarioSugerido, ver, verCredenciales, restablecer }
}
