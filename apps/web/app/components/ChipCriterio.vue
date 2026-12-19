<script setup lang="ts">
/**
 * Chip de un criterio puesto (tablero `Busqueda1216Resultados`): la etiqueta en pequeño, el valor y
 * «×» para quitarlo. El botón dice qué quita.
 */
defineProps<{
    criterio: Pick<CriterioCliente, 'clave' | 'etiqueta' | 'valor'>
}>()

defineEmits<{
    quitar: []
}>()
</script>

<template>
    <span
        class="inline-flex max-w-full items-center gap-1.5 rounded-full bg-primary/8 py-0.5 ps-3 pe-1 ring ring-primary/25"
        :data-criterio="criterio.clave"
    >
        <span class="shrink-0 text-xs text-primary/80">{{ criterio.etiqueta }}</span>
        <span class="truncate text-sm font-semibold text-primary">{{ criterio.valor }}</span>
        <UButton
            icon="i-lucide-x"
            color="primary"
            variant="link"
            size="xs"
            class="shrink-0 p-0.5"
            :aria-label="`Quitar ${criterio.etiqueta}: ${criterio.valor}`"
            @click="$emit('quitar')"
        />
    </span>
</template>
