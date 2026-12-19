import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ContextoAccion } from '#shared/contexto'
import { usuarioDelActor } from '#shared/contexto'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import {
    archivosPagos,
    nuevaRutaAdjunto,
    sha256De,
    validarArchivoAdjunto,
    type AdjuntoPagoVista,
} from '#billing/pagos_comprobantes'

/**
 * `pagos.subir_adjunto` (`POST /pagos/adjuntos`, multipart `archivo`): sube la foto o el PDF del
 * comprobante antes de ligarlo a un pago (diseño «Adjuntar comprobante al cobrar», 16 dic 2026). Así la
 * barra de avance y «Reintentar» no tocan el cobro. La ruta la abre `pagos.registrar` (adjuntar en el
 * cobro) o, como alternos, `pagos.adjuntar_comprobante` y `pagos.reemplazar_comprobante` (agregar o
 * reemplazar después; cada uso del adjunto vuelve a pedir su propio permiso).
 *
 * - Tipo por la firma (JPG, PNG, WebP o PDF; 422 `archivo_tipo_no_permitido`) y hasta 5 MB (422
 *   `archivo_muy_grande`). El navegador achica las fotos antes de subir (respuesta 2 del PM).
 * - El archivo va al almacenamiento compartido (`pagos/AAAA/MM/<uuid>.<ext>`) antes de la fila; si la
 *   fila falla, se borra. La fila guarda empresa activa y usuario: solo ese usuario lo liga, y solo a
 *   un pago de esa empresa.
 * - Sin evento: no cambia el estado de nada ni mueve dinero. Un adjunto que nadie usa lo borra el
 *   cron `billing.adjuntos`.
 */

export interface EntradaSubirAdjuntoPago {
    archivo: { contenido: Uint8Array; nombre?: string | null }
}

/** En la auditoría: nombre y bytes, nunca el contenido. */
class ArchivoAuditable {
    constructor(
        readonly contenido: Uint8Array,
        readonly nombre: string | null,
    ) {}

    toJSON() {
        return { nombre: this.nombre, bytes: this.contenido.length }
    }
}

function nombreLimpio(nombre: string | null | undefined): string | null {
    // eslint-disable-next-line no-control-regex
    const limpio = (nombre ?? '').replace(/[\u0000-\u001f\u007f"\\/]/g, '').trim()
    return limpio ? limpio.slice(0, 255) : null
}

export default class SubirAdjuntoPago extends DomainAction<EntradaSubirAdjuntoPago, AdjuntoPagoVista> {
    readonly nombre = 'pagos.subir_adjunto'

    override execute(
        input: EntradaSubirAdjuntoPago,
        ctx: ContextoAccion,
        opciones: { trx?: TransactionClientContract } = {},
    ): Promise<AdjuntoPagoVista> {
        const archivo = input.archivo
            ? new ArchivoAuditable(input.archivo.contenido, nombreLimpio(input.archivo.nombre))
            : input.archivo
        return super.execute({ archivo }, ctx, opciones)
    }

    protected async handle(input: EntradaSubirAdjuntoPago, t: Transaccion): Promise<AdjuntoPagoVista> {
        const contenido = input.archivo?.contenido
        const tipo = validarArchivoAdjunto(contenido)
        const bytes = contenido!
        const sha256 = sha256De(bytes)
        const nombre = input.archivo.nombre ?? null
        const empresaId = t.ctx.empresaId ?? null
        if (empresaId !== null) t.fijarEmpresa(empresaId)
        const ruta = nuevaRutaAdjunto(tipo)
        await archivosPagos.guardar(ruta, bytes, { tipo })
        try {
            const [fila] = (await t.trx
                .table('billing.pagos_adjuntos')
                .insert({
                    empresa_id: empresaId,
                    subido_por: usuarioDelActor(t.ctx.actor),
                    ruta,
                    tipo,
                    tamano: bytes.length,
                    sha256,
                    nombre,
                })
                .returning('id')) as Array<{ id: number }>
            const id = Number(fila!.id)
            t.fijarEntidad('pago_adjunto', id)
            t.anotarAuditoria({ archivo: { tipo, tamano: bytes.length, sha256 } })
            return { adjunto_id: id, nombre, tipo, tamano: bytes.length, sha256 }
        } catch (error) {
            await archivosPagos.borrar(ruta).catch(() => {})
            throw error
        }
    }
}
