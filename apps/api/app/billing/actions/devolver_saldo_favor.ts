import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado, Problema, ValidacionFallida, type ErrorCampo } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { exigirEmpresaActiva, resolverEmpresaActiva } from '#core/empresas'
import { CERO, aTexto, dec, tieneCentavosExactos, type Dec } from '#ledger/dinero'
import { fechaValida, hoyGuatemala } from '#ledger/fechas'
import { CUENTAS } from '#ledger/plan_cuentas'
import { resolverCuentaBanco, type PedidoCuentaBanco } from '#ledger/cuentas_banco'
import { bloquearCliente, saldoAnticipos } from '#billing/cobros'
import { sqlDevueltoDe, verDevolucionSaldo, type DevolucionSaldoVista } from '#billing/devoluciones_saldo'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'

/**
 * `pagos.devolver_saldo` (`POST /clientes/:id/devolver-saldo`). B5 del plan de contabilidad (§5.6
 * punto 5, corrige E7): el cliente que pagó de más (o tiene saldo a favor de una nota de crédito o de
 * la importación) recibe ese dinero de vuelta por transferencia o cheque.
 *
 * - Asiento `2.1.01 Anticipos de clientes (cliente) / Banco` en la empresa, origen `devolucion_saldo`.
 * - No puede pasar del saldo a favor del cliente en la empresa (422 `devolucion_excede_saldo`).
 * - Sale de los remanentes de sus fuentes, en el orden en que `aplicarAnticipos` los usaría: pagos con
 *   excedente, saldos iniciales a favor y notas de crédito, la más antigua primero. Quedan en
 *   `billing.devoluciones_saldo_fuentes`, así el anticipo no se vuelve a aplicar y esas fuentes no se
 *   anulan sin anular antes la devolución (409 `con_devolucion`).
 * - `referencia` (número de transferencia o de cheque) única por cuenta y método entre las vigentes
 *   (409 `devolucion_duplicada`). La cuenta bancaria es de la empresa.
 * - Evento `pago.saldo_devuelto`.
 */

export interface EntradaDevolverSaldo extends PedidoCuentaBanco {
    cliente_id: number
    empresa_id?: number | null
    monto: string
    metodo: 'transferencia' | 'cheque'
    referencia: string
    motivo: string
    fecha?: string | null
}

interface FuenteDisponible {
    tipo: 'pago_id' | 'saldo_inicial_id' | 'nota_credito_id'
    id: number
    restante: Dec
}

export default class DevolverSaldoFavor extends DomainAction<EntradaDevolverSaldo, DevolucionSaldoVista> {
    readonly nombre = 'pagos.devolver_saldo'

    protected async handle(input: EntradaDevolverSaldo, t: Transaccion): Promise<DevolucionSaldoVista> {
        t.fijarEntidad('cliente', input.cliente_id)
        const errores: ErrorCampo[] = []
        const monto = dec(input.monto)
        if (monto.lte(0) || !tieneCentavosExactos(monto)) {
            errores.push({ field: 'monto', message: 'Mayor que 0 con hasta 2 decimales', rule: 'monto' })
        }
        const referencia = input.referencia?.trim() ?? ''
        if (!referencia) errores.push({ field: 'referencia', message: 'Obligatoria', rule: 'required' })
        const motivo = input.motivo?.trim() ?? ''
        if (!motivo) errores.push({ field: 'motivo', message: 'Obligatorio', rule: 'required' })
        const hoy = hoyGuatemala()
        const fecha = input.fecha ? fechaValida(input.fecha) : hoy
        if (fecha > hoy) errores.push({ field: 'fecha', message: 'No puede ser futura', rule: 'futuro' })
        if (errores.length > 0) throw new ValidacionFallida(errores)

        const cliente = await t.trx.from('core.clientes').where('id', input.cliente_id).select('id').first()
        if (!cliente) throw new NoEncontrado(`El cliente ${input.cliente_id} no existe`)
        let empresaId: number
        if (input.empresa_id) {
            await exigirEmpresaActiva(t.trx, input.empresa_id)
            empresaId = input.empresa_id
        } else {
            empresaId = await resolverEmpresaActiva(t.ctx, t.trx)
        }
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        await bloquearCliente(t.trx, input.cliente_id)

        const saldo = await saldoAnticipos(t.trx, input.cliente_id, empresaId)
        if (monto.gt(saldo)) {
            throw new Problema(
                422,
                'devolucion_excede_saldo',
                'Devolución mayor que el saldo a favor',
                `El cliente tiene Q${aTexto(saldo.gt(0) ? saldo : CERO)} a favor en esta empresa; no se pueden devolver Q${aTexto(monto)}`,
                [
                    {
                        field: 'monto',
                        message: `Saldo a favor: Q${aTexto(saldo)}`,
                        rule: 'devolucion_excede_saldo',
                    },
                ],
            )
        }

        const banco = (await resolverCuentaBanco(t.trx, input, { empresaId }))!
        if (banco.cuenta_bancaria_id === null) {
            throw new ValidacionFallida([
                {
                    field: 'cuenta_bancaria_id',
                    message: 'La devolución sale de una cuenta bancaria propia de la empresa',
                    rule: 'cuenta_bancaria',
                },
            ])
        }
        const repetida = await t.trx
            .from('billing.devoluciones_saldo as d')
            .where({ 'd.cuenta_id': banco.cuenta_id, 'd.metodo': input.metodo, 'd.referencia': referencia })
            .whereNotExists((q) =>
                q.from('billing.devoluciones_saldo_anulaciones as a').whereRaw('a.devolucion_id = d.id'),
            )
            .select('d.id')
            .first()
        if (repetida) {
            throw new Conflicto(
                `La referencia ${referencia} ya se usó en la devolución ${repetida.id}`,
                'devolucion_duplicada',
                'Devolución duplicada',
            )
        }

        const fuentes = await this.repartir(t, input.cliente_id, empresaId, monto)
        const [fila] = (await t.trx
            .insertQuery()
            .table('billing.devoluciones_saldo')
            .insert({
                empresa_id: empresaId,
                cliente_id: input.cliente_id,
                monto: aTexto(monto),
                metodo: input.metodo,
                cuenta_bancaria_id: banco.cuenta_bancaria_id,
                cuenta_id: banco.cuenta_id,
                referencia,
                motivo,
                fecha,
                registrado_por: usuarioDelActor(t.ctx.actor),
            })
            .returning('id')) as Array<{ id: number }>
        const devolucionId = Number(fila!.id)
        t.fijarEntidad('devolucion_saldo', devolucionId)
        await t.trx
            .insertQuery()
            .table('billing.devoluciones_saldo_fuentes')
            .multiInsert(
                fuentes.map((f) => ({ devolucion_id: devolucionId, [f.tipo]: f.id, monto: aTexto(f.monto) })),
            )
        await new RegistrarAsiento().execute(
            {
                empresa_id: empresaId,
                fecha,
                descripcion: `Devolución ${devolucionId} del saldo a favor del cliente ${input.cliente_id} por ${input.metodo} ${referencia} desde ${banco.nombre}`,
                origen_tipo: 'devolucion_saldo',
                origen_id: devolucionId,
                movimientos: [
                    { cuenta: CUENTAS.ANTICIPOS_CLIENTES, debe: aTexto(monto), cliente_id: input.cliente_id },
                    { cuenta: banco.cuenta_id, haber: aTexto(monto) },
                ],
            },
            t.ctx,
            { trx: t.trx },
        )
        await t.emit('pago.saldo_devuelto', {
            devolucion_id: devolucionId,
            empresa_id: empresaId,
            cliente_id: input.cliente_id,
            monto: aTexto(monto),
            metodo: input.metodo,
            cuenta_bancaria_id: Number(banco.cuenta_bancaria_id),
            pagos: fuentes.filter((f) => f.tipo === 'pago_id').map((f) => f.id),
        })
        return verDevolucionSaldo(devolucionId, t.trx)
    }

    /** Remanentes de las fuentes en el orden de `aplicarAnticipos`, hasta cubrir `monto`. */
    private async repartir(
        t: Transaccion,
        clienteId: number,
        empresaId: number,
        monto: Dec,
    ): Promise<Array<{ tipo: FuenteDisponible['tipo']; id: number; monto: Dec }>> {
        const { rows } = (await t.trx.rawQuery(
            `SELECT 'pago_id' AS tipo, p.id, 1 AS orden,
                    (p.monto - coalesce((SELECT sum(a.monto) FROM billing.pagos_aplicaciones a WHERE a.pago_id = p.id), 0)
                       - ${sqlDevueltoDe('pago_id', 'p.id')})::text AS restante
               FROM billing.pagos p
              WHERE p.cliente_id = ? AND p.empresa_id = ? AND p.estado = 'registrado'
             UNION ALL
             SELECT 'saldo_inicial_id', s.id, 2,
                    (-s.monto - coalesce((SELECT sum(a.monto) FROM billing.saldos_iniciales_aplicaciones a WHERE a.saldo_inicial_id = s.id), 0)
                       - ${sqlDevueltoDe('saldo_inicial_id', 's.id')})::text
               FROM billing.saldos_iniciales s
              WHERE s.cliente_id = ? AND s.empresa_id = ? AND s.monto < 0 AND s.anulado_en IS NULL
             UNION ALL
             SELECT 'nota_credito_id', n.id, 3,
                    (n.a_favor - coalesce((SELECT sum(a.monto) FROM billing.notas_credito_aplicaciones a WHERE a.nota_credito_id = n.id), 0)
                       - ${sqlDevueltoDe('nota_credito_id', 'n.id')})::text
               FROM billing.notas_credito n
              WHERE n.cliente_id = ? AND n.empresa_id = ? AND n.a_favor > 0
                AND NOT EXISTS (SELECT 1 FROM billing.notas_credito_anulaciones x WHERE x.nota_id = n.id)
              ORDER BY orden, id`,
            [clienteId, empresaId, clienteId, empresaId, clienteId, empresaId],
        )) as { rows: Array<{ tipo: FuenteDisponible['tipo']; id: number; restante: string }> }
        const salida: Array<{ tipo: FuenteDisponible['tipo']; id: number; monto: Dec }> = []
        let falta = monto
        for (const fila of rows) {
            if (falta.lte(0)) break
            const restante = dec(fila.restante)
            if (restante.lte(0)) continue
            const usar = restante.lt(falta) ? restante : falta
            salida.push({ tipo: fila.tipo, id: Number(fila.id), monto: usar })
            falta = falta.minus(usar)
        }
        if (falta.gt(0)) {
            // el libro dice que hay saldo pero ningún documento lo explica (p. ej. un ajuste manual):
            // no se devuelve lo que no tiene documento
            throw new Problema(
                422,
                'saldo_sin_documento',
                'Saldo a favor sin documento',
                `Q${aTexto(falta)} del saldo a favor no salen de ningún pago, saldo inicial ni nota de crédito: corrígelo con un asiento antes de devolverlo`,
                [
                    {
                        field: 'monto',
                        message: `Sin documento: Q${aTexto(falta)}`,
                        rule: 'saldo_sin_documento',
                    },
                ],
            )
        }
        return salida
    }
}
