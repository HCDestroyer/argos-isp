import type { ConsumidorEventos, EventoEntrante } from '#shared/eventos_bus'
import { contextoSistema } from '#shared/contexto'
import { servicioParaCorte } from '#integraciones/equipos/cortes_manuales'
import SeguirCorteServicio from '#integraciones/equipos/actions/seguir_corte_servicio'
import db from '@adonisjs/lucid/services/db'

export const GRUPO_CORTES_MANUALES = 'cortes_manuales'

/**
 * Consumidor del grupo `cortes_manuales` (`node ace iris:worker`, lote T3a): con cada
 * `servicio.estado_cambiado` de un servicio con el componente `cable` llama a
 * `cortes_manuales.seguir_servicio`, que mira el estado actual del servicio (idempotente: un evento
 * repetido o atrasado no crea otra solicitud). Los servicios sin cable se descartan sin acción. Las
 * reactivaciones viajan por evento, nunca esperan a un cron (regla 3).
 */
export class ConsumidorCortesManuales implements ConsumidorEventos {
    readonly nombre = 'cortes_manuales'

    acepta(evento: string): boolean {
        return evento === 'servicio.estado_cambiado'
    }

    async procesar(evento: EventoEntrante): Promise<void> {
        if (!this.acepta(evento.evento)) return
        const servicioId = Number(evento.payload?.servicio_id)
        if (!Number.isSafeInteger(servicioId) || servicioId <= 0) return
        const servicio = await servicioParaCorte(db.connection(), servicioId)
        if (!servicio?.cable) return
        await new SeguirCorteServicio().execute(
            { servicio_id: servicioId, origen: 'estado_cambiado' },
            contextoSistema('worker', evento.requestId || `outbox-${evento.id}`),
        )
    }
}
