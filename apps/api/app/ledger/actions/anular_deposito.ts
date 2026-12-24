import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { bloquearCustodia } from '#ledger/custodia'
import { verDeposito, type DepositoVista } from '#ledger/transitos'
import RevertirAsiento from '#ledger/actions/revertir_asiento'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'

/**
 * `cajas.anular_deposito` (`POST /depositos/:id/anular`, con motivo). B5 del plan de contabilidad
 * (§5.6 punto 5, corrige E3): un depósito mal digitado o que nunca llegó al banco se anula; nunca se
 * edita ni se borra.
 *
 * - Revierte su asiento (`RevertirAsiento` con `por_anulacion`, fecha de hoy): el efectivo vuelve a
 *   `1.1.15 Efectivo en custodia` de quien depositó (origen `custodia`) o a la caja del turno
 *   (origen `turno`), y `1.1.11 Fondos en tránsito` baja.
 * - Deja `ledger.depositos_anulaciones`: el depósito deja de estar «en camino», deja de restar de la
 *   custodia o del esperado del turno, y su boleta queda libre para registrar el correcto.
 * - 409 `deposito_anulado` si ya lo estaba; 409 `deposito_acreditado` si el banco ya lo mostró
 *   (primero se anula la conciliación); 409 `deposito_en_aprobacion` si una diferencia pendiente de
 *   aprobar lo usa; 409 `turno_cerrado` si salió de un turno que ya cerró (su efectivo ya se entregó:
 *   se corrige con un asiento de ajuste).
 * - Evento `caja.deposito_anulado`.
 */

export interface EntradaAnularDeposito {
    deposito_id: number
    motivo: string
}

interface FilaDeposito {
    id: number
    empresa_id: number
    caja_id: number | null
    turno_id: number | null
    origen: 'turno' | 'custodia'
    custodio_id: number | null
    cuenta_id: number
    cuenta_bancaria_id: number | null
    monto: string
}

export default class AnularDeposito extends DomainAction<EntradaAnularDeposito, DepositoVista> {
    readonly nombre = 'cajas.anular_deposito'

    protected async handle(input: EntradaAnularDeposito, t: Transaccion): Promise<DepositoVista> {
        t.fijarEntidad('deposito', input.deposito_id)
        const deposito = (await t.trx
            .from('ledger.depositos')
            .where('id', input.deposito_id)
            .select(
                'id',
                'empresa_id',
                'caja_id',
                'turno_id',
                'origen',
                'custodio_id',
                'cuenta_id',
                'cuenta_bancaria_id',
                'monto',
            )
            .first()) as FilaDeposito | null
        if (!deposito) throw new NoEncontrado(`El depósito ${input.deposito_id} no existe`)
        const empresaId = Number(deposito.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)

        // dos anulaciones simultáneas (o una con la conciliación): el lock del documento las ordena
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [3103, deposito.id])
        if (deposito.custodio_id !== null) {
            await bloquearCustodia(t.trx, empresaId, Number(deposito.custodio_id))
        }

        const previa = await t.trx
            .from('ledger.depositos_anulaciones')
            .where('deposito_id', deposito.id)
            .first()
        if (previa) {
            throw new Conflicto(
                `El depósito ${deposito.id} ya está anulado`,
                'deposito_anulado',
                'Depósito anulado',
            )
        }
        const acreditado = await t.trx
            .from('ledger.transitos_acreditados as x')
            .where('x.tipo', 'deposito')
            .where('x.documento_id', deposito.id)
            .whereNotExists((q) =>
                q.from('ledger.transitos_reatribuciones as rr').whereRaw('rr.acreditado_id = x.id'),
            )
            .select('x.id')
            .first()
        if (acreditado) {
            throw new Conflicto(
                `El depósito ${deposito.id} ya llegó al banco: anula primero su conciliación`,
                'deposito_acreditado',
                'Depósito ya acreditado',
            )
        }
        const enAprobacion = await t.trx
            .from('billing.diferencias_conciliacion as dc')
            .whereRaw(`dc.solicitud -> 'depositos' @> to_jsonb(?::bigint)`, [deposito.id])
            .whereNotExists((q) =>
                q
                    .from('billing.diferencias_conciliacion_decisiones as k')
                    .whereRaw('k.diferencia_id = dc.id'),
            )
            .select('dc.id')
            .first()
        if (enAprobacion) {
            throw new Conflicto(
                `El depósito ${deposito.id} está en la diferencia ${enAprobacion.id} que espera aprobación: recházala primero`,
                'deposito_en_aprobacion',
                'Depósito en una diferencia por aprobar',
            )
        }
        if (deposito.origen === 'turno') {
            const turno = await t.trx
                .from('ledger.cajas_turnos')
                .where('id', deposito.turno_id!)
                .forUpdate()
                .select('cerrado_en')
                .firstOrFail()
            if (turno.cerrado_en) {
                throw new Conflicto(
                    `El depósito ${deposito.id} salió del turno ${deposito.turno_id}, que ya cerró: corrígelo con un asiento de ajuste`,
                    'turno_cerrado',
                    'Turno cerrado',
                )
            }
        }

        // el asiento de salida (1.1.11 al debe / Caja o custodia al haber). El depósito puede tener
        // además asientos de llegada (Banco / 1.1.11) con el mismo origen y sin `reversa_de`, ya
        // revertidos al anular la conciliación o reatribuir la llegada: sin este filtro se tomaba el
        // que Postgres devolviera primero en orden físico (falla intermitente de au_b5 en CI).
        const asiento = await t.trx
            .from('ledger.asientos as a')
            .where('a.origen_tipo', 'deposito')
            .where('a.origen_id', deposito.id)
            .whereNull('a.reversa_de')
            .whereExists((q) =>
                q
                    .from('ledger.movimientos as m')
                    .join('ledger.cuentas as c', 'c.id', 'm.cuenta_id')
                    .whereRaw('m.asiento_id = a.id')
                    .where('c.codigo', CUENTAS_GT.FONDOS_EN_TRANSITO)
                    .where('m.debe', '>', 0),
            )
            .orderBy('a.id')
            .select('a.id')
            .firstOrFail()
        const motivo = input.motivo.trim()
        const reverso = await new RevertirAsiento().execute(
            {
                asiento_id: Number(asiento.id),
                motivo: `anulación del depósito ${deposito.id}: ${motivo}`,
                por_anulacion: true,
            },
            t.ctx,
            { trx: t.trx },
        )
        await t.trx
            .insertQuery()
            .table('ledger.depositos_anulaciones')
            .insert({
                deposito_id: deposito.id,
                empresa_id: empresaId,
                asiento_id: reverso.id,
                motivo,
                anulado_por: usuarioDelActor(t.ctx.actor),
            })
        await t.emit('caja.deposito_anulado', {
            deposito_id: Number(deposito.id),
            empresa_id: empresaId,
            caja_id: deposito.caja_id === null ? null : Number(deposito.caja_id),
            origen: deposito.origen,
            custodio_id: deposito.custodio_id === null ? null : Number(deposito.custodio_id),
            cuenta_bancaria_id:
                deposito.cuenta_bancaria_id === null ? null : Number(deposito.cuenta_bancaria_id),
            cuenta_id: Number(deposito.cuenta_id),
            monto: deposito.monto,
            motivo,
        })
        return verDeposito(Number(deposito.id), t.trx)
    }
}
