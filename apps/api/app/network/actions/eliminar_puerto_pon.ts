import { DomainAction, type Transaccion } from '#shared/domain_action'
import { verOlt, verPuertoPon } from '#network/red_acceso/consultas'
import { exigirVisible } from '#network/red_acceso/reglas'
import { verPuntoAcceso } from '#network/red_acceso/puntos_acceso'
import { eliminarPunto } from '#network/red_acceso/puntos_acceso_edicion'

/**
 * Elimina un puerto PON sin VLAN (409 `puerto_con_vlans`) ni historial (422 `punto_con_historial`: servicios
 * o movimientos). Es un punto de acceso: el borrado es el mismo que el de una antena (`eliminarPunto`).
 */
export default class EliminarPuertoPon extends DomainAction<{ id: number }, void> {
    readonly nombre = 'olts.editar'

    protected async handle(input: { id: number }, t: Transaccion): Promise<void> {
        t.fijarEntidad('puerto_pon', input.id)
        const puerto = await verPuertoPon(input.id, t.trx)
        const olt = await verOlt(puerto.olt_id, t.trx)
        exigirVisible(t.ctx, olt.empresa_id)
        t.fijarEmpresa(olt.empresa_id ?? t.ctx.empresaId ?? null)
        await eliminarPunto(t, await verPuntoAcceso(input.id, t.trx))
    }
}
