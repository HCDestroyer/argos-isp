<script setup lang="ts">
import Decimal from 'decimal.js'

/**
 * Barras horizontales (guía del 11 dic 2026): una por fila, de mayor a menor (el orden lo da quien
 * llama), del mismo color, con la punta redondeada y el valor al final. Sin eje: el número lo dice.
 */
const props = withDefaults(defineProps<{
    filas: { nombre: string, valor: string | number }[]
    titulo: string
    formato?: FormatoGrafica
    tinte?: TinteGrafica
    /** Ancho de la columna de nombres. */
    anchoNombre?: string
}>(), {
    formato: 'quetzales',
    tinte: () => ({ ranura: 0 }),
    anchoNombre: '9rem',
})

const { color } = useGrafica()

const maximo = computed(() => Decimal.max(0, ...props.filas.map(f => aDecimal(f.valor) ?? new Decimal(0))))

function ancho(valor: string | number): string {
    const d = aDecimal(valor) ?? new Decimal(0)
    return maximo.value.isZero() || d.lte(0) ? '0%' : `${Math.max(0.5, d.div(maximo.value).times(100).toNumber()).toFixed(1)}%`
}
</script>

<template>
    <ul
        class="flex flex-col gap-2.5"
        :aria-label="titulo"
        data-prueba="grafica-barras"
    >
        <li
            v-for="fila in filas"
            :key="fila.nombre"
            class="grid items-center gap-2.5 text-[12.5px]"
            :style="{ gridTemplateColumns: `minmax(0,${anchoNombre}) minmax(0,1fr) auto` }"
        >
            <span class="truncate text-default">{{ fila.nombre }}</span>
            <span
                class="block h-3.5"
                aria-hidden="true"
            >
                <span
                    class="block h-3.5 rounded-r"
                    :style="{ width: ancho(fila.valor), backgroundColor: color(tinte, 0) }"
                />
            </span>
            <span class="min-w-16 text-right font-semibold tabular-nums text-highlighted">{{ etiquetaValor(fila.valor, formato) }}</span>
        </li>
    </ul>
</template>
