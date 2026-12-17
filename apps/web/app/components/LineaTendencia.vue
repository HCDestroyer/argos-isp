<script setup lang="ts">
import Decimal from 'decimal.js'

/**
 * Línea de 12 meses de los contadores de Inicio (tablero `Dashboard1216Final`): solo la forma de la
 * tendencia, con su área suave y un punto en el último valor. Decorativa (la cifra va en texto al
 * lado). El color sale del tono del contenedor (`tono-1`…`tono-5`).
 */
const props = withDefaults(defineProps<{
    valores: readonly (number | string)[]
    ancho?: number
    alto?: number
}>(), {
    ancho: 112,
    alto: 36,
})

const puntos = computed(() => {
    const numeros = props.valores.map(v => new Decimal(v).toNumber())
    if (numeros.length < 2) {
        return []
    }
    const min = Math.min(...numeros)
    const max = Math.max(...numeros)
    const rango = max - min || 1
    return numeros.map((v, i) => ({
        x: 2 + (i * (props.ancho - 6)) / (numeros.length - 1),
        y: props.alto - 3 - ((v - min) / rango) * (props.alto - 8),
    }))
})
const linea = computed(() => puntos.value.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '))
const area = computed(() => {
    const ultimo = puntos.value.at(-1)
    return ultimo ? `2,${props.alto} ${linea.value} ${ultimo.x.toFixed(1)},${props.alto}` : ''
})
</script>

<template>
    <svg
        v-if="puntos.length"
        :viewBox="`0 0 ${ancho} ${alto}`"
        preserveAspectRatio="none"
        class="block text-(--tono)"
        aria-hidden="true"
        data-prueba="linea-tendencia"
    >
        <polygon
            :points="area"
            fill="currentColor"
            opacity="0.12"
        />
        <polyline
            :points="linea"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            vector-effect="non-scaling-stroke"
            stroke-linejoin="round"
            stroke-linecap="round"
        />
        <circle
            :cx="puntos.at(-1)?.x"
            :cy="puntos.at(-1)?.y"
            r="3"
            fill="currentColor"
        />
    </svg>
</template>
