import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { aplicarAnticipos, bloquearCliente, serviciosDe } from '#billing/cobros'
import EvaluarEstadoServicio from '#billing/actions/evaluar_estado_servicio'
import { verDevolucionSaldo, type DevolucionSaldoVista } from '#billing/devoluciones_saldo'
import RevertirAsiento from '#ledger/actions/revertir_asiento'

/**
 * `pagos.anular_devolucion` (`POST /devoluciones-saldo/:id/anular`, con motivo). B5: la
 * transferencia o el cheque no salió (rechazado, mal digitado). Revierte el asiento (`Banco /
 * Anticipos`, fecha de hoy) y deja `billing.devoluciones_saldo_anulaciones`: sus fuentes vuelven a
 * tener remanente y el saldo a favor vuelve al cliente, que se aplica a sus facturas pendientes
 * como cualquier anticipo.
 *
 * 409 `devolucion_anulada` si ya lo estaba; 409 `devolucion_conciliada` si el movimiento del banco
 * ya se concilió con el extracto (primero se anula esa conciliación). Evento `pago.devolucion_anulada`.
 */

export interface EntradaAnularDevolucion {
    devolucion_id: number
    motivo: string
}

export default class AnularDevolucionSaldo extends DomainAction<
    EntradaAnularDevolucion,
    DevolucionSaldoVista
> {
    readonly nombre = 'pagos.anular_devolucion'

    protected async handle(input: EntradaAnularDevolucion, t: Transaccion): Promise<DevolucionSaldoVista> {
        t.fijarEntidad('devolucion_saldo', input.devolucion_id)
        const devolucion = (await t.trx
            .from('billing.devoluciones_saldo')
            .where('id', input.devolucion_id)
            .select('id', 'empresa_id', 'cliente_id', 'monto', 'cuenta_id')
            .first()) as {
            id: number
            empresa_id: number
            cliente_id: number
            monto: string
            cuenta_id: number
        } | null
        if (!devolucion) throw new NoEncontrado(`La devolución ${input.devolucion_id} no existe`)
        const empresaId = Number(devolucion.empresa_id)
        const clienteId = Number(devolucion.cliente_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        await bloquearCliente(t.trx, clienteId)

        const previa = await t.trx
            .from('billing.devoluciones_saldo_anulaciones')
            .where('devolucion_id', devolucion.id)
            .first()
        if (previa) {
            throw new Conflicto(
                `La devolución ${devolucion.id} ya está anulada`,
                'devolucion_anulada',
                'Devolución anulada',
            )
        }
        const asiento = await t.trx
            .from('ledger.asientos')
            .where('origen_tipo', 'devolucion_saldo')
            .where('origen_id', devolucion.id)
            .whereNull('reversa_de')
            .select('id')
            .firstOrFail()
        const conciliada = await t.trx
            .from('ledger.conciliaciones as k')
            .join('ledger.movimientos as m', 'm.id', 'k.movimiento_id')
            .where('m.asiento_id', asiento.id)
            .whereNotExists((q) =>
                q.from('ledger.conciliaciones_anulaciones as x').whereRaw('x.conciliacion_id = k.id'),
            )
            .select('k.id')
            .first()
        if (conciliada) {
            throw new Conflicto(
                `La devolución ${devolucion.id} ya está conciliada con el banco (conciliación ${conciliada.id}): anula primero la conciliación`,
                'devolucion_conciliada',
                'Devolución conciliada',
            )
        }

        const motivo = input.motivo.trim()
        const reverso = await new RevertirAsiento().execute(
            {
                asiento_id: Number(asiento.id),
                motivo: `anulación de la devolución ${devolucion.id}: ${motivo}`,
                por_anulacion: true,
            },
            t.ctx,
            { trx: t.trx },
        )
        await t.trx
            .insertQuery()
            .table('billing.devoluciones_saldo_anulaciones')
            .insert({
                devolucion_id: devolucion.id,
                asiento_id: reverso.id,
                motivo,
                anulado_por: usuarioDelActor(t.ctx.actor),
            })
        await t.emit('pago.devolucion_anulada', {
            devolucion_id: Number(devolucion.id),
            empresa_id: empresaId,
            cliente_id: clienteId,
            monto: devolucion.monto,
            motivo,
        })
        // el saldo vuelve a ser anticipo: paga lo pendiente, como cualquier excedente
        const aplicaciones = await aplicarAnticipos(t, clienteId, empresaId)
        for (const servicioId of serviciosDe(aplicaciones)) {
            await new EvaluarEstadoServicio().execute({ servicio_id: servicioId }, t.ctx, { trx: t.trx })
        }
        return verDevolucionSaldo(Number(devolucion.id), t.trx)
    }
}
