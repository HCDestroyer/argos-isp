<script setup lang="ts">
/**
 * El control segmentado «Ligar / Crear / Omitir» de una fila del asistente (tablero
 * PlanSmartoltImportarElegir): la opción elegida en blanco sobre la barra gris, como las pestañas
 * segmentadas del sistema visual.
 */
const props = defineProps<{
    opciones: ReadonlyArray<{ valor: AccionTraida, etiqueta: string, icono: string }>
    nombre: string
}>()

const accion = defineModel<AccionTraida>({ required: true })
</script>

<template>
    <div
        role="group"
        :aria-label="`Qué hacer con ${props.nombre}`"
        class="inline-flex max-w-full flex-wrap gap-0.5 self-start rounded-xl bg-(--ax-panel) p-1"
    >
        <UButton
            v-for="o in props.opciones"
            :key="o.valor"
            :label="o.etiqueta"
            :icon="o.icono"
            size="sm"
            color="neutral"
            variant="ghost"
            :aria-pressed="accion === o.valor"
            class="rounded-lg"
            :class="accion === o.valor ? 'bg-(--ax-pestana-activa) font-semibold text-primary shadow-xs ring ring-(--ax-pestana-borde)' : 'text-muted'"
            :data-accion="o.valor"
            @click="accion = o.valor"
        />
    </div>
</template>
