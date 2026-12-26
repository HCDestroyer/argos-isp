import db from '@adonisjs/lucid/services/db'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import { filtrarPorEmpresaDeRed } from '#network/sesiones/empresa'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado, ValidacionFallida } from '#shared/errores'
import { verMigracionAaa } from '#network/sesiones/migracion_aaa'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'
import { filtrarPorAlcance, type Alcance, type DimensionesRecurso, type FiltrosDimension } from '#core/acl'

/**
 * Lecturas de `network.sesiones` para el panel (`GET /sesiones`, contrato `Sesion` del OpenAPI).
 *
 * - Orden: la más reciente primero (`id` descendente), paginación por cursor.
 * - Alcance: router de la sesión y zona del cliente del servicio (las mismas dimensiones que un
 *   servicio). Una sesión de un `user_ppp` desconocido no tiene zona: solo la ve quien no está
 *   acotado por zona.
 * - Contadores como número (`float8`): exactos hasta 2^53 octetos (8 PiB), más que suficiente para
 *   una sesión.
 */

export interface SesionVista {
    id: number
    servicio_id: number | null
    router_id: number | null
    /** null solo en una sesión de sondeo de un router sin RADIUS y sin `nas_ip` */
    nas_ip: string | null
    acct_session_id: string
    user_ppp: string
    ipv4: string | null
    prefijo_enlace_v6: string | null
    prefijo_delegado_v6: string | null
    inicio: string
    fin: string | null
    bytes_in: number
    bytes_out: number
    causa_fin: string | null
    /** `accounting` (RADIUS) o `sondeo` (router sin RADIUS: sin contadores, `contratos/pppoe-local.md`) */
    origen: 'accounting' | 'sondeo'
    /** Del servicio de la sesión (null si la sesión no tiene servicio): evitan un `GET /servicios/:id` por fila */
    cliente_nombre: string | null
    plan_nombre: string | null
    estado_servicio: string | null
}

export interface FiltrosSesiones extends OpcionesPaginacion {
    servicio_id?: number
    router_id?: number
    activa?: boolean
    /** Sesiones vivas en o después de `desde`: abiertas o con `fin >= desde`. */
    desde?: Date
    /** Sesiones iniciadas antes de `hasta` (exclusive). */
    hasta?: Date
}

function columnas(cliente: QueryClientContract) {
    return [
        cliente.raw('ses.id::int AS id'),
        cliente.raw('ses.servicio_id::int AS servicio_id'),
        cliente.raw('ses.router_id::int AS router_id'),
        cliente.raw('host(ses.nas_ip) AS nas_ip'),
        'ses.acct_session_id',
        'ses.user_ppp',
        cliente.raw('host(ses.ipv4) AS ipv4'),
        cliente.raw('ses.prefijo_enlace_v6::text AS prefijo_enlace_v6'),
        cliente.raw('ses.prefijo_delegado_v6::text AS prefijo_delegado_v6'),
        'ses.inicio',
        'ses.fin',
        cliente.raw('ses.bytes_in::float8 AS bytes_in'),
        cliente.raw('ses.bytes_out::float8 AS bytes_out'),
        'ses.causa_fin',
        'ses.origen',
        'c_v.nombre as cliente_nombre',
        'p_v.nombre as plan_nombre',
        's_v.estado as estado_servicio',
    ]
}

/** Servicio, cliente y plan de la sesión para `columnas` (LEFT JOIN por llave primaria). */
function conServicio<Q extends { leftJoin: (...args: any[]) => Q }>(consulta: Q): Q {
    return consulta
        .leftJoin('core.servicios as s_v', 's_v.id', 'ses.servicio_id')
        .leftJoin('core.clientes as c_v', 'c_v.id', 's_v.cliente_id')
        .leftJoin('network.planes as p_v', 'p_v.id', 's_v.plan_id')
}

export const dimensionesSesion: FiltrosDimension = {
    router: (q, ids) => q.whereIn('ses.router_id', ids),
    zona: (q, ids) =>
        q.whereExists((c) =>
            c
                .from('core.servicios as s_al')
                .join('core.clientes as c_al', 'c_al.id', 's_al.cliente_id')
                .whereRaw('s_al.id = ses.servicio_id')
                .whereIn('c_al.zona_id', ids),
        ),
}

export async function listarSesiones(
    filtros: FiltrosSesiones,
    alcance?: Alcance,
    /** `empresasDeLaLista` (null = sin filtro): solo sesiones de esas empresas o compartidas (`empresa.ts`) */
    empresas: number[] | null = null,
): Promise<Pagina<SesionVista>> {
    const cliente = db.connection()
    const consulta = conServicio(cliente.from('network.sesiones as ses')).select(columnas(cliente))
    if (filtros.servicio_id !== undefined) consulta.where('ses.servicio_id', filtros.servicio_id)
    if (filtros.router_id !== undefined) consulta.where('ses.router_id', filtros.router_id)
    if (filtros.activa === true) consulta.whereNull('ses.fin')
    if (filtros.activa === false) consulta.whereNotNull('ses.fin')
    // Solapamiento con [desde, hasta): la sesión estuvo viva en algún momento del intervalo.
    if (filtros.desde) {
        const desde = filtros.desde
        consulta.where((q) => q.whereNull('ses.fin').orWhere('ses.fin', '>=', desde))
    }
    if (filtros.hasta) consulta.where('ses.inicio', '<', filtros.hasta)
    filtrarPorAlcance(consulta, alcance, dimensionesSesion)
    filtrarPorEmpresa(consulta, empresas, (q, ids) => filtrarPorEmpresaDeRed(q, 'ses', ids))
    return paginar<SesionVista>(consulta, filtros, { columna: 'ses.id' })
}

export async function verSesion(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<SesionVista> {
    const fila = (await conServicio(cliente.from('network.sesiones as ses'))
        .where('ses.id', id)
        .select(columnas(cliente))
        .first()) as SesionVista | null
    if (!fila) throw new NoEncontrado(`La sesión ${id} no existe`)
    return fila
}

/** Dimensiones de alcance de una sesión: su router y la zona del cliente de su servicio. */
export async function dimensionesDeSesion(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<DimensionesRecurso> {
    const fila = (await cliente
        .from('network.sesiones as ses')
        .leftJoin('core.servicios as s', 's.id', 'ses.servicio_id')
        .leftJoin('core.clientes as c', 'c.id', 's.cliente_id')
        .where('ses.id', id)
        .select('ses.router_id', 'c.zona_id')
        .first()) as { router_id: number | string | null; zona_id: number | string | null } | null
    if (!fila) throw new NoEncontrado(`La sesión ${id} no existe`)
    const numero = (v: number | string | null) => (v === null ? null : Number(v))
    return { router: [numero(fila.router_id)], zona: [numero(fila.zona_id)] }
}

export interface ServicioSinSesion {
    servicio_id: number
    cliente_id: number
    cliente_nombre: string
    user_ppp: string
    estado: string
    /** Inicio de la última sesión registrada del servicio (de cualquier fecha) o null si nunca hubo */
    ultima_sesion_inicio: string | null
    ultima_sesion_fin: string | null
}

export interface ResumenSesionesRouter {
    router_id: number
    /** El `desde` usado: el de la consulta o, si no vino, `aaa_desde` del router */
    desde: string
    /** Fecha de migración marcada (`routers.marcar_migrado`), null si no está marcada */
    aaa_desde: string | null
    /** Servicios PPPoE no retirados ni pendientes de instalación del router (dentro del alcance de quien consulta) */
    servicios: number
    /** De esos, cuántos tienen una sesión abierta ahora */
    con_sesion_activa: number
    /** Sesiones abiertas en el router (incluye `user_ppp` desconocidos; sin acotar por zona) */
    sesiones_activas: number
    /** De esos servicios, cuántos tuvieron sesión viva en o después de `desde` */
    con_sesion_desde: number
    /** Cuántos no tuvieron ninguna sesión abierta ni terminada en o después de `desde` */
    sin_sesion_desde_total: number
    /** Esos servicios por `id`, hasta `limit` (por defecto 1000); el total está en `sin_sesion_desde_total` */
    sin_sesion_desde: ServicioSinSesion[]
}

/** Filas de `sin_sesion_desde` si la consulta no pide `limit` (máximo del validador). */
export const LIMITE_SIN_SESION = 1000

const dimensionesServicio: FiltrosDimension = {
    router: (q, ids) => q.whereIn('s.router_id', ids),
    zona: (q, ids) => q.whereIn('c.zona_id', ids),
}

/**
 * Resumen de sesiones de un router para la pantalla "Migración de router" (A4): servicios PPPoE,
 * cuántos tienen sesión abierta y cuáles no tuvieron ninguna desde `desde`. Una sesión cuenta si
 * estuvo viva en o después de `desde` (abierta, o `fin >= desde`), igual que `GET /sesiones?desde=`.
 * Las sesiones se buscan por `servicio_id` (no por el router de la sesión): un servicio que acaba
 * de cambiar de router cuenta con la sesión que tenga. Sin `desde`, usa la fecha de migración
 * marcada (`routers.marcar_migrado`); si no hay, 422.
 */
export async function resumenSesionesRouter(
    routerId: number,
    desdeConsulta: Date | undefined,
    alcance?: Alcance,
    /** `empresasDeLaLista` (null = sin filtro): solo servicios de esas empresas */
    empresas: number[] | null = null,
    /** Máximo de filas en `sin_sesion_desde` */
    limite: number = LIMITE_SIN_SESION,
): Promise<ResumenSesionesRouter> {
    const cliente = db.connection()
    const migracion = await verMigracionAaa(routerId, cliente)
    const desde = desdeConsulta ?? (migracion.aaa_desde ? new Date(migracion.aaa_desde) : null)
    if (!desde) {
        throw new ValidacionFallida([
            {
                field: 'desde',
                message: 'Falta desde: el router no está marcado como migrado al nuevo aaa',
                rule: 'required',
            },
        ])
    }

    // Servicios del router dentro del alcance y la empresa de quien consulta.
    const servicios = () => {
        const q = cliente
            .from('core.servicios as s')
            .join('core.clientes as c', 'c.id', 's.cliente_id')
            .where('s.router_id', routerId)
            .where('s.tipo_conexion', 'pppoe')
            // Un pendiente de instalación no puede tener sesión (aaa lo rechaza): no cuenta como "sin sesión".
            .whereNotIn('s.estado', ['retirado', 'pendiente_instalacion'])
        filtrarPorAlcance(q, alcance, dimensionesServicio)
        filtrarPorEmpresa(q, empresas, (w, ids) => w.whereIn('s.empresa_id', ids))
        return q
    }
    // «Sesión abierta OR terminada en o después de desde» como dos EXISTS: cada uno usa su índice
    // (`sesiones_servicio_activa`, `sesiones_servicio_fin`). Con `fin IS NULL OR fin >= ?` en un solo
    // EXISTS, Postgres lo resolvía con un hash sobre una lectura completa de `network.sesiones`.
    const activa = 'EXISTS (SELECT 1 FROM network.sesiones a WHERE a.servicio_id = s.id AND a.fin IS NULL)'
    const conSesionDesde = `(${activa} OR EXISTS (SELECT 1 FROM network.sesiones d
        WHERE d.servicio_id = s.id AND d.fin >= ?))`

    // Los conteos se agregan en SQL: no se traen todos los servicios del router.
    const conteos = (await servicios()
        .select(
            cliente.raw('count(*)::int AS servicios'),
            cliente.raw(`(count(*) FILTER (WHERE ${activa}))::int AS con_sesion_activa`),
            cliente.raw(`(count(*) FILTER (WHERE ${conSesionDesde}))::int AS con_sesion_desde`, [desde]),
        )
        .first()) as { servicios: number; con_sesion_activa: number; con_sesion_desde: number }

    // Solo las filas de la lista: los que no tuvieron sesión, con su última sesión (una lectura del
    // índice `sesiones_servicio_inicio` por servicio).
    const filas = (await servicios()
        .whereRaw(`NOT ${conSesionDesde}`, [desde])
        .joinRaw(
            `LEFT JOIN LATERAL (SELECT u.inicio, u.fin FROM network.sesiones u WHERE u.servicio_id = s.id
                ORDER BY u.inicio DESC, u.id DESC LIMIT 1) ult ON true`,
        )
        .select(
            cliente.raw('s.id::int AS servicio_id'),
            cliente.raw('s.cliente_id::int AS cliente_id'),
            'c.nombre as cliente_nombre',
            's.user_ppp',
            's.estado',
            'ult.inicio as ultima_sesion_inicio',
            'ult.fin as ultima_sesion_fin',
        )
        .orderBy('s.id', 'asc')
        .limit(limite)) as Array<{
        servicio_id: number
        cliente_id: number
        cliente_nombre: string
        user_ppp: string
        estado: string
        ultima_sesion_inicio: Date | null
        ultima_sesion_fin: Date | null
    }>

    const abiertas = (await cliente
        .from('network.sesiones')
        .where('router_id', routerId)
        .whereNull('fin')
        .count('* as n')
        .first()) as { n: number | string }

    const iso = (d: Date | null) => (d === null ? null : new Date(d).toISOString())
    return {
        router_id: routerId,
        desde: desde.toISOString(),
        aaa_desde: migracion.aaa_desde,
        servicios: Number(conteos.servicios),
        con_sesion_activa: Number(conteos.con_sesion_activa),
        sesiones_activas: Number(abiertas.n),
        con_sesion_desde: Number(conteos.con_sesion_desde),
        sin_sesion_desde_total: Number(conteos.servicios) - Number(conteos.con_sesion_desde),
        sin_sesion_desde: filas.map((f) => ({
            servicio_id: f.servicio_id,
            cliente_id: f.cliente_id,
            cliente_nombre: f.cliente_nombre,
            user_ppp: f.user_ppp,
            estado: f.estado,
            ultima_sesion_inicio: iso(f.ultima_sesion_inicio),
            ultima_sesion_fin: iso(f.ultima_sesion_fin),
        })),
    }
}
