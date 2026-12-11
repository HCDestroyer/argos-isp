<script setup lang="ts">
import Decimal from 'decimal.js'

/**
 * Líneas: la tendencia (guía de gráficas del 11 dic 2026). Línea de 2.5 px, área suave solo en la
 * primera serie, el último punto marcado y rotulado (con una serie, su valor; con varias, el
 * nombre), rejilla muy suave y números del eje en gris. Un solo eje: si dos cosas no se miden
 * igual (Q y %), van en dos gráficas. Al pasar el mouse o con el teclado, un recuadro con todas
 * las series del punto. En un ancho de teléfono se ven las últimas 6 categorías.
 */
const props = withDefaults(defineProps<{
    titulo: string
    categorias: string[]
    categoriasLargas?: string[]
    series: SerieGrafica[]
    formato?: FormatoGrafica
    alto?: number
    /** El eje empieza en cero (por defecto); si no, en un número redondo bajo el mínimo. */
    desdeCero?: boolean
    area?: boolean
    maximoEstrecho?: number
}>(), {
    categoriasLargas: undefined,
    formato: 'quetzales',
    alto: 200,
    desdeCero: true,
    area: true,
    maximoEstrecho: 6,
})

const MARGEN = { arriba: 10, abajo: 22 }
const ESTRECHO = 480

const contenedor = useTemplateRef<HTMLDivElement>('contenedor')
const { tinta, ancho, color } = useGrafica(contenedor)
const enfocada = ref<number | null>(null)

const desde = computed(() => (ancho.value > 0 && ancho.value < ESTRECHO ? Math.max(0, props.categorias.length - props.maximoEstrecho) : 0))
const cats = computed(() => props.categorias.slice(desde.value))
const largas = computed(() => (props.categoriasLargas ?? props.categorias).slice(desde.value))
const visibles = computed(() => props.series.map(s => ({ ...s, valores: s.valores.slice(desde.value) })))

const valores = computed(() => visibles.value.flatMap(s => s.valores.map(v => aDecimal(v)).filter((v): v is Decimal => v !== null)))
const marcas = computed(() => {
    const maximo = valores.value.length ? Decimal.max(...valores.value) : new Decimal(0)
    const minimo = valores.value.length ? Decimal.min(...valores.value) : new Decimal(0)
    const piso = props.desdeCero || minimo.lte(0) ? new Decimal(0) : minimo
    const base = marcasEje(maximo.minus(piso), 4, props.formato !== 'quetzales')
    const paso = base[1]?.minus(base[0] ?? 0) ?? new Decimal(1)
    const inicio = piso.div(paso).floor().times(paso)
    const cuantas = Math.max(1, maximo.minus(inicio).div(paso).ceil().toNumber())
    return Array.from({ length: cuantas + 1 }, (_, i) => inicio.plus(paso.times(i)))
})
const piso = computed(() => marcas.value[0] ?? new Decimal(0))
const tope = computed(() => marcas.value.at(-1) ?? new Decimal(1))

const margenIzquierdo = computed(() => Math.max(28, ...marcas.value.map(m => etiquetaCompacta(m, props.formato).length * 6.2 + 8)))
/** A la derecha, lugar para el rótulo del último punto. */
const rotulos = computed(() => visibles.value.map((s) => {
    const ultimo = [...s.valores].reverse().find(v => aDecimal(v) !== null) ?? null
    return visibles.value.length === 1 ? etiquetaValor(ultimo, s.formato ?? props.formato) : s.nombre
}))
const margenDerecho = computed(() => Math.max(16, ...rotulos.value.map(r => r.length * 6.6 + 14)))
const areaAncho = computed(() => Math.max(0, ancho.value - margenIzquierdo.value - margenDerecho.value))
const areaAlto = computed(() => props.alto - MARGEN.arriba - MARGEN.abajo)
const pasoX = computed(() => (cats.value.length > 1 ? areaAncho.value / (cats.value.length - 1) : 0))
const saltoEtiquetas = computed(() => Math.max(1, Math.ceil(34 / Math.max(pasoX.value, 1))))

function x(i: number): number {
    return margenIzquierdo.value + (cats.value.length > 1 ? i * pasoX.value : areaAncho.value / 2)
}
function y(valor: Decimal): number {
    const rango = tope.value.minus(piso.value)
    return MARGEN.arriba + areaAlto.value - valor.minus(piso.value).div(rango.isZero() ? 1 : rango).times(areaAlto.value).toNumber()
}

const trazos = computed(() => visibles.value.map((s, indice) => {
    const puntos = s.valores.map((v, i) => {
        const d = aDecimal(v)
        return d === null ? null : { x: x(i), y: y(d) }
    })
    const validos = puntos.filter((p): p is { x: number, y: number } => p !== null)
    const linea = validos.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
    const base = MARGEN.arriba + areaAlto.value
    const area = props.area && indice === 0 && validos.length > 1
        ? `${validos[0]!.x.toFixed(1)},${base} ${linea} ${validos.at(-1)!.x.toFixed(1)},${base}`
        : ''
    return { id: s.id, color: color(s, indice), linea, area, ultimo: validos.at(-1) ?? null, rotulo: rotulos.value[indice] ?? '' }
}))

function descripcion(i: number): string {
    return `${largas.value[i] ?? ''}. ${visibles.value.map(s => `${s.nombre}: ${etiquetaValor(s.valores[i], s.formato ?? props.formato)}`).join(', ')}`
}

const estiloRecuadro = computed(() => (enfocada.value === null ? undefined : posicionRecuadro(x(enfocada.value), 10, ancho.value)))
</script>

<template>
    <div
        ref="contenedor"
        class="relative w-full"
        :style="{ height: `${alto}px` }"
        data-prueba="grafica-lineas"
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
                    v-for="(marca, m) in marcas"
                    :key="marca.toString()"
                >
                    <line
                        :x1="margenIzquierdo"
                        :x2="ancho - margenDerecho"
                        :y1="y(marca)"
                        :y2="y(marca)"
                        :stroke="m === 0 ? tinta.axis : tinta.grid"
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
                        v-if="(cats.length - 1 - i) % saltoEtiquetas === 0"
                        :x="x(i)"
                        :y="alto - 4"
                        text-anchor="middle"
                        :fill="tinta.muted"
                        class="text-[11px]"
                    >{{ categoria }}</text>
                </template>
                <line
                    v-if="enfocada !== null"
                    :x1="x(enfocada)"
                    :x2="x(enfocada)"
                    :y1="MARGEN.arriba"
                    :y2="MARGEN.arriba + areaAlto"
                    :stroke="tinta.axis"
                    stroke-width="1"
                />
                <template
                    v-for="trazo in trazos"
                    :key="trazo.id"
                >
                    <polygon
                        v-if="trazo.area"
                        :points="trazo.area"
                        :fill="trazo.color"
                        fill-opacity="0.12"
                    />
                    <polyline
                        :points="trazo.linea"
                        fill="none"
                        :stroke="trazo.color"
                        stroke-width="2.5"
                        stroke-linejoin="round"
                        stroke-linecap="round"
                    />
                    <template v-if="trazo.ultimo">
                        <circle
                            :cx="trazo.ultimo.x"
                            :cy="trazo.ultimo.y"
                            r="4.5"
                            :fill="trazo.color"
                            :stroke="tinta.surface"
                            stroke-width="2"
                        />
                        <text
                            :x="trazo.ultimo.x + 9"
                            :y="trazo.ultimo.y"
                            dominant-baseline="middle"
                            :fill="tinta.text"
                            class="text-[11.5px] font-semibold tabular-nums"
                        >{{ trazo.rotulo }}</text>
                    </template>
                </template>
            </g>
            <rect
                v-for="(_, i) in cats"
                :key="`p${i}`"
                :x="x(i) - Math.max(pasoX, 8) / 2"
                :y="MARGEN.arriba"
                :width="Math.max(pasoX, 8)"
                :height="areaAlto"
                fill="transparent"
                tabindex="0"
                role="img"
                :aria-label="descripcion(i)"
                class="outline-none"
                @pointerenter="enfocada = i"
                @focus="enfocada = i"
                @blur="enfocada = null"
            />
        </svg>

        <div
            v-if="enfocada !== null"
            class="pointer-events-none absolute z-10 min-w-40 whitespace-nowrap rounded-xl bg-slate-900 px-3 py-2 text-xs leading-relaxed text-slate-50 shadow-xl dark:bg-slate-50 dark:text-slate-900"
            :style="estiloRecuadro"
            role="status"
            data-prueba="recuadro-grafica"
        >
            <p class="mb-0.5 text-[12.5px] font-bold">
                {{ largas[enfocada] }}
            </p>
            <ul class="flex flex-col">
                <li
                    v-for="(serie, indice) in visibles"
                    :key="serie.id"
                    class="flex items-center gap-2"
                >
                    <span
                        class="inline-block h-[3px] w-3.5 shrink-0 rounded-full"
                        :style="{ backgroundColor: color(serie, indice) }"
                        aria-hidden="true"
                    />
                    <span>{{ serie.nombre }}</span>
                    <span class="ms-auto ps-3 font-semibold tabular-nums">{{ etiquetaValor(serie.valores[enfocada], serie.formato ?? formato) }}</span>
                </li>
            </ul>
        </div>
    </div>
</template>
