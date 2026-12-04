import type { ConsumidorEventos, EventoEntrante } from '#shared/eventos_bus'
import { contextoSistema } from '#shared/contexto'
import SeguirComodatoEquipoCliente from '#integraciones/equipos/actions/seguir_comodato_equipo_cliente'

export const GRUPO_EQUIPOS_CLIENTE = 'equipos_cliente'

const aId = (v: unknown): number | null => {
    const n = Number.parseInt(String(v ?? ''), 10)
    return Number.isSafeInteger(n) && n > 0 ? n : null
}

/**
 * Consumidor del grupo `equipos_cliente` (`node ace equipos:worker`; contrato `equipos-olt-acs.md` §10.15):
 * con `inventario.equipo_cambiado` y `inventario.comodato_asignado` llama a
 * `equipos_cliente.seguir_comodato` (idempotente: un evento repetido no cambia nada).
 */
export class ConsumidorEquiposCliente implements ConsumidorEventos {
    readonly nombre = 'equipos_cliente'

    acepta(evento: string): boolean {
        return evento === 'inventario.equipo_cambiado' || evento === 'inventario.comodato_asignado'
    }

    async procesar(evento: EventoEntrante): Promise<void> {
        if (!this.acepta(evento.evento)) return
        const p = (evento.payload ?? {}) as Record<string, unknown>
        const servicioId = aId(p.servicio_id)
        const cambio = evento.evento === 'inventario.equipo_cambiado'
        const unidadId = cambio
            ? aId((p.entra as Record<string, unknown> | undefined)?.unidad_id)
            : aId(p.unidad_id)
        if (!servicioId || !unidadId) return
        await new SeguirComodatoEquipoCliente().execute(
            {
                evento: evento.evento as 'inventario.equipo_cambiado' | 'inventario.comodato_asignado',
                servicio_id: servicioId,
                unidad_id: unidadId,
                sale_unidad_id: cambio
                    ? aId((p.sale as Record<string, unknown> | undefined)?.unidad_id)
                    : null,
            },
            contextoSistema('worker', evento.requestId || `outbox-${evento.id}`),
        )
    }
}
