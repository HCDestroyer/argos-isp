import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado, ReglaNegocio } from '#shared/errores'
import { redParaAuditoria, verRedIpv4 } from '#network/consultas/routers'
import { MAXIMO_LISTA } from '#network/reglas_pools'
import { emitirRedesCambiadas } from '#network/conexion/tunel_corte'

export interface ResultadoEliminarRedIpv4 {
    id: number
    router_id: number
    /** filas de historial (`ipv4_asignaciones` cerradas) que se conservan sin enlace a la red */
    historial_conservado: number
}

/**
 * Elimina una red IPv4 (diseño de Redes del 17 dic 2026).
 *
 * - Con IPs asignadas vigentes (también reservas de IP): 422 `red_con_ips` con una línea por IP en
 *   `errors[]` (hasta 100) y no cambia nada. Se liberan retirando el servicio o moviéndolo de IP/red.
 * - Si un servidor PPPoE la usa como pool: 409 `red_con_servidor` (elimínalo o cámbialo primero).
 * - El historial de la red (asignaciones cerradas) se conserva con `red_id` null: la IP de cada fila
 *   queda para `GET /ip/:ip` y la bitácora del servicio.
 * - Emite `router.redes_cambiadas` (el agente WireGuard relee las redes del peer). Ninguna IP de
 *   servicio cambia: no emite eventos de servicio ni toca `aaa:user:*`.
 */
export default class EliminarRedIpv4 extends DomainAction<{ id: number }, ResultadoEliminarRedIpv4> {
    readonly nombre = 'redes.eliminar'

    protected async handle(input: { id: number }, t: Transaccion): Promise<ResultadoEliminarRedIpv4> {
        t.fijarEntidad('red_ipv4', input.id)
        const bloqueada = await t.trx.from('network.redes_ipv4').where('id', input.id).forUpdate().first()
        if (!bloqueada) throw new NoEncontrado(`La red IPv4 ${input.id} no existe`)
        const red = await verRedIpv4(input.id, t.trx)
        // serializa con las asignaciones del router (`ipam_v4`): nadie toma una IP de la red mientras se borra
        await t.trx.rawQuery(`SELECT pg_advisory_xact_lock(hashtext('ipam:v4:router:' || ?::text))`, [
            red.router_id,
        ])

        const { rows: vigentes } = (await t.trx.rawQuery(
            `SELECT host(a.ip) AS ip, a.servicio_id, s.user_ppp, count(*) OVER () AS total
               FROM network.ipv4_asignaciones a
               JOIN core.servicios s ON s.id = a.servicio_id
              WHERE a.red_id = ? AND a.fin IS NULL
              ORDER BY a.ip
              LIMIT ?`,
            [input.id, MAXIMO_LISTA],
        )) as { rows: Array<{ ip: string; servicio_id: number; user_ppp: string | null; total: string }> }
        if (vigentes.length > 0) {
            const total = Number(vigentes[0]!.total)
            throw new ReglaNegocio(
                `La red tiene ${total} ${total === 1 ? 'IP asignada' : 'IPs asignadas'}: ` +
                    'libéralas (retira o mueve esos servicios) antes de eliminarla',
                'red_con_ips',
                vigentes.map((f) => ({
                    field: 'ipv4',
                    message: `${f.ip} (servicio ${f.servicio_id}${f.user_ppp ? `, ${f.user_ppp}` : ''})`,
                    rule: 'red_con_ips',
                })),
            )
        }

        const servidor = (await t.trx
            .from('network.servidores_pppoe')
            .where('red_ipv4_id', input.id)
            .orderBy('id')
            .select('nombre')
            .first()) as { nombre: string } | null
        if (servidor) {
            throw new Conflicto(
                `La red la usa el servidor PPPoE «${servidor.nombre}» como pool: elimínalo o cámbialo primero`,
                'red_con_servidor',
            )
        }

        const historial = (await t.trx
            .from('network.ipv4_asignaciones')
            .where('red_id', input.id)
            .whereNotNull('fin')
            .update({ red_id: null })) as unknown as number
        await t.trx.from('network.redes_ipv4').where('id', input.id).delete()
        await t.registrarCambios({ tipo: 'red_ipv4', id: input.id }, redParaAuditoria(red), null)
        // AllowedIPs del corte por el túnel (`contratos/corte-identificacion.md` §5 ter.10)
        await emitirRedesCambiadas(t, [red.router_id])
        return { id: input.id, router_id: red.router_id, historial_conservado: Number(historial) }
    }
}
