import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ReglaNegocio, ValidacionFallida } from '#shared/errores'
import { accionOnuDelServicio, type SalidaAccionEquipo } from '#integraciones/equipos/tr069'

export interface EntradaRestaurarEquipo {
    servicio_id: number
    confirmar: boolean
    /** por qué se restaura (PM, 3 dic 2026, Q8: nivel 3 con motivo) */
    motivo: string
}

/**
 * `servicios.restaurar_equipo` (`POST /servicios/:id/equipo/restaurar`, panel; contrato §10.5, Q6/Q8).
 *
 * Restaura la ONU a valores de fábrica por SmartOLT (`POST /api/onu/restore_factory_defaults/{id}`, por
 * la OLT). Borra lo configurado **dentro** de la ONU (Wi-Fi, WAN puesto a mano); SmartOLT vuelve a
 * poner lo suyo al resincronizar. Solo admin y técnico. Exige `confirmar: true` (`422
 * confirmacion_requerida`) y `motivo` (queda en `audit.acciones`). Olvida el último estado TR-069
 * leído. Emite `equipo.accion_realizada`.
 */
export default class RestaurarEquipo extends DomainAction<EntradaRestaurarEquipo, SalidaAccionEquipo> {
    readonly nombre = 'servicios.restaurar_equipo'

    protected async handle(input: EntradaRestaurarEquipo, t: Transaccion): Promise<SalidaAccionEquipo> {
        if (input.confirmar !== true) {
            throw new ReglaNegocio(
                'Restaurar de fábrica borra la configuración de la ONU: manda `confirmar: true`',
                'confirmacion_requerida',
            )
        }
        const motivo = (input.motivo ?? '').trim()
        if (motivo.length < 3) {
            throw new ValidacionFallida([
                { field: 'motivo', rule: 'requerido', message: 'Escribe por qué se restaura de fábrica' },
            ])
        }
        return accionOnuDelServicio(t, input.servicio_id, 'restaurar')
    }
}
