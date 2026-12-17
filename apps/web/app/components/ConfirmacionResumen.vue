<script setup lang="ts">
/**
 * Resumen de una confirmación (regla de 4 niveles, auditoría visual del 30 nov 2026): pares
 * etiqueta/valor en un panel gris, la etiqueta a la izquierda y el valor a la derecha en negrita.
 * Lo usan `ConfirmacionModal` y `AccionMotivoModal`.
 */
defineProps<{
    filas: ResumenConfirmacion[]
}>()
</script>

<template>
    <dl
        class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) px-3 py-2.5 text-sm"
        data-prueba="resumen-confirmacion"
    >
        <div
            v-for="fila in filas"
            :key="fila.etiqueta"
            class="flex items-baseline justify-between gap-3"
        >
            <dt class="shrink-0 text-muted">
                {{ fila.etiqueta }}
            </dt>
            <dd class="min-w-0 break-words text-end font-semibold tabular-nums text-highlighted">
                {{ fila.valor }}
            </dd>
        </div>
    </dl>
</template>
