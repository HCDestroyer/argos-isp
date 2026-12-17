import { DomainAction, type Transaccion } from '#shared/domain_action'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { Conflicto, ValidacionFallida } from '#shared/errores'
import { verPago, type PagoVista } from '#billing/pagos'
import {
    bloquearPago,
    comprobanteVigenteId,
    exigirPagoAdjuntable,
    ligarAdjunto,
} from '#billing/pagos_comprobantes'

/**
 * `pagos.reemplazar_comprobante` (`POST /pagos/:id/comprobante/reemplazar`): cambia el comprobante de
 * un pago por otro archivo con motivo (respuesta 1 del PM, 16 dic 2026: foto borrosa o de otro pago).
 * El anterior no se borra: queda en `comprobantes_anteriores` del pago como reemplazado y se puede ver.
 *
 * - `comprobante_id` es el vigente que la persona vio: si ya cambió, 409 `comprobante_cambio` (otra
 *   sesión lo reemplazó antes; recarga).
 * - 409 `pago_sin_comprobante` si no tiene (se agrega con `pagos.adjuntar_comprobante`); 409
 *   `pago_anulado`; 422 `comprobante_no_permitido_metodo`, `adjunto_no_encontrado`; 409 `adjunto_usado`.
 * - Auditada con el pago como entidad, el motivo, el archivo nuevo y el reemplazado. Sin evento.
 */

export interface EntradaReemplazarComprobantePago {
    pago_id: number
    adjunto_id: number
    comprobante_id: number
    motivo: string
}

export default class ReemplazarComprobantePago extends DomainAction<
    EntradaReemplazarComprobantePago,
    PagoVista
> {
    readonly nombre = 'pagos.reemplazar_comprobante'

    protected async handle(input: EntradaReemplazarComprobantePago, t: Transaccion): Promise<PagoVista> {
        t.fijarEntidad('pago', input.pago_id)
        const motivo = input.motivo?.trim() ?? ''
        if (motivo.length < 5 || motivo.length > 500) {
            throw new ValidacionFallida([
                { field: 'motivo', message: 'Escribe el motivo (5 a 500 caracteres)', rule: 'motivo' },
            ])
        }
        const pago = await bloquearPago(t.trx, input.pago_id)
        exigirAccesoEmpresa(t.ctx, pago.empresa_id)
        t.fijarEmpresa(pago.empresa_id)
        exigirPagoAdjuntable(pago)
        const vigente = await comprobanteVigenteId(t.trx, pago.id)
        if (vigente === null) {
            throw new Conflicto(
                `El pago ${pago.id} no tiene comprobante; agrégalo en lugar de reemplazarlo`,
                'pago_sin_comprobante',
                'Pago sin comprobante',
            )
        }
        if (vigente !== input.comprobante_id) {
            throw new Conflicto(
                `El comprobante del pago ${pago.id} cambió en otra sesión; recarga y vuelve a intentar`,
                'comprobante_cambio',
                'Comprobante cambió',
            )
        }
        const { id, adjunto } = await ligarAdjunto(t.trx, t.ctx, {
            pago,
            adjunto_id: input.adjunto_id,
            campo: 'adjunto_id',
            origen: 'reemplazo',
            reemplaza_id: vigente,
            motivo,
        })
        t.anotarAuditoria({
            comprobante_id: id,
            reemplaza_id: vigente,
            origen: 'reemplazo',
            archivo: { tipo: adjunto.tipo, tamano: adjunto.tamano, sha256: adjunto.sha256 },
        })
        return verPago(pago.id, t.trx)
    }
}
