import db from '@adonisjs/lucid/services/db'
import { NoEncontrado } from '#shared/errores'
import { codificarCursor, decodificarCursor, type Pagina } from '#shared/paginacion'
import { sqlGatewayEfectivo, sqlLimitesRedV4 } from '#network/ocupacion'

/**
 * Mapa IP por IP de una red IPv4 (tablero RedIps) y prefijos IPv6 asignados de un pool.
 *
 * Lectura de alta frecuencia (el panel pide una página de 256 direcciones por cuadro): no pasa por
 * `DomainAction` ni deja fila en `audit.acciones` (no cambia nada; como `listarRedesIpv4`). Sin
 * caché: cada petición lee la base, así que nunca queda desfasada de `ocupacion`.
 *
 * Estados de una dirección (mismas definiciones que `ocupacion.ts`):
 * - `asignada`: hay una asignación vigente (aunque quede fuera del rango o sea el gateway derivado);
 * - `gateway`: el gateway efectivo de la red, sin asignar;
 * - `libre`: dentro del rango que se entrega y sin asignar;
 * - `reservada`: utilizable pero fuera del rango que se entrega.
 * No se listan la dirección de red ni el broadcast (no son utilizables).
 * `suspendido` es solo un filtro: asignadas cuyo servicio está suspendido.
 *
 * Multiempresa: el router es compartido, pero una dirección asignada a un servicio de otra empresa
 * (fuera de `empresas`) sale como `asignada` con `restringida: true` y sin datos del servicio.
 */

export const ESTADOS_MAPA_IPV4 = ['libre', 'asignada', 'reservada', 'gateway', 'suspendido'] as const
export type EstadoMapaIpv4 = (typeof ESTADOS_MAPA_IPV4)[number]

export const LIMITE_MAPA_POR_DEFECTO = 256
export const LIMITE_MAPA_MAXIMO = 1024

export interface FiltrosMapaIpv4 {
    cursor?: string | null
    limit?: number | null
    /** primera dirección a mostrar (salto a un bloque); el cursor manda sobre ella */
    desde?: string | null
    estado?: EstadoMapaIpv4 | null
    /** texto: parte de la IP, usuario PPPoE o nombre del cliente */
    q?: string | null
}

export interface CeldaMapaIpv4 {
    ip: string
    estado: 'libre' | 'asignada' | 'reservada' | 'gateway'
    restringida: boolean
    servicio_id: number | null
    cliente_id: number | null
    cliente_nombre: string | null
    user_ppp: string | null
    plan_nombre: string | null
    tipo_conexion: string | null
    servicio_estado: string | null
    desde: string | null
}

const escaparLike = (t: string) => t.replace(/[\\%_]/g, (c) => `\\${c}`)

export async function mapaRedIpv4(
    redId: number,
    filtros: FiltrosMapaIpv4,
    empresas: number[] | null,
): Promise<Pagina<CeldaMapaIpv4>> {
    const limite = Math.min(Math.max(filtros.limit ?? LIMITE_MAPA_POR_DEFECTO, 1), LIMITE_MAPA_MAXIMO)
    let tras: number | null = null
    if (filtros.cursor) {
        const valor = Number(decodificarCursor(filtros.cursor))
        if (Number.isFinite(valor)) tras = valor + 1
    }
    const donde: string[] = []
    const vals: unknown[] = []
    if (filtros.estado === 'suspendido') {
        donde.push(`x.estado = 'asignada' AND x.servicio_estado = 'suspendido'`)
    } else if (filtros.estado) {
        donde.push('x.estado = ?')
        vals.push(filtros.estado)
    }
    const q = filtros.q?.trim()
    if (q) {
        const patron = `%${escaparLike(q)}%`
        donde.push(
            `(x.ip ILIKE ? OR x.user_ppp ILIKE ? OR x.cliente_nombre ILIKE ? OR x.plan_nombre ILIKE ?)`,
        )
        vals.push(patron, patron, patron, patron)
    }
    const { rows } = (await db.rawQuery(
        `WITH k AS (
            SELECT r.id, k.base, k.primero, k.ultimo, k.ini, k.fin,
                   ${sqlGatewayEfectivo('r')} - k.base AS gw
              FROM network.redes_ipv4 r, LATERAL ${sqlLimitesRedV4('r')} k
             WHERE r.id = ?)
         SELECT x.* FROM (
            SELECT n.off, host(k.base + n.off) AS ip, a.inicio AS asignada_desde,
                   a.id IS NOT NULL AS ocupada,
                   (a.id IS NOT NULL AND (?::bigint[] IS NULL OR s.empresa_id = ANY (?::bigint[]))) AS visible,
                   CASE WHEN a.id IS NOT NULL THEN 'asignada'
                        WHEN n.off = k.gw THEN 'gateway'
                        WHEN n.off BETWEEN k.ini AND k.fin THEN 'libre'
                        ELSE 'reservada' END AS estado,
                   s.id AS servicio_id, s.cliente_id, c.nombre AS cliente_nombre, s.user_ppp,
                   p.nombre AS plan_nombre, s.tipo_conexion, s.estado AS servicio_estado
              FROM k
              CROSS JOIN LATERAL generate_series(
                     GREATEST(COALESCE(?::bigint, (?::inet - k.base), 0), k.primero), k.ultimo) AS n(off)
              LEFT JOIN network.ipv4_asignaciones a
                     ON a.red_id = k.id AND a.fin IS NULL AND a.ip = k.base + n.off
              LEFT JOIN core.servicios s ON s.id = a.servicio_id
              LEFT JOIN core.clientes c ON c.id = s.cliente_id
              LEFT JOIN network.planes p ON p.id = s.plan_id
         ) v
         CROSS JOIN LATERAL (SELECT v.off, v.ip, v.estado, v.asignada_desde, v.visible,
                CASE WHEN v.visible THEN v.servicio_id END AS servicio_id,
                CASE WHEN v.visible THEN v.cliente_id END AS cliente_id,
                CASE WHEN v.visible THEN v.cliente_nombre END AS cliente_nombre,
                CASE WHEN v.visible THEN v.user_ppp END AS user_ppp,
                CASE WHEN v.visible THEN v.plan_nombre END AS plan_nombre,
                CASE WHEN v.visible THEN v.tipo_conexion END AS tipo_conexion,
                CASE WHEN v.visible THEN v.servicio_estado END AS servicio_estado,
                v.ocupada) x
         ${donde.length ? `WHERE ${donde.join(' AND ')}` : ''}
         ORDER BY x.off
         LIMIT ?`,
        [
            redId,
            empresas,
            empresas,
            tras,
            filtros.desde ?? null,
            ...vals,
            limite + 1,
        ] as never,
    )) as { rows: Array<Record<string, unknown>> }
    if (rows.length === 0 && tras === null && !filtros.desde) {
        const existe = await db.from('network.redes_ipv4').where('id', redId).first()
        if (!existe) throw new NoEncontrado(`La red IPv4 ${redId} no existe`)
    }
    const pagina = rows.slice(0, limite)
    const nulo = (v: unknown) => (v === null || v === undefined ? null : v)
    const data: CeldaMapaIpv4[] = pagina.map((r) => ({
        ip: String(r.ip).replace(/\/32$/, ''),
        estado: r.estado as CeldaMapaIpv4['estado'],
        restringida: r.ocupada === true && r.visible !== true,
        servicio_id: r.servicio_id === null ? null : Number(r.servicio_id),
        cliente_id: r.cliente_id === null ? null : Number(r.cliente_id),
        cliente_nombre: nulo(r.cliente_nombre) as string | null,
        user_ppp: nulo(r.user_ppp) as string | null,
        plan_nombre: nulo(r.plan_nombre) as string | null,
        tipo_conexion: nulo(r.tipo_conexion) as string | null,
        servicio_estado: nulo(r.servicio_estado) as string | null,
        desde: r.asignada_desde ? new Date(r.asignada_desde as Date).toISOString() : null,
    }))
    const hayMas = rows.length > limite
    return {
        data,
        nextCursor: hayMas ? codificarCursor(Number(pagina[pagina.length - 1]!.off)) : null,
    }
}

/* ---------------------------------------------------------------- IPv6 */

export interface FiltrosMapaPoolIpv6 {
    cursor?: string | null
    limit?: number | null
    q?: string | null
}

export interface PrefijoMapaIpv6 {
    prefijo: string
    tipo: 'enlace' | 'delegacion'
    restringida: boolean
    servicio_id: number | null
    cliente_id: number | null
    cliente_nombre: string | null
    user_ppp: string | null
    servicio_estado: string | null
    desde: string
}

/**
 * Prefijos IPv6 vigentes que caen dentro de un pool (los libres no se listan: son una cuenta
 * enorme, ya va en `ocupacion`). Orden por id de asignación (estable, nuevas al final).
 */
export async function mapaPoolIpv6(
    poolId: number,
    filtros: FiltrosMapaPoolIpv6,
    empresas: number[] | null,
): Promise<Pagina<PrefijoMapaIpv6>> {
    const limite = Math.min(Math.max(filtros.limit ?? LIMITE_MAPA_POR_DEFECTO, 1), LIMITE_MAPA_MAXIMO)
    const tras = filtros.cursor ? Number(decodificarCursor(filtros.cursor)) : 0
    if (!Number.isFinite(tras)) throw new NoEncontrado('Cursor inválido')
    const pool = await db.from('network.ipv6_pools').where('id', poolId).first()
    if (!pool) throw new NoEncontrado(`El pool IPv6 ${poolId} no existe`)
    const q = filtros.q?.trim()
    const patron = q ? `%${escaparLike(q)}%` : null
    const { rows } = (await db.rawQuery(
        `SELECT x.* FROM (
            SELECT a.id, a.prefijo::text AS prefijo, a.tipo, a.inicio,
                   (?::bigint[] IS NULL OR s.empresa_id = ANY (?::bigint[])) AS visible,
                   s.id AS servicio_id, s.cliente_id, c.nombre AS cliente_nombre, s.user_ppp,
                   s.estado AS servicio_estado
              FROM network.ipv6_asignaciones a
              JOIN network.ipv6_pools po ON po.id = ?
              LEFT JOIN core.servicios s ON s.id = a.servicio_id
              LEFT JOIN core.clientes c ON c.id = s.cliente_id
             WHERE a.fin IS NULL AND a.prefijo <<= po.prefijo AND a.id > ?) x
         WHERE (?::text IS NULL OR x.prefijo ILIKE ?
                OR (x.visible AND (x.user_ppp ILIKE ? OR x.cliente_nombre ILIKE ?)))
         ORDER BY x.id
         LIMIT ?`,
        [empresas, empresas, poolId, tras, patron, patron, patron, patron, limite + 1] as never,
    )) as { rows: Array<Record<string, unknown>> }
    const pagina = rows.slice(0, limite)
    const data: PrefijoMapaIpv6[] = pagina.map((r) => {
        const visible = r.visible === true
        return {
            prefijo: String(r.prefijo),
            tipo: r.tipo as PrefijoMapaIpv6['tipo'],
            restringida: !visible,
            servicio_id: visible && r.servicio_id !== null ? Number(r.servicio_id) : null,
            cliente_id: visible && r.cliente_id !== null ? Number(r.cliente_id) : null,
            cliente_nombre: visible ? ((r.cliente_nombre as string | null) ?? null) : null,
            user_ppp: visible ? ((r.user_ppp as string | null) ?? null) : null,
            servicio_estado: visible ? ((r.servicio_estado as string | null) ?? null) : null,
            desde: new Date(r.inicio as Date).toISOString(),
        }
    })
    return {
        data,
        nextCursor: rows.length > limite ? codificarCursor(Number(pagina[pagina.length - 1]!.id)) : null,
    }
}
