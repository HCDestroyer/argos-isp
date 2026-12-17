import db from '@adonisjs/lucid/services/db'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { Problema } from '#shared/errores'
import { sqlHostGatewayEfectivo } from '#network/red_acceso/local_address'

/**
 * Inventario de la red de acceso leído del router (`contratos/red-acceso.md` §4 y §6). Lo lee A2
 * (`leerInventarioAcceso` en `#network/routeros/inventario_acceso`); A1 lo compara con lo
 * registrado (descubrir) y lo usa para adoptar. Nunca escribe en el router.
 */

export interface InterfazRouterOS {
    nombre: string
    /** `type` de RouterOS: `ether`, `vlan`, `bridge`, `sfp`… */
    tipo: string
    deshabilitada: boolean
}

export interface VlanRouterOS {
    ros_id: string
    nombre: string
    interfaz_padre: string
    vlan_id: number
    mtu: number | null
    deshabilitada: boolean
    comment: string | null
}

export interface ServidorRouterOS {
    ros_id: string
    /** `service-name` */
    service_name: string
    interfaz: string
    /** `default-profile` */
    perfil: string
    max_mtu: number | null
    max_mru: number | null
    mrru: number | null
    autenticacion: string[]
    keepalive_timeout: number | null
    una_sesion_por_host: boolean
    max_sesiones: number | null
    deshabilitado: boolean
    comment: string | null
}

export interface PerfilRouterOS {
    ros_id: string
    nombre: string
    local_address: string | null
    remote_address: string | null
    comment: string | null
}

export interface PoolIpv4RouterOS {
    ros_id: string
    nombre: string
    rangos: string
}

export interface PoolIpv6RouterOS {
    ros_id: string
    nombre: string
    prefijo: string
    tamano_prefijo: number
}

/** Dirección IPv4 estática del router (`/ip/address`, sin las dinámicas de las sesiones). */
export interface DireccionIpv4RouterOS {
    ros_id: string
    /** `address` tal como la tiene RouterOS: IP del router con su máscara, p. ej. `10.20.0.1/24` */
    direccion: string
    /** `network`: base de la red, p. ej. `10.20.0.0` */
    red: string | null
    /** `interface`: la VLAN o interfaz donde está */
    interfaz: string
    deshabilitada: boolean
    comment: string | null
}

export interface InventarioRedAcceso {
    interfaces: InterfazRouterOS[]
    vlans: VlanRouterOS[]
    servidores_pppoe: ServidorRouterOS[]
    perfiles: PerfilRouterOS[]
    pools_ipv4: PoolIpv4RouterOS[]
    pools_ipv6: PoolIpv6RouterOS[]
    direcciones_ipv4: DireccionIpv4RouterOS[]
}

export type LectorInventario = (routerId: number, requestId: string) => Promise<InventarioRedAcceso>

/*
|--------------------------------------------------------------------------
| Tomar control de lo adoptado (`contratos/red-acceso.md` §4.1)
|--------------------------------------------------------------------------
*/

export interface PropiedadCambiada {
    propiedad: string
    /** valor que tiene hoy el router (null = no la tiene) */
    actual: string | null
    /** valor que escribirá Argos */
    deseado: string | null
}

export interface CambioTomarControl {
    /** menú de RouterOS: `/interface/vlan`, `/interface/pppoe-server/server`, `/ppp/profile` */
    ruta: string
    /** `.id` del objeto en el router (null si se crea, p. ej. el perfil `argosisp-pppoe-<id>`) */
    ros_id: string | null
    nombre: string
    accion: 'crear' | 'actualizar'
    propiedades: PropiedadCambiada[]
}

/** Lo que calcula A2 leyendo el router: qué cambiaría si Argos administra el objeto. */
export interface DiffTomarControl {
    /** sha256 de lo leído del router; si cambia entre la vista previa y la acción → 409 `router_cambio` */
    huella: string
    cambios: CambioTomarControl[]
    /** sesiones PPPoE abiertas en ese servidor (0 en una VLAN); un cambio de perfil no las corta */
    sesiones: number
    advertencias: string[]
}

export interface ObjetoTomarControl {
    router_id: number
    entidad: 'vlan' | 'servidor_pppoe'
    id: number
    ros_id: string | null
}

export type DiffTomarControlFn = (objeto: ObjetoTomarControl, requestId: string) => Promise<DiffTomarControl>

let lector: LectorInventario | null = null
let diffTomarControl: DiffTomarControlFn | null = null

/** Para pruebas (o un arranque que quiera otro lector): reemplaza el de A2. `null` lo quita. */
export function registrarLectorInventario(nuevo: LectorInventario | null): void {
    lector = nuevo
}

/** Para pruebas: reemplaza `vistaPreviaTomarControl` de A2. `null` lo quita. */
export function registrarDiffTomarControl(nuevo: DiffTomarControlFn | null): void {
    diffTomarControl = nuevo
}

class LecturaNoDisponible extends Problema {
    constructor() {
        super(
            501,
            'descubrir_no_disponible',
            'Lectura del router no disponible',
            'Este servidor todavía no sabe leer la red de acceso del router (falta el lector de RouterOS)',
        )
    }
}

interface ModuloA2 {
    leerInventarioAcceso?: LectorInventario
    vistaPreviaTomarControl?: DiffTomarControlFn
}

/** El módulo de A2 (`#network/routeros/inventario_acceso`) por import dinámico; {} si aún no existe. */
async function moduloA2(): Promise<ModuloA2> {
    try {
        const ruta = '#network/routeros/inventario_acceso'
        return (await import(ruta)) as ModuloA2
    } catch (error) {
        // Solo si falta el módulo de A2 en sí: «Cannot find module '…/inventario_acceso…' imported
        // from …». Si falta algo que él importa, el mensaje termina en «imported from
        // …/inventario_acceso.js» y no es un 501: es un error del despliegue y se propaga (500).
        const mensaje = mensajeErrorSeguro(error)
        const falta = /Cannot find (module|package) '[^']*inventario_acceso[^']*'/.test(mensaje)
        if (!falta) throw error
        return {}
    }
}

/** Inventario del router (A2); 501 `descubrir_no_disponible` mientras no exista el lector. */
export async function leerInventario(routerId: number, requestId: string): Promise<InventarioRedAcceso> {
    const a2 = lector ? null : await moduloA2()
    const fn = lector ?? a2?.leerInventarioAcceso
    if (typeof fn !== 'function') throw new LecturaNoDisponible()
    return fn(routerId, requestId)
}

/** Diff de tomar control (A2); 501 `descubrir_no_disponible` mientras no exista. */
export async function calcularDiffTomarControl(
    objeto: ObjetoTomarControl,
    requestId: string,
): Promise<DiffTomarControl> {
    const a2 = diffTomarControl ? null : await moduloA2()
    const fn = diffTomarControl ?? a2?.vistaPreviaTomarControl
    if (typeof fn !== 'function') throw new LecturaNoDisponible()
    return fn(objeto, requestId)
}

/*
|--------------------------------------------------------------------------
| Descubrir: inventario + lo que Argos ya tiene
|--------------------------------------------------------------------------
*/

export interface Diferencia {
    campo: string
    argos: unknown
    router: unknown
}

export interface MarcaArgos {
    estado: 'nuevo' | 'adoptado' | 'administrado'
    id: number | null
    diferencias: Diferencia[]
}

export interface DescubrimientoRedAcceso {
    router_id: number
    leido_en: string
    interfaces: InterfazRouterOS[]
    /** `direcciones_ipv4`: las IPv4 (con máscara) que el router tiene en esa VLAN */
    vlans: Array<VlanRouterOS & { argos: MarcaArgos; direcciones_ipv4: string[] }>
    servidores_pppoe: Array<
        ServidorRouterOS & {
            argos: MarcaArgos
            red_ipv4_sugerida_id: number | null
            /** de dónde salió la sugerencia: el `local-address` del perfil o la IP de su interfaz */
            red_ipv4_sugerida_origen: 'perfil' | 'interfaz' | null
            /** primera IPv4 (con máscara) que el router tiene en la interfaz del servidor */
            direccion_interfaz: string | null
        }
    >
    perfiles: PerfilRouterOS[]
    pools_ipv4: PoolIpv4RouterOS[]
    pools_ipv6: PoolIpv6RouterOS[]
    direcciones_ipv4: DireccionIpv4RouterOS[]
    sin_router: Array<{ entidad: 'vlan' | 'servidor_pppoe'; id: number; nombre: string }>
}

interface FilaVlanArgos {
    id: number
    nombre: string
    interfaz_padre: string
    vlan_id: number
    mtu: number | null
    estado: 'administrado' | 'adoptado'
    ros_id: string | null
}

interface FilaServidorArgos {
    id: number
    nombre: string
    interfaz: string
    service_name: string
    max_mtu: number
    max_mru: number
    estado: 'administrado' | 'adoptado'
    ros_id: string | null
}

interface RedArgos {
    id: number
    gateway: string
    cidr: string
}

const ipANumero = (ip: string): number | null => {
    const partes = ip.split('.')
    if (partes.length !== 4) return null
    let n = 0
    for (const p of partes) {
        const v = Number(p)
        if (!/^\d{1,3}$/.test(p) || v > 255) return null
        n = n * 256 + v
    }
    return n
}

/** ¿`ip` está dentro de `cidr` (`a.b.c.d/n`)? */
function dentroDe(ip: string, cidr: string): boolean {
    const [base, largo] = cidr.split('/')
    const a = ipANumero(ip)
    const b = ipANumero(base ?? '')
    const n = Number(largo)
    if (a === null || b === null || !Number.isInteger(n) || n < 0 || n > 32) return false
    const bloque = 2 ** (32 - n)
    return Math.floor(a / bloque) === Math.floor(b / bloque)
}

/** IP sin máscara (`10.0.0.1/24` → `10.0.0.1`). */
const host = (direccion: string) => direccion.split('/')[0] ?? direccion

/**
 * Red de Argos para una IP del router: la que la tiene de gateway (efectivo) y, si ninguna, la que
 * la contiene.
 */
function redDeIp(redes: RedArgos[], ip: string | null): number | null {
    if (!ip) return null
    const red = redes.find((r) => r.gateway === ip) ?? redes.find((r) => dentroDe(ip, r.cidr))
    return red ? Number(red.id) : null
}

function diferencias(pares: Array<[string, unknown, unknown]>): Diferencia[] {
    return pares
        .filter(([, a, r]) => r !== null && r !== undefined && String(a ?? '') !== String(r))
        .map(([campo, argos, router]) => ({ campo, argos, router }))
}

/**
 * Empareja cada objeto del router con su fila de Argos: por `ros_id`, luego por el comment de
 * Argos (`argosisp:vlan:<id>` / `argosisp:pppoe:<id>`), luego por interfaz.
 */
export async function descubrirRedAcceso(
    routerId: number,
    requestId: string,
): Promise<DescubrimientoRedAcceso> {
    const inventario = await leerInventario(routerId, requestId)
    const vlansArgos = (await db
        .from('network.vlans')
        .where('router_id', routerId)
        .select('id', 'nombre', 'interfaz_padre', 'vlan_id', 'mtu', 'estado', 'ros_id')) as FilaVlanArgos[]
    const servidoresArgos = (await db
        .from('network.servidores_pppoe')
        .where('router_id', routerId)
        .select(
            'id',
            'nombre',
            'interfaz',
            'service_name',
            'max_mtu',
            'max_mru',
            'estado',
            'ros_id',
        )) as FilaServidorArgos[]
    const redes = (await db
        .from('network.redes_ipv4 as r')
        .where('r.router_id', routerId)
        .orderBy('r.id')
        .select(
            'r.id',
            db.raw(`${sqlHostGatewayEfectivo('r')} AS gateway`),
            db.raw('r.cidr::text AS cidr'),
        )) as RedArgos[]
    const direcciones = inventario.direcciones_ipv4.filter((d) => !d.deshabilitada)
    const direccionesDe = (interfaz: string) =>
        direcciones.filter((d) => d.interfaz.toLowerCase() === interfaz.toLowerCase()).map((d) => d.direccion)

    const vistasV = new Set<number>()
    const vlans = inventario.vlans.map((v) => {
        const fila =
            vlansArgos.find((a) => a.ros_id && a.ros_id === v.ros_id) ??
            vlansArgos.find((a) => v.comment === `argosisp:vlan:${a.id}`) ??
            vlansArgos.find((a) => a.interfaz_padre === v.interfaz_padre && Number(a.vlan_id) === v.vlan_id)
        if (fila) vistasV.add(Number(fila.id))
        return {
            ...v,
            direcciones_ipv4: direccionesDe(v.nombre),
            argos: fila
                ? {
                      estado: fila.estado,
                      id: Number(fila.id),
                      diferencias: diferencias([
                          ['nombre', fila.nombre, v.nombre],
                          ['interfaz_padre', fila.interfaz_padre, v.interfaz_padre],
                          ['vlan_id', fila.vlan_id, v.vlan_id],
                          ['mtu', fila.mtu, fila.mtu === null ? null : v.mtu],
                      ]),
                  }
                : { estado: 'nuevo' as const, id: null, diferencias: [] },
        }
    })

    const vistasS = new Set<number>()
    const servidores = inventario.servidores_pppoe.map((s) => {
        const fila =
            servidoresArgos.find((a) => a.ros_id && a.ros_id === s.ros_id) ??
            servidoresArgos.find((a) => s.comment === `argosisp:pppoe:${a.id}`) ??
            servidoresArgos.find((a) => a.interfaz.toLowerCase() === s.interfaz.toLowerCase())
        if (fila) vistasS.add(Number(fila.id))
        // Red sugerida: la del `local-address` de su perfil (el gateway que ven los clientes) y, si
        // el perfil no lo tiene o no es de ninguna red de Argos, la de la IPv4 de su interfaz.
        const perfil = inventario.perfiles.find((p) => p.nombre === s.perfil)
        const direccionInterfaz = direccionesDe(s.interfaz)[0] ?? null
        const porPerfil = redDeIp(redes, perfil?.local_address ?? null)
        const porInterfaz =
            porPerfil === null ? redDeIp(redes, direccionInterfaz && host(direccionInterfaz)) : null
        return {
            ...s,
            red_ipv4_sugerida_id: porPerfil ?? porInterfaz,
            red_ipv4_sugerida_origen:
                porPerfil !== null
                    ? ('perfil' as const)
                    : porInterfaz !== null
                      ? ('interfaz' as const)
                      : null,
            direccion_interfaz: direccionInterfaz,
            argos: fila
                ? {
                      estado: fila.estado,
                      id: Number(fila.id),
                      diferencias: diferencias([
                          ['interfaz', fila.interfaz, s.interfaz],
                          ['service_name', fila.service_name, s.service_name],
                          ['max_mtu', fila.max_mtu, s.max_mtu],
                          ['max_mru', fila.max_mru, s.max_mru],
                      ]),
                  }
                : { estado: 'nuevo' as const, id: null, diferencias: [] },
        }
    })

    return {
        router_id: routerId,
        leido_en: new Date().toISOString(),
        interfaces: inventario.interfaces,
        vlans,
        servidores_pppoe: servidores,
        perfiles: inventario.perfiles,
        pools_ipv4: inventario.pools_ipv4,
        pools_ipv6: inventario.pools_ipv6,
        direcciones_ipv4: inventario.direcciones_ipv4,
        sin_router: [
            ...vlansArgos
                .filter((a) => !vistasV.has(Number(a.id)))
                .map((a) => ({ entidad: 'vlan' as const, id: Number(a.id), nombre: a.nombre })),
            ...servidoresArgos
                .filter((a) => !vistasS.has(Number(a.id)))
                .map((a) => ({ entidad: 'servidor_pppoe' as const, id: Number(a.id), nombre: a.nombre })),
        ],
    }
}
