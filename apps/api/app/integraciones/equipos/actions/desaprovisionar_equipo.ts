import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ReglaNegocio, ValidacionFallida } from '#shared/errores'
import * as smartolt from '#integraciones/equipos/smartolt'
import { EquipoSinGestion } from '#integraciones/equipos/equipos'
import { problemaDeSmartOlt, servicioDelEquipo } from '#integraciones/equipos/tr069'
import { comodatoDe, onuDelServicio, type ComodatoOnu } from '#integraciones/equipos/gestion_onu'

export interface EntradaDesaprovisionar {
    servicio_id: number
    confirmar: boolean
    /** obligatorio: queda en la auditoría (PM, 4 dic 2026: nivel 2 con motivo) */
    motivo: string
}

export interface SalidaDesaprovisionar {
    accion: 'desaprovisionar'
    /** SmartOLT ya no tenía la ONU (se borró en su web): Argos solo deja de apuntarla */
    ya_no_estaba: boolean
    mensaje: string | null
    comodato: ComodatoOnu | null
}

/**
 * `servicios.desaprovisionar_equipo` (`POST /servicios/:id/equipo/desaprovisionar`, panel; contrato
 * `equipos-olt-acs.md` §10.13; PM 4 dic 2026): quita la ONU del servicio de SmartOLT
 * (`POST /api/onu/delete/{id}`). **El cliente se queda sin internet** (y sin cable por esa ONU) hasta que
 * se vuelva a aprovisionar. Admin y técnico; exige `confirmar: true` y `motivo` (en `audit.acciones`).
 *
 * Argos guarda la serie y la cuenta (para «Volver a aprovisionar») y olvida el id externo y lo leído.
 * No toca el estado del servicio ni el comodato: el equipo sigue en casa del cliente. Emite
 * `equipo.accion_realizada` (`desaprovisionar`).
 */
export default class DesaprovisionarEquipo extends DomainAction<
    EntradaDesaprovisionar,
    SalidaDesaprovisionar
> {
    readonly nombre = 'servicios.desaprovisionar_equipo'

    protected async handle(input: EntradaDesaprovisionar, t: Transaccion): Promise<SalidaDesaprovisionar> {
        if (input.confirmar !== true) {
            throw new ReglaNegocio(
                'Desaprovisionar deja al cliente sin internet: manda `confirmar: true`',
                'confirmacion_requerida',
            )
        }
        if ((input.motivo ?? '').trim().length < 3) {
            throw new ValidacionFallida([
                {
                    field: 'motivo',
                    rule: 'requerido',
                    message: 'Escribe por qué se quita la ONU de SmartOLT',
                },
            ])
        }
        const servicio = await servicioDelEquipo(t, input.servicio_id)
        const { fila, instancia } = await onuDelServicio(t, {
            id: input.servicio_id,
            empresa_id: servicio.empresa_id,
        })
        if (!fila.smartolt_external_id) {
            throw new EquipoSinGestion(null, 'La ONU del servicio no está en SmartOLT')
        }
        let yaNoEstaba = false
        let mensaje: string | null = null
        try {
            const r = await smartolt.borrarOnu(instancia.config, fila.smartolt_external_id, input.servicio_id)
            mensaje = r.mensaje
        } catch (error) {
            if (!smartolt.esOnuInexistente(error)) throw problemaDeSmartOlt(error)
            yaNoEstaba = true
        }
        await t.trx.from('integraciones.equipos_servicio').where('servicio_id', input.servicio_id).update({
            smartolt_external_id: null,
            smartolt_instancia_id: instancia.id,
            smartolt_tr069: null,
            smartolt_tr069_leido_en: null,
            actualizado_en: new Date(),
        })
        await t.trx.from('integraciones.equipos_lecturas').where('servicio_id', input.servicio_id).delete()
        t.anotarAuditoria({ ya_no_estaba: yaNoEstaba, onu_external_id: fila.smartolt_external_id })
        await t.emit('equipo.accion_realizada', {
            servicio_id: input.servicio_id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            accion: 'desaprovisionar',
            fuente: 'smartolt_omci',
            encolada: false,
        })
        return {
            accion: 'desaprovisionar',
            ya_no_estaba: yaNoEstaba,
            mensaje,
            comodato: await comodatoDe(input.servicio_id, fila.serie),
        }
    }
}
