import type { ConsumidorEventos, EventoEntrante } from '#shared/eventos_bus'
import { contextoSistema } from '#shared/contexto'
import { servicioParaCorte } from '#integraciones/equipos/cortes_manuales'
import SeguirCatvServicio from '#integraciones/equipos/actions/seguir_catv_servicio'
import db from '@adonisjs/lucid/services/db'

export const GRUPO_CATV = 'catv'

/**
 * Consumidor del grupo `catv` (`node ace equipos:worker`, lotes T3b y T3c): con cada
 * `servicio.estado_cambiado` de un servicio con el componente `cable` llama a `catv.seguir_servicio`,
 * idempotente por el id del outbox (el mismo evento nunca crea dos órdenes). Internet e IPTV se descartan
 * sin acción. La reactivación viaja por este evento, nunca espera al cron (regla 3).
 */
export class ConsumidorCatv implements ConsumidorEventos {
    readonly nombre = 'catv'

    acepta(evento: string): boolean {
        return evento === 'servicio.estado_cambiado'
    }

    async procesar(evento: EventoEntrante): Promise<void> {
        if (!this.acepta(evento.evento)) return
        const servicioId = Number(evento.payload?.servicio_id)
        if (!Number.isSafeInteger(servicioId) || servicioId <= 0) return
        const servicio = await servicioParaCorte(db.connection(), servicioId)
        if (!servicio?.cable) return
        const outboxId = Number(evento.id)
        await new SeguirCatvServicio().execute(
            {
                servicio_id: servicioId,
                origen_outbox_id: Number.isSafeInteger(outboxId) && outboxId > 0 ? outboxId : null,
                origen: 'estado_cambiado',
            },
            contextoSistema('worker', evento.requestId || `outbox-${evento.id}`),
        )
    }
}
