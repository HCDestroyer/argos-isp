<script setup lang="ts">
/**
 * Leyenda de una gráfica (guía del 11 dic 2026): cuadro de 10 px por serie o, con `linea`, una raya
 * de línea; texto en gris. Va con 2 o más series, junto al título o a «Gráfica / Tabla».
 */
withDefaults(defineProps<{
    items: ItemLeyenda[]
    escala?: EscalaColor
    etiqueta?: string
}>(), {
    escala: 'categorica',
    etiqueta: 'Leyenda',
})

const { color } = useGrafica()
</script>

<template>
    <ul
        class="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-toned"
        :aria-label="etiqueta"
        data-prueba="leyenda-grafica"
    >
        <li
            v-for="(item, indice) in items"
            :key="item.nombre"
            class="inline-flex items-center gap-1.5 whitespace-nowrap"
        >
            <span
                class="inline-block shrink-0"
                :class="item.linea ? 'h-[3px] w-3.5 rounded-full' : 'size-2.5 rounded-[3px]'"
                :style="{ backgroundColor: color(item, indice, escala) }"
                aria-hidden="true"
            />
            {{ item.nombre }}
        </li>
    </ul>
</template>
