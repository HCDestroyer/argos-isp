import type { Schema } from '@argosisp/contracts'

export type RetencionesCliente = Schema<'PerfilFiscalFactura'>

/** Perfil fiscal del cliente (B4): las retenciones que hará sobre un total, para cobrar (B10). */
export function usePerfilFiscal() {
    const api = useApi()

    /** `GET /clientes/:id/perfil-fiscal/retenciones?total=&empresa_id=`. */
    function retenciones(clienteId: number, total: string, empresaId?: number | null): Promise<Resultado<RetencionesCliente>> {
        const query: { total: string, empresa_id?: number } = { total }
        if (empresaId) {
            query.empresa_id = empresaId
        }
        return resolver(api.GET('/api/v1/clientes/{id}/perfil-fiscal/retenciones', { params: { path: { id: clienteId }, query } }))
    }

    return { retenciones }
}
