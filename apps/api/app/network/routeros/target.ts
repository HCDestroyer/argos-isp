/**
 * `target` de las colas simples (`/queue/simple`): tope de elementos y agregado exacto.
 *
 * RouterOS 7 rechaza una cola simple con más de 128 elementos en `target` (`Bad Request: value of target
 * should have no more than 128 elements`, visto en un router real el 23 dic 2026 al reconciliar un padre de
 * plan con más de 128 hijas). Nada de lo que arma ArgosIsp puede mandar más: quien construye un `target`
 * pasa por `agregarTarget` y, si aun así excede `MAX_ELEMENTOS_TARGET`, decide qué hacer (el padre de un
 * plan se parte en grupos (`grupos_padre.ts`; queda `target_maximo` para lo que partir no resuelve); el
 * padre del router se ensancha a las redes del router si las cubren; el bypass del portal, que solo toma paquetes
 * marcados, se ensancha). El RouterOS falso (`falso.ts`) rechaza igual que el real.
 *
 * Agregado exacto: las direcciones (IPv4 e IPv6 por separado) se colapsan en el mínimo de prefijos CIDR que
 * cubren **exactamente** las mismas direcciones (sin duplicados, sin prefijos contenidos en otro, hermanos
 * contiguos unidos: `10.0.0.0/32` + `10.0.0.1/32` → `10.0.0.0/31`). Nunca se cubre una dirección que no
 * estaba en la lista. Las interfaces (`<pppoe-usuario>`, `ether1`) se conservan tal cual, sin repetir.
 * Un elemento que no cambió se devuelve con su texto original y el orden es el de la primera aparición,
 * así que una lista sin nada que colapsar sale igual que con `new Set` (no provoca reescrituras).
 */

/** Tope de elementos del `target` de una cola simple en RouterOS 7 (el router rechaza la cola si pasa). */
export const MAX_ELEMENTOS_TARGET = 128

interface Prefijo {
    v6: boolean
    red: bigint
    largo: number
    /** Primera posición de la lista original que cubre (para conservar el orden). */
    orden: number
    /** Texto original si el prefijo vino tal cual en la lista. */
    texto: string | null
}

const BITS = { v4: 32, v6: 128 }

function parsearV4(texto: string): bigint | null {
    const partes = texto.split('.')
    if (partes.length !== 4) return null
    let valor = 0n
    for (const p of partes) {
        if (!/^\d{1,3}$/.test(p) || Number(p) > 255) return null
        valor = (valor << 8n) | BigInt(Number(p))
    }
    return valor
}

function parsearV6(texto: string): bigint | null {
    let t = texto.toLowerCase()
    // IPv4 embebida al final (`::ffff:10.0.0.1`).
    const v4 = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(t)
    if (v4) {
        const n = parsearV4(v4[2]!)
        if (n === null) return null
        t = `${v4[1]}${((n >> 16n) & 0xffffn).toString(16)}:${(n & 0xffffn).toString(16)}`
    }
    const dobles = t.split('::')
    if (dobles.length > 2) return null
    const izquierda = dobles[0] ? dobles[0].split(':') : []
    const derecha = dobles.length === 2 && dobles[1] ? dobles[1].split(':') : []
    const faltan = 8 - izquierda.length - derecha.length
    if (dobles.length === 1 ? faltan !== 0 : faltan < 1) return null
    const grupos = [...izquierda, ...Array<string>(dobles.length === 2 ? faltan : 0).fill('0'), ...derecha]
    let valor = 0n
    for (const g of grupos) {
        if (!/^[0-9a-f]{1,4}$/.test(g)) return null
        valor = (valor << 16n) | BigInt(Number.parseInt(g, 16))
    }
    return valor
}

/** Prefijo de un elemento del `target`, o null si es una interfaz (o algo que no es una dirección). */
function parsear(texto: string, orden: number): Prefijo | null {
    const [direccion, largoTexto, ...resto] = texto.trim().split('/')
    if (!direccion || resto.length > 0) return null
    const v6 = direccion.includes(':')
    const red = v6 ? parsearV6(direccion) : parsearV4(direccion)
    if (red === null) return null
    const bits = v6 ? BITS.v6 : BITS.v4
    if (largoTexto !== undefined && !/^\d{1,3}$/.test(largoTexto)) return null
    const largo = largoTexto === undefined ? bits : Number(largoTexto)
    if (largo > bits) return null
    return { v6, red: red & mascara(largo, bits), largo, orden, texto }
}

function mascara(largo: number, bits: number): bigint {
    const todos = (1n << BigInt(bits)) - 1n
    return largo === 0 ? 0n : (todos >> BigInt(bits - largo)) << BigInt(bits - largo)
}

function formatearV4(red: bigint): string {
    return [24n, 16n, 8n, 0n].map((d) => String((red >> d) & 0xffn)).join('.')
}

/** Forma corta de RFC 5952 (minúsculas, sin ceros a la izquierda, `::` en la racha de ceros más larga). */
function formatearV6(red: bigint): string {
    const grupos = Array.from({ length: 8 }, (_, i) => Number((red >> BigInt(112 - i * 16)) & 0xffffn))
    let mejor = { inicio: -1, largo: 0 }
    for (let i = 0; i < 8;) {
        if (grupos[i] !== 0) {
            i++
            continue
        }
        let j = i
        while (j < 8 && grupos[j] === 0) j++
        if (j - i > mejor.largo && j - i > 1) mejor = { inicio: i, largo: j - i }
        i = j
    }
    const hex = grupos.map((g) => g.toString(16))
    if (mejor.inicio < 0) return hex.join(':')
    const izq = hex.slice(0, mejor.inicio).join(':')
    const der = hex.slice(mejor.inicio + mejor.largo).join(':')
    return `${izq}::${der}`
}

function formatear(p: Prefijo): string {
    if (p.texto !== null) return p.texto
    return `${p.v6 ? formatearV6(p.red) : formatearV4(p.red)}/${p.largo}`
}

/** Colapsa los prefijos de una familia en el mínimo equivalente (exacto). */
function colapsar(prefijos: Prefijo[], bits: number): Prefijo[] {
    // 1. Sin repetidos ni contenidos: ordenados por red y largo, uno contenido en el anterior se descarta.
    const ordenados = [...prefijos].sort((a, b) =>
        a.red < b.red ? -1 : a.red > b.red ? 1 : a.largo - b.largo,
    )
    const sueltos: Prefijo[] = []
    for (const p of ordenados) {
        const ultimo = sueltos.at(-1)
        if (ultimo && (p.red & mascara(ultimo.largo, bits)) === ultimo.red) {
            // Contenido (o igual): el que queda conserva la primera aparición; si eran iguales, el texto
            // del primero que apareció.
            if (p.orden < ultimo.orden) {
                ultimo.orden = p.orden
                if (p.largo === ultimo.largo) ultimo.texto = p.texto
            }
            continue
        }
        sueltos.push({ ...p })
    }
    // 2. Hermanos contiguos (misma longitud, mismo padre): se unen en el padre, del más largo al más corto.
    const porLargo = new Map<number, Map<bigint, Prefijo>>()
    for (const p of sueltos) {
        const m = porLargo.get(p.largo) ?? new Map<bigint, Prefijo>()
        m.set(p.red, p)
        porLargo.set(p.largo, m)
    }
    for (let largo = bits; largo > 0; largo--) {
        const nivel = porLargo.get(largo)
        if (!nivel) continue
        const bit = 1n << BigInt(bits - largo)
        for (const [red, p] of [...nivel]) {
            if (!nivel.has(red) || (red & bit) !== 0n) continue
            const hermano = nivel.get(red | bit)
            if (!hermano) continue
            nivel.delete(red)
            nivel.delete(red | bit)
            const arriba = porLargo.get(largo - 1) ?? new Map<bigint, Prefijo>()
            arriba.set(red, {
                v6: p.v6,
                red,
                largo: largo - 1,
                orden: Math.min(p.orden, hermano.orden),
                texto: null,
            })
            porLargo.set(largo - 1, arriba)
        }
    }
    return [...porLargo.values()].flatMap((m) => [...m.values()])
}

/**
 * `target` agregado de forma exacta: direcciones colapsadas por familia, interfaces sin repetir, en el
 * orden de la primera aparición. Ver el comentario del módulo.
 */
export function agregarTarget(targets: Iterable<string>): string[] {
    const v4: Prefijo[] = []
    const v6: Prefijo[] = []
    const otros = new Map<string, number>()
    let orden = 0
    for (const bruto of targets) {
        const t = bruto.trim()
        if (t === '') continue
        const p = parsear(t, orden)
        if (p) (p.v6 ? v6 : v4).push(p)
        else if (!otros.has(t)) otros.set(t, orden)
        orden++
    }
    const salida: Array<{ orden: number; texto: string }> = [
        ...colapsar(v4, BITS.v4).map((p) => ({ orden: p.orden, texto: formatear(p) })),
        ...colapsar(v6, BITS.v6).map((p) => ({ orden: p.orden, texto: formatear(p) })),
        ...[...otros].map(([texto, o]) => ({ orden: o, texto })),
    ]
    return salida.sort((a, b) => a.orden - b.orden).map((e) => e.texto)
}

/** ¿El `target` pasa del tope de RouterOS? */
export function excedeTarget(target: readonly string[]): boolean {
    return target.length > MAX_ELEMENTOS_TARGET
}

/** Elementos de un `target` tal como lo manda la API REST (`a,b,c`). */
export function elementosTarget(valor: string | undefined): string[] {
    return (valor ?? '').split(',').filter((t) => t.trim() !== '')
}

/**
 * Elementos de `elementos` que no caen dentro de ninguna de `redes` (misma familia, prefijo contenido).
 * Una interfaz nunca cae en una red: se devuelve siempre. Para el `target` amplio del padre del router
 * (`targetRouterAmplio`, `contratos/control-velocidad.md` §14.3).
 */
export function fueraDeRedes(redes: readonly string[], elementos: readonly string[]): string[] {
    const prefijos = redes.map((r, i) => parsear(r, i)).filter((p): p is Prefijo => p !== null)
    return elementos.filter((t) => {
        const p = parsear(t, 0)
        if (!p) return true
        const bits = p.v6 ? BITS.v6 : BITS.v4
        return !prefijos.some(
            (r) => r.v6 === p.v6 && r.largo <= p.largo && (p.red & mascara(r.largo, bits)) === r.red,
        )
    })
}
