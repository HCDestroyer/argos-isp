<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

/**
 * «Tabla» de una gráfica: los mismos números que dibuja, una fila por categoría y una columna por
 * serie (con el total si la gráfica es apilada). La tabla del reporte, debajo, no cambia.
 */
const props = defineProps<{
    datos: DatosTablaGrafica
}>()

interface Fila {
    categoria: string
    valores: string[]
    total: string
}

const totales = computed(() => totalesPorCategoria(props.datos.series, props.datos.categorias.length))

const filas = computed<Fila[]>(() => props.datos.categorias.map((categoria, i) => ({
    categoria,
    valores: props.datos.series.map(s => etiquetaValor(s.valores[i], s.formato ?? props.datos.formato ?? 'quetzales')),
    total: etiquetaValor(totales.value[i]?.toFixed(2) ?? null, props.datos.formato ?? 'quetzales'),
})))

const columnas = computed<TableColumn<Fila>[]>(() => [
    { accessorKey: 'categoria', header: props.datos.encabezado },
    ...props.datos.series.map((s, indice) => ({
        id: s.id,
        header: s.nombre,
        accessorFn: (fila: Fila) => fila.valores[indice] ?? '—',
        meta: { class: { th: 'text-right', td: 'text-right tabular-nums' } },
    })),
    ...(props.datos.total ? [{ accessorKey: 'total', header: 'Total', meta: { class: { th: 'text-right', td: 'text-right tabular-nums font-medium' } } }] : []),
])
</script>

<template>
    <UTable
        :data="filas"
        :columns="columnas"
        class="max-h-80"
        sticky
        :ui="{
            root: 'rounded-none bg-transparent ring-0 dark:shadow-none',
            td: 'py-1.5 text-xs',
            th: 'py-1.5 text-xs',
        }"
        tabindex="0"
        :aria-label="datos.encabezado"
        data-prueba="tabla-grafica"
    />
</template>
