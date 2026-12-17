import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado } from '#shared/errores'
import { aTexto } from '#ledger/dinero'

/**
 * Historial de un pago (pestaña «Historial» de la ficha, diseño Pagos 16 dic): qué pasó, quién,
 * desde qué caja y turno y cuándo, con el permiso `pagos.ver` (la bitácora completa pide
 * `bitacora.ver`, que el cajero no tiene).
 *
 * Fuentes, de la más antigua a la más reciente:
 * - El cobro (`pagos.registrar`): sale del propio pago (su caja, su turno y quién lo registró), porque
 *   un cobro repartido por empresa deja una sola fila de auditoría con el primer pago como entidad.
 * - Las acciones auditadas con éxito sobre el pago (`audit.acciones`, entidad `pago`): anular, mover,
 *   cerrar diferencia, reimprimir el recibo… y la aprobación del comprobante que lo generó.
 * - Los movimientos que hizo la anulación de una factura (`pagos_reasignaciones` con origen
 *   `anulacion_factura`), que se auditan con la factura como entidad.
 *
 * Nada sensible: de la entrada solo salen `motivo`, `monto` y las facturas; el `request_id` y el canal
 * van aparte, en `tecnico` («Detalle técnico» plegado). Caja y turno de una acción posterior al cobro:
 * el turno que tenía abierto quien la hizo en ese momento (null si no tenía).
 */

export interface EntradaHistorialPago {
    /** `pagos.registrar`, `pagos.anular`, `pagos.desaplicar`, `pagos.reasignar`, `pagos.reimprimir_recibo`… */
    accion: string
    /** texto para la persona: «Cobro registrado», «Pago anulado», «Recibo reimpreso»… */
    titulo: string
    actor: { tipo: string; id: number | null; nombre: string | null }
    caja: { id: number; nombre: string } | null
    turno_id: number | null
    /** motivo, monto y facturas cuando la acción los trae (nunca otros datos de la entrada) */
    detalle: {
        motivo: string | null
        monto: string | null
        factura_id: number | null
        factura_destino_id: number | null
    }
    en: Date
    tecnico: { canal: string | null; request_id: string | null }
}

const TITULOS: Record<string, string> = {
    'pagos.registrar': 'Cobro registrado',
    'pagos.anular': 'Pago anulado',
    'pagos.desaplicar': 'Movido a saldo a favor',
    'pagos.reasignar': 'Movido a otra factura',
    'pagos.cerrar_diferencia': 'Diferencia cerrada',
    'pagos.reimprimir_recibo': 'Recibo reimpreso',
    'pagos.adjuntar_comprobante': 'Comprobante agregado',
    'pagos.reemplazar_comprobante': 'Comprobante reemplazado',
    'comprobantes.aprobar': 'Comprobante aprobado',
    'facturas.anular': 'Movido al anular la factura',
}

interface FilaHistorial {
    accion: string
    actor_tipo: string
    actor_id: number | null
    actor_nombre: string | null
    canal: string | null
    request_id: string | null
    entrada: Record<string, unknown> | null
    caja_id: number | null
    caja_nombre: string | null
    turno_id: number | null
    created_at: Date
}

/** Turno que tenía abierto el usuario en ese momento (SQL lateral sobre `x.actor_id` y `x.created_at`). */
const TURNO_DEL_ACTOR = `LEFT JOIN LATERAL (
    SELECT t.id AS turno_id, t.caja_id, c.nombre AS caja_nombre
      FROM ledger.cajas_turnos t JOIN ledger.cajas c ON c.id = t.caja_id
     WHERE x.actor_tipo <> 'cliente' AND t.abierto_por = x.actor_id
       AND t.abierto_en <= x.created_at AND (t.cerrado_en IS NULL OR t.cerrado_en >= x.created_at)
     ORDER BY t.abierto_en DESC LIMIT 1
) tu ON true`

function texto(v: unknown): string | null {
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}

function entero(v: unknown): number | null {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN
    return Number.isInteger(n) && n > 0 ? n : null
}

export async function historialDePago(
    pagoId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<EntradaHistorialPago[]> {
    const pago = (await cliente.from('billing.pagos').where('id', pagoId).select('id').first()) as {
        id: number
    } | null
    if (!pago) throw new NoEncontrado(`El pago ${pagoId} no existe`)

    const { rows } = (await cliente.rawQuery(
        `WITH eventos AS (
            -- el cobro, desde el propio pago (un cobro repartido audita solo su primer pago)
            SELECT 'pagos.registrar' AS accion,
                   CASE WHEN p.registrado_por IS NULL THEN 'sistema' ELSE 'usuario' END AS actor_tipo,
                   p.registrado_por AS actor_id,
                   (SELECT jsonb_build_object('monto', p.monto::text)) AS entrada,
                   (SELECT a.canal FROM audit.acciones a
                     WHERE a.accion = 'pagos.registrar' AND a.entidad_tipo = 'pago' AND a.resultado = 'ok'
                       AND (a.entidad_id = p.id OR a.entidad_id IN (SELECT o.id FROM billing.pagos o
                                                                     WHERE o.cobro_id = p.cobro_id))
                     ORDER BY a.id LIMIT 1) AS canal,
                   (SELECT a.request_id FROM audit.acciones a
                     WHERE a.accion = 'pagos.registrar' AND a.entidad_tipo = 'pago' AND a.resultado = 'ok'
                       AND (a.entidad_id = p.id OR a.entidad_id IN (SELECT o.id FROM billing.pagos o
                                                                     WHERE o.cobro_id = p.cobro_id))
                     ORDER BY a.id LIMIT 1) AS request_id,
                   p.caja_id AS caja_fija, p.turno_id AS turno_fijo, p.created_at, 0 AS orden
              FROM billing.pagos p WHERE p.id = ?
            UNION ALL
            SELECT a.accion, a.actor_tipo, a.actor_id, a.entrada, a.canal, a.request_id,
                   NULL, NULL, a.created_at, 1
              FROM audit.acciones a
             WHERE a.resultado = 'ok' AND a.accion <> 'pagos.registrar'
               AND ((a.entidad_tipo = 'pago' AND a.entidad_id = ?)
                    OR (a.entidad_tipo = 'comprobante' AND a.accion = 'comprobantes.aprobar'
                        AND a.entidad_id IN (SELECT co.id FROM billing.comprobantes co WHERE co.pago_id = ?)))
            UNION ALL
            SELECT 'facturas.anular', CASE WHEN r.creado_por IS NULL THEN 'sistema' ELSE 'usuario' END,
                   r.creado_por,
                   jsonb_build_object('motivo', r.motivo, 'monto', r.monto::text, 'factura_id', r.factura_origen_id,
                                      'factura_destino_id', r.factura_destino_id),
                   NULL, NULL, NULL, NULL, r.created_at, 2
              FROM billing.pagos_reasignaciones r
             WHERE r.pago_id = ? AND r.origen = 'anulacion_factura'
        )
        SELECT x.accion, x.actor_tipo, x.actor_id,
               coalesce(u.nombre, cl.nombre) AS actor_nombre,
               x.canal, x.request_id, x.entrada,
               coalesce(x.caja_fija, tu.caja_id) AS caja_id,
               coalesce(cf.nombre, tu.caja_nombre) AS caja_nombre,
               CASE WHEN x.orden = 0 THEN x.turno_fijo ELSE tu.turno_id END AS turno_id,
               x.created_at
          FROM eventos x
          LEFT JOIN core.usuarios u ON u.id = x.actor_id AND x.actor_tipo <> 'cliente'
          LEFT JOIN core.clientes cl ON cl.id = x.actor_id AND x.actor_tipo = 'cliente'
          LEFT JOIN ledger.cajas cf ON cf.id = x.caja_fija
          ${TURNO_DEL_ACTOR}
         ORDER BY x.created_at ASC, x.orden ASC`,
        [pagoId, pagoId, pagoId, pagoId],
    )) as { rows: FilaHistorial[] }

    return rows.map((f) => {
        const entrada = f.entrada ?? {}
        const monto = texto(entrada.monto)
        return {
            accion: f.accion,
            titulo: TITULOS[f.accion] ?? f.accion,
            actor: {
                tipo: f.actor_tipo,
                id: f.actor_id === null ? null : Number(f.actor_id),
                nombre: f.actor_nombre,
            },
            caja:
                f.caja_id === null
                    ? null
                    : { id: Number(f.caja_id), nombre: f.caja_nombre ?? `Caja ${f.caja_id}` },
            // el turno de una acción posterior solo si la hizo desde una caja; el del cobro, el del pago
            turno_id: f.turno_id === null ? null : Number(f.turno_id),
            detalle: {
                motivo: texto(entrada.motivo),
                monto: monto && /^-?\d+(\.\d+)?$/.test(monto) ? aTexto(monto) : null,
                factura_id: entero(entrada.factura_id),
                factura_destino_id: entero(entrada.factura_destino_id),
            },
            en: f.created_at,
            tecnico: { canal: f.canal, request_id: f.request_id },
        }
    })
}
