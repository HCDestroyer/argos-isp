import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { verPuntoAcceso } from '#network/red_acceso/puntos_acceso'
import { exigirVisible } from '#network/red_acceso/reglas'
import { eliminarPunto } from '#network/red_acceso/puntos_acceso_edicion'

/**
 * Elimina una antena que nunca se usó (`contratos/eliminar.md`): sin servicios (también retirados) ni
 * movimientos (422 `punto_con_historial`) y sin VLAN (409 `punto_con_vlans`). Libera su rango.
 */
export default class EliminarAntena extends DomainAction<{ id: number }, void> {
    readonly nombre = 'antenas.eliminar'

    protected async handle(input: { id: number }, t: Transaccion): Promise<void> {
        t.fijarEntidad('antena', input.id)
        const punto = await verPuntoAcceso(input.id, t.trx)
        if (punto.tipo !== 'antena') throw new NoEncontrado(`La antena ${input.id} no existe`)
        exigirVisible(t.ctx, punto.empresa_id)
        t.fijarEmpresa(punto.empresa_id ?? t.ctx.empresaId ?? null)
        await eliminarPunto(t, punto)
    }
}
