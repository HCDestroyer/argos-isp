import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { Conflicto, NoEncontrado } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { aTexto } from '#ledger/dinero'
import { verAnticipoProveedor, type AnticipoProveedorVista } from '#ledger/anticipos_proveedores'
import RevertirAsiento from '#ledger/actions/revertir_asiento'
import { LOCK_ANTICIPO } from '#ledger/actions/aplicar_anticipo_proveedor'
import { LOCK_COMPRA } from '#ledger/actions/registrar_pago_proveedor'

/**
 * `compras.anular_aplicacion_anticipo` (`POST /anticipos-proveedores/aplicaciones/:id/anular`, con
 * motivo; B8): revierte el asiento `aplicacion_anticipo` (fecha de hoy) y deja la fila en
 * `ledger.anticipos_proveedores_aplicaciones_anulaciones`. La compra vuelve a quedar con saldo y el
 * anticipo lo recupera. 409 `aplicacion_anulada` si ya lo estaba. Evento
 * `anticipo_proveedor.aplicacion_anulada`. Devuelve el anticipo.
 */

export interface EntradaAnularAplicacionAnticipo {
    aplicacion_id: number
    motivo: string
}

export default class AnularAplicacionAnticipo extends DomainAction<
    EntradaAnularAplicacionAnticipo,
    AnticipoProveedorVista
> {
    readonly nombre = 'compras.anular_aplicacion_anticipo'

    protected async handle(
        input: EntradaAnularAplicacionAnticipo,
        t: Transaccion,
    ): Promise<AnticipoProveedorVista> {
        const aplicacion = (await t.trx
            .from('ledger.anticipos_proveedores_aplicaciones as aa')
            .join('ledger.anticipos_proveedores as ap', 'ap.id', 'aa.anticipo_id')
            .where('aa.id', input.aplicacion_id)
            .select('aa.id', 'aa.anticipo_id', 'aa.compra_id', 'aa.monto', 'ap.empresa_id', 'ap.proveedor_id')
            .first()) as {
            id: number
            anticipo_id: number
            compra_id: number
            monto: string
            empresa_id: number
            proveedor_id: number
        } | null
        if (!aplicacion) throw new NoEncontrado(`La aplicación de anticipo ${input.aplicacion_id} no existe`)
        const empresaId = Number(aplicacion.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        t.fijarEntidad('anticipo_proveedor', Number(aplicacion.anticipo_id))
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [LOCK_COMPRA, aplicacion.compra_id])
        await t.trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [LOCK_ANTICIPO, aplicacion.anticipo_id])
        const previa = await t.trx
            .from('ledger.anticipos_proveedores_aplicaciones_anulaciones')
            .where('aplicacion_id', aplicacion.id)
            .first()
        if (previa) {
            throw new Conflicto(
                `La aplicación ${aplicacion.id} ya está deshecha`,
                'aplicacion_anulada',
                'Aplicación anulada',
            )
        }
        const asiento = await t.trx
            .from('ledger.asientos')
            .where({ origen_tipo: 'aplicacion_anticipo', origen_id: aplicacion.id })
            .whereNull('reversa_de')
            .select('id')
            .firstOrFail()
        const motivo = input.motivo.trim()
        const reverso = await new RevertirAsiento().execute(
            {
                asiento_id: Number(asiento.id),
                motivo: `aplicación ${aplicacion.id} del anticipo ${aplicacion.anticipo_id} deshecha: ${motivo}`,
                por_anulacion: true,
            },
            t.ctx,
            { trx: t.trx },
        )
        await t.trx
            .insertQuery()
            .table('ledger.anticipos_proveedores_aplicaciones_anulaciones')
            .insert({
                aplicacion_id: aplicacion.id,
                asiento_id: reverso.id,
                motivo,
                anulado_por: usuarioDelActor(t.ctx.actor),
            })
        await t.emit('anticipo_proveedor.aplicacion_anulada', {
            aplicacion_id: Number(aplicacion.id),
            anticipo_id: Number(aplicacion.anticipo_id),
            empresa_id: empresaId,
            proveedor_id: Number(aplicacion.proveedor_id),
            compra_id: Number(aplicacion.compra_id),
            monto: aTexto(aplicacion.monto),
            motivo,
        })
        return verAnticipoProveedor(Number(aplicacion.anticipo_id), t.trx)
    }
}
