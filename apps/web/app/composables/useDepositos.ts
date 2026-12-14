import type { Schema, paths } from '@argosisp/contracts'

export type DepositoCaja = Schema<'Deposito'>
/** `vig`: solo vigentes (lo que la API trae de fábrica); `anu`: solo anulados; `tod`: todos. */
export type FiltroAnulados = 'vig' | 'anu' | 'tod'
type QueryDepositos = NonNullable<paths['/api/v1/bancos/depositos']['get']['parameters']['query']>

/**
 * Depósitos de efectivo (custodia o turno) para «Cajas y efectivo › Custodia y depósitos» (B5,
 * tablero ContaB5Depositos): la lista con vigentes, anulados o todos, y anular uno con motivo.
 */
export function useDepositos() {
    const api = useApi()

    /** `GET /bancos/depositos?anulados=incluir|solo` (`bancos.ver`; con solo `cajas.ver`, por caja). */
    function listar(filtro: FiltroAnulados, cursor?: string, limit = 100): Promise<Resultado<Pagina<DepositoCaja>>> {
        const query: QueryDepositos = { limit }
        if (filtro === 'anu') {
            query.anulados = 'solo'
        }
        else if (filtro === 'tod') {
            query.anulados = 'incluir'
        }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/bancos/depositos', { params: { query } }))
    }

    /**
     * `POST /depositos/:id/anular` (`cajas.anular_deposito`, motivo): el efectivo vuelve a la custodia
     * o al turno y queda un reverso de hoy. 409 `deposito_acreditado`, `deposito_en_aprobacion`,
     * `turno_cerrado`, `deposito_anulado`.
     */
    function anular(id: number, motivo: string, claveIdempotencia: string): Promise<Resultado<DepositoCaja>> {
        return resolver(api.POST('/api/v1/depositos/{id}/anular', {
            params: { path: { id }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: { motivo },
        }))
    }

    /** `GET /depositos/:id/archivo`: la foto o el PDF de la boleta. */
    function archivo(id: number): Promise<Resultado<Blob>> {
        return resolver(api.GET('/api/v1/depositos/{id}/archivo', { params: { path: { id } }, parseAs: 'blob' }))
    }

    return { listar, anular, archivo }
}
