import { DomainAction, type Transaccion } from '#shared/domain_action'
import { accionOnuDelServicio, type SalidaAccionEquipo } from '#integraciones/equipos/tr069'

/**
 * `servicios.resincronizar_equipo` (`POST /servicios/:id/equipo/resincronizar`, panel; contrato §10.5):
 * «Volver a aplicar configuración». Pide a SmartOLT que vuelva a aplicar su configuración en la ONU
 * (`POST /api/onu/resync_config/{id}`, por la OLT). El panel lo ofrece cuando el diagnóstico trae el
 * problema `resync_fallido`. Solo ONU de una instancia operativa (`409 equipo_sin_gestion`). Emite
 * `equipo.accion_realizada`.
 */
export default class ResincronizarEquipo extends DomainAction<{ servicio_id: number }, SalidaAccionEquipo> {
    readonly nombre = 'servicios.resincronizar_equipo'

    protected async handle(input: { servicio_id: number }, t: Transaccion): Promise<SalidaAccionEquipo> {
        return accionOnuDelServicio(t, input.servicio_id, 'resincronizar')
    }
}
