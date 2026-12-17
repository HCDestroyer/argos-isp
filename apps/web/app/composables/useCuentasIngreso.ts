import type { Schema, paths } from '@argosisp/contracts'

export type ResumenCuentasIngreso = Schema<'CuentasIngresoResumen'>
export type DefectoCuentaIngreso = ResumenCuentasIngreso['defectos'][number]
export type FijaCuentaIngreso = ResumenCuentasIngreso['fijas'][number]
export type CuentaIngreso = Schema<'CuentaIngresoResumen'>
export type PlanCuentaIngreso = Schema<'PlanCuentasIngreso'>
export type ComponentePlanIngreso = PlanCuentaIngreso['componentes'][number]
export type ConceptoCuentaIngreso = Schema<'ConceptoCuentaIngreso'>
export type AdicionalCuentaIngreso = Schema<'AdicionalCuentaIngreso'>
export type CuentasIngresoAsignadas = Schema<'CuentasIngresoAsignadas'>
export type DatosAsignarCuentas = paths['/api/v1/libro/cuentas-ingreso/asignar']['post']['requestBody']['content']['application/json']
export type DatosCuentaDefecto = paths['/api/v1/libro/cuentas-ingreso/defecto/{clave}']['post']['requestBody']['content']['application/json']
export type FiltrosCuentasIngreso = Omit<NonNullable<paths['/api/v1/libro/cuentas-ingreso/planes']['get']['parameters']['query']>, 'cursor'>

/**
 * Cuentas de ingreso por empresa (A3, `contratos/cuentas-ingreso.md`): la de siempre por tipo de
 * cobro, las fijas del sistema y la cuenta de cada plan (una por componente), concepto de cargo y
 * adicional. Leer pide `libro.ver`; cambiar, `libro.asignar_cuentas`. Las escrituras llevan su
 * `Idempotency-Key` y la `version` leída (409 `conflicto_version`).
 */
export function useCuentasIngreso() {
    const api = useApi()

    /** `GET /libro/cuentas-ingreso`: la de siempre, las fijas y los totales de la empresa. */
    function resumen(empresaId: number): Promise<Resultado<ResumenCuentasIngreso>> {
        return resolver(api.GET('/api/v1/libro/cuentas-ingreso', { params: { query: { empresa_id: empresaId } } }))
    }

    function planes(empresaId: number, filtros: FiltrosCuentasIngreso = {}, cursor?: string): Promise<Resultado<Pagina<PlanCuentaIngreso>>> {
        return resolver(api.GET('/api/v1/libro/cuentas-ingreso/planes', { params: { query: { limit: 50, ...filtros, empresa_id: empresaId, cursor } } }))
    }

    function conceptos(empresaId: number, filtros: FiltrosCuentasIngreso = {}, cursor?: string): Promise<Resultado<Pagina<ConceptoCuentaIngreso>>> {
        return resolver(api.GET('/api/v1/libro/cuentas-ingreso/conceptos', { params: { query: { limit: 50, ...filtros, empresa_id: empresaId, cursor } } }))
    }

    function adicionales(empresaId: number, filtros: FiltrosCuentasIngreso = {}, cursor?: string): Promise<Resultado<Pagina<AdicionalCuentaIngreso>>> {
        return resolver(api.GET('/api/v1/libro/cuentas-ingreso/adicionales', { params: { query: { limit: 50, ...filtros, empresa_id: empresaId, cursor } } }))
    }

    /** `GET /libro/cuentas-ingreso/cuentas`: el selector, solo las permitidas (comunes y de la empresa). */
    function cuentas(empresaId: number, q?: string): Promise<Resultado<CuentaIngreso[]>> {
        return resolver(api.GET('/api/v1/libro/cuentas-ingreso/cuentas', { params: { query: { empresa_id: empresaId, q: q || undefined } } }))
    }

    /** `POST /libro/cuentas-ingreso/defecto/:clave`: cambia la de siempre (`cuenta_id` null = la de fábrica). */
    function cambiarDefecto(clave: DefectoCuentaIngreso['clave'], datos: DatosCuentaDefecto, claveIdempotencia: string): Promise<Resultado<CuentasIngresoAsignadas>> {
        return resolver(api.POST('/api/v1/libro/cuentas-ingreso/defecto/{clave}', {
            params: { path: { clave }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /** `POST /libro/cuentas-ingreso/asignar`: uno o varios a la vez, todo o nada (`cuenta_id` null = la de siempre). */
    function asignar(datos: DatosAsignarCuentas, claveIdempotencia: string): Promise<Resultado<CuentasIngresoAsignadas>> {
        return resolver(api.POST('/api/v1/libro/cuentas-ingreso/asignar', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    return { resumen, planes, conceptos, adicionales, cuentas, cambiarDefecto, asignar }
}
