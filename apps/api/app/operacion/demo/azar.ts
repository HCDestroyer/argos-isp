/**
 * Generador pseudoaleatorio con semilla (mulberry32) para `demo:operacion`: la misma `--semilla`
 * produce la misma operación (nombres, planes, comportamiento de pago, fechas).
 */
export class Azar {
    #estado: number

    constructor(semilla: number) {
        this.#estado = semilla >>> 0 || 0x9e3779b9
    }

    /** Número en [0, 1). */
    siguiente(): number {
        this.#estado = (this.#estado + 0x6d2b79f5) >>> 0
        let t = this.#estado
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }

    /** Entero en [min, max]. */
    entero(min: number, max: number): number {
        return min + Math.floor(this.siguiente() * (max - min + 1))
    }

    /** true con probabilidad p. */
    probable(p: number): boolean {
        return this.siguiente() < p
    }

    elegir<T>(lista: readonly T[]): T {
        return lista[Math.floor(this.siguiente() * lista.length)]!
    }

    /** Elige con pesos: `[[valor, peso], ...]`. */
    ponderado<T>(opciones: ReadonlyArray<readonly [T, number]>): T {
        const total = opciones.reduce((s, [, p]) => s + p, 0)
        let r = this.siguiente() * total
        for (const [valor, peso] of opciones) {
            r -= peso
            if (r < 0) return valor
        }
        return opciones.at(-1)![0]
    }

    /** Desplazamiento en grados de hasta `km` kilómetros (aprox.) para coordenadas. */
    cerca(lat: number, lon: number, km: number): string {
        const dLat = ((this.siguiente() * 2 - 1) * km) / 111
        const dLon = ((this.siguiente() * 2 - 1) * km) / (111 * Math.cos((lat * Math.PI) / 180))
        return `${(lat + dLat).toFixed(6)},${(lon + dLon).toFixed(6)}`
    }

    /** Generador hijo independiente (para que un cambio en una fase no mueva las demás). */
    derivar(etiqueta: string): Azar {
        let h = this.#estado ^ 0x811c9dc5
        for (const c of etiqueta) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193)
        return new Azar(h >>> 0)
    }
}
