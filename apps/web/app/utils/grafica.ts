import Decimal from 'decimal.js'
import { ANTIGUEDAD, CATEGORICAL, OTROS, type ChartMode } from './paletaGraficas'

/**
 * Cálculos de las gráficas del panel (SVG propio, sin librería): escala del eje Y con números
 * redondos, etiquetas compactas y totales con `decimal.js`. Los montos llegan como string de la
 * API; solo la geometría (píxeles) pasa a `number`.
 */

export type FormatoGrafica = 'quetzales' | 'entero' | 'porcentaje'

/**
 * Colores: categórico (series distintas, en orden fijo) o la escala de antigüedad (datos
 * ordenados: cartera, cuentas por pagar). `secuencial` es el nombre anterior de la antigüedad.
 */
export type EscalaColor = 'categorica' | 'secuencial' | 'antiguedad'

/** Cómo se pinta una serie o una parte: su ranura de la paleta, o el gris de «Otros». */
export interface TinteGrafica {
    /** Ranura (0-based) de la paleta; por defecto, el orden de la serie. */
    ranura?: number
    escala?: EscalaColor
    /** «Otros» (series de más de la quinta) y partes neutras: gris. */
    otros?: boolean
}

export interface SerieGrafica extends TinteGrafica {
    id: string
    nombre: string
    /** Un valor por categoría (string decimal de la API o conteo); `null` = sin dato. */
    valores: (string | number | null)[]
    /** Formato propio (p. ej. el % cobrado en el recuadro de una gráfica en quetzales). */
    formato?: FormatoGrafica
}

/** Una entrada de la leyenda (cuadro de color o, con `linea`, una raya de línea). */
export interface ItemLeyenda extends TinteGrafica {
    nombre: string
    linea?: boolean
}

export const MAX_SERIES_CATEGORICAS = CATEGORICAL.light.length
export const MAX_SERIES_SECUENCIALES = ANTIGUEDAD.light.length

/**
 * Color de la serie `indice` en el tema `modo` (`utils/paletaGraficas.ts`, la paleta aprobada el
 * 11 dic 2026). Orden fijo, nunca cíclico: una serie de más queda en la última ranura (y antes
 * de llegar ahí, `agruparOtros` junta las sobrantes en «Otros»).
 */
export function colorSerie(escala: EscalaColor, indice: number, modo: ChartMode = 'light'): string {
    const paleta = escala === 'categorica' ? CATEGORICAL[modo] : ANTIGUEDAD[modo]
    return paleta[Math.min(Math.max(indice, 0), paleta.length - 1)] ?? paleta[0]
}

/** Color de un tinte (serie, parte o leyenda) con su posición como ranura por defecto. */
export function colorTinte(tinte: TinteGrafica, indice: number, modo: ChartMode = 'light', escala: EscalaColor = 'categorica'): string {
    if (tinte.otros) {
        return OTROS[modo]
    }
    return colorSerie(tinte.escala ?? escala, tinte.ranura ?? indice, modo)
}

/**
 * Más de 5 series se juntan en «Otros» (gris): quedan las 4 de mayor total en su orden y la suma
 * del resto. Con 5 o menos, las series no cambian.
 */
export function agruparOtros(series: readonly SerieGrafica[], maximo = MAX_SERIES_CATEGORICAS): SerieGrafica[] {
    if (series.length <= maximo) {
        return [...series]
    }
    const total = (s: SerieGrafica) => s.valores.reduce<Decimal>((suma, v) => suma.plus(aDecimal(v) ?? 0), new Decimal(0))
    const orden = [...series].sort((a, b) => total(b).comparedTo(total(a)))
    const quedan = new Set(orden.slice(0, maximo - 1).map(s => s.id))
    const resto = series.filter(s => !quedan.has(s.id))
    const largo = Math.max(0, ...series.map(s => s.valores.length))
    return [
        ...series.filter(s => quedan.has(s.id)).map((s, i) => ({ ...s, ranura: i })),
        {
            id: 'otros',
            nombre: 'Otros',
            otros: true,
            valores: Array.from({ length: largo }, (_, i) => resto.reduce((suma, s) => suma.plus(aDecimal(s.valores[i]) ?? 0), new Decimal(0)).toFixed(2)),
        },
    ]
}

export function aDecimal(valor: string | number | null | undefined): Decimal | null {
    if (valor === null || valor === undefined || valor === '') {
        return null
    }
    try {
        const numero = new Decimal(valor)
        return numero.isFinite() ? numero : null
    }
    catch {
        return null
    }
}

/** Suma de los valores de cada categoría (pila), sin contar los `null`. */
export function totalesPorCategoria(series: readonly SerieGrafica[], categorias: number): Decimal[] {
    return Array.from({ length: categorias }, (_, i) => series.reduce((suma, s) => suma.plus(aDecimal(s.valores[i]) ?? 0), new Decimal(0)))
}

/** Máximo que debe caber en el eje: el mayor valor (agrupada) o el mayor total (apilada). */
export function maximoGrafica(series: readonly SerieGrafica[], categorias: number, apilada: boolean): Decimal {
    if (apilada) {
        return Decimal.max(0, ...totalesPorCategoria(series, categorias))
    }
    const valores = series.flatMap(s => s.valores.map(v => aDecimal(v) ?? new Decimal(0)))
    return valores.length ? Decimal.max(0, ...valores) : new Decimal(0)
}

/**
 * Marcas del eje Y: de 0 a un tope redondo (paso 1, 2, 2.5 o 5 × 10ⁿ) con unas `marcas` divisiones.
 * Con máximo 0 devuelve [0, 1] para que el eje no colapse.
 */
export function marcasEje(maximo: Decimal, marcas = 4, entero = false): Decimal[] {
    if (maximo.lte(0)) {
        return [new Decimal(0), new Decimal(1)]
    }
    const crudo = maximo.div(marcas)
    const potencia = new Decimal(10).pow(Math.floor(Math.log10(crudo.toNumber())))
    const normal = crudo.div(potencia)
    const factor = [1, 2, 2.5, 5, 10].find(f => normal.lte(f)) ?? 10
    let paso = potencia.times(factor)
    if (entero && paso.lt(1)) {
        paso = new Decimal(1)
    }
    const cuantas = maximo.div(paso).ceil().toNumber()
    return Array.from({ length: cuantas + 1 }, (_, i) => paso.times(i))
}

function quitarCeros(texto: string): string {
    return texto.includes('.') ? texto.replace(/\.?0+$/, '') : texto
}

/** Etiqueta compacta del eje: `Q 0`, `Q 2.5K`, `Q 1.2M`; enteros: `0`, `5`, `1.5K`. */
export function etiquetaCompacta(valor: Decimal, formato: FormatoGrafica): string {
    if (formato === 'porcentaje') {
        return `${quitarCeros(valor.toFixed(1))} %`
    }
    const prefijo = formato === 'quetzales' ? 'Q ' : ''
    const absoluto = valor.abs()
    const signo = valor.isNegative() && !valor.isZero() ? '-' : ''
    if (absoluto.gte(1_000_000)) {
        return `${signo}${prefijo}${quitarCeros(absoluto.div(1_000_000).toFixed(1))}M`
    }
    if (absoluto.gte(1000)) {
        return `${signo}${prefijo}${quitarCeros(absoluto.div(1000).toFixed(1))}K`
    }
    return `${signo}${prefijo}${quitarCeros(absoluto.toFixed(formato === 'entero' ? 0 : 2))}`
}

/** Valor completo para tooltip y tabla: `Q 1,234.50` o `1,234`. */
export function etiquetaValor(valor: string | number | null | undefined, formato: FormatoGrafica): string {
    const numero = aDecimal(valor)
    if (numero === null) {
        return '—'
    }
    if (formato === 'quetzales') {
        return formatearQuetzales(numero)
    }
    if (formato === 'porcentaje') {
        return `${quitarCeros(numero.toFixed(1))} %`
    }
    return numero.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * Trayecto SVG de una columna con el extremo de datos redondeado (radio 4) y la base recta,
 * como pide la guía de gráficas. Con alto menor que el radio, el radio se reduce.
 */
export function trayectoColumna(x: number, y: number, ancho: number, alto: number, redondear = true): string {
    if (alto <= 0 || ancho <= 0) {
        return ''
    }
    const r = redondear ? Math.min(4, ancho / 2, alto) : 0
    const base = y + alto
    return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + ancho - r}Q${x + ancho},${y} ${x + ancho},${y + r}V${base}Z`
}

/** Lo que muestra «Tabla» en la tarjeta de una gráfica: los mismos números que dibuja. */
export interface DatosTablaGrafica {
    /** Título de la primera columna («Mes», «Día», «Canal»…). */
    encabezado: string
    categorias: string[]
    series: SerieGrafica[]
    formato?: FormatoGrafica
    /** Agrega la columna «Total» (gráficas apiladas). */
    total?: boolean
}

/** Ancho que se reserva para el recuadro al pasar el mouse. */
const ANCHO_RECUADRO = 190

/**
 * Dónde va el recuadro de una categoría centrada en `centro`: a la derecha si cabe, si no a la
 * izquierda, y si no cabe en ninguno (teléfono) pegado al borde izquierdo de la gráfica.
 */
export function posicionRecuadro(centro: number, separacion: number, ancho: number): Record<string, string> {
    if (ancho - centro - separacion >= ANCHO_RECUADRO) {
        return { left: `${centro + separacion}px`, top: '0px' }
    }
    if (centro - separacion >= ANCHO_RECUADRO) {
        return { right: `${Math.max(0, ancho - centro + separacion)}px`, top: '0px' }
    }
    return { left: '0px', top: '0px' }
}
