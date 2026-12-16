import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto, NoEncontrado } from '#shared/errores'
import { aTexto, dec } from '#ledger/dinero'
import { aplicarAnticipos, bloquearCliente, saldoAnticipos, serviciosDe } from '#billing/cobros'
import { aplicadoNeto, reasignarAplicacion, type Reasignacion } from '#billing/reasignaciones'
import { exigirVersionPago, verPago, type PagoVista } from '#billing/pagos'
import { pendienteDe } from '#billing/facturas'
import EvaluarEstadoServicio, { type ResultadoEvaluarEstado } from '#billing/actions/evaluar_estado_servicio'

/**
 * `pagos.desaplicar` (`POST /pagos/:id/desaplicar`, permiso `pagos.desaplicar`, con motivo): una parte
 * (o todo) lo que el pago aplicó a una factura sale de ella al saldo a favor del cliente (Anticipos),
 * con su asiento `CxC / Anticipos` y el evento `pago.reasignado` (`#billing/reasignaciones`).
 *
 * - El saldo a favor se aplica enseguida a las **otras** facturas con saldo del cliente en la empresa
 *   (la más antigua primero; nunca vuelve a la misma factura).
 * - Un saldo a favor no puede quedar sin aplicar mientras el cliente debe (regla del libro
 *   `anticipo_sin_aplicar_con_deuda`): si sobra y la factura sigue debiendo, 409
 *   `saldo_a_favor_con_deuda` y no cambia nada. Para dejarlo a favor, anula la factura
 *   (`POST /facturas/:id/anular` con `pagos.modo = saldo_a_favor`); para moverlo a una factura
 *   concreta, `POST /pagos/:id/reasignar`.
 * - Re-evalúa los servicios de las facturas tocadas (puede limitar o cortar, con la hora de corte).
 */
export interface EntradaDesaplicarPago {
    pago_id: number
    factura_id: number
    /** por defecto todo lo que el pago tiene aplicado a la factura */
    monto?: string | null
    motivo: string
    /** versión del pago que leyó el panel (cuerpo `version` o `If-Match`): distinta → 409 `pago_cambiado` */
    version?: number | null
}

export interface ResultadoMovimientoPago {
    reasignacion: Reasignacion
    /** a qué otras facturas fue el saldo a favor (desaplicar) */
    aplicado_a: Array<{ factura_id: number; monto: string; estado: string }>
    saldo_a_favor: string
    pago: PagoVista
    servicios: Array<Pick<ResultadoEvaluarEstado, 'servicio_id' | 'estado' | 'de' | 'cambiado' | 'motivo'>>
}

export async function evaluarServicios(t: Transaccion, ids: number[]) {
    const servicios: ResultadoMovimientoPago['servicios'] = []
    for (const servicioId of [...new Set(ids)]) {
        const r = await new EvaluarEstadoServicio().execute({ servicio_id: servicioId }, t.ctx, {
            trx: t.trx,
        })
        servicios.push({
            servicio_id: r.servicio_id,
            estado: r.estado,
            de: r.de,
            cambiado: r.cambiado,
            motivo: r.motivo,
        })
    }
    return servicios
}

export default class DesaplicarPago extends DomainAction<EntradaDesaplicarPago, ResultadoMovimientoPago> {
    readonly nombre = 'pagos.desaplicar'

    protected async handle(input: EntradaDesaplicarPago, t: Transaccion): Promise<ResultadoMovimientoPago> {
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
        const monto = input.monto
            ? dec(input.monto)
            : await aplicadoNeto(t.trx, input.pago_id, input.factura_id)
        const reasignacion = await reasignarAplicacion(t, {
            pago_id: input.pago_id,
            factura_id: input.factura_id,
            monto,
            destino: 'saldo_a_favor',
            motivo: input.motivo,
            origen: 'manual',
        })
        const aplicadas = await aplicarAnticipos(t, reasignacion.cliente_id, reasignacion.empresa_id, [
            input.factura_id,
        ])
        const sobra = await saldoAnticipos(t.trx, reasignacion.cliente_id, reasignacion.empresa_id)
        const origen = (await t.trx
            .from('billing.facturas')
            .where('id', input.factura_id)
            .select('total', 'pagado', 'estado')
            .firstOrFail()) as { total: string; pagado: string; estado: string }
        if (
            sobra.gt(0) &&
            ['emitida', 'parcial', 'vencida'].includes(origen.estado) &&
            pendienteDe(origen).gt(0)
        ) {
            throw new Conflicto(
                `Quedarían Q${aTexto(sobra)} a favor del cliente mientras la factura ${input.factura_id} sigue debiendo: ` +
                    'pásalo a otra factura (POST /pagos/:id/reasignar) o anula la factura con pagos.modo = saldo_a_favor',
                'saldo_a_favor_con_deuda',
                'Saldo a favor con deuda',
            )
        }
        const servicios = await evaluarServicios(t, [...reasignacion.servicios, ...serviciosDe(aplicadas)])
        return {
            reasignacion,
            aplicado_a: aplicadas.map((a) => ({
                factura_id: a.factura_id,
                monto: a.monto,
                estado: a.estado,
            })),
            saldo_a_favor: aTexto(sobra),
            pago: await verPago(input.pago_id, t.trx),
            servicios,
        }
    }
}
