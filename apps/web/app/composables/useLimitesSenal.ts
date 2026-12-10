import type { Schema, paths } from '@argosisp/contracts'

export type LimitesSenal = Schema<'LimitesSenal'>
export type ValoresLimitesSenal = Schema<'ValoresLimitesSenal'>
export type TecnologiaSenal = LimitesSenal['tecnologia']
export type DatosCambiarLimitesSenal = paths['/api/v1/integraciones/equipos/limites-senal']['post']['requestBody']['content']['application/json']

/**
 * Límites de la señal del equipo por tecnología (Ajustes › Integraciones › SmartOLT › Límites de señal,
 * `contratos/equipos-olt-acs.md` §10.14). Los efectivos de la empresa activa: los suyos, los globales
 * o los de fábrica (`origen`). Leer con `servicios.ver_equipo`; cambiar y restablecer, solo admin.
 */
export function useLimitesSenal() {
    const api = useApi()

    /** `GET /integraciones/equipos/limites-senal`: uno por tecnología. */
    function listar(tecnologia?: TecnologiaSenal): Promise<Resultado<{ data: LimitesSenal[] }>> {
        return resolver(api.GET('/api/v1/integraciones/equipos/limites-senal', { params: { query: tecnologia ? { tecnologia } : {} } }))
    }

    /** `POST …/limites-senal` (`limites_senal.cambiar`): 409 `conflicto_version`; 422 en el campo. */
    function cambiar(datos: DatosCambiarLimitesSenal, clave: string): Promise<Resultado<LimitesSenal>> {
        return resolver(api.POST('/api/v1/integraciones/equipos/limites-senal', { params: { header: { 'Idempotency-Key': clave } }, body: datos }))
    }

    /** `POST …/limites-senal/restablecer` (`limites_senal.restablecer`): vuelve al estándar de fábrica. */
    function restablecer(tecnologia: TecnologiaSenal, version: number, clave: string): Promise<Resultado<LimitesSenal>> {
        return resolver(api.POST('/api/v1/integraciones/equipos/limites-senal/restablecer', { params: { header: { 'Idempotency-Key': clave } }, body: { tecnologia, version } }))
    }

    return { listar, cambiar, restablecer }
}
