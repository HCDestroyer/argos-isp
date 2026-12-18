import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { marcaReimpresion } from '#billing/actions/reimprimir_recibo'

/**
 * Reimpresiones registradas del documento de un cobro (diseño Pagos 16 dic, recomendación 5; pedido
 * de A4 del 17 dic: la marca «REIMPRESIÓN» dentro del PDF).
 *
 * Una reimpresión es la fila de `pagos.reimprimir_recibo` en `audit.acciones` (entidad `pago`, resultado
 * `ok`): quién y cuándo. `POST /pagos/:id/recibo/reimpresion` devuelve su id (`reimpresion.id`) y el PDF
 * (`GET /documentos/recibo-cobro/:cobroId?reimpresion_id=`, de A5) la lee con `reimpresionDeCobro`
 * para estampar la marca: así la marca solo sale de una reimpresión que quedó en el historial y no se
 * puede escribir a mano en la URL.
 */

export interface ReimpresionRegistrada {
    /** id de la fila en `audit.acciones` */
    id: number
    pago_id: number
    cobro_id: number | null
    en: Date
    usuario_id: number | null
    usuario_nombre: string | null
    /** «REIMPRESIÓN · 16/12/2026 10:22 · Ana Pérez» (hora de Guatemala) */
    marca: string
}

const ACCION = 'pagos.reimprimir_recibo'

async function leer(
    cliente: QueryClientContract,
    filtro: (q: ReturnType<QueryClientContract['from']>) => void,
): Promise<ReimpresionRegistrada | null> {
    const consulta = cliente
        .from('audit.acciones as a')
        .join('billing.pagos as p', 'p.id', 'a.entidad_id')
        // el mismo criterio que `usuarioDelActor`: usuario, token o agente; un cliente no es usuario
        .leftJoin('core.usuarios as u', (j) =>
            j.on('u.id', 'a.actor_id').andOnIn('a.actor_tipo', ['usuario', 'token', 'agente']),
        )
        .where('a.accion', ACCION)
        .where('a.entidad_tipo', 'pago')
        .where('a.resultado', 'ok')
        .orderBy('a.id', 'desc')
        .select(
            'a.id',
            'a.entidad_id as pago_id',
            'p.cobro_id',
            'a.created_at as en',
            'u.id as usuario_id',
            'u.nombre as usuario_nombre',
        )
    filtro(consulta)
    const fila = (await consulta.first()) as {
        id: number | string
        pago_id: number | string
        cobro_id: number | string | null
        en: Date
        usuario_id: number | string | null
        usuario_nombre: string | null
    } | null
    if (!fila) return null
    return {
        id: Number(fila.id),
        pago_id: Number(fila.pago_id),
        cobro_id: fila.cobro_id === null ? null : Number(fila.cobro_id),
        en: fila.en,
        usuario_id: fila.usuario_id === null ? null : Number(fila.usuario_id),
        usuario_nombre: fila.usuario_nombre,
        marca: marcaReimpresion(new Date(fila.en), fila.usuario_nombre),
    }
}

/** La reimpresión que registró la petición `requestId` sobre el pago (la que acaba de auditarse). */
export function reimpresionDePeticion(
    requestId: string,
    pagoId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ReimpresionRegistrada | null> {
    return leer(cliente, (q) => q.where('a.request_id', requestId).where('a.entidad_id', pagoId))
}

/**
 * La reimpresión `id` si es de un pago de ese cobro (null si no existe, falló o es de otro cobro): lo
 * que el PDF del recibo de cobro estampa como «REIMPRESIÓN».
 */
export function reimpresionDeCobro(
    id: number,
    cobroId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ReimpresionRegistrada | null> {
    return leer(cliente, (q) => q.where('a.id', id).where('p.cobro_id', cobroId))
}
