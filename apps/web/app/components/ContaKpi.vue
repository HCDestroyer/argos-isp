<script setup lang="ts">
/**
 * Cifra corta dentro de una tarjeta de Finanzas (tableros de contabilidad B5–B10, `kpi2`): título con
 * su ícono, la cifra grande y una línea de contexto. Sin cifra (`valor` nulo) no se pinta nada: la
 * lista muestra su error o su esqueleto, nunca un total inventado.
 */
withDefaults(defineProps<{
    titulo: string
    icono?: string
    valor: string | null
    detalle?: string
    /** Cifra en ámbar (constancias con más de 30 días). */
    aviso?: boolean
}>(), {
    icono: undefined,
    detalle: undefined,
    aviso: false,
})
</script>

<template>
    <div
        v-if="valor !== null"
        class="flex min-w-0 flex-1 flex-col gap-0.5 rounded-xl bg-(--ax-panel) px-3.5 py-2.5"
        data-prueba="conta-kpi"
    >
        <span class="flex items-center gap-1.5 text-xs text-muted">
            <UIcon
                v-if="icono"
                :name="icono"
                class="size-3.5 shrink-0"
            />
            {{ titulo }}
        </span>
        <span
            class="text-xl font-bold tabular-nums sm:text-2xl"
            :class="aviso ? 'text-warning' : 'text-highlighted'"
        >{{ valor }}</span>
        <span
            v-if="detalle"
            class="truncate text-xs text-muted"
        >{{ detalle }}</span>
    </div>
</template>
