import type { Schema, paths } from '@argosisp/contracts'

export type ConectorNodo = Schema<'ConectorNodo'>
export type ConectorNodoGuardado = Schema<'ConectorNodoGuardado'>
export type PruebaNodo = Schema<'PruebaNodo'>
export type EnvioNodo = Schema<'EnvioNodo'>
export type EstadoEnvioNodo = EnvioNodo['estado']
export type ConciliacionNodo = Schema<'ConciliacionNodo'>
export type EjemploConciliacionNodo = ConciliacionNodo['ejemplos'][number]
export type GrupoCanalesNodo = Schema<'GrupoCanalesNodo'>
export type TokenNodo = Schema<'TokenApi'>
export type TokenNodoCreado = Schema<'TokenHorusCreado'>
export type CambiosConectorNodo = paths['/api/v1/integraciones/nodo']['put']['requestBody']['content']['application/json']
export type FiltrosEnviosNodo = NonNullable<paths['/api/v1/integraciones/nodo/envios']['get']['parameters']['query']>

/**
 * Conector con Nodo, la plataforma IPTV (A6, `contratos/nodo-iptv.md` §3, §4.1 y §8; tablero `TvNodo`,
 * aprobado el 18 dic 2026): conexión y prueba, la cola de envíos con «Reintentar», la conciliación y
 * los tokens del usuario de integración «Nodo». Los secretos vuelven como `***`; el secreto de entrada
 * nuevo y el token `atk_` se ven una sola vez en la respuesta que los crea.
 */
export function useNodo() {
    const api = useApi()

    /** `GET /integraciones/nodo` (`nodo.ver`): `version: 0` si nunca se guardó. */
    function ver(): Promise<Resultado<ConectorNodo>> {
        return resolver(api.GET('/api/v1/integraciones/nodo'))
    }

    /** `PUT /integraciones/nodo` (`nodo.configurar`, con `version`: 409). */
    function configurar(cambios: CambiosConectorNodo): Promise<Resultado<ConectorNodoGuardado>> {
        return resolver(api.PUT('/api/v1/integraciones/nodo', { body: cambios }))
    }

    /** `POST /integraciones/nodo/probar` (`nodo.probar`): con la configuración guardada. */
    function probar(): Promise<Resultado<PruebaNodo>> {
        return resolver(api.POST('/api/v1/integraciones/nodo/probar'))
    }

    /** `GET /integraciones/nodo/envios` (`nodo.ver`): «Por revisar» = `estado: ['rechazado', 'fallido']`. */
    function envios(filtros: FiltrosEnviosNodo = {}): Promise<Resultado<{ data: EnvioNodo[], nextCursor: string | null }>> {
        return resolver(api.GET('/api/v1/integraciones/nodo/envios', { params: { query: filtros } }))
    }

    /** `POST …/envios/:id/reintentar` (`nodo.reintentar_envio`): rechazadas y fallidas, con un id nuevo. */
    function reintentarEnvio(envioId: number, claveIdempotencia: string): Promise<Resultado<EnvioNodo>> {
        return resolver(api.POST('/api/v1/integraciones/nodo/envios/{id}/reintentar', {
            params: { path: { id: envioId }, header: { 'Idempotency-Key': claveIdempotencia } },
        }))
    }

    /** `GET /integraciones/nodo/grupos-canales` (`nodo.ver`): el catálogo de Nodo, leído en el momento. */
    function gruposCanales(): Promise<Resultado<{ data: GrupoCanalesNodo[] }>> {
        return resolver(api.GET('/api/v1/integraciones/nodo/grupos-canales'))
    }

    /** `POST /integraciones/nodo/conciliar` (`nodo.conciliar`): 409 `conciliacion_en_curso`, 503 apagado. */
    function conciliar(claveIdempotencia: string): Promise<Resultado<ConciliacionNodo>> {
        return resolver(api.POST('/api/v1/integraciones/nodo/conciliar', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
        }))
    }

    /** `GET /integraciones/nodo/conciliaciones`: las corridas, la más reciente primero. */
    function conciliaciones(cursor?: string, limit = 20): Promise<Resultado<{ data: ConciliacionNodo[], nextCursor: string | null }>> {
        return resolver(api.GET('/api/v1/integraciones/nodo/conciliaciones', { params: { query: { cursor, limit } } }))
    }

    /** `GET /integraciones/nodo/tokens` (`nodo.ver`): los tokens del usuario «Nodo», sin el valor. */
    function tokens(): Promise<Resultado<TokenNodo[]>> {
        return resolver(api.GET('/api/v1/integraciones/nodo/tokens'))
    }

    /** `POST /integraciones/nodo/tokens` (`nodo.generar_token`): el `atk_` se ve una sola vez. */
    function generarToken(nombre?: string): Promise<Resultado<TokenNodoCreado>> {
        return resolver(api.POST('/api/v1/integraciones/nodo/tokens', { body: nombre ? { nombre } : {} }))
    }

    /** `POST …/tokens/:id/revocar` (`nodo.revocar_token`): `motivo` de 5 a 500 caracteres. */
    function revocarToken(tokenId: number, motivo: string): Promise<Resultado<TokenNodo>> {
        return resolver(api.POST('/api/v1/integraciones/nodo/tokens/{id}/revocar', {
            params: { path: { id: tokenId } },
            body: { motivo },
        }))
    }

    return { ver, configurar, probar, envios, reintentarEnvio, gruposCanales, conciliar, conciliaciones, tokens, generarToken, revocarToken }
}
