<script setup lang="ts">
import Decimal from 'decimal.js'

/**
 * Barras a cada lado de una línea central (cierres de caja, tablero `GraficasConta`): lo negativo a
 * la izquierda en rosa (faltante) y lo positivo a la derecha en índigo (sobrante), en la misma
 * escala; cero no dibuja barra. El valor con su signo va al final de la fila.
 */
const props = withDefaults(defineProps<{
    filas: { clave: string, nombre: string, valor: string }[]
    titulo: string
    formato?: FormatoGrafica
}>(), {
    formato: 'quetzales',
})

const { color, tinta } = useGrafica()

const maximo = computed(() => Decimal.max(0, ...props.filas.map(f => (aDecimal(f.valor) ?? new Decimal(0)).abs())))

function ancho(valor: string): string {
    const d = (aDecimal(valor) ?? new Decimal(0)).abs()
    return maximo.value.isZero() ? '0%' : `${d.div(maximo.value).times(100).toFixed(1)}%`
}

function signo(valor: string): number {
    const d = aDecimal(valor) ?? new Decimal(0)
    return d.isZero() ? 0 : d.isNegative() ? -1 : 1
}

function texto(valor: string): string {
    const d = aDecimal(valor) ?? new Decimal(0)
    const base = etiquetaValor(d.abs().toFixed(2), props.formato)
    return d.isZero() ? base : `${d.isNegative() ? '−' : '+'}${base}`
}
</script>

<template>
    <ul
        class="flex flex-col gap-1"
        :aria-label="titulo"
        data-prueba="grafica-divergente"
    >
        <li
            v-for="fila in filas"
            :key="fila.clave"
            class="grid h-6 grid-cols-[minmax(0,11rem)_minmax(0,1fr)_minmax(0,1fr)_5.5rem] items-center text-[12.5px] max-sm:grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_minmax(0,1fr)_5rem]"
        >
            <span class="truncate pe-2 text-default">{{ fila.nombre }}</span>
            <span
                class="flex h-full items-center justify-end border-r"
                :style="{ borderColor: tinta.axis }"
                aria-hidden="true"
            >
                <span
                    v-if="signo(fila.valor) < 0"
                    class="block h-3 rounded-l"
                    :style="{ width: ancho(fila.valor), backgroundColor: color({ ranura: 2 }, 2) }"
                />
            </span>
            <span
                class="flex h-full items-center"
                aria-hidden="true"
            >
                <span
                    v-if="signo(fila.valor) > 0"
                    class="block h-3 rounded-r"
                    :style="{ width: ancho(fila.valor), backgroundColor: color({ ranura: 0 }, 0) }"
                />
            </span>
            <span class="text-right font-semibold tabular-nums text-highlighted">{{ texto(fila.valor) }}</span>
        </li>
    </ul>
</template>
