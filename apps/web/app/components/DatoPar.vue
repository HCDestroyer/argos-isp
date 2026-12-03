<script setup lang="ts">
/**
 * Par etiqueta/valor en una fila (tableros `Pend1203*`: equipo de la antena, VLAN del punto): la
 * etiqueta gris a la izquierda y el valor a la derecha. Sin valor muestra `—`.
 */
withDefaults(defineProps<{
    etiqueta: string
    valor?: string | number | null
    mono?: boolean
}>(), {
    valor: null,
    mono: false,
})
</script>

<template>
    <div class="flex items-baseline justify-between gap-3 border-b border-(--ax-borde) py-2.5 text-sm last:border-b-0">
        <span class="shrink-0 text-muted">{{ etiqueta }}</span>
        <span
            class="min-w-0 text-end break-words text-highlighted"
            :class="{ 'font-mono text-[0.8rem]': mono }"
        ><slot>{{ valor === null || valor === '' ? '—' : valor }}</slot></span>
    </div>
</template>
