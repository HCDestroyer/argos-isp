import type { Schema } from '@argosisp/contracts'
import { z } from 'zod'

/**
 * Pantalla «Límites de señal» (tableros `Pend1203LimitesSenal` y `Pend1203LimitesSenalMovil`, 4 dic
 * 2026; `contratos/equipos-olt-acs.md` §10.14). Qué niveles tiene cada tecnología, de dónde sale cada
 * valor y qué se edita con cada perfil. Los evalúa el servidor: aquí solo se muestran y se editan.
 */
type Valores = Schema<'ValoresLimitesSenal'>
type Limites = Schema<'LimitesSenal'>
export type PerfilLimites = Limites['perfil']
export type TecnologiaLimites = Limites['tecnologia']

export type NivelFibra = 'rx_onu' | 'rx_olt' | 'tx' | 'temperatura' | 'catv_rx'
export type NivelAntena = 'rssi' | 'snr' | 'ccq'

export interface PerfilOpcion {
    valor: PerfilLimites
    titulo: string
    descripcion: string
    recomendado: boolean
}

export const PERFILES_LIMITES: Record<TecnologiaLimites, PerfilOpcion[]> = {
    fibra: [
        { valor: 'clase_b_plus', titulo: 'Estándar B+', descripcion: 'De fábrica. La clase más común de las redes GPON.', recomendado: true },
        { valor: 'clase_c_plus', titulo: 'Estándar C+', descripcion: 'Para OLT con óptica C+ (enlaces más largos).', recomendado: false },
        { valor: 'personalizado', titulo: 'Personalizado', descripcion: 'Tus propios valores; el estándar queda como referencia.', recomendado: false },
    ],
    inalambrico: [
        { valor: 'estandar', titulo: 'Estándar', descripcion: 'De fábrica: las guías de los fabricantes.', recomendado: true },
        { valor: 'personalizado', titulo: 'Personalizado', descripcion: 'Tus propios valores.', recomendado: false },
    ],
}

export interface NivelFibraInfo {
    clave: NivelFibra
    nombre: string
    onda: string | null
    /** `rango`: mal bajo, saturada sobre y aviso; `tx`: solo mínimo y máximo; `temperatura`: aviso y crítico. */
    tipo: 'rango' | 'tx' | 'temperatura'
    unidad: string
    /** La fuente del valor estándar (en C+ la recepción cita la Enmienda 2). */
    fuente: string
    fuenteCplus?: string
}

export const NIVELES_FIBRA: NivelFibraInfo[] = [
    { clave: 'rx_onu', nombre: 'Recepción en la ONU', onda: '1490 nm', tipo: 'rango', unidad: 'dBm', fuente: 'ITU-T G.984.2 Enm. 1: sensibilidad y sobrecarga de la ONU', fuenteCplus: 'ITU-T G.984.2 Enm. 2: sensibilidad y sobrecarga de la ONU' },
    { clave: 'rx_olt', nombre: 'Recepción en la OLT', onda: '1310 nm', tipo: 'rango', unidad: 'dBm', fuente: 'ITU-T G.984.2 Enm. 1: receptor de la OLT', fuenteCplus: 'ITU-T G.984.2 Enm. 2: receptor de la OLT' },
    { clave: 'tx', nombre: 'Transmisión de la ONU', onda: '1310 nm', tipo: 'tx', unidad: 'dBm', fuente: 'ITU-T G.984.2: potencia media lanzada' },
    { clave: 'temperatura', nombre: 'Temperatura de la ONU', onda: null, tipo: 'temperatura', unidad: '°C', fuente: 'De Argos (aprobado por el PM): rango habitual de operación' },
    { clave: 'catv_rx', nombre: 'CATV óptico', onda: '1550 nm', tipo: 'rango', unidad: 'dBm', fuente: 'De Argos (aprobado por el PM): receptor de un overlay CATV' },
]

export interface NivelAntenaInfo {
    clave: NivelAntena
    nombre: string
    detalle: string
    unidad: string
}

export const NIVELES_ANTENA: NivelAntenaInfo[] = [
    { clave: 'rssi', nombre: 'Señal del cliente', detalle: 'RSSI', unidad: 'dBm' },
    { clave: 'snr', nombre: 'Relación señal a ruido', detalle: 'SNR', unidad: 'dB' },
    { clave: 'ccq', nombre: 'Calidad del enlace', detalle: 'CCQ o equivalente', unidad: '%' },
]

export const FUENTE_ANTENAS = 'Guías de alineación de Ubiquiti airMAX y MikroTik Wireless (no hay estándar formal)'

/** Con un perfil del estándar solo se editan la temperatura y el CATV (§10.14); con «Personalizado», todo. */
const EDITABLES_CLASE: ReadonlySet<string> = new Set(['temperatura', 'catv_rx'])

export function nivelEditable(perfil: PerfilLimites, nivel: NivelFibra | NivelAntena): boolean {
    return perfil === 'personalizado' || EDITABLES_CLASE.has(nivel)
}

/**
 * Los valores de cada perfil del estándar como los publica el contrato §10.14, para verlos al elegir
 * un perfil antes de guardarlo (el GET solo trae los efectivos). El servidor guarda y evalúa los suyos.
 */
export const VALORES_ESTANDAR: Record<'clase_b_plus' | 'clase_c_plus' | 'estandar', Valores> = {
    clase_b_plus: {
        rx_onu: { min: -27, max: -8, aviso_margen: 2 },
        rx_olt: { min: -28, max: -8, aviso_margen: 2 },
        tx: { min: 0.5, max: 5 },
        temperatura: { aviso: 60, critico: 70 },
        catv_rx: { min: -10, max: 2, aviso_margen: 2 },
    },
    clase_c_plus: {
        rx_onu: { min: -30, max: -8, aviso_margen: 2 },
        rx_olt: { min: -32, max: -12, aviso_margen: 2 },
        tx: { min: 0.5, max: 5 },
        temperatura: { aviso: 60, critico: 70 },
        catv_rx: { min: -10, max: 2, aviso_margen: 2 },
    },
    estandar: {
        rssi: { bien: -65, mal: -75 },
        snr: { bien: 25, mal: 15 },
        ccq: { bien: 80, mal: 60 },
    },
}

/**
 * Los valores que se ven al elegir un perfil: los efectivos si es el guardado; si no, los del
 * estándar (conservando la temperatura y el CATV de la empresa) o, en «Personalizado», los actuales.
 */
export function valoresDePerfil(perfil: PerfilLimites, guardados: Limites): Valores {
    if (perfil === guardados.perfil || perfil === 'personalizado') {
        return structuredClone(guardados.valores)
    }
    const base = structuredClone(VALORES_ESTANDAR[perfil])
    if (guardados.tecnologia === 'fibra') {
        base.temperatura = structuredClone(guardados.valores.temperatura)
        base.catv_rx = structuredClone(guardados.valores.catv_rx)
    }
    return base
}

/** La fuente de un nivel de fibra con el perfil elegido. */
export function fuenteNivel(nivel: NivelFibraInfo, perfil: PerfilLimites): string {
    if (perfil === 'personalizado') {
        return `Personalizado (base: ${nivel.fuente.split(':')[0]})`
    }
    return perfil === 'clase_c_plus' && nivel.fuenteCplus ? nivel.fuenteCplus : nivel.fuente
}

/** «De fábrica», «Global», «De la empresa · versión 3». */
export function origenLimites(limites: Pick<Limites, 'origen' | 'version'>): { label: string, color: 'neutral' | 'info', icon: string } {
    switch (limites.origen) {
        case 'empresa':
            return { label: `De la empresa · versión ${limites.version}`, color: 'info', icon: 'i-lucide-building-2' }
        case 'global':
            return { label: 'Global', color: 'neutral', icon: 'i-lucide-globe' }
        default:
            return { label: 'De fábrica', color: 'neutral', icon: 'i-lucide-factory' }
    }
}

/** «−27 dBm», «+0.5 dBm», «60 °C», «2 dB». */
export function valorLimite(valor: number | undefined, unidad: string): string {
    if (valor === undefined) {
        return '—'
    }
    const texto = valor.toLocaleString('es-GT', { maximumFractionDigits: 1 }).replace('-', '−')
    const signo = unidad === 'dBm' && valor > 0 ? '+' : ''
    return `${signo}${texto} ${unidad}`
}

/** Cuántos cambios sin guardar: el perfil y cada nivel distinto. */
export function cambiosLimites(perfil: PerfilLimites, valores: Valores, guardados: Limites | null): number {
    if (!guardados) {
        return 0
    }
    const base = valoresDePerfil(perfil, guardados)
    const niveles = new Set([...Object.keys(valores), ...Object.keys(base)]) as Set<keyof Valores>
    let cantidad = perfil === guardados.perfil ? 0 : 1
    for (const nivel of niveles) {
        if (JSON.stringify(valores[nivel] ?? null) !== JSON.stringify(base[nivel] ?? null)) {
            cantidad++
        }
    }
    return cantidad
}

const numero = z.number({ error: 'Escribe un número' })
const rango = z.object({ min: numero, max: numero, aviso_margen: numero.min(0, 'No puede ser negativo').max(10, 'Hasta 10 dB') })
    .refine(r => r.min < r.max, { path: ['min'], message: 'Debe ser menor que «Saturada sobre»' })
const masEsMejor = z.object({ bien: numero, mal: numero })
    .refine(r => r.mal < r.bien, { path: ['mal'], message: 'Debe ser menor que «Bien desde»' })

/** Espejo del validador de A6 (§10.14): rangos con sentido. */
export const esquemaLimitesSenal = z.object({
    valores: z.object({
        rx_onu: rango.optional(),
        rx_olt: rango.optional(),
        tx: z.object({ min: numero, max: numero }).refine(r => r.min < r.max, { path: ['min'], message: 'Debe ser menor que el máximo' }).optional(),
        temperatura: z.object({ aviso: numero, critico: numero }).refine(r => r.aviso < r.critico, { path: ['aviso'], message: 'Debe ser menor que la crítica' }).optional(),
        catv_rx: rango.optional(),
        rssi: masEsMejor.optional(),
        snr: masEsMejor.optional(),
        ccq: masEsMejor.optional(),
    }),
})
