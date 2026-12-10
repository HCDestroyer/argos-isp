import type { Problem, Schema } from '@argosisp/contracts'
import type { RutasFixture, SolicitudFixture } from '~/utils/fetchFixtures'
import { bd } from '../bd'
import { conIdempotencia, conPermiso, cuerpoObjeto, datosInvalidos, problemaTipado, registrarAccion } from '../comun'
import { VALORES_FABRICA } from './datos'

type Valores = Schema<'ValoresLimitesSenal'>

/**
 * Límites de la señal como la API de A6 (`contratos/equipos-olt-acs.md` §10.14): efectivos de la
 * empresa por tecnología, cambiar (409 por versión, 422 por nivel ajeno, nivel fijo del perfil o rango
 * sin sentido) y restablecer al estándar. Solo admin.
 */
const PERFILES = { fibra: ['clase_b_plus', 'clase_c_plus', 'personalizado'], inalambrico: ['estandar', 'personalizado'] } as const
const NIVELES = { fibra: ['rx_onu', 'rx_olt', 'tx', 'temperatura', 'catv_rx'], inalambrico: ['rssi', 'snr', 'ccq'] } as const
/** Con un perfil del estándar solo se editan estos (fibra). */
const EDITABLES_CLASE = ['temperatura', 'catv_rx']

export function limitesDe(tecnologia: 'fibra' | 'inalambrico'): Schema<'LimitesSenal'> {
    const fila = bd.limitesSenal.find(l => l.tecnologia === tecnologia)
    if (!fila) {
        throw new Error(`Sin límites de ${tecnologia} en los fixtures`)
    }
    return fila
}

type EstadoNivel = 'bien' | 'aviso' | 'mal' | 'saturada' | null

/** Como el servidor: recepción bajo `min` mal, hasta `min + aviso_margen` aviso, sobre `max` saturada. */
function recepcion(v: number | null, r: { min: number, max: number, aviso_margen: number } | undefined): EstadoNivel {
    if (v === null || !r) {
        return null
    }
    return v > r.max ? 'saturada' : v < r.min ? 'mal' : v < r.min + r.aviso_margen ? 'aviso' : 'bien'
}

/** Los estados de la señal de fibra con los límites de la empresa (los usa el diagnóstico). */
export function evaluarFibra(s: { rx_onu_dbm: number | null, rx_olt_dbm: number | null, tx_dbm: number | null, temperatura_c: number | null, catv_rx_dbm: number | null }) {
    const l = limitesDe('fibra')
    const v = l.valores
    const tx: EstadoNivel = s.tx_dbm === null || !v.tx ? null : s.tx_dbm < v.tx.min || s.tx_dbm > v.tx.max ? 'aviso' : 'bien'
    const t = s.temperatura_c
    const temperatura: EstadoNivel = t === null || !v.temperatura ? null : t >= v.temperatura.critico ? 'mal' : t >= v.temperatura.aviso ? 'aviso' : 'bien'
    const catv = recepcion(s.catv_rx_dbm, v.catv_rx)
    return {
        estados: { rx_onu: recepcion(s.rx_onu_dbm, v.rx_onu), rx_olt: recepcion(s.rx_olt_dbm, v.rx_olt), tx, temperatura, catv_rx: catv === 'saturada' ? 'aviso' as const : catv },
        limites: { tecnologia: l.tecnologia, perfil: l.perfil, origen: l.origen, valores: structuredClone(l.valores) },
    }
}

function rangoInvalido(nivel: string, valor: unknown): NonNullable<Problem['errors']>[number] | null {
    if (typeof valor !== 'object' || valor === null) {
        return { field: `valores.${nivel}`, message: 'Escribe los valores de este nivel' }
    }
    const r = valor as Record<string, unknown>
    const numeros = Object.values(r).every(x => typeof x === 'number' && Number.isFinite(x))
    if (!numeros) {
        return { field: `valores.${nivel}`, message: 'Deben ser números' }
    }
    if ('min' in r && 'max' in r && (r.min as number) >= (r.max as number)) {
        return { field: `valores.${nivel}.min`, message: `Debe ser menor que «Saturada sobre» (${String(r.max)})` }
    }
    if ('aviso_margen' in r && ((r.aviso_margen as number) < 0 || (r.aviso_margen as number) > 10)) {
        return { field: `valores.${nivel}.aviso_margen`, message: 'El margen de aviso va de 0 a 10 dB' }
    }
    if ('aviso' in r && 'critico' in r && (r.aviso as number) >= (r.critico as number)) {
        return { field: `valores.${nivel}.aviso`, message: 'Debe ser menor que la temperatura crítica' }
    }
    if ('bien' in r && 'mal' in r && (r.bien as number) <= (r.mal as number)) {
        return { field: `valores.${nivel}.mal`, message: 'Debe ser menor que «Bien desde»' }
    }
    return null
}

function tecnologiaDe(cuerpo: Record<string, unknown>): 'fibra' | 'inalambrico' | null {
    return cuerpo.tecnologia === 'fibra' || cuerpo.tecnologia === 'inalambrico' ? cuerpo.tecnologia : null
}

function conflicto(): ReturnType<typeof problemaTipado> {
    return problemaTipado(409, 'conflicto_version', 'Otro usuario cambió los límites', 'Vuelve a cargarlos y repite el cambio.')
}

function guardar(solicitud: SolicitudFixture, accion: string, fila: Schema<'LimitesSenal'>, perfil: Schema<'LimitesSenal'>['perfil'], valores: Valores) {
    fila.perfil = perfil
    fila.valores = valores
    fila.origen = 'empresa'
    fila.version += 1
    fila.actualizado_en = new Date().toISOString()
    registrarAccion(solicitud, accion, { tipo: 'limites_senal', id: fila.tecnologia === 'fibra' ? 1 : 2 }, { tecnologia: fila.tecnologia, perfil })
    return { status: 200, cuerpo: structuredClone(fila) }
}

export const rutasLimitesSenal: RutasFixture = {
    'GET /api/v1/integraciones/equipos/limites-senal': conPermiso('servicios.ver_equipo', (solicitud) => {
        const tecnologia = solicitud.query.get('tecnologia')
        const data = bd.limitesSenal.filter(l => !tecnologia || l.tecnologia === tecnologia)
        return { status: 200, cuerpo: { data: structuredClone(data) } }
    }),

    'POST /api/v1/integraciones/equipos/limites-senal': conPermiso('limites_senal.cambiar', conIdempotencia((solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const tecnologia = tecnologiaDe(cuerpo)
        if (!tecnologia) {
            return datosInvalidos([{ field: 'tecnologia', message: 'Elige fibra o inalámbrico' }])
        }
        const fila = limitesDe(tecnologia)
        if (cuerpo.version !== fila.version) {
            return conflicto()
        }
        const perfil = cuerpo.perfil
        if (!(PERFILES[tecnologia] as readonly unknown[]).includes(perfil)) {
            return datosInvalidos([{ field: 'perfil', message: 'Ese perfil no es de esta tecnología' }])
        }
        const elegido = perfil as Schema<'LimitesSenal'>['perfil']
        const base: Valores = elegido === 'personalizado' ? structuredClone(fila.valores) : structuredClone(VALORES_FABRICA[elegido as 'clase_b_plus' | 'clase_c_plus' | 'estandar'])
        if (elegido !== 'personalizado' && tecnologia === 'fibra') {
            // Al pasar de un perfil a otro se conservan la temperatura y el CATV que ya tenía la empresa.
            base.temperatura = structuredClone(fila.valores.temperatura)
            base.catv_rx = structuredClone(fila.valores.catv_rx)
        }
        const valores = typeof cuerpo.valores === 'object' && cuerpo.valores !== null ? cuerpo.valores as Record<string, unknown> : {}
        const errores: NonNullable<Problem['errors']> = []
        for (const [nivel, valor] of Object.entries(valores)) {
            if (!(NIVELES[tecnologia] as readonly string[]).includes(nivel)) {
                errores.push({ field: `valores.${nivel}`, message: 'Ese nivel no es de esta tecnología' })
                continue
            }
            if (elegido !== 'personalizado' && !EDITABLES_CLASE.includes(nivel)) {
                errores.push({ field: `valores.${nivel}`, message: 'Con un perfil del estándar este nivel es fijo' })
                continue
            }
            const error = rangoInvalido(nivel, valor)
            if (error) {
                errores.push(error)
                continue
            }
            Object.assign(base, { [nivel]: valor })
        }
        if (errores.length) {
            return datosInvalidos(errores)
        }
        return guardar(solicitud, 'limites_senal.cambiar', fila, elegido, base)
    })),

    'POST /api/v1/integraciones/equipos/limites-senal/restablecer': conPermiso('limites_senal.restablecer', conIdempotencia((solicitud) => {
        const cuerpo = cuerpoObjeto(solicitud)
        const tecnologia = tecnologiaDe(cuerpo)
        if (!tecnologia) {
            return datosInvalidos([{ field: 'tecnologia', message: 'Elige fibra o inalámbrico' }])
        }
        const fila = limitesDe(tecnologia)
        if (cuerpo.version !== fila.version) {
            return conflicto()
        }
        const perfil = tecnologia === 'fibra' ? 'clase_b_plus' : 'estandar'
        return guardar(solicitud, 'limites_senal.restablecer', fila, perfil, structuredClone(VALORES_FABRICA[perfil]))
    })),
}
