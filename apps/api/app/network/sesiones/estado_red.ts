import db from '@adonisjs/lucid/services/db'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'
import { filtrarPorAlcance, permite, type Alcance, type FiltrosDimension } from '#core/acl'
import { sqlOcupacionRedV4, sumarOcupaciones, type Ocupacion } from '#network/ocupacion'

/**
 * `GET /routers/estado-red` (lista de routers del panel, A4): conteos de sesiones y ocupación IPv4
 * de una página de routers en cuatro consultas, en lugar de pedir `GET /routers/:id/resumen-sesiones`
 * y `GET /routers/:id/direccionamiento` por cada router cada minuto.
 *
 * - Routers: los mismos que `GET /routers` (alcance de `routers.ver` y empresa activa), por `id`
 *   descendente con cursor.
 * - `sesiones`: mismas cifras que `resumen-sesiones` (`servicios`, `con_sesion_activa`,
 *   `sesiones_activas`), con el alcance de `sesiones.ver` sobre los servicios. null si quien consulta
 *   no tiene `sesiones.ver` o el router queda fuera de ese alcance.
 * - `ocupacion_ipv4` y `redes_ipv4`: igual que `direccionamiento` (las redes de gestión no suman en
 *   la ocupación, pero salen en la lista con `uso: gestion`).
 */

export interface SesionesRouterEstado {
    /** Servicios PPPoE no retirados ni pendientes de instalación (alcance de `sesiones.ver`) */
    servicios: number
    /** De esos, cuántos tienen una sesión abierta */
    con_sesion_activa: number
    /** Sesiones abiertas en el router (incluye `user_ppp` desconocidos) */
    sesiones_activas: number
}

export interface RedIpv4Estado {
    id: number
    nombre: string | null
    cidr: string
    uso: 'clientes' | 'publica' | 'gestion'
    ocupacion: Ocupacion
}

export interface EstadoRedRouter {
    router_id: number
    sesiones: SesionesRouterEstado | null
    ocupacion_ipv4: Ocupacion
    redes_ipv4: RedIpv4Estado[]
}

const dimensionesServicio: FiltrosDimension = {
    router: (q, ids) => q.whereIn('s.router_id', ids),
    zona: (q, ids) => q.whereIn('c.zona_id', ids),
}

export async function estadoRedRouters(
    filtros: OpcionesPaginacion & { activo?: boolean },
    /** alcance de `routers.ver` (el de la ruta) */
    alcance: Alcance | undefined,
    /** alcance de `sesiones.ver`; null = sin el permiso (sin conteos de sesiones) */
    alcanceSesiones: Alcance | undefined | null,
    /** `empresasDeLaLista` (null = sin filtro) */
    empresas: number[] | null = null,
): Promise<Pagina<EstadoRedRouter>> {
    // Misma selección que `listarRouters` (consultas/routers.ts), solo con el id.
    const consulta = db.from('network.routers').select(db.raw('id::int AS id'))
    if (filtros.activo !== undefined) consulta.where('activo', filtros.activo)
    filtrarPorAlcance(consulta, alcance, { router: (q, ids) => q.whereIn('id', ids) })
    filtrarPorEmpresa(consulta, empresas, (q, ids) =>
        q.where((w) =>
            w
                .whereNull('network.routers.empresa_sugerida_id')
                .orWhereIn('network.routers.empresa_sugerida_id', ids)
                .orWhereExists((s) =>
                    s
                        .from('core.servicios as s_em')
                        .whereRaw('s_em.router_id = network.routers.id')
                        .whereIn('s_em.empresa_id', ids),
                ),
        ),
    )
    const pagina = await paginar<{ id: number }>(consulta, filtros)
    const ids = pagina.data.map((r) => Number(r.id))
    if (ids.length === 0) return { data: [], nextCursor: pagina.nextCursor }

    const conSesiones =
        alcanceSesiones === null ? [] : ids.filter((id) => permite(alcanceSesiones, { router: [id] }))
    const [servicios, abiertas, redes] = await Promise.all([
        serviciosPorRouter(conSesiones, alcanceSesiones ?? undefined, empresas),
        sesionesAbiertasPorRouter(conSesiones),
        redesPorRouter(ids),
    ])

    return {
        nextCursor: pagina.nextCursor,
        data: ids.map((id) => {
            const propias = redes.get(id) ?? []
            const conteo = servicios.get(id)
            return {
                router_id: id,
                sesiones: conSesiones.includes(id)
                    ? {
                          servicios: conteo?.servicios ?? 0,
                          con_sesion_activa: conteo?.con_sesion_activa ?? 0,
                          sesiones_activas: abiertas.get(id) ?? 0,
                      }
                    : null,
                ocupacion_ipv4: sumarOcupaciones(
                    propias.filter((r) => r.uso !== 'gestion').map((r) => r.ocupacion),
                ),
                redes_ipv4: propias,
            }
        }),
    }
}

async function serviciosPorRouter(
    routers: number[],
    alcance: Alcance | undefined,
    empresas: number[] | null,
): Promise<Map<number, { servicios: number; con_sesion_activa: number }>> {
    if (routers.length === 0) return new Map()
    const consulta = db
        .from('core.servicios as s')
        .join('core.clientes as c', 'c.id', 's.cliente_id')
        .whereIn('s.router_id', routers)
        .where('s.tipo_conexion', 'pppoe')
        .whereNotIn('s.estado', ['retirado', 'pendiente_instalacion'])
        .groupBy('s.router_id')
        .select(
            db.raw('s.router_id::int AS router_id'),
            db.raw('count(*)::int AS servicios'),
            db.raw(
                `(count(*) FILTER (WHERE EXISTS (
                    SELECT 1 FROM network.sesiones a WHERE a.servicio_id = s.id AND a.fin IS NULL
                )))::int AS con_sesion_activa`,
            ),
        )
    filtrarPorAlcance(consulta, alcance, dimensionesServicio)
    filtrarPorEmpresa(consulta, empresas, (q, ids) => q.whereIn('s.empresa_id', ids))
    const filas = (await consulta) as Array<{
        router_id: number
        servicios: number
        con_sesion_activa: number
    }>
    return new Map(filas.map((f) => [Number(f.router_id), f]))
}

/** Índice parcial `sesiones_router_activa`. */
async function sesionesAbiertasPorRouter(routers: number[]): Promise<Map<number, number>> {
    if (routers.length === 0) return new Map()
    const filas = (await db
        .from('network.sesiones')
        .whereIn('router_id', routers)
        .whereNull('fin')
        .groupBy('router_id')
        .select(db.raw('router_id::int AS router_id'), db.raw('count(*)::int AS n'))) as Array<{
        router_id: number
        n: number
    }>
    return new Map(filas.map((f) => [Number(f.router_id), Number(f.n)]))
}

async function redesPorRouter(routers: number[]): Promise<Map<number, RedIpv4Estado[]>> {
    const filas = (await db
        .from('network.redes_ipv4 as r')
        .whereIn('r.router_id', routers)
        .orderBy('r.router_id')
        .orderBy('r.cidr')
        .select(
            db.raw('r.id::int AS id'),
            db.raw('r.router_id::int AS router_id'),
            'r.nombre',
            db.raw('r.cidr::text AS cidr'),
            db.raw(
                `CASE WHEN r.gestion THEN 'gestion' WHEN r.publica THEN 'publica' ELSE 'clientes' END AS uso`,
            ),
            db.raw(`${sqlOcupacionRedV4('r')} AS ocupacion`),
        )) as Array<RedIpv4Estado & { router_id: number }>
    const mapa = new Map<number, RedIpv4Estado[]>()
    for (const { router_id: routerId, ...red } of filas) {
        const lista = mapa.get(Number(routerId)) ?? []
        lista.push(red)
        mapa.set(Number(routerId), lista)
    }
    return mapa
}
