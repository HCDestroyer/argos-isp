import { exigirAccesoTotalRespaldos } from '#operacion/respaldos/alcance'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto } from '#shared/errores'
import { usuarioDelActor } from '#shared/contexto'
import { agente } from '#operacion/respaldos/agente'

/**
 * `respaldos.crear` (E1, «Respaldar ahora»): deja un pedido `solicitado` en `core.respaldos`. Lo ejecuta
 * el servicio `backup` (la API no tiene `pg_dump`): `respaldos.sincronizar` lo despacha al agente justo
 * después (la ruta lo llama) y, si no se pudo, en la siguiente vuelta del cron.
 *
 * - Antes de guardar nada pregunta al agente si responde: si no, 503 visible
 *   (`respaldos_no_configurado` o `respaldos_servicio_no_responde`) y no queda pedido colgado.
 * - Un solo respaldo manual activo a la vez en toda la instalación (índice único parcial, vale entre
 *   instancias de la API): el segundo responde 409 `respaldo_en_curso`. Si el que corre es el diario, el
 *   pedido espera (`aviso`) y empieza al terminar.
 * - Sin evento propio: `respaldo.creado` / `respaldo.fallido` salen cuando el servicio termina.
 */
export interface SalidaSolicitarRespaldo {
    id: number
}

export default class SolicitarRespaldo extends DomainAction<Record<string, never>, SalidaSolicitarRespaldo> {
    readonly nombre = 'respaldos.crear'

    protected async handle(_input: Record<string, never>, t: Transaccion): Promise<SalidaSolicitarRespaldo> {
        await exigirAccesoTotalRespaldos(t.ctx, t.trx)
        await agente.salud()
        let id: number
        try {
            id = await t.trx.transaction(async (sp) => {
                const [fila] = await sp
                    .table('core.respaldos')
                    .insert({
                        origen: 'manual',
                        estado: 'solicitado',
                        solicitado_por: usuarioDelActor(t.ctx.actor),
                    })
                    .returning('id')
                return Number((fila as { id: number }).id)
            })
        } catch (error) {
            if ((error as { constraint?: string }).constraint === 'respaldos_manual_activo') {
                throw new Conflicto(
                    'Ya hay un respaldo manual pedido o en curso; espera a que termine',
                    'respaldo_en_curso',
                    'Respaldo en curso',
                )
            }
            throw error
        }
        t.fijarEntidad('respaldo', id)
        return { id }
    }
}
