import type { Problem, Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'
import { z } from 'zod'

/**
 * Tarjeta «Equipo» de la ficha del servicio (tableros `Pend1203Equipo`, `EquipoAcciones` y
 * `EquipoMovil`, aprobados por el PM el 3 dic 2026; `contratos/equipos-olt-acs.md` §10): fuente,
 * estado, capacidades, Wi-Fi por banda, problemas e historial de 24 h, en ícono + texto + color.
 */
type Diagnostico = Schema<'DiagnosticoTr069'>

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
/**
 * La tira dice el último valor leído de la recepción en la ONU («En línea · −25.6 dBm», el mismo de la
 * sección Señal); sin él, la calidad de SmartOLT en palabras.
 */
export function estadoOnu(diagnostico: { onu: Diagnostico['onu'], senal?: { rx_onu_dbm: number | null, estados?: { rx_onu: EstadoNivel } } | null }): Chip | null {
    const onu = diagnostico.onu
    if (!onu?.estado) {
        return null
    }
    if (onuEnLinea(diagnostico)) {
        const rx = diagnostico.senal?.rx_onu_dbm ?? null
        const senal = rx !== null
            ? `${rx.toLocaleString('es-GT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace('-', '−')} dBm`
            : (onu.senal ? SENALES[onu.senal.toLowerCase()] ?? `señal ${onu.senal}` : null)
        // El color sale del estado que calculó el servidor con los límites de la empresa; sin él, de la calidad de SmartOLT.
        const estadoRx = rx !== null ? diagnostico.senal?.estados?.rx_onu ?? null : null
        const color: Chip['color'] = estadoRx
            ? (estadoRx === 'bien' ? 'success' : estadoRx === 'aviso' ? 'warning' : 'error')
            : (onu.senal && /warning|critical/i.test(onu.senal) ? 'warning' : 'success')
        return { label: ['En línea', senal].filter(Boolean).join(' · '), color, icon: 'i-lucide-check' }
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

/** «2.4 y 5 GHz». */
export function bandasWifi(bandas: readonly ('2.4' | '5')[]): string | null {
    const lista = [...new Set(bandas)].sort()
    return lista.length ? `${lista.join(' y ')} GHz` : null
}

/**
 * Capacidades del equipo (respuesta 7 del PM), de `DiagnosticoTr069.capacidades`. Un `null` es «no se
 * sabe» (ONU genérica o modelo desconocido) y se muestra tachado, nunca una capacidad inventada.
 */
export function capacidadesEquipo(capacidades: Diagnostico['capacidades']): Capacidad[] {
    const lista: Capacidad[] = []
    const bandas = bandasWifi(capacidades.bandas)
    if (capacidades.wifi === null) {
        lista.push({ clave: 'wifi', texto: 'Wi-Fi: no se sabe', icono: 'i-lucide-wifi', tiene: false })
    }
    else {
        lista.push(capacidades.wifi
            ? { clave: 'wifi', texto: bandas ? `Wi-Fi ${bandas}` : 'Wi-Fi', icono: 'i-lucide-wifi', tiene: true }
            : { clave: 'wifi', texto: 'Sin Wi-Fi', icono: 'i-lucide-wifi-off', tiene: false })
    }
    const lan = capacidades.puertos_lan
    lista.push(lan === null
        ? { clave: 'lan', texto: 'Puertos: no se sabe', icono: 'i-lucide-ethernet-port', tiene: false }
        : { clave: 'lan', texto: lan === 1 ? '1 puerto LAN' : `${lan} puertos LAN`, icono: 'i-lucide-ethernet-port', tiene: lan > 0 })
    lista.push(capacidades.catv === null
        ? { clave: 'catv', texto: 'CATV: no se sabe', icono: 'i-lucide-tv', tiene: false }
        : { clave: 'catv', texto: capacidades.catv ? 'CATV' : 'Sin CATV', icono: 'i-lucide-tv', tiene: capacidades.catv })
    if (capacidades.telefono) {
        lista.push({ clave: 'telefono', texto: 'Teléfono', icono: 'i-lucide-phone', tiene: true })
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

/**
 * El 429 `demasiados_cambios_wifi` de SmartOLT: «sin cupo» como aviso, solo después del 429. SmartOLT no
 * da el cupo ni la hora: nunca un contador ni una hora inventados.
 */
export function limiteWifi(problema: Problem): string | null {
    if (problema.status !== 429) {
        return null
    }
    return 'SmartOLT no acepta más cambios de Wi-Fi en esta ONU por ahora. Intenta más tarde.'
}

/* ---------------------------------------------------------------- señal (aprobada por el PM, 4 dic 2026) */

type Senal = NonNullable<Diagnostico['senal']>
type SenalAntena = Schema<'DiagnosticoInalambrico'>['senal']
/** Cómo evaluó el servidor un nivel con los límites de la empresa (§10.14). */
export type EstadoNivel = Senal['estados']['rx_onu']
export type LimitesEvaluados = Senal['limites']

export interface NivelSenal {
    clave: 'rx_onu' | 'rx_olt' | 'tx' | 'temperatura' | 'catv' | 'rssi' | 'snr' | 'ccq' | 'ruido'
    etiqueta: string
    detalle: string | null
    /** «−21.4 dBm» o «—» si no vino. */
    valor: string
    estado: Chip
}

const SOLO_VIVO: Chip = { label: 'Solo en vivo', color: 'neutral', icon: 'i-lucide-clock' }
const SIN_DATO: Chip = { label: 'Sin dato', color: 'neutral', icon: 'i-lucide-minus' }
const SIN_LECTURA: Chip = { label: 'Sin lectura', color: 'neutral', icon: 'i-lucide-minus' }
const INFORMATIVO: Chip = { label: 'Informativo', color: 'neutral', icon: 'i-lucide-info' }

/** Los textos de cada estado según el nivel: «Buena», «Débil», «Crítica», «Saturada» (rojo). */
const TEXTOS: Record<'recepcion' | 'tx' | 'temperatura' | 'catv' | 'antena', Record<'bien' | 'aviso' | 'mal' | 'saturada', string>> = {
    recepcion: { bien: 'Buena', aviso: 'Débil', mal: 'Crítica', saturada: 'Saturada' },
    tx: { bien: 'Normal', aviso: 'Fuera de rango', mal: 'Fuera de rango', saturada: 'Fuera de rango' },
    temperatura: { bien: 'Normal', aviso: 'Alta', mal: 'Crítica', saturada: 'Crítica' },
    catv: { bien: 'Bueno', aviso: 'Bajo', mal: 'Crítico', saturada: 'Saturado' },
    antena: { bien: 'Buena', aviso: 'Débil', mal: 'Mala', saturada: 'Saturada' },
}

/**
 * El chip de un nivel con el estado que calculó el servidor; el panel no lleva límites propios.
 * `aviso` va en ámbar; `mal` y `saturada` en rojo.
 */
export function chipNivel(estado: EstadoNivel, tipo: keyof typeof TEXTOS, siFalta: Chip = SIN_DATO): Chip {
    switch (estado) {
        case 'bien':
            return { label: TEXTOS[tipo].bien, color: 'success', icon: 'i-lucide-check' }
        case 'aviso':
            return { label: TEXTOS[tipo].aviso, color: 'warning', icon: 'i-lucide-triangle-alert' }
        case 'mal':
            return { label: TEXTOS[tipo].mal, color: 'error', icon: 'i-lucide-x' }
        case 'saturada':
            return { label: TEXTOS[tipo].saturada, color: 'error', icon: 'i-lucide-zap' }
        default:
            return siFalta
    }
}

function dbm(valor: number): string {
    const texto = valor.toLocaleString('es-GT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    return `${valor > 0 ? '+' : ''}${texto.replace('-', '−')} dBm`
}

/**
 * Los niveles de fibra de la sección Señal, con el estado que dio el servidor. Sin lectura en vivo,
 * transmisión, temperatura y CATV óptico llegan en null: «—» con «Solo en vivo». CATV en aviso dice
 * «Alto» si pasa del máximo de los límites con que se evaluó.
 */
export function nivelesSenal(senal: Senal): NivelSenal[] {
    const faltante = senal.lectura === 'vivo' ? SIN_DATO : SOLO_VIVO
    const e = senal.estados
    const nivel = (clave: NivelSenal['clave'], etiqueta: string, detalle: string | null, valor: number | null, texto: (v: number) => string, estado: Chip, siFalta: Chip): NivelSenal => (
        valor === null ? { clave, etiqueta, detalle, valor: '—', estado: siFalta } : { clave, etiqueta, detalle, valor: texto(valor), estado }
    )
    const catvMax = senal.limites.valores.catv_rx?.max
    const catv = e.catv_rx === 'aviso' && senal.catv_rx_dbm !== null && catvMax !== undefined && senal.catv_rx_dbm > catvMax
        ? { label: 'Alto', color: 'warning' as const, icon: 'i-lucide-triangle-alert' }
        : chipNivel(e.catv_rx, 'catv')
    return [
        nivel('rx_onu', 'Recepción en la ONU', '1490 nm', senal.rx_onu_dbm, dbm, chipNivel(e.rx_onu, 'recepcion'), SIN_DATO),
        nivel('rx_olt', 'Recepción en la OLT', '1310 nm', senal.rx_olt_dbm, dbm, chipNivel(e.rx_olt, 'recepcion'), SIN_DATO),
        nivel('tx', 'Transmisión de la ONU', null, senal.tx_dbm, dbm, chipNivel(e.tx, 'tx'), faltante),
        nivel('temperatura', 'Temperatura', null, senal.temperatura_c, v => `${Math.round(v)} °C`, chipNivel(e.temperatura, 'temperatura'), faltante),
        nivel('catv', 'CATV óptico', 'recepción', senal.catv_rx_dbm, dbm, catv, faltante),
    ]
}

/**
 * Los niveles de la antena del cliente (RSSI, SNR, CCQ y piso de ruido). Hoy no hay fuente de lectura:
 * todos en «—» con «Sin lectura»; el piso de ruido es informativo, sin estado.
 */
export function nivelesAntena(senal: SenalAntena): NivelSenal[] {
    const nivel = (clave: NivelSenal['clave'], etiqueta: string, detalle: string, valor: number | null, texto: (v: number) => string, estado: Chip): NivelSenal => (
        valor === null ? { clave, etiqueta, detalle, valor: '—', estado: clave === 'ruido' ? INFORMATIVO : SIN_LECTURA } : { clave, etiqueta, detalle, valor: texto(valor), estado }
    )
    return [
        nivel('rssi', 'Señal del cliente', 'RSSI', senal.rssi_dbm, v => `${Math.round(v)} dBm`.replace('-', '−'), chipNivel(senal.estados.rssi, 'antena', SIN_LECTURA)),
        nivel('snr', 'Relación señal a ruido', 'SNR', senal.snr_db, v => `${Math.round(v)} dB`, chipNivel(senal.estados.snr, 'antena', SIN_LECTURA)),
        nivel('ccq', 'Calidad del enlace', 'CCQ', senal.ccq_pct, v => `${Math.round(v)} %`, chipNivel(senal.estados.ccq, 'antena', SIN_LECTURA)),
        nivel('ruido', 'Piso de ruido', 'dBm', senal.ruido_dbm, v => `${Math.round(v)} dBm`.replace('-', '−'), INFORMATIVO),
    ]
}

const PERFILES: Record<LimitesEvaluados['perfil'], string> = {
    clase_b_plus: 'Estándar B+',
    clase_c_plus: 'Estándar C+',
    estandar: 'Estándar',
    personalizado: 'Personalizado',
}
const ORIGENES: Record<LimitesEvaluados['origen'], string> = { fabrica: 'de fábrica', global: 'global', empresa: 'de la empresa' }

/** «Estándar B+», «Personalizado». */
export function textoPerfil(perfil: LimitesEvaluados['perfil']): string {
    return PERFILES[perfil]
}

/** «Estándar B+ (de fábrica)», «Personalizado (de la empresa)». */
export function textoLimites(limites: Pick<LimitesEvaluados, 'perfil' | 'origen'>): string {
    return `${PERFILES[limites.perfil]} (${ORIGENES[limites.origen]})`
}

/** El ícono de cada problema según su nivel: señal, transmisión, temperatura o CATV. */
export function iconoProblema(codigo: string, severidad: Diagnostico['problemas'][number]['severidad']): string {
    if (codigo.startsWith('senal_')) {
        return codigo === 'senal_saturada' ? 'i-lucide-zap' : 'i-lucide-signal-low'
    }
    if (codigo === 'tx_fuera_de_rango') {
        return 'i-lucide-radio'
    }
    if (codigo.startsWith('temperatura_')) {
        return 'i-lucide-thermometer'
    }
    if (codigo.startsWith('catv_')) {
        return 'i-lucide-tv'
    }
    return problemaEquipo(severidad).icon
}

/** «Guardada por SmartOLT · hace 12 min» o «En vivo · hace 10 s». */
export function leidoSenal(senal: { lectura: 'guardada' | 'vivo', leido_en: string }, ahora: Date = new Date()): string {
    const segundos = Math.max(0, Math.round((ahora.getTime() - new Date(senal.leido_en).getTime()) / 1000))
    const hace = segundos < 60 ? `hace ${segundos} s` : segundos < 3600 ? `hace ${Math.round(segundos / 60)} min` : formatearFechaHora(senal.leido_en)
    return `${senal.lectura === 'vivo' ? 'En vivo' : 'Guardada por SmartOLT'} · ${hace}`
}
