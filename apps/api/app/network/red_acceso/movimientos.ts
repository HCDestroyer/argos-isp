import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado } from '#shared/errores'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'
import type { ContextoAccion, Actor } from '#shared/contexto'
import { routersPendientes } from '#network/routeros/dispatcher'
import { sqlOcupacionRedV4 } from '#network/ocupacion'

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
        de_router_id: number | null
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
        .where('ms.movimiento_id', id)
        .orderBy('ms.servicio_id')
        .select(
            'ms.servicio_id',
            'ms.de_router_id',
            'ms.resultado',
            'ms.motivo',
            cliente.raw(
                `(ms.resultado = 'movido' AND s.ip_publica_pendiente_desde IS NOT NULL) AS ip_publica_pendiente`,
            ),
        )) as MovimientoVista['servicios']
    const lista = servicios.map((s) => ({
        ...s,
        servicio_id: Number(s.servicio_id),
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

/** Historial de routers de un punto (tramos `desde`–`hasta`). */
export async function historialRoutersPunto(puntoId: number) {
    const filas = (await db
        .from('network.puntos_acceso_routers as h')
        .leftJoin('network.routers as r', 'r.id', 'h.router_id')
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
          WHERE r.router_id = ? AND r.punto_acceso_id IS NULL AND NOT r.publica`,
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
