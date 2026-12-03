import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ReglaNegocio } from '#shared/errores'
import { accionOnuDelServicio, type SalidaAccionEquipo } from '#integraciones/equipos/tr069'

/**
 * `servicios.restaurar_equipo` (`POST /servicios/:id/equipo/restaurar`, panel; contrato §10.5).
 *
 * Restaura la ONU a valores de fábrica por SmartOLT (`POST /api/onu/restore_factory_defaults/{id}`, por
 * la OLT). Borra lo configurado **dentro** de la ONU (Wi-Fi, WAN puesto a mano); SmartOLT vuelve a
 * poner lo suyo al resincronizar. Exige `confirmar: true` (`422 confirmacion_requerida`). Olvida el
 * último estado TR-069 leído. Emite `equipo.accion_realizada`.
 */
export default class RestaurarEquipo extends DomainAction<
    { servicio_id: number; confirmar: boolean },
    SalidaAccionEquipo
> {
    readonly nombre = 'servicios.restaurar_equipo'

    protected async handle(
        input: { servicio_id: number; confirmar: boolean },
        t: Transaccion,
    ): Promise<SalidaAccionEquipo> {
        if (input.confirmar !== true) {
            throw new ReglaNegocio(
                'Restaurar de fábrica borra la configuración de la ONU: manda `confirmar: true`',
                'confirmacion_requerida',
            )
        }
        return accionOnuDelServicio(t, input.servicio_id, 'restaurar')
    }
}
