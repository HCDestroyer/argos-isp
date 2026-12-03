import type { Schema } from '@argosisp/contracts'

export type ResolucionIp = Schema<'ResolucionIp'>

/**
 * Quién tiene una IP (`GET /ip/:ip`, `ip.resolver`): busca en sesiones activas y asignaciones
 * vigentes. 404 = nadie la tiene. El alta de servicio lo usa para decir «Libre» u «Ocupada por
 * S-000123» antes de guardar (el 409 de `POST /servicios` sigue siendo la última palabra) y
 * «Direcciones IP» para decir de quién es una IP.
 */
export function useIp() {
    const api = useApi()

    function consultar(ip: string): Promise<Resultado<ResolucionIp>> {
        return resolver(api.GET('/api/v1/ip/{ip}', { params: { path: { ip } } }))
    }

    /** IPv4 exacta o IPv6 dentro del prefijo, sin espacios alrededor. */
    function duenoDe(ip: string): Promise<Resultado<ResolucionIp>> {
        return consultar(ip.trim())
    }

    /**
     * Servicios con «IP pública pendiente» (`contratos/antenas.md` §4): conservan la IP pública de su
     * router anterior porque el nuevo no tenía libres. Contador con filtro en Direcciones IP
     * (respuesta 11 del PM, 3 dic 2026). ◆ A1: falta el filtro en `GET /servicios`.
     */
    function publicaPendiente(): Promise<Resultado<{ total: number }>> {
        return apiPendiente('El contador de servicios con IP pública pendiente')
    }

    return { consultar, duenoDe, publicaPendiente }
}
