import { lookup } from 'node:dns/promises'
import { isIPv4, isIPv6 } from 'node:net'
import type { ObjetoRouterOS, Propiedades, RutaOrdenada, RutaRouterOS } from '#network/routeros/cliente'
import { RATE_LIMIT_SUSPENDIDO_DEFECTO } from '#network/routeros/velocidad_suspendido'
import { PERFIL_PPP_BASE, PROPIEDADES_PERFIL_BASE } from '#network/routeros/velocidad_router'
import { esIpDocumentacion } from '#network/conexion/dns'
import { agregarTarget, excedeTarget, MAX_ELEMENTOS_TARGET } from '#network/routeros/target'

/**
 * Objetos de nivel router que no dependen de la estrategia de velocidad (`contratos/control-velocidad.md`
 * §10): el corte de los suspendidos, siempre, y la excepción de FastTrack cuando alguna estrategia la pide.
 * Función pura: con la configuración de corte y lo leído del router, qué debe existir y en qué orden.
 *
 * Usa **los mismos comentarios y propiedades** que `infra/mikrotik/lab.rsc` y el script de conexión con
 * `incluir=servicio` (`argosisp: corte …`, `argosisp:top …`): si el router ya tiene lo que dejó el
 * script, el reconciliador no cambia nada, y si corre primero, el script lo reemplaza por lo mismo.
 *
 * | Menú | Qué | Clave |
 * | --- | --- | --- |
 * | `/interface/list` | `suspendidos` (las interfaces PPP del perfil suspendido) | `name` |
 * | `/ppp/profile` | `suspendido`: rate-limit mínimo, `address-list` e `interface-list` | `name` |
 * | `/ip(v6)/firewall/address-list` | `argos-portal`, `argos-dns`, `argos-walled`, `argos-clientes`, `suspendidos` | `list` + `address` |
 * | `/ip(v6)/firewall/filter` | saltos `argosisp:top` (corte, Filter-Id, sin FastTrack) y cadenas `argos-corte`, `argos-corte-in`, `argos-activo` | `comment` |
 * | `/ip(v6)/firewall/nat` | saltos `argosisp:top` y cadena `argos-corte-nat` (HTTP → `/corte` del portal; IPv6 solo con `portal_v6`) | `comment` |
 *
 * Solo se toca lo que lleva esos comentarios. Las entradas de address-list solo se administran si la
 * configuración las define (si falta, lo que haya puesto el script queda como está).
 */

/** Configuración del corte: la misma que usa el script de conexión (`ROUTERS_SERVICIO_*`). */
export interface ConfigCorte {
    /**
     * IPv4 del portal para el `to-addresses` del dst-nat HTTP → `/corte` y para `argos-portal`. Con el
     * portal por nombre (FQDN), `configCorteResuelta` la resuelve en cada reconciliación: vive solo en
     * el estado deseado, nunca se guarda ni se cachea.
     */
    portal_v4: string | null
    /**
     * De dónde salió `portal_v4`: la configuración «Portal de corte» (`core.portal_corte`), la variable
     * de antes (siembra mientras la configuración no se guardó), la IP de `PORTAL_URL_PUBLICA` o el DNS
     * del FQDN
     */
    portal_v4_origen: 'configuracion' | 'variable' | 'url' | 'dns' | null
    /** El FQDN del portal no resolvió a IPv4: por qué (y qué hacer) */
    portal_v4_error: string | null
    portal_v6: string | null
    portal_fqdn: string | null
    portal_puerto: number
    /** `PORTAL_URL_PUBLICA` (la que ve el cliente; solo informativa en el diagnóstico) */
    portal_url: string | null
    /** Destino real del dst-nat: `http://<portal_v4>:<puerto>/corte`; null sin IPv4 del portal */
    nat_url: string | null
    /**
     * URL de `/corte` a la que el proxy del router redirige al suspendido en modo `codigo`
     * (`contratos/corte-identificacion.md`): la de `PORTAL_URL_PUBLICA` o, sin ella, `nat_url`. null = no
     * se puede escribir la redirección.
     */
    corte_url: string | null
    walled_garden: string[]
    /** Hosts de las URL de corte de las empresas (`conUrlsCorte`): grupo propio, siempre administrado */
    walled_url_corte: string[]
    dns_v4: string[]
    dns_v6: string[]
    /** Dirección del router en los enlaces PPP (DNS para los clientes) */
    ppp_local_v4: string | null
    clientes_v4: string[]
    clientes_v6: string[]
    susp_rate_limit: string
    /** Lista y perfil del suspendido (los mismos de `aaa`) */
    address_list: string
    perfil: string
}

const separar = (v: string | undefined | null) =>
    (v ?? '')
        .split(/[,;\s]+/)
        .map((x) => x.trim())
        .filter((x) => x !== '')

function hostDe(url: string | undefined): string | null {
    if (!url) return null
    try {
        return new URL(url).hostname.replace(/^\[|\]$/g, '')
    } catch {
        return null
    }
}

/**
 * Destino del dst-nat de corte que se edita en el panel (`core.portal_corte`, `#portal/corte`). `origen`
 * `entorno` = nunca se guardó y los valores son la siembra de `ROUTERS_SERVICIO_PORTAL_*`.
 */
export interface PortalCorteRed {
    portal_v4: string | null
    portal_v6: string | null
    portal_puerto: number
    origen: 'configuracion' | 'entorno'
}

/**
 * Configuración del corte desde el entorno de la API: `ROUTERS_SERVICIO_<NOMBRE>` (las mismas variables
 * del script de conexión de A1), con lo que se pueda deducir de la configuración de Argos:
 * - el portal (FQDN o IP) de `PORTAL_URL_PUBLICA`;
 * - el walled garden de la pasarela (`PASARELA_URL_PUBLICA`, o `app.recurrente.com` con Recurrente).
 *
 * Con `portal` (la configuración «Portal de corte», `configCorteVigente`), IPv4, IPv6 y puerto del NAT
 * salen de ahí y `ROUTERS_SERVICIO_PORTAL_V4/_V6/_PUERTO` no se leen; sin `portal` (cálculos puros que no
 * escriben el NAT, pruebas) se usan esas variables.
 */
export function configCorte(entorno: NodeJS.ProcessEnv = process.env, portal?: PortalCorteRed): ConfigCorte {
    const leer = (nombre: string) => entorno[`ROUTERS_SERVICIO_${nombre}`]?.trim() || null
    const hostPortal = hostDe(entorno.PORTAL_URL_PUBLICA)
    const walled = separar(leer('WALLED_GARDEN'))
    if (walled.length === 0) {
        const pasarela = hostDe(entorno.PASARELA_URL_PUBLICA)
        if (pasarela && !isIPv4(pasarela) && !isIPv6(pasarela)) walled.push(pasarela)
        if (entorno.PASARELA_PROVEEDOR === 'recurrente') walled.push('app.recurrente.com')
    }
    const variableV4 = portal ? portal.portal_v4 : leer('PORTAL_V4')
    const portalV4 = variableV4 ?? (hostPortal && isIPv4(hostPortal) ? hostPortal : null)
    const portalFqdn =
        leer('PORTAL_FQDN') ?? (hostPortal && !isIPv4(hostPortal) && !isIPv6(hostPortal) ? hostPortal : null)
    const leido = portal ? portal.portal_puerto : Number(leer('PORTAL_PUERTO') ?? 80)
    const puerto = Number.isInteger(leido) && leido > 0 && leido < 65536 ? leido : 80
    return {
        portal_v4: portalV4,
        portal_v4_origen: variableV4
            ? portal?.origen === 'configuracion'
                ? 'configuracion'
                : 'variable'
            : portalV4
              ? 'url'
              : null,
        portal_v4_error: null,
        portal_v6:
            (portal ? portal.portal_v6 : leer('PORTAL_V6')) ??
            (hostPortal && isIPv6(hostPortal) ? hostPortal : null),
        portal_fqdn: portalFqdn,
        portal_puerto: puerto,
        portal_url: entorno.PORTAL_URL_PUBLICA?.trim() || null,
        nat_url: portalV4 ? urlNat(portalV4, puerto) : null,
        corte_url:
            urlCortePublica(entorno.PORTAL_URL_PUBLICA) ?? (portalV4 ? urlNat(portalV4, puerto) : null),
        walled_garden: [...new Set(walled)],
        walled_url_corte: [],
        dns_v4: separar(leer('DNS_V4')),
        dns_v6: separar(leer('DNS_V6')),
        ppp_local_v4: leer('PPP_LOCAL_V4'),
        clientes_v4: separar(leer('CLIENTES_V4')),
        clientes_v6: separar(leer('CLIENTES_V6')),
        susp_rate_limit:
            leer('SUSP_RATE_LIMIT') ??
            (entorno.ROUTEROS_SUSPENDIDO_RATE_LIMIT?.trim() || RATE_LIMIT_SUSPENDIDO_DEFECTO),
        address_list: entorno.ROUTEROS_SUSPENDIDO_ADDRESS_LIST?.trim() || 'suspendidos',
        perfil: entorno.AAA_SUSPENDIDO_GRUPO?.trim() || 'suspendido',
    }
}

/** `/corte` en la URL pública del portal (`PORTAL_URL_PUBLICA`, con o sin ruta); null si no hay o no es http(s). */
export function urlCortePublica(url: string | undefined): string | null {
    if (!url?.trim()) return null
    try {
        const base = new URL(url.trim())
        if (base.protocol !== 'http:' && base.protocol !== 'https:') return null
        return new URL('/corte', base).toString()
    } catch {
        return null
    }
}

/** `http://<ip>:<puerto>/corte`: lo que el dst-nat manda al portal (y lo que prueba `/tool/fetch`). */
export function urlNat(ip: string, puerto: number): string {
    return `http://${ip}:${puerto}/corte`
}

/** Resuelve un nombre a sus IPv4 (el DNS del servidor de Argos). Inyectable en pruebas. */
export type ResolverIPv4 = (host: string) => Promise<string[]>

const ESPERA_DNS_MS = 3000

/** `getaddrinfo` (respeta `/etc/hosts` y el DNS de Docker), solo IPv4, con espera máxima de 3 s. */
export const resolverIPv4: ResolverIPv4 = async (host) => {
    let reloj: NodeJS.Timeout | undefined
    const espera = new Promise<never>((_, rechazar) => {
        reloj = setTimeout(
            () => rechazar(Object.assign(new Error('sin respuesta del DNS'), { code: 'ETIMEOUT' })),
            ESPERA_DNS_MS,
        )
    })
    try {
        const direcciones = await Promise.race([lookup(host, { family: 4, all: true }), espera])
        return direcciones.map((d) => d.address)
    } finally {
        clearTimeout(reloj)
    }
}

/**
 * `configCorte` con la IPv4 del portal resuelta cuando el portal es un nombre (lo normal: `PORTAL_URL_PUBLICA`
 * con FQDN y sin IPv4 en «Portal de corte»). Se llama en cada reconciliación y en cada diagnóstico:
 * la IP resuelta solo entra en el estado deseado (`to-addresses` del dst-nat y `argos-portal`), nunca se
 * guarda, y si el DNS cambia la siguiente pasada corrige el router. Si no resuelve, `portal_v4` queda
 * null y `portal_v4_error` dice por qué: el reconciliador emite `routeros.fallido` y conserva la regla
 * que haya, y el diagnóstico de corte sale en rojo.
 */
export async function configCorteResuelta(
    entorno: NodeJS.ProcessEnv = process.env,
    resolver: ResolverIPv4 = resolverIPv4,
    portal?: PortalCorteRed,
): Promise<ConfigCorte> {
    const config = configCorte(entorno, portal)
    if (config.portal_v4 || !config.portal_fqdn) return config
    const fqdn = config.portal_fqdn
    let ips: string[] = []
    let causa = 'no tiene registro A'
    try {
        const resueltas = await resolver(fqdn)
        ips = resueltas.filter((ip) => isIPv4(ip))
    } catch (error) {
        const e = error as Error & { code?: string }
        causa = e.code === 'ENOTFOUND' ? 'el nombre no existe' : (e.code ?? e.message)
    }
    if (ips.length === 0) {
        return {
            ...config,
            portal_v4_error:
                `No se pudo resolver ${fqdn} a IPv4 desde el servidor de Argos (${causa}): sin esa IP no se ` +
                'escribe el NAT de HTTP a /corte y el suspendido no ve la página de corte. Arregla el DNS del ' +
                'servidor o fija la IPv4 del portal en Configuración → Portal de corte (se reconcilian todos los routers)',
        }
    }
    const ip = ips[0]!
    const nat = urlNat(ip, config.portal_puerto)
    return {
        ...config,
        portal_v4: ip,
        portal_v4_origen: 'dns',
        nat_url: nat,
        corte_url: config.corte_url ?? nat,
    }
}

/** Una regla de filtro o NAT (clave `comment`). */
export interface ReglaCorte {
    ruta: RutaOrdenada
    comment: string
    propiedades: Propiedades
    /** `argosisp:top`: va al inicio de su tabla, antes de FastTrack y de `accept established,related` */
    arriba: boolean
}

/** Una entrada de address-list (clave `list` + `address`). */
export interface EntradaListaCorte {
    ruta: '/ip/firewall/address-list' | '/ipv6/firewall/address-list'
    list: string
    address: string
    comment: string
}

/** Grupo de entradas que el reconciliador administra (si la configuración lo define). */
export interface GrupoListaCorte {
    ruta: EntradaListaCorte['ruta']
    list: string
    comment: string
}

export interface EstadoCorte {
    /** `/interface/list` y `/ppp/profile` por `name` */
    nombrados: Array<{ ruta: RutaRouterOS; name: string; propiedades: Propiedades }>
    entradas: EntradaListaCorte[]
    /** Grupos de entradas administrados: lo que sobre en ellos se borra */
    grupos: GrupoListaCorte[]
    /** Reglas en orden: primero las de arriba, después las cadenas (cada tabla por separado) */
    reglas: ReglaCorte[]
    /** Comentarios de reglas que ArgosIsp administra en cada tabla (lo que sobre se borra) */
    propias: Map<RutaOrdenada, Set<string>>
    /** Reglas que no se pueden armar por falta de configuración: se dejan como estén */
    conservar: Set<string>
    avisos: string[]
}

export interface OpcionesCorte {
    /** Alguna estrategia del router pide excluir de FastTrack a los clientes con colas */
    fasttrack: boolean
    /** Redes IPv4 de clientes del router (`network.redes_ipv4`), para `argos-clientes` */
    redes_v4: string[]
    /**
     * Bloques IPv6 del router (`network.ipv6_bloques`): con las redes IPv4 forman el `target` de la cola
     * del bypass del portal (`reglasBypass`). Ausente = ninguno.
     */
    redes_v6?: string[]
    /**
     * `local-address` del perfil de corte: el único gateway de las redes del router
     * (`localAddressCorte`). null/ausente = no se pone (nunca se copia el de `default`; uno que ya
     * tenga el perfil se respeta: lo puede haber puesto `lab.rsc`).
     */
    local_address?: string | null
    /** Gateways efectivos de las redes del router (sin repetir): van a `argos-dns` (DNS del router) */
    gateways_v4?: string[]
    /**
     * `network.routers.corte_identificacion` (ausente = `ip`): con `codigo`, el HTTP del suspendido va al
     * proxy del router y `/ip proxy access` lo manda a `/corte?c=` (`contratos/corte-identificacion.md`)
     */
    identificacion?: 'ip' | 'codigo'
    /**
     * Corte por el túnel WireGuard (`corteTunelDeRouter`, solo en modo `ip`): el dst-nat va a la IP del
     * servidor en el túnel sin masquerade (`contratos/corte-identificacion.md` §5 ter.6). null = `portal_v4`
     */
    tunel?: CorteTunelRouter | null
}

/** Destino del corte en el túnel (`CorteTunel` de `#network/conexion/tunel_corte`). */
export interface CorteTunelRouter {
    ip: string
    puerto: number
}

/** Dirección de documentación (RFC 5737) que deja creada la lista de suspendidos. */
export const ENTRADA_SUSPENDIDOS = '192.0.2.255'

/** Comentario del dst-nat HTTP → `/corte` (el mismo de `lab.rsc` y del script de conexión). */
export const REGLA_NAT_HTTP = 'argosisp: corte-nat HTTP a /corte'
/** Corte por el túnel: los clientes de `argos-clientes` llegan al servidor con su IP (antes de todo masquerade) */
export const REGLA_SRCNAT_TUNEL = 'argosisp:top corte por tunel sin NAT'
/** Corte por el túnel: lo demás que llegó por el dst-nat sale con la IP del router en el túnel */
export const REGLA_SRCNAT_TUNEL_RESTO = 'argosisp: corte por tunel NAT de lo demas'

/*
 * Identificación por código (`contratos/corte-identificacion.md`, router con `corte_identificacion =
 * 'codigo'`): el HTTP del suspendido va al web proxy del propio router (puerto propio, solo para lo que
 * llega por el dst-nat) y `/ip proxy access` lo redirige (HTTP 307) a `/corte?c=<código>` según su IP de
 * origen; lo que no tiene regla cae en la regla final, sin código.
 */

/** Puerto del web proxy del router reservado para el corte (se agrega a los del operador, si usa el proxy). */
export const PUERTO_PROXY_CORTE = '3346'

/** NAT del HTTP del suspendido al proxy del router (en lugar del dst-nat al portal). */
export const REGLA_NAT_PROXY = 'argosisp: corte-nat HTTP al proxy de corte'

/**
 * Regla final de `/ip proxy access` (puerto 3346): lo que no tiene regla por servicio va a `/corte` sin
 * código, o se niega si no hay URL del portal. Siempre existe: sin ella el proxy reenviaría a internet.
 */
export const REGLA_PROXY_SIN_CODIGO = 'argosisp: corte proxy sin codigo'

/** Nadie llega al puerto del proxy de corte si no lo mandó el dst-nat (no es un proxy abierto). */
export const REGLA_INPUT_PROXY = 'argosisp:top proxy de corte solo redirigido'

/** El suspendido redirigido sí llega al proxy (en `argos-corte-in`, antes del `tcp-reset`). */
export const REGLA_CORTE_IN_PROXY = 'argosisp: corte-in proxy de corte'

/** DNS del suspendido hacia cualquier resolver (IPv4 e IPv6). */
export const REGLA_DNS_UDP = 'argosisp: corte DNS udp a cualquier resolver'
export const REGLA_DNS_TCP = 'argosisp: corte DNS tcp a cualquier resolver'

/**
 * Reglas que ArgosIsp escribía antes y ya no van: llevan comment `argosisp:` y el reconciliador las
 * borra de los routers existentes. `corte DNS udp/tcp` solo aceptaba DNS hacia `argos-dns`.
 */
export const REGLAS_RETIRADAS = ['argosisp: corte DNS udp', 'argosisp: corte DNS tcp'] as const

/*
|--------------------------------------------------------------------------
| Bypass del portal de corte (pedido del PM, v1.21: «si está suspendido la página de corte debe tener un
| bypass para que vaya rápido»)
|--------------------------------------------------------------------------
| El suspendido sigue cortado por el firewall (`argos-corte`); lo que cambia es la velocidad de lo que ya
| deja pasar hacia el portal. Sin bypass, la cola del suspendido (dinámica de RADIUS o del perfil
| `suspendido`, o la estática `argosisp-servicio-<id>` del WISP) limita también la página de corte a
| `RATE_LIMIT_SUSPENDIDO_DEFECTO`. Con bypass:
|
| 1. Mangle (IPv4 e IPv6, al inicio, `passthrough=yes`) marca `argosisp-bypass-portal` solo el tráfico
|    entre un suspendido (address-list o interface-list `suspendidos`, igual que los saltos de corte) y
|    `argos-bypass-portal` (portal IPv4/IPv6/FQDN, IP del túnel y hosts de las URL de corte), en las dos
|    direcciones, en `forward` (después del dst-nat: ve el destino real del HTTP redirigido). En modo
|    código, también el 3346 del proxy del router: `input` (cliente → proxy) y `output` (respuesta del
|    proxy al cliente), solo de conexiones que llegaron por el dst-nat del corte.
| 2. Una cola simple sin límite (`max-limit=0/0`) con `packet-marks` = esa marca y `target` = las redes de
|    clientes del router, **antes** de las colas de los suspendidos: las colas simples se evalúan en orden
|    y el paquete se queda en la primera que coincide (manual de RouterOS 7, «Simple queue»).
| 3. Una cola ancla (`argosisp-suspendidos`, `target=192.0.2.255/32`, no coincide con nadie) justo después,
|    y el perfil `suspendido` con `insert-queue-before=argosisp-suspendidos`: la cola dinámica de cada
|    sesión suspendida (RADIUS o perfil) se inserta entre el bypass y el ancla, por delante de las colas del
|    operador como hasta hoy.
|
| La marca no da permiso a nada: el filtro decide igual (DNS, portal y walled garden aceptados, lo demás
| rechazado). Solo los destinos del portal quedan sin límite; DNS y walled garden siguen con la velocidad
| del suspendido. Detalle y fuentes: `docs/runbooks/mikrotik.md` («Bypass del portal de corte»).
*/

/** Address-list (IPv4 e IPv6) de los destinos del portal sin límite de velocidad. */
export const LISTA_BYPASS = 'argos-bypass-portal'
/** Comentario de las entradas de `argos-bypass-portal` (grupo siempre administrado). */
export const COMMENT_LISTA_BYPASS = 'argosisp: bypass portal'
/** Marca de paquete del bypass (mangle) que toma la cola sin límite. */
export const MARCA_BYPASS = 'argosisp-bypass-portal'
/** Cola simple sin límite del bypass. */
export const COLA_BYPASS = 'argosisp-bypass-portal'
export const COMMENT_COLA_BYPASS = 'argosisp: bypass portal de corte'
/** Cola ancla: el perfil `suspendido` inserta sus colas dinámicas antes de ella (después del bypass). */
export const COLA_ANCLA = 'argosisp-suspendidos'
export const COMMENT_COLA_ANCLA = 'argosisp: ancla colas suspendidos'
/** `target` de la cola ancla: dirección de documentación (RFC 5737) que ningún cliente tiene. */
export const TARGET_ANCLA = `${ENTRADA_SUSPENDIDOS}/32`
/** Prefijo de los comentarios de mangle del bypass. */
export const PREFIJO_MANGLE_BYPASS = 'argosisp:top bypass portal'

/** ¿Es un objeto del bypass del portal (mangle, colas o su address-list)? */
export function esObjetoBypass(c: { ruta: string; comment: string }): boolean {
    if (c.ruta === '/queue/simple') {
        return c.comment === COMMENT_COLA_BYPASS || c.comment === COMMENT_COLA_ANCLA
    }
    if (c.ruta.endsWith('/firewall/mangle')) return c.comment.startsWith(PREFIJO_MANGLE_BYPASS)
    if (c.ruta.endsWith('/address-list')) return c.comment === COMMENT_LISTA_BYPASS
    return false
}

const MANGLE = '/ip/firewall/mangle'
const MANGLE6 = '/ipv6/firewall/mangle'
const COLAS = '/queue/simple'

/**
 * `target` de la cola del bypass: las redes de clientes del router (IPv4 e IPv6), agregadas de forma exacta
 * (`agregarTarget`). Si aun así pasan del tope de RouterOS (`MAX_ELEMENTOS_TARGET`, 128) se usa `0.0.0.0/0`
 * y `::/0` (de la familia que haya): la cola solo toma paquetes con la marca `argosisp-bypass-portal`, que el
 * mangle pone únicamente al tráfico entre `suspendidos` y el portal, así que ensanchar el `target` no capta
 * tráfico de nadie más (y con `max-limit=0/0` da igual que cuente todo como bajada).
 */
export function targetBypass(config: ConfigCorte, opciones: OpcionesCorte): string[] {
    const redes = agregarTarget([
        ...opciones.redes_v4,
        ...config.clientes_v4,
        ...(opciones.redes_v6 ?? []),
        ...config.clientes_v6,
    ])
    if (!excedeTarget(redes)) return redes
    return [
        ...(redes.some((r) => !r.includes(':')) ? [TARGET_BYPASS_TODO_V4] : []),
        ...(redes.some((r) => r.includes(':')) ? [TARGET_BYPASS_TODO_V6] : []),
    ]
}

/** `target` del bypass cuando las redes del router pasan del tope (ver `targetBypass`). */
export const TARGET_BYPASS_TODO_V4 = '0.0.0.0/0'
export const TARGET_BYPASS_TODO_V6 = '::/0'

/**
 * Mangle y colas del bypass. Sin redes de clientes no hay `target`: no se crea la cola del bypass (ni su
 * mangle, que sin cola no sirve) y queda un aviso; el ancla existe siempre porque el perfil `suspendido`
 * la nombra.
 */
function reglasBypass(lista: string, target: string[], codigo: boolean): ReglaCorte[] {
    const salida: ReglaCorte[] = [
        {
            ruta: COLAS,
            comment: COMMENT_COLA_ANCLA,
            propiedades: { name: COLA_ANCLA, target: TARGET_ANCLA, 'max-limit': '0/0', disabled: 'no' },
            arriba: true,
        },
    ]
    if (target.length === 0) return salida
    salida.unshift({
        ruta: COLAS,
        comment: COMMENT_COLA_BYPASS,
        propiedades: {
            name: COLA_BYPASS,
            target: target.join(','),
            'packet-marks': MARCA_BYPASS,
            'max-limit': '0/0',
            'limit-at': '0/0',
            parent: 'none',
            disabled: 'no',
        },
        arriba: true,
    })
    const marca = {
        action: 'mark-packet',
        'new-packet-mark': MARCA_BYPASS,
        passthrough: 'yes',
        disabled: 'no',
    }
    for (const ruta of [MANGLE, MANGLE6] as const) {
        const r = (sufijo: string, propiedades: Propiedades): ReglaCorte => ({
            ruta,
            comment: `${PREFIJO_MANGLE_BYPASS} ${sufijo}`,
            propiedades: { ...propiedades, ...marca },
            arriba: true,
        })
        salida.push(
            r('subida por address-list', {
                chain: 'forward',
                'src-address-list': lista,
                'dst-address-list': LISTA_BYPASS,
            }),
            r('subida por interface-list', {
                chain: 'forward',
                'in-interface-list': lista,
                'dst-address-list': LISTA_BYPASS,
            }),
            r('bajada por address-list', {
                chain: 'forward',
                'src-address-list': LISTA_BYPASS,
                'dst-address-list': lista,
            }),
            r('bajada por interface-list', {
                chain: 'forward',
                'src-address-list': LISTA_BYPASS,
                'out-interface-list': lista,
            }),
        )
        if (codigo) {
            // Solo lo que llegó por el dst-nat del corte (`redirect` al 3346): el filtro ya descarta lo demás.
            salida.push(
                r('proxy de corte entrada', {
                    chain: 'input',
                    protocol: 'tcp',
                    'dst-port': PUERTO_PROXY_CORTE,
                    'connection-nat-state': 'dstnat',
                }),
                r('proxy de corte salida', {
                    chain: 'output',
                    protocol: 'tcp',
                    'src-port': PUERTO_PROXY_CORTE,
                    'connection-nat-state': 'dstnat',
                }),
            )
        }
    }
    return salida
}

const FILTRO = '/ip/firewall/filter'
const FILTRO6 = '/ipv6/firewall/filter'
const NAT = '/ip/firewall/nat'
const NAT6 = '/ipv6/firewall/nat'
const PROXY_ACCESS = '/ip/proxy/access'

function reglasFiltro(
    ruta: typeof FILTRO | typeof FILTRO6,
    lista: string,
    fasttrack: boolean,
    codigo = false,
): ReglaCorte[] {
    const r = (comment: string, propiedades: Propiedades, arriba = false): ReglaCorte => ({
        ruta,
        comment,
        propiedades: { ...propiedades, disabled: 'no' },
        arriba,
    })
    const v6 = ruta === FILTRO6
    const salida: ReglaCorte[] = [
        r(
            'argosisp:top corte input por address-list',
            { chain: 'input', 'src-address-list': lista, action: 'jump', 'jump-target': 'argos-corte-in' },
            true,
        ),
        r(
            'argosisp:top corte input por interface-list',
            { chain: 'input', 'in-interface-list': lista, action: 'jump', 'jump-target': 'argos-corte-in' },
            true,
        ),
        r(
            'argosisp:top corte por address-list',
            { chain: 'forward', 'src-address-list': lista, action: 'jump', 'jump-target': 'argos-corte' },
            true,
        ),
        r(
            'argosisp:top corte por interface-list',
            { chain: 'forward', 'in-interface-list': lista, action: 'jump', 'jump-target': 'argos-corte' },
            true,
        ),
        r(
            'argosisp:top Filter-Id de RADIUS/CoA',
            { chain: 'forward', action: 'jump', 'jump-target': 'ppp' },
            true,
        ),
    ]
    if (codigo) {
        // El puerto del proxy de corte solo acepta lo que llegó por el dst-nat (`redirect`) de un
        // suspendido: una conexión directa (de la WAN o de un cliente activo) se descarta.
        salida.push(
            r(
                REGLA_INPUT_PROXY,
                {
                    chain: 'input',
                    protocol: 'tcp',
                    'dst-port': PUERTO_PROXY_CORTE,
                    'connection-nat-state': '!dstnat',
                    action: 'drop',
                },
                true,
            ),
        )
    }
    if (fasttrack) {
        for (const [sentido, campo] of [
            ['subida', 'src-address-list'],
            ['bajada', 'dst-address-list'],
        ] as const) {
            salida.push(
                r(
                    `argosisp:top sin fasttrack: clientes con colas (${sentido})`,
                    {
                        chain: 'forward',
                        'connection-state': 'established,related',
                        [campo]: 'argos-clientes',
                        action: 'accept',
                    },
                    true,
                ),
            )
        }
    }
    const corte = (comment: string, p: Propiedades) => r(comment, { chain: 'argos-corte', ...p })
    // DNS hacia CUALQUIER resolver (bug de producción v1.9.0, 5 nov): con el DNS limitado a `argos-dns`,
    // el cliente que consulta otro resolver (8.8.8.8 del perfil PPP, uno fijo en el CPE o en el teléfono)
    // no resolvía nada, nunca hacía la petición HTTP que el dst-nat lleva a /corte y el sistema decía
    // «sin internet» (Chrome: DNS_PROBE_STARTED). Se deja pasar la consulta tal cual: las respuestas son
    // las reales y no depende de que el router tenga `allow-remote-requests`. DoT (853) y DoH (443) siguen
    // cayendo en el `tcp-reset`, así que el equipo vuelve al DNS normal. Detalle: contratos/control-velocidad.md §10.5.
    salida.push(
        corte(REGLA_DNS_UDP, { protocol: 'udp', 'dst-port': '53', action: 'accept' }),
        corte(REGLA_DNS_TCP, { protocol: 'tcp', 'dst-port': '53', action: 'accept' }),
        corte('argosisp: corte portal', { 'dst-address-list': 'argos-portal', action: 'accept' }),
        corte('argosisp: corte walled garden', { 'dst-address-list': 'argos-walled', action: 'accept' }),
        corte('argosisp: corte TCP reset', { protocol: 'tcp', action: 'reject', 'reject-with': 'tcp-reset' }),
        corte('argosisp: corte rechazo del resto', {
            action: 'reject',
            'reject-with': 'icmp-admin-prohibited',
        }),
    )
    const entrada = (comment: string, p: Propiedades) => r(comment, { chain: 'argos-corte-in', ...p })
    if (v6) {
        salida.push(
            entrada('argosisp: corte-in ICMPv6', { protocol: 'icmpv6', action: 'accept' }),
            entrada('argosisp: corte-in DHCPv6', { protocol: 'udp', 'dst-port': '547', action: 'accept' }),
        )
    }
    salida.push(
        entrada('argosisp: corte-in DNS udp', { protocol: 'udp', 'dst-port': '53', action: 'accept' }),
        entrada('argosisp: corte-in DNS tcp', { protocol: 'tcp', 'dst-port': '53', action: 'accept' }),
    )
    if (codigo) {
        salida.push(
            entrada(REGLA_CORTE_IN_PROXY, {
                protocol: 'tcp',
                'dst-port': PUERTO_PROXY_CORTE,
                action: 'accept',
            }),
        )
    }
    if (!v6) salida.push(entrada('argosisp: corte-in ICMP', { protocol: 'icmp', action: 'accept' }))
    salida.push(
        entrada('argosisp: corte-in TCP reset', {
            protocol: 'tcp',
            action: 'reject',
            'reject-with': 'tcp-reset',
        }),
        entrada('argosisp: corte-in rechazo del resto', {
            action: 'reject',
            'reject-with': 'icmp-admin-prohibited',
        }),
        r('argosisp: activo (Filter-Id neutro)', { chain: 'argos-activo', action: 'return' }),
    )
    return salida
}

/**
 * NAT del corte (IPv4 en `/ip/firewall/nat`; IPv6 en `/ipv6/firewall/nat`, solo con IPv6 del portal):
 * saltos `argosisp:top`, portal y walled garden sin NAT y TCP/80 → `/corte`. En IPv6 el salto coincide
 * con las sesiones que entraron con el perfil `suspendido` (lista de interfaces o address-list IPv6):
 * PPPoE al reconectar (`COA_SUSPENDER_CON_IPV6=disconnect`, el valor por defecto) y WISP por la entrada
 * IPv6 de `suspendidos` que pone el dispatcher.
 */
function reglasNat(
    lista: string,
    config: ConfigCorte,
    v6 = false,
    codigo = false,
    tunel: CorteTunelRouter | null = null,
): { reglas: ReglaCorte[]; conservar: string[] } {
    const r = (comment: string, propiedades: Propiedades, arriba = false): ReglaCorte => ({
        ruta: v6 ? NAT6 : NAT,
        comment,
        propiedades: { ...propiedades, disabled: 'no' },
        arriba,
    })
    const reglas = [
        r(
            'argosisp:top corte NAT por address-list',
            { chain: 'dstnat', 'src-address-list': lista, action: 'jump', 'jump-target': 'argos-corte-nat' },
            true,
        ),
        r(
            'argosisp:top corte NAT por interface-list',
            { chain: 'dstnat', 'in-interface-list': lista, action: 'jump', 'jump-target': 'argos-corte-nat' },
            true,
        ),
        r('argosisp: corte-nat portal sin NAT', {
            chain: 'argos-corte-nat',
            'dst-address-list': 'argos-portal',
            action: 'return',
        }),
        r('argosisp: corte-nat walled garden sin NAT', {
            chain: 'argos-corte-nat',
            'dst-address-list': 'argos-walled',
            action: 'return',
        }),
    ]
    const http = REGLA_NAT_HTTP
    if (codigo) {
        // Modo código: el HTTP va al proxy del propio router (IPv4 e IPv6, el proxy escucha en las dos);
        // no depende de la IP del portal. La redirección a `/corte?c=` la hace `/ip proxy access`.
        reglas.push(
            r(REGLA_NAT_PROXY, {
                chain: 'argos-corte-nat',
                protocol: 'tcp',
                'dst-port': '80',
                action: 'redirect',
                'to-ports': PUERTO_PROXY_CORTE,
            }),
        )
        return { reglas, conservar: [] }
    }
    if (v6) {
        // Sin IPv6 del portal no hay NAT IPv6: el HTTP por IPv6 recibe `tcp-reset` y el equipo cae a IPv4.
        if (!config.portal_v6) return { reglas: [], conservar: [] }
        reglas.push(
            r(http, {
                chain: 'argos-corte-nat',
                protocol: 'tcp',
                'dst-port': '80',
                action: 'dst-nat',
                'to-address': `${config.portal_v6}/128`,
                'to-ports': String(config.portal_puerto),
            }),
        )
        return { reglas, conservar: [] }
    }
    if (tunel) {
        // Corte por el túnel WireGuard (`contratos/corte-identificacion.md` §5 ter.6): el HTTP del suspendido
        // va a la IP del servidor en el túnel sin masquerade (el portal ve la IP del cliente). Los clientes de
        // `argos-clientes` (las redes que el peer acepta del otro lado) salen con su IP; lo demás que llegó
        // por el dst-nat sale con la IP del router en el túnel (página sin identificar, nunca un timeout).
        reglas.push(
            r(http, {
                chain: 'argos-corte-nat',
                protocol: 'tcp',
                'dst-port': '80',
                action: 'dst-nat',
                'to-addresses': tunel.ip,
                'to-ports': String(tunel.puerto),
            }),
            r(
                REGLA_SRCNAT_TUNEL,
                {
                    chain: 'srcnat',
                    'src-address-list': 'argos-clientes',
                    'dst-address': tunel.ip,
                    action: 'accept',
                },
                true,
            ),
            r(REGLA_SRCNAT_TUNEL_RESTO, {
                chain: 'srcnat',
                'connection-nat-state': 'dstnat',
                'dst-address': tunel.ip,
                action: 'masquerade',
            }),
        )
        return { reglas, conservar: [] }
    }
    if (!config.portal_v4) return { reglas, conservar: [http] }
    reglas.push(
        r(http, {
            chain: 'argos-corte-nat',
            protocol: 'tcp',
            'dst-port': '80',
            action: 'dst-nat',
            'to-addresses': config.portal_v4,
            'to-ports': String(config.portal_puerto),
        }),
    )
    return { reglas, conservar: [] }
}

/**
 * Regla final de `/ip proxy access` (modo código): lo que llega al proxy de corte sin regla por servicio
 * se redirige a `/corte` sin código (el portal cae a la identificación por IP y, si no puede, lo dice).
 * Las reglas por servicio (`argosisp:servicio:<id>`) van antes (`ordenarAccesoProxy`).
 */
function reglasProxy(config: ConfigCorte): { reglas: ReglaCorte[]; conservar: string[] } {
    // Nunca un 3346 sin regla final: lo que no tiene regla en `/ip proxy access` el proxy lo **reenvía a
    // internet**, y ese tráfico sale por `output` del router, sin pasar por `argos-corte` (hallazgo de A6).
    // Sin URL del portal, la final niega (`deny`, 403 del proxy) en vez de redirigir.
    const propiedades: Propiedades = config.corte_url
        ? {
              'local-port': PUERTO_PROXY_CORTE,
              action: 'redirect',
              'action-data': actionDataRedireccion(config.corte_url),
              disabled: 'no',
          }
        : { 'local-port': PUERTO_PROXY_CORTE, action: 'deny', disabled: 'no' }
    return {
        reglas: [{ ruta: PROXY_ACCESS, comment: REGLA_PROXY_SIN_CODIGO, propiedades, arriba: false }],
        conservar: [],
    }
}

/**
 * `action-data` de `/ip proxy access action=redirect`: la URL **sin esquema** (`host[:puerto]/ruta?consulta`).
 * RouterOS (7.17+, bug v1.19.0 del PM) lee el valor como `host[:puerto]/ruta` y antepone `http://` al armar
 * el `Location` del 307: con `https://portal/corte` el host queda `https`, el puerto vacío y la ruta
 * `//portal/corte`, y el navegador recibe `http://https//portal/corte`. Sin esquema, el 307 lleva a
 * `http://portal/corte`: la página de corte se sirve por HTTP (Caddy, sitio `http://`) y el dominio está
 * en `argos-portal`, así que el router no lo vuelve a mandar al proxy. Quita `http://` o `https://` sin
 * distinguir mayúsculas. El script del router (`infra/mikrotik`, `$urlCorteProxy`) hace lo mismo.
 */
export function actionDataRedireccion(url: string): string {
    return url.trim().replace(/^https?:\/\//i, '')
}

/** ¿El `action-data` de una regla del proxy trae esquema (`https://…`)? RouterOS lo redirige mal. */
export function actionDataConEsquema(valor: string | undefined): boolean {
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(valor?.trim() ?? '')
}

/** URL de `/corte` con el código del servicio (lo que pone su regla de `/ip proxy access`). */
export function urlCorteConCodigo(corteUrl: string, codigo: string): string {
    const url = new URL(corteUrl)
    url.searchParams.set('c', codigo)
    return url.toString()
}

/** Comentarios de reglas de corte que ArgosIsp administra (también las que hoy no hacen falta). */
function comentariosPropios(config: ConfigCorte): Map<RutaOrdenada, Set<string>> {
    const todas = [
        ...reglasFiltro(FILTRO, config.address_list, true, true),
        ...reglasFiltro(FILTRO6, config.address_list, true, true),
        ...reglasNat(config.address_list, { ...config, portal_v4: config.portal_v4 ?? '0.0.0.0' }).reglas,
        ...reglasNat(config.address_list, { ...config, portal_v6: config.portal_v6 ?? '::' }, true).reglas,
        ...reglasNat(config.address_list, config, false, true).reglas,
        ...reglasNat(config.address_list, config, true, true).reglas,
        ...reglasNat(config.address_list, config, false, false, { ip: '0.0.0.0', puerto: 1 }).reglas,
        ...reglasProxy({ ...config, corte_url: config.corte_url ?? 'http://0.0.0.0/corte' }).reglas,
        ...reglasBypass(config.address_list, ['0.0.0.0/0'], true),
    ]
    const salida = new Map<RutaOrdenada, Set<string>>()
    for (const regla of todas) {
        const set = salida.get(regla.ruta) ?? new Set<string>()
        set.add(regla.comment)
        salida.set(regla.ruta, set)
    }
    for (const ruta of [FILTRO, FILTRO6] as const) {
        for (const comment of REGLAS_RETIRADAS) salida.get(ruta)!.add(comment)
    }
    return salida
}

function perfilBase(perfiles: ObjetoRouterOS[]): Propiedades {
    const base = perfiles.find((p) => p.name === PERFIL_PPP_BASE)
    const salida: Propiedades = {}
    if (!base) return salida
    for (const prop of PROPIEDADES_PERFIL_BASE) {
        const valor = base[prop]
        if (valor !== undefined && valor !== '') salida[prop] = valor
    }
    return salida
}

/** Una dirección IPv6 suelta se guarda como /128 (RouterOS la muestra así). */
export function normalizarDireccion(address: string): string {
    if (address.endsWith('/32') && isIPv4(address.slice(0, -3))) return address.slice(0, -3)
    if (address.endsWith('/128') && isIPv6(address.slice(0, -4))) return address.slice(0, -4).toLowerCase()
    return address.toLowerCase()
}

export function estadoCorteRouter(
    config: ConfigCorte,
    opciones: OpcionesCorte,
    perfiles: ObjetoRouterOS[],
): EstadoCorte {
    const avisos: string[] = []
    const lista = config.address_list
    const nombrados: EstadoCorte['nombrados'] = [
        {
            ruta: '/interface/list',
            name: lista,
            propiedades: { comment: 'argosisp: interfaces PPP suspendidas' },
        },
        {
            ruta: '/ppp/profile',
            name: config.perfil,
            propiedades: {
                ...perfilBase(perfiles),
                ...(opciones.local_address ? { 'local-address': opciones.local_address } : {}),
                'rate-limit': config.susp_rate_limit,
                'address-list': lista,
                'interface-list': lista,
                // Las colas dinámicas de los suspendidos, entre el bypass del portal y el ancla.
                'insert-queue-before': COLA_ANCLA,
                comment: 'argosisp: servicio suspendido',
            },
        },
    ]

    const entradas: EntradaListaCorte[] = []
    const grupos: GrupoListaCorte[] = []
    const agregar = (
        ruta: EntradaListaCorte['ruta'],
        list: string,
        comment: string,
        direcciones: Array<string | null>,
    ) => {
        const validas = direcciones.filter((d): d is string => d !== null && d !== '')
        if (validas.length === 0) return
        grupos.push({ ruta, list, comment })
        for (const address of validas) entradas.push({ ruta, list, address, comment })
    }
    const v4 = '/ip/firewall/address-list'
    const v6 = '/ipv6/firewall/address-list'
    agregar(v4, lista, 'argosisp: corte lista suspendidos', [ENTRADA_SUSPENDIDOS])
    agregar(v4, 'argos-portal', 'argosisp: portal IP', [config.portal_v4])
    agregar(v4, 'argos-portal', 'argosisp: portal FQDN', [config.portal_fqdn])
    // Corte por el túnel: el filtro `argos-corte` ve el destino ya traducido (la IP del túnel)
    const tunel = opciones.identificacion === 'codigo' ? null : (opciones.tunel ?? null)
    // Grupo siempre administrado: al salir del túnel la entrada se borra.
    grupos.push({ ruta: v4, list: 'argos-portal', comment: 'argosisp: portal tunel' })
    if (tunel) {
        entradas.push({
            ruta: v4,
            list: 'argos-portal',
            address: tunel.ip,
            comment: 'argosisp: portal tunel',
        })
    }
    // DNS del router = el `local-address` que ve cada cliente: el gateway efectivo de cada red del router
    // (contratos/red-acceso.md §2). `ROUTERS_SERVICIO_PPP_LOCAL_V4` solo si el router no tiene redes.
    const dnsRouter =
        opciones.gateways_v4 && opciones.gateways_v4.length > 0 ? opciones.gateways_v4 : [config.ppp_local_v4]
    agregar(v4, 'argos-dns', 'argosisp: DNS del router', dnsRouter)
    agregar(v4, 'argos-dns', 'argosisp: DNS', config.dns_v4)
    agregar(v4, 'argos-walled', 'argosisp: walled garden', config.walled_garden)
    // URL de corte: el grupo se administra siempre (al quitarla, su host sale del walled garden).
    const urlCorte = (ruta: EntradaListaCorte['ruta']) => {
        const comment = 'argosisp: walled garden URL de corte'
        grupos.push({ ruta, list: 'argos-walled', comment })
        for (const address of config.walled_url_corte) {
            entradas.push({ ruta, list: 'argos-walled', address, comment })
        }
    }
    urlCorte(v4)
    agregar(v4, 'argos-clientes', 'argosisp: clientes PPPoE', config.clientes_v4)
    agregar(v4, 'argos-clientes', 'argosisp: clientes WISP', opciones.redes_v4)
    agregar(v6, 'argos-portal', 'argosisp: portal IP', [config.portal_v6])
    agregar(v6, 'argos-portal', 'argosisp: portal FQDN', [config.portal_fqdn])
    agregar(v6, 'argos-dns', 'argosisp: DNS', config.dns_v6)
    agregar(v6, 'argos-walled', 'argosisp: walled garden', config.walled_garden)
    urlCorte(v6)
    agregar(v6, 'argos-clientes', 'argosisp: clientes IPv6', config.clientes_v6)
    // Bypass del portal: los mismos destinos que `argos-portal` (IP, FQDN, túnel) y las URL de corte.
    // Grupo siempre administrado: lo que sale de la configuración se borra.
    const bypass = (ruta: EntradaListaCorte['ruta'], direcciones: Array<string | null>) => {
        grupos.push({ ruta, list: LISTA_BYPASS, comment: COMMENT_LISTA_BYPASS })
        for (const address of new Set(direcciones.filter((d): d is string => !!d))) {
            entradas.push({ ruta, list: LISTA_BYPASS, address, comment: COMMENT_LISTA_BYPASS })
        }
    }
    bypass(v4, [config.portal_v4, config.portal_fqdn, tunel?.ip ?? null, ...config.walled_url_corte])
    bypass(v6, [config.portal_v6, config.portal_fqdn, ...config.walled_url_corte])

    const codigo = opciones.identificacion === 'codigo'
    const nat = reglasNat(lista, config, false, codigo, tunel)
    const proxy = codigo ? reglasProxy(config) : { reglas: [], conservar: [] }
    if (codigo && !config.corte_url) {
        avisos.push(
            'modo código sin URL del portal (PORTAL_URL_PUBLICA o la IPv4 del portal): la regla final del proxy de ' +
                'corte niega (deny) en vez de redirigir a /corte; el suspendido ve un error del proxy y nunca sale a internet',
        )
    }
    if (codigo || tunel) {
        // El destino del HTTP es el proxy del router o la IP del servidor en el túnel.
    } else if (config.portal_v4_error) {
        avisos.push(config.portal_v4_error)
    } else if (!config.portal_v4) {
        avisos.push(
            'sin IPv4 del portal (Configuración → Portal de corte, o PORTAL_URL_PUBLICA con IP o con un nombre que resuelva): no se escribe el NAT de HTTP a /corte',
        )
    }
    const dnsDocumentacion = [...config.dns_v4, ...config.dns_v6].filter(esIpDocumentacion)
    if (dnsDocumentacion.length > 0) {
        avisos.push(
            `ROUTERS_SERVICIO_DNS_V4/V6 trae IPs de documentación (${dnsDocumentacion.join(', ')}): no son ` +
                'resolutores reales. Quítalas del .env (vacío = el DNS que ya tiene el router) y, si el router ' +
                'las tiene en /ip dns servers, corrígelo con /ip dns set servers=<tus resolutores>',
        )
    }
    const nat6 = reglasNat(lista, config, true, codigo)
    if (!config.portal_v6 && !codigo) {
        avisos.push(
            'sin IPv6 del portal (Configuración → Portal de corte): el HTTP por IPv6 de un suspendido recibe tcp-reset y el equipo cae a IPv4 para llegar a /corte',
        )
    }
    if (!config.portal_fqdn && !config.portal_v4) {
        avisos.push('sin portal configurado: argos-portal queda vacía')
    }
    const target = targetBypass(config, opciones)
    if (target.includes(TARGET_BYPASS_TODO_V4) || target.includes(TARGET_BYPASS_TODO_V6)) {
        avisos.push(
            `las redes de clientes del router pasan de ${MAX_ELEMENTOS_TARGET} prefijos aun agregadas (tope del target ` +
                'de una cola en RouterOS): la cola del bypass usa 0.0.0.0/0 y ::/0; solo toma lo que el mangle marca ' +
                '(suspendidos ↔ portal)',
        )
    }
    if (target.length === 0) {
        avisos.push(
            'sin redes de clientes en el router (Pools e IPs, o ROUTERS_SERVICIO_CLIENTES_V4/V6): no se crea el bypass ' +
                'del portal de corte y la página de corte va a la velocidad del suspendido',
        )
    }
    if (opciones.fasttrack && config.clientes_v4.length === 0 && opciones.redes_v4.length === 0) {
        avisos.push(
            'sin redes de clientes (ROUTERS_SERVICIO_CLIENTES_V4 o redes IPv4 del router): argos-clientes vacía',
        )
    }
    return {
        nombrados,
        entradas,
        grupos,
        reglas: [
            ...reglasFiltro(FILTRO, lista, opciones.fasttrack, codigo),
            ...reglasFiltro(FILTRO6, lista, opciones.fasttrack, codigo),
            ...nat.reglas,
            ...nat6.reglas,
            ...proxy.reglas,
            ...reglasBypass(lista, target, codigo),
        ],
        propias: comentariosPropios(config),
        conservar: new Set([...nat.conservar, ...proxy.conservar]),
        avisos,
    }
}

/** ¿Es una regla `argosisp:top` (de ArgosIsp o del script)? */
export function esArriba(objeto: ObjetoRouterOS): boolean {
    return (objeto.comment ?? '').startsWith('argosisp:top')
}

/**
 * Orden deseado de una tabla (ids de las reglas no dinámicas): primero las `argosisp:top` que no son
 * nuestras (las del script: CoA, DNS, WireGuard) en su orden, luego las nuestras de arriba en el orden
 * declarado; después el resto de la tabla tal como está, con nuestras cadenas juntas y en orden donde
 * aparece la primera. Así lo que dejó `lab.rsc` ya está en orden y no se mueve nada.
 */
export function ordenDeseado(tabla: ObjetoRouterOS[], reglas: ReglaCorte[]): string[] {
    const estaticas = tabla.filter((o) => o.dynamic !== 'true')
    const porComment = new Map(estaticas.map((o) => [o.comment ?? '', o]))
    const arribaPropias = reglas.filter((r) => r.arriba).map((r) => porComment.get(r.comment)?.['.id'])
    const cadenasPropias = reglas.filter((r) => !r.arriba).map((r) => porComment.get(r.comment)?.['.id'])
    const propias = new Set([...arribaPropias, ...cadenasPropias].filter((x): x is string => x !== undefined))
    const otrasArriba = estaticas.filter((o) => esArriba(o) && !propias.has(o['.id'])).map((o) => o['.id'])
    const resto: string[] = []
    let insertadas = false
    for (const o of estaticas) {
        if (esArriba(o) && !propias.has(o['.id'])) continue
        if (propias.has(o['.id'])) {
            if (!arribaPropias.includes(o['.id']) && !insertadas) {
                resto.push(...cadenasPropias.filter((x): x is string => x !== undefined))
                insertadas = true
            }
            continue
        }
        resto.push(o['.id'])
    }
    if (!insertadas) resto.push(...cadenasPropias.filter((x): x is string => x !== undefined))
    return [...otrasArriba, ...arribaPropias.filter((x): x is string => x !== undefined), ...resto]
}

/**
 * Movimientos para llevar la tabla al orden deseado: `move <id> destination=<id>` (antes de), uno por
 * posición fuera de lugar. Vacío si ya está en orden.
 */
export function movimientos(
    tabla: ObjetoRouterOS[],
    deseado: string[],
): Array<{ id: string; destino: string }> {
    const actual = tabla.filter((o) => o.dynamic !== 'true').map((o) => o['.id'])
    const salida: Array<{ id: string; destino: string }> = []
    for (const [i, element] of deseado.entries()) {
        if (actual[i] === element) continue
        const id = element!
        const destino = actual[i]!
        salida.push({ id, destino })
        actual.splice(actual.indexOf(id), 1)
        actual.splice(i, 0, id)
    }
    return salida
}

/**
 * ¿Un cambio del reconciliador es del corte (no de un servicio ni de la velocidad)? Para separarlos en
 * la vista previa y en las pruebas.
 */
export function esCambioDeCorte(c: { ruta: string; comment: string }): boolean {
    if (
        c.ruta === '/interface/list' ||
        c.ruta.endsWith('/firewall/filter') ||
        c.ruta.endsWith('/firewall/nat')
    ) {
        return true
    }
    if (esObjetoBypass(c)) return true
    if (c.ruta === '/ppp/profile') return !c.comment.startsWith('argosisp:plan:')
    if (c.ruta === '/ip/proxy') return true
    if (c.ruta === PROXY_ACCESS) return !c.comment.startsWith('argosisp:servicio:')
    return c.ruta.endsWith('/address-list') && !c.comment.startsWith('argosisp:servicio:')
}

/*
|--------------------------------------------------------------------------
| Web proxy del router (modo código)
|--------------------------------------------------------------------------
*/

/** Puertos de `/ip proxy` (`port=8080,3346`). */
export function puertosProxy(actual: Record<string, string | undefined>): string[] {
    return (actual.port ?? '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
}

/**
 * Primer paso del modo código (bug v1.16.0 del PM, `failure: invalid local port`): RouterOS solo acepta
 * en `/ip proxy access` un `local-port` que ya está en `/ip proxy port`, así que el 3346 se agrega
 * **antes** de crear las reglas, sin encender el proxy: apagado → `port=3346 max-cache-size=none` y
 * sigue apagado (se enciende al final, con `ajusteProxy`); encendido (del operador) → se agrega el puerto
 * a los suyos. null si ya lo tiene.
 */
export function ajustePuertoProxy(actual: Record<string, string | undefined>): Record<string, string> | null {
    const habilitado = actual.enabled === 'true' || actual.enabled === 'yes'
    const puertos = puertosProxy(actual)
    if (puertos.includes(PUERTO_PROXY_CORTE)) return null
    if (!habilitado) return { port: PUERTO_PROXY_CORTE, 'max-cache-size': 'none' }
    return { port: [...puertos, PUERTO_PROXY_CORTE].join(',') }
}

/**
 * Lo que hay que cambiar en `/ip proxy` (`set`), o null si ya está como debe. Es el estado final: en modo
 * código lo aplica `aplicarCorte` al terminar (después de `ajustePuertoProxy` y de las reglas); en modo ip,
 * después de borrar el NAT y las reglas de `/ip proxy access` con el 3346.
 */
export function ajusteProxy(
    actual: Record<string, string | undefined>,
    codigo: boolean,
): Record<string, string> | null {
    const habilitado = actual.enabled === 'true' || actual.enabled === 'yes'
    const puertos = puertosProxy(actual)
    const conCorte = puertos.includes(PUERTO_PROXY_CORTE)
    if (codigo) {
        // Proxy apagado: es solo del corte (sin caché). Encendido: es del operador; se agrega el puerto.
        if (!habilitado) return { enabled: 'yes', port: PUERTO_PROXY_CORTE, 'max-cache-size': 'none' }
        if (!conCorte) return { port: [...puertos, PUERTO_PROXY_CORTE].join(',') }
        return null
    }
    if (!conCorte) return null
    const resto = puertos.filter((p) => p !== PUERTO_PROXY_CORTE)
    // Solo era del corte: se apaga y vuelve al puerto de fábrica. Si el operador lo usa, se quita el puerto.
    if (resto.length === 0) return habilitado ? { enabled: 'no', port: '8080' } : { port: '8080' }
    return { port: resto.join(',') }
}

/**
 * Causa real de `failure: invalid local port` (bug v1.17.0 del PM): en RouterOS 7.17+ el `device-mode`
 * puede no permitir el proxy web (`/ip proxy print` → `;;; inactivated, not allowed by device-mode`). El
 * proxy queda «encendido» pero no escucha y RouterOS rechaza cualquier `local-port` en `/ip proxy access`.
 * Solo se activa desde el router con confirmación física; ArgosIsp no puede hacerlo por la API.
 */
export const MENSAJE_PROXY_DEVICE_MODE =
    'El device-mode del router no permite el proxy web. Actívalo con /system/device-mode/update proxy=yes ' +
    'y confírmalo en el router (botón o apagado y encendido) dentro de 5 minutos.'

export const COMANDOS_PROXY_DEVICE_MODE = [
    '/system/device-mode/print',
    '/system/device-mode/update proxy=yes',
] as const

const NO = new Set(['false', 'no'])

/**
 * ¿El router no deja usar el proxy web? Sí cuando `/system/device-mode` dice `proxy=no`, o cuando
 * `/ip proxy` trae la marca de inactivo por device-mode (`inactivated` o el texto «not allowed by
 * device-mode» en algún campo). Sin `device-mode` (RouterOS anterior a 7.13: null) o sin el campo
 * `proxy` (anterior a 7.17) se trata como permitido.
 */
export function proxyBloqueadoPorDeviceMode(
    deviceMode: Record<string, string | undefined> | null,
    proxy: Record<string, unknown> | null,
): boolean {
    const permitido = deviceMode?.proxy
    if (typeof permitido === 'string' && NO.has(permitido.toLowerCase())) return true
    if (!proxy) return false
    if (proxy.inactivated === 'true' || proxy.inactivated === true) return true
    return Object.values(proxy).some((v) => typeof v === 'string' && /not allowed by device-mode/i.test(v))
}

/** Reglas de `/ip proxy access` de un servicio (`argosisp:servicio:<id>…`). */
export function esAccesoDeServicio(o: { comment?: string }): boolean {
    return (o.comment ?? '').startsWith('argosisp:servicio:')
}

/**
 * Orden de `/ip proxy access`: primero las reglas por servicio, luego la final sin código y después lo
 * del operador (una regla suya sin `local-port` no debe ganarle a las del corte). Ids en el orden deseado.
 */
export function ordenAccesoProxy(tabla: ObjetoRouterOS[]): string[] {
    const estaticas = tabla.filter((o) => o.dynamic !== 'true')
    const servicio = estaticas.filter(esAccesoDeServicio)
    const final = estaticas.filter((o) => o.comment === REGLA_PROXY_SIN_CODIGO)
    const resto = estaticas.filter((o) => !esAccesoDeServicio(o) && o.comment !== REGLA_PROXY_SIN_CODIGO)
    return [...servicio, ...final, ...resto].map((o) => o['.id'])
}

/*
|--------------------------------------------------------------------------
| DNS del router (bug v1.9.0, 5 nov)
|--------------------------------------------------------------------------
| En el router del PM `/ip dns servers` tenía las IPs de documentación de `lab-sin-radius.rsc`
| (192.0.2.53, 198.51.100.53, 2001:db8:ffff::53): el resolver del router no resolvía nada y los
| clientes que lo usan quedaban sin DNS (`DNS_PROBE_STARTED`). ArgosIsp nunca cambia los DNS del router
| (son del operador): lo detecta, lo muestra en el diagnóstico y emite `routeros.fallido`.
*/

// `esIpDocumentacion` vive en `#network/conexion/dns`: una sola implementación para el 422 y el diagnóstico.

export interface ProblemaDnsRouter {
    codigo: 'dns_router_sin_servidores' | 'dns_router_documentacion' | 'dns_router_sin_remotas'
    mensaje: string
    comandos: string[]
}

/**
 * Qué está mal en `/ip dns` del router. `usaDnsRouter`: los clientes reciben el router como DNS (el
 * `dns-server` del perfil PPP es un gateway del router, o el router es el DNS de las redes WISP); solo
 * entonces hace falta `allow-remote-requests`.
 */
export function revisarDnsRouter(
    dns: Record<string, string | undefined>,
    usaDnsRouter: boolean,
): ProblemaDnsRouter[] {
    const salida: ProblemaDnsRouter[] = []
    const servidores = separar(dns.servers)
    const dinamicos = separar(dns['dynamic-servers'])
    const arreglo = '/ip dns set servers=<DNS reales de tu proveedor, p. ej. 1.1.1.1,8.8.8.8>'
    if (servidores.length === 0 && dinamicos.length === 0) {
        salida.push({
            codigo: 'dns_router_sin_servidores',
            mensaje:
                'El router no tiene servidores DNS (/ip dns servers vacío y sin DNS dinámicos): no resuelve nada y los ' +
                'clientes que lo usan como DNS no navegan ni ven la página de corte. Pon los DNS de tu proveedor',
            comandos: [arreglo, '/ip dns print'],
        })
    }
    const documentacion = [...servidores, ...dinamicos].filter(esIpDocumentacion)
    if (documentacion.length > 0) {
        salida.push({
            codigo: 'dns_router_documentacion',
            mensaje:
                `El router usa como DNS ${documentacion.join(', ')}: son direcciones de documentación (RFC 5737 / RFC ` +
                '3849, ejemplos de los scripts), no responden. El router no resuelve y el suspendido ve «sin internet» ' +
                'en lugar de la página de corte. Cámbialos por los DNS reales de tu proveedor',
            comandos: [arreglo, '/ip dns cache flush', ':put [:resolve connectivitycheck.gstatic.com]'],
        })
    }
    const remotas = dns['allow-remote-requests']
    if (usaDnsRouter && remotas !== undefined && remotas !== 'true' && remotas !== 'yes') {
        salida.push({
            codigo: 'dns_router_sin_remotas',
            mensaje:
                'Los clientes reciben al router como DNS pero /ip dns tiene allow-remote-requests=no: el router no les ' +
                'responde. Actívalo (el script de conexión ya bloquea el 53 desde la WAN)',
            comandos: ['/ip dns set allow-remote-requests=yes'],
        })
    }
    return salida
}

/** ¿Los clientes usan al router como DNS? (`dns-server` del perfil `default` o `suspendido` = un gateway). */
export function clientesUsanDnsRouter(perfiles: ObjetoRouterOS[], gateways: Array<string | null>): boolean {
    const propios = new Set(gateways.filter((g): g is string => !!g))
    if (propios.size === 0) return false
    return perfiles
        .filter((p) => p.name === PERFIL_PPP_BASE || p.name === 'suspendido')
        .some((p) => separar(p['dns-server']).some((d) => propios.has(d)))
}

/**
 * URL de corte de las empresas (`core.empresas.url_corte`, §10.6): sus hosts entran en el walled garden
 * (`argos-walled`, IPv4 e IPv6, por FQDN que resuelve el router) para que el suspendido redirigido allí
 * la pueda abrir. Se leen en cada reconciliación; `portal.config_cambiada` reconcilia los routers.
 */
export function conUrlsCorte(config: ConfigCorte, urls: Array<string | null>): ConfigCorte {
    const hosts = urls
        .map((u) => hostDe(u ?? undefined)?.toLowerCase())
        .filter((h): h is string => !!h && !config.walled_garden.includes(h))
    return { ...config, walled_url_corte: [...new Set(hosts)] }
}
