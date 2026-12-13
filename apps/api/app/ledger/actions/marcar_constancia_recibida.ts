import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado, ValidacionFallida } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { aTexto } from '#ledger/dinero'
import { fechaValida, hoyGuatemala } from '#ledger/fechas'
import { impuesto as impuestoVigente } from '#fiscal/impuestos'
import { exigirNumeroLibre } from '#ledger/retenciones'
import { verPorRecibir, type ConstanciaPorRecibirVista } from '#ledger/constancias'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'

/**
 * `constancias.marcar_recibida` (`POST /constancias/por-recibir/:id/recibir`; B10 del plan de
 * contabilidad, decisión N6 del PM): llegó la constancia de una retención que el cliente ya había
 * descontado de su pago.
 *
 * - Guarda la constancia (número y fecha) en `ledger.constancias_retencion` con su pago: desde aquí
 *   cuenta para la declaración, en el mes en que se recibió (hoy).
 * - Asiento `constancia_recibida` con fecha de hoy: `1.1.05|1.1.06` con la etiqueta `+RET_IVA_REC` /
 *   `+RET_ISR_REC` en el debe y la misma cuenta sin etiqueta en el haber. El saldo de la cuenta no
 *   cambia; la etiqueta (lo que suma la declaración) queda en el mes de recepción.
 * - El monto es el retenido en el pago (no se teclea). 409 `constancia_ya_recibida`, `pago_anulado`,
 *   `constancia_duplicada` (el número ya está en otro pago vigente). Evento `constancia.recibida`.
 */

export interface EntradaMarcarConstanciaRecibida {
    por_recibir_id: number
    numero: string
    /** fecha de la constancia; por defecto hoy, nunca futura */
    fecha?: string | null
}

export default class MarcarConstanciaRecibida extends DomainAction<
    EntradaMarcarConstanciaRecibida,
    ConstanciaPorRecibirVista
> {
    readonly nombre = 'constancias.marcar_recibida'

    protected async handle(
        input: EntradaMarcarConstanciaRecibida,
        t: Transaccion,
    ): Promise<ConstanciaPorRecibirVista> {
        t.fijarEntidad('constancia_por_recibir', input.por_recibir_id)
        const porRecibir = (await t.trx
            .from('ledger.constancias_por_recibir')
            .where('id', input.por_recibir_id)
            .select('id', 'empresa_id', 'pago_id', 'cliente_id', 'impuesto', 'impuesto_codigo', 'monto')
            .first()) as {
            id: number
            empresa_id: number
            pago_id: number
            cliente_id: number
            impuesto: 'iva' | 'isr'
            impuesto_codigo: string
            monto: string
        } | null
        if (!porRecibir) throw new NoEncontrado(`La constancia por recibir ${input.por_recibir_id} no existe`)
        const empresaId = Number(porRecibir.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)

        const hoy = hoyGuatemala()
        const fecha = input.fecha ? fechaValida(input.fecha) : hoy
        const numero = input.numero.trim().toUpperCase()
        if (fecha > hoy || !numero) {
            throw new ValidacionFallida([
                fecha > hoy
                    ? { field: 'fecha', message: 'La constancia no puede ser futura', rule: 'futuro' }
                    : { field: 'numero', message: 'Falta el número de la constancia', rule: 'required' },
            ])
        }

        // el pago no se anula mientras tanto (anular_pago bloquea la misma fila)
        const pago = (await t.trx
            .from('billing.pagos')
            .where('id', porRecibir.pago_id)
            .forUpdate()
            .select('id', 'estado')
            .first()) as { id: number; estado: string }
        if (pago.estado === 'anulado') {
            throw new Conflicto(
                `El pago ${pago.id} está anulado: su retención ya no espera constancia`,
                'pago_anulado',
                'Pago anulado',
            )
        }
        const previa = await t.trx
            .from('ledger.constancias_por_recibir_recepciones')
            .where('por_recibir_id', porRecibir.id)
            .select('constancia_id')
            .first()
        if (previa) {
            throw new Conflicto(
                `La constancia por recibir ${porRecibir.id} ya se recibió (constancia ${previa.constancia_id})`,
                'constancia_ya_recibida',
                'Constancia ya recibida',
            )
        }
        await exigirNumeroLibre(t.trx, empresaId, porRecibir.impuesto, numero)
        const vigente = await impuestoVigente(empresaId, porRecibir.impuesto_codigo, hoy, t.trx)

        const [constancia] = (await t.trx
            .insertQuery()
            .table('ledger.constancias_retencion')
            .insert({
                empresa_id: empresaId,
                direccion: 'recibida',
                impuesto: porRecibir.impuesto,
                impuesto_codigo: porRecibir.impuesto_codigo,
                numero,
                fecha,
                monto: aTexto(porRecibir.monto),
                pago_id: porRecibir.pago_id,
                cliente_id: porRecibir.cliente_id,
                registrado_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('id')) as Array<{ id: number }>
        const constanciaId = Number(constancia!.id)

        const monto = aTexto(porRecibir.monto)
        const asiento = await new RegistrarAsiento().execute(
            {
                empresa_id: empresaId,
                fecha: hoy,
                descripcion: `Constancia de ${porRecibir.impuesto.toUpperCase()} ${numero} recibida · pago ${porRecibir.pago_id}`,
                origen_tipo: 'constancia_recibida',
                origen_id: Number(porRecibir.id),
                movimientos: [
                    {
                        cuenta: vigente.cuenta_cuota,
                        debe: monto,
                        impuesto_codigo: porRecibir.impuesto_codigo,
                        cuadricula: `+${vigente.cuadricula_cuota}`,
                    },
                    { cuenta: vigente.cuenta_cuota, haber: monto },
                ],
            },
            t.ctx,
            { trx: t.trx },
        )
        await t.trx
            .insertQuery()
            .table('ledger.constancias_por_recibir_recepciones')
            .insert({
                por_recibir_id: porRecibir.id,
                constancia_id: constanciaId,
                asiento_id: asiento.id,
                fecha: hoy,
                recibido_por: usuarioDelActor(t.ctx.actor),
            })
        await t.emit('constancia.recibida', {
            por_recibir_id: Number(porRecibir.id),
            constancia_id: constanciaId,
            empresa_id: empresaId,
            cliente_id: Number(porRecibir.cliente_id),
            pago_id: Number(porRecibir.pago_id),
            impuesto: porRecibir.impuesto,
            monto,
            asiento_id: asiento.id,
        })
        return verPorRecibir(Number(porRecibir.id), t.trx)
    }
}
