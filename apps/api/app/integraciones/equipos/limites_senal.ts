import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Límites de la señal del equipo del cliente por empresa y **por tecnología** (sección «Señal» de la
 * tarjeta «Equipo»; PM, 4 dic 2026: «los limites pueden ser configurables, ademas como base es segun el
 * estandar» y «en antenas es otro estándar»; contrato `equipos-olt-acs.md` §10.14). El servidor evalúa
 * cada nivel con estos límites: el panel no lleva límites propios.
 *
 * Efectivos (por tecnología) = los de la empresa → los globales (`empresa_id` null) → los de fábrica.
 */

export const TABLA_LIMITES_SENAL = 'integraciones.limites_senal'

export const TECNOLOGIAS_SENAL = ['fibra', 'inalambrico'] as const
export type TecnologiaSenal = (typeof TECNOLOGIAS_SENAL)[number]

export const PERFILES_SENAL = ['clase_b_plus', 'clase_c_plus', 'estandar', 'personalizado'] as const
export type PerfilSenal = (typeof PERFILES_SENAL)[number]

/** Perfiles que admite cada tecnología (el primero es el de fábrica). */
export const PERFILES_DE: Record<TecnologiaSenal, readonly PerfilSenal[]> = {
    fibra: ['clase_b_plus', 'clase_c_plus', 'personalizado'],
    inalambrico: ['estandar', 'personalizado'],
}

/** Un nivel de recepción: bajo `min` es `mal`, entre `min` y `min + aviso_margen` es `aviso`, sobre `max` `saturada`. */
export interface LimiteRecepcion {
    min: number
    max: number
    aviso_margen: number
}

/** Un nivel donde más es mejor: desde `bien` es `bien`, desde `mal` hasta `bien` es `aviso`, bajo `mal` es `mal`. */
export interface LimiteUmbral {
    bien: number
    mal: number
}

export interface LimitesFibra {
    /** recepción en la ONU (1490 nm, dBm) */
    rx_onu: LimiteRecepcion
    /** recepción en la OLT de lo que manda la ONU (1310 nm, dBm) */
    rx_olt: LimiteRecepcion
    /** transmisión de la ONU (dBm): fuera de `min`..`max` es `aviso` */
    tx: { min: number; max: number }
    /** temperatura de la ONU (°C): desde `aviso` es `aviso`, desde `critico` es `mal` */
    temperatura: { aviso: number; critico: number }
    /** potencia óptica de CATV que recibe la ONU (dBm) */
    catv_rx: LimiteRecepcion
}

export interface LimitesInalambrico {
    /** señal que recibe el cliente (RSSI, dBm) */
    rssi: LimiteUmbral
    /** relación señal a ruido (dB) */
    snr: LimiteUmbral
    /** calidad del enlace (CCQ o equivalente, %) */
    ccq: LimiteUmbral
}

export interface LimitesPorTecnologia {
    fibra: LimitesFibra
    inalambrico: LimitesInalambrico
}

export type LimitesSenal = LimitesFibra | LimitesInalambrico

/** Los nombres de nivel de cada tecnología (para validar lo que llega). */
export const NIVELES_DE: Record<TecnologiaSenal, readonly string[]> = {
    fibra: ['rx_onu', 'rx_olt', 'tx', 'temperatura', 'catv_rx'],
    inalambrico: ['rssi', 'snr', 'ccq'],
}

/**
 * Fibra, niveles ópticos por clase (ITU-T G.984.2: clase B+ en la Enmienda 1 y C+ en la Enmienda 2).
 * Recepción en la ONU: sensibilidad y sobrecarga del receptor de la ONU (1490 nm). Recepción en la OLT:
 * sensibilidad y sobrecarga del receptor de la OLT (1310 nm). Transmisión: potencia media lanzada de la
 * ONU, mínima y máxima. El margen de aviso (2 dB antes de la sensibilidad) es de Argos.
 */
export const CLASES_OPTICAS: Record<
    'clase_b_plus' | 'clase_c_plus',
    Pick<LimitesFibra, 'rx_onu' | 'rx_olt' | 'tx'>
> = {
    clase_b_plus: {
        rx_onu: { min: -27, max: -8, aviso_margen: 2 },
        rx_olt: { min: -28, max: -8, aviso_margen: 2 },
        tx: { min: 0.5, max: 5 },
    },
    clase_c_plus: {
        rx_onu: { min: -30, max: -8, aviso_margen: 2 },
        rx_olt: { min: -32, max: -12, aviso_margen: 2 },
        tx: { min: 0.5, max: 5 },
    },
}

/**
 * Fibra, temperatura y CATV óptico de fábrica: **no** salen de G.984.2; son los del tablero aprobado por
 * el PM (rango de operación habitual de las ONU y del receptor de un overlay CATV de 1550 nm). Editables.
 */
export const OTROS_FIBRA: Pick<LimitesFibra, 'temperatura' | 'catv_rx'> = {
    temperatura: { aviso: 60, critico: 70 },
    catv_rx: { min: -10, max: 2, aviso_margen: 2 },
}

/**
 * Inalámbrico de fábrica: no hay un estándar formal para enlaces punto a multipunto; son los umbrales de
 * uso común de los fabricantes (guías de alineación de Ubiquiti airMAX y MikroTik Wireless): RSSI del
 * cliente, SNR y calidad del enlace (CCQ o equivalente). Editables.
 */
export const INALAMBRICO_ESTANDAR: LimitesInalambrico = {
    rssi: { bien: -65, mal: -75 },
    snr: { bien: 25, mal: 15 },
    ccq: { bien: 80, mal: 60 },
}

export function limitesDeFabrica<T extends TecnologiaSenal>(tecnologia: T): LimitesPorTecnologia[T] {
    const valores =
        tecnologia === 'fibra' ? { ...CLASES_OPTICAS.clase_b_plus, ...OTROS_FIBRA } : INALAMBRICO_ESTANDAR
    return structuredClone(valores) as LimitesPorTecnologia[T]
}

export type OrigenLimites = 'empresa' | 'global' | 'fabrica'

export interface LimitesEfectivos<T extends TecnologiaSenal = TecnologiaSenal> {
    tecnologia: T
    perfil: PerfilSenal
    origen: OrigenLimites
    /** versión de la fila de la empresa (0 = la empresa no tiene la suya) */
    version: number
    valores: LimitesPorTecnologia[T]
    actualizado_en: string | null
}

export interface FilaLimitesSenal {
    id: number
    empresa_id: number | null
    tecnologia: TecnologiaSenal
    perfil: PerfilSenal
    valores: LimitesSenal
    version: number
    actualizado_por: number | null
    updated_at: Date | string
}

export async function filaLimites(
    empresaId: number | null,
    tecnologia: TecnologiaSenal,
    cliente: QueryClientContract = db.connection(),
    bloquear = false,
): Promise<FilaLimitesSenal | null> {
    const q = cliente.from(TABLA_LIMITES_SENAL).where('tecnologia', tecnologia)
    if (empresaId === null) q.whereNull('empresa_id')
    else q.where('empresa_id', empresaId)
    if (bloquear) q.forUpdate()
    return ((await q.first()) ?? null) as FilaLimitesSenal | null
}

/** Los límites que se aplican en la empresa para la tecnología y de dónde vienen. */
export async function limitesDeEmpresa<T extends TecnologiaSenal>(
    empresaId: number,
    tecnologia: T,
    cliente: QueryClientContract = db.connection(),
): Promise<LimitesEfectivos<T>> {
    const propia = await filaLimites(empresaId, tecnologia, cliente)
    const global = propia ? null : await filaLimites(null, tecnologia, cliente)
    const fila = propia ?? global
    if (fila) {
        return {
            tecnologia,
            perfil: fila.perfil,
            origen: propia ? 'empresa' : 'global',
            version: propia ? Number(propia.version) : 0,
            valores: fila.valores as LimitesPorTecnologia[T],
            actualizado_en: new Date(fila.updated_at).toISOString(),
        }
    }
    return {
        tecnologia,
        perfil: PERFILES_DE[tecnologia][0]!,
        origen: 'fabrica',
        version: 0,
        valores: limitesDeFabrica(tecnologia),
        actualizado_en: null,
    }
}

/**
 * La tecnología del equipo del servicio para elegir los límites: una ONT (puerto PON) → `fibra`; un CPE
 * inalámbrico (antena) → `inalambrico`. Cuando llegue el catálogo de antenas de A1, se elige por el punto
 * de acceso del servicio (puerto PON o antena); hoy, por el tipo de equipo. Null sin equipo.
 */
export async function tecnologiaDelServicio(
    servicioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<TecnologiaSenal | null> {
    const fila = (await cliente
        .from('integraciones.equipos_servicio')
        .where('servicio_id', servicioId)
        .select('tipo')
        .first()) as { tipo: string } | null
    if (!fila) return null
    if (fila.tipo === 'ont') return 'fibra'
    if (fila.tipo === 'cpe_wireless') return 'inalambrico'
    return null
}

// ── Evaluación (la única: diagnóstico, problemas y alertas) ───────────────────────────────────

export type EstadoNivel = 'bien' | 'aviso' | 'mal' | 'saturada'

export function evaluarRecepcion(valor: number | null, l: LimiteRecepcion): EstadoNivel | null {
    if (valor === null) return null
    if (valor > l.max) return 'saturada'
    if (valor < l.min) return 'mal'
    if (valor < l.min + l.aviso_margen) return 'aviso'
    return 'bien'
}

export function evaluarUmbral(valor: number | null, l: LimiteUmbral): EstadoNivel | null {
    if (valor === null) return null
    if (valor >= l.bien) return 'bien'
    if (valor >= l.mal) return 'aviso'
    return 'mal'
}

export interface NivelesFibra {
    rx_onu_dbm: number | null
    rx_olt_dbm: number | null
    tx_dbm: number | null
    temperatura_c: number | null
    catv_rx_dbm: number | null
}

export interface EstadosFibra {
    rx_onu: EstadoNivel | null
    rx_olt: EstadoNivel | null
    tx: EstadoNivel | null
    temperatura: EstadoNivel | null
    catv_rx: EstadoNivel | null
}

export function evaluarFibra(n: NivelesFibra, l: LimitesFibra): EstadosFibra {
    const t = n.temperatura_c
    return {
        rx_onu: evaluarRecepcion(n.rx_onu_dbm, l.rx_onu),
        rx_olt: evaluarRecepcion(n.rx_olt_dbm, l.rx_olt),
        tx: n.tx_dbm === null ? null : n.tx_dbm < l.tx.min || n.tx_dbm > l.tx.max ? 'aviso' : 'bien',
        temperatura:
            t === null
                ? null
                : t >= l.temperatura.critico
                  ? 'mal'
                  : t >= l.temperatura.aviso
                    ? 'aviso'
                    : 'bien',
        catv_rx: evaluarRecepcion(n.catv_rx_dbm, l.catv_rx),
    }
}

export interface NivelesInalambrico {
    rssi_dbm: number | null
    snr_db: number | null
    ccq_pct: number | null
}

export interface EstadosInalambrico {
    rssi: EstadoNivel | null
    snr: EstadoNivel | null
    ccq: EstadoNivel | null
}

export function evaluarInalambrico(n: NivelesInalambrico, l: LimitesInalambrico): EstadosInalambrico {
    return {
        rssi: evaluarUmbral(n.rssi_dbm, l.rssi),
        snr: evaluarUmbral(n.snr_db, l.snr),
        ccq: evaluarUmbral(n.ccq_pct, l.ccq),
    }
}

/** Revisa que los límites tengan sentido; devuelve los errores por campo (vacío si están bien). */
export function erroresDeLimites(
    tecnologia: TecnologiaSenal,
    valores: LimitesSenal,
): Array<{ field: string; message: string }> {
    const e: Array<{ field: string; message: string }> = []
    const numero = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
    if (tecnologia === 'fibra') {
        const l = valores as LimitesFibra
        for (const k of ['rx_onu', 'rx_olt', 'catv_rx'] as const) {
            const x = l[k]
            if (!x || !numero(x.min) || !numero(x.max) || !numero(x.aviso_margen)) {
                e.push({ field: `valores.${k}`, message: 'Faltan min, max o aviso_margen' })
                continue
            }
            if (!(x.min < x.max)) {
                e.push({ field: `valores.${k}.min`, message: 'El mínimo debe ser menor que el máximo' })
            }
            if (x.aviso_margen < 0 || x.min + x.aviso_margen > x.max) {
                e.push({
                    field: `valores.${k}.aviso_margen`,
                    message: 'El margen de aviso no cabe entre el mínimo y el máximo',
                })
            }
        }
        if (!l.tx || !numero(l.tx.min) || !numero(l.tx.max) || !(l.tx.min < l.tx.max)) {
            e.push({ field: 'valores.tx.min', message: 'El mínimo debe ser menor que el máximo' })
        }
        if (
            !l.temperatura ||
            !numero(l.temperatura.aviso) ||
            !(l.temperatura.aviso < l.temperatura.critico)
        ) {
            e.push({ field: 'valores.temperatura.aviso', message: 'El aviso debe ser menor que el crítico' })
        }
        return e
    }
    const l = valores as LimitesInalambrico
    for (const k of ['rssi', 'snr', 'ccq'] as const) {
        const x = l[k]
        if (!x || !numero(x.bien) || !numero(x.mal) || !(x.mal < x.bien)) {
            e.push({ field: `valores.${k}.mal`, message: 'El valor «mal» debe ser menor que el de «bien»' })
        }
    }
    return e
}
