import { DateTime, Settings } from 'luxon'
import { ZONA_NEGOCIO } from '#ledger/fechas'

/**
 * Reloj simulado de `demo:operacion`: corre la historia de la operación (6 meses) día por día,
 * así que las acciones de dominio tienen que "creer" que hoy es el día simulado.
 *
 * Las acciones toman la fecha de negocio de JavaScript (`hoyGuatemala()`, `new Date()`,
 * `DateTime.now()`): fecha contable de los asientos, periodo y vencimiento de las facturas, corte,
 * promesas. Este módulo cambia `globalThis.Date` por una subclase que suma un desfase a "ahora" y
 * apunta `Settings.now` de Luxon al mismo reloj. Con argumentos, `new Date(x)` se comporta igual
 * que siempre.
 *
 * Lo que sale de Postgres (`now()`: `created_at`, `audit.acciones.created_at`, `abierto_en` de los
 * turnos) queda con la hora real de la carga: la auditoría dice la verdad sobre cuándo se escribió.
 *
 * Solo para la consola de demostración: el comando se niega a correr con `NODE_ENV=production` y
 * restaura el reloj real al terminar (`restaurarReloj`). El desfase solo cambia entre operaciones
 * (nunca con una consulta en vuelo), así los plazos del pool de conexiones no ven un salto.
 */

const DateReal = globalThis.Date
let desfaseMs = 0
let instalado = false

class DateSimulado extends DateReal {
    constructor(...args: unknown[]) {
        if (args.length === 0) super(DateReal.now() + desfaseMs)
        else super(...(args as [string | number | Date]))
    }

    static now(): number {
        return DateReal.now() + desfaseMs
    }
}

function instalar() {
    if (instalado) return
    globalThis.Date = DateSimulado as DateConstructor
    Settings.now = () => DateReal.now() + desfaseMs
    instalado = true
}

/** Fija "ahora" en el instante dado (el reloj sigue corriendo desde ahí). */
export function fijarAhora(instante: Date | number): void {
    instalar()
    desfaseMs = new DateReal(instante).getTime() - DateReal.now()
}

/** "Ahora" = ese día de Guatemala a esa hora local (HH:MM), sin pasar del instante real. */
export function fijarDia(dia: string, hora = '09:00'): void {
    const [h, m] = hora.split(':').map(Number)
    const instante = DateTime.fromISO(dia, { zone: ZONA_NEGOCIO }).set({
        hour: h,
        minute: m,
        second: 0,
        millisecond: 0,
    })
    // nunca después del instante real: hoy, la historia llega como mucho hasta "ahora"
    fijarAhora(Math.min(instante.toMillis(), DateReal.now()))
}

/** Vuelve al reloj real y quita el parche. */
export function restaurarReloj(): void {
    desfaseMs = 0
    if (!instalado) return
    globalThis.Date = DateReal
    Settings.now = () => DateReal.now()
    instalado = false
}

/** Instante real (sin desfase), para medir duraciones. */
export function ahoraReal(): number {
    return DateReal.now()
}

/** Día de hoy real en Guatemala (YYYY-MM-DD), con independencia del reloj simulado. */
export function hoyReal(): string {
    return DateTime.fromMillis(DateReal.now()).setZone(ZONA_NEGOCIO).toISODate()!
}
