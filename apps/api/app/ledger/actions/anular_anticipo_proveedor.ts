import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { aTexto } from '#ledger/dinero'
import { verAnticipoProveedor, type AnticipoProveedorVista } from '#ledger/anticipos_proveedores'
import RevertirAsiento from '#ledger/actions/revertir_asiento'
import { LOCK_ANTICIPO } from '#ledger/actions/aplicar_anticipo_proveedor'

/**
 * `compras.anular_anticipo` (`POST /anticipos-proveedores/:id/anular`, con motivo; B8): revierte el
 * asiento del anticipo (fecha de hoy) y deja la fila en `ledger.anticipos_proveedores_anulaciones`;
 * el dinero vuelve a la caja (su turno) o al banco. Solo sin aplicaciones vigentes (409
 * `anticipo_aplicado`: deshazlas antes). 409 `anticipo_anulado` si ya lo estaba; 409 `turno_cerrado`
 * si salió en efectivo de un turno que ya cerró (H80, como el depósito de B5). Deshacer una
 * aplicación no mueve caja ni banco, así que no tiene esa regla. Evento
 * `anticipo_proveedor.anulado`.
 */

export interface EntradaAnularAnticipoProveedor {
    anticipo_id: number
    motivo: string
}

export default class AnularAnticipoProveedor extends DomainAction<
    EntradaAnularAnticipoProveedor,
    AnticipoProveedorVista
> {
    readonly nombre = 'compras.anular_anticipo'

    protected async handle(
        input: EntradaAnularAnticipoProveedor,
        t: Transaccion,
    ): Promise<AnticipoProveedorVista> {
        t.fijarEntidad('anticipo_proveedor', input.anticipo_id)
        const anticipo = (await t.trx
            .from('ledger.anticipos_proveedores')
            .where('id', input.anticipo_id)
            .select('id', 'empresa_id', 'proveedor_id', 'monto', 'turno_id')
            .first()) as {
            id: number
            empresa_id: number
            proveedor_id: number
            monto: string
            turno_id: number | null
        } | null
        if (!anticipo) throw new NoEncontrado(`El anticipo a proveedor ${input.anticipo_id} no existe`)
        const empresaId = Number(anticipo.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [LOCK_ANTICIPO, anticipo.id])
        const previa = await t.trx
            .from('ledger.anticipos_proveedores_anulaciones')
            .where('anticipo_id', anticipo.id)
            .first()
        if (previa) {
            throw new Conflicto(
                `El anticipo ${anticipo.id} ya está anulado`,
                'anticipo_anulado',
                'Anticipo anulado',
            )
        }
        const aplicada = await t.trx
            .from('ledger.anticipos_proveedores_aplicaciones as aa')
            .where('aa.anticipo_id', anticipo.id)
            .whereNotExists((q) =>
                q
                    .from('ledger.anticipos_proveedores_aplicaciones_anulaciones as x')
                    .whereRaw('x.aplicacion_id = aa.id'),
            )
            .select('aa.id', 'aa.compra_id')
            .first()
        if (aplicada) {
            throw new Conflicto(
                `El anticipo ${anticipo.id} está aplicado a la compra ${aplicada.compra_id} (aplicación ${aplicada.id}): deshaz la aplicación primero`,
                'anticipo_aplicado',
                'Anticipo aplicado',
            )
        }
        // H80: en efectivo, solo mientras su turno siga abierto (como el depósito de B5): con el turno
        // cerrado el efectivo ya se contó y el reverso no tendría turno que lo espere
        if (anticipo.turno_id !== null) {
            const turno = await t.trx
                .from('ledger.cajas_turnos')
                .where('id', anticipo.turno_id)
                .forUpdate()
                .select('cerrado_en')
                .firstOrFail()
            if (turno.cerrado_en) {
                throw new Conflicto(
                    `El anticipo ${anticipo.id} salió del turno ${anticipo.turno_id}, que ya cerró: corrígelo con un asiento de ajuste`,
                    'turno_cerrado',
                    'Turno cerrado',
                )
            }
        }
        const asiento = await t.trx
            .from('ledger.asientos')
            .where({ origen_tipo: 'anticipo_proveedor', origen_id: anticipo.id })
            .whereNull('reversa_de')
            .select('id')
            .firstOrFail()
        const motivo = input.motivo.trim()
        const reverso = await new RevertirAsiento().execute(
            {
                asiento_id: Number(asiento.id),
                motivo: `anulación del anticipo a proveedor ${anticipo.id}: ${motivo}`,
                por_anulacion: true,
            },
            t.ctx,
            { trx: t.trx },
        )
        await t.trx
            .insertQuery()
            .table('ledger.anticipos_proveedores_anulaciones')
            .insert({
                anticipo_id: anticipo.id,
                asiento_id: reverso.id,
                motivo,
                anulado_por: usuarioDelActor(t.ctx.actor),
            })
        await t.emit('anticipo_proveedor.anulado', {
            anticipo_id: Number(anticipo.id),
            empresa_id: empresaId,
            proveedor_id: Number(anticipo.proveedor_id),
            monto: aTexto(anticipo.monto),
            motivo,
        })
        return verAnticipoProveedor(Number(anticipo.id), t.trx)
    }
}
