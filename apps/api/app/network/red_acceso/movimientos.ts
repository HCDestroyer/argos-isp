import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado } from '#shared/errores'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'
import type { ContextoAccion, Actor } from '#shared/contexto'
import { routersPendientes } from '#network/routeros/dispatcher'
import { sqlOcupacionRedV4 } from '#network/ocupacion'
import { sqlContactoRouter } from '#network/contacto_router'
import { filtrarPorAlcance, type Alcance } from '#core/acl'
import { filtrarPorEmpresa } from '#shared/empresa_activa'

/**
 * Movimientos de un punto de acceso a otro router (`contratos/antenas.md` §8): lecturas, cupo de los
 * rangos y el contexto del job. Las escrituras viven en las acciones `puntos_acceso.mover_router`,
 * `puntos_acceso.mover_servicio` y `puntos_acceso.cerrar_movimiento`.
 */

export type ResultadoServicioMovido = 'pendiente' | 'movido' | 'fallido'

export interface MovimientoVista {
    id: number
    punto_acceso_id: number
    de_router_id: number | null
    a_router_id: number
    rango: { modo: 'red' | 'automatico' | 'mover_red' | 'sin_rango'; red_ids: number[] }
    motivo: string
    estado: 'en_curso' | 'terminado' | 'con_fallos'
    total: number
    movidos: number
    fallidos: number
    pendientes: number
    ip_publica_pendiente: number
    /** routers anteriores marcados pendientes en `routeros` (no respondieron): se limpian al volver */
    limpieza_pendiente: number[]
    servicios: Array<{
        servicio_id: number
        codigo: string | null
        cliente_id: number
        cliente_nombre: string
        de_router_id: number | null
        ipv4_anterior: string | null
        ipv4_nueva: string | null
        resultado: ResultadoServicioMovido
        motivo: string | null
        ip_publica_pendiente: boolean
    }>
    iniciado_por: number | null
    created_at: string
    terminado_en: string | null
}

export async function verMovimiento(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<MovimientoVista> {
    const fila = (await cliente
        .from('network.puntos_acceso_movimientos')
        .where('id', id)
        .select(
            'id',
            'punto_acceso_id',
            'de_router_id',
            'a_router_id',
            'rango',
            'motivo',
            'estado',
            'iniciado_por',
            'created_at',
            'terminado_en',
        )
        .first()) as Record<string, unknown> | null
    if (!fila) throw new NoEncontrado(`El movimiento ${id} no existe`)
    const servicios = (await cliente
        .from('network.puntos_acceso_movimientos_servicios as ms')
        .join('core.servicios as s', 's.id', 'ms.servicio_id')
        .join('core.clientes as c', 'c.id', 's.cliente_id')
        .where('ms.movimiento_id', id)
        .orderBy('ms.servicio_id')
        .select(
            'ms.servicio_id',
            's.codigo',
            's.cliente_id',
            'c.nombre as cliente_nombre',
            'ms.de_router_id',
            'ms.resultado',
            'ms.motivo',
            cliente.raw('host(ms.ipv4_anterior) AS ipv4_anterior'),
            cliente.raw('host(ms.ipv4_nueva) AS ipv4_nueva'),
            cliente.raw(
                `(ms.resultado = 'movido' AND s.ip_publica_pendiente_desde IS NOT NULL) AS ip_publica_pendiente`,
            ),
        )) as MovimientoVista['servicios']
    const lista = servicios.map((s) => ({
        ...s,
        servicio_id: Number(s.servicio_id),
        cliente_id: Number(s.cliente_id),
        de_router_id: s.de_router_id === null ? null : Number(s.de_router_id),
    }))
    const de = [...new Set(lista.map((s) => s.de_router_id).filter((r): r is number => r !== null))]
    let pendientesRed: number[] = []
    try {
        pendientesRed = await routersPendientes()
    } catch {
        // sin Redis no se sabe: la lista queda vacía (la limpieza la hace igual el reconciliador)
    }
    return {
        id: Number(fila.id),
        punto_acceso_id: Number(fila.punto_acceso_id),
        de_router_id: fila.de_router_id === null ? null : Number(fila.de_router_id),
        a_router_id: Number(fila.a_router_id),
        rango: fila.rango as MovimientoVista['rango'],
        motivo: String(fila.motivo),
        estado: fila.estado as MovimientoVista['estado'],
        total: lista.length,
        movidos: lista.filter((s) => s.resultado === 'movido').length,
        fallidos: lista.filter((s) => s.resultado === 'fallido').length,
        pendientes: lista.filter((s) => s.resultado === 'pendiente').length,
        ip_publica_pendiente: lista.filter((s) => s.ip_publica_pendiente).length,
        limpieza_pendiente: de.filter((r) => pendientesRed.includes(r)),
        servicios: lista,
        iniciado_por: fila.iniciado_por === null ? null : Number(fila.iniciado_por),
        created_at: fila.created_at as string,
        terminado_en: (fila.terminado_en as string | null) ?? null,
    }
}

/** Fila de `GET /puntos-acceso/:id/movimientos`: el movimiento con sus cuentas, sin la lista de servicios. */
export interface MovimientoResumen {
    id: number
    punto_acceso_id: number
    de_router_id: number | null
    de_router_nombre: string | null
    a_router_id: number
    a_router_nombre: string | null
    motivo: string
    estado: MovimientoVista['estado']
    total: number
    movidos: number
    fallidos: number
    pendientes: number
    ip_publica_pendiente: number
    iniciado_por: number | null
    iniciado_por_nombre: string | null
    created_at: string
    terminado_en: string | null
}

const CUENTAS_MOVIMIENTO = `
    (SELECT count(*)::int FROM network.puntos_acceso_movimientos_servicios ms WHERE ms.movimiento_id = m.id) AS total,
    (SELECT count(*)::int FROM network.puntos_acceso_movimientos_servicios ms
      WHERE ms.movimiento_id = m.id AND ms.resultado = 'movido') AS movidos,
    (SELECT count(*)::int FROM network.puntos_acceso_movimientos_servicios ms
      WHERE ms.movimiento_id = m.id AND ms.resultado = 'fallido') AS fallidos,
    (SELECT count(*)::int FROM network.puntos_acceso_movimientos_servicios ms
      WHERE ms.movimiento_id = m.id AND ms.resultado = 'pendiente') AS pendientes,
    (SELECT count(*)::int FROM network.puntos_acceso_movimientos_servicios ms
       JOIN core.servicios s ON s.id = ms.servicio_id
      WHERE ms.movimiento_id = m.id AND ms.resultado = 'movido'
        AND s.ip_publica_pendiente_desde IS NOT NULL) AS ip_publica_pendiente`

/**
 * Movimientos de un punto, el más reciente primero (cursor sobre `id`). Desde el historial de la antena
 * se llega a uno viejo; el detalle con sus servicios es `verMovimiento`.
 */
export async function listarMovimientosPunto(
    puntoId: number,
    filtros: OpcionesPaginacion & { estado?: MovimientoVista['estado'] },
): Promise<Pagina<MovimientoResumen>> {
    const cliente = db.connection()
    const consulta = cliente
        .from('network.puntos_acceso_movimientos as m')
        .leftJoin('network.routers as rd', 'rd.id', 'm.de_router_id')
        .leftJoin('network.routers as ra', 'ra.id', 'm.a_router_id')
        .leftJoin('core.usuarios as u', 'u.id', 'm.iniciado_por')
        .where('m.punto_acceso_id', puntoId)
        .select(
            'm.id',
            'm.punto_acceso_id',
            'm.de_router_id',
            'rd.nombre as de_router_nombre',
            'm.a_router_id',
            'ra.nombre as a_router_nombre',
            'm.motivo',
            'm.estado',
            'm.iniciado_por',
            'u.nombre as iniciado_por_nombre',
            'm.created_at',
            'm.terminado_en',
            cliente.raw(CUENTAS_MOVIMIENTO),
        )
    if (filtros.estado) consulta.where('m.estado', filtros.estado)
    const pagina = await paginar<Record<string, unknown>>(consulta, filtros, {
        columna: 'm.id',
        clave: (f) => Number(f.id),
    })
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
    return {
        nextCursor: pagina.nextCursor,
        data: pagina.data.map((f) => ({
            id: Number(f.id),
            punto_acceso_id: Number(f.punto_acceso_id),
            de_router_id: n(f.de_router_id),
            de_router_nombre: (f.de_router_nombre as string | null) ?? null,
            a_router_id: Number(f.a_router_id),
            a_router_nombre: (f.a_router_nombre as string | null) ?? null,
            motivo: String(f.motivo),
            estado: f.estado as MovimientoVista['estado'],
            total: Number(f.total),
            movidos: Number(f.movidos),
            fallidos: Number(f.fallidos),
            pendientes: Number(f.pendientes),
            ip_publica_pendiente: Number(f.ip_publica_pendiente),
            iniciado_por: n(f.iniciado_por),
            iniciado_por_nombre: (f.iniciado_por_nombre as string | null) ?? null,
            created_at: f.created_at as string,
            terminado_en: (f.terminado_en as string | null) ?? null,
        })),
    }
}

/** Un router al que se puede mover el punto (selector de «Mover a otro router»). */
export interface DestinoPunto {
    router_id: number
    nombre: string
    /** como `Router.en_linea`: true responde, false pasó el umbral, null no se sabe */
    en_linea: boolean | null
    ultimo_contacto: string | null
    /** IPv4 privadas libres del router fuera de los rangos de los puntos */
    ipv4_libres: number
    /** la red privada sin punto con más libres: la que miraría el rango «Automático» */
    ipv4_libres_mejor_red: number
    /** IPv4 públicas libres del router (las que tomarían los servicios de IP pública) */
    ipv4_publicas_libres: number
    /** con el rango «Automático» (o sin rango, en bridge) los servicios caben */
    cabe: boolean
}

/**
 * Routers de destino de un punto (`GET /puntos-acceso/:id/destinos`): activos, sin el router actual, con
 * su contacto y sus IPv4 libres. `necesitan` cuenta los servicios del punto con IPv4 privada, la misma
 * cuenta que usa `puntos_acceso.mover_router` (422 `rango_insuficiente`); los de IP pública nunca
 * detienen el movimiento. Solo orienta: la acción vuelve a comprobarlo todo.
 */
export async function destinosPunto(
    punto: { id: number; router_id: number | null; redes_ipv4: unknown[] },
    alcance?: Alcance,
    empresas: number[] | null = null,
): Promise<{ necesitan: number; routers: DestinoPunto[] }> {
    const fila = (await db
        .from('core.servicios as s')
        .where('s.punto_acceso_id', punto.id)
        .whereNot('s.estado', 'retirado')
        .whereExists((q) =>
            q
                .from('network.ipv4_asignaciones as a')
                .join('network.redes_ipv4 as rd', 'rd.id', 'a.red_id')
                .whereRaw('a.servicio_id = s.id')
                .whereNull('a.fin')
                .where('rd.publica', false),
        )
        .count('* as n')
        .first()) as { n: string | number } | null
    const necesitan = Number(fila?.n ?? 0)
    const contacto = sqlContactoRouter('r')
    const libres = (alias: string) => `(${sqlOcupacionRedV4(alias)}->>'libres')::int`
    const consulta = db
        .from('network.routers as r')
        .where('r.activo', true)
        .whereNull('r.unido_a_id')
        .orderBy('r.nombre')
        .orderBy('r.id')
        .select(
            'r.id as router_id',
            'r.nombre',
            db.raw(`${contacto.enLinea} AS en_linea`),
            db.raw(`${contacto.ultimoContacto} AS ultimo_contacto`),
            db.raw(`(SELECT coalesce(sum(${libres('n1')}), 0)::int FROM network.redes_ipv4 n1
                      WHERE n1.router_id = r.id AND n1.punto_acceso_id IS NULL AND NOT n1.publica AND NOT n1.gestion) AS ipv4_libres`),
            db.raw(`(SELECT coalesce(max(${libres('n2')}), 0)::int FROM network.redes_ipv4 n2
                      WHERE n2.router_id = r.id AND n2.punto_acceso_id IS NULL AND NOT n2.publica AND NOT n2.gestion) AS ipv4_libres_mejor_red`),
            db.raw(`(SELECT coalesce(sum(${libres('n3')}), 0)::int FROM network.redes_ipv4 n3
                      WHERE n3.router_id = r.id AND n3.publica) AS ipv4_publicas_libres`),
        )
    if (punto.router_id !== null) consulta.whereNot('r.id', punto.router_id)
    filtrarPorAlcance(consulta, alcance, { router: (q, ids) => q.whereIn('r.id', ids) })
    filtrarPorEmpresa(consulta, empresas, (q, ids) =>
        q.where((w) =>
            w
                .whereNull('r.empresa_sugerida_id')
                .orWhereIn('r.empresa_sugerida_id', ids)
                .orWhereExists((s) =>
                    s
                        .from('core.servicios as s_em')
                        .whereRaw('s_em.router_id = r.id')
                        .whereIn('s_em.empresa_id', ids),
                ),
        ),
    )
    const filas = (await consulta) as Array<Record<string, unknown>>
    const conRango = punto.redes_ipv4.length > 0
    return {
        necesitan,
        routers: filas.map((f) => {
            const total = Number(f.ipv4_libres)
            const mejor = Number(f.ipv4_libres_mejor_red)
            return {
                router_id: Number(f.router_id),
                nombre: String(f.nombre),
                en_linea: f.en_linea === null || f.en_linea === undefined ? null : Boolean(f.en_linea),
                ultimo_contacto:
                    f.ultimo_contacto === null || f.ultimo_contacto === undefined
                        ? null
                        : new Date(f.ultimo_contacto as string).toISOString(),
                ipv4_libres: total,
                ipv4_libres_mejor_red: mejor,
                ipv4_publicas_libres: Number(f.ipv4_publicas_libres),
                // igual que `resolverRango`: con rango, una sola red con lugar para todos (y > 0); en bridge, la suma
                cabe: conRango ? mejor >= necesitan && mejor > 0 : total >= necesitan,
            }
        }),
    }
}

/** Historial de routers de un punto (tramos `desde`–`hasta`). */
export async function historialRoutersPunto(puntoId: number) {
    const filas = (await db
        .from('network.puntos_acceso_routers as h')
        .leftJoin('network.routers as r', 'r.id', 'h.router_id')
        .leftJoin('core.usuarios as u', 'u.id', 'h.movido_por')
        .where('h.punto_acceso_id', puntoId)
        .orderBy('h.desde', 'desc')
        .orderBy('h.id', 'desc')
        .select(
            'h.id',
            'h.router_id',
            'r.nombre as router_nombre',
            'h.desde',
            'h.hasta',
            'h.movido_por',
            'u.nombre as movido_por_nombre',
            'h.motivo',
            'h.movimiento_id',
        )) as Array<Record<string, unknown>>
    const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
    return filas.map((f) => ({
        ...f,
        id: Number(f.id),
        router_id: n(f.router_id),
        movido_por: n(f.movido_por),
        movimiento_id: n(f.movimiento_id),
    }))
}

/** IPv4 libres de una red (la misma cuenta que la ocupación de los pools). */
export async function libresDeRed(trx: TransactionClientContract, redId: number): Promise<number> {
    const { rows } = (await trx.rawQuery(
        `SELECT (${sqlOcupacionRedV4('r')}->>'libres')::int AS libres FROM network.redes_ipv4 r WHERE r.id = ?`,
        [redId],
    )) as { rows: Array<{ libres: number }> }
    return Number(rows[0]?.libres ?? 0)
}

/** IPv4 privadas libres del router fuera de los rangos de los puntos (servicios sin punto o en bridge). */
export async function libresSinPunto(trx: TransactionClientContract, routerId: number): Promise<number> {
    const { rows } = (await trx.rawQuery(
        `SELECT COALESCE(sum((${sqlOcupacionRedV4('r')}->>'libres')::int), 0)::int AS libres
           FROM network.redes_ipv4 r
          WHERE r.router_id = ? AND r.punto_acceso_id IS NULL AND NOT r.publica AND NOT r.gestion`,
        [routerId],
    )) as { rows: Array<{ libres: number }> }
    return Number(rows[0]?.libres ?? 0)
}

/** El contexto del job: quien pidió el movimiento (su auditoría dice quién), canal `worker`. */
export function contextoMovimiento(fila: {
    id: number
    actor: Actor
    request_id: string | null
    empresa_activa_id: number | null
}): ContextoAccion {
    return {
        actor: fila.actor,
        canal: 'worker',
        requestId: `${fila.request_id ?? 'movimiento'}:mover-${fila.id}-${Date.now()}`,
        empresaId: fila.empresa_activa_id === null ? null : Number(fila.empresa_activa_id),
        empresasPermitidas: null,
    }
}
