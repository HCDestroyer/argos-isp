import { DomainAction, type Transaccion } from '#shared/domain_action'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { Conflicto } from '#shared/errores'
import { verPago, type PagoVista } from '#billing/pagos'
import {
    bloquearPago,
    comprobanteVigenteId,
    exigirPagoAdjuntable,
    ligarAdjunto,
} from '#billing/pagos_comprobantes'

/**
 * `pagos.adjuntar_comprobante` (`POST /pagos/:id/comprobante`): agrega después del cobro la foto o el
 * PDF del comprobante (subido antes con `POST /pagos/adjuntos`) a un pago que no tiene (diseño
 * «Adjuntar comprobante al cobrar», 16 dic 2026: «se puede agregar también después»).
 *
 * - Solo transferencia, ACH, depósito, agente y remesa (422 `comprobante_no_permitido_metodo`).
 * - 409 `pago_anulado`; 409 `pago_con_comprobante` si ya tiene uno (se reemplaza con motivo,
 *   `pagos.reemplazar_comprobante`); 422 `adjunto_no_encontrado` si el adjunto no existe o es de otro
 *   usuario u otra empresa; 409 `adjunto_usado` si ya es el comprobante de un pago.
 * - Auditada con el pago como entidad (sale en su historial), el archivo (tipo, tamaño, sha256) y el
 *   origen `despues`. Sin evento: no cambia el estado del pago ni mueve dinero.
 */

export interface EntradaAdjuntarComprobantePago {
    pago_id: number
    adjunto_id: number
}

export default class AdjuntarComprobantePago extends DomainAction<EntradaAdjuntarComprobantePago, PagoVista> {
    readonly nombre = 'pagos.adjuntar_comprobante'

    protected async handle(input: EntradaAdjuntarComprobantePago, t: Transaccion): Promise<PagoVista> {
        t.fijarEntidad('pago', input.pago_id)
        const pago = await bloquearPago(t.trx, input.pago_id)
        exigirAccesoEmpresa(t.ctx, pago.empresa_id)
        t.fijarEmpresa(pago.empresa_id)
        exigirPagoAdjuntable(pago)
        if ((await comprobanteVigenteId(t.trx, pago.id)) !== null) {
            throw new Conflicto(
                `El pago ${pago.id} ya tiene comprobante; para cambiarlo, reemplázalo con un motivo`,
                'pago_con_comprobante',
                'Pago con comprobante',
            )
        }
        const { id, adjunto } = await ligarAdjunto(t.trx, t.ctx, {
            pago,
            adjunto_id: input.adjunto_id,
            campo: 'adjunto_id',
            origen: 'despues',
        })
        t.anotarAuditoria({
            comprobante_id: id,
            origen: 'despues',
            archivo: { tipo: adjunto.tipo, tamano: adjunto.tamano, sha256: adjunto.sha256 },
        })
        return verPago(pago.id, t.trx)
    }
}
