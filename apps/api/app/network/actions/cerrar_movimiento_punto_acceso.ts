import { DomainAction, type Transaccion } from '#shared/domain_action'
import { verMovimiento } from '#network/red_acceso/movimientos'

/**
 * Cierra un movimiento de punto de acceso cuando no le quedan servicios pendientes (`contratos/antenas.md`
 * §8): `terminado` o `con_fallos`, y `punto_acceso.movido` con el resumen (movidos, fallidos, IP pública
 * pendiente). Solo deja fila de auditoría cuando cerró (si quedan pendientes es una evaluación sin efecto).
 */
export default class CerrarMovimientoPuntoAcceso extends DomainAction<
    { id: number },
    { estado: string; cerrado: boolean }
> {
    readonly nombre = 'puntos_acceso.cerrar_movimiento'

    protected auditarExito(salida: { cerrado: boolean }): boolean {
        return salida.cerrado
    }

    protected async handle(input: { id: number }, t: Transaccion) {
        await t.trx.from('network.puntos_acceso_movimientos').where('id', input.id).forUpdate().first()
        const mov = await verMovimiento(input.id, t.trx)
        t.fijarEntidad('movimiento_punto_acceso', mov.id)
        if (mov.estado !== 'en_curso' || mov.pendientes > 0) return { estado: mov.estado, cerrado: false }
        const estado = mov.fallidos > 0 ? ('con_fallos' as const) : ('terminado' as const)
        await t.trx
            .from('network.puntos_acceso_movimientos')
            .where('id', mov.id)
            .update({
                estado,
                terminado_en: t.trx.knexRawQuery('now()'),
                updated_at: t.trx.knexRawQuery('now()'),
            } as Record<string, unknown>)
        const punto = (await t.trx
            .from('network.puntos_acceso as p')
            .leftJoin('network.olts as o', 'o.id', 'p.olt_id')
            .where('p.id', mov.punto_acceso_id)
            .select('p.tipo', t.trx.raw('COALESCE(p.empresa_id, o.empresa_id) AS empresa_id'))
            .first()) as { tipo: 'pon' | 'antena'; empresa_id: number | null }
        t.fijarEmpresa(punto.empresa_id === null ? null : Number(punto.empresa_id))
        await t.emit('punto_acceso.movido', {
            movimiento_id: mov.id,
            punto_acceso_id: mov.punto_acceso_id,
            tipo: punto.tipo,
            empresa_id: punto.empresa_id === null ? null : Number(punto.empresa_id),
            de_router_id: mov.de_router_id,
            a_router_id: mov.a_router_id,
            estado,
            total: mov.total,
            movidos: mov.movidos,
            fallidos: mov.fallidos,
            ip_publica_pendiente: mov.ip_publica_pendiente,
        })
        return { estado, cerrado: true }
    }
}
