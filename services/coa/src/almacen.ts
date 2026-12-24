import pg from 'pg'
import { limpiarErroresEnValor } from './error_seguro.ts'
import type { EstadoServicio, ServicioActual } from './decision.ts'
import type { TipoPaquete } from './nas.ts'
import type { FuenteRateLimits } from './registro.ts'

/**
 * Lo que `coa` lee y escribe en Postgres. `coa` no pasa por `apps/api`: lee el estado vigente del
 * servicio y las sesiones abiertas (`network.sesiones`, las escribe `sesiones:worker`), y escribe
 * `audit.red` (cada envío con su respuesta) y, al agotar reintentos, `coa.fallido` en
 * `audit.outbox` en la MISMA transacción que la fila de `audit.red` del último intento.
 */

/**
 * Destino del CoA: el router **de la sesión** (`network.sesiones.router_id`, que el accounting fija
 * por el `NAS-IP-Address` del Start), con su `nas_ip` y su `radius_secret` **actuales**. Así una
 * sesión abierta antes de que el router se registrara por el túnel WireGuard (su `nas_ip` pasó a la
 * IP del túnel, `contratos/conexion-routers.md` §6.4) recibe el CoA por el túnel sin desconectarla.
 * Solo una sesión sin router (`router_id` null: el NAS no estaba dado de alta al abrirla) se resuelve
 * por `sesiones.nas_ip`, como antes.
 *
 * Solo sesiones de `origen = 'accounting'`: las de `sondeo` son de un router sin RADIUS (PPPoE con
 * secrets locales, `contratos/pppoe-local.md`), que no recibe CoA; las maneja el dispatcher de RouterOS.
 */
export interface SesionActiva {
    id: number
    /** IP a la que se envía: la `nas_ip` actual del router de la sesión, o la de la sesión sin router */
    nas_ip: string
    /** `network.sesiones.nas_ip` (la del Start); distinta de `nas_ip` si el router cambió de IP */
    nas_ip_sesion?: string
    acct_session_id: string
    user_ppp: string
    router_id: number | null
    /** `network.routers.radius_secret` cifrado (v1) o null si el NAS no está dado de alta */
    radius_secret: string | null
    prefijo_enlace_v6: string | null
    prefijo_delegado_v6: string | null
}

/** Sesión abierta buscada por id (desconexión manual); puede no tener servicio conocido. */
export interface SesionPorId extends SesionActiva {
    servicio_id: number | null
}

export interface FilaRed {
    tipo: TipoPaquete
    router_id: number | null
    servicio_id: number | null
    comando: Record<string, unknown>
    respuesta: Record<string, unknown>
    ok: boolean
}

export interface CoaFallido {
    servicio_id: number | null
    nas_ip: string
    tipo: TipoPaquete
    error: string
}

export interface Almacen {
    servicio(servicioId: number): Promise<ServicioActual | null>
    /**
     * Sesiones abiertas del servicio (por `servicio_id`: con usuario nuevo la sesión sigue con el viejo).
     * `antesDelEvento`: solo las abiertas antes de ese evento del outbox (una entrega repetida no corta
     * la sesión que ya reconectó con las credenciales nuevas).
     */
    sesionesActivas(servicioId: number, opciones?: { antesDelEvento?: string }): Promise<SesionActiva[]>
    /** La sesión si sigue abierta (sin `fin`); null si no existe o ya terminó. */
    sesionAbierta(sesionId: number): Promise<SesionPorId | null>
    /** true si el evento ya terminó para esa sesión (ACK, NAK o reintentos agotados). */
    yaProcesado(eventoId: string, servicioId: number | null, sesionId: number): Promise<boolean>
    /**
     * Router caído (`README.md`, «Router caído»): si el último envío con respuesta o sin ella (sin
     * contar los `nas_caido`) a ese router en los últimos `ventanaMs` terminó en `timeout` o `error` y
     * el router no dio señales después (`network.routers_contacto`), devuelve la hora de ese intento;
     * si no, null. Sale de `audit.red`: vale igual con varias copias de `coa`.
     */
    nasCaido(routerId: number | null, nasIp: string, ventanaMs: number): Promise<string | null>
    /** Registra un envío; con `fallido`, además emite `coa.fallido` en la misma transacción. */
    registrar(fila: FilaRed, fallido?: { payload: CoaFallido; requestId: string | null }): Promise<void>
    /**
     * Empresa de demostración (`core.empresas.es_demo`, `apps/api/app/shared/empresa_demo.ts`): true si
     * el servicio es de una empresa demo o el router lo es (su empresa sugerida). A su NAS no se le
     * manda nada nunca. Opcional para los almacenes de prueba (sin el método: nunca es demo).
     */
    empresaDemo?(servicioId: number | null, routerId: number | null): Promise<boolean>
}

export class AlmacenPg implements Almacen {
    readonly pool: pg.Pool
    readonly #rateLimits: FuenteRateLimits | null

    /**
     * `rateLimits`: de dónde salen las cadenas completas de `Mikrotik-Rate-Limit` (Redis
     * `aaa:user:*` y, si falta, la API interna; `registro.ts`). Sin fuente, los CoA de velocidad fallan.
     */
    constructor(config: pg.PoolConfig, rateLimits: FuenteRateLimits | null = null) {
        this.pool = new pg.Pool({ max: 5, ...config })
        this.#rateLimits = rateLimits
        this.pool.on('error', () => {
            // Una conexión inactiva que se cae no debe tumbar el proceso; la siguiente consulta reconecta.
        })
    }

    async servicio(servicioId: number): Promise<ServicioActual | null> {
        const { rows } = await this.pool.query<{
            user_ppp: string | null
            estado: EstadoServicio
            control_velocidad: 'simple' | 'arbol_pcq' | null
            con_excepcion: boolean
        }>(
            `SELECT s.user_ppp, s.estado, r.control_velocidad,
                    (pr.estrategia_velocidad IS NOT NULL) AS con_excepcion
             FROM core.servicios s
             LEFT JOIN network.routers r ON r.id = s.router_id
             LEFT JOIN network.planes_routers pr ON pr.plan_id = s.plan_id AND pr.router_id = s.router_id
             WHERE s.id = $1`,
            [servicioId],
        )
        const fila = rows[0]
        if (!fila) return null
        const control = fila.control_velocidad === 'arbol_pcq' ? 'arbol_pcq' : 'simple'
        const servicio: ServicioActual = {
            servicio_id: servicioId,
            estado: fila.estado,
            rate_limit: null,
            rate_limit_limitado: null,
            control_velocidad: control,
            ...(fila.user_ppp ? {} : { sin_pppoe: true }),
        }
        // Solo activo y limitado llevan rate-limit por CoA; sin user_ppp no hay sesión PPPoE; en
        // `arbol_pcq` la velocidad no viaja por RADIUS (la ponen las listas del árbol).
        if ((fila.estado !== 'activo' && fila.estado !== 'limitado') || !fila.user_ppp) return servicio
        // Un plan con estrategia propia en el router (contratos/control-velocidad.md) puede no ir por árbol.
        if (control === 'arbol_pcq' && !fila.con_excepcion) return servicio
        if (!this.#rateLimits) return { ...servicio, error_rate_limit: 'coa sin fuente de rate-limit' }
        const r = await this.#rateLimits.obtener(servicioId, fila.user_ppp)
        // El control del router sale de Postgres (vigente); la aplicación efectiva (con la excepción del
        // plan), del registro que mantiene A1.
        if (!r.ok) return { ...servicio, error_rate_limit: r.error }
        const aplicacion = r.valor.aplicacion
        return {
            ...servicio,
            ...r.valor,
            control_velocidad: aplicacion ? (aplicacion === 'arbol_pcq' ? 'arbol_pcq' : 'simple') : control,
        }
    }

    async sesionesActivas(
        servicioId: number,
        opciones: { antesDelEvento?: string } = {},
    ): Promise<SesionActiva[]> {
        // Id del outbox (lo publica el relay); si no es un id numérico o no existe, no se filtra.
        const evento = /^\d+$/.test(opciones.antesDelEvento ?? '') ? opciones.antesDelEvento! : null
        const { rows } = await this.pool.query<SesionActiva>(
            `SELECT ses.id::int AS id, COALESCE(host(r.nas_ip), host(ses.nas_ip)) AS nas_ip,
                    host(ses.nas_ip) AS nas_ip_sesion, ses.acct_session_id, ses.user_ppp,
                    r.id::int AS router_id, r.radius_secret,
                    ses.prefijo_enlace_v6::text AS prefijo_enlace_v6,
                    ses.prefijo_delegado_v6::text AS prefijo_delegado_v6
             FROM network.sesiones ses
             LEFT JOIN network.routers r ON r.id = COALESCE(
                 ses.router_id,
                 (SELECT r2.id FROM network.routers r2 WHERE r2.nas_ip = ses.nas_ip ORDER BY r2.id LIMIT 1)
             )
             WHERE ses.servicio_id = $1 AND ses.fin IS NULL AND ses.origen = 'accounting'
               AND ($2::bigint IS NULL OR ses.inicio <= COALESCE(
                   (SELECT o.created_at FROM audit.outbox o WHERE o.id = $2::bigint), 'infinity'))
             ORDER BY ses.inicio`,
            [servicioId, evento],
        )
        return rows
    }

    async sesionAbierta(sesionId: number): Promise<SesionPorId | null> {
        const { rows } = await this.pool.query<SesionPorId>(
            `SELECT ses.id::int AS id, ses.servicio_id::int AS servicio_id,
                    COALESCE(host(r.nas_ip), host(ses.nas_ip)) AS nas_ip, host(ses.nas_ip) AS nas_ip_sesion,
                    ses.acct_session_id, ses.user_ppp, r.id::int AS router_id, r.radius_secret,
                    ses.prefijo_enlace_v6::text AS prefijo_enlace_v6,
                    ses.prefijo_delegado_v6::text AS prefijo_delegado_v6
             FROM network.sesiones ses
             LEFT JOIN network.routers r ON r.id = COALESCE(
                 ses.router_id,
                 (SELECT r2.id FROM network.routers r2 WHERE r2.nas_ip = ses.nas_ip ORDER BY r2.id LIMIT 1)
             )
             WHERE ses.id = $1 AND ses.fin IS NULL AND ses.origen = 'accounting'`,
            [sesionId],
        )
        return rows[0] ?? null
    }

    async yaProcesado(eventoId: string, servicioId: number | null, sesionId: number): Promise<boolean> {
        // `servicio_id = $3` usa el índice `red_servicio`; null solo en desconexiones manuales.
        const servicio = servicioId === null ? 'servicio_id IS NULL' : 'servicio_id = $3'
        const { rowCount } = await this.pool.query(
            `SELECT 1 FROM audit.red
             WHERE ${servicio} AND comando->>'evento_id' = $1 AND (comando->>'sesion_id')::bigint = $2
               AND (ok OR (respuesta->>'final')::boolean)
             LIMIT 1`,
            servicioId === null ? [eventoId, sesionId] : [eventoId, sesionId, servicioId],
        )
        return (rowCount ?? 0) > 0
    }

    async nasCaido(routerId: number | null, nasIp: string, ventanaMs: number): Promise<string | null> {
        const destino =
            routerId === null ? `r.router_id IS NULL AND r.comando->>'nas_ip' = $1` : 'r.router_id = $1'
        const { rows } = await this.pool.query<{ desde: Date; resultado: string; contacto: Date | null }>(
            `SELECT r.created_at AS desde, r.respuesta->>'resultado' AS resultado,
                    rc.ultimo_contacto AS contacto
               FROM audit.red r
               LEFT JOIN network.routers_contacto rc ON rc.router_id = r.router_id
              WHERE ${destino}
                AND r.tipo IN ('coa', 'disconnect')
                AND r.created_at > now() - make_interval(secs => $2::double precision)
                AND r.respuesta->>'final' = 'true'
                AND r.respuesta->>'resultado' IN ('ack', 'nak', 'timeout', 'error')
              ORDER BY r.created_at DESC, r.id DESC
              LIMIT 1`,
            [routerId === null ? nasIp : routerId, ventanaMs / 1000],
        )
        const ultimo = rows[0]
        if (!ultimo || (ultimo.resultado !== 'timeout' && ultimo.resultado !== 'error')) return null
        if (ultimo.contacto && ultimo.contacto > ultimo.desde) return null
        return ultimo.desde.toISOString()
    }

    async registrar(
        fila: FilaRed,
        fallido?: { payload: CoaFallido; requestId: string | null },
    ): Promise<void> {
        const cliente = await this.pool.connect()
        try {
            await cliente.query('BEGIN')
            await cliente.query(
                `INSERT INTO audit.red (tipo, router_id, servicio_id, comando, respuesta, ok)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [
                    fila.tipo,
                    fila.router_id,
                    fila.servicio_id,
                    fila.comando,
                    // nunca SQL ni secretos en audit.red ni en coa.fallido (copia de #shared/error_seguro)
                    limpiarErroresEnValor(fila.respuesta),
                    fila.ok,
                ],
            )
            if (fallido) {
                await cliente.query(
                    `INSERT INTO audit.outbox (evento, payload, request_id) VALUES ('coa.fallido', $1, $2)`,
                    [limpiarErroresEnValor(fallido.payload), fallido.requestId],
                )
            }
            await cliente.query('COMMIT')
        } catch (e) {
            await cliente.query('ROLLBACK').catch(() => {})
            throw e
        } finally {
            cliente.release()
        }
    }

    async empresaDemo(servicioId: number | null, routerId: number | null): Promise<boolean> {
        if (servicioId === null && routerId === null) return false
        const { rows } = await this.pool.query<{ demo: boolean }>(
            `SELECT EXISTS (
                 SELECT 1 FROM core.servicios s JOIN core.empresas e ON e.id = s.empresa_id
                  WHERE s.id = $1 AND e.es_demo
                 UNION ALL
                 SELECT 1 FROM network.routers r JOIN core.empresas e ON e.id = r.empresa_sugerida_id
                  WHERE r.id = $2 AND e.es_demo
             ) AS demo`,
            [servicioId, routerId],
        )
        return rows[0]?.demo === true
    }

    async cerrar(): Promise<void> {
        await this.pool.end()
    }
}
