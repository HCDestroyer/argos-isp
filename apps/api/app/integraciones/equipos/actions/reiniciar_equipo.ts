import { DomainAction, type Transaccion } from '#shared/domain_action'
import { accionOnuDelServicio, type SalidaAccionEquipo } from '#integraciones/equipos/tr069'

/**
 * `servicios.reiniciar_equipo` (`POST /servicios/:id/equipo/reiniciar`, panel; contrato §10.5).
 *
 * Reinicia la ONU por SmartOLT (`POST /api/onu/reboot/{id}`: la OLT manda el reinicio; no necesita
 * TR-069). Solo ONU de una instancia operativa: si no, `409 equipo_sin_gestion`. Si SmartOLT la pone en
 * cola detrás de otras acciones de la ONU, `encolada: true`. Emite `equipo.accion_realizada`.
 */
export default class ReiniciarEquipo extends DomainAction<{ servicio_id: number }, SalidaAccionEquipo> {
    readonly nombre = 'servicios.reiniciar_equipo'

    protected async handle(input: { servicio_id: number }, t: Transaccion): Promise<SalidaAccionEquipo> {
        return accionOnuDelServicio(t, input.servicio_id, 'reiniciar')
    }
}
