import { DomainAction, type Transaccion } from '#shared/domain_action'
import { accionOnuDelServicio, type SalidaAccionEquipo } from '#integraciones/equipos/tr069'

/**
 * `servicios.reaplicar_equipo` (`POST /servicios/:id/equipo/reaplicar`, panel; contrato §10.5, Q5):
 * «Volver a aplicar configuración». Pide a SmartOLT que vuelva a aplicar su configuración en la ONU
 * (`POST /api/onu/resync_config/{id}`, por la OLT). El panel lo destaca cuando el diagnóstico trae el
 * problema `resync_fallido`. Solo ONU de una instancia operativa (`409 equipo_sin_gestion`). Admin,
 * soporte y técnico. Emite `equipo.accion_realizada` (`reaplicar`).
 */
export default class ReaplicarEquipo extends DomainAction<{ servicio_id: number }, SalidaAccionEquipo> {
    readonly nombre = 'servicios.reaplicar_equipo'

    protected async handle(input: { servicio_id: number }, t: Transaccion): Promise<SalidaAccionEquipo> {
        return accionOnuDelServicio(t, input.servicio_id, 'reaplicar')
    }
}
