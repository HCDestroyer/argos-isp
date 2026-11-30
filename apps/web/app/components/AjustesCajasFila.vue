<script setup lang="ts">
/**
 * Fila de Ajustes › Cajas y efectivo (tablero B11AjustesCajas): ícono, título y explicación a la
 * izquierda; el control a la derecha (en el teléfono, debajo).
 */
defineProps<{
    icono: string
    titulo: string
    ayuda?: string
}>()
</script>

<template>
    <div
        class="flex flex-col gap-3 border-b border-(--ax-borde) py-3.5 last-of-type:border-b-0 sm:flex-row sm:items-start"
        data-fila-ajuste
    >
        <span class="pastilla-icono pastilla-tono tono-marca hidden size-8.5 shrink-0 rounded-xl sm:inline-flex">
            <UIcon
                :name="icono"
                class="size-4"
            />
        </span>
        <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold text-highlighted">
                {{ titulo }}
            </p>
            <p class="max-w-[32.5rem] text-xs text-muted">
                <slot name="ayuda">
                    {{ ayuda }}
                </slot>
            </p>
        </div>
        <div class="shrink-0">
            <slot />
        </div>
    </div>
</template>
