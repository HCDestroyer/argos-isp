import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { aTexto, dec } from '#ledger/dinero'
import { bloquearCliente } from '#billing/cobros'
import { aplicadoNeto, reasignarAplicacion } from '#billing/reasignaciones'
import { exigirVersionPago, verPago } from '#billing/pagos'
import { evaluarServicios, type ResultadoMovimientoPago } from '#billing/actions/desaplicar_pago'

/**
 * `pagos.reasignar` (`POST /pagos/:id/reasignar`, permiso `pagos.reasignar`, con motivo): una parte (o
 * todo) lo que el pago aplicó a una factura pasa a otra factura con saldo del mismo cliente y empresa
 * (`#billing/reasignaciones`): asientos `CxC / Anticipos` y `Anticipos / CxC` con origen en el pago,
 * evento `pago.reasignado` y re-evaluación de los servicios de las dos facturas. Por defecto mueve lo
 * aplicado o, si es menos, el saldo de la destino.
 */
export interface EntradaReasignarPago {
    pago_id: number
    factura_id: number
    factura_destino_id: number
    monto?: string | null
    motivo: string
    /** versión del pago que leyó el panel (cuerpo `version` o `If-Match`): distinta → 409 `pago_cambiado` */
    version?: number | null
}

export default class ReasignarPago extends DomainAction<EntradaReasignarPago, ResultadoMovimientoPago> {
    readonly nombre = 'pagos.reasignar'

    protected async handle(input: EntradaReasignarPago, t: Transaccion): Promise<ResultadoMovimientoPago> {
        t.fijarEntidad('pago', input.pago_id)
        const pago = await t.trx
            .from('billing.pagos')
            .where('id', input.pago_id)
            .select('cliente_id', 'empresa_id')
            .first()
        if (!pago) throw new NoEncontrado(`El pago ${input.pago_id} no existe`)
        await bloquearCliente(t.trx, Number(pago.cliente_id))
        await exigirVersionPago(t.trx, input.pago_id, input.version)
        t.fijarEmpresa(Number(pago.empresa_id))
        let monto = input.monto
            ? dec(input.monto)
            : await aplicadoNeto(t.trx, input.pago_id, input.factura_id)
        if (!input.monto) {
            const destino = await t.trx
                .from('billing.facturas')
                .where('id', input.factura_destino_id)
                .select(t.trx.raw('(total - pagado)::text as saldo'))
                .first()
            if (destino && dec(destino.saldo).gt(0) && dec(destino.saldo).lt(monto)) {
                monto = dec(destino.saldo)
            }
        }
        const reasignacion = await reasignarAplicacion(t, {
            pago_id: input.pago_id,
            factura_id: input.factura_id,
            monto,
            destino: 'factura',
            factura_destino_id: input.factura_destino_id,
            motivo: input.motivo,
            origen: 'manual',
        })
        const servicios = await evaluarServicios(t, reasignacion.servicios)
        return {
            reasignacion,
            aplicado_a: [],
            saldo_a_favor: aTexto('0'),
            pago: await verPago(input.pago_id, t.trx),
            servicios,
        }
    }
}
