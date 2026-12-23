import { createServer as crearHttp, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as crearHttps } from 'node:https'
import { BlockList, isIPv4, isIPv6, type AddressInfo } from 'node:net'
import {
    RUTAS,
    RUTAS_LECTURA,
    type ObjetoRouterOS,
    type RutaLectura,
    type RutaRouterOS,
} from '#network/routeros/cliente'
import { elementosTarget, MAX_ELEMENTOS_TARGET } from '#network/routeros/target'

/**
 * RouterOS falso para pruebas: servidor HTTP(S) en memoria que imita la API REST de RouterOS 7 en
 * los menús de `RUTAS`, con las rarezas que importan al cliente:
 *
 * - `GET /rest/<menú>?prop=valor` filtra por igualdad; `GET /rest/<menú>/<id>` devuelve uno.
 * - `PUT` crea y devuelve el objeto con `.id` (`*1`, `*2`… en hexadecimal); `PATCH /<id>` actualiza
 *   y devuelve el objeto; `DELETE /<id>` responde 204.
 * - Normaliza como el router: velocidades a bits (`5120k` → `5120000`), MAC en mayúsculas,
 *   `yes`/`no` → `true`/`false`, `target` con `/32`, y agrega `disabled`, `dynamic`, `invalid`.
 * - Errores como RouterOS: 401 sin credenciales válidas, 400 `no such command prefix` en un menú
 *   desconocido, 400 `failure: already have such entry` en address-list duplicada,
 *   `already have such name` en nombre repetido, 404 `no such item` en un id inexistente.
 * - Controles para pruebas: `caer()` / `levantar()` (puerto cerrado → ECONNREFUSED, mismo puerto al
 *   volver), `fallar(n, status)` (las próximas n peticiones responden ese status), `retrasoMs`,
 *   `tabla(ruta)` para leer o tocar el estado a mano, y `peticiones` con todo lo recibido.
 * - `serial` / `softwareId`: identidad del equipo en `/system/routerboard` y `/system/license`.
 */

export interface PeticionRecibida {
    metodo: string
    ruta: string
    cuerpo: Record<string, string> | null
}

export interface OpcionesFalso {
    usuario?: string
    password?: string
    /** Certificado y clave en PEM para servir HTTPS */
    tls?: { cert: string; key: string }
}

/** Un paquete para `recorrer` (lo que mira el mangle y la cola simple). */
export interface Paquete {
    cadena: 'forward' | 'input' | 'output' | 'prerouting' | 'postrouting'
    src: string
    dst: string
    /** Interfaz de entrada (p. ej. `<pppoe-juan>`) y de salida */
    entrada?: string
    salida?: string
    protocolo?: 'tcp' | 'udp' | 'icmp'
    puertoOrigen?: number
    puertoDestino?: number
    /** La conexión llegó por un dst-nat (`connection-nat-state=dstnat`) */
    dstnat?: boolean
}

/** ¿`prefijo` (IP o red, IPv4 o IPv6) contiene `ip`? */
function contiene(prefijo: string, ip: string): boolean {
    const [red, largo] = prefijo.split('/')
    const familia = isIPv6(ip) ? 'ipv6' : 'ipv4'
    if (!red || (familia === 'ipv6') !== isIPv6(red)) return false
    const bloque = new BlockList()
    bloque.addSubnet(red, Number(largo ?? (familia === 'ipv6' ? 128 : 32)), familia)
    return bloque.check(ip, familia)
}

const VELOCIDADES = new Set([
    'max-limit',
    'limit-at',
    'burst-limit',
    'burst-threshold',
    'pcq-rate',
    'pcq-burst-rate',
    'pcq-burst-threshold',
])
const MULT: Record<string, number> = { k: 1e3, K: 1e3, M: 1e6, G: 1e9 }

/** Propiedades obligatorias y únicas por menú (las que valida RouterOS y nos importan). */
const ESQUEMA: Record<RutaRouterOS, { requeridas: string[]; unicas: string[][] }> = {
    '/queue/simple': { requeridas: ['target'], unicas: [['name']] },
    '/queue/tree': { requeridas: ['parent'], unicas: [['name']] },
    '/queue/type': { requeridas: ['name', 'kind'], unicas: [['name']] },
    '/ip/firewall/address-list': { requeridas: ['list', 'address'], unicas: [['list', 'address']] },
    '/ip/firewall/mangle': { requeridas: ['chain', 'action'], unicas: [] },
    '/ipv6/firewall/address-list': { requeridas: ['list', 'address'], unicas: [['list', 'address']] },
    '/ipv6/firewall/mangle': { requeridas: ['chain', 'action'], unicas: [] },
    '/ip/dhcp-server/lease': { requeridas: ['address', 'mac-address'], unicas: [['mac-address', 'server']] },
    '/ip/arp': { requeridas: ['address', 'interface'], unicas: [['address', 'interface']] },
    '/ppp/profile': { requeridas: ['name'], unicas: [['name']] },
    '/ppp/secret': { requeridas: ['name'], unicas: [['name']] },
    '/ip/firewall/filter': { requeridas: ['chain'], unicas: [] },
    '/ip/firewall/nat': { requeridas: ['chain'], unicas: [] },
    '/ipv6/firewall/filter': { requeridas: ['chain'], unicas: [] },
    '/ipv6/firewall/nat': { requeridas: ['chain'], unicas: [] },
    '/interface/list': { requeridas: ['name'], unicas: [['name']] },
    '/ip/proxy/access': { requeridas: [], unicas: [] },
    '/interface/vlan': {
        requeridas: ['name', 'vlan-id', 'interface'],
        unicas: [['name'], ['interface', 'vlan-id']],
    },
    '/interface/pppoe-server/server': { requeridas: ['interface', 'service-name'], unicas: [['interface']] },
}

function hostDeUrl(url: string): string {
    try {
        return new URL(url).hostname.replace(/^\[|\]$/g, '')
    } catch {
        return url
    }
}

function hostPuerto(url: string): string {
    try {
        const u = new URL(url)
        return `${u.hostname}:${u.port || (u.protocol === 'https:' ? '443' : '80')}`
    } catch {
        return url
    }
}

function velocidad(valor: string): string {
    return valor
        .split('/')
        .map((t) => {
            const m = /^(\d+(?:\.\d+)?)([kKMG])?$/.exec(t.trim())
            return m ? String(Math.round(Number(m[1]) * (m[2] ? MULT[m[2]]! : 1))) : t
        })
        .join('/')
}

function normalizar(ruta: RutaRouterOS, props: Record<string, string>): Record<string, string> {
    const salida: Record<string, string> = {}
    for (const [k, v] of Object.entries(props)) {
        let valor = String(v)
        if (valor === 'yes') valor = 'true'
        if (valor === 'no') valor = 'false'
        if (VELOCIDADES.has(k)) valor = velocidad(valor)
        if (k === 'mac-address') valor = valor.toUpperCase()
        if (ruta === '/queue/simple' && k === 'target') {
            valor = valor
                .split(',')
                .map((t) => (t.includes('/') ? t : `${t}/${t.includes(':') ? 128 : 32}`))
                .join(',')
        }
        salida[k] = valor
    }
    return salida
}

const VALORES_POR_DEFECTO: Partial<Record<RutaRouterOS, Record<string, string>>> = {
    '/queue/simple': { 'max-limit': '0/0', 'limit-at': '0/0', parent: 'none', priority: '8/8' },
    '/ip/dhcp-server/lease': { server: 'all', status: 'waiting' },
    '/queue/tree': {
        'max-limit': '0',
        'limit-at': '0',
        priority: '8',
        queue: 'default-small',
        'packet-mark': '',
    },
    '/ip/firewall/mangle': { passthrough: 'true' },
    '/ipv6/firewall/mangle': { passthrough: 'true' },
    '/ip/firewall/filter': { action: 'accept', log: 'false' },
    '/ip/firewall/nat': { action: 'accept', log: 'false' },
    '/ipv6/firewall/filter': { action: 'accept', log: 'false' },
    '/ipv6/firewall/nat': { action: 'accept', log: 'false' },
    '/ip/proxy/access': { action: 'allow', hits: '0' },
}

/** Interface-lists que trae RouterOS. */
const LISTAS_DE_FABRICA = new Set(['all', 'none', 'dynamic', 'static'])

/** Menús con orden: `PUT` agrega al final y `POST <menú>/move` reordena. */
const ORDENADOS = new Set<RutaRouterOS>([
    '/ip/firewall/filter',
    '/ip/firewall/nat',
    '/ipv6/firewall/filter',
    '/ipv6/firewall/nat',
    '/ip/proxy/access',
    '/ip/firewall/mangle',
    '/ipv6/firewall/mangle',
    '/queue/simple',
])

/** Puertos de `/ip proxy` (`8080,3346`). */
function puertosDe(port: string | undefined): string[] {
    return (port ?? '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
}

/** Tipos de cola que trae RouterOS (`/queue/type print`); los demás deben existir en la tabla. */
const TIPOS_DE_FABRICA = new Set([
    'default',
    'default-small',
    'ethernet-default',
    'wireless-default',
    'synchronous-default',
    'hotspot-default',
    'pcq-upload-default',
    'pcq-download-default',
    'only-hardware-queue',
    'multi-queue-ethernet-default',
])

export class RouterOSFalso {
    readonly usuario: string
    readonly password: string
    readonly peticiones: PeticionRecibida[] = []
    retrasoMs = 0
    /** `serial-number` de `/system/routerboard`; null = sin RouterBOARD (CHR) */
    serial: string | null = null
    /** `software-id` de `/system/license` (CHR); null = no lo informa */
    softwareId: string | null = null
    /** `version` de `/system/resource` (para probar CAKE y fq_codel con RouterOS 6) */
    version = '7.24.5 (stable)'
    /** Hosts (o IPs) que el router alcanza con `/tool/fetch` y `/ping`; vacío = todos */
    alcanzables: Set<string> | null = null
    /**
     * Respuesta de `/tool/fetch` por `host:puerto` de la URL cuando el destino responde con error, como
     * RouterOS 7: `400` con `failure: Status 404, File not found` (`'404, File not found'`…).
     */
    readonly respuestasFetch = new Map<string, string>()
    /**
     * Usuario de la API sin la política `sensitive`: `GET /ppp/secret` no devuelve `password` (como
     * RouterOS). Por defecto la devuelve.
     */
    ocultarPassword = false
    /** `/ip dns` (lo que devuelve `GET /rest/ip/dns`) */
    dns: Record<string, string> = {
        servers: '1.1.1.1,8.8.8.8',
        'dynamic-servers': '',
        'allow-remote-requests': 'true',
    }
    /** `/ip proxy` (lo que devuelve `GET /rest/ip/proxy`; `POST /rest/ip/proxy/set` lo cambia) */
    proxy: Record<string, string> = {
        enabled: 'false',
        port: '8080',
        'max-cache-size': 'unlimited',
        'cache-on-disk': 'false',
    }
    /**
     * `/system/device-mode` (`GET /rest/system/device-mode`). null = el menú no existe (RouterOS anterior a
     * 7.13: 400 `no such command prefix`). Con `proxy: 'false'` (RouterOS 7.17+ en modo `home` o con el proxy
     * quitado, bug v1.17.0 del PM) el proxy no escucha y toda regla de `/ip proxy access` con `local-port`
     * se rechaza con `failure: invalid local port`, aunque el puerto esté en `/ip proxy port`.
     */
    deviceMode: Record<string, string> | null = { mode: 'advanced', proxy: 'true' }
    /**
     * Menús donde toda creación o edición (PUT, PATCH) responde 400 con este texto (`failure: …`): un comando
     * que RouterOS rechaza por una regla que el falso no imita. Lecturas y borrados siguen funcionando.
     */
    readonly rechazos = new Map<RutaRouterOS, string>()
    /**
     * Lo que ve el portal como IP de origen cuando el router hace `/tool/fetch output=user` con
     * `src-address` (diagnóstico `portal_ip_cliente`): recibe el `src-address` y la URL y devuelve el
     * cuerpo. null = responde `{"ip": "<src-address>"}` (sin NAT en medio).
     */
    eco: ((srcAddress: string | undefined, url: string) => string) | null = null
    /** Conexiones de `/ip firewall connection` (`src-address` y `dst-address` con puerto) */
    conexiones: Array<{ 'src-address': string; 'dst-address': string }> = []
    readonly #tablas = new Map<RutaRouterOS, ObjetoRouterOS[]>()
    /** Menús de solo lectura (bindings DHCPv6, PPP activas): la prueba los llena a mano */
    readonly #lectura = new Map<RutaLectura, ObjetoRouterOS[]>()
    readonly #servidor: Server
    readonly #tls: boolean
    #siguienteId = 1
    #fallos: { restantes: number; status: number; despues: boolean } = {
        restantes: 0,
        status: 500,
        despues: false,
    }
    /** `averiarTras`: escrituras que faltan antes de que el router empiece a responder `status` */
    #averia: { escrituras: number; status: number } | null = null
    #puerto = 0
    #arriba = false

    constructor(op: OpcionesFalso = {}) {
        this.usuario = op.usuario ?? 'argosisp'
        this.password = op.password ?? 'clave-api'
        this.#tls = Boolean(op.tls)
        const manejar = (req: IncomingMessage, res: ServerResponse) => void this.#manejar(req, res)
        this.#servidor = op.tls
            ? crearHttps({ cert: op.tls.cert, key: op.tls.key }, manejar)
            : crearHttp(manejar)
        for (const ruta of RUTAS) this.#tablas.set(ruta, [])
        // Como un router recién instalado: el perfil PPP `default` existe siempre.
        this.#tablas.get('/ppp/profile')!.push({
            '.id': '*0',
            name: 'default',
            default: 'true',
            'use-ipv6': 'true',
            'change-tcp-mss': 'true',
            'only-one': 'default',
        })
        for (const ruta of RUTAS_LECTURA) this.#lectura.set(ruta, [])
    }

    get url(): string {
        return `${this.#tls ? 'https' : 'http'}://127.0.0.1:${this.#puerto}`
    }

    async levantar(): Promise<void> {
        if (this.#arriba) return
        await new Promise<void>((resolver, rechazar) => {
            this.#servidor.once('error', rechazar)
            this.#servidor.listen(this.#puerto, '127.0.0.1', () => {
                this.#servidor.off('error', rechazar)
                resolver()
            })
        })
        this.#puerto = (this.#servidor.address() as AddressInfo).port
        this.#arriba = true
    }

    /** Cierra el puerto (las conexiones nuevas reciben ECONNREFUSED). El estado se conserva. */
    async caer(): Promise<void> {
        if (!this.#arriba) return
        this.#arriba = false
        this.#servidor.closeAllConnections()
        await new Promise<void>((r) => this.#servidor.close(() => r()))
    }

    async cerrar(): Promise<void> {
        await this.caer()
    }

    /**
     * Las próximas `n` peticiones responden `status` (500 por defecto). Con `despues`, la petición
     * se ejecuta igual y solo se pierde la respuesta (un PUT que llegó pero cuyo OK no volvió).
     */
    fallar(n: number, status = 500, opciones: { despues?: boolean } = {}): void {
        this.#fallos = { restantes: n, status, despues: opciones.despues ?? false }
    }

    /**
     * Tras `n` escrituras más (PUT, PATCH, DELETE, POST) que sí se ejecutan, todas las peticiones
     * responden `status` (500 por defecto) hasta `sanar()`: un router que se cae o se traba a mitad de
     * un aplicar (p. ej. `averiarTras(2)` = el tercer comando y los siguientes fallan).
     */
    averiarTras(n: number, status = 500): void {
        this.#averia = { escrituras: n, status }
    }

    /** Quita la avería de `averiarTras` y los fallos pendientes de `fallar`. */
    sanar(): void {
        this.#averia = null
        this.#fallos = { restantes: 0, status: 500, despues: false }
    }

    /** Estado del menú (referencia viva: se puede modificar a mano en una prueba). */
    /** Menú de solo lectura (`/ipv6/dhcp-server/binding`, `/ppp/active`), referencia viva. */
    lectura(ruta: RutaLectura): ObjetoRouterOS[] {
        return this.#lectura.get(ruta)!
    }

    tabla(ruta: RutaRouterOS): ObjetoRouterOS[] {
        return this.#tablas.get(ruta)!
    }

    /** Objetos con ese comment. */
    conComment(ruta: RutaRouterOS, comment: string): ObjetoRouterOS[] {
        return this.tabla(ruta).filter((o) => o.comment === comment)
    }

    /** Borra a mano (como una persona en Winbox). */
    borrarAMano(ruta: RutaRouterOS, predicado: (o: ObjetoRouterOS) => boolean): number {
        const tabla = this.tabla(ruta)
        const antes = tabla.length
        const quedan = tabla.filter((o) => !predicado(o))
        tabla.splice(0, tabla.length, ...quedan)
        return antes - quedan.length
    }

    /**
     * `Location` del 307 que daría el proxy de corte (`/ip proxy access action=redirect`) a un cliente con esa
     * IP de origen, o null si ninguna regla del puerto lo redirige. Como RouterOS 7.17+ (bug v1.19.0 del PM):
     * `action-data` se lee como `host[:puerto]/ruta` y se le antepone `http://`, así que un valor con esquema
     * sale roto (`https://portal/corte` → `http://https//portal/corte`). La primera regla que coincide gana
     * (`src-address` exacta, o sin `src-address`).
     */
    redireccionProxy(srcAddress: string, localPort = '3346'): string | null {
        const regla = this.tabla('/ip/proxy/access').find(
            (o) =>
                o.disabled !== 'true' &&
                (!o['local-port'] || o['local-port'] === localPort) &&
                (!o['src-address'] || o['src-address'] === srcAddress),
        )
        if (!regla || regla.action !== 'redirect') return null
        const datos = regla['action-data'] ?? ''
        // host hasta `:` o `/`; tras `:`, el puerto hasta `/`; el resto es la ruta (tal cual).
        const m = /^([^:/]*)(?::([^/]*))?(.*)$/.exec(datos)!
        return `http://${m[1]}${m[2] ? `:${m[2]}` : ''}${m[3]}`
    }

    /*
    | Sesiones PPP y recorrido de un paquete (bypass del portal de corte)
    | Modelo mínimo de lo que hace RouterOS 7 con una sesión PPP y con un paquete, para probar en qué cola
    | cae sin un router real. Lo que no modela, nunca coincide (el resultado es el peor caso para el bypass).
    */

    /** Interfaces PPP dinámicas en cada interface-list (lo que pone `interface-list` del perfil). */
    readonly #interfacesEnLista = new Map<string, Set<string>>()
    /** Lo que resuelve el DNS del router para las entradas por nombre de las address-lists. */
    readonly dnsRouter = new Map<string, string[]>()

    /**
     * Una sesión PPPoE que entra con un perfil (el `Mikrotik-Group` de RADIUS o el del secret): `/ppp/active`,
     * la entrada dinámica en su `address-list`, la interfaz `<pppoe-usuario>` en su `interface-list` y, si hay
     * `rate-limit` (de RADIUS o del perfil), la cola dinámica con `target=<pppoe-usuario>` en el lugar que
     * pide `insert-queue-before` del perfil (`first`, `bottom` o antes de esa cola). Sin valor, arriba de
     * todo (lo que se ve en los routers sin el ajuste).
     */
    conectarPpp(sesion: { usuario: string; perfil: string; address: string; rateLimit?: string }): string {
        const interfaz = `<pppoe-${sesion.usuario}>`
        const perfil = this.tabla('/ppp/profile').find((p) => p.name === sesion.perfil)
        const id = `*S${(this.#siguienteId++).toString(16).toUpperCase()}`
        this.lectura('/ppp/active').push({
            '.id': id,
            name: sesion.usuario,
            address: sesion.address,
            service: 'pppoe',
        })
        if (perfil?.['address-list']) {
            this.tabla('/ip/firewall/address-list').push({
                '.id': `${id}L`,
                list: perfil['address-list'],
                address: sesion.address,
                dynamic: 'true',
                disabled: 'false',
            })
        }
        if (perfil?.['interface-list']) {
            const set = this.#interfacesEnLista.get(perfil['interface-list']) ?? new Set<string>()
            set.add(interfaz)
            this.#interfacesEnLista.set(perfil['interface-list'], set)
        }
        const rate = sesion.rateLimit ?? perfil?.['rate-limit']
        if (rate) {
            const [subida, bajada] = rate.split(' ')[0]!.split('/')
            const cola: ObjetoRouterOS = {
                '.id': `${id}Q`,
                name: interfaz,
                target: interfaz,
                'max-limit': velocidad(`${subida}/${bajada ?? subida}`),
                dynamic: 'true',
                disabled: 'false',
                ...(perfil?.['parent-queue'] ? { parent: perfil['parent-queue'] } : {}),
            }
            const colas = this.tabla('/queue/simple')
            const antesDe = perfil?.['insert-queue-before'] ?? 'first'
            const indice =
                antesDe === 'bottom'
                    ? colas.length
                    : antesDe === 'first'
                      ? 0
                      : colas.findIndex((o) => o.name === antesDe)
            colas.splice(indice < 0 ? 0 : indice, 0, cola)
        }
        return interfaz
    }

    /** ¿`direccion` está en la address-list `list`? (IP, red o nombre que resuelve `dnsRouter`) */
    #enLista(ruta: '/ip/firewall/address-list' | '/ipv6/firewall/address-list', list: string, ip: string) {
        return this.tabla(ruta).some((o) => {
            if (o.list !== list || o.disabled === 'true') return false
            const a = o.address ?? ''
            if (!/[/:]/.test(a) && !isIPv4(a)) return (this.dnsRouter.get(a) ?? []).includes(ip)
            return contiene(a, ip)
        })
    }

    /**
     * Recorre un paquete por el mangle (cadena `paquete.cadena`, IPv4 o IPv6 según la IP) y después por las
     * colas simples en orden (gana la primera cuyo `target` coincide con el origen o el destino, con su
     * `packet-marks` si tiene) y por el queue tree (nodo con esa `packet-mark`). Coincidencias que modela el
     * mangle: cadena, `src/dst-address`, `src/dst-address-list`, `in/out-interface-list`, `protocol`,
     * `src/dst-port`, `connection-nat-state`; otra propiedad = no coincide. Acciones: `mark-packet` (con
     * `passthrough`), `accept` y `return` cortan.
     */
    recorrer(paquete: Paquete): {
        marca: string | null
        cola: ObjetoRouterOS | null
        arbol: ObjetoRouterOS | null
    } {
        const v6 = isIPv6(paquete.src)
        const mangle = this.tabla(v6 ? '/ipv6/firewall/mangle' : '/ip/firewall/mangle')
        const listas = v6 ? '/ipv6/firewall/address-list' : '/ip/firewall/address-list'
        const enInterfaz = (lista: string, interfaz: string | undefined) =>
            !!interfaz && (this.#interfacesEnLista.get(lista)?.has(interfaz) ?? false)
        const CONOCIDAS = new Set([
            '.id',
            'chain',
            'action',
            'comment',
            'disabled',
            'dynamic',
            'invalid',
            'passthrough',
            'new-packet-mark',
            'log',
            'log-prefix',
        ])
        let marca: string | null = null
        for (const r of mangle) {
            if (r.disabled === 'true' || r.chain !== paquete.cadena) continue
            let ok = true
            for (const [k, v] of Object.entries(r)) {
                if (CONOCIDAS.has(k) || v === undefined || v === '') continue
                const coincide =
                    k === 'src-address'
                        ? contiene(v, paquete.src)
                        : k === 'dst-address'
                          ? contiene(v, paquete.dst)
                          : k === 'src-address-list'
                            ? this.#enLista(listas, v, paquete.src)
                            : k === 'dst-address-list'
                              ? this.#enLista(listas, v, paquete.dst)
                              : k === 'in-interface-list'
                                ? enInterfaz(v, paquete.entrada)
                                : k === 'out-interface-list'
                                  ? enInterfaz(v, paquete.salida)
                                  : k === 'protocol'
                                    ? v === (paquete.protocolo ?? 'tcp')
                                    : k === 'dst-port'
                                      ? v === String(paquete.puertoDestino ?? '')
                                      : k === 'src-port'
                                        ? v === String(paquete.puertoOrigen ?? '')
                                        : k === 'connection-nat-state'
                                          ? v === 'dstnat'
                                              ? Boolean(paquete.dstnat)
                                              : v === '!dstnat' && !paquete.dstnat
                                          : false
                if (!coincide) {
                    ok = false
                    break
                }
            }
            if (!ok) continue
            if (r.action === 'accept' || r.action === 'return') break
            if (r.action === 'mark-packet') {
                marca = r['new-packet-mark'] ?? null
                if (r.passthrough === 'false') break
            }
        }
        const deTarget = (o: ObjetoRouterOS) =>
            (o.target ?? '').split(',').some((t) => {
                if (t.startsWith('<') || !/[./:]/.test(t)) {
                    return t === paquete.entrada || t === paquete.salida
                }
                return contiene(t, paquete.src) || contiene(t, paquete.dst)
            })
        const cola =
            this.tabla('/queue/simple').find((o) => {
                if (o.disabled === 'true' || !deTarget(o)) return false
                const marcas = (o['packet-marks'] ?? '').split(',').filter(Boolean)
                return marcas.length === 0 || (marca !== null && marcas.includes(marca))
            }) ?? null
        const arbol =
            marca === null
                ? null
                : (this.tabla('/queue/tree').find(
                      (o) => o.disabled !== 'true' && o['packet-mark'] === marca,
                  ) ?? null)
        return { marca, cola, arbol }
    }

    /** Escrituras recibidas (PUT, PATCH, DELETE). */
    get escrituras(): PeticionRecibida[] {
        return this.peticiones.filter((p) => p.metodo !== 'GET')
    }

    async #manejar(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const texto = await new Promise<string>((r) => {
            const partes: Buffer[] = []
            req.on('data', (c: Buffer) => partes.push(c))
            req.on('end', () => r(Buffer.concat(partes).toString('utf8')))
        })
        if (this.retrasoMs > 0) await new Promise((r) => setTimeout(r, this.retrasoMs))
        const url = new URL(req.url ?? '/', 'http://x')
        const metodo = req.method ?? 'GET'
        let cuerpo: Record<string, string> | null = null
        if (texto) {
            try {
                cuerpo = JSON.parse(texto) as Record<string, string>
            } catch {
                return this.#error(res, 400, 'Bad Request', 'invalid JSON')
            }
        }
        this.peticiones.push({ metodo, ruta: url.pathname + url.search, cuerpo })

        const esperado = `Basic ${Buffer.from(`${this.usuario}:${this.password}`).toString('base64')}`
        if (req.headers.authorization !== esperado) return this.#error(res, 401, 'Unauthorized')
        if (this.#averia) {
            if (this.#averia.escrituras <= 0) {
                return this.#error(res, this.#averia.status, 'Internal Server Error')
            }
            if (metodo !== 'GET') this.#averia.escrituras--
        }
        if (this.#fallos.restantes > 0) {
            this.#fallos.restantes--
            if (!this.#fallos.despues) return this.#error(res, this.#fallos.status, 'Internal Server Error')
            // Se ejecuta y se responde el error en lugar del resultado.
            const status = this.#fallos.status
            this.#ejecutar(metodo, url, cuerpo, {
                writeHead: () => ({ end: () => {} }),
                end: () => {},
            } as unknown as ServerResponse)
            return this.#error(res, status, 'Internal Server Error')
        }
        this.#ejecutar(metodo, url, cuerpo, res)
    }

    #ejecutar(metodo: string, url: URL, cuerpo: Record<string, string> | null, res: ServerResponse): void {
        if (!url.pathname.startsWith('/rest/')) return this.#error(res, 404, 'Not Found')
        const camino = url.pathname.slice('/rest'.length)

        if (camino === '/ip/dns' && metodo === 'GET') {
            return this.#json(res, 200, this.dns)
        }
        if (camino === '/system/device-mode' && metodo === 'GET') {
            if (!this.deviceMode) return this.#error(res, 400, 'Bad Request', 'no such command prefix')
            return this.#json(res, 200, this.deviceMode)
        }
        if (camino === '/ip/proxy' && metodo === 'GET') {
            return this.#json(res, 200, this.proxy)
        }
        if (camino === '/ip/proxy/set' && metodo === 'POST') {
            const nuevo = { ...this.proxy, ...normalizar('/ip/proxy/access', cuerpo ?? {}) }
            // Más estricto que lo comprobado en RouterOS: no se quita un puerto que usa una regla de
            // `/ip proxy access`. Así ninguna prueba pasa con un orden que dependa de que el equipo lo acepte.
            const puertos = puertosDe(nuevo.port)
            const enUso = this.tabla('/ip/proxy/access').find(
                (o) => o['local-port'] && !puertos.includes(o['local-port']),
            )
            if (enUso) return this.#error(res, 400, 'Bad Request', 'failure: invalid local port')
            this.proxy = nuevo
            return this.#json(res, 200, [])
        }
        // `/execute` (solo el `connection remove` que manda ArgosIsp al suspender): quita de
        // `conexiones` las que coinciden con cada `src-address~"^<ip>:"` / `dst-address~"^<ip>:"`.
        if (camino === '/execute' && metodo === 'POST') {
            const script = cuerpo?.script ?? ''
            const prefijos = [...script.matchAll(/-address~"\^([^"]+):"/g)].map((m) =>
                m[1]!.replaceAll('\\', ''),
            )
            this.conexiones = this.conexiones.filter(
                (c) =>
                    !prefijos.some(
                        (p) => c['src-address'].startsWith(`${p}:`) || c['dst-address'].startsWith(`${p}:`),
                    ),
            )
            return this.#json(res, 200, { ret: '' })
        }
        if (camino === '/system/resource' && metodo === 'GET') {
            return this.#json(res, 200, {
                'board-name': 'falso',
                version: this.version,
                uptime: '1d',
                'cpu-load': '3',
            })
        }
        // Identidad del equipo (`identificar`): un CHR no trae `serial-number` en `/system/routerboard`.
        if (camino === '/system/routerboard' && metodo === 'GET') {
            return this.#json(
                res,
                200,
                this.serial
                    ? { routerboard: 'true', 'serial-number': this.serial }
                    : { routerboard: 'false' },
            )
        }
        if (camino === '/system/license' && metodo === 'GET') {
            return this.#json(
                res,
                200,
                this.softwareId ? { 'software-id': this.softwareId, level: 'p1' } : {},
            )
        }
        // Diagnóstico: `/tool/fetch` (`url`, `output=none`) y `/ping` (`address`, `count`).
        if ((camino === '/tool/fetch' || camino === '/ping') && metodo === 'POST') {
            const destino = camino === '/ping' ? (cuerpo?.address ?? '') : hostDeUrl(cuerpo?.url ?? '')
            const llega = this.alcanzables === null || this.alcanzables.has(destino)
            if (camino === '/ping') {
                const n = Number(cuerpo?.count ?? 3)
                return this.#json(
                    res,
                    200,
                    Array.from({ length: n }, (_, i) => ({
                        seq: String(i),
                        host: destino,
                        ...(llega ? { time: '1ms', ttl: '64' } : { status: 'timeout' }),
                        sent: String(i + 1),
                        received: String(llega ? i + 1 : 0),
                    })),
                )
            }
            if (!llega) {
                return this.#error(res, 400, 'Bad Request', `failure: connection timeout (${destino})`)
            }
            const status =
                camino === '/tool/fetch' ? this.respuestasFetch.get(hostPuerto(cuerpo?.url ?? '')) : undefined
            if (status) {
                return this.#error(res, 400, 'Bad Request', `failure: Status ${status}`)
            }
            if (cuerpo?.output === 'user') {
                const datos = this.eco
                    ? this.eco(cuerpo['src-address'], cuerpo.url ?? '')
                    : JSON.stringify({ ip: cuerpo['src-address'] ?? null })
                return this.#json(res, 200, [
                    { status: 'finished', downloaded: '1', total: '1', duration: '1s', data: datos },
                ])
            }
            return this.#json(res, 200, [{ status: 'finished', downloaded: '1', total: '1', duration: '1s' }])
        }

        // `/ppp active remove`: el único borrado en un menú de solo lectura (PPPoE sin RADIUS).
        if (metodo === 'DELETE' && camino.startsWith('/ppp/active/')) {
            const activas = this.lectura('/ppp/active')
            const indice = activas.findIndex((o) => o['.id'] === decodeURIComponent(camino.slice(12)))
            if (indice < 0) return this.#error(res, 404, 'Not Found', 'no such item')
            activas.splice(indice, 1)
            res.writeHead(204).end()
            return
        }
        const soloLectura = RUTAS_LECTURA.find((r) => camino === r)
        if (soloLectura && metodo === 'GET') {
            const filtros = [...url.searchParams.entries()]
            return this.#json(
                res,
                200,
                this.lectura(soloLectura).filter((o) => filtros.every(([k, v]) => o[k] === v)),
            )
        }
        const ruta = RUTAS.find((r) => camino === r || camino.startsWith(`${r}/`))
        if (!ruta) return this.#error(res, 400, 'Bad Request', 'no such command prefix')
        if (metodo === 'POST' && camino === `${ruta}/move`) {
            if (!ORDENADOS.has(ruta)) return this.#error(res, 400, 'Bad Request', 'no such command')
            const tabla = this.tabla(ruta)
            const origen = tabla.findIndex((o) => o['.id'] === cuerpo?.numbers)
            if (origen < 0) return this.#error(res, 400, 'Bad Request', 'no such item')
            const [objeto] = tabla.splice(origen, 1)
            const destino = tabla.findIndex((o) => o['.id'] === cuerpo?.destination)
            // Sin destino (o inexistente) va al final, como RouterOS.
            if (destino < 0) tabla.push(objeto!)
            else tabla.splice(destino, 0, objeto!)
            return this.#json(res, 200, [])
        }
        if (metodo === 'POST' && camino === `${ruta}/unset`) {
            const objeto = this.tabla(ruta).find((o) => o['.id'] === cuerpo?.numbers)
            if (!objeto) return this.#error(res, 400, 'Bad Request', 'no such item')
            const nombre = cuerpo?.['value-name'] ?? ''
            if (nombre === '' || nombre === 'name' || nombre === '.id') {
                return this.#error(res, 400, 'Bad Request', 'failure: can not unset')
            }
            delete objeto[nombre]
            return this.#json(res, 200, [])
        }
        const id = camino.length > ruta.length ? decodeURIComponent(camino.slice(ruta.length + 1)) : null
        const tabla = this.tabla(ruta)
        const indice = id === null ? -1 : tabla.findIndex((o) => o['.id'] === id)
        if (id !== null && indice < 0) return this.#error(res, 404, 'Not Found', 'no such item')
        const rechazo = this.rechazos.get(ruta)
        if (rechazo && (metodo === 'PUT' || metodo === 'PATCH')) {
            return this.#error(res, 400, 'Bad Request', rechazo)
        }

        // RouterOS 7 rechaza una cola simple con más de 128 elementos en `target` (visto en un router real).
        if (
            (metodo === 'PUT' || metodo === 'PATCH') &&
            ruta === '/queue/simple' &&
            cuerpo?.target !== undefined
        ) {
            if (elementosTarget(String(cuerpo.target)).length > MAX_ELEMENTOS_TARGET) {
                return this.#error(
                    res,
                    400,
                    'Bad Request',
                    `value of target should have no more than ${MAX_ELEMENTOS_TARGET} elements`,
                )
            }
        }

        if (metodo === 'GET') {
            const ver = (o: ObjetoRouterOS): ObjetoRouterOS => {
                if (ruta !== '/ppp/secret' || !this.ocultarPassword) return o
                const resto: ObjetoRouterOS = { ...o }
                delete resto.password
                return resto
            }
            if (id !== null) return this.#json(res, 200, ver(tabla[indice]!))
            const filtros = [...url.searchParams.entries()]
            return this.#json(res, 200, tabla.filter((o) => filtros.every(([k, v]) => o[k] === v)).map(ver))
        }
        if (metodo === 'DELETE' && id !== null) {
            const enUso = this.#enUso(ruta, tabla[indice]!)
            if (enUso) return this.#error(res, 400, 'Bad Request', enUso)
            tabla.splice(indice, 1)
            res.writeHead(204).end()
            return
        }
        if (metodo === 'PUT' && id === null) {
            const props = normalizar(ruta, cuerpo ?? {})
            const falta = ESQUEMA[ruta].requeridas.find((k) => !props[k])
            if (falta) return this.#error(res, 400, 'Bad Request', `failure: ${falta} not specified`)
            const conflicto = this.#conflicto(ruta, props, null) ?? this.#referencias(ruta, props)
            if (conflicto) return this.#error(res, 400, 'Bad Request', conflicto)
            const objeto: ObjetoRouterOS = {
                '.id': `*${(this.#siguienteId++).toString(16).toUpperCase()}`,
                ...VALORES_POR_DEFECTO[ruta],
                disabled: 'false',
                dynamic: 'false',
                invalid: 'false',
                ...props,
            }
            tabla.push(objeto)
            return this.#json(res, 201, objeto)
        }
        if (metodo === 'PATCH' && id !== null) {
            const props = normalizar(ruta, cuerpo ?? {})
            const actual = tabla[indice]!
            const conflicto =
                this.#conflicto(ruta, { ...actual, ...props } as Record<string, string>, id) ??
                this.#referencias(ruta, props)
            if (conflicto) return this.#error(res, 400, 'Bad Request', conflicto)
            Object.assign(actual, props)
            return this.#json(res, 200, actual)
        }
        return this.#error(res, 400, 'Bad Request', 'no such command')
    }

    /**
     * Referencias que RouterOS valida al escribir: `parent` de una cola simple, `parent-queue` de un
     * perfil PPP, `parent` y `queue` de un queue tree (`input value is wrong` / `no such item`).
     */
    #referencias(ruta: RutaRouterOS, props: Record<string, string>): string | null {
        const existe = (menu: RutaRouterOS, nombre: string) => this.tabla(menu).some((o) => o.name === nombre)
        if (ruta === '/queue/simple' && props.parent && props.parent !== 'none') {
            if (!existe('/queue/simple', props.parent)) return `input does not match any value of parent`
        }
        const tipoExiste = (nombre: string) => TIPOS_DE_FABRICA.has(nombre) || existe('/queue/type', nombre)
        if (ruta === '/queue/simple' && props.queue) {
            if (!props.queue.split('/').every(tipoExiste)) return `input does not match any value of queue`
        }
        if (ruta === '/ppp/profile' && props['queue-type'] && !tipoExiste(props['queue-type'])) {
            return `input does not match any value of queue-type`
        }
        if (ruta.includes('/firewall/') && !ruta.endsWith('/address-list')) {
            for (const campo of ['in-interface-list', 'out-interface-list']) {
                const lista = props[campo]
                if (lista && !LISTAS_DE_FABRICA.has(lista) && !existe('/interface/list', lista)) {
                    return `input does not match any value of ${campo}`
                }
            }
        }
        // `insert-queue-before` de un perfil PPP: `first`, `bottom` o el nombre de una cola simple.
        const antesDe = props['insert-queue-before']
        if (ruta === '/ppp/profile' && antesDe && antesDe !== 'first' && antesDe !== 'bottom') {
            if (!existe('/queue/simple', antesDe)) {
                return `input does not match any value of insert-queue-before`
            }
        }
        if (
            ruta === '/queue/type' &&
            props.kind &&
            !['pcq', 'sfq', 'fq-codel', 'cake', 'red', 'pfifo', 'bfifo', 'mq-pfifo', 'none'].includes(
                props.kind,
            )
        ) {
            return `input does not match any value of kind`
        }
        if (
            ruta === '/queue/type' &&
            (props.kind === 'cake' || props.kind === 'fq-codel') &&
            !this.version.startsWith('7')
        ) {
            return `input does not match any value of kind`
        }
        // Como RouterOS (bug v1.16.0 del PM): el `local-port` de `/ip proxy access` tiene que estar en
        // `/ip proxy port`, aunque el proxy esté apagado. Y con el device-mode sin proxy (v1.17.0), nunca.
        if (
            ruta === '/ip/proxy/access' &&
            props['local-port'] &&
            (!puertosDe(this.proxy.port).includes(props['local-port']) || this.deviceMode?.proxy === 'false')
        ) {
            return 'failure: invalid local port'
        }
        if (ruta === '/ppp/secret' && props.profile && !existe('/ppp/profile', props.profile)) {
            return `input does not match any value of profile`
        }
        if (ruta === '/ppp/profile' && props['parent-queue'] && props['parent-queue'] !== 'none') {
            if (!existe('/queue/simple', props['parent-queue'])) {
                return `input does not match any value of parent-queue`
            }
        }
        if (ruta === '/queue/tree') {
            if (props.parent && props.parent !== 'global' && !existe('/queue/tree', props.parent)) {
                return `input does not match any value of parent`
            }
            if (props.queue && !TIPOS_DE_FABRICA.has(props.queue) && !existe('/queue/type', props.queue)) {
                return `input does not match any value of queue`
            }
        }
        return null
    }

    /**
     * El falso es más estricto que RouterOS al borrar: una cola padre con hijas (simples, perfiles PPP o
     * nodos del árbol) o un tipo de cola en uso no se puede borrar. Así una prueba detecta un orden de
     * borrado que dejaría hijas colgando.
     */
    #enUso(ruta: RutaRouterOS, objeto: ObjetoRouterOS): string | null {
        const nombre = objeto.name
        if (!nombre) return null
        if (ruta === '/queue/simple') {
            if (this.tabla('/queue/simple').some((o) => o.parent === nombre)) return 'queue has children'
            if (
                this.tabla('/ppp/profile').some(
                    (o) => o['parent-queue'] === nombre || o['insert-queue-before'] === nombre,
                )
            ) {
                return 'queue is used by ppp profile'
            }
        }
        if (ruta === '/ppp/profile' && this.tabla('/ppp/secret').some((o) => o.profile === nombre)) {
            return 'profile is used by ppp secret'
        }
        if (ruta === '/queue/tree' && this.tabla('/queue/tree').some((o) => o.parent === nombre)) {
            return 'queue has children'
        }
        const enUsoTipo =
            this.tabla('/queue/tree').some((o) => o.queue === nombre) ||
            this.tabla('/queue/simple').some((o) => (o.queue ?? '').split('/').includes(nombre)) ||
            this.tabla('/ppp/profile').some((o) => o['queue-type'] === nombre)
        if (ruta === '/queue/type' && enUsoTipo) {
            return 'can not remove type that is in use'
        }
        return null
    }

    #conflicto(ruta: RutaRouterOS, props: Record<string, string>, id: string | null): string | null {
        for (const claves of ESQUEMA[ruta].unicas) {
            if (claves.some((k) => props[k] === undefined)) continue
            const repetido = this.tabla(ruta).some(
                (o) => o['.id'] !== id && claves.every((k) => o[k] === props[k]),
            )
            if (repetido) {
                return claves.length === 1 && claves[0] === 'name'
                    ? 'failure: already have such name'
                    : 'failure: already have such entry'
            }
        }
        return null
    }

    #json(res: ServerResponse, status: number, cuerpo: unknown): void {
        const json = JSON.stringify(cuerpo)
        res.writeHead(status, {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(json),
        })
        res.end(json)
    }

    #error(res: ServerResponse, status: number, message: string, detail?: string): void {
        this.#json(res, status, { error: status, message, ...(detail ? { detail } : {}) })
    }
}
