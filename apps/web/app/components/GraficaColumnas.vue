<script setup lang="ts">
import Decimal from 'decimal.js'

/**
 * Columnas por categoría (meses o días), agrupadas o apiladas, en SVG propio: sin librería de
 * gráficas (Nuxt UI v4 no trae `UChart`). Sigue la guía de gráficas aprobada el 11 dic 2026
 * (tablero `GraficasGuia`): columnas de 24 px como máximo con la punta redondeada y la base recta,
 * 2 px de aire entre columnas y partes, rejilla muy suave, números del eje en gris y, al pasar el
 * mouse o con el teclado, un recuadro con todas las series de la categoría.
 *
 * - `negativa`: una serie que va hacia abajo del cero (bajas, IVA anulado), con la misma escala.
 * - `etiquetas`: un texto encima de cada categoría (el neto de altas y bajas).
 * - `extras`: filas que solo van en el recuadro (lo pendiente, el total de pagos).
 * - En un ancho de teléfono se ven las últimas `maximoEstrecho` categorías (6 meses).
 *
 * La tarjeta, la leyenda y la vista de tabla son de `GraficaTarjeta`.
 */
const props = withDefaults(defineProps<{
    titulo: string
    /** Etiqueta corta de cada categoría en el eje (p. ej. `oct`). */
    categorias: string[]
    /** Etiqueta larga para el recuadro (p. ej. `octubre 2026`); por defecto la corta. */
    categoriasLargas?: string[]
    series: SerieGrafica[]
    apilada?: boolean
    escala?: EscalaColor
    formato?: FormatoGrafica
    alto?: number
    negativa?: SerieGrafica
    etiquetas?: (string | null)[]
    extras?: SerieGrafica[]
    maximoEstrecho?: number
}>(), {
    categoriasLargas: undefined,
    apilada: false,
    escala: 'categorica',
    formato: 'quetzales',
    alto: 240,
    negativa: undefined,
    etiquetas: undefined,
    extras: undefined,
    maximoEstrecho: 6,
})

const MARGEN = { arriba: 8, derecha: 4, abajo: 22 }
const ANCHO_MAX_COLUMNA = 24
const AIRE = 2
const ESTRECHO = 480

const contenedor = useTemplateRef<HTMLDivElement>('contenedor')
const { tinta, ancho, color } = useGrafica(contenedor)
const enfocada = ref<number | null>(null)

/* En el teléfono, solo las últimas categorías (la gráfica a lo ancho con 6 meses). */
const desde = computed(() => (ancho.value > 0 && ancho.value < ESTRECHO ? Math.max(0, props.categorias.length - props.maximoEstrecho) : 0))
const cats = computed(() => props.categorias.slice(desde.value))
const largas = computed(() => (props.categoriasLargas ?? props.categorias).slice(desde.value))
function recortar(serie: SerieGrafica): SerieGrafica {
    return { ...serie, valores: serie.valores.slice(desde.value) }
}
const visibles = computed(() => props.series.map(recortar))
const abajo = computed(() => (props.negativa ? recortar(props.negativa) : null))
const extrasVisibles = computed(() => (props.extras ?? []).map(recortar))
const etiquetasVisibles = computed(() => props.etiquetas?.slice(desde.value))

const entero = computed(() => props.formato !== 'quetzales')
const maximoArriba = computed(() => maximoGrafica(visibles.value, cats.value.length, props.apilada))
const maximoAbajo = computed(() => (abajo.value ? maximoGrafica([abajo.value], cats.value.length, false) : new Decimal(0)))

/** Marcas del eje: de −fondo a +tope con el mismo paso redondo. */
const marcas = computed(() => {
    const base = marcasEje(Decimal.max(maximoArriba.value, maximoAbajo.value), abajo.value ? 3 : 4, entero.value)
    const paso = base[1]?.minus(base[0] ?? 0) ?? new Decimal(1)
    const arriba = Decimal.max(1, maximoArriba.value.div(paso).ceil()).toNumber()
    const debajo = abajo.value && maximoAbajo.value.gt(0) ? maximoAbajo.value.div(paso).ceil().toNumber() : 0
    return Array.from({ length: arriba + debajo + 1 }, (_, i) => paso.times(i - debajo))
})
const tope = computed(() => marcas.value.at(-1) ?? new Decimal(1))
const fondo = computed(() => marcas.value[0] ?? new Decimal(0))
const margenIzquierdo = computed(() => Math.max(28, ...marcas.value.map(m => etiquetaCompacta(m, props.formato).length * 6.2 + 8)))
const areaAncho = computed(() => Math.max(0, ancho.value - margenIzquierdo.value - MARGEN.derecha))
const areaAlto = computed(() => props.alto - MARGEN.arriba - MARGEN.abajo)
const banda = computed(() => (cats.value.length ? areaAncho.value / cats.value.length : 0))
/** Con poco espacio, una etiqueta del eje X sí y otra no. */
const saltoEtiquetas = computed(() => (banda.value < 26 ? 2 : 1))

function y(valor: Decimal): number {
    const rango = tope.value.minus(fondo.value)
    return MARGEN.arriba + areaAlto.value - valor.minus(fondo.value).div(rango.isZero() ? 1 : rango).times(areaAlto.value).toNumber()
}
const y0 = computed(() => y(new Decimal(0)))

interface Marca {
    clave: string
    trayecto: string
    color: string
}

/** Columna hacia abajo: base recta en el cero y la punta redondeada abajo. */
function trayectoAbajo(x: number, yBase: number, anchoColumna: number, alto: number): string {
    if (alto <= 0) {
        return ''
    }
    const r = Math.min(4, anchoColumna / 2, alto)
    const punta = yBase + alto
    return `M${x},${yBase}V${punta - r}Q${x},${punta} ${x + r},${punta}H${x + anchoColumna - r}Q${x + anchoColumna},${punta} ${x + anchoColumna},${punta - r}V${yBase}Z`
}

const columnas = computed(() => cats.value.map((_, i) => {
    const x0 = margenIzquierdo.value + banda.value * i
    const n = props.apilada ? 1 : visibles.value.length
    const marcasCategoria: Marca[] = []
    const anchoColumna = props.apilada
        ? Math.min(ANCHO_MAX_COLUMNA, banda.value * 0.6)
        : Math.max(1, Math.min(ANCHO_MAX_COLUMNA, (banda.value * 0.66 - AIRE * (n - 1)) / Math.max(n, 1)))
    let cima = y0.value
    if (props.apilada) {
        const x = x0 + (banda.value - anchoColumna) / 2
        let acumulado = new Decimal(0)
        const conValor = visibles.value.map((s, indice) => ({ s, indice, valor: aDecimal(s.valores[i]) ?? new Decimal(0) })).filter(v => v.valor.gt(0))
        conValor.forEach((v, orden) => {
            const base = y(acumulado)
            acumulado = acumulado.plus(v.valor)
            const arriba = y(acumulado)
            // 2 px de aire entre partes: cada una (salvo la de abajo) cede 2 px en su base.
            const alto = base - arriba - (orden > 0 ? AIRE : 0)
            marcasCategoria.push({ clave: v.s.id, color: color(v.s, v.indice, props.escala), trayecto: trayectoColumna(x, arriba, anchoColumna, alto, orden === conValor.length - 1) })
            cima = Math.min(cima, arriba)
        })
    }
    else {
        const grupo = anchoColumna * n + AIRE * (n - 1)
        const xInicio = x0 + (banda.value - grupo) / 2
        visibles.value.forEach((s, indice) => {
            const valor = aDecimal(s.valores[i])
            if (valor === null || valor.lte(0)) {
                return
            }
            const arriba = y(valor)
            marcasCategoria.push({ clave: s.id, color: color(s, indice, props.escala), trayecto: trayectoColumna(xInicio + indice * (anchoColumna + AIRE), arriba, anchoColumna, y0.value - arriba) })
            cima = Math.min(cima, arriba)
        })
    }
    const negativo = abajo.value ? aDecimal(abajo.value.valores[i]) : null
    if (abajo.value && negativo && negativo.gt(0)) {
        const x = x0 + (banda.value - anchoColumna * (props.apilada ? 1 : n) - AIRE * (props.apilada ? 0 : n - 1)) / 2
        const alto = y(negativo.negated()) - y0.value - AIRE
        marcasCategoria.push({ clave: abajo.value.id, color: color(abajo.value, 2, props.escala), trayecto: trayectoAbajo(x, y0.value + AIRE, anchoColumna, alto) })
    }
    return { x0, cima, marcas: marcasCategoria }
}))

const totales = computed(() => totalesPorCategoria(visibles.value, cats.value.length))

interface FilaRecuadro {
    clave: string
    nombre: string
    valor: string
    color: string
}

function filasRecuadro(i: number): FilaRecuadro[] {
    const filas: FilaRecuadro[] = visibles.value.map((s, indice) => ({ clave: s.id, nombre: s.nombre, valor: etiquetaValor(s.valores[i], props.formato), color: color(s, indice, props.escala) }))
    if (abajo.value) {
        filas.push({ clave: abajo.value.id, nombre: abajo.value.nombre, valor: etiquetaValor(abajo.value.valores[i], props.formato), color: color(abajo.value, 2, props.escala) })
    }
    if (props.apilada && visibles.value.length > 1) {
        filas.push({ clave: 'total', nombre: 'Total', valor: etiquetaValor(totales.value[i]?.toFixed(2) ?? null, props.formato), color: tinta.value.axis })
    }
    for (const extra of extrasVisibles.value) {
        filas.push({ clave: extra.id, nombre: extra.nombre, valor: etiquetaValor(extra.valores[i], extra.formato ?? props.formato), color: tinta.value.axis })
    }
    return filas
}

function descripcionCategoria(i: number): string {
    return `${largas.value[i] ?? ''}. ${filasRecuadro(i).map(f => `${f.nombre}: ${f.valor}`).join(', ')}`
}

/** Posición del recuadro: junto a la columna, del lado con lugar, sin salirse del contenedor. */
const estiloRecuadro = computed(() => (enfocada.value === null
    ? undefined
    : posicionRecuadro(margenIzquierdo.value + banda.value * (enfocada.value + 0.5), banda.value / 2 + 4, ancho.value)))
</script>

<template>
    <div
        ref="contenedor"
        class="relative w-full"
        :style="{ height: `${alto}px` }"
        data-prueba="grafica-columnas"
    >
        <svg
            v-if="ancho > 0"
            :width="ancho"
            :height="alto"
            role="group"
            :aria-label="titulo"
            class="block overflow-visible"
            @pointerleave="enfocada = null"
        >
            <g aria-hidden="true">
                <template
                    v-for="marca in marcas"
                    :key="marca.toString()"
                >
                    <line
                        :x1="margenIzquierdo"
                        :x2="ancho - MARGEN.derecha"
                        :y1="y(marca)"
                        :y2="y(marca)"
                        :stroke="marca.isZero() ? tinta.axis : tinta.grid"
                        stroke-width="1"
                        shape-rendering="crispEdges"
                    />
                    <text
                        :x="margenIzquierdo - 6"
                        :y="y(marca)"
                        text-anchor="end"
                        dominant-baseline="middle"
                        :fill="tinta.muted"
                        class="text-[11px] tabular-nums"
                    >{{ etiquetaCompacta(marca, formato) }}</text>
                </template>
                <template
                    v-for="(categoria, i) in cats"
                    :key="`x${i}`"
                >
                    <text
                        v-if="i % saltoEtiquetas === (cats.length - 1) % saltoEtiquetas"
                        :x="margenIzquierdo + banda * (i + 0.5)"
                        :y="alto - 4"
                        text-anchor="middle"
                        :fill="tinta.muted"
                        class="text-[11px]"
                    >{{ categoria }}</text>
                </template>
            </g>

            <g
                v-for="(columna, i) in columnas"
                :key="`c${i}`"
                tabindex="0"
                role="img"
                :aria-label="descripcionCategoria(i)"
                class="outline-none focus-visible:[&>rect]:stroke-primary"
                :data-categoria="i"
                @pointerenter="enfocada = i"
                @focus="enfocada = i"
                @blur="enfocada = null"
            >
                <rect
                    :x="columna.x0 + 2"
                    :y="MARGEN.arriba"
                    :width="Math.max(0, banda - 4)"
                    :height="areaAlto"
                    rx="6"
                    :fill="enfocada === i ? tinta.grid : 'transparent'"
                    :opacity="enfocada === i ? 0.7 : 1"
                />
                <path
                    v-for="marca in columna.marcas"
                    :key="marca.clave"
                    :d="marca.trayecto"
                    :fill="marca.color"
                />
                <text
                    v-if="etiquetasVisibles?.[i]"
                    :x="columna.x0 + banda / 2"
                    :y="columna.cima - 6"
                    text-anchor="middle"
                    :fill="tinta.text"
                    class="text-[11.5px] font-semibold tabular-nums"
                    aria-hidden="true"
                >{{ etiquetasVisibles[i] }}</text>
            </g>
        </svg>

        <div
            v-if="enfocada !== null"
            class="pointer-events-none absolute z-10 min-w-44 whitespace-nowrap rounded-xl bg-slate-900 px-3 py-2 text-xs leading-relaxed text-slate-50 shadow-xl dark:bg-slate-50 dark:text-slate-900"
            :style="estiloRecuadro"
            role="status"
            data-prueba="recuadro-grafica"
        >
            <p class="mb-0.5 text-[12.5px] font-bold">
                {{ largas[enfocada] }}
            </p>
            <ul class="flex flex-col">
                <li
                    v-for="fila in filasRecuadro(enfocada)"
                    :key="fila.clave"
                    class="flex items-center gap-2"
                >
                    <span
                        class="inline-block size-2.5 shrink-0 rounded-[3px]"
                        :style="{ backgroundColor: fila.color }"
                        aria-hidden="true"
                    />
                    <span>{{ fila.nombre }}</span>
                    <span class="ms-auto ps-3 font-semibold tabular-nums">{{ fila.valor }}</span>
                </li>
            </ul>
        </div>
    </div>
</template>
