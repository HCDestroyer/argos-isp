import type { Problem, Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import { z } from 'zod'

/**
 * Tarjeta «Equipo» de la ficha del servicio (tableros `Pend1203Equipo`, `EquipoAcciones` y
 * `EquipoMovil`, aprobados por el PM el 3 dic 2026; `contratos/equipos-olt-acs.md` §10): fuente,
 * estado, capacidades, Wi-Fi por banda, problemas e historial de 24 h, en ícono + texto + color.
 */
type Diagnostico = Schema<'DiagnosticoTr069'>
type Capacidades = Schema<'CapacidadesOnu'>
type RedWifi = Schema<'RedWifi'>

interface Chip {
    label: string
    color: BadgeProps['color']
    icon: string
}

export function fuenteEquipo(fuente: Diagnostico['fuente']): Chip | null {
    switch (fuente) {
        case 'smartolt_tr069':
            return { label: 'TR-069 de SmartOLT', color: 'info', icon: 'i-lucide-server' }
        case 'smartolt_omci':
            return { label: 'SmartOLT básico (sin TR-069)', color: 'neutral', icon: 'i-lucide-server' }
        case 'acs':
            return { label: 'GenieACS', color: 'info', icon: 'i-lucide-hard-drive' }
        default:
            return null
    }
}

const SENALES: Record<string, string> = {
    'very good': 'señal muy buena',
    'good': 'señal buena',
    'warning': 'señal baja',
    'critical': 'señal crítica',
}

/** La ONU está en línea (SmartOLT dice `Online`). `null` sin dato de la ONU (equipo del ACS). */
export function onuEnLinea(diagnostico: Pick<Diagnostico, 'onu'>): boolean | null {
    const estado = diagnostico.onu?.estado
    if (!estado) {
        return null
    }
    return estado.toLowerCase() === 'online'
}

/** «En línea · señal muy buena» en verde, «Fuera de línea · LOS» en rojo. */
export function estadoOnu(diagnostico: Pick<Diagnostico, 'onu'>): Chip | null {
    const onu = diagnostico.onu
    if (!onu?.estado) {
        return null
    }
    if (onuEnLinea(diagnostico)) {
        const senal = onu.senal ? SENALES[onu.senal.toLowerCase()] ?? `señal ${onu.senal}` : null
        return { label: ['En línea', senal].filter(Boolean).join(' · '), color: onu.senal && /warning|critical/i.test(onu.senal) ? 'warning' : 'success', icon: 'i-lucide-check' }
    }
    const causa = /los/i.test(onu.estado) ? 'sin señal (LOS)' : /power/i.test(onu.estado) ? 'sin energía' : null
    return { label: ['Fuera de línea', causa].filter(Boolean).join(' · '), color: 'error', icon: 'i-lucide-x' }
}

export interface Capacidad {
    clave: 'wifi' | 'lan' | 'catv' | 'telefono'
    texto: string
    icono: string
    /** false: no tiene o no se sabe (tachada). */
    tiene: boolean
}

/** Bandas que la ONU reporta en su Wi-Fi («2.4 y 5 GHz»). */
export function bandasWifi(redes: readonly Pick<RedWifi, 'banda'>[]): string | null {
    const bandas = [...new Set(redes.map(r => r.banda))].sort()
    if (!bandas.length) {
        return null
    }
    return `${bandas.join(' y ')} GHz`
}

/**
 * Capacidades (respuesta 7 del PM): de lo que dice el catálogo de SmartOLT; un modelo genérico o
 * desconocido dice «no se sabe», nunca una capacidad inventada.
 */
export function capacidadesEquipo(capacidades: Capacidades | null | undefined, redes: readonly Pick<RedWifi, 'banda'>[]): Capacidad[] {
    const generica = !capacidades || capacidades.generica === true || !capacidades.conocido
    const bandas = bandasWifi(redes)
    const lista: Capacidad[] = []
    if (generica && !bandas) {
        lista.push({ clave: 'wifi', texto: 'Wi-Fi: no se sabe', icono: 'i-lucide-wifi', tiene: false })
    }
    else if (capacidades?.wifi === false && !bandas) {
        lista.push({ clave: 'wifi', texto: 'Sin Wi-Fi', icono: 'i-lucide-wifi-off', tiene: false })
    }
    else {
        lista.push({ clave: 'wifi', texto: bandas ? `Wi-Fi ${bandas}` : 'Wi-Fi', icono: 'i-lucide-wifi', tiene: true })
    }
    const lan = capacidades?.puertos_ethernet ?? null
    lista.push(generica || lan === null
        ? { clave: 'lan', texto: 'Puertos: no se sabe', icono: 'i-lucide-ethernet-port', tiene: false }
        : { clave: 'lan', texto: lan === 1 ? '1 puerto LAN' : `${lan} puertos LAN`, icono: 'i-lucide-ethernet-port', tiene: lan > 0 })
    const catv = capacidades?.catv ?? null
    lista.push(generica || catv === null
        ? { clave: 'catv', texto: 'CATV: no se sabe', icono: 'i-lucide-tv', tiene: false }
        : { clave: 'catv', texto: catv ? 'CATV' : 'Sin CATV', icono: 'i-lucide-tv', tiene: catv })
    const voip = capacidades?.puertos_voip ?? null
    if (!generica && voip) {
        lista.push({ clave: 'telefono', texto: voip === 1 ? '1 teléfono' : `${voip} teléfonos`, icono: 'i-lucide-phone', tiene: true })
    }
    return lista
}

export function problemaEquipo(severidad: Diagnostico['problemas'][number]['severidad']): Chip {
    switch (severidad) {
        case 'critico':
            return { label: 'Crítico', color: 'error', icon: 'i-lucide-x' }
        case 'aviso':
            return { label: 'Aviso', color: 'warning', icon: 'i-lucide-triangle-alert' }
        default:
            return { label: 'Información', color: 'info', icon: 'i-lucide-clock' }
    }
}

/** «resync fallido»: «Volver a aplicar configuración» se destaca en Problemas (respuesta 5 del PM). */
export function pideVolverAAplicar(problema: { codigo: string, mensaje: string }): boolean {
    return /resync/i.test(problema.codigo) || /resync/i.test(problema.mensaje)
}

/**
 * Las horas de SmartOLT vienen sin zona (la de su cuenta, en Guatemala): «hace 12 min» o la fecha.
 * `ahora` para pruebas.
 */
export function haceSmartolt(valor: string | null | undefined, ahora: Date = new Date()): string | null {
    if (!valor) {
        return null
    }
    const limpio = valor.trim().replace(' ', 'T')
    const fecha = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(limpio) ? limpio : `${limpio}-06:00`)
    if (Number.isNaN(fecha.getTime())) {
        return null
    }
    const minutos = Math.round((ahora.getTime() - fecha.getTime()) / 60_000)
    if (minutos < 1) {
        return 'hace un momento'
    }
    if (minutos < 60) {
        return `hace ${minutos} min`
    }
    if (minutos < 24 * 60) {
        const horas = Math.floor(minutos / 60)
        return horas === 1 ? 'hace 1 hora' : `hace ${horas} horas`
    }
    return formatearFechaHora(fecha)
}

/** Duración corta: «9 min», «2 h 5 min». */
export function duracionCorta(segundos: number): string {
    const minutos = Math.max(1, Math.round(segundos / 60))
    if (minutos < 60) {
        return `${minutos} min`
    }
    const h = Math.floor(minutos / 60)
    const m = minutos % 60
    return m ? `${h} h ${m} min` : `${h} h`
}

const CAUSAS: Record<string, string> = {
    'los': 'Sin señal (LOS)',
    'power fail': 'Corte de energía (Power fail)',
    'dying gasp': 'Corte de energía',
    'offline': 'Fuera de línea',
}

export function causaCaida(estado: string, causa: string | null): string {
    const clave = (causa ?? estado).toLowerCase()
    return CAUSAS[clave] ?? causa ?? estado
}

export interface TramoLinea {
    clase: 'ok' | 'aviso' | 'error'
    peso: number
}

/** La línea del día: un tramo por periodo, verde en línea, rojo sin señal y ámbar el resto. */
export function lineaDelDia(periodos: readonly { estado: string, segundos: number }[]): TramoLinea[] {
    return periodos.map((p) => {
        const estado = p.estado.toLowerCase()
        const clase = estado === 'online' ? 'ok' : (/los|offline/.test(estado) ? 'error' : 'aviso')
        return { clase, peso: Math.max(p.segundos, 1) }
    })
}

/* ---------------------------------------------------------------- formularios */

/** Reglas de SmartOLT (§10.2): SSID 1 a 32 sin tildes, «ñ» ni «&»; clave 8 a 32. */
export const esquemaWifiEquipo = z.object({
    banda: z.enum(['2.4', '5', 'ambas']),
    ssid: z.string().trim().max(32, 'Hasta 32 caracteres').refine(v => v === '' || /^[\x20-\x7E]+$/.test(v), 'Sin tildes ni «ñ»').refine(v => !v.includes('&'), 'Sin «&»'),
    clave: z.string().refine(v => v === '' || (v.length >= 8 && v.length <= 32), 'De 8 a 32 caracteres').refine(v => v === '' || /^[\x20-\x7E]+$/.test(v), 'Sin tildes'),
}).refine(d => d.ssid.trim() !== '' || d.clave !== '', { path: ['ssid'], message: 'Cambia el nombre, la clave o los dos' })
export type EntradaWifiEquipo = z.input<typeof esquemaWifiEquipo>

/** Usuario y clave de la página web de la ONU (Q4): letras o dígitos. */
export const esquemaClaveWeb = z.object({
    usuario: z.string().trim().regex(/^[A-Za-z0-9]{5,16}$/, '5 a 16 letras o números'),
    clave: z.string().regex(/^[A-Za-z0-9]{8,16}$/, '8 a 16 letras o números'),
})
export type EntradaClaveWeb = z.input<typeof esquemaClaveWeb>

/** El 429 de SmartOLT («5 cambios por hora»): la hora en que se puede otra vez, del `Retry-After` o el detalle. */
export function limiteWifi(problema: Problem): string | null {
    if (problema.status !== 429) {
        return null
    }
    return problema.detail ?? 'Ya se hicieron 5 cambios en la última hora. Es el límite de SmartOLT por ONU.'
}
