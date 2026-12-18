import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import { z } from 'zod'

/**
 * Equipos en casa del cliente (tableros `Pend1203EquiposCliente` y su versión de teléfono, pendientes
 * de aprobación, 4 dic 2026; `contratos/equipos-olt-acs.md` §10.15): nombres por rol, la línea del
 * comodato, el enlace de gestión y los esquemas espejo de los validadores de A6.
 */
type Equipo = Schema<'EquipoCliente'>
type Rol = Equipo['rol']
/** Los roles que se agregan a mano: el `decodificador` lo reporta Nodo (N-A5) y no pasa por el formulario. */
type RolManual = Exclude<Rol, 'decodificador'>
type Comodato = Schema<'EquipoServicio'>

/** Orden en la tarjeta: en un inalámbrico la antena y el router; en fibra la ONU y el router propio. */
export const ROLES_EQUIPO_CLIENTE: RolManual[] = ['antena_cliente', 'onu', 'router_cliente']

/** Posición del rol en la tarjeta (los que no se anotan a mano, al final). */
export function ordenRolEquipo(rol: Rol): number {
    const i = ROLES_EQUIPO_CLIENTE.findIndex(r => r === rol)
    return i === -1 ? ROLES_EQUIPO_CLIENTE.length : i
}

/** Un equipo que se anota a mano. Los decodificadores van en el bloque de TV del servicio, no aquí. */
export function esEquipoManual<T extends Pick<Equipo, 'rol'>>(e: T): e is T & { rol: RolManual } {
    return e.rol !== 'decodificador'
}

export function nombreRolEquipo(rol: Rol, tecnologia: 'inalambrico' | 'fibra' = 'inalambrico'): string {
    switch (rol) {
        case 'antena_cliente':
            return 'Antena del cliente'
        case 'onu':
            return 'ONU'
        case 'decodificador':
            return 'Decodificador'
        default:
            return tecnologia === 'fibra' ? 'Router propio del cliente' : 'Router del cliente'
    }
}

export function iconoRolEquipo(rol: Rol): string {
    return rol === 'antena_cliente' ? 'i-lucide-radio-tower' : rol === 'onu' ? 'i-lucide-router' : rol === 'decodificador' ? 'i-lucide-tv' : 'i-lucide-wifi'
}

/** Los roles que faltan por agregar en el servicio (uno por rol). */
export function rolesLibres(equipos: Pick<Equipo, 'rol'>[]): RolManual[] {
    return ROLES_EQUIPO_CLIENTE.filter(r => !equipos.some(e => e.rol === r))
}

/** «Ubiquiti LiteBeam 5AC Gen2» o «Sin marca ni modelo». */
export function modeloEquipoCliente(e: Pick<Equipo, 'marca' | 'modelo'>): string {
    return [e.marca, e.modelo].filter(Boolean).join(' ') || 'Sin marca ni modelo'
}

/** La línea del comodato: la unidad del inventario ligada al equipo, o «Del cliente · sin comodato». */
export function comodatoEquipoCliente(e: Pick<Equipo, 'unidad_id'>, comodatos: Comodato[] | null): { label: string, color: BadgeProps['color'], icon: string } {
    const unidad = e.unidad_id === null ? null : comodatos?.find(c => c.id === e.unidad_id) ?? null
    if (!unidad) {
        return e.unidad_id === null
            ? { label: 'Del cliente · sin comodato', color: 'neutral', icon: 'i-lucide-package' }
            : { label: 'En comodato', color: 'success', icon: 'i-lucide-package-check' }
    }
    const desde = unidad.fecha_asignacion ? ` · desde ${formatearFecha(unidad.fecha_asignacion)}` : ''
    return unidad.estado === 'por_recuperar'
        ? { label: `Por recuperar${desde}`, color: 'warning', icon: 'i-lucide-package-x' }
        : { label: `En comodato${desde}`, color: 'success', icon: 'i-lucide-package-check' }
}

/** «Abrir»: la página de gestión del equipo (https con el puerto 443 o 8443). */
export function urlGestion(ip: string | null, puerto: number | null): string | null {
    if (!ip) {
        return null
    }
    const seguro = puerto === 443 || puerto === 8443
    const conPuerto = puerto && puerto !== 80 && puerto !== 443 ? `:${puerto}` : ''
    return `${seguro ? 'https' : 'http'}://${ip}${conPuerto}`
}

/** «192.168.1.20:8080» o la IP sola con el puerto web habitual. */
export function textoGestion(ip: string | null, puerto: number | null): string {
    if (!ip) {
        return '—'
    }
    return puerto && puerto !== 80 && puerto !== 443 ? `${ip}:${puerto}` : ip
}

const MAC = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/
const texto = (maximo: number) => z.string().trim().max(maximo, `Hasta ${maximo} caracteres`)

/** Espejo del validador de `POST/PUT …/equipos-cliente` (A6). Vacío = null. */
export const esquemaEquipoCliente = z.object({
    rol: z.enum(['antena_cliente', 'router_cliente', 'onu']),
    marca: texto(80),
    modelo: texto(80),
    serie: texto(64),
    mac: z.string().trim().refine(v => v === '' || MAC.test(v), 'Una MAC: AA:BB:CC:DD:EE:FF'),
    ip_gestion: texto(255),
    puerto: z.string().trim().refine(v => v === '' || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 65535), 'De 1 a 65535'),
    usuario: texto(64),
    unidad_id: z.number().int().nullable(),
})
export type EntradaEquipoCliente = z.input<typeof esquemaEquipoCliente>
export type SalidaEquipoCliente = z.output<typeof esquemaEquipoCliente>

export function estadoEquipoCliente(e: Equipo | null, rol: RolManual): EntradaEquipoCliente {
    return {
        rol: e && esEquipoManual(e) ? e.rol : rol,
        marca: e?.marca ?? '',
        modelo: e?.modelo ?? '',
        serie: e?.serie ?? '',
        mac: e?.mac ?? '',
        ip_gestion: e?.ip_gestion ?? '',
        puerto: e?.puerto === null || e?.puerto === undefined ? '' : String(e.puerto),
        usuario: e?.usuario ?? '',
        unidad_id: e?.unidad_id ?? null,
    }
}

function nulo(v: string): string | null {
    return v.trim() === '' ? null : v.trim()
}

export function cuerpoEquipoCliente(d: SalidaEquipoCliente) {
    return {
        marca: nulo(d.marca),
        modelo: nulo(d.modelo),
        serie: nulo(d.serie),
        mac: nulo(d.mac),
        ip_gestion: nulo(d.ip_gestion),
        puerto: d.puerto === '' ? null : Number(d.puerto),
        usuario: nulo(d.usuario),
        unidad_id: d.unidad_id,
    }
}

/** «Cambiar clave»: usuario opcional y la clave nueva (1 a 128 caracteres). */
export const esquemaClaveEquipo = z.object({
    usuario: texto(64),
    clave: z.string().min(1, 'Escribe la clave').max(128, 'Hasta 128 caracteres'),
})
export type EntradaClaveEquipo = z.input<typeof esquemaClaveEquipo>

/** Cuánto se ve una clave antes de ocultarse sola (PM, 4 dic 2026). */
export const SEGUNDOS_CLAVE_VISIBLE = 30
