import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, Problema, ValidacionFallida } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { aTexto, dec } from '#ledger/dinero'
import { LOCK_CONCILIACION, type ConciliacionVista } from '#ledger/conciliacion'
import { parejasConRetencion, type ParejaConRetencion } from '#ledger/sugerencias_conciliacion'
import RegistrarPago from '#billing/actions/registrar_pago'
import ConciliarLinea from '#ledger/actions/conciliar_linea'

/**
 * `bancos.conciliar_con_retencion` (`POST /bancos/extractos/lineas/:id/conciliar-con-retencion`; B10
 * del plan de contabilidad, §5.8 y decisión N6 del PM): acepta la sugerencia «pareja con retención».
 *
 * - La línea (un abono sin pareja en el libro) debe ser igual a lo que debe llegar de la factura
 *   pedida: `pendiente − retención de IVA − retención de ISR` según el perfil fiscal del cliente (422
 *   `sin_pareja_con_retencion` si no cuadra o la empresa es pequeño contribuyente).
 * - Registra el pago (`pagos.registrar`, método `deposito` a la cuenta bancaria del extracto, por el
 *   monto de la línea, referencia la del banco o `EXT-<línea>`) con las retenciones esperadas como
 *   «por recibir»: la factura queda pagada completa y cada retención pasa a «Constancias por recibir».
 *   No usa el tope ni la cuenta de diferencias.
 * - Concilia la línea con el movimiento del banco de ese pago (`bancos.conciliar`).
 * - 422 `cuenta_sin_cuenta_bancaria` si la cuenta del extracto no es una cuenta bancaria propia.
 */

export interface EntradaConciliarConRetencion {
    linea_id: number
    factura_id: number
}

export interface ResultadoConciliarConRetencion {
    conciliacion: ConciliacionVista
    pago_id: number
    pareja: ParejaConRetencion
    /** constancias que quedaron por recibir */
    por_recibir: number[]
}

export default class ConciliarConRetencion extends DomainAction<
    EntradaConciliarConRetencion,
    ResultadoConciliarConRetencion
> {
    readonly nombre = 'bancos.conciliar_con_retencion'

    protected async handle(
        input: EntradaConciliarConRetencion,
        t: Transaccion,
    ): Promise<ResultadoConciliarConRetencion> {
        const linea = (await t.trx
            .from('ledger.extractos_lineas as l')
            .join('ledger.extractos as e', 'e.id', 'l.extracto_id')
            .where('l.id', input.linea_id)
            .select(
                'l.id',
                'l.empresa_id',
                'l.cuenta_id',
                'e.cuenta_bancaria_id',
                'l.monto',
                'l.referencia',
                'l.descripcion',
            )
            .first()) as {
            id: number
            empresa_id: number
            cuenta_id: number
            cuenta_bancaria_id: number | null
            monto: string
            referencia: string | null
            descripcion: string
        } | null
        if (!linea) throw new NoEncontrado(`La línea de extracto ${input.linea_id} no existe`)
        const empresaId = Number(linea.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        t.fijarEntidad('extracto_linea', Number(linea.id))
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?::int)', [LOCK_CONCILIACION, linea.cuenta_id])

        const monto = dec(linea.monto)
        const parejas = await parejasConRetencion(t.trx, empresaId)
        const pareja = parejas.find((p) => p.factura_id === input.factura_id)
        if (!pareja || !monto.gt(0) || !dec(pareja.a_recibir).equals(monto)) {
            throw new Problema(
                422,
                'sin_pareja_con_retencion',
                'Sin pareja con retención',
                pareja
                    ? `De la factura ${pareja.factura_id} deben llegar Q${pareja.a_recibir} (pendiente Q${pareja.pendiente} menos retenciones); la línea trae Q${aTexto(monto)}`
                    : `La factura ${input.factura_id} no está pendiente o su cliente no retiene en esta empresa`,
                [
                    {
                        field: 'factura_id',
                        message: 'No cuadra con retención',
                        rule: 'sin_pareja_con_retencion',
                    },
                ],
            )
        }
        const cuentaBancaria =
            linea.cuenta_bancaria_id ??
            (
                (await t.trx
                    .from('billing.cuentas_bancarias')
                    .where('cuenta_id', linea.cuenta_id)
                    .where('empresa_id', empresaId)
                    .orderBy('id')
                    .select('id')
                    .first()) as { id: number } | null
            )?.id ??
            null
        if (cuentaBancaria === null) {
            throw new ValidacionFallida([
                {
                    field: 'linea_id',
                    message: 'La cuenta del extracto no es una cuenta bancaria propia de la empresa',
                    rule: 'cuenta_sin_cuenta_bancaria',
                },
            ])
        }

        const pago = await new RegistrarPago().execute(
            {
                cliente_id: pareja.cliente_id,
                metodo: 'deposito',
                monto: aTexto(monto),
                referencia: linea.referencia?.trim() || `EXT-${linea.id}`,
                cuenta_bancaria_id: Number(cuentaBancaria),
                facturas: [pareja.factura_id],
                empresa_id: empresaId,
                retenciones_por_recibir: pareja.retenciones.map((r) => ({
                    codigo: r.codigo,
                    monto: r.monto,
                })),
                nota: `Conciliación del banco (línea ${linea.id}): ${linea.descripcion}`.slice(0, 500),
            },
            t.ctx,
            { trx: t.trx },
        )
        const movimiento = (await t.trx
            .from('ledger.asientos as a')
            .join('ledger.movimientos as m', 'm.asiento_id', 'a.id')
            .where('a.origen_tipo', 'pago')
            .where('a.origen_id', pago.id)
            .whereNull('a.reversa_de')
            .where('m.cuenta_id', linea.cuenta_id)
            .select('m.id')
            .first()) as { id: number } | null
        if (!movimiento) {
            throw new Problema(
                409,
                'pago_en_otra_cuenta',
                'El pago no llegó a la cuenta del extracto',
                `El pago ${pago.id} no tiene movimiento en la cuenta del extracto`,
            )
        }
        const conciliacion = await new ConciliarLinea().execute(
            { linea_id: Number(linea.id), movimientos: [Number(movimiento.id)] },
            t.ctx,
            { trx: t.trx },
        )
        return {
            conciliacion,
            pago_id: pago.id,
            pareja,
            por_recibir: pago.por_recibir.map((p) => p.id),
        }
    }
}
