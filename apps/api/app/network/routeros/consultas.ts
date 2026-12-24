import { sqlEmpresaDemo } from '#shared/empresa_demo'
import db from '@adonisjs/lucid/services/db'
import { leerPromocion, sqlPromocionVigente, velocidadConPromocion } from '#core/promociones_velocidad'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import env from '#start/env'
import {
    hijosDelPlan,
    leerVelocidad,
    rateLimitServicio,
    SIN_HIJOS,
    sumarHijos,
    velocidadEfectiva,
    type ControlVelocidad,
} from '#network/velocidad'
import {
    familia,
    grupoEfectivo,
    NOMBRE_PADRE_ROUTER,
    padrePlanDeNombre,
    necesitaPerfil,
    padreCliente,
    velocidadConExtras,
    type Estrategia,
    controlDerivado,
    estrategiaDeCopia,
    estrategiaEfectiva,
    estrategiasDeFila,
    leerEstrategias,
    leerExcepcion,
} from '#network/estrategia_velocidad'
import type { RouterApi } from '#network/routeros/router'
import {
    propiedadesCola,
    targetsColaServicio,
    type RouterRed,
    type ServicioRed,
    type TipoConexion,
} from '#network/routeros/estado_deseado'
import {
    estadoVelocidadRouter,
    kbpsPar,
    type ConteoGrupo,
    type PlanRouter,
    type RouterVelocidad,
} from '#network/routeros/velocidad_router'
import type { EstadoServicioConPendiente } from '#shared/eventos'
import { estrategiaLocal } from '#network/routeros/pppoe_local'
import { perfilQosRouter } from '#network/consultas/qos'
import { leerRedGateway, type RedGateway } from '#network/routeros/local_address'
import { sqlHostGatewayEfectivo, sqlLocalAddress } from '#network/red_acceso/local_address'
import type { ServidorGateway } from '#network/routeros/red_acceso'

/**
 * Lecturas del dispatcher de RouterOS. Todo sale de Postgres en el momento de aplicar (nunca del
 * payload del evento): así un evento viejo o repetido aplica el estado vigente.
 */

interface FilaServicio {
    /** tramo abierto de una promoción de velocidad (`#core/promociones_velocidad`) */
    promocion?: unknown
    servicio_id: number
    estado: EstadoServicioConPendiente
    tipo_conexion: TipoConexion
    router_id: number
    plan_id: number
    ipv4: string | null
    prefijos_v6: string[] | null
    mac: string | null
    amarre_ip_mac: boolean
    sesion: {
        ipv4: string | null
        enlace: string | null
        delegado: string | null
        inicio?: string
        estrategia?: unknown
    } | null
    [campo: string]: unknown
}

function consultaServicios(cliente: QueryClientContract) {
    return cliente
        .from('core.servicios as s')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .join('network.routers as r', 'r.id', 's.router_id')
        .leftJoin('network.planes_routers as pr', (j) =>
            j.on('pr.plan_id', '=', 's.plan_id').andOn('pr.router_id', '=', 's.router_id'),
        )
        .select(
            's.id as servicio_id',
            's.estado',
            's.tipo_conexion',
            's.router_id',
            's.plan_id',
            cliente.raw('upper(s.mac::text) AS mac'),
            's.amarre_ip_mac',
            'p.bajada_kbps',
            'p.subida_kbps',
            'p.bajada_limitada_kbps',
            'p.subida_limitada_kbps',
            'p.reuso',
            cliente.raw('p.garantizado_pct::float8 AS garantizado_pct'),
            'p.rafaga_bajada_kbps',
            'p.rafaga_subida_kbps',
            'p.rafaga_umbral_pct',
            'p.rafaga_segundos',
            'p.prioridad',
            'pr.rate_limit_override',
            'pr.reuso as pr_reuso',
            cliente.raw('pr.garantizado_pct::float8 AS pr_garantizado_pct'),
            'pr.rafaga_bajada_kbps as pr_rafaga_bajada_kbps',
            'pr.rafaga_subida_kbps as pr_rafaga_subida_kbps',
            'pr.rafaga_umbral_pct as pr_rafaga_umbral_pct',
            'pr.rafaga_segundos as pr_rafaga_segundos',
            'pr.prioridad as pr_prioridad',
            'r.control_velocidad',
            'r.estrategia_velocidad',
            'r.modo_seguridad',
            'pr.estrategia_velocidad as pr_estrategia_velocidad',
            // PPPoE sin RADIUS (contratos/pppoe-local.md): secret y pools del perfil del plan.
            's.user_ppp',
            's.pass_ppp',
            'pr.pool_ipv4',
            'pr.pool_ipv6_enlace',
            'pr.pool_ipv6_delegacion',
            cliente.raw(
                `(SELECT a.prefijo::text FROM network.ipv6_asignaciones a
                   WHERE a.servicio_id = s.id AND a.fin IS NULL AND a.tipo = 'enlace'
                     AND s.ipv6_modo = 'radius_servicio' ORDER BY a.id DESC LIMIT 1) AS prefijo_enlace`,
            ),
            cliente.raw(
                `(SELECT host(a.ip) FROM network.ipv4_asignaciones a
                   WHERE a.servicio_id = s.id AND a.fin IS NULL ORDER BY a.id DESC LIMIT 1) AS ipv4`,
            ),
            // local-address (pppoe-local.md §2 bis): la red de la IPv4 fija y la del servidor PPPoE (avisos y perfiles).
            cliente.raw(
                `(SELECT jsonb_build_object('red_id', r4.id, 'cidr', r4.cidr::text, 'gateway', ${sqlHostGatewayEfectivo('r4')})
                    FROM network.ipv4_asignaciones a JOIN network.redes_ipv4 r4 ON r4.id = a.red_id
                   WHERE a.servicio_id = s.id AND a.fin IS NULL ORDER BY a.id DESC LIMIT 1) AS red_ipv4`,
            ),
            cliente.raw(
                `(SELECT jsonb_build_object('red_id', r4.id, 'cidr', r4.cidr::text, 'gateway', ${sqlHostGatewayEfectivo('r4')})
                    FROM network.servidores_pppoe sp JOIN network.redes_ipv4 r4 ON r4.id = sp.red_ipv4_id
                   WHERE sp.id = s.servidor_pppoe_id) AS red_servidor`,
            ),
            // La regla única de A1 (`contratos/red-acceso.md` §2): red de la IPv4 o red del servidor.
            cliente.raw(`${sqlLocalAddress('s')} AS local_address`),
            's.servidor_pppoe_id',
            cliente.raw(
                // Solo el prefijo delegado (propio del servicio): el /64 de enlace de WISP es el del
                // segmento, compartido con RA (`infra/mikrotik/README.md`), y no va en la cola.
                `ARRAY(SELECT a.prefijo::text FROM network.ipv6_asignaciones a
                        WHERE a.servicio_id = s.id AND a.fin IS NULL AND a.tipo = 'delegacion') AS prefijos_v6`,
            ),
            cliente.raw(
                // Sesión PPPoE abierta más reciente: sus direcciones van a las listas del árbol.
                `(SELECT jsonb_build_object('ipv4', host(ses.ipv4), 'enlace', ses.prefijo_enlace_v6::text,
                                            'delegado', ses.prefijo_delegado_v6::text,
                                            'inicio', ses.inicio,
                                            'estrategia', ses.estrategia_velocidad)
                    FROM network.sesiones ses
                   WHERE ses.servicio_id = s.id AND ses.fin IS NULL
                   ORDER BY ses.inicio DESC, ses.id DESC LIMIT 1) AS sesion`,
            ),
            // promoción de velocidad de A1 (decisión del PM 18): la cola simple sigue la velocidad efectiva
            cliente.raw(`${sqlPromocionVigente('s')} AS promocion`),
            // Padre del plan partido en grupos (control-velocidad.md §14.3): vale solo en su router y plan.
            cliente.raw(
                `(SELECT g.grupo FROM network.grupos_padre g
                   WHERE g.servicio_id = s.id AND g.router_id = s.router_id AND g.plan_id = s.plan_id) AS grupo_padre`,
            ),
        )
}

/** Estrategias del router y excepción del plan en él, de una fila con esas columnas. */
export function estrategiaDeFila(fila: Record<string, unknown>, tipo: TipoConexion): Estrategia {
    const control: ControlVelocidad = fila.control_velocidad === 'arbol_pcq' ? 'arbol_pcq' : 'simple'
    return estrategiaEfectiva(
        estrategiasDeFila(fila.estrategia_velocidad, control),
        leerExcepcion(fila.pr_estrategia_velocidad),
        tipo,
    )
}

function aServicio(fila: FilaServicio): ServicioRed {
    const plan = leerVelocidad(fila)
    const excepcion = {
        reuso: fila.pr_reuso as number | null,
        garantizado_pct: fila.pr_garantizado_pct as number | null,
        rafaga_bajada_kbps: fila.pr_rafaga_bajada_kbps as number | null,
        rafaga_subida_kbps: fila.pr_rafaga_subida_kbps as number | null,
        rafaga_umbral_pct: fila.pr_rafaga_umbral_pct as number | null,
        rafaga_segundos: fila.pr_rafaga_segundos as number | null,
        prioridad: fila.pr_prioridad as number | null,
    }
    // Router sin RADIUS: PPPoE va por perfil (`radius_rate_limit` → `perfil_ppp`, pppoe-local.md §5).
    const local = fila.modo_seguridad === 'api'
    const ppp = (e: Estrategia) => (local ? estrategiaLocal(e) : e)
    const estrategia =
        fila.tipo_conexion === 'pppoe'
            ? ppp(estrategiaDeFila(fila, 'pppoe'))
            : estrategiaDeFila(fila, fila.tipo_conexion)
    const texto = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
    return {
        servicio_id: Number(fila.servicio_id),
        estado: fila.estado,
        estrategia,
        estrategia_pppoe: ppp(estrategiaDeFila(fila, 'pppoe')),
        // Una sesión PPPoE conserva la estrategia con la que entró hasta reconectar (control-velocidad.md §4).
        estrategia_sesion:
            fila.tipo_conexion === 'pppoe' && fila.sesion
                ? ppp(estrategiaDeCopia(fila.sesion.estrategia) ?? estrategia)
                : null,
        user_ppp: texto(fila.user_ppp),
        pass_ppp: texto(fila.pass_ppp),
        prefijo_enlace: texto(fila.prefijo_enlace),
        red_ipv4: leerRedGateway(fila.red_ipv4),
        red_servidor: leerRedGateway(fila.red_servidor),
        local_address: texto(fila.local_address),
        servidor_pppoe_id:
            fila.servidor_pppoe_id === null || fila.servidor_pppoe_id === undefined
                ? null
                : Number(fila.servidor_pppoe_id),
        pools: {
            ipv4: texto(fila.pool_ipv4),
            enlace: texto(fila.pool_ipv6_enlace),
            delegado: texto(fila.pool_ipv6_delegacion),
        },
        tipo_conexion: fila.tipo_conexion,
        router_id: Number(fila.router_id),
        plan_id: Number(fila.plan_id),
        ipv4: fila.ipv4,
        prefijos_v6: fila.prefijos_v6 ?? [],
        mac: fila.mac,
        amarre_ip_mac: Boolean(fila.amarre_ip_mac),
        sesion: fila.sesion
            ? { ipv4: fila.sesion.ipv4, enlace: fila.sesion.enlace, delegado: fila.sesion.delegado }
            : null,
        velocidad: velocidadConPromocion(velocidadEfectiva(plan, excepcion), leerPromocion(fila.promocion)),
        grupo_padre:
            fila.grupo_padre === null || fila.grupo_padre === undefined ? null : Number(fila.grupo_padre),
    }
}

/** El servicio con su velocidad efectiva, o null si no existe. */
export async function servicioRed(
    servicioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ServicioRed | null> {
    const fila = (await consultaServicios(cliente).where('s.id', servicioId).first()) as FilaServicio | null
    return fila ? aServicio(fila) : null
}

/**
 * Estados que no tienen nada en el router: retirado y pendiente de instalación
 * (`contratos/instalacion.md` §3). El reconciliador borra lo que encuentre de ellos (huérfanos).
 */
export const ESTADOS_SIN_RED = ['retirado', 'pendiente_instalacion'] as const

/** Servicios sin PPPoE, no retirados ni pendientes, de un router: lo que el reconciliador debe ver en él. */
export async function serviciosRedDeRouter(
    routerId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ServicioRed[]> {
    const filas = (await consultaServicios(cliente)
        .where('s.router_id', routerId)
        .whereNot('s.tipo_conexion', 'pppoe')
        .whereNotIn('s.estado', [...ESTADOS_SIN_RED])
        .orderBy('s.id')) as FilaServicio[]
    return filas.map(aServicio)
}

/**
 * Servicios no retirados ni pendientes de instalación de un router, de cualquier tipo (también
 * PPPoE): base del control de velocidad. Un pendiente no cuenta para el padre del plan ni crea el
 * perfil `plan-<id>` hasta que se activa.
 */
export async function serviciosVigentesDeRouter(
    routerId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ServicioRed[]> {
    const filas = (await consultaServicios(cliente)
        .where('s.router_id', routerId)
        .whereNotIn('s.estado', [...ESTADOS_SIN_RED])
        .orderBy('s.id')) as FilaServicio[]
    return filas.map(aServicio)
}

/** Estrategia con la que está limitado hoy un servicio: la de su sesión PPPoE abierta, o la vigente. */
export function estrategiaVigente(s: ServicioRed): Estrategia {
    return s.tipo_conexion === 'pppoe' && s.estrategia_sesion ? s.estrategia_sesion : s.estrategia
}

/** Targets de un servicio en una cola: IPv4 y prefijo delegado (WISP) o las direcciones de la sesión (PPPoE). */
export function targetsServicio(s: ServicioRed): string[] {
    if (s.tipo_conexion === 'pppoe') {
        if (!s.sesion) return []
        return [s.sesion.ipv4 ? `${s.sesion.ipv4}/32` : null, s.sesion.enlace, s.sesion.delegado].filter(
            (t): t is string => t !== null,
        )
    }
    return s.ipv4 ? [`${s.ipv4}/32`, ...s.prefijos_v6] : []
}

/**
 * Grupos (plan × familia de colas) con servicios vigentes en el router, para `estadoVelocidadRouter`:
 * velocidad efectiva, cuántos cuentan para el padre, colas WISP hijas, clientes de la cola PCQ y el
 * perfil PPP que necesita el plan.
 *
 * Cada servicio cuenta en el grupo de la estrategia con la que está limitado hoy (`estrategiaVigente`:
 * una sesión PPPoE de antes del último cambio, la anterior), y además hace existir el grupo de su
 * estrategia vigente: lo nuevo se crea antes de que reconecte (`contratos/control-velocidad.md` §4).
 * Las sesiones PPPoE no hacen falta para las colas dinámicas: se leen del router.
 */
/** Conteo del grupo `grupo` del padre del plan (lo crea vacío). */
function grupoDe(g: PlanRouter, grupo: number): ConteoGrupo {
    const grupos = (g.grupos ??= {})
    return (grupos[grupo] ??= {
        servicios: 0,
        activos: 0,
        limitados: 0,
        dinamicos: { activos: 0, limitados: 0 },
        pcq_activo: [],
        pcq_limitado: [],
    })
}

export function planesDeRouter(router: RouterVelocidad, servicios: ServicioRed[]): PlanRouter[] {
    const local = router.modo_seguridad === 'api'
    const grupos = new Map<string, PlanRouter>()
    const grupo = (s: ServicioRed, e: Estrategia): PlanRouter => {
        const fam = familia(e.aplicacion)
        const clave = `${s.plan_id}|${fam}`
        let g = grupos.get(clave)
        if (!g) {
            g = {
                plan_id: s.plan_id,
                familia: fam,
                velocidad: s.velocidad,
                estrategia: e,
                servicios: 0,
                activos: 0,
                limitados: 0,
                dinamicos: { activos: 0, limitados: 0 },
                al_router: { estaticos: SIN_HIJOS, dinamicos: SIN_HIJOS },
                en_activo: 0,
                en_limitado: 0,
                hijas: [],
                pcq: null,
                perfil: null,
                tipos_hoja: [],
            }
            grupos.set(clave, g)
        }
        // Representa al grupo lo que cuelga de un padre (padre y extras iguales por la regla 6).
        if (g.estrategia.padre === 'ninguno' && e.padre !== 'ninguno' && e.aplicacion !== 'pcq_plan') {
            g.estrategia = e
        }
        if (e.tipo_cola !== 'default' && e.tipo_cola !== 'pcq' && !g.tipos_hoja.includes(e.tipo_cola)) {
            g.tipos_hoja.push(e.tipo_cola)
        }
        if (e.aplicacion === 'pcq_plan' && !g.pcq) g.pcq = { estrategia: e, activo: [], limitado: [] }
        return g
    }
    for (const s of servicios) {
        if (s.estado === 'retirado' || s.estado === 'pendiente_instalacion') continue
        const actual = s.estrategia
        const vigente = estrategiaVigente(s)
        grupo(s, actual)
        // El perfil `plan-<id>` lo pide la estrategia PPPoE del plan en el router, solo si el plan tiene
        // servicios PPPoE en él: un servicio WISP no hace existir objetos del modo PPPoE (bug del PM,
        // 5 nov: se escribían el perfil, su padre y el árbol a la vez). Si ya no lo necesita, el de las
        // sesiones viejas.
        let nuevo: PlanRouter | null = null
        if (s.tipo_conexion === 'pppoe' && necesitaPerfil(s.estrategia_pppoe, s.plan_id, s.velocidad.reuso)) {
            nuevo = grupo(s, s.estrategia_pppoe)
            nuevo.perfil = s.estrategia_pppoe
        }
        const g = grupo(s, vigente)
        if (
            s.tipo_conexion === 'pppoe' &&
            !g.perfil &&
            !nuevo?.perfil &&
            necesitaPerfil(vigente, s.plan_id, s.velocidad.reuso)
        ) {
            g.perfil = vigente
        }
        // Sin RADIUS todo plan con PPPoE necesita sus perfiles (`plan-<id>[-limitado]`): el secret
        // apunta a ellos, también en el árbol (`address-list` del plan). Pools: los del plan.
        if (local && s.tipo_conexion === 'pppoe') {
            if (!g.perfil && !nuevo?.perfil) g.perfil = vigente
            const p = nuevo?.perfil ? nuevo : g
            if (!p.pools && s.pools && (s.pools.ipv4 || s.pools.enlace || s.pools.delegado)) {
                p.pools = s.pools
            }
        }
        g.servicios++
        // Direcciones de su sesión (o las fijas): cubren su cola dinámica `<pppoe-usuario>` en el `target`
        // del padre (`targetPadre`).
        if (s.tipo_conexion === 'pppoe' && s.user_ppp) {
            const direcciones = targetsColaServicio(s)
            if (direcciones.length > 0) (g.sesiones_ppp ??= {})[s.user_ppp] = direcciones
        }
        // Padre partido en grupos (control-velocidad.md §14.3): el grupo existe mientras tenga servicios
        // asignados (también suspendidos o sin sesión, para que su lugar no se mueva).
        const grupoVigente = grupoEfectivo(vigente, s.velocidad.reuso, s.grupo_padre)
        const grupoNuevo = grupoEfectivo(s.estrategia, s.velocidad.reuso, s.grupo_padre)
        const conteo = grupoVigente ? grupoDe(g, grupoVigente) : null
        if (grupoNuevo && g.familia === 'simple') grupoDe(g, grupoNuevo).servicios++
        // Un suspendido no es hijo de ningún padre (su cola sale del padre o va al perfil de corte).
        if (s.estado === 'suspendido') continue
        const vel = velocidadConExtras(s.velocidad, vigente.extras)
        const limitado = s.estado === 'limitado'
        if (g.familia === 'arbol') {
            // Cuenta si su dirección está en la lista del plan (PPPoE: con sesión abierta).
            if (targetsServicio(s).length === 0) continue
            g.activos++
            if (limitado) g.en_limitado++
            else g.en_activo++
            continue
        }
        const padre = padreCliente(vigente, s.plan_id, vel.reuso, grupoVigente)
        /** El servicio es hijo de `padre` con su velocidad efectiva (`dinamico` = sesión PPPoE). */
        const contar = (dinamico: boolean) => {
            if (padrePlanDeNombre(padre)?.plan_id === s.plan_id) {
                if (limitado) g.limitados++
                else g.activos++
                if (dinamico) g.dinamicos[limitado ? 'limitados' : 'activos']++
                if (conteo) {
                    if (limitado) conteo.limitados++
                    else conteo.activos++
                    if (dinamico) conteo.dinamicos[limitado ? 'limitados' : 'activos']++
                }
            } else if (padre === NOMBRE_PADRE_ROUTER) {
                const uno = hijosDelPlan(vel, limitado ? { activos: 0, limitados: 1 } : { activos: 1 })
                const clave = dinamico ? 'dinamicos' : 'estaticos'
                g.al_router[clave] = sumarHijos(g.al_router[clave], uno)
            }
        }
        if (vigente.aplicacion === 'pcq_plan') {
            const pcq = g.pcq ?? (g.pcq = { estrategia: vigente, activo: [], limitado: [] })
            const targets = targetsServicio(s)
            pcq[limitado ? 'limitado' : 'activo'].push(...targets)
            if (conteo) conteo[limitado ? 'pcq_limitado' : 'pcq_activo'].push(...targets)
            if (targets.length > 0) contar(false)
            continue
        }
        if (vigente.aplicacion !== 'cola_simple') {
            // PPPoE con la cola dinámica de su sesión (el perfil le pone el padre): sin sesión, sin cola.
            if (s.tipo_conexion === 'pppoe' && s.sesion) contar(true)
            continue
        }
        const targets = targetsColaServicio(s)
        if (targets.length === 0) continue
        if (padre === 'none') continue
        contar(false)
        // `limit-at` de la cola WISP (el mismo que arma `estado_deseado.ts`), para la regla de oro.
        const limitAt = kbpsPar(propiedadesCola(rateLimitServicio(vel, s.estado))['limit-at']!)
        let hijas = g.hijas.find((h) => h.padre === padre)
        if (!hijas) {
            hijas = { padre, targets: [], limit_at_kbps: { subida: 0, bajada: 0 } }
            g.hijas.push(hijas)
        }
        hijas.targets.push(...targets)
        hijas.limit_at_kbps.subida += limitAt.subida
        hijas.limit_at_kbps.bajada += limitAt.bajada
    }
    // local-address del perfil (`local_address.ts`): red del pool del plan y redes de sus PPPoE.
    for (const g of grupos.values()) {
        if (!g.perfil) continue
        const delPlan = servicios.filter(
            (s) =>
                s.plan_id === g.plan_id &&
                s.tipo_conexion === 'pppoe' &&
                s.estado !== 'retirado' &&
                s.estado !== 'pendiente_instalacion',
        )
        g.redes = {
            // la red de cada servicio, como `sqlLocalAddress`: la de su IPv4 o, sin IPv4, la de su servidor
            servicios: delPlan.flatMap((s) => {
                const red = s.red_ipv4 ?? (s.ipv4 ? null : s.red_servidor)
                return red ? [red] : []
            }),
            router: router.redes_ipv4 ?? [],
        }
        g.servidores = [
            ...new Set(delPlan.flatMap((s) => (s.servidor_pppoe_id ? [s.servidor_pppoe_id] : []))),
        ].sort((a, b) => a - b)
    }
    return [...grupos.values()].sort((a, b) => a.plan_id - b.plan_id || a.familia.localeCompare(b.familia))
}

/** ¿El router necesita objetos de velocidad (árbol, padres, colas PCQ, perfiles o tipos de cola)? */
export function necesitaVelocidad(router: RouterVelocidad, planes: PlanRouter[]): boolean {
    const estado = estadoVelocidadRouter(router, planes, new Map())
    return estado.presentes.length > 0 || estado.conservar.length > 0 || estado.errores.length > 0
}

/**
 * Routers donde el dispatcher escribió alguna vez para el servicio (`audit.red`, tipo `routeros`):
 * al cambiar de router o de tipo, ahí puede quedar algo que limpiar.
 */
export async function routersConHistorial(
    servicioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<number[]> {
    const filas = (await cliente
        .from('audit.red as a')
        .join('network.routers as r', 'r.id', 'a.router_id')
        .where('a.servicio_id', servicioId)
        .where('a.tipo', 'routeros')
        // un router unido a otro (`routers.unir`) es el mismo equipo que el que queda: limpiar en él
        // borraría lo que el router actual acaba de crear (`contratos/routers.md`)
        .whereNull('r.unido_a_id')
        .distinct('a.router_id')) as Array<{ router_id: number }>
    return filas.map((f) => Number(f.router_id))
}

/**
 * Routers activos que se reconcilian: los que tienen servicios sin PPPoE y los que ArgosIsp
 * administra por la API (con credenciales y servicios: control de velocidad, perfiles PPP, árbol).
 * Con `planId`, solo los que tienen servicios de ese plan.
 */
export async function routersConServiciosSinPppoe(
    opciones: { planId?: number } = {},
    cliente: QueryClientContract = db.connection(),
): Promise<number[]> {
    const consulta = cliente
        .from('core.servicios as s')
        .join('network.routers as r', 'r.id', 's.router_id')
        .where('r.activo', true)
        .where((q) =>
            q
                .whereNot('s.tipo_conexion', 'pppoe')
                .orWhere((c) => c.whereNotNull('r.api_usuario').whereNotNull('r.api_password')),
        )
        .distinct('s.router_id')
    if (opciones.planId) consulta.where('s.plan_id', opciones.planId)
    const filas = (await consulta) as Array<{ router_id: number }>
    return filas.map((f) => Number(f.router_id)).sort((a, b) => a - b)
}

/**
 * Routers que se sondean por `/ppp/active` (`contratos/pppoe-local.md` §6): activos, con credenciales
 * de la API y sin RADIUS, más los que pasaron a RADIUS con sesiones de sondeo todavía abiertas.
 */
export async function routersConSesionesPpp(
    cliente: QueryClientContract = db.connection(),
): Promise<number[]> {
    const filas = (await cliente
        .from('network.routers as r')
        .where('r.activo', true)
        .whereNotNull('r.api_usuario')
        .whereNotNull('r.api_password')
        .where((q) =>
            q
                .where('r.modo_seguridad', 'api')
                .orWhereExists((e) =>
                    e
                        .from('network.sesiones as ses')
                        .whereRaw('ses.router_id = r.id')
                        .where('ses.origen', 'sondeo')
                        .whereNull('ses.fin'),
                ),
        )
        .orderBy('r.id')
        .select('r.id')) as Array<{ id: number }>
    return filas.map((f) => Number(f.id))
}

/** Valores para routers que no definen `dhcp_servidor` / `interfaz_clientes` (antes que el entorno). */
export interface PredeterminadosRed {
    dhcp_servidor?: string
    interfaz_clientes?: string
}

export interface RouterDispatcher {
    nombre: string
    api: RouterApi
    red: RouterRed
    velocidad: RouterVelocidad
    /** Tiene `api_usuario` y `api_password`: ArgosIsp puede administrarlo por la API REST */
    con_credenciales: boolean
    activo: boolean
    /**
     * Router de una empresa de demostración (`#shared/empresa_demo`, `routerEsDemo`): nunca se
     * contacta. Sale además sin credenciales (`api` sin usuario ni contraseña, `con_credenciales`
     * false): cualquier cliente que se intente armar falla antes de conectar.
     */
    empresa_demo: boolean
}

interface FilaRouterDispatcher {
    id: number | string
    nombre: string
    activo: boolean
    host: string
    api_usuario: string | null
    api_password: string | null
    api_url: string | null
    api_tls_verificar: boolean
    api_ca: string | null
    dhcp_servidor: string | null
    interfaz_clientes: string | null
    control_velocidad: string
    estrategia_velocidad: unknown
    routeros_version: string | null
    capacidad_bajada_kbps: number | null
    capacidad_subida_kbps: number | null
    qos_perfil_id: number | string | null
    modo_seguridad: 'radius' | 'api'
    corte_identificacion: string
    empresa_demo: boolean
}

/**
 * Router con lo necesario para su API REST y su red (columnas de `network.routers`, contrato en
 * `contratos/routeros.md`, "Conexión del router"). Precedencia de `dhcp_servidor` e
 * `interfaz_clientes`: columna del router → `predeterminados` del llamador → `ROUTEROS_*` del entorno →
 * `all` / sin ARP. La verificación TLS es solo la del router (`api_tls_verificar`, NOT NULL).
 */
export async function routerDispatcher(
    routerId: number,
    cliente: QueryClientContract = db.connection(),
    predeterminados: PredeterminadosRed = {},
): Promise<RouterDispatcher | null> {
    const r = (await cliente
        .from('network.routers as r')
        .where('r.id', routerId)
        .select(
            'r.id',
            'r.nombre',
            'r.activo',
            'r.host',
            'r.api_usuario',
            'r.api_password',
            'r.api_url',
            'r.api_tls_verificar',
            'r.api_ca',
            'r.dhcp_servidor',
            'r.interfaz_clientes',
            'r.control_velocidad',
            'r.estrategia_velocidad',
            'r.routeros_version',
            'r.capacidad_bajada_kbps',
            'r.capacidad_subida_kbps',
            'r.qos_perfil_id',
            'r.modo_seguridad',
            'r.corte_identificacion',
            cliente.raw(`${sqlEmpresaDemo('r.empresa_sugerida_id')} AS empresa_demo`),
        )
        .first()) as FilaRouterDispatcher | null
    if (!r) return null
    const demo = r.empresa_demo === true
    const texto = (v: string | null) => (v !== null && v !== '' ? v : null)
    // empresa demo: sin credenciales, nunca se arma un cliente que conecte
    const cred = (v: string | null) => (demo ? null : texto(v))
    const kbps = (v: number | null) => (v === null ? null : Number(v))
    const estrategias = estrategiasDeFila(
        r.estrategia_velocidad,
        r.control_velocidad === 'arbol_pcq' ? 'arbol_pcq' : 'simple',
    )
    const control = controlDerivado(estrategias)
    return {
        activo: r.activo,
        nombre: r.nombre,
        api: {
            id: Number(r.id),
            host: r.host,
            api_usuario: cred(r.api_usuario),
            api_password: cred(r.api_password),
            api_url: texto(r.api_url),
            api_tls_verificar: r.api_tls_verificar,
            api_ca: texto(r.api_ca),
        },
        red: {
            router_id: Number(r.id),
            dhcp_servidor:
                texto(r.dhcp_servidor) ??
                predeterminados.dhcp_servidor ??
                env.get('ROUTEROS_DHCP_SERVIDOR') ??
                'all',
            interfaz_clientes:
                texto(r.interfaz_clientes) ??
                predeterminados.interfaz_clientes ??
                env.get('ROUTEROS_INTERFAZ_CLIENTES') ??
                null,
            control_velocidad: control,
            modo_seguridad: r.modo_seguridad,
            corte_identificacion: r.corte_identificacion === 'codigo' ? 'codigo' : 'ip',
        },
        velocidad: {
            router_id: Number(r.id),
            modo_seguridad: r.modo_seguridad,
            control,
            estrategias,
            routeros_version: texto(r.routeros_version),
            capacidad_bajada_kbps: kbps(r.capacidad_bajada_kbps),
            capacidad_subida_kbps: kbps(r.capacidad_subida_kbps),
            qos: await perfilQosRouter(r.qos_perfil_id === null ? null : Number(r.qos_perfil_id), cliente),
            redes_ipv4: await redesGatewayDeRouter(Number(r.id), cliente),
            servidores_pppoe: await servidoresGatewayDeRouter(Number(r.id), cliente),
            redes_v6: await redesV6DeRouter(Number(r.id), cliente),
        },
        con_credenciales: cred(r.api_usuario) !== null && cred(r.api_password) !== null,
        empresa_demo: demo,
    }
}

/** Redes IPv4 del router con su gateway efectivo (`sqlGatewayEfectivo`: el definido o la primera IP utilizable). */
export async function redesGatewayDeRouter(
    routerId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<RedGateway[]> {
    const filas = (await cliente
        .from('network.redes_ipv4 as r')
        .where('r.router_id', routerId)
        .orderBy('r.id')
        .select(
            'r.id',
            cliente.raw('r.cidr::text AS cidr'),
            cliente.raw(`${sqlHostGatewayEfectivo('r')} AS gateway`),
        )) as Array<{
        id: number
        cidr: string
        gateway: string | null
    }>
    return filas.flatMap((f) => leerRedGateway({ red_id: f.id, cidr: f.cidr, gateway: f.gateway }) ?? [])
}

/** Servidores PPPoE activos del router con el gateway de su red (`localAddressServidor` en bloque). */
export async function servidoresGatewayDeRouter(
    routerId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ServidorGateway[]> {
    const filas = (await cliente
        .from('network.servidores_pppoe as sp')
        .leftJoin('network.redes_ipv4 as r', 'r.id', 'sp.red_ipv4_id')
        .where('sp.router_id', routerId)
        .where('sp.activo', true)
        .orderBy('sp.id')
        .select(
            'sp.id',
            cliente.raw(
                `CASE WHEN r.id IS NULL THEN NULL ELSE ${sqlHostGatewayEfectivo('r')} END AS gateway`,
            ),
        )) as Array<{
        id: number
        gateway: string | null
    }>
    return filas.map((f) => ({ id: Number(f.id), local_address: f.gateway }))
}

/** Redes IPv4 de clientes del router (`argos-clientes`, exclusión de FastTrack). */
export async function redesV4DeRouter(
    routerId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<string[]> {
    const filas = (await cliente
        .from('network.redes_ipv4')
        .where('router_id', routerId)
        .orderBy('id')
        .select(cliente.raw('cidr::text AS cidr'))) as Array<{ cidr: string }>
    return filas.map((f) => f.cidr)
}

/** Bloques IPv6 del router (`network.ipv6_bloques`): redes IPv6 de sus clientes (bypass del portal). */
export async function redesV6DeRouter(
    routerId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<string[]> {
    const filas = (await cliente
        .from('network.ipv6_bloques')
        .where('router_id', routerId)
        .orderBy('id')
        .select(cliente.raw('prefijo::text AS prefijo'))) as Array<{ prefijo: string }>
    return filas.map((f) => f.prefijo)
}

/** Estrategias en uso en el router: las suyas por tipo y las efectivas de sus servicios. */
export function estrategiasEnUso(router: RouterVelocidad, servicios: ServicioRed[]): Estrategia[] {
    return [...Object.values(router.estrategias), ...servicios.map((s) => s.estrategia)]
}

/**
 * Firma de la estrategia vigente de un router (o de la excepción de un plan en él): la lleva el job
 * del cambio para saber si otro cambio posterior lo superó. Misma forma que `firmaDeEvento`.
 */
export async function firmaEstrategia(
    routerId: number,
    planId: number | null,
    cliente: QueryClientContract = db.connection(),
): Promise<string> {
    if (planId === null) {
        const r = (await cliente
            .from('network.routers')
            .where('id', routerId)
            .select('estrategia_velocidad', 'control_velocidad')
            .first()) as { estrategia_velocidad: unknown; control_velocidad: string } | null
        return JSON.stringify(
            r
                ? estrategiasDeFila(
                      r.estrategia_velocidad,
                      r.control_velocidad === 'arbol_pcq' ? 'arbol_pcq' : 'simple',
                  )
                : null,
        )
    }
    const pr = (await cliente
        .from('network.planes_routers')
        .where('router_id', routerId)
        .where('plan_id', planId)
        .select('estrategia_velocidad')
        .first()) as { estrategia_velocidad: unknown } | null
    return JSON.stringify(leerExcepcion(pr?.estrategia_velocidad))
}

/** Firma del destino de un `router.estrategia_cambiada` (comparable con `firmaEstrategia`). */
export function firmaDeEvento(planId: number | null, a: unknown): string {
    return JSON.stringify(planId === null ? leerEstrategias(a) : leerExcepcion(a))
}

/** URLs de corte configuradas (`core.empresas.url_corte` de las empresas activas), para el walled garden. */
export async function urlsCorte(cliente: QueryClientContract = db.connection()): Promise<string[]> {
    const filas = (await cliente
        .from('core.empresas')
        .where('activa', true)
        .whereNotNull('url_corte')
        .orderBy('id')
        .select('url_corte')) as Array<{ url_corte: string }>
    return filas.map((f) => f.url_corte)
}

/** Routers activos con credenciales de la API (los que el reconciliador puede tocar). */
export async function routersConApi(cliente: QueryClientContract = db.connection()): Promise<number[]> {
    const filas = (await cliente
        .from('network.routers')
        .where('activo', true)
        .whereNotNull('api_usuario')
        .whereNotNull('api_password')
        .orderBy('id')
        .select('id')) as Array<{ id: number }>
    return filas.map((f) => Number(f.id))
}
