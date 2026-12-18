import type { Schema, paths } from '@argosisp/contracts'

export type GestionEquipo = Schema<'GestionEquipo'>
export type EstadoEquipoVivo = Schema<'EstadoEquipo'>
export type DiagnosticoEquipo = Schema<'DiagnosticoTr069'>
export type DiagnosticoAntena = Schema<'DiagnosticoInalambrico'>
export type RedWifiEquipo = Schema<'RedWifi'>
export type HostEquipo = Schema<'HostEquipo'>
export type AccionEquipoTr069 = Schema<'AccionEquipo'>
export type WifiEquipoCambiado = Schema<'WifiEquipoCambiado'>
export type DatosWifiEquipo = paths['/api/v1/servicios/{id}/equipo/wifi']['post']['requestBody']['content']['application/json']
export type AprovisionamientoAceptado = Schema<'AprovisionamientoAceptado'>
export type Aprovisionamiento = Schema<'Aprovisionamiento'>
export type DatosAprovisionar = paths['/api/v1/servicios/{id}/aprovisionar']['post']['requestBody']['content']['application/json']
export type ReaprovisionarEquipo = Schema<'ReaprovisionarEquipo'>
export type DesaprovisionarEquipo = Schema<'DesaprovisionarEquipo'>
export type DatosReaprovisionar = paths['/api/v1/servicios/{id}/equipo/reaprovisionar']['post']['requestBody']['content']['application/json']
export type SenalEquipo = NonNullable<DiagnosticoEquipo['senal']>
export type DatosClaveWebEquipo = paths['/api/v1/servicios/{id}/equipo/clave-web']['post']['requestBody']['content']['application/json']

/**
 * El equipo del cliente gestionado por SmartOLT y el ACS (ficha del servicio › Equipo): qué cuenta y
 * qué OLT usa (`GET /servicios/:id/equipo/gestion`, solo lee Argos) y su estado en vivo
 * (`GET /servicios/:id/equipo`, lee SmartOLT y el ACS). Los dos con `servicios.ver_equipo`.
 */
export function useEquipoGestionado() {
    const api = useApi()

    function gestion(servicioId: number): Promise<Resultado<GestionEquipo>> {
        return resolver(api.GET('/api/v1/servicios/{id}/equipo/gestion', { params: { path: { id: servicioId } } }))
    }

    function estado(servicioId: number): Promise<Resultado<EstadoEquipoVivo>> {
        return resolver(api.GET('/api/v1/servicios/{id}/equipo', { params: { path: { id: servicioId } } }))
    }

    /**
     * Tarjeta «Equipo» (tableros `Pend1203Equipo*`, `contratos/equipos-olt-acs.md` §10): fuente, ONU,
     * Wi-Fi por banda, problemas y últimas 24 h (`GET …/equipo/tr069`, `servicios.ver_equipo`). Con
     * `vivo`, SmartOLT lee el Wi-Fi ahora (una por ONU cada 60 s).
     */
    function diagnostico(servicioId: number, vivo = false): Promise<Resultado<DiagnosticoEquipo>> {
        return resolver(api.GET('/api/v1/servicios/{id}/equipo/tr069', { params: { path: { id: servicioId }, query: vivo ? { vivo: true } : {} } }))
    }

    /**
     * Señal de la antena del cliente (`GET …/equipo/inalambrico`, `servicios.ver_equipo`, §10.14). Hoy
     * sin fuente de lectura: niveles en null con el aviso. Sin equipo inalámbrico, 409 `equipo_sin_gestion`.
     */
    function inalambrico(servicioId: number): Promise<Resultado<DiagnosticoAntena>> {
        return resolver(api.GET('/api/v1/servicios/{id}/equipo/inalambrico', { params: { path: { id: servicioId } } }))
    }

    /** `GET …/equipo/hosts` (`servicios.ver_equipo`): equipos conectados, a pedido. */
    function hosts(servicioId: number): Promise<Resultado<{ data: HostEquipo[] }>> {
        return resolver(api.GET('/api/v1/servicios/{id}/equipo/hosts', { params: { path: { id: servicioId } } }))
    }

    /** `POST …/equipo/wifi` (`servicios.cambiar_wifi_equipo`): 422 en el campo; 429 con la hora en que se puede. */
    function cambiarWifi(servicioId: number, datos: DatosWifiEquipo, clave: string): Promise<Resultado<WifiEquipoCambiado>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipo/wifi', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': clave } }, body: datos }))
    }

    /** `POST …/equipo/reiniciar` (`servicios.reiniciar_equipo`): por la OLT, sin TR-069. */
    function reiniciar(servicioId: number, clave: string): Promise<Resultado<AccionEquipoTr069>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipo/reiniciar', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': clave } } }))
    }

    /** `POST …/equipo/reaplicar` (`servicios.reaplicar_equipo`): «Volver a aplicar configuración». */
    function reaplicar(servicioId: number, clave: string): Promise<Resultado<AccionEquipoTr069>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipo/reaplicar', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': clave } } }))
    }

    /** `POST …/equipo/restaurar` (`servicios.restaurar_equipo`): borra la configuración de la ONU; nivel 3 con motivo. */
    function restaurar(servicioId: number, motivo: string, clave: string): Promise<Resultado<AccionEquipoTr069>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipo/restaurar', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': clave } }, body: { confirmar: true, motivo } }))
    }

    /** `POST …/equipo/clave-web` (`servicios.cambiar_clave_onu`, solo admin y técnico): Argos no la guarda. */
    function cambiarClaveWeb(servicioId: number, datos: DatosClaveWebEquipo, clave: string): Promise<Resultado<{ cambiado: boolean }>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipo/clave-web', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': clave } }, body: datos }))
    }

    /**
     * `POST /servicios/:id/aprovisionar` (`servicios.aprovisionar`): 202 en proceso; el worker autoriza
     * la ONU, aplica el Wi-Fi inicial, asigna IP, hace el comodato y activa. Solo un servicio pendiente
     * de instalación (409 `servicio_no_pendiente`).
     */
    function aprovisionar(servicioId: number, datos: DatosAprovisionar, clave: string): Promise<Resultado<AprovisionamientoAceptado>> {
        return resolver(api.POST('/api/v1/servicios/{id}/aprovisionar', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': clave } }, body: datos }))
    }

    /** `GET /aprovisionamientos/:id` (`servicios.aprovisionar`): estado y pasos. */
    function aprovisionamiento(id: number): Promise<Resultado<Aprovisionamiento>> {
        return resolver(api.GET('/api/v1/aprovisionamientos/{id}', { params: { path: { id } } }))
    }

    /**
     * `POST /aprovisionamientos/:id/reintentar-iptv` (`servicios.aprovisionar`, N-A6): vuelve a dar de
     * alta la TV en Nodo cuando el paso `iptv` falló (`nodo_no_disponible`); 202 con el aprovisionamiento.
     */
    function reintentarIptv(id: number, clave: string): Promise<Resultado<AprovisionamientoAceptado>> {
        return resolver(api.POST('/api/v1/aprovisionamientos/{id}/reintentar-iptv', { params: { path: { id }, header: { 'Idempotency-Key': clave } }, body: {} }))
    }

    /**
     * `POST …/equipo/reaprovisionar` (`servicios.reaprovisionar_equipo`): cambiar la ONU (con `serie`)
     * o repetir la autorización. 409 `equipo_ya_autorizado` con la misma serie (usar «Volver a aplicar»),
     * `equipo_no_encontrado`, `equipo_en_uso`, `perfil_sin_mapear`; 422 en `serie` u `onu_sin_capacidad`.
     */
    function reaprovisionar(servicioId: number, datos: DatosReaprovisionar, clave: string): Promise<Resultado<ReaprovisionarEquipo>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipo/reaprovisionar', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': clave } }, body: datos }))
    }

    /** `POST …/equipo/desaprovisionar` (`servicios.desaprovisionar_equipo`): quita la ONU de SmartOLT; nivel 2 con motivo. */
    function desaprovisionar(servicioId: number, motivo: string, clave: string): Promise<Resultado<DesaprovisionarEquipo>> {
        return resolver(api.POST('/api/v1/servicios/{id}/equipo/desaprovisionar', { params: { path: { id: servicioId }, header: { 'Idempotency-Key': clave } }, body: { confirmar: true, motivo } }))
    }

    return { aprovisionar, aprovisionamiento, reintentarIptv, reaprovisionar, desaprovisionar, gestion, estado, diagnostico, inalambrico, hosts, cambiarWifi, reiniciar, reaplicar, restaurar, cambiarClaveWeb }
}
