import type { Log } from './dispatcher.ts'

const NIVELES = ['debug', 'info', 'warn', 'error', 'silent'] as const
type Nivel = (typeof NIVELES)[number]

/** Claves que nunca salen al log con su valor (secret del router, claves, tokens). */
export const CLAVE_SENSIBLE = /secret|password|passwd|pass_ppp|token|authorization|clave/i

/** Copia de `valor` con lo sensible como `***` (objetos y listas anidados). */
export function enmascarar(valor: unknown, profundidad = 0): unknown {
    if (profundidad > 8 || valor === null || typeof valor !== 'object') return valor
    if (Array.isArray(valor)) return valor.map((v) => enmascarar(v, profundidad + 1))
    const salida: Record<string, unknown> = {}
    for (const [clave, v] of Object.entries(valor)) {
        salida[clave] = CLAVE_SENSIBLE.test(clave) ? '***' : enmascarar(v, profundidad + 1)
    }
    return salida
}

/** Log JSON a stdout, una línea por evento. Lo sensible sale como `***` (`enmascarar`). */
export function crearLog(nivel = 'info'): Log {
    const minimo = Math.max(0, NIVELES.indexOf(nivel as Nivel))
    const escribir = (level: Nivel, obj: object, msg: string) => {
        if (NIVELES.indexOf(level) < minimo) return
        const datos = enmascarar(obj) as object
        console.log(JSON.stringify({ level, time: new Date().toISOString(), servicio: 'coa', ...datos, msg }))
    }
    return {
        info: (obj, msg) => escribir('info', obj, msg),
        warn: (obj, msg) => escribir('warn', obj, msg),
        error: (obj, msg) => escribir('error', obj, msg),
    }
}
