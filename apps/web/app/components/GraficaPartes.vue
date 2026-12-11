<script setup lang="ts">
import Decimal from 'decimal.js'

/**
 * Partes de un total (guía del 11 dic 2026; respuesta 4 del PM): una barra al 100 % en lugar de
 * pastel, con 2 px de aire entre partes. El color nunca va solo: la leyenda o la tabla de al lado
 * dicen cada parte con su número.
 */
const props = withDefaults(defineProps<{
    partes: (TinteGrafica & { id: string, nombre: string, valor: string | number })[]
    titulo: string
    escala?: EscalaColor
    formato?: FormatoGrafica
    alto?: number
}>(), {
    escala: 'categorica',
    formato: 'quetzales',
    alto: 22,
})

const { color } = useGrafica()

const total = computed(() => props.partes.reduce((suma, p) => suma.plus(Decimal.max(0, aDecimal(p.valor) ?? 0)), new Decimal(0)))
const visibles = computed(() => props.partes
    .map((p, indice) => ({ ...p, indice, d: Decimal.max(0, aDecimal(p.valor) ?? 0) }))
    .filter(p => p.d.gt(0)))

function ancho(d: Decimal): string {
    return total.value.isZero() ? '0%' : `${d.div(total.value).times(100).toFixed(2)}%`
}
</script>

<template>
    <div
        class="flex gap-0.5 overflow-hidden rounded-md"
        :style="{ height: `${alto}px` }"
        role="img"
        :aria-label="`${titulo}: ${partes.map(p => `${p.nombre} ${etiquetaValor(p.valor, formato)}`).join(', ')}`"
        data-prueba="grafica-partes"
    >
        <span
            v-for="parte in visibles"
            :key="parte.id"
            class="block h-full"
            :title="`${parte.nombre}: ${etiquetaValor(parte.valor, formato)}`"
            :style="{ width: ancho(parte.d), backgroundColor: color(parte, parte.indice, escala) }"
        />
    </div>
</template>
