import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { solicitarDesconexion, type SesionDesconectable } from '#network/sesiones/desconexion'

export interface EntradaReintentarCoa {
    router_id: number
    /**
     * `reconciliar`: el reconciliador acaba de leer el router por su API (respondió).
     * `recuperado`: el cron de recuperación; solo las sesiones de un router que volvió a dar señales
     * (`network.routers_contacto.ultimo_contacto`, por accounting o sondeo) después del último intento.
     */
    origen: 'reconciliar' | 'recuperado'
}

export interface SalidaReintentarCoa {
    router_id: number
    /** sesiones a las que se pidió el Disconnect otra vez */
    sesiones: number[]
}

/** Motivo de `sesion.desconexion_solicitada` cuando el CoA o Disconnect anterior no tuvo respuesta. */
export const MOTIVO_COA_PENDIENTE = 'coa_pendiente'

/** Resultados de `coa` que no son una respuesta del NAS: el router no estaba al otro lado. */
const SIN_RESPUESTA = ['timeout', 'error', 'nas_caido']

/**
 * Sesiones abiertas (`origen = accounting`) cuyo último CoA o Disconnect terminó sin respuesta del
 * NAS (`timeout`, `error` o `nas_caido` en `audit.red`, después de abrirse la sesión) y a las que aún
 * no se les pidió el Disconnect de recuperación. Con `router_id`, solo las de ese router; con
 * `exigirContacto`, solo si el router dio señales después de ese último intento.
 */
export async function sesionesConCoaPendiente(
    cliente: QueryClientContract,
    opciones: { routerId?: number; exigirContacto: boolean; bloquear?: boolean },
): Promise<Array<SesionDesconectable & { router_id: number }>> {
    const { rows } = (await cliente.rawQuery(
        `SELECT s.id::int AS id, s.servicio_id::int AS servicio_id, host(s.nas_ip) AS nas_ip,
                s.acct_session_id, s.user_ppp, s.fin, s.origen, s.router_id::int AS router_id
           FROM network.sesiones s
           JOIN LATERAL (
                SELECT r.created_at, r.ok, r.respuesta->>'resultado' AS resultado
                  FROM audit.red r
                 WHERE r.router_id = s.router_id
                   AND r.tipo IN ('coa', 'disconnect')
                   AND r.created_at >= s.inicio
                   AND r.comando->>'sesion_id' = s.id::text
                   AND r.respuesta->>'final' = 'true'
                 ORDER BY r.created_at DESC, r.id DESC
                 LIMIT 1) u ON true
           LEFT JOIN network.routers_contacto rc ON rc.router_id = s.router_id
          WHERE s.fin IS NULL
            AND s.origen = 'accounting'
            AND s.router_id IS NOT NULL
            ${opciones.routerId === undefined ? '' : 'AND s.router_id = ?'}
            AND NOT u.ok
            AND u.resultado IN (${SIN_RESPUESTA.map((r) => `'${r}'`).join(', ')})
            AND (NOT ?::boolean OR rc.ultimo_contacto > u.created_at)
            AND NOT EXISTS (
                SELECT 1 FROM audit.outbox o
                 WHERE o.evento = 'sesion.desconexion_solicitada'
                   AND o.created_at >= s.inicio
                   AND o.payload->>'sesion_id' = s.id::text
                   AND o.payload->>'motivo' = ?)
          ORDER BY s.router_id, s.id
          ${opciones.bloquear ? 'FOR UPDATE OF s' : ''}`,
        [
            ...(opciones.routerId === undefined ? [] : [opciones.routerId]),
            opciones.exigirContacto,
            MOTIVO_COA_PENDIENTE,
        ],
    )) as { rows: Array<SesionDesconectable & { router_id: number }> }
    return rows
}

/** Routers con alguna sesión pendiente que ya volvieron a dar señales (cron `recuperar`). */
export async function routersConCoaPendiente(cliente: QueryClientContract): Promise<number[]> {
    const sesiones = await sesionesConCoaPendiente(cliente, { exigirContacto: true })
    return [...new Set(sesiones.map((s) => Number(s.router_id)))]
}

/**
 * Limpieza tras un router caído (`services/coa`, «Router caído»): `coa` reintenta un CoA o
 * Disconnect pocas veces con backoff, emite `coa.fallido` una vez y, mientras el router no responda,
 * no le vuelve a enviar (`nas_caido`). Cuando el router vuelve (el reconciliador lo leyó o el cron
 * `recuperar` ve su contacto), esta acción pide **un** Disconnect (`sesion.desconexion_solicitada`,
 * motivo `coa_pendiente`) a cada sesión que quedó sin su CoA o Disconnect: al reconectar, `aaa`
 * entrega el estado vigente (velocidad, suspensión, IP, prefijo o router nuevo).
 *
 * Una sola vez por sesión: si ese Disconnect tampoco tiene respuesta, queda su `coa.fallido` y no
 * se insiste (nunca un bucle contra un NAS que no contesta). Solo deja fila en `audit.acciones`
 * cuando pidió alguna desconexión (una pasada sin pendientes no es una acción de nadie).
 */
export default class ReintentarCoaPendiente extends DomainAction<EntradaReintentarCoa, SalidaReintentarCoa> {
    readonly nombre = 'sesiones.reintentar_coa'

    protected auditarExito(salida: SalidaReintentarCoa): boolean {
        return salida.sesiones.length > 0
    }

    protected async handle(input: EntradaReintentarCoa, t: Transaccion): Promise<SalidaReintentarCoa> {
        t.fijarEntidad('router', input.router_id)
        const sesiones = await sesionesConCoaPendiente(t.trx, {
            routerId: input.router_id,
            exigirContacto: input.origen === 'recuperado',
            bloquear: true,
        })
        for (const sesion of sesiones) await solicitarDesconexion(t, sesion, MOTIVO_COA_PENDIENTE)
        return { router_id: input.router_id, sesiones: sesiones.map((s) => s.id) }
    }
}
