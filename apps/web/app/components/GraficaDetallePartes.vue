<script setup lang="ts">
/**
 * Lo que dice una barra de partes en números: una fila por parte con su color, su monto y su
 * porcentaje (ingresos del mes, tablero `GraficasIngresos`).
 */
defineProps<{
    filas: { nombre: string, valor: string, parte: string, tinte: TinteGrafica }[]
}>()

const { color } = useGrafica()
</script>

<template>
    <ul
        class="flex flex-col divide-y divide-(--ax-borde) text-[12.5px]"
        data-prueba="detalle-partes"
    >
        <li
            v-for="(fila, indice) in filas"
            :key="fila.nombre"
            class="flex items-center gap-2 py-1.5"
        >
            <span
                class="size-2.5 shrink-0 rounded-[3px]"
                :style="{ backgroundColor: color(fila.tinte, indice) }"
                aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate">{{ fila.nombre }}</span>
            <span class="tabular-nums">{{ fila.valor }}</span>
            <span class="w-12 text-right text-muted tabular-nums">{{ fila.parte }}</span>
        </li>
    </ul>
</template>
