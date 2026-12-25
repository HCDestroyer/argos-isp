import db from '@adonisjs/lucid/services/db'
import { filtrarPorAlcance, type Alcance, type FiltrosDimension } from '#core/acl'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import { modoNas, type ModoNas } from '#network/sesiones/nas'

/**
 * Diagnóstico de RADIUS-9 (`GET /red/nas-distintos?dias=7`): cuántos servicios distintos fueron pedidos por
 * un NAS que no es su router (`audit.red`, tipo `radius`, motivo `nas_distinto`) en los últimos `dias`,
 * agrupados por el router **actual** del servicio. Con `RADIUS_NAS_MODO=registrar` es la lista de quién
 * quedaría afuera al pasar a `rechazar`: cuando quede vacía (o tras corregir el router de esos servicios o
 * encender `permitir_otros_nas`), se puede pasar a `rechazar`.
 *
 * Filtros: empresa del servicio (`empresasDeLaLista`) y alcance por router (el del servicio) y zona.
 */

export const DIAS_NAS_DISTINTOS_DEFECTO = 7
export const DIAS_NAS_DISTINTOS_MAXIMO = 90

export interface NasDistintosRouter {
    /** router del servicio hoy (el que habría que revisar) */
    router_id: number
    router_nombre: string
    permitir_otros_nas: boolean
    /** servicios distintos con `nas_distinto` en la ventana */
    servicios: number
    /** filas de `audit.red` (Access-Request y Start) en la ventana */
    eventos: number
    /** NAS por los que entraron */
    nas: Array<{ router_id: number; router_nombre: string | null }>
    ultimo: string
}

export interface NasDistintosVista {
    modo: ModoNas
    dias: number
    desde: string
    /** servicios distintos en total */
    servicios: number
    data: NasDistintosRouter[]
}

const dimensiones: FiltrosDimension = {
    router: (q, ids) => q.whereIn('s.router_id', ids),
    zona: (q, ids) =>
        q.whereExists((c) =>
            c.from('core.clientes as c_al').whereRaw('c_al.id = s.cliente_id').whereIn('c_al.zona_id', ids),
        ),
}

interface Fila {
    router_id: number | string
    router_nombre: string
    permitir_otros_nas: boolean
    servicios: number | string
    eventos: number | string
    nas: Array<number | string>
    ultimo: Date | string
}

function base(desde: Date, alcance: Alcance | undefined, empresas: number[] | null) {
    const q = db
        .from('audit.red as r')
        .join('core.servicios as s', 's.id', 'r.servicio_id')
        .where('r.tipo', 'radius')
        .whereRaw(`r.respuesta->>'motivo' = 'nas_distinto'`)
        .where('r.created_at', '>=', desde)
    filtrarPorAlcance(q, alcance, dimensiones)
    filtrarPorEmpresa(q, empresas, (c, ids) => c.whereIn('s.empresa_id', ids))
    return q
}

export async function nasDistintos(
    dias: number = DIAS_NAS_DISTINTOS_DEFECTO,
    alcance?: Alcance,
    empresas: number[] | null = null,
    ahora: Date = new Date(),
): Promise<NasDistintosVista> {
    const desde = new Date(ahora.getTime() - dias * 24 * 3600 * 1000)
    const filas = (await base(desde, alcance, empresas)
        .join('network.routers as ro', 'ro.id', 's.router_id')
        .groupBy('s.router_id', 'ro.nombre', 'ro.permitir_otros_nas')
        .select(
            db.raw('s.router_id::int AS router_id'),
            'ro.nombre as router_nombre',
            'ro.permitir_otros_nas',
            db.raw('count(DISTINCT r.servicio_id)::int AS servicios'),
            db.raw('count(*)::int AS eventos'),
            db.raw('array_agg(DISTINCT r.router_id::int) AS nas'),
            db.raw('max(r.created_at) AS ultimo'),
        )
        .orderBy('servicios', 'desc')
        .orderBy('router_id')) as Fila[]
    const total = (await base(desde, alcance, empresas)
        .select(db.raw('count(DISTINCT r.servicio_id)::int AS n'))
        .first()) as { n: number | string } | null

    const idsNas = [...new Set(filas.flatMap((f) => (f.nas ?? []).filter((n) => n !== null).map(Number)))]
    const nombres = new Map<number, string>()
    if (idsNas.length > 0) {
        const rs = (await db.from('network.routers').whereIn('id', idsNas).select('id', 'nombre')) as Array<{
            id: number | string
            nombre: string
        }>
        for (const r of rs) nombres.set(Number(r.id), r.nombre)
    }
    return {
        modo: modoNas(),
        dias,
        desde: desde.toISOString(),
        servicios: Number(total?.n ?? 0),
        data: filas.map((f) => ({
            router_id: Number(f.router_id),
            router_nombre: f.router_nombre,
            permitir_otros_nas: Boolean(f.permitir_otros_nas),
            servicios: Number(f.servicios),
            eventos: Number(f.eventos),
            nas: (f.nas ?? [])
                .filter((n) => n !== null)
                .map(Number)
                .sort((a, b) => a - b)
                .map((id) => ({ router_id: id, router_nombre: nombres.get(id) ?? null })),
            ultimo: f.ultimo instanceof Date ? f.ultimo.toISOString() : new Date(f.ultimo).toISOString(),
        })),
    }
}
