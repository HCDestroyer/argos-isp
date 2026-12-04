import type { Schema, paths } from '@argosisp/contracts'

/**
 * Puntos de acceso: puertos PON y antenas lado a lado (`contratos/antenas.md`, A1). Una sola lista
 * para los dos tipos (`GET /puntos-acceso`), el alta y la edición de antenas (`/antenas`) y «Mover a
 * otro router» con su movimiento (job con historial). Se ven con `red_acceso.ver`.
 */
export type PuntoAcceso = Schema<'PuntoAcceso'>
export type DatosAntena = Schema<'DatosAntena'>
export type TipoAntena = DatosAntena['tipo_antena']
export type MovimientoPuntoAcceso = Schema<'MovimientoPuntoAcceso'>
export type TramoRouterPunto = Schema<'TramoRouterPunto'>
export type DestinosPuntoAcceso = Schema<'DestinosPuntoAcceso'>
export type MovimientoPuntoAccesoResumen = Schema<'MovimientoPuntoAccesoResumen'>
export type EstadoMovimientoPunto = MovimientoPuntoAccesoResumen['estado']
export type FiltrosPuntosAcceso = Omit<NonNullable<paths['/api/v1/puntos-acceso']['get']['parameters']['query']>, 'cursor'>
export type NuevaAntena = paths['/api/v1/antenas']['post']['requestBody']['content']['application/json']
export type CambiosAntena = paths['/api/v1/antenas/{id}']['put']['requestBody']['content']['application/json']
export type DatosMoverPunto = paths['/api/v1/puntos-acceso/{id}/mover-router']['post']['requestBody']['content']['application/json']

export function usePuntosAcceso() {
    const api = useApi()

    /** `GET /puntos-acceso` (`red_acceso.ver`), por cursor. */
    function listar(filtros: FiltrosPuntosAcceso = {}, cursor?: string): Promise<Resultado<Pagina<PuntoAcceso>>> {
        return resolver(api.GET('/api/v1/puntos-acceso', { params: { query: { limit: 200, ...filtros, ...(cursor ? { cursor } : {}) } } }))
    }

    function ver(id: number): Promise<Resultado<PuntoAcceso>> {
        return resolver(api.GET('/api/v1/puntos-acceso/{id}', { params: { path: { id } } }))
    }

    /** `GET /puntos-acceso/:id/historial`: tramos por router, el más reciente primero. */
    function historial(id: number): Promise<Resultado<TramoRouterPunto[]>> {
        return resolver(api.GET('/api/v1/puntos-acceso/{id}/historial', { params: { path: { id } } }))
    }

    /** `GET /puntos-acceso/:id/movimientos` (`red_acceso.ver`): los movimientos del punto, el más reciente primero. */
    function movimientos(id: number, estado?: EstadoMovimientoPunto, cursor?: string): Promise<Resultado<Pagina<MovimientoPuntoAccesoResumen>>> {
        return resolver(api.GET('/api/v1/puntos-acceso/{id}/movimientos', { params: { path: { id }, query: { limit: 50, ...(estado ? { estado } : {}), ...(cursor ? { cursor } : {}) } } }))
    }

    /** `GET /puntos-acceso/:id/destinos` (`red_acceso.ver`): routers posibles con su contacto y sus IP libres. */
    function destinos(id: number): Promise<Resultado<DestinosPuntoAcceso>> {
        return resolver(api.GET('/api/v1/puntos-acceso/{id}/destinos', { params: { path: { id } } }))
    }

    /** `POST /antenas` (`antenas.crear`): 409 `punto_duplicado` en el nombre, `red_de_otro_punto` en el rango. */
    function crearAntena(datos: NuevaAntena): Promise<Resultado<PuntoAcceso>> {
        return resolver(api.POST('/api/v1/antenas', { body: datos }))
    }

    /** `PUT /antenas/:id` (`antenas.editar`) con `version`; el router se cambia con «Mover a otro router». */
    function editarAntena(id: number, cambios: CambiosAntena): Promise<Resultado<PuntoAcceso>> {
        return resolver(api.PUT('/api/v1/antenas/{id}', { params: { path: { id } }, body: cambios }))
    }

    /** `POST /antenas/:id/desactivar` (`antenas.desactivar`): deja de ofrecerse a servicios nuevos. */
    function desactivarAntena(id: number, version: number): Promise<Resultado<PuntoAcceso>> {
        return resolver(api.POST('/api/v1/antenas/{id}/desactivar', { params: { path: { id } }, body: { version } }))
    }

    function activarAntena(id: number, version: number): Promise<Resultado<PuntoAcceso>> {
        return resolver(api.POST('/api/v1/antenas/{id}/activar', { params: { path: { id } }, body: { version } }))
    }

    /** `DELETE /antenas/:id` (`antenas.eliminar`): solo sin historial (422 `punto_con_historial`). */
    function eliminarAntena(id: number): Promise<Resultado<null>> {
        return resolverSinCuerpo(api.DELETE('/api/v1/antenas/{id}', { params: { path: { id } } }))
    }

    /**
     * `POST /puntos-acceso/:id/mover-router` (`puntos_acceso.mover_router`): 202 con el movimiento en
     * curso; 422 `rango_insuficiente` o `red_en_uso` sin cambiar nada; 409 `movimiento_en_curso`.
     */
    function moverRouter(id: number, datos: DatosMoverPunto, clave: string): Promise<Resultado<MovimientoPuntoAcceso>> {
        return resolver(api.POST('/api/v1/puntos-acceso/{id}/mover-router', { params: { path: { id }, header: { 'Idempotency-Key': clave } }, body: datos }))
    }

    /** `GET /puntos-acceso/movimientos/:id`: lo que lee la isla («Moviendo 37 de 120 clientes»). */
    function movimiento(id: number): Promise<Resultado<MovimientoPuntoAcceso>> {
        return resolver(api.GET('/api/v1/puntos-acceso/movimientos/{id}', { params: { path: { id } } }))
    }

    /** `POST /puntos-acceso/movimientos/:id/reintentar`: vuelve a pendiente lo fallido. */
    function reintentarMovimiento(id: number): Promise<Resultado<MovimientoPuntoAcceso>> {
        return resolver(api.POST('/api/v1/puntos-acceso/movimientos/{id}/reintentar', { params: { path: { id } } }))
    }

    /** `POST /puntos-acceso/:id/fijar-clave` (`puntos_acceso.fijar_clave`): la guarda cifrada o la borra (null). */
    function fijarClave(id: number, version: number, clave: string | null): Promise<Resultado<PuntoAcceso>> {
        return resolver(api.POST('/api/v1/puntos-acceso/{id}/fijar-clave', { params: { path: { id } }, body: { version, clave } }))
    }

    /** `POST /puntos-acceso/:id/ver-clave` (`puntos_acceso.ver_clave`): la clave en claro; cada lectura queda auditada. */
    function verClave(id: number): Promise<Resultado<Schema<'ClavePuntoAcceso'>>> {
        return resolver(api.POST('/api/v1/puntos-acceso/{id}/ver-clave', { params: { path: { id } } }))
    }

    return { fijarClave, verClave, listar, ver, historial, movimientos, destinos, crearAntena, editarAntena, desactivarAntena, activarAntena, eliminarAntena, moverRouter, movimiento, reintentarMovimiento }
}

/**
 * La isla sigue un movimiento en el servidor («Moviendo Sector Norte 5G a MK Sur · 37 de 120
 * clientes») en cualquier pantalla, con «Ver» al resumen del movimiento.
 */
export function seguirMovimientoIsla(movimientoId: number, punto: string, router: string | null, alTerminar?: (movimiento: MovimientoPuntoAcceso) => void): void {
    seguirProcesoIsla<MovimientoPuntoAcceso>({
        texto: `${textoIslaMovimiento(punto, router)} ·`,
        unidad: 'clientes',
        leer: () => usePuntosAcceso().movimiento(movimientoId),
        avance: m => ({ hechos: m.movidos + m.fallidos, total: m.total, terminado: m.estado !== 'en_curso' }),
        resultado: m => (m.fallidos
            ? `${punto}: ${formatearEntero(m.movidos)} movidos y ${formatearEntero(m.fallidos)} sin mover`
            : `Listo · ${punto}: ${formatearEntero(m.movidos)} clientes movidos`),
        ver: { etiqueta: 'Ver', to: `/red/acceso/movimientos/${movimientoId}` },
        alTerminar,
    })
}
