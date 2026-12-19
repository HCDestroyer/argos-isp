/*
|--------------------------------------------------------------------------
| Comprobante adjunto al pago (A3; diseño «Adjuntar comprobante al cobrar», PM 16 dic 2026)
|--------------------------------------------------------------------------
| La foto o el PDF de la boleta, la transferencia o la remesa: se sube aparte, se liga al cobrar
| (`POST /pagos` con `comprobante_adjunto_id`) o después, se reemplaza con motivo y se ve o descarga
| con `pagos.ver_comprobante`. Ver `#billing/pagos_comprobantes`.
*/

import { readFile } from 'node:fs/promises'
import type { HttpContext } from '@adonisjs/core/http'
import { definirRuta, type Ruta } from '#shared/rutas'
import { ValidacionFallida } from '#shared/errores'
import * as v from '#billing/validators'
import { AdjuntoPago, ArchivoComprobante, Pago } from '#billing/esquemas'
import { sinCampos } from '#ledger/validators'
import { exigirAcceso } from '#billing/empresa'
import { dimensionesDePago } from '#billing/pagos'
import { TAMANO_MAXIMO_COMPROBANTE } from '#billing/comprobantes_archivos'
import { ArchivoMuyGrande, archivoComprobantePago, nombreDescarga } from '#billing/pagos_comprobantes'
import SubirAdjuntoPago from '#billing/actions/subir_adjunto_pago'
import AdjuntarComprobantePago from '#billing/actions/adjuntar_comprobante_pago'
import ReemplazarComprobantePago from '#billing/actions/reemplazar_comprobante_pago'

/** Archivo `archivo` del multipart (uno solo); vacío si no vino (la acción responde 422 required). */
async function archivoDelCuerpo(ctx: HttpContext): Promise<{ contenido: Uint8Array; nombre: string | null }> {
    const archivos = ctx.request.files('archivo')
    if (archivos.length > 1) {
        throw new ValidacionFallida([
            { field: 'archivo', message: 'Adjunta un solo archivo: la foto o el PDF', rule: 'unico' },
        ])
    }
    const archivo = archivos[0]
    if (!archivo?.tmpPath) return { contenido: new Uint8Array(), nombre: null }
    if (archivo.size > TAMANO_MAXIMO_COMPROBANTE) throw new ArchivoMuyGrande(archivo.size)
    return { contenido: await readFile(archivo.tmpPath), nombre: archivo.clientName }
}

const ERRORES_ARCHIVO =
    '422 archivo con rule required; 422 archivo_tipo_no_permitido (se revisa la firma: JPG, PNG, WebP o PDF, no la extensión); 422 archivo_muy_grande (más de 5 MB; el panel achica las fotos antes de subir).'

const rutas: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/pagos/adjuntos',
        operacion: 'pagosSubirAdjunto',
        resumen: 'Subir la foto o el PDF del comprobante de un pago (antes de cobrar o de agregarlo)',
        etiqueta: 'pagos',
        permiso: 'pagos.registrar',
        // agregar o reemplazar después el comprobante de un pago ya registrado sube por aquí (A4, 18 dic 2026)
        permisosAlternos: ['pagos.adjuntar_comprobante', 'pagos.reemplazar_comprobante'],
        cuerpo: sinCampos,
        multipart: {
            archivos: {
                archivo:
                    'Foto (JPG, PNG o WebP) o PDF de la boleta, la transferencia o la remesa, hasta 5 MB',
            },
        },
        idempotente: true,
        descripcion: `Acción pagos.subir_adjunto. Sube el archivo aparte para que la barra de avance y «Reintentar» no toquen el cobro; luego se liga con POST /pagos (comprobante_adjunto_id) o POST /pagos/:id/comprobante (adjunto_id). Queda a nombre del usuario y de la empresa activa: solo ese usuario lo liga y solo a un pago de esa empresa. Un adjunto que nadie liga en 24 h lo borra el cron billing.adjuntos_huerfanos. Abre con pagos.registrar, pagos.adjuntar_comprobante o pagos.reemplazar_comprobante (subir no liga nada: cada uso del adjunto pide su propio permiso). ${ERRORES_ARCHIVO}`,
        respuesta: { status: 201, descripcion: 'Adjunto subido', esquema: AdjuntoPago },
        handler: async (ctx) =>
            new SubirAdjuntoPago().execute({ archivo: await archivoDelCuerpo(ctx) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pagos/:id/comprobante',
        operacion: 'pagosAdjuntarComprobante',
        resumen: 'Agregar después el comprobante (foto o PDF) a un pago',
        etiqueta: 'pagos',
        permiso: 'pagos.adjuntar_comprobante',
        cuerpo: v.adjuntarComprobantePagoValidator,
        idempotente: true,
        descripcion:
            'Liga un adjunto de POST /pagos/adjuntos al pago (origen despues; queda en su historial). Solo transferencia, ach, deposito, agente y remesa: otro método 422 comprobante_no_permitido_metodo. 409 pago_con_comprobante si ya tiene uno (se reemplaza con motivo); 409 pago_anulado (se puede ver, no cambiar); 422 adjunto_no_encontrado (no existe, se borró o es de otro usuario u otra empresa); 409 adjunto_usado.',
        respuesta: { status: 200, descripcion: 'Pago con su comprobante', esquema: Pago },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            return new AdjuntarComprobantePago().execute(
                { pago_id: id, adjunto_id: cuerpo.adjunto_id },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/pagos/:id/comprobante/reemplazar',
        operacion: 'pagosReemplazarComprobante',
        resumen: 'Reemplazar con motivo el comprobante de un pago (el anterior queda en el historial)',
        etiqueta: 'pagos',
        permiso: 'pagos.reemplazar_comprobante',
        cuerpo: v.reemplazarComprobantePagoValidator,
        idempotente: true,
        descripcion:
            'El anterior no se borra: pasa a comprobantes_anteriores y se puede ver con ?comprobante_id=. comprobante_id es el vigente que se ve en pantalla: si otra sesión ya lo cambió, 409 comprobante_cambio. 409 pago_sin_comprobante, pago_anulado, adjunto_usado; 422 comprobante_no_permitido_metodo, adjunto_no_encontrado, motivo (5 a 500 caracteres).',
        respuesta: { status: 200, descripcion: 'Pago con el comprobante nuevo', esquema: Pago },
        handler: async (ctx, { cuerpo, params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            return new ReemplazarComprobantePago().execute(
                {
                    pago_id: id,
                    adjunto_id: cuerpo.adjunto_id,
                    comprobante_id: cuerpo.comprobante_id,
                    motivo: cuerpo.motivo,
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/pagos/:id/comprobante',
        operacion: 'pagosVerComprobante',
        resumen: 'Ver o descargar el comprobante (foto o PDF) de un pago',
        etiqueta: 'pagos',
        permiso: 'pagos.ver_comprobante',
        query: v.verComprobantePagoValidator,
        descripcion:
            'Responde el archivo con su Content-Type (image/jpeg, image/png, image/webp o application/pdf), inline o, con descargar=true, attachment. Sin comprobante_id, el vigente; con él, uno anterior del mismo pago. Con el pago anulado sigue respondiendo. Respeta el alcance por caja y la empresa del pago. 404 si el pago no tiene comprobante o el pedido es de otro pago.',
        respuesta: { status: 200, descripcion: 'Archivo', esquema: ArchivoComprobante },
        handler: async (ctx, { params, query }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            const archivo = await archivoComprobantePago(id, query.comprobante_id ?? null)
            const disposicion = query.descargar ? 'attachment' : 'inline'
            ctx.response.header('Content-Type', archivo.tipo)
            ctx.response.header(
                'Content-Disposition',
                `${disposicion}; filename="${nombreDescarga(id, archivo.tipo)}"`,
            )
            ctx.response.header('Cache-Control', 'private, no-store')
            ctx.response.header('X-Content-Type-Options', 'nosniff')
            ctx.response.send(archivo.contenido)
        },
    }),
]

export default rutas
