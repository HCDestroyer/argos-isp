import PDFDocument from 'pdfkit'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { formatearDinero } from '#fiscal/libros_pdf'
import { ZONA_NEGOCIO } from '#ledger/fechas'
import { dec } from '#ledger/dinero'
import { verFactura } from '#billing/facturas'
import { documentoDeFactura, type DocumentoFactura } from '#billing/factura_acciones'

/**
 * PDF único de una factura (`GET /facturas/:id/pdf`, tablero `PlanFacturaAcciones`): lo que se imprime
 * y lo que se envía al cliente.
 *
 * - `factura_sat`: el PDF que devolvió el certificador (`fiscal.dte.pdf`); si no devolvió, una
 *   representación con serie, número y autorización.
 * - `recibo`: «Recibo de pago #N · No es factura» (cobrada en una caja sin factura).
 * - `aviso_cobro`: «Aviso de cobro» (aún sin DTE: se certifica al cobrarla).
 * - `factura`: la empresa no usa factura electrónica (o cargo no facturable).
 * - Una anulada lleva el sello «ANULADA».
 *
 * Se genera con `pdfkit` (el motor de los reportes y los libros): sin dependencias nuevas.
 */

export interface PdfFactura {
    documento: DocumentoFactura
    nombre: string
    contenido: Buffer
}

const TITULOS: Record<DocumentoFactura, string> = {
    factura_sat: 'Factura',
    recibo: 'Recibo de pago',
    aviso_cobro: 'Aviso de cobro',
    factura: 'Factura',
}

function fechaGt(valor: Date | string | null | undefined): string {
    if (!valor) return ''
    const d =
        typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)
            ? DateTime.fromISO(valor, { zone: ZONA_NEGOCIO })
            : DateTime.fromJSDate(new Date(valor)).setZone(ZONA_NEGOCIO)
    return d.toFormat('dd/MM/yyyy')
}

export async function pdfDeFactura(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<PdfFactura> {
    const f = await verFactura(id, cliente)
    const documento = documentoDeFactura(f)
    const numero = f.fel_serie && f.fel_numero ? `${f.fel_serie}-${f.fel_numero}` : `#${f.id}`
    if (documento === 'factura_sat' && f.dte_id) {
        const dte = (await cliente.from('fiscal.dte').where('id', f.dte_id).select('pdf').first()) as {
            pdf: string | null
        } | null
        if (dte?.pdf && f.estado !== 'anulada') {
            return { documento, nombre: `factura-${numero}.pdf`, contenido: Buffer.from(dte.pdf, 'base64') }
        }
    }
    const receptor = (await cliente
        .from('core.clientes')
        .where('id', f.cliente_id)
        .select('nombre', 'nombre_fiscal', 'nit_cui', 'direccion_fiscal')
        .first()) as {
        nombre: string
        nombre_fiscal: string | null
        nit_cui: string | null
        direccion_fiscal: string | null
    }
    const contenido = await dibujar({
        documento,
        numero: documento === 'recibo' ? `Recibo #${f.recibo_numero}` : numero,
        f,
        receptor,
    })
    const prefijo = documento === 'recibo' ? 'recibo' : documento === 'aviso_cobro' ? 'aviso' : 'factura'
    return { documento, nombre: `${prefijo}-${f.id}.pdf`, contenido }
}

function dibujar(datos: {
    documento: DocumentoFactura
    numero: string
    f: Awaited<ReturnType<typeof verFactura>>
    receptor: {
        nombre: string
        nombre_fiscal: string | null
        nit_cui: string | null
        direccion_fiscal: string | null
    }
}): Promise<Buffer> {
    const { f, documento, receptor } = datos
    const doc = new PDFDocument({
        size: 'LETTER',
        margin: 40,
        info: {
            Title: `${TITULOS[documento]} ${datos.numero}`,
            Author: f.empresa_nombre,
            Producer: 'ArgosIsp',
        },
    })
    const partes: Buffer[] = []
    const listo = new Promise<Buffer>((resolve, reject) => {
        doc.on('data', (p: Buffer) => partes.push(p))
        doc.on('end', () => resolve(Buffer.concat(partes)))
        doc.on('error', reject)
    })
    const e = f.emisor
    doc.font('Helvetica-Bold')
        .fontSize(14)
        .text(e.razon_social ?? e.nombre_comercial ?? f.empresa_nombre)
    doc.font('Helvetica').fontSize(9)
    if (e.nombre_comercial && e.nombre_comercial !== e.razon_social) doc.text(e.nombre_comercial)
    if (e.nit) doc.text(`NIT ${e.nit}`)
    const direccion = [e.direccion_fiscal, e.municipio, e.departamento].filter(Boolean).join(', ')
    if (direccion) doc.text(direccion)
    doc.moveDown()
    doc.font('Helvetica-Bold').fontSize(16).text(`${TITULOS[documento]} ${datos.numero}`)
    doc.font('Helvetica').fontSize(9)
    if (documento === 'recibo') doc.text('No es factura. Comprobante de pago sin validez fiscal.')
    if (documento === 'aviso_cobro') doc.text('Aviso de cobro: la factura electrónica se emite al pagar.')
    if (documento === 'factura_sat' && f.fel_uuid) doc.text(`Autorización SAT: ${f.fel_uuid}`)
    doc.text(`Emitida: ${fechaGt(f.emitida_en)}   Vence: ${fechaGt(f.vence_en)}`)
    doc.moveDown()
    doc.font('Helvetica-Bold').text('Cliente')
    doc.font('Helvetica').text(receptor.nombre_fiscal ?? receptor.nombre)
    doc.text(`NIT ${receptor.nit_cui ?? 'CF'}`)
    if (receptor.direccion_fiscal) doc.text(receptor.direccion_fiscal)
    doc.moveDown()

    const x = [40, 330, 400, 480]
    const fila = (valores: string[], negrita = false) => {
        const y = doc.y
        doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
        doc.text(valores[0] ?? '', x[0]!, y, { width: 285 })
        const alto = doc.y
        valores.slice(1).forEach((v, i) => doc.text(v, x[i + 1]!, y, { width: 70, align: 'right' }))
        doc.y = Math.max(alto, y + 12)
        doc.x = 40
    }
    fila(['Descripción', 'Cantidad', 'Precio', 'Total'], true)
    for (const l of f.lineas as Array<{
        concepto: string
        cantidad: string
        precio_unitario: string
        total: string
    }>) {
        fila([
            l.concepto,
            String(dec(l.cantidad)),
            formatearDinero(l.precio_unitario),
            formatearDinero(l.total),
        ])
    }
    doc.moveDown()
    const saldo = dec(f.total).minus(dec(f.pagado))
    for (const [etiqueta, valor] of [
        ['Subtotal', f.subtotal],
        ['IVA', f.iva],
        ['Total', f.total],
        ['Pagado', f.pagado],
        ['Saldo', saldo.toFixed(2)],
    ] as const) {
        fila([etiqueta, '', '', `Q ${formatearDinero(valor)}`], etiqueta === 'Total' || etiqueta === 'Saldo')
    }
    if (f.estado === 'anulada') {
        doc.save()
        doc.rotate(-30, { origin: [306, 400] })
        doc.font('Helvetica-Bold').fontSize(72).fillColor('#dc2626', 0.35).text('ANULADA', 120, 360)
        doc.restore()
        doc.fillColor('black', 1).font('Helvetica').fontSize(9)
        doc.text(`Anulada el ${fechaGt(f.anulada_en ?? null)}: ${f.motivo_anulacion ?? ''}`, 40, 700)
    }
    doc.end()
    return listo
}
