import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto } from '#shared/errores'
import { verMovimiento, type MovimientoVista } from '#network/red_acceso/movimientos'
import { encolarMovimientos } from '#network/red_acceso/cola_movimientos'

/**
 * Vuelve a encolar los servicios `fallido` de un movimiento terminado `con_fallos` (`contratos/antenas.md`
 * §8): pasan a `pendiente` y el movimiento a `en_curso`. Lo ya movido no se toca (idempotente).
 */
export default class ReintentarMovimientoPuntoAcceso extends DomainAction<{ id: number }, MovimientoVista> {
    readonly nombre = 'puntos_acceso.reintentar_movimiento'

    protected async handle(input: { id: number }, t: Transaccion): Promise<MovimientoVista> {
        await t.trx.from('network.puntos_acceso_movimientos').where('id', input.id).forUpdate().first()
        const mov = await verMovimiento(input.id, t.trx)
        t.fijarEntidad('movimiento_punto_acceso', mov.id)
        if (mov.estado === 'en_curso') return mov
        if (mov.fallidos === 0) {
            throw new Conflicto('El movimiento no tiene servicios fallidos', 'sin_fallidos')
        }
        await t.trx
            .from('network.puntos_acceso_movimientos_servicios')
            .where('movimiento_id', mov.id)
            .where('resultado', 'fallido')
            .update({ resultado: 'pendiente', updated_at: t.trx.knexRawQuery('now()') } as Record<
                string,
                unknown
            >)
        await t.trx
            .from('network.puntos_acceso_movimientos')
            .where('id', mov.id)
            .update({
                estado: 'en_curso',
                terminado_en: null,
                updated_at: t.trx.knexRawQuery('now()'),
            } as Record<string, unknown>)
        t.alConfirmar(() => encolarMovimientos())
        return verMovimiento(mov.id, t.trx)
    }
}
