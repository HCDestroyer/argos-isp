import type { paths } from '@argosisp/contracts'

export type CambiosAjustesCajas = Omit<paths['/api/v1/cajas/ajustes']['put']['requestBody']['content']['application/json'], 'version' | 'empresa_id'>

/**
 * Ajustes › Cajas y efectivo (tableros B11AjustesCajas y B11AjustesCajasMovil; A3, B1 y B9): por
 * empresa, el fondo de cambio de las cajas de cobros, el fondo fijo de la caja chica, el plazo y el
 * tope de la custodia y «Lo deposito yo». Sin guardar: los de fábrica y `version` 0.
 */
export function useAjustesCajas() {
    const api = useApi()

    /** `GET /cajas/ajustes` (`cajas.ver`) de la empresa elegida (por defecto la activa). */
    function ver(empresaId?: number | null): Promise<Resultado<AjustesCajas>> {
        return resolver(api.GET('/api/v1/cajas/ajustes', { params: { query: empresaId ? { empresa_id: empresaId } : {} } }))
    }

    /**
     * `PUT /cajas/ajustes` (`cajas.configurar`): solo cambia lo enviado, con la `version` de `GET`
     * (409 `conflicto_version` si otro lo cambió mientras se editaba). Emite `cajas.ajustes_cambiados`.
     */
    function guardar(empresaId: number, version: number, cambios: CambiosAjustesCajas): Promise<Resultado<AjustesCajas>> {
        return resolver(api.PUT('/api/v1/cajas/ajustes', {
            params: { header: { 'Idempotency-Key': nuevaClaveIdempotencia() } },
            body: { empresa_id: empresaId, version, ...cambios },
        }))
    }

    return { ver, guardar }
}
