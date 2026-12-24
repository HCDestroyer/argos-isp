import { DETALLE_EMPRESA_DEMO, esEmpresaDemo } from '#shared/empresa_demo'
import vine from '@vinejs/vine'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, ReglaNegocio } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { pdfDeFactura } from '#billing/factura_pdf'
import type { DocumentoFactura } from '#billing/factura_acciones'
import { transporteReportes } from '#billing/reportes/correo'

/**
 * `facturas.enviar` (`POST /facturas/:id/enviar`, permiso `facturas.enviar`; tablero
 * `PlanFacturaAcciones`, pregunta 5 del PM): manda al cliente el PDF de `GET /facturas/:id/pdf` (la
 * factura de la SAT, el aviso de cobro o el recibo de pago, según el caso).
 *
 * - **Correo**: al `correo` pedido o al del cliente, por el SMTP de notificaciones de la empresa (el
 *   mismo transporte con adjunto de los reportes programados). Sale dentro de la transacción.
 * - **WhatsApp**: hoy no se puede. La mensajería de Iris (contrato Iris 0.6.0 §6) solo manda avisos
 *   por código de plantilla y sin adjunto; no hay plantilla para mandar un documento. El canal responde
 *   `no_disponible` con el motivo y el correo sale igual. Pedido a Iris en `.claude/integration/a3.md`.
 * - No cambia estado ni emite evento; queda en la auditoría (`audit.acciones`, entidad la factura).
 * - 409 `factura_anulada` (una anulada solo se imprime), 409 `factura_rechazada_sat` y
 *   `factura_certificando` (hasta que se certifique). 422 `envio_fallido` si ningún canal salió
 *   (`errors[]` por canal: sin correo, SMTP apagado o con error, WhatsApp no disponible).
 */

export const CANALES_ENVIO_FACTURA = ['correo', 'whatsapp'] as const
export type CanalEnvioFactura = (typeof CANALES_ENVIO_FACTURA)[number]

export interface EntradaEnviarFactura {
    factura_id: number
    canales?: CanalEnvioFactura[] | null
    /** otro correo (si no, el del cliente) */
    correo?: string | null
}

export interface ResultadoEnvioFactura {
    factura_id: number
    documento: DocumentoFactura
    enviado: boolean
    canales: Array<{
        canal: CanalEnvioFactura
        estado: 'enviado' | 'no_disponible' | 'sin_destino' | 'fallido'
        destino: string | null
        detalle: string | null
    }>
}

const validarCorreo = vine.compile(vine.object({ correo: vine.string().trim().email() }))

const MOTIVO_WHATSAPP =
    'La mensajería de Iris aún no manda documentos (solo avisos por plantilla): se envió por correo'

export default class EnviarFactura extends DomainAction<EntradaEnviarFactura, ResultadoEnvioFactura> {
    readonly nombre = 'facturas.enviar'

    protected async handle(input: EntradaEnviarFactura, t: Transaccion): Promise<ResultadoEnvioFactura> {
        t.fijarEntidad('factura', input.factura_id)
        const f = (await t.trx
            .from('billing.facturas as f')
            .join('core.clientes as c', 'c.id', 'f.cliente_id')
            .join('core.empresas as e', 'e.id', 'f.empresa_id')
            .where('f.id', input.factura_id)
            .select('f.id', 'f.empresa_id', 'f.estado', 'c.email', 'c.nombre', 'e.nombre_comercial')
            .first()) as {
            id: number
            empresa_id: number
            estado: string
            email: string | null
            nombre: string
            nombre_comercial: string
        } | null
        if (!f) throw new NoEncontrado(`La factura ${input.factura_id} no existe`)
        const empresaId = Number(f.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)
        if (f.estado === 'anulada') {
            throw new ReglaNegocio(`La factura ${f.id} está anulada: solo se imprime`, 'factura_anulada')
        }
        const dte = (await t.trx
            .from('fiscal.dte')
            .where('documento_id', f.id)
            .where('documento_tipo', 'factura')
            .orderByRaw(`(estado = 'rechazado'), id desc`)
            .select('estado')
            .first()) as { estado: string } | null
        if (dte?.estado === 'rechazado') {
            throw new ReglaNegocio(
                `La SAT rechazó la factura ${f.id}: se envía cuando se certifique`,
                'factura_rechazada_sat',
            )
        }
        if (dte && ['pendiente', 'enviando', 'error_temporal', 'contingencia'].includes(dte.estado)) {
            throw new ReglaNegocio(`La factura ${f.id} se está certificando`, 'factura_certificando')
        }

        const pdf = await pdfDeFactura(f.id, t.trx)
        const canales = [
            ...new Set(input.canales?.length ? input.canales : (['correo'] as CanalEnvioFactura[])),
        ]
        const resultado: ResultadoEnvioFactura['canales'] = []
        // empresa de demostración (`#shared/empresa_demo`): la factura no sale por ningún canal
        const demo = await esEmpresaDemo(empresaId, t.trx)
        for (const canal of canales) {
            if (demo) {
                resultado.push({
                    canal,
                    estado: 'no_disponible',
                    destino: null,
                    detalle: DETALLE_EMPRESA_DEMO,
                })
                continue
            }
            if (canal === 'whatsapp') {
                resultado.push({ canal, estado: 'no_disponible', destino: null, detalle: MOTIVO_WHATSAPP })
                continue
            }
            let destino = input.correo?.trim() || f.email?.trim() || null
            if (destino) {
                try {
                    const valido = await validarCorreo.validate({ correo: destino })
                    destino = valido.correo
                } catch {
                    resultado.push({
                        canal,
                        estado: 'sin_destino',
                        destino,
                        detalle: 'El correo no es válido',
                    })
                    continue
                }
            }
            if (!destino) {
                resultado.push({
                    canal,
                    estado: 'sin_destino',
                    destino: null,
                    detalle: 'El cliente no tiene correo',
                })
                continue
            }
            try {
                const transporte = await transporteReportes(empresaId)
                await transporte.enviar({
                    para: destino,
                    asunto: `${tituloDocumento(pdf.documento)} de ${f.nombre_comercial}`,
                    texto: `Hola, ${f.nombre}:\n\nTe enviamos ${articulo(pdf.documento)} en el archivo adjunto.\n\n${f.nombre_comercial}`,
                    remitenteNombre: f.nombre_comercial,
                    adjunto: { nombre: pdf.nombre, contenido: pdf.contenido, tipo: 'application/pdf' },
                })
                resultado.push({ canal, estado: 'enviado', destino, detalle: null })
            } catch (error) {
                resultado.push({
                    canal,
                    estado: 'fallido',
                    destino,
                    detalle: mensajeErrorSeguro(error),
                })
            }
        }
        const enviado = resultado.some((r) => r.estado === 'enviado')
        if (!enviado) {
            throw new ReglaNegocio(
                `No se pudo enviar la factura ${f.id} por ningún canal`,
                'envio_fallido',
                resultado.map((r) => ({
                    field: r.canal,
                    message: r.detalle ?? r.estado,
                    rule: r.estado,
                })),
            )
        }
        return { factura_id: Number(f.id), documento: pdf.documento, enviado, canales: resultado }
    }
}

function tituloDocumento(d: DocumentoFactura): string {
    return d === 'recibo' ? 'Recibo de pago' : d === 'aviso_cobro' ? 'Aviso de cobro' : 'Factura'
}

function articulo(d: DocumentoFactura): string {
    return d === 'recibo' ? 'tu recibo de pago' : d === 'aviso_cobro' ? 'tu aviso de cobro' : 'tu factura'
}
