import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Problema } from '#shared/errores'
import { verServicio } from '#core/consultas/servicios'
import EditarServicio from '#core/actions/editar_servicio'

export interface EntradaMoverServicioPunto {
    movimiento_id: number
    servicio_id: number
}

/**
 * Un servicio de un movimiento de punto de acceso (`contratos/antenas.md` §8): lo pasa al router nuevo
 * con `servicios.editar` anidada (su diff de `router` e `ips`, `servicio.config_cambiada` y
 * `asignacion.cambiada`; `routeros` limpia el router anterior y escribe el nuevo, `coa` desconecta) y
 * anota el resultado en el movimiento, en la misma transacción. Idempotente: un servicio ya `movido`, o
 * que ya está en el router nuevo, no se edita otra vez. Un error de negocio (p. ej. el router nuevo tiene
 * varios servidores PPPoE y hay que elegir) lo deja `fallido` con el motivo; no detiene el job.
 */
export default class MoverServicioPuntoAcceso extends DomainAction<
    EntradaMoverServicioPunto,
    { resultado: 'movido' | 'fallido'; motivo: string | null }
> {
    readonly nombre = 'puntos_acceso.mover_servicio'

    protected async handle(input: EntradaMoverServicioPunto, t: Transaccion) {
        t.fijarEntidad('servicio', input.servicio_id)
        const fila = (await t.trx
            .from('network.puntos_acceso_movimientos_servicios as ms')
            .join('network.puntos_acceso_movimientos as m', 'm.id', 'ms.movimiento_id')
            .where('ms.movimiento_id', input.movimiento_id)
            .where('ms.servicio_id', input.servicio_id)
            .forUpdate()
            .select('ms.resultado', 'm.a_router_id', 'm.punto_acceso_id')
            .first()) as { resultado: string; a_router_id: number; punto_acceso_id: number } | null
        if (!fila) {
            throw new Problema(404, 'no_encontrado', 'No encontrado', 'El servicio no es de ese movimiento')
        }
        if (fila.resultado === 'movido') return { resultado: 'movido' as const, motivo: null }
        const servicio = await verServicio(input.servicio_id, t.trx)
        t.fijarEmpresa(servicio.empresa_id)
        let resultado: 'movido' | 'fallido' = 'movido'
        let motivo: string | null = null
        if (servicio.estado !== 'retirado' && servicio.router_id !== Number(fila.a_router_id)) {
            try {
                await new EditarServicio().execute(
                    {
                        id: servicio.id,
                        version: servicio.version,
                        router_id: Number(fila.a_router_id),
                        punto_acceso_id: Number(fila.punto_acceso_id),
                    },
                    t.ctx,
                    { trx: t.trx },
                )
            } catch (error) {
                if (!(error instanceof Problema) || error.status >= 500) throw error
                resultado = 'fallido'
                motivo = error.detalle ?? error.titulo
            }
        }
        // la IPv4 con la que quedó en el router nuevo (null si falló)
        let ipv4Nueva: string | null = null
        if (resultado === 'movido') {
            const movido = await verServicio(input.servicio_id, t.trx)
            ipv4Nueva = movido.ipv4
        }
        await t.trx
            .from('network.puntos_acceso_movimientos_servicios')
            .where('movimiento_id', input.movimiento_id)
            .where('servicio_id', input.servicio_id)
            .update({
                resultado,
                motivo,
                ipv4_nueva: ipv4Nueva,
                intentos: t.trx.knexRawQuery('intentos + 1'),
                updated_at: t.trx.knexRawQuery('now()'),
            } as Record<string, unknown>)
        t.anotarAuditoria({ movimiento_id: input.movimiento_id, resultado, motivo })
        return { resultado, motivo }
    }
}
