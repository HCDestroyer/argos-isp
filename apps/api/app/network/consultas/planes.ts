import db from '@adonisjs/lucid/services/db'
import type { ExcepcionEstrategia } from '#network/estrategia_velocidad'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado, ReglaNegocio } from '#shared/errores'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'
import type { TipoPlan } from '#network/tipos_plan'
import type { ComponenteServicio, TipoServicio } from '#core/tipos_servicio'

/**
 * Lecturas de planes y de su implementación por router (`network.planes_routers`).
 */

export interface PlanVista {
    id: number
    nombre: string
    /** numeric(14,2) como string: "150.00" */
    precio: string
    /** null solo en un plan de `cable` (no tiene velocidad) */
    bajada_kbps: number | null
    subida_kbps: number | null
    bajada_limitada_kbps: number
    subida_limitada_kbps: number
    /** N de 1:N (1 = dedicado) */
    reuso: number
    /** CIR como % del MIR; null = `100 / reuso` (`contratos/velocidad.md`) */
    garantizado_pct: number | null
    rafaga_bajada_kbps: number | null
    rafaga_subida_kbps: number | null
    rafaga_umbral_pct: number
    rafaga_segundos: number
    prioridad: number
    dual_stack: 'ambos' | 'v4' | 'v6'
    tamano_prefijo_delegado: 64 | 56 | 48
    /** `residencial` (por defecto), `empresarial` o `dedicado`; solo informa y advierte */
    tipo: TipoPlan
    /** `internet` (por defecto), `cable`, `iptv` o `mixto` (`contratos/tipos-servicio.md`) */
    tipo_servicio: TipoServicio
    /** el mismo tipo en los simples; dos o tres de `internet`, `cable`, `iptv` en `mixto` */
    componentes: ComponenteServicio[]
    /** solo `mixto`: línea de cable de la factura (numeric como string) o null */
    precio_cable: string | null
    /** solo `mixto`: línea de IPTV de la factura o null (sin internet, el resto del precio) */
    precio_iptv: string | null
    /**
     * Contrato Iris 0.10.0 §3.4.5 (A40): `residencial` o `empresarial` (los `empresarial` y `dedicado`).
     * Un cambio de plan de un pendiente solo va a otro plan del mismo modo.
     */
    modo: 'residencial' | 'empresarial'
    /** trae una IP pública de una red `publica` del router (decisión del PM 30) */
    incluye_ip_publica: boolean
    /** IPTV (`contratos/nodo-iptv.md` §5): reproducciones a la vez; null sin IPTV */
    pantallas: number | null
    /** equipos habilitados a la vez; null = Nodo usa `pantallas + 2` */
    equipos_max: number | null
    /** ids de grupos de canales de Nodo; vacío sin IPTV */
    grupos: Array<string | number>
    /**
     * Sincronización del plan con IPTV en Nodo (solo en `GET /planes` y `GET /planes/:id`); null sin
     * IPTV o sin envíos
     */
    nodo?: import('#core/iptv').EstadoNodoPlan | null
    /** routers con implementación propia (`planes_routers`); con `global` vale en todos (A40) */
    routers: number[]
    global: boolean
    activo: boolean
    version: number
    created_at: string
    updated_at: string
}

export interface PlanRouterVista {
    id: number
    plan_id: number
    router_id: number
    profile_ppp: string | null
    pool_ipv4: string | null
    pool_ipv6_enlace: string | null
    pool_ipv6_delegacion: string | null
    local_address: string | null
    no_crear_reglas: boolean
    rate_limit_override: string | null
    /** excepciones de velocidad en este router: null = hereda del plan */
    reuso: number | null
    garantizado_pct: number | null
    rafaga_bajada_kbps: number | null
    rafaga_subida_kbps: number | null
    rafaga_umbral_pct: number | null
    rafaga_segundos: number | null
    prioridad: number | null
    /**
     * Estrategia de control de velocidad propia del plan en este router, parcial por tipo de conexión
     * (`contratos/control-velocidad.md` §2); null = hereda la del router. Se cambia con
     * `POST /planes/:id/routers/:router_id/estrategia-velocidad`.
     */
    estrategia_velocidad: ExcepcionEstrategia | null
    version: number
    created_at: string
    updated_at: string
}

const COLUMNAS_PLAN_SIMPLES = [
    'id',
    'nombre',
    'precio',
    'bajada_kbps',
    'subida_kbps',
    'bajada_limitada_kbps',
    'subida_limitada_kbps',
    'reuso',
    'rafaga_bajada_kbps',
    'rafaga_subida_kbps',
    'rafaga_umbral_pct',
    'rafaga_segundos',
    'prioridad',
    'dual_stack',
    'tamano_prefijo_delegado',
    'tipo',
    'tipo_servicio',
    'componentes',
    'incluye_ip_publica',
    'pantallas',
    'equipos_max',
    'grupos',
    'global',
    'activo',
    'version',
    'created_at',
    'updated_at',
]

/** Columnas de la vista del plan; `alias` para consultas con join (`p`). numeric → number. */
export function columnasPlan(alias?: string) {
    const prefijo = alias ? `${alias}.` : ''
    return [
        ...COLUMNAS_PLAN_SIMPLES.map((c) => `${prefijo}${c}`),
        db.raw(`${prefijo}precio_cable::text AS precio_cable`),
        db.raw(`${prefijo}precio_iptv::text AS precio_iptv`),
        db.raw(`${prefijo}garantizado_pct::float8 AS garantizado_pct`),
        db.raw(
            `(CASE WHEN ${prefijo}tipo = 'residencial' THEN 'residencial' ELSE 'empresarial' END) AS modo`,
        ),
        db.raw(
            `(SELECT coalesce(array_agg(pr_m.router_id::int ORDER BY pr_m.router_id), '{}') FROM network.planes_routers pr_m WHERE pr_m.plan_id = ${alias ?? 'network.planes'}.id) AS routers`,
        ),
    ]
}

const COLUMNAS_PLAN_ROUTER = [
    'id',
    'plan_id',
    'router_id',
    'profile_ppp',
    'pool_ipv4',
    'pool_ipv6_enlace',
    'pool_ipv6_delegacion',
    db.raw('host(local_address) AS local_address'),
    'no_crear_reglas',
    'rate_limit_override',
    'reuso',
    db.raw('garantizado_pct::float8 AS garantizado_pct'),
    'rafaga_bajada_kbps',
    'rafaga_subida_kbps',
    'rafaga_umbral_pct',
    'rafaga_segundos',
    'prioridad',
    'estrategia_velocidad',
    'version',
    'created_at',
    'updated_at',
]

export function columnasPlanRouter() {
    return COLUMNAS_PLAN_ROUTER
}

export interface FiltrosPlanes extends OpcionesPaginacion {
    activo?: boolean
    /** solo planes disponibles en ese router (globales o con implementación) */
    router_id?: number
    tipo?: TipoPlan
    /** solo planes de ese tipo de servicio (`internet`, `cable`, `iptv` o `mixto`) */
    tipo_servicio?: TipoServicio
    /**
     * Contrato Iris 0.10.0 §3.4.5 (A40): solo los planes aplicables a ese modo, **activos** y (con
     * `router_id`) asignados a todos los routers o a ese router
     */
    modo?: 'residencial' | 'empresarial'
}

export async function listarPlanes(filtros: FiltrosPlanes): Promise<Pagina<PlanVista>> {
    const consulta = db.from('network.planes as p').select(columnasPlan('p'))
    if (filtros.activo !== undefined) consulta.where('p.activo', filtros.activo)
    if (filtros.tipo) consulta.where('p.tipo', filtros.tipo)
    if (filtros.tipo_servicio) consulta.where('p.tipo_servicio', filtros.tipo_servicio)
    if (filtros.modo) {
        consulta.where('p.activo', true)
        if (filtros.modo === 'residencial') consulta.where('p.tipo', 'residencial')
        else consulta.whereNot('p.tipo', 'residencial')
    }
    if (filtros.router_id) {
        const routerId = filtros.router_id
        // el cable no usa router: ningún router lo ofrece (422 `tipo_sin_router`, sin consultar nada)
        if (filtros.tipo_servicio === 'cable') {
            throw new ReglaNegocio(
                'Un plan de cable no usa router: no se lista por router',
                'tipo_sin_router',
            )
        }
        consulta.whereNot('p.tipo_servicio', 'cable')
        consulta.where((q) =>
            q
                .where('p.global', true)
                .orWhereExists((s) =>
                    s
                        .from('network.planes_routers as pr')
                        .whereRaw('pr.plan_id = p.id')
                        .where('pr.router_id', routerId),
                ),
        )
    }
    return paginar<PlanVista>(consulta, filtros, { columna: 'p.id' })
}

export async function verPlan(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<PlanVista> {
    const fila = (await cliente
        .from('network.planes')
        .where('id', id)
        .select(columnasPlan())
        .first()) as PlanVista | null
    if (!fila) throw new NoEncontrado(`El plan ${id} no existe`)
    return fila
}

export async function implementacionesDePlan(planId: number): Promise<PlanRouterVista[]> {
    await verPlan(planId)
    return (await db
        .from('network.planes_routers')
        .where('plan_id', planId)
        .orderBy('router_id')
        .select(COLUMNAS_PLAN_ROUTER)) as PlanRouterVista[]
}

export async function verImplementacion(
    planId: number,
    routerId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<PlanRouterVista | null> {
    return (await cliente
        .from('network.planes_routers')
        .where({ plan_id: planId, router_id: routerId })
        .select(COLUMNAS_PLAN_ROUTER)
        .first()) as PlanRouterVista | null
}
