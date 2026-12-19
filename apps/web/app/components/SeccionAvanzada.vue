<script setup lang="ts">
/** Título de una sección de la búsqueda avanzada con cuántos criterios tiene puestos. */
defineProps<{
    id: string
    titulo: string
    icono: string
    puestos: number
}>()
</script>

<template>
    <h3
        :id="id"
        class="flex items-center gap-2 text-xs font-semibold tracking-[0.06em] text-muted uppercase"
    >
        <UIcon
            :name="icono"
            class="size-4"
        />
        {{ titulo }}
        <UBadge
            v-if="puestos"
            :label="String(puestos)"
            color="info"
            variant="soft"
            size="sm"
            class="ms-auto rounded-full"
            :aria-label="`${puestos} puestos`"
        />
    </h3>
</template>
