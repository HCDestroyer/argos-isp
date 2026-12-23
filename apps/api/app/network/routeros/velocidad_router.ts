import {
    formatoKbps,
    hijo,
    hijosDelPlan,
    limitesPadrePlan,
    limitesPadreSuma,
    mayorHijos,
    rateLimitServicio,
    SIN_HIJOS,
    sumarHijos,
    topePadre,
    type ControlVelocidad,
    type ParKbps,
    type SumaHijos,
    type VelocidadPlan,
} from '#network/velocidad'
import {
    COMMENT_PADRE_ROUTER,
    conNivelPlan,
    conNivelRouter,
    kindTipoHoja,
    NOMBRE_PADRE_ROUTER,
    nombrePadrePlan,
    nombreTipoHoja,
    padreCliente,
    conQos,
    velocidadConExtras,
    type Estrategia,
    type EstrategiasRouter,
    type Familia,
    type TipoCola,
} from '#network/estrategia_velocidad'
import type { ObjetoRouterOS, Propiedades, RutaRouterOS } from '#network/routeros/cliente'
import {
    claseResto,
    objetosClasificacion,
    objetosQosPlan,
    PREFIJO_COMMENT_QOS,
    QOS_MAX_HOJAS,
    type PerfilQosRouter,
} from '#network/qos'
import { diferencias, normalizarValor } from '#network/routeros/normalizar'
import { perfilesLocales, type PoolsPlan } from '#network/routeros/pppoe_local'
import { agregarTarget, excedeTarget, MAX_ELEMENTOS_TARGET } from '#network/routeros/target'
import {
    commentPerfilPlanServidor,
    nombrePerfilPlanServidor,
    perfilesPorServidor,
    type ServidorGateway,
} from '#network/routeros/red_acceso'
import {
    gatewayUnico,
    localAddressPerfil,
    type LocalAddress,
    type RedesPlan,
    type RedGateway,
} from '#network/routeros/local_address'

/**
 * Estado deseado del control de velocidad de un router (`contratos/control-velocidad.md`): los
 * objetos por plan y por router, no los de cada servicio (esos están en `estado_deseado.ts`). Función
 * pura: con lo que dice Postgres (grupos de plan × familia, de `planesDeRouter`) y lo que se leyó del
 * router (perfil PPP base, colas dinámicas de PPPoE), qué debe existir.
 *
 * Familia de colas simples (`radius_rate_limit`, `perfil_ppp`, `cola_simple`, `pcq_plan`):
 *
 * | Menú | Clave | Cuándo |
 * | --- | --- | --- |
 * | `/queue/type` `argosisp-sfq` / `-fq-codel` / `-cake` | `name` | Alguna hoja usa ese `tipo_cola` |
 * | `/queue/type` `argosisp-plan-<id>[-limitado]-pcq-<sentido>` | `name` | Plan con `pcq_plan` |
 * | `/queue/simple` `argosisp-router` | `comment = argosisp:router` | Algo usa `por_router` o `jerarquico` |
 * | `/queue/simple` `argosisp-plan-<id>` | `comment = argosisp:plan:<id>` | `por_plan` con reuso > 1, o `jerarquico` |
 * | `/queue/simple` `argosisp-plan-<id>-pcq[-limitado][-<n>]` | `comment = argosisp:plan:<id>:pcq[:limitado][:<n>]` | Plan con `pcq_plan` (`-<n>`: parte n > 1 con más de 128 clientes) |
 * | `/ppp/profile` `plan-<id>` | `comment = argosisp:plan:<id>` | PPPoE con padre, `tipo_cola` propio o `perfil_ppp` |
 *
 * Familia árbol (`arbol_pcq`): tipos PCQ, nodos globales (con `por_router`/`jerarquico`), nodos del
 * plan y mangle, como hasta ahora.
 *
 * - `target` de cada cola padre = los `target` de sus hijas (colas WISP, colas `-pcq`, padres de plan y
 *   colas dinámicas de PPPoE que el router ya puso bajo ella, cubiertas por las direcciones de su sesión
 *   y no por `<pppoe-usuario>`, `targetPadre`). Un `target` amplio capturaría el
 *   tráfico de clientes de otros planes; sin hijas se usa `TARGET_SIN_HIJAS`. El `target` se agrega de forma
 *   exacta (`agregarTarget`: /32 y prefijos contiguos colapsados, sin cubrir direcciones ajenas).
 * - RouterOS 7 acepta como mucho `MAX_ELEMENTOS_TARGET` (128) elementos en `target`. Una cola padre que
 *   aun agregada pasaría el tope **no se escribe**: queda la regla de oro `target_maximo` (fila en
 *   `audit.red`, `routeros.fallido`, aviso en el diagnóstico) y el router conserva la que tiene. No se parte
 *   en varios padres hermanos (perdería el techo compartido) ni se ensancha a la red de clientes (el padre
 *   tomaría el tráfico de clientes de otros planes): según el manual de RouterOS 7 un paquete va a la
 *   primera cola cuyo `target` coincide y el padre solo cuenta el tráfico de las hijas que capta, así que su
 *   `target` debe cubrir el de cada hija y nada más, en IPv4 y en IPv6. Las colas `-pcq` (hojas sin límite
 *   propio) sí se parten en hermanas de hasta 128 (`partesPcq`).
 * - Un padre o perfil con colas dinámicas colgando no se borra (sesiones conectadas antes de un
 *   cambio): se conserva hasta que reconectan.
 */

export const PREFIJO_COMMENT_PLAN = 'argosisp:plan:'
export const PREFIJO_COMMENT_GLOBAL = 'argosisp:global:'

/** Dirección de documentación (RFC 5737): nunca la tiene un cliente. `target` de un padre sin hijas. */
export const TARGET_SIN_HIJAS = '192.0.2.255/32'

/** Perfil PPP del que se copian pools, DNS e IPv6 (el `default-profile` del PPPoE server). */
export const PERFIL_PPP_BASE = 'default'

/**
 * Propiedades del perfil base que se copian a `plan-<id>` (nunca `rate-limit` ni `parent-queue`). Nunca
 * direcciones (`contratos/red-acceso.md` §6.1): el `local-address` sale del gateway de la red IPv4
 * (`local_address.ts`) y la dirección del cliente, de su asignación (`Framed-IP-Address` o el
 * `remote-address` del secret) o del pool del plan en el router (`planes_routers.pool_ipv4`).
 */
export const PROPIEDADES_PERFIL_BASE = [
    'remote-ipv6-prefix-pool',
    'dhcpv6-pd-pool',
    'use-ipv6',
    'dns-server',
    'wins-server',
    'change-tcp-mss',
    'use-compression',
    'use-encryption',
    'use-mpls',
    'use-upnp',
    'only-one',
    'idle-timeout',
    'session-timeout',
    'address-list',
    'interface-list',
    'incoming-filter',
    'outgoing-filter',
    'bridge',
    'on-up',
    'on-down',
] as const

export function commentPlan(planId: number): string {
    return `${PREFIJO_COMMENT_PLAN}${planId}`
}

/** `name` de la cola padre del plan (familia de colas simples). */
export function nombrePadre(planId: number): string {
    return nombrePadrePlan(planId)
}

/** `name` del perfil PPP del plan (`Mikrotik-Group` que manda `aaa`). */
export function nombrePerfil(planId: number): string {
    return `plan-${planId}`
}

/** `argosisp:plan:<id>` → id; null si no es un comment de plan. */
export function planDeComment(comment: string | undefined): number | null {
    if (!comment?.startsWith(PREFIJO_COMMENT_PLAN)) return null
    const id = Number(comment.slice(PREFIJO_COMMENT_PLAN.length).split(':')[0])
    return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * ¿El plan lleva cola padre en modo `simple`? (reuso efectivo > 1). Se conserva por compatibilidad
 * con el modo obsoleto; el dispatcher usa `conNivelPlan` de la estrategia.
 */
export function conPadreSimple(control: ControlVelocidad, velocidad: Pick<VelocidadPlan, 'reuso'>): boolean {
    return control === 'simple' && velocidad.reuso > 1
}

export interface RouterVelocidad {
    router_id: number
    /** Derivado de `estrategias` (obsoleto) */
    control: ControlVelocidad
    estrategias: EstrategiasRouter
    capacidad_bajada_kbps: number | null
    capacidad_subida_kbps: number | null
    /** Versión de RouterOS leída del router (null = no se sabe) */
    routeros_version: string | null
    /**
     * Perfil de QoS del router (`contratos/qos.md`): el suyo o el predeterminado, con sus clases
     * activas. Solo se usa en los planes del árbol con el extra `qos`. null/ausente = sin QoS.
     */
    qos?: PerfilQosRouter | null
    /**
     * `network.routers.modo_seguridad` (ausente = `radius`). Con `api` (PPPoE sin RADIUS,
     * `contratos/pppoe-local.md`) los perfiles `plan-<id>` y `plan-<id>-limitado` los arma
     * `perfilesLocales`, en las dos familias.
     */
    modo_seguridad?: 'radius' | 'api'
    /** Redes IPv4 del router con su gateway (`local-address` de los perfiles; ausente = ninguna) */
    redes_ipv4?: RedGateway[]
    /** Servidores PPPoE activos del router con el gateway de su red (perfiles por servidor con RADIUS) */
    servidores_pppoe?: ServidorGateway[]
}

/** Colas WISP (`cola_simple`) que cuelgan de un padre. */
export interface HijasWisp {
    /** `name` del padre (`argosisp-plan-<id>` o `argosisp-router`) */
    padre: string
    targets: string[]
    limit_at_kbps: { subida: number; bajada: number }
}

/** Clientes de la cola PCQ del plan (`pcq_plan`). */
export interface PcqPlan {
    estrategia: Estrategia
    activo: string[]
    limitado: string[]
}

/** Un plan con servicios en el router, en una familia de colas (grupo de `planesDeRouter`). */
export interface PlanRouter {
    plan_id: number
    familia: Familia
    /** Velocidad efectiva en el router (plantilla + `planes_routers`), sin extras */
    velocidad: VelocidadPlan
    /** Estrategia del grupo: la de lo que cuelga de un padre (padre y extras son los mismos, regla 6) */
    estrategia: Estrategia
    /** Servicios no retirados del plan en el grupo (de cualquier tipo) */
    servicios: number
    /**
     * Hijos que la cola padre del plan contiene de verdad (`contratos/control-velocidad.md` §«Padres»):
     * en estado `activo` (velocidad del plan) y `limitado` (velocidad limitada). Un suspendido o un
     * servicio sin cola (PPPoE sin sesión abierta, WISP sin IPv4) no cuenta.
     */
    activos: number
    limitados: number
    /** De esos, los que son sesiones PPPoE (colas dinámicas): el router también se lee */
    dinamicos: { activos: number; limitados: number }
    /** Hijos de este plan colgados directo del padre del router: colas estáticas y sesiones PPPoE */
    al_router: { estaticos: SumaHijos; dinamicos: SumaHijos }
    /** Árbol: en estado `activo` y en estado `limitado`, con dirección en la lista del plan */
    en_activo: number
    en_limitado: number
    /** Colas WISP del plan con padre */
    hijas: HijasWisp[]
    /** Cola PCQ del plan, si algún tipo usa `pcq_plan` */
    pcq: PcqPlan | null
    /** Estrategia PPPoE que necesita el perfil `plan-<id>`, o null */
    perfil: Estrategia | null
    /** Tipos de cola de las hojas (sin `default` ni `pcq`) */
    tipos_hoja: TipoCola[]
    /** Pools del plan en el router (solo sin RADIUS: van en sus perfiles) */
    pools?: PoolsPlan | null
    /** Redes de las que sale el `local-address` del perfil `plan-<id>` (`local_address.ts`) */
    redes?: RedesPlan | null
    /** Servidores PPPoE por los que el plan tiene servicios en el router */
    servidores?: number[]
    /**
     * Direcciones de cada usuario PPPoE del plan (`user_ppp → [IPv4/32, /64, /56]`): las de su sesión
     * abierta en `network.sesiones` o, sin ella, las fijas del servicio. Con ellas el `target` de un padre
     * cubre la cola dinámica `<pppoe-usuario>` por sus direcciones (`targetPadre`).
     */
    sesiones_ppp?: Record<string, string[]>
}

/**
 * Valor de velocidad de RouterOS (`rx/tx`, con o sin sufijo, o bits como lo devuelve el router)
 * → kbps por sentido (`rx` = subida del cliente, `tx` = bajada).
 */
export function kbpsPar(valor: string | undefined): { subida: number; bajada: number } {
    const [rx = '0', tx = rx] = normalizarValor(valor ?? '0').split('/')
    const kbps = (v: string) => (Number.isFinite(Number(v)) ? Math.floor(Number(v) / 1000) : 0)
    return { subida: kbps(rx), bajada: kbps(tx) }
}

/** Regla de oro del contrato que el router no cumpliría (`routeros.fallido` con el detalle). */
export interface ErrorReglaOro {
    plan_id: number | null
    regla: 'limit_at_hijos' | 'limit_at_global' | 'limit_at_router' | 'ipv6' | 'qos_costo' | 'target_maximo'
    detalle: string
}

/** Un objeto del control de velocidad: menú, clave de identidad (`comment` o `name`) y propiedades. */
export interface ObjetoVelocidad {
    ruta: RutaRouterOS
    clave: Propiedades
    propiedades: Propiedades
    /** Propiedades que no deben estar puestas: si el router las tiene, se quitan con `unset` */
    quitar?: string[]
}

/** Propiedades de `quitar` que el objeto del router todavía tiene puestas. */
export function porQuitar(
    objeto: Pick<ObjetoVelocidad, 'quitar'>,
    actual: ObjetoRouterOS | undefined,
): string[] {
    if (!actual) return []
    return (objeto.quitar ?? []).filter((k) => {
        const v = actual[k]
        return v !== undefined && v !== '' && v !== '0.0.0.0' && v !== 'none'
    })
}

/**
 * Propiedades de un perfil `plan-<id>` que dependen de la estrategia o de los pools del plan: si la
 * estrategia vigente no las pone, se quitan (`unset`). `asegurar` solo corrige lo que se desea, así
 * que sin esto un perfil que pasó de árbol a colas simples (o de `perfil_ppp` a `cola_simple`)
 * conservaría su `address-list`, `rate-limit` o `parent-queue` viejos y no quedaría igual que uno
 * creado de cero.
 */
export const PROPIEDADES_VARIABLES_PERFIL = [
    'address-list',
    'parent-queue',
    'queue-type',
    'rate-limit',
    'remote-address',
    'remote-ipv6-prefix-pool',
    'dhcpv6-pd-pool',
] as const

/** `quitar` de un perfil administrado: lo de `extra` y lo variable que `propiedades` no pone. */
export function quitarDePerfil(propiedades: Propiedades, extra: string[] = []): string[] {
    return [...new Set([...extra, ...PROPIEDADES_VARIABLES_PERFIL.filter((k) => !(k in propiedades))])]
}

/** ¿El objeto del router ya está como se desea (propiedades iguales y nada que quitar)? */
export function objetoAlDia(objeto: ObjetoVelocidad, actual: ObjetoRouterOS): boolean {
    return (
        Object.keys(diferencias(objeto.propiedades, actual)).length === 0 &&
        porQuitar(objeto, actual).length === 0
    )
}

/**
 * `local-address` de un perfil: la propiedad si hay gateway, o `quitar` (no se deja uno copiado de
 * `default` ni uno viejo). El aviso, si lo hay, va a los avisos del estado.
 */
export function conLocalAddress(la: LocalAddress): { propiedades: Propiedades; quitar: string[] } {
    return la.gateway
        ? { propiedades: { 'local-address': la.gateway }, quitar: [] }
        : { propiedades: {}, quitar: ['local-address'] }
}

/** Redes del plan para su perfil; sin datos del plan, las del router. */
export function redesDelPlan(router: RouterVelocidad, plan: PlanRouter): RedesPlan {
    return plan.redes ?? { servicios: [], router: router.redes_ipv4 ?? [] }
}

/** Gateways efectivos distintos de las redes del router (`argos-dns`). */
export function gatewaysDeRedes(redes: RedGateway[] | undefined): string[] {
    return [...new Set((redes ?? []).flatMap((r) => (r.gateway ? [r.gateway] : [])))]
}

/** `local-address` del perfil de corte (`suspendido`): el único gateway de las redes del router. */
export function localAddressCorte(redes: RedGateway[] | undefined): LocalAddress {
    return gatewayUnico(redes ?? [], 'perfil de corte')
}

export interface EstadoVelocidad {
    /** En orden de creación (padres antes que hijas) */
    presentes: ObjetoVelocidad[]
    avisos: string[]
    /** Objetos existentes que no se tocan ni se borran (`ruta|clave`) */
    conservar: string[]
    /**
     * Reglas de oro que no se cumplen: el padre (o el árbol) afectado no se escribe (queda como
     * está, en `conservar`) y el dispatcher emite `routeros.fallido` con el detalle.
     */
    errores: ErrorReglaOro[]
}

/** Menús con objetos de velocidad, en el orden en que se borran los sobrantes (hijas primero). */
export const MENUS_VELOCIDAD = [
    '/ip/firewall/mangle',
    '/ipv6/firewall/mangle',
    '/ppp/profile',
    '/queue/simple',
    '/queue/tree',
    '/queue/type',
] as const satisfies readonly RutaRouterOS[]
export type MenuVelocidad = (typeof MENUS_VELOCIDAD)[number]

/** Lo que se leyó del router (un `listar` por menú). */
export type LecturaVelocidad = Map<MenuVelocidad, ObjetoRouterOS[]>

/**
 * Tipos de cola de ArgosIsp. `/queue/type` no tiene `comment`: se identifican por nombre. El plan `0`
 * es el ejemplo de `lab.rsc` (ningún plan real tiene id 0) y no se toca.
 */
const NOMBRE_TIPO =
    /^(?:argosisp-plan-[1-9]\d*-(?:limitado-)?(?:pcq-)?(?:bajada|subida)(?:-q[1-9]\d*)?|argosisp-(?:sfq|fq-codel|cake))$/

/** ¿Es un objeto del control de velocidad que ArgosIsp administra en ese menú? */
export function esObjetoVelocidad(ruta: MenuVelocidad, objeto: ObjetoRouterOS): boolean {
    if (objeto.dynamic === 'true') return false
    if (ruta === '/queue/type') return NOMBRE_TIPO.test(objeto.name ?? '')
    const comment = objeto.comment ?? ''
    return (
        comment.startsWith(PREFIJO_COMMENT_PLAN) ||
        comment.startsWith(PREFIJO_COMMENT_GLOBAL) ||
        comment.startsWith(PREFIJO_COMMENT_QOS) ||
        comment === COMMENT_PADRE_ROUTER
    )
}

export type Sentido = 'bajada' | 'subida'
export const SENTIDOS: readonly Sentido[] = ['bajada', 'subida']

/** Padre global del árbol (`arbol_pcq`): `argosisp-global-<sentido>`, `comment = argosisp:global:<sentido>`. */
export function nombreGlobal(sentido: Sentido): string {
    return `argosisp-global-${sentido}`
}

/**
 * Address-list del plan en `arbol_pcq` (IPv4 e IPv6, mismo nombre): `argosisp-plan-<id>` o
 * `argosisp-plan-<id>-limitado`.
 */
export function listaPlan(planId: number, limitado: boolean): string {
    return `argosisp-plan-${planId}${limitado ? '-limitado' : ''}`
}

/** Nombre del tipo PCQ, del nodo del árbol y de la marca de paquete: `argosisp-plan-<id>[-limitado]-<sentido>`. */
export function nombreNodo(planId: number, limitado: boolean, sentido: Sentido): string {
    return `${listaPlan(planId, limitado)}-${sentido}`
}

/** Cola PCQ del plan (`pcq_plan`): `argosisp-plan-<id>-pcq[-limitado]`. */
/** Cola PCQ del plan; la parte `n > 1` (más de 128 clientes, `partesPcq`) lleva `-<n>` en el nombre. */
export function nombreColaPcq(planId: number, limitado: boolean, parte = 1): string {
    return `argosisp-plan-${planId}-pcq${limitado ? '-limitado' : ''}${parte > 1 ? `-${parte}` : ''}`
}

export function commentColaPcq(planId: number, limitado: boolean, parte = 1): string {
    return `${commentPlan(planId)}:pcq${limitado ? ':limitado' : ''}${parte > 1 ? `:${parte}` : ''}`
}

/**
 * `target` de la cola PCQ del plan repartido en partes de hasta `MAX_ELEMENTOS_TARGET` elementos (ya
 * agregado). Partir es seguro porque la cola PCQ es una hoja sin límite propio (`max-limit=0/0`,
 * `limit-at=0/0`): cada cliente es un subflujo del clasificador PCQ con su `pcq-rate`, y las hermanas
 * comparten tipo, prioridad y padre, así que cada cliente recibe la misma velocidad y el padre las cuenta
 * igual. Sin clientes, una parte vacía (`TARGET_SIN_HIJAS`).
 */
export function partesPcq(targets: readonly string[]): string[][] {
    if (targets.length === 0) return [[]]
    const partes: string[][] = []
    for (let i = 0; i < targets.length; i += MAX_ELEMENTOS_TARGET) {
        partes.push(targets.slice(i, i + MAX_ELEMENTOS_TARGET))
    }
    return partes
}

/** Tipo PCQ de la cola del plan: `argosisp-plan-<id>[-limitado]-pcq-<sentido>`. */
export function nombreTipoPcq(planId: number, limitado: boolean, sentido: Sentido): string {
    return `${listaPlan(planId, limitado)}-pcq-${sentido}`
}

function commentNodo(planId: number, limitado: boolean, sentido: Sentido): string {
    return `${commentPlan(planId)}${limitado ? ':limitado' : ''}:${sentido}`
}

/** Clave estable de un objeto para comparar deseado y actual. */
export function claveTexto(clave: Propiedades): string {
    return Object.entries(clave)
        .map(([k, v]) => `${k}=${v}`)
        .join(';')
}

function perfilBase(lectura: LecturaVelocidad): Propiedades {
    const base = (lectura.get('/ppp/profile') ?? []).find((p) => p.name === PERFIL_PPP_BASE)
    const salida: Propiedades = {}
    if (!base) return salida
    for (const prop of PROPIEDADES_PERFIL_BASE) {
        const valor = base[prop]
        if (valor !== undefined && valor !== '') salida[prop] = valor
    }
    return salida
}

/**
 * Una cola dinámica (sesión PPPoE) colgada de un padre: los elementos de su `target` que son interfaces
 * (`<pppoe-usuario>`) y las direcciones que la cubren (las del `target` que ya son direcciones y las de
 * la sesión del usuario según `sesiones_ppp`). `sin_direcciones`: alguna interfaz sin direcciones
 * conocidas (se cubre solo por la interfaz).
 */
export interface SesionHija {
    interfaces: string[]
    v4: string[]
    v6: string[]
    sin_direcciones: boolean
}

const INTERFAZ_PPPOE = /^<pppoe-(.+)>$/

/** Colas dinámicas (PPPoE) que el router ya colgó de cada padre: `name del padre → sesiones`. */
function hijasDinamicas(
    lectura: LecturaVelocidad,
    sesiones: ReadonlyMap<string, string[]>,
): Map<string, SesionHija[]> {
    const salida = new Map<string, SesionHija[]>()
    for (const cola of lectura.get('/queue/simple') ?? []) {
        if (cola.dynamic !== 'true' || !cola.parent || cola.parent === 'none' || !cola.target) continue
        const hija: SesionHija = { interfaces: [], v4: [], v6: [], sin_direcciones: false }
        for (const t of cola.target.split(',').filter((x) => x !== '')) {
            const esDireccion = /^[\d.]+(\/\d+)?$/.test(t) || (t.includes(':') && !t.startsWith('<'))
            if (esDireccion) {
                ;(t.includes(':') ? hija.v6 : hija.v4).push(t)
                continue
            }
            hija.interfaces.push(t)
            const usuario = INTERFAZ_PPPOE.exec(t)?.[1]
            const direcciones = usuario ? sesiones.get(usuario) : undefined
            if (!direcciones || direcciones.length === 0) {
                hija.sin_direcciones = true
                continue
            }
            for (const d of direcciones) (d.includes(':') ? hija.v6 : hija.v4).push(d)
        }
        const lista = salida.get(cola.parent) ?? []
        lista.push(hija)
        salida.set(cola.parent, lista)
    }
    return salida
}

/** Elementos de las sesiones tal como los puso RouterOS (interfaces y direcciones del `target`). */
function comoInterfaces(sesiones: readonly SesionHija[]): string[] {
    return sesiones.flatMap((h) => (h.interfaces.length > 0 ? h.interfaces : [...h.v4, ...h.v6]))
}

/**
 * `target` de un padre: los de sus hijas estáticas (`fijos`: colas WISP, PCQ, padres de plan) más lo que
 * cubre a cada sesión PPPoE colgada, agregado de forma exacta (`agregarTarget`). Una sesión se cubre por
 * sus direcciones (IPv4 /32, /64 y /56 de la sesión) y no por `<pppoe-usuario>`: las direcciones de un
 * pool contiguo se agregan en pocos prefijos y RouterOS no las pierde al reconectar (el `target` estático
 * guarda la interfaz por su id interno, `contratos/control-velocidad.md` §12). Formas, de la preferida a
 * la última, y se usa la primera que cabe en `MAX_ELEMENTOS_TARGET`:
 *
 * 1. Direcciones de todas las sesiones (las que no tienen direcciones conocidas, por su interfaz).
 * 2. IPv4 de todas las sesiones + la interfaz de las que tienen IPv6 (la interfaz cubre su IPv6;
 *    repetir su IPv4 no cubre nada ajeno).
 * 3. Solo las interfaces (lo de antes).
 *
 * Las tres son exactas: cada sesión queda cubierta en IPv4 e IPv6 (el padre debe captar todo el tráfico
 * de la hija; el manual de RouterOS 7 lleva cada paquete a la primera cola cuyo `target` coincide). Si
 * ninguna cabe se devuelve la más corta y quien llama aplica `target_maximo`.
 */
export function targetPadre(fijos: readonly string[], sesiones: readonly SesionHija[]): string[] {
    const direcciones = agregarTarget([
        ...fijos,
        ...sesiones.flatMap((h) => [...h.v4, ...h.v6, ...(h.sin_direcciones ? h.interfaces : [])]),
    ])
    if (!excedeTarget(direcciones)) return direcciones
    const mixto = agregarTarget([
        ...fijos,
        ...sesiones.flatMap((h) => [
            ...h.v4,
            ...(h.v6.length > 0 || h.sin_direcciones || h.v4.length === 0
                ? h.interfaces.length > 0
                    ? h.interfaces
                    : h.v6
                : []),
        ]),
    ])
    if (!excedeTarget(mixto)) return mixto
    const interfaces = agregarTarget([...fijos, ...comoInterfaces(sesiones)])
    return [direcciones, mixto, interfaces].reduce((a, b) => (b.length < a.length ? b : a))
}

/** Una cola leída del router como hijo: `max-limit`, `burst-limit` y `limit-at`. */
function hijoLeido(cola: ObjetoRouterOS): SumaHijos {
    return hijo(kbpsPar(cola['max-limit']), kbpsPar(cola['burst-limit']), kbpsPar(cola['limit-at']))
}

/**
 * Colas dinámicas (sesiones PPPoE) que el router tiene colgando de cada padre, como hijos: lo que
 * el padre contiene de verdad aunque el accounting de una sesión nueva todavía no haya llegado.
 */
function hijosLeidos(lectura: LecturaVelocidad): Map<string, SumaHijos> {
    const salida = new Map<string, SumaHijos>()
    for (const cola of lectura.get('/queue/simple') ?? []) {
        if (cola.dynamic !== 'true' || !cola.parent || cola.parent === 'none') continue
        salida.set(cola.parent, sumarHijos(salida.get(cola.parent) ?? SIN_HIJOS, hijoLeido(cola)))
    }
    return salida
}

/** `limit-at` total de hijas > `max-limit` del padre, por sentido. */
function excede(
    hijas: { subida: number; bajada: number },
    padre: { subida: number; bajada: number },
): Array<'subida' | 'bajada'> {
    return (['subida', 'bajada'] as const).filter((d) => hijas[d] > padre[d])
}

/** Prefijos IPv6 de una lista de `target` (lo que lleva `:`). */
function prefijosV6(targets: string[]): string[] {
    return targets.filter((t) => t.includes(':'))
}

/** Detalle de la regla de oro `target_maximo` (cola que RouterOS rechazaría por su `target`). */
function detalleTargetMaximo(prefijo: string, cola: string, elementos: number): string {
    return (
        `${prefijo}el target de ${cola} tendría ${elementos} elementos aun agregado y RouterOS acepta hasta ` +
        `${MAX_ELEMENTOS_TARGET}: la cola no se escribe (el router conserva la que tiene). Reparte los clientes ` +
        'en más planes o usa la estrategia por address-list (arbol_pcq)'
    )
}

const dobles = (n: number) => `${n}/${n}`
const sumar = (a: { subida: number; bajada: number }, b: { subida: number; bajada: number }) => ({
    subida: a.subida + b.subida,
    bajada: a.bajada + b.bajada,
})

/**
 * `max-limit` del padre del router (`argosisp-router`) o del global del árbol, por sentido: la regla
 * de los padres sin reuso (`max(Σ MIR, pico)` de sus hijos) acotada por la capacidad del enlace.
 * Sin hijos queda en la capacidad (0 = sin techo, si el router no la tiene).
 */
export function maxLimitRouter(
    hijos: SumaHijos,
    capacidad: { subida: number | null; bajada: number | null },
): ParKbps {
    const suma = topePadre(hijos, 1)
    const uno = (d: Sentido) => {
        const cap = capacidad[d]
        if (hijos.n === 0) return cap ?? 0
        return cap === null ? suma[d] : Math.min(cap, suma[d])
    }
    return { subida: uno('subida'), bajada: uno('bajada') }
}

/** Nombres de padres de ArgosIsp (`argosisp-plan-<id>`, `argosisp-router`) → clave de su cola. */
function comentarioDePadre(nombre: string): string | null {
    if (nombre === NOMBRE_PADRE_ROUTER) return COMMENT_PADRE_ROUTER
    const id = /^argosisp-plan-(\d+)$/.exec(nombre)?.[1]
    return id ? commentPlan(Number(id)) : null
}

export function estadoVelocidadRouter(
    router: RouterVelocidad,
    planes: PlanRouter[],
    lectura: LecturaVelocidad,
): EstadoVelocidad {
    const simple = estadoSimple(
        router,
        planes.filter((p) => p.familia === 'simple'),
        lectura,
    )
    const arbol = estadoArbol(
        router,
        planes.filter((p) => p.familia === 'arbol'),
        lectura,
    )
    // Los tipos de cola van antes que las colas que los usan; el árbol al final.
    const tipos = simple.presentes.filter((o) => o.ruta === '/queue/type')
    const resto = simple.presentes.filter((o) => o.ruta !== '/queue/type')
    // Sin RADIUS: perfiles `plan-<id>[-limitado]` de todo plan con PPPoE, después de las colas a las
    // que apuntan (`parent-queue`, `queue-type`).
    const locales =
        router.modo_seguridad === 'api'
            ? perfilesLocales(planes, perfilBase(lectura), new Set(simple.conservar), (p) =>
                  localAddressPerfil(p.plan_id, redesDelPlan(router, p), 'api'),
              )
            : { presentes: [], conservar: [], avisos: [] }
    return {
        presentes: [...tipos, ...resto, ...locales.presentes, ...arbol.presentes],
        avisos: [...simple.avisos, ...arbol.avisos, ...locales.avisos],
        conservar: [...simple.conservar, ...arbol.conservar, ...locales.conservar],
        errores: [...simple.errores, ...arbol.errores],
    }
}

/** Familia de colas simples: tipos de hoja, PCQ por plan, padre del router, padres de plan, colas PCQ y perfiles. */
function estadoSimple(
    router: RouterVelocidad,
    planes: PlanRouter[],
    lectura: LecturaVelocidad,
): EstadoVelocidad {
    const tipos: ObjetoVelocidad[] = []
    const colasPlan: ObjetoVelocidad[] = []
    const colasPcq: ObjetoVelocidad[] = []
    const perfiles: ObjetoVelocidad[] = []
    const avisos: string[] = []
    const conservar: string[] = []
    const errores: ErrorReglaOro[] = []
    const sesionesPpp = new Map(planes.flatMap((p) => Object.entries(p.sesiones_ppp ?? {})))
    const dinamicas = hijasDinamicas(lectura, sesionesPpp)
    const leidos = hijosLeidos(lectura)
    const limitAtDin = new Map([...leidos].map(([padre, h]) => [padre, h.cir]))
    const base = perfilBase(lectura)

    // Tipos de cola de las hojas (sfq, fq_codel, cake).
    const hojas = new Set(planes.flatMap((p) => p.tipos_hoja))
    for (const tipo of [...hojas].sort()) {
        const nombre = nombreTipoHoja(tipo)
        const kind = kindTipoHoja(tipo)
        if (nombre && kind) {
            tipos.push({ ruta: '/queue/type', clave: { name: nombre }, propiedades: { kind } })
        }
    }

    // Hijas del padre del router: { targets, limit-at } y, para su max-limit, los hijos estáticos
    // (colas WISP y PCQ, padres de plan) y las sesiones PPPoE que según la base cuelgan directo de él.
    const delRouter = {
        targets: [] as string[],
        sesiones: [] as SesionHija[],
        limitAt: { subida: 0, bajada: 0 },
        hay: false,
        estaticos: SIN_HIJOS,
        dinamicos: SIN_HIJOS,
    }
    const sumarAlRouter = (
        targets: string[],
        limitAt: { subida: number; bajada: number },
        sesiones: readonly SesionHija[] = [],
    ) => {
        delRouter.targets.push(...targets)
        delRouter.sesiones.push(...sesiones)
        delRouter.limitAt = sumar(delRouter.limitAt, limitAt)
    }
    // Un padre de plan que no se reescribe (se conserva) y cuelga del router cuenta como está en él.
    const simples = lectura.get('/queue/simple') ?? []
    const conservarPadrePlan = (planId: number) => {
        conservar.push(`/queue/simple|${claveTexto({ comment: commentPlan(planId) })}`)
        conservar.push(`/ppp/profile|${claveTexto({ comment: commentPlan(planId) })}`)
        const cola = simples.find((o) => o.comment === commentPlan(planId) && o.dynamic !== 'true')
        if (cola?.parent === NOMBRE_PADRE_ROUTER) {
            delRouter.estaticos = sumarHijos(delRouter.estaticos, hijoLeido(cola))
        }
    }

    // Planes con padre propio y planes que solo tienen sesiones viejas colgando.
    const conDinamicas = new Set(
        [...dinamicas.keys()]
            .map((nombre) => /^argosisp-plan-(\d+)$/.exec(nombre)?.[1])
            .filter((id): id is string => id !== undefined)
            .map(Number),
    )
    const porId = new Map(planes.map((p) => [p.plan_id, p]))

    for (const plan of [...planes].sort((a, b) => a.plan_id - b.plan_id)) {
        const id = plan.plan_id
        const e = plan.estrategia
        const vel = velocidadConExtras(plan.velocidad, e.extras)
        const nivelPlan = conNivelPlan(e, vel.reuso)
        if (
            conNivelRouter(e) ||
            (plan.pcq && conNivelRouter(plan.pcq.estrategia)) ||
            (plan.perfil && conNivelRouter(plan.perfil))
        ) {
            delRouter.hay = true
        }
        delRouter.estaticos = sumarHijos(delRouter.estaticos, plan.al_router.estaticos)
        delRouter.dinamicos = sumarHijos(delRouter.dinamicos, plan.al_router.dinamicos)

        // Cola PCQ del plan: hija del padre del plan, del router o suelta.
        const pcqTargets: { targets: string[]; padre: string } = { targets: [], padre: 'none' }
        if (plan.pcq) {
            const ep = plan.pcq.estrategia
            const vp = velocidadConExtras(plan.velocidad, ep.extras)
            const padre = padreCliente(ep, id, vp.reuso)
            for (const limitado of [false, true]) {
                const v = limitado
                    ? {
                          ...vp,
                          bajada_kbps: vp.bajada_limitada_kbps,
                          subida_kbps: vp.subida_limitada_kbps,
                          rafaga_bajada_kbps: null,
                          rafaga_subida_kbps: null,
                      }
                    : vp
                for (const sentido of SENTIDOS) {
                    tipos.push({
                        ruta: '/queue/type',
                        clave: { name: nombreTipoPcq(id, limitado, sentido) },
                        propiedades: tipoPcq(v, sentido),
                    })
                }
                const targets = agregarTarget(limitado ? plan.pcq.limitado : plan.pcq.activo)
                pcqTargets.targets.push(...targets)
                // Más de 128 clientes: colas hermanas `-pcq-2`, `-pcq-3`… (`partesPcq`), mismo tipo y padre.
                partesPcq(targets).forEach((parte, i) => {
                    colasPcq.push({
                        ruta: '/queue/simple',
                        clave: { comment: commentColaPcq(id, limitado, i + 1) },
                        propiedades: {
                            name: nombreColaPcq(id, limitado, i + 1),
                            target: parte.length > 0 ? parte.join(',') : TARGET_SIN_HIJAS,
                            queue: `${nombreTipoPcq(id, limitado, 'subida')}/${nombreTipoPcq(id, limitado, 'bajada')}`,
                            'max-limit': '0/0',
                            'limit-at': '0/0',
                            priority: dobles(v.prioridad),
                            parent: padre,
                            disabled: 'no',
                        },
                    })
                })
            }
            pcqTargets.padre = padre
            if (padre === NOMBRE_PADRE_ROUTER) sumarAlRouter(pcqTargets.targets, { subida: 0, bajada: 0 })
        }
        // Colas WISP que cuelgan directo del router.
        for (const h of plan.hijas) {
            if (h.padre === NOMBRE_PADRE_ROUTER) sumarAlRouter(h.targets, h.limit_at_kbps)
        }

        // Padre del plan.
        const nombre = nombrePadre(id)
        if (nivelPlan || conDinamicas.has(id)) {
            const hijasWisp = plan.hijas.filter((h) => h.padre === nombre)
            const targetsWisp = hijasWisp.flatMap((h) => h.targets)
            const pcqAqui = pcqTargets.padre === nombre ? pcqTargets.targets : []
            const fijos = [...targetsWisp, ...pcqAqui]
            const sesionesPlan = dinamicas.get(nombre) ?? []
            const targets = targetPadre(fijos, sesionesPlan)
            if (!nivelPlan) {
                // Ya no lleva padre, pero hay sesiones viejas colgando: se conserva hasta que reconecten.
                avisos.push(`plan ${id}: sin padre en la estrategia vigente pero con sesiones bajo ${nombre}`)
                conservarPadrePlan(id)
            } else {
                // Hijos de verdad (§«Padres»): colas estáticas según la base; sesiones PPPoE según la
                // base o según lo que el router ya tiene colgando, lo que sea mayor.
                const estaticos = {
                    activos: plan.activos - plan.dinamicos.activos,
                    limitados: plan.limitados - plan.dinamicos.limitados,
                }
                const suma = sumarHijos(
                    hijosDelPlan(vel, estaticos),
                    mayorHijos(hijosDelPlan(vel, plan.dinamicos), leidos.get(nombre) ?? SIN_HIJOS),
                )
                const limites = limitesPadreSuma(vel, suma)
                const hijas = sumar(
                    hijasWisp.reduce((t, h) => sumar(t, h.limit_at_kbps), { subida: 0, bajada: 0 }),
                    limitAtDin.get(nombre) ?? { subida: 0, bajada: 0 },
                )
                const sobre = excede(hijas, limites.max_limit_kbps)
                const faltanV6 = prefijosV6(targetsWisp).filter((p) => !fijos.includes(p))
                const demasiados = excedeTarget(targets)
                if (sobre.length > 0 || faltanV6.length > 0 || demasiados) {
                    for (const d of sobre) {
                        errores.push({
                            plan_id: id,
                            regla: 'limit_at_hijos',
                            detalle:
                                `plan ${id}: la suma de limit-at de las hijas en ${d} (${hijas[d]} kbps) supera el ` +
                                `max-limit del padre ${nombre} (${limites.max_limit_kbps[d]} kbps)`,
                        })
                    }
                    if (faltanV6.length > 0) {
                        errores.push({
                            plan_id: id,
                            regla: 'ipv6',
                            detalle: `plan ${id}: el target del padre no incluye ${faltanV6.join(', ')}`,
                        })
                    }
                    if (demasiados) {
                        errores.push({
                            plan_id: id,
                            regla: 'target_maximo',
                            detalle: detalleTargetMaximo(`plan ${id}: `, nombre, targets.length),
                        })
                    }
                    conservarPadrePlan(id)
                    continue
                }
                const parent = e.padre === 'jerarquico' ? NOMBRE_PADRE_ROUTER : 'none'
                if (parent === NOMBRE_PADRE_ROUTER) {
                    sumarAlRouter(fijos, limites.limit_at_kbps, sesionesPlan)
                    // Sin hijos no aporta al router (su max-limit es el de espera, §13).
                    if (suma.n > 0) {
                        delRouter.estaticos = sumarHijos(
                            delRouter.estaticos,
                            hijo(limites.max_limit_kbps, null, limites.limit_at_kbps),
                        )
                    }
                }
                colasPlan.push({
                    ruta: '/queue/simple',
                    clave: { comment: commentPlan(id) },
                    propiedades: {
                        name: nombre,
                        target: targets.length > 0 ? targets.join(',') : TARGET_SIN_HIJAS,
                        'max-limit': limites.max_limit,
                        'limit-at': limites.limit_at,
                        priority: dobles(limites.prioridad),
                        'burst-limit': '0/0',
                        'burst-threshold': '0/0',
                        'burst-time': '0s/0s',
                        parent,
                        disabled: 'no',
                    },
                })
            }
        }

        // Perfil PPP del plan (sin RADIUS los arma `perfilesLocales`, con su variante limitada).
        if (plan.perfil && router.modo_seguridad !== 'api') {
            const ep = plan.perfil
            const vp = velocidadConExtras(plan.velocidad, ep.extras)
            const padre = padreCliente(ep, id, vp.reuso)
            const tipo = nombreTipoHoja(ep.tipo_cola)
            // Servidores PPPoE con gateways distintos (red_acceso.ts, «Perfiles por servidor»): una
            // variante `plan-<id>-s<srv>` por servidor del plan, con su local-address; mismo padre.
            const servidores = router.servidores_pppoe ?? []
            const porServidor = perfilesPorServidor(servidores)
            const variantes = porServidor
                ? (plan.servidores ?? []).flatMap((srv) => {
                      const g = servidores.find((x) => x.id === srv)?.local_address
                      return g ? [{ srv, gateway: g }] : []
                  })
                : []
            const la = localAddressPerfil(id, redesDelPlan(router, plan), 'radius')
            if (la.aviso && variantes.length === 0) avisos.push(la.aviso)
            const local = conLocalAddress(la)
            const velocidadPerfil: Propiedades = {
                ...(padre !== 'none' ? { 'parent-queue': padre } : {}),
                ...(tipo ? { 'queue-type': tipo } : {}),
                ...(ep.aplicacion === 'perfil_ppp' ? { 'rate-limit': rateLimitServicio(vp, 'activo') } : {}),
            }
            const propiedadesPerfil = {
                ...base,
                ...local.propiedades,
                name: nombrePerfil(id),
                ...velocidadPerfil,
            }
            perfiles.push({
                ruta: '/ppp/profile',
                clave: { comment: commentPlan(id) },
                quitar: quitarDePerfil(propiedadesPerfil, local.quitar),
                propiedades: propiedadesPerfil,
            })
            for (const v of variantes) {
                const propiedadesVariante = {
                    ...base,
                    'local-address': v.gateway,
                    name: nombrePerfilPlanServidor(id, v.srv),
                    ...velocidadPerfil,
                }
                perfiles.push({
                    ruta: '/ppp/profile',
                    clave: { comment: commentPerfilPlanServidor(id, v.srv) },
                    quitar: quitarDePerfil(propiedadesVariante),
                    propiedades: propiedadesVariante,
                })
            }
        }
    }

    // Planes sin servicios en el router pero con sesiones colgando del padre: se conserva tal cual.
    for (const id of conDinamicas) {
        if (porId.has(id)) continue
        avisos.push(`plan ${id}: sin servicios en el router pero con sesiones bajo ${nombrePadre(id)}`)
        conservarPadrePlan(id)
        delRouter.sesiones.push(...(dinamicas.get(nombrePadre(id)) ?? []))
    }

    // Padre del router (techo del enlace).
    const colasRouter: ObjetoVelocidad[] = []
    const dinRouter = dinamicas.get(NOMBRE_PADRE_ROUTER) ?? []
    if (delRouter.hay || dinRouter.length > 0) {
        const targets = targetPadre(delRouter.targets, [...delRouter.sesiones, ...dinRouter])
        const techo = { subida: router.capacidad_subida_kbps, bajada: router.capacidad_bajada_kbps }
        const hijosRouter = sumarHijos(
            delRouter.estaticos,
            mayorHijos(delRouter.dinamicos, leidos.get(NOMBRE_PADRE_ROUTER) ?? SIN_HIJOS),
        )
        const maxRouter = maxLimitRouter(hijosRouter, techo)
        const hijas = sumar(
            delRouter.limitAt,
            limitAtDin.get(NOMBRE_PADRE_ROUTER) ?? { subida: 0, bajada: 0 },
        )
        const sobre = (['subida', 'bajada'] as const).filter((d) => techo[d] !== null && hijas[d] > techo[d]!)
        if (excedeTarget(targets)) {
            errores.push({
                plan_id: null,
                regla: 'target_maximo',
                detalle: detalleTargetMaximo('', NOMBRE_PADRE_ROUTER, targets.length),
            })
            conservar.push(`/queue/simple|${claveTexto({ comment: COMMENT_PADRE_ROUTER })}`)
        } else if (sobre.length > 0) {
            for (const d of sobre) {
                errores.push({
                    plan_id: null,
                    regla: 'limit_at_router',
                    detalle:
                        `la suma de limit-at bajo ${NOMBRE_PADRE_ROUTER} en ${d} (${hijas[d]} kbps) supera la ` +
                        `capacidad del enlace (${techo[d]} kbps)`,
                })
            }
            conservar.push(`/queue/simple|${claveTexto({ comment: COMMENT_PADRE_ROUTER })}`)
        } else if (!delRouter.hay) {
            avisos.push(
                `sin padre del router en la estrategia vigente pero con sesiones bajo ${NOMBRE_PADRE_ROUTER}`,
            )
            conservar.push(`/queue/simple|${claveTexto({ comment: COMMENT_PADRE_ROUTER })}`)
        } else {
            colasRouter.push({
                ruta: '/queue/simple',
                clave: { comment: COMMENT_PADRE_ROUTER },
                propiedades: {
                    name: NOMBRE_PADRE_ROUTER,
                    target: targets.length > 0 ? targets.join(',') : TARGET_SIN_HIJAS,
                    'max-limit': `${formatoKbps(maxRouter.subida)}/${formatoKbps(maxRouter.bajada)}`,
                    'limit-at': '0/0',
                    priority: '8/8',
                    'burst-limit': '0/0',
                    'burst-threshold': '0/0',
                    'burst-time': '0s/0s',
                    parent: 'none',
                    disabled: 'no',
                },
            })
        }
    }
    // Un plan con error de regla de oro no se escribe: si su padre cuelga del router, el router queda igual.
    return {
        presentes: [...dedupeTipos(tipos), ...colasRouter, ...colasPlan, ...colasPcq, ...perfiles],
        avisos,
        conservar,
        errores,
    }
}

function dedupeTipos(tipos: ObjetoVelocidad[]): ObjetoVelocidad[] {
    const vistos = new Set<string>()
    return tipos.filter((t) => {
        const k = claveTexto(t.clave)
        if (vistos.has(k)) return false
        vistos.add(k)
        return true
    })
}

/** Propiedades de un tipo PCQ por sentido, con ráfaga si la velocidad la trae. */
function tipoPcq(vel: VelocidadPlan, sentido: Sentido): Propiedades {
    const bajada = sentido === 'bajada'
    const mir = bajada ? vel.bajada_kbps : vel.subida_kbps
    const rafaga = bajada ? vel.rafaga_bajada_kbps : vel.rafaga_subida_kbps
    const props: Propiedades = {
        kind: 'pcq',
        'pcq-rate': formatoKbps(mir),
        'pcq-classifier': bajada ? 'dst-address' : 'src-address',
        ...(bajada ? { 'pcq-dst-address6-mask': '64' } : { 'pcq-src-address6-mask': '64' }),
    }
    if (rafaga !== null) {
        props['pcq-burst-rate'] = formatoKbps(rafaga)
        props['pcq-burst-threshold'] = formatoKbps(Math.floor((mir * vel.rafaga_umbral_pct) / 100))
        props['pcq-burst-time'] = `${vel.rafaga_segundos}s`
    }
    return props
}

/**
 * Familia árbol (`arbol_pcq`, `contratos/velocidad.md`, "Modo arbol_pcq"), en orden de creación:
 *
 * 1. `/queue/type` por plan y sentido: `argosisp-plan-<id>[-limitado]-<sentido>`, `kind = pcq`,
 *    `pcq-rate` = MIR (o el limitado), clasificador `dst-address` (bajada) / `src-address` (subida),
 *    máscara /64 en IPv6, y ráfaga PCQ si el extra está encendido.
 * 2. `/queue/tree` globales `argosisp-global-bajada|subida` (`parent = global`), solo con padre
 *    `por_router` o `jerarquico`: `max-limit` = `max(Σ MIR, pico)` de sus nodos, acotado por la
 *    capacidad del enlace (`maxLimitRouter`; sin capacidad, sin ese techo).
 * 3. `/queue/tree` por plan y sentido: hijos del global (o de `global` sin nivel de router). Con nivel
 *    de plan (`por_plan`, `jerarquico`) `max-limit` = `limitesPadrePlan` sobre los clientes del nodo
 *    (`clamp(ceil(Σ MIR / reuso), pico, max(Σ MIR, pico))`); si no, 0 (el tope por cliente lo pone el
 *    PCQ). `limit-at` = Σ CIR con un padre.
 * 4. Mangle IPv4 e IPv6 (`chain = forward`, `mark-packet`, `passthrough = no`).
 */
function estadoArbol(
    router: RouterVelocidad,
    planes: PlanRouter[],
    lectura: LecturaVelocidad,
): EstadoVelocidad {
    const tipos: ObjetoVelocidad[] = []
    const globales: ObjetoVelocidad[] = []
    const nodos: ObjetoVelocidad[] = []
    const mangles: ObjetoVelocidad[] = []
    // QoS por clases (`contratos/qos.md` §3): tipos con tope, hojas, cadenas por plan y clasificación.
    const qosTipos: ObjetoVelocidad[] = []
    const hojas: ObjetoVelocidad[] = []
    const qosMangles: ObjetoVelocidad[] = []
    const perfilQos = router.qos && claseResto(router.qos.clases) ? router.qos : null
    const capacidad = { bajada: router.capacidad_bajada_kbps, subida: router.capacidad_subida_kbps }
    // El techo existe solo si algún plan del árbol con servicios en el router lo usa: una estrategia del
    // árbol para un tipo de conexión sin servicios no escribe nada (bug del PM, 5 nov).
    const conGlobal = planes.some((p) => conNivelRouter(p.estrategia))
    // Hijos del global (nodos de plan que cuelgan de él): su max-limit sale después del bucle.
    let hijosGlobal: SumaHijos = SIN_HIJOS
    for (const plan of [...planes].sort((a, b) => a.plan_id - b.plan_id)) {
        const e = plan.estrategia
        const base = velocidadConExtras(plan.velocidad, e.extras)
        const agrega = conNivelPlan(e, base.reuso)
        const conPadre = e.padre !== 'ninguno'
        const qos = perfilQos !== null && conQos(e)
        for (const limitado of [false, true]) {
            const vel = limitado
                ? {
                      ...base,
                      bajada_kbps: base.bajada_limitada_kbps,
                      subida_kbps: base.subida_limitada_kbps,
                      rafaga_bajada_kbps: null,
                      rafaga_subida_kbps: null,
                  }
                : base
            const cuenta = limitado ? plan.en_limitado : plan.en_activo
            const limites = limitesPadrePlan(vel, cuenta)
            // Lo que el nodo aporta al global: con nivel de plan su max-limit; si no, sus clientes (PCQ).
            // Un nodo sin clientes no aporta (su max-limit es el de espera, §13).
            const aporte =
                cuenta === 0
                    ? SIN_HIJOS
                    : agrega
                      ? hijo(limites.max_limit_kbps, null, conPadre ? limites.limit_at_kbps : SIN_HIJOS.cir)
                      : hijosDelPlan(vel, { activos: cuenta })
            if (conNivelRouter(e)) hijosGlobal = sumarHijos(hijosGlobal, aporte)
            const lista = listaPlan(plan.plan_id, limitado)
            for (const sentido of SENTIDOS) {
                const nombre = nombreNodo(plan.plan_id, limitado, sentido)
                const bajada = sentido === 'bajada'
                const pcq = tipoPcq(vel, sentido)
                tipos.push({
                    ruta: '/queue/type',
                    clave: { name: nombre },
                    propiedades: pcq,
                })
                if (qos) {
                    // El nodo del plan pasa a ser interno: las hojas por clase cuelgan de él.
                    const q = objetosQosPlan(perfilQos, {
                        nodo: nombre,
                        comment: commentNodo(plan.plan_id, limitado, sentido),
                        lista,
                        campoLista: bajada ? 'dst-address-list' : 'src-address-list',
                        capacidad_kbps: limites.max_limit_kbps[sentido],
                        clientes: cuenta,
                        garantizado: e.extras.garantizado,
                        pcq: { propiedades: pcq, mir_kbps: bajada ? vel.bajada_kbps : vel.subida_kbps },
                    })
                    qosTipos.push(...q.tipos)
                    hojas.push(...q.hojas)
                    qosMangles.push(...q.mangles)
                }
                nodos.push({
                    ruta: '/queue/tree',
                    clave: { comment: commentNodo(plan.plan_id, limitado, sentido) },
                    propiedades: {
                        name: nombre,
                        parent: conNivelRouter(e) ? nombreGlobal(sentido) : 'global',
                        'packet-mark': qos ? '' : nombre,
                        queue: nombre,
                        'max-limit': agrega ? formatoKbps(limites.max_limit_kbps[sentido]) : '0',
                        'limit-at': conPadre ? formatoKbps(limites.limit_at_kbps[sentido]) : '0',
                        priority: String(limites.prioridad),
                        disabled: 'no',
                    },
                })
                for (const ruta of ['/ip/firewall/mangle', '/ipv6/firewall/mangle'] as const) {
                    if (qos) continue
                    mangles.push({
                        ruta,
                        clave: { comment: commentNodo(plan.plan_id, limitado, sentido) },
                        propiedades: {
                            chain: 'forward',
                            action: 'mark-packet',
                            [bajada ? 'dst-address-list' : 'src-address-list']: lista,
                            'new-packet-mark': nombre,
                            passthrough: 'no',
                            disabled: 'no',
                        },
                    })
                }
            }
        }
    }
    if (conGlobal) {
        const maxGlobal = maxLimitRouter(hijosGlobal, capacidad)
        for (const sentido of SENTIDOS) {
            globales.push({
                ruta: '/queue/tree',
                clave: { comment: `${PREFIJO_COMMENT_GLOBAL}${sentido}` },
                propiedades: {
                    name: nombreGlobal(sentido),
                    parent: 'global',
                    'max-limit': formatoKbps(maxGlobal[sentido]),
                    disabled: 'no',
                },
            })
        }
    }
    // Regla de oro: Σ limit-at de los nodos de plan ≤ max-limit del global (capacidad del enlace).
    const errores: ErrorReglaOro[] = []
    for (const sentido of SENTIDOS) {
        const techo = capacidad[sentido]
        if (techo === null || !conGlobal) continue
        const suma = nodos
            .filter((n) => n.propiedades.parent === nombreGlobal(sentido))
            .reduce((total, n) => total + kbpsPar(n.propiedades['limit-at']).subida, 0)
        if (suma > techo) {
            errores.push({
                plan_id: null,
                regla: 'limit_at_global',
                detalle:
                    `la suma de limit-at de los planes en ${sentido} (${suma} kbps) supera la capacidad del ` +
                    `enlace (${techo} kbps, ${nombreGlobal(sentido)})`,
            })
        }
    }
    if (hojas.length > QOS_MAX_HOJAS) {
        errores.push({
            plan_id: null,
            regla: 'qos_costo',
            detalle:
                `el router pasaría de ${QOS_MAX_HOJAS} hojas de QoS (${hojas.length}): apaga qos en los planes ` +
                'dedicados o usa menos clases',
        })
    }
    const clasificacion = perfilQos && hojas.length > 0 ? objetosClasificacion(perfilQos) : []
    const todos = [
        ...tipos,
        ...qosTipos,
        ...globales,
        ...nodos,
        ...hojas,
        ...mangles,
        ...clasificacion,
        ...qosMangles,
    ]
    if (errores.length > 0) {
        // Árbol inválido: no se escribe nada del árbol; lo que hay queda como está (también lo de QoS).
        const conservar = todos.map((o) => `${o.ruta}|${claveTexto(o.clave)}`)
        for (const ruta of ['/ip/firewall/mangle', '/ipv6/firewall/mangle', '/queue/tree'] as const) {
            for (const o of lectura.get(ruta) ?? []) {
                if (o.comment?.startsWith(PREFIJO_COMMENT_QOS) || o.comment?.includes(':qos')) {
                    conservar.push(`${ruta}|${claveTexto({ comment: o.comment })}`)
                }
            }
        }
        for (const o of lectura.get('/queue/type') ?? []) {
            if (/-q\d+$/.test(o.name ?? '')) conservar.push(`/queue/type|${claveTexto({ name: o.name! })}`)
        }
        // También los globales que existan aunque esta vez no hagan falta.
        for (const sentido of SENTIDOS) {
            conservar.push(`/queue/tree|${claveTexto({ comment: `${PREFIJO_COMMENT_GLOBAL}${sentido}` })}`)
        }
        return { presentes: [], avisos: [], conservar, errores }
    }
    return { presentes: todos, avisos: [], conservar: [], errores }
}

/** Orden de borrado dentro de un menú: hojas, después padres de plan, al final los del router/global. */
function profundidad(objeto: ObjetoRouterOS): number {
    const comment = objeto.comment ?? ''
    // Hojas de QoS antes que el nodo del plan del que cuelgan.
    if (/:qos:\d+$/.test(comment)) return -1
    if (comment === COMMENT_PADRE_ROUTER || comment.startsWith(PREFIJO_COMMENT_GLOBAL)) return 2
    if (/^argosisp:plan:\d+$/.test(comment)) return 1
    return 0
}

/**
 * Objetos de velocidad que hay en el router y no deben estar, en orden de borrado (perfiles antes
 * que la cola a la que apuntan, colas PCQ antes que el padre del plan y este antes que el del router).
 * Un padre que todavía tiene colas dinámicas colgando no se borra (`estadoVelocidadRouter` lo conserva).
 */
export function sobrantesVelocidad(
    estado: EstadoVelocidad,
    lectura: LecturaVelocidad,
): Array<{ ruta: MenuVelocidad; objeto: ObjetoRouterOS }> {
    const deseadas = new Set([
        ...estado.presentes.map((o) => `${o.ruta}|${claveTexto(o.clave)}`),
        ...estado.conservar,
    ])
    // Un padre de plan conservado mantiene también al padre del router del que cuelga.
    const simples = lectura.get('/queue/simple') ?? []
    for (const clave of [...deseadas]) {
        const comment = /^\/queue\/simple\|comment=(.+)$/.exec(clave)?.[1]
        const cola = comment ? simples.find((o) => o.comment === comment) : undefined
        const padre = cola?.parent ? comentarioDePadre(cola.parent) : null
        if (padre) deseadas.add(`/queue/simple|${claveTexto({ comment: padre })}`)
    }
    const salida: Array<{ ruta: MenuVelocidad; objeto: ObjetoRouterOS }> = []
    for (const ruta of MENUS_VELOCIDAD) {
        const sobran = (lectura.get(ruta) ?? []).filter((objeto) => {
            if (!esObjetoVelocidad(ruta, objeto)) return false
            const clave: Propiedades =
                ruta === '/queue/type' ? { name: objeto.name! } : { comment: objeto.comment! }
            return !deseadas.has(`${ruta}|${claveTexto(clave)}`)
        })
        for (const objeto of sobran.sort((a, b) => profundidad(a) - profundidad(b))) {
            salida.push({ ruta, objeto })
        }
    }
    return salida
}
