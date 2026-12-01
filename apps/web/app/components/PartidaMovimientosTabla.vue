<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

/**
 * Movimientos de un asiento (cuenta, Debe y Haber) con la fila de totales y «Cuadra». Antes eran
 * dos rejillas de `div` iguales en el borrador y en el asiento del libro; ahora es una `UTable` con
 * pie (auditoría visual del 30 nov 2026, P10). Las cifras van a la derecha.
 */
const props = defineProps<{
    movimientos: MovimientoPartida[]
}>()

const totales = computed(() => totalesPartida(props.movimientos))
const CIFRA = { class: { th: 'w-28 text-right', td: 'w-28 text-right tabular-nums' } }

const columnas: TableColumn<MovimientoPartida>[] = [
    { id: 'cuenta', header: 'Cuenta', footer: 'Total', meta: { class: { td: 'whitespace-normal' } } },
    { accessorKey: 'debe', header: 'Debe', footer: 'Debe', meta: CIFRA },
    { accessorKey: 'haber', header: 'Haber', footer: 'Haber', meta: CIFRA },
]
</script>

<template>
    <UTable
        :data="movimientos"
        :columns="columnas"
        class="overflow-hidden rounded-xl ring ring-(--ax-borde)"
        :ui="{
            th: 'px-3 py-2 text-mini tracking-[0.05em]',
            td: 'px-3 py-2',
            tfoot: 'bg-(--ax-panel)',
        }"
        data-prueba="movimientos-partida"
    >
        <template #cuenta-cell="{ row }">
            <span class="flex min-w-0 flex-col">
                <span class="font-mono text-xs text-muted">{{ row.original.codigo }}</span>
                <span class="break-words">{{ row.original.nombre }}<template v-if="row.original.detalle"> · {{ row.original.detalle }}</template></span>
            </span>
        </template>
        <template #debe-cell="{ row }">
            {{ montoLado(row.original.debe) }}
        </template>
        <template #haber-cell="{ row }">
            {{ montoLado(row.original.haber) }}
        </template>
        <template #cuenta-footer>
            <span class="flex items-center gap-1 text-sm font-semibold tracking-normal text-highlighted normal-case">
                {{ cuadra(totales) ? 'Cuadra' : 'No cuadra' }}
                <UIcon
                    :name="cuadra(totales) ? 'i-lucide-check' : 'i-lucide-octagon-alert'"
                    :class="cuadra(totales) ? 'text-success' : 'text-error'"
                    class="size-4"
                />
            </span>
        </template>
        <template #debe-footer>
            <span class="text-sm font-semibold tabular-nums text-highlighted">{{ formatearQuetzales(totales.debe).replace('Q ', '') }}</span>
        </template>
        <template #haber-footer>
            <span class="text-sm font-semibold tabular-nums text-highlighted">{{ formatearQuetzales(totales.haber).replace('Q ', '') }}</span>
        </template>
    </UTable>
</template>
