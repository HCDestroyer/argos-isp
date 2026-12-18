import type { Schema, paths } from '@argosisp/contracts'

export type Caja = Schema<'Caja'>
export type TurnoCaja = Schema<'CajaTurno'>
export type ResumenTurnoCaja = Schema<'ResumenTurnoCaja'>
export type AperturaCaja = Schema<'AperturaCaja'>
export type DatosApertura = paths['/api/v1/cajas/{id}/abrir']['post']['requestBody']['content']['application/json']
export type MotivoApertura = NonNullable<DatosApertura['motivo']>
export type DatosCierre = paths['/api/v1/cajas/{id}/cerrar']['post']['requestBody']['content']['application/json']
export type DatosDeposito = paths['/api/v1/cajas/{id}/depositar']['post']['requestBody']['content']['application/json']
export type DatosNuevaCaja = paths['/api/v1/cajas']['post']['requestBody']['content']['application/json']
export type DatosEditarCaja = paths['/api/v1/cajas/{id}']['put']['requestBody']['content']['application/json']

/** Cajas y sus turnos: abrir contando (con motivo si no cuadra), cerrar con arqueo (contado y motivo). */
export function useCajas() {
    const api = useApi()

    function listar(): Promise<Resultado<Caja[]>> {
        return resolver(api.GET('/api/v1/cajas'))
    }

    function turnos(cajaId: number, cursor?: string): Promise<Resultado<Pagina<TurnoCaja>>> {
        const query: { limit: number, cursor?: string } = { limit: 20 }
        if (cursor) {
            query.cursor = cursor
        }
        return resolver(api.GET('/api/v1/cajas/{id}/turnos', { params: { path: { id: cajaId }, query } }))
    }

    /**
     * `GET /cajas/:id/apertura` (`cajas.abrir`): lo que debe haber al abrir (lo que dejó el turno
     * anterior o el fondo fijo), si la caja ya está abierta (quién y desde cuándo) y los motivos de
     * una diferencia al abrir.
     */
    function apertura(cajaId: number): Promise<Resultado<AperturaCaja>> {
        return resolver(api.GET('/api/v1/cajas/{id}/apertura', { params: { path: { id: cajaId } } }))
    }

    /**
     * `POST /cajas/:id/abrir` (`cajas.abrir`): lo contado por billete y moneda (`denominaciones`,
     * con `fondo_inicial` = su suma) y, si no es lo que debía haber, `motivo` y `nota` (422
     * `motivo_apertura_requerido`). 409 `turno_abierto` con quién la abrió y cuándo.
     */
    function abrir(cajaId: number, datos: DatosApertura, claveIdempotencia: string): Promise<Resultado<TurnoCaja>> {
        return resolver(api.POST('/api/v1/cajas/{id}/abrir', {
            params: { path: { id: cajaId }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /**
     * `POST /cajas/:id/cerrar` (`cajas.cerrar`): la API calcula el esperado y la diferencia;
     * el motivo es obligatorio si contado ≠ esperado.
     */
    function cerrar(cajaId: number, datos: DatosCierre, claveIdempotencia: string): Promise<Resultado<TurnoCaja>> {
        return resolver(api.POST('/api/v1/cajas/{id}/cerrar', {
            params: { path: { id: cajaId }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /**
     * `POST /cajas` (`cajas.crear`): la caja y su subcuenta 1.1.01.NN en la empresa elegida, de
     * cobros o caja chica (`tipo`), con o sin factura (`fiscal`, B11), su fondo propio (o el de la
     * empresa) y quiénes la usan. 409 `caja_duplicada`; la caja chica sin encargado, 422.
     */
    function crear(datos: DatosNuevaCaja, claveIdempotencia: string): Promise<Resultado<Caja>> {
        return resolver(api.POST('/api/v1/cajas', {
            params: { header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /**
     * `POST /cajas/:id/depositar` (`cajas.depositar`): el efectivo del turno abierto va a fondos en
     * tránsito (1.1.11) con su boleta y baja el esperado del cierre. 422 `deposito_excede_efectivo`,
     * 409 `deposito_duplicado` (boleta repetida) y `sin_turno_abierto`.
     */
    function depositar(cajaId: number, datos: DatosDeposito, claveIdempotencia: string): Promise<Resultado<Deposito>> {
        return resolver(api.POST('/api/v1/cajas/{id}/depositar', {
            params: { path: { id: cajaId }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: datos,
        }))
    }

    /**
     * `GET /cajas/turno-actual/resumen` (`cajas.ver`): fondo, cobros por método, retiros e ingresos
     * y lo que debe haber, con la misma regla del cierre. Sin `cajaId`, la caja del usuario. 404
     * `sin_turno_abierto` si no hay turno abierto.
     */
    function resumen(cajaId?: number): Promise<Resultado<ResumenTurnoCaja>> {
        return resolver(api.GET('/api/v1/cajas/turno-actual/resumen', { params: { query: cajaId ? { caja_id: cajaId } : {} } }))
    }

    /**
     * `PUT /cajas/:id` (`cajas.editar`, B11): con o sin factura (`fiscal`), quiénes la ven y usan
     * (`usuarios`, [] = todos los del ACL) y su cajero o encargado. Solo lo que cambia, con la
     * `version` (409 `conflicto_version`); con un turno abierto no cambia «con o sin factura» (409
     * `caja_turno_abierto`, A3).
     */
    function editar(cajaId: number, cambios: DatosEditarCaja, claveIdempotencia: string): Promise<Resultado<Caja>> {
        return resolver(api.PUT('/api/v1/cajas/{id}', {
            params: { path: { id: cajaId }, header: { 'Idempotency-Key': claveIdempotencia } },
            body: cambios,
        }))
    }

    return { listar, turnos, apertura, abrir, cerrar, crear, editar, depositar, resumen }
}
