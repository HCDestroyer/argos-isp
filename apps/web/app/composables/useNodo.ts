import type { Schema } from '@argosisp/contracts'

export type EnvioNodo = Schema<'EnvioNodo'>

/**
 * Cola de envíos a Nodo (IPTV) de A6 (`contratos/nodo-iptv.md` §4.1): «Reintentar» una llamada
 * rechazada o fallida (`nodo.reintentar_envio`).
 */
export function useNodo() {
    const api = useApi()

    function reintentarEnvio(envioId: number, claveIdempotencia: string): Promise<Resultado<EnvioNodo>> {
        return resolver(api.POST('/api/v1/integraciones/nodo/envios/{id}/reintentar', {
            params: { path: { id: envioId }, header: { 'Idempotency-Key': claveIdempotencia } },
        }))
    }

    return { reintentarEnvio }
}
