import type { Schema } from '@argosisp/contracts'
import Decimal from 'decimal.js'
import * as z from 'zod'

type PagoCaja = Schema<'Pago'>
type EgresoCaja = Pick<Schema<'Egreso'>, 'metodo' | 'estado' | 'turno_id' | 'monto'>

/** Billetes y monedas de quetzal, de mayor a menor (en string para no usar `number` con dinero). */
export const DENOMINACIONES: { valor: string, etiqueta: string, tipo: 'billete' | 'moneda' }[] = [
    { valor: '200', etiqueta: 'Q 200', tipo: 'billete' },
    { valor: '100', etiqueta: 'Q 100', tipo: 'billete' },
    { valor: '50', etiqueta: 'Q 50', tipo: 'billete' },
    { valor: '20', etiqueta: 'Q 20', tipo: 'billete' },
    { valor: '10', etiqueta: 'Q 10', tipo: 'billete' },
    { valor: '5', etiqueta: 'Q 5', tipo: 'billete' },
    { valor: '1', etiqueta: 'Q 1', tipo: 'moneda' },
    { valor: '0.50', etiqueta: '50 ¢', tipo: 'moneda' },
    { valor: '0.25', etiqueta: '25 ¢', tipo: 'moneda' },
    { valor: '0.10', etiqueta: '10 ¢', tipo: 'moneda' },
    { valor: '0.05', etiqueta: '5 ¢', tipo: 'moneda' },
    { valor: '0.01', etiqueta: '1 ¢', tipo: 'moneda' },
]

/** Total contado a partir de cantidades por denominación (`{ '200': 3, '0.25': 4 }`). */
export function totalDenominaciones(cantidades: Record<string, number | null | undefined>): Decimal {
    return DENOMINACIONES.reduce((suma, d) => {
        const cantidad = cantidades[d.valor]
        return Number.isInteger(cantidad) && (cantidad ?? 0) > 0 ? suma.plus(new Decimal(d.valor).times(cantidad ?? 0)) : suma
    }, new Decimal(0))
}

/** Cobros que entran al efectivo de la caja: método `caja` y no anulados. */
export function cobrosEnEfectivo(pagos: readonly PagoCaja[]): PagoCaja[] {
    return pagos.filter(p => p.metodo === 'caja' && p.estado !== 'anulado')
}

/** Egresos que salieron del efectivo de este turno: método `caja`, del turno y no anulados. */
export function egresosEnEfectivo<T extends EgresoCaja>(egresos: readonly T[], turnoId: number): T[] {
    return egresos.filter(e => e.metodo === 'caja' && e.turno_id === turnoId && e.estado === 'registrado')
}

/**
 * Esperado provisional, con la misma regla que `CerrarCaja` (A3): fondo inicial + cobros en
 * efectivo del turno − egresos en efectivo del turno. Solo se calcula con los dos datos leídos;
 * la API calcula el oficial al cerrar.
 */
export function esperadoProvisional(fondoInicial: string, pagos: readonly PagoCaja[], egresos: readonly EgresoCaja[], turnoId: number): Decimal {
    const cobrado = cobrosEnEfectivo(pagos).reduce((suma, p) => suma.plus(p.monto), new Decimal(fondoInicial))
    return egresosEnEfectivo(egresos, turnoId).reduce((suma, e) => suma.minus(e.monto), cobrado)
}

/** Color de una diferencia de arqueo: exacto verde, faltante rojo, sobrante ámbar. */
export function colorDiferencia(diferencia: string | Decimal | null): 'success' | 'error' | 'warning' | 'neutral' {
    if (diferencia === null) {
        return 'neutral'
    }
    const valor = new Decimal(diferencia)
    if (valor.isZero()) {
        return 'success'
    }
    return valor.isNegative() ? 'error' : 'warning'
}

/** Icono de la diferencia del arqueo: cuadra, faltante o sobrante (siempre junto al texto). */
export function iconoDiferencia(diferencia: string | Decimal | null): string {
    if (diferencia === null) {
        return 'i-lucide-circle-help'
    }
    const valor = new Decimal(diferencia)
    if (valor.isZero()) {
        return 'i-lucide-circle-check'
    }
    return valor.isNegative() ? 'i-lucide-circle-minus' : 'i-lucide-circle-plus'
}

export function etiquetaDiferencia(diferencia: string | Decimal): string {
    const valor = new Decimal(diferencia)
    if (valor.isZero()) {
        return 'Cuadra'
    }
    return valor.isNegative() ? `Faltante ${formatearQuetzales(valor.abs())}` : `Sobrante ${formatearQuetzales(valor)}`
}

const MONTO = /^\d{1,12}(\.\d{1,2})?$/

type MotivoAperturaCaja = NonNullable<Schema<'CajaTurno'>['motivo_apertura']>

/**
 * Motivos de una diferencia al abrir la caja, como `NOMBRES_MOTIVO_APERTURA` de la API (la ventana
 * usa los de `GET /cajas/:id/apertura`; estos sirven cuando no se pudo leer y para mostrar el
 * motivo de un turno ya abierto).
 */
export const MOTIVOS_APERTURA: { codigo: MotivoAperturaCaja, nombre: string }[] = [
    { codigo: 'falto_al_cerrar', nombre: 'Faltó al cerrar el turno anterior' },
    { codigo: 'se_tomo_cambio', nombre: 'Se tomó cambio' },
    { codigo: 'error_al_contar', nombre: 'Error al contar' },
    { codigo: 'otro', nombre: 'Otro' },
]

export function nombreMotivoApertura(codigo: string | null | undefined): string | null {
    return MOTIVOS_APERTURA.find(m => m.codigo === codigo)?.nombre ?? null
}

/** «− Q 20.00», «+ Q 2.00» o «Q 0.00»: una diferencia con su signo, para leerla de un vistazo. */
export function diferenciaConSigno(diferencia: string | Decimal): string {
    const valor = new Decimal(diferencia)
    if (valor.isZero()) {
        return formatearQuetzales('0.00')
    }
    return `${valor.isNegative() ? '−' : '+'} ${formatearQuetzales(valor.abs())}`
}

/**
 * Cómo abrió el turno (diseño «Abrir y cerrar caja», 16 dic): «abriste con lo que dejó el turno
 * anterior» o «abrió con − Q 20.00 · Faltó al cerrar el turno anterior». null en turnos de antes.
 */
export function textoApertura(turno: { diferencia_apertura?: string | null, motivo_apertura?: string | null }, tuyo: boolean): string | null {
    if (turno.diferencia_apertura === undefined || turno.diferencia_apertura === null) {
        return null
    }
    const verbo = tuyo ? 'abriste' : 'abrió'
    if (new Decimal(turno.diferencia_apertura).isZero()) {
        return `${verbo} con lo que debía haber`
    }
    const motivo = nombreMotivoApertura(turno.motivo_apertura)
    return `${verbo} con ${diferenciaConSigno(turno.diferencia_apertura)}${motivo ? ` · ${motivo}` : ''}`
}

/**
 * Espejo de `cerrarCajaValidator`: `contado` con hasta 2 decimales y `motivo` de 3 a 500. El
 * motivo es obligatorio si hay diferencia; `esperado` es el provisional del panel (`null` si no
 * se pudo calcular: entonces la API decide y responde 422 si falta).
 */
export function esquemaCierre(esperado: Decimal | null) {
    return z.object({
        contado: z.string().trim().regex(MONTO, 'Escribe un monto con hasta 2 decimales, sin comas (ej. 1450.00)'),
        motivo: z.string().trim().max(500, 'Máximo 500 caracteres'),
    }).superRefine((datos, ctx) => {
        if (datos.motivo && datos.motivo.length < 3) {
            ctx.addIssue({ code: 'custom', path: ['motivo'], message: 'Al menos 3 caracteres' })
        }
        if (esperado && MONTO.test(datos.contado) && !new Decimal(datos.contado).equals(esperado) && !datos.motivo) {
            ctx.addIssue({ code: 'custom', path: ['motivo'], message: 'Hay diferencia: explica el motivo' })
        }
    })
}

export type DatosCierreFormulario = z.output<ReturnType<typeof esquemaCierre>>

/**
 * Conteo del efectivo por denominación del tablero NuevoCierreCaja: billetes de Q200 a Q1 y
 * monedas de Q1 a 1¢. Q1 existe en billete y en moneda; la API recibe un solo `1` con la suma.
 * `tono`: color de la ficha de cada billete (como su color real), con su versión oscura.
 */
export const DENOMINACIONES_CONTEO: { clave: string, valor: string, etiqueta: string, tipo: 'billete' | 'moneda', tono: string }[] = [
    { clave: 'b200', valor: '200', etiqueta: 'Q 200', tipo: 'billete', tono: 'bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200' },
    { clave: 'b100', valor: '100', etiqueta: 'Q 100', tipo: 'billete', tono: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200' },
    { clave: 'b50', valor: '50', etiqueta: 'Q 50', tipo: 'billete', tono: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200' },
    { clave: 'b20', valor: '20', etiqueta: 'Q 20', tipo: 'billete', tono: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200' },
    { clave: 'b10', valor: '10', etiqueta: 'Q 10', tipo: 'billete', tono: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-200' },
    { clave: 'b5', valor: '5', etiqueta: 'Q 5', tipo: 'billete', tono: 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200' },
    { clave: 'b1', valor: '1', etiqueta: 'Q 1', tipo: 'billete', tono: 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200' },
    { clave: 'm1', valor: '1', etiqueta: 'Q 1.00', tipo: 'moneda', tono: 'bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200' },
    { clave: 'm0.50', valor: '0.50', etiqueta: '50 ¢', tipo: 'moneda', tono: 'bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200' },
    { clave: 'm0.25', valor: '0.25', etiqueta: '25 ¢', tipo: 'moneda', tono: 'bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200' },
    { clave: 'm0.10', valor: '0.10', etiqueta: '10 ¢', tipo: 'moneda', tono: 'bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200' },
    { clave: 'm0.05', valor: '0.05', etiqueta: '5 ¢', tipo: 'moneda', tono: 'bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200' },
    { clave: 'm0.01', valor: '0.01', etiqueta: '1 ¢', tipo: 'moneda', tono: 'bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200' },
]

export type ConteoEfectivo = Record<string, number | null | undefined>

/** Total del conteo (`{ b200: 2, 'm0.25': 4 }`), con `decimal.js`. */
export function totalConteo(conteo: ConteoEfectivo): Decimal {
    return DENOMINACIONES_CONTEO.reduce((suma, d) => {
        const cantidad = conteo[d.clave]
        return Number.isInteger(cantidad) && (cantidad ?? 0) > 0 ? suma.plus(new Decimal(d.valor).times(cantidad ?? 0)) : suma
    }, new Decimal(0))
}

/** `denominaciones[]` de `POST /cajas/:id/cerrar`: una por valor (Q1 billete + moneda juntos), solo las contadas. */
export type ValorDenominacion = '200' | '100' | '50' | '20' | '10' | '5' | '1' | '0.50' | '0.25' | '0.10' | '0.05' | '0.01'

export function denominacionesDelConteo(conteo: ConteoEfectivo): { valor: ValorDenominacion, cantidad: number }[] {
    const porValor = new Map<string, number>()
    for (const d of DENOMINACIONES_CONTEO) {
        const cantidad = conteo[d.clave]
        if (Number.isInteger(cantidad) && (cantidad ?? 0) > 0) {
            porValor.set(d.valor, (porValor.get(d.valor) ?? 0) + (cantidad ?? 0))
        }
    }
    return DENOMINACIONES.filter(d => porValor.has(d.valor)).map(d => ({ valor: d.valor as ValorDenominacion, cantidad: porValor.get(d.valor) ?? 0 }))
}

/** Etiqueta corta de una diferencia de arqueo: «Cuadra», «Falta Q 87.00» o «Sobra Q 2.00». */
export function etiquetaCuadre(diferencia: string | Decimal): string {
    const valor = new Decimal(diferencia)
    if (valor.isZero()) {
        return 'Cuadra'
    }
    return `${valor.isNegative() ? 'Falta' : 'Sobra'} ${formatearQuetzales(valor.abs())}`
}

/**
 * Cuánto queda de fondo y cuánto se entrega al cerrar un turno (como `CerrarCaja` sin
 * `fondo_siguiente`, B1): queda el fondo fijo de la caja, o todo lo contado si no alcanza.
 */
export function repartoCierre(contado: Decimal, fondoFijo: Decimal): { fondo: Decimal, entrega: Decimal } {
    const fondo = Decimal.min(fondoFijo, contado)
    return { fondo, entrega: contado.minus(fondo) }
}

/** «Marta Gómez · Supervisora»: el nombre y el rol (o roles) por el que puede recibir efectivo. */
export function etiquetaReceptor(receptor: { nombre: string, rol: string }): string {
    const rol = receptor.rol.trim().replace(/_/g, ' ')
    return rol ? `${receptor.nombre} · ${rol.charAt(0).toUpperCase()}${rol.slice(1)}` : receptor.nombre
}

const formatoDiaSemana = new Intl.DateTimeFormat('es-GT', { timeZone: ZONA_HORARIA, weekday: 'short' })

/** «mar 16 dic · 07:58» en hora de Guatemala: cuándo se abre la caja (encabezado de abrir). */
export function momentoEncabezado(instante: Date | string): string {
    const fecha = instante instanceof Date ? instante : new Date(instante)
    const dia = formatoDiaSemana.format(fecha).replace('.', '')
    return `${dia} ${formatearFechaCorta(fecha, fecha)} · ${formatearHora(fecha)}`
}

/** «8 h 44 min» desde que se abrió el turno. */
export function duracionTurno(desde: string, ahora: Date = new Date()): string {
    const minutos = Math.max(0, Math.round((ahora.getTime() - new Date(desde).getTime()) / 60_000))
    return `${Math.floor(minutos / 60)} h ${minutos % 60} min`
}

/** «hoy a las 07:52», «ayer a las 17:04» o «el 14 dic a las 17:04» (Guatemala): quién abrió o cerró una caja y cuándo. */
export function cuandoTurno(instante: string, ahora: Date = new Date()): string {
    const dia = fechaGuatemala(instante)
    const hoy = hoyGuatemala(ahora)
    const ayer = hoyGuatemala(new Date(ahora.getTime() - 86_400_000))
    const hora = formatearHora(instante)
    if (dia === hoy) {
        return `hoy a las ${hora}`
    }
    return dia === ayer ? `ayer a las ${hora}` : `el ${formatearFechaCorta(instante, ahora)} a las ${hora}`
}

/**
 * Id del aviso de la esquina de abrir o cerrar caja: uno a la vez. El de una diferencia es sólido y
 * no se cierra solo; al abrir otra vez la ventana de abrir o cerrar se quita, para que no tape su pie.
 */
export const AVISO_TURNO = 'caja-turno'

/**
 * En el teléfono la ventana es a pantalla completa y el aviso sólido taparía las acciones del
 * resultado: ahí el aviso sale al cerrar la ventana (el resultado ya dice lo mismo).
 */
export function avisoAlCerrarVentana(): boolean {
    return import.meta.client && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 639px)').matches
}
