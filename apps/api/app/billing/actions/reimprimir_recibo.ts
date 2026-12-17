import { DomainAction, type Transaccion } from '#shared/domain_action'
import { usuarioDelActor } from '#shared/contexto'
import { NoEncontrado } from '#shared/errores'
import { exigirAccesoEmpresa } from '#shared/empresa_activa'
import { ZONA_NEGOCIO } from '#ledger/fechas'
import { documentoDePago, type DocumentoPago } from '#billing/pago_acciones'

/**
 * `pagos.reimprimir_recibo` (`POST /pagos/:id/recibo/reimpresion`, permiso `pagos.ver`): reimprimir el
 * documento del cobro deja registro y la copia sale marcada (diseño Pagos 16 dic, recomendación 5:
 * nivel 0, sin confirmación, porque no cambia nada).
 *
 * - No cambia el pago ni mueve dinero: no emite evento. Su fila en `audit.acciones` (entidad `pago`)
 *   es el registro de quién y cuándo reimprimió, y sale en `GET /pagos/:id/historial`.
 * - `marca` es el texto que el panel imprime en la copia: «REIMPRESIÓN · 16/12/2026 10:22 · Ana Pérez»
 *   (fecha y hora de Guatemala; el nombre de quien reimprime, o «Sistema»).
 * - `documento`: `recibo` (Recibo de pago #N, caja sin factura), `comprobante_cobro` (GET /cobros/:id)
 *   o `pago` (pago sin cobro de caja: en línea, banco, comprobante).
 * - Un pago anulado también se reimprime (el panel le pone además el sello «Anulado»).
 */

export interface EntradaReimprimirRecibo {
    pago_id: number
    /** formato elegido en la ventana (por defecto el de la caja); solo se audita */
    formato?: 'ticket' | 'carta' | null
}

export interface ResultadoReimprimirRecibo {
    pago_id: number
    documento: DocumentoPago
    recibo_numero: number | null
    cobro_id: number | null
    reimpresion: {
        en: Date
        usuario_id: number | null
        usuario_nombre: string | null
        marca: string
    }
}

const FORMATO_MARCA = new Intl.DateTimeFormat('es-GT', {
    timeZone: ZONA_NEGOCIO,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
})

export function marcaReimpresion(en: Date, nombre: string | null): string {
    const partes = Object.fromEntries(FORMATO_MARCA.formatToParts(en).map((p) => [p.type, p.value]))
    const fecha = `${partes.day}/${partes.month}/${partes.year} ${partes.hour}:${partes.minute}`
    return `REIMPRESIÓN · ${fecha} · ${nombre ?? 'Sistema'}`
}

export default class ReimprimirRecibo extends DomainAction<
    EntradaReimprimirRecibo,
    ResultadoReimprimirRecibo
> {
    readonly nombre = 'pagos.reimprimir_recibo'

    protected async handle(
        input: EntradaReimprimirRecibo,
        t: Transaccion,
    ): Promise<ResultadoReimprimirRecibo> {
        t.fijarEntidad('pago', input.pago_id)
        const pago = (await t.trx
            .from('billing.pagos as p')
            .leftJoin('billing.recibos as r', 'r.pago_id', 'p.id')
            .where('p.id', input.pago_id)
            .select('p.id', 'p.empresa_id', 'p.cobro_id', 'r.numero as recibo_numero')
            .first()) as {
            id: number
            empresa_id: number
            cobro_id: number | null
            recibo_numero: number | null
        } | null
        if (!pago) throw new NoEncontrado(`El pago ${input.pago_id} no existe`)
        const empresaId = Number(pago.empresa_id)
        exigirAccesoEmpresa(t.ctx, empresaId)
        t.fijarEmpresa(empresaId)

        const usuarioId = usuarioDelActor(t.ctx.actor)
        const usuario = usuarioId
            ? ((await t.trx.from('core.usuarios').where('id', usuarioId).select('nombre').first()) as {
                  nombre: string
              } | null)
            : null
        const { rows } = (await t.trx.rawQuery('SELECT now() AS en')) as { rows: Array<{ en: Date }> }
        const en = rows[0]!.en
        const reciboNumero = pago.recibo_numero === null ? null : Number(pago.recibo_numero)
        const cobroId = pago.cobro_id === null ? null : Number(pago.cobro_id)
        return {
            pago_id: Number(pago.id),
            documento: documentoDePago({ recibo_numero: reciboNumero, cobro_id: cobroId }),
            recibo_numero: reciboNumero,
            cobro_id: cobroId,
            reimpresion: {
                en,
                usuario_id: usuarioId,
                usuario_nombre: usuario?.nombre ?? null,
                marca: marcaReimpresion(en, usuario?.nombre ?? null),
            },
        }
    }
}
