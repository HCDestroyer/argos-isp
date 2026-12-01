<script setup lang="ts">
/**
 * La isla de cada paso del asistente: encabezado («2 · Red» y su frase, con lo de la derecha), el
 * cuerpo que se desplaza dentro de la isla y el pie con las acciones (en el teléfono, la isla fija
 * abajo con la acción principal, `PanelBarraAccion`). Un solo nivel de tarjeta: lo de adentro son
 * paneles grises sin borde.
 */
const props = withDefaults(defineProps<{
    titulo: string
    subtitulo?: string
    /** Sin relleno en el cuerpo (tablas que llegan al borde). */
    sinRelleno?: boolean
}>(), {
    subtitulo: undefined,
    sinRelleno: false,
})

const slots = useSlots()
</script>

<template>
    <section
        class="surface-card flex min-w-0 flex-col rounded-isla lg:min-h-0 lg:flex-1"
        data-prueba="traer-tarjeta"
    >
        <header class="flex flex-wrap items-start justify-between gap-3 border-b border-(--ax-borde) px-4 py-3 sm:px-5">
            <div class="flex min-w-0 flex-col">
                <h2 class="text-lg font-bold text-highlighted">
                    {{ props.titulo }}
                </h2>
                <p
                    v-if="props.subtitulo"
                    class="text-sm text-muted"
                >
                    {{ props.subtitulo }}
                </p>
            </div>
            <slot name="derecha" />
        </header>
        <div
            class="flex min-w-0 flex-col *:shrink-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
            :class="props.sinRelleno ? '' : 'gap-4 p-4 sm:px-5'"
        >
            <slot />
        </div>
        <PanelBarraAccion
            v-if="hayContenido(slots.pie?.())"
            estirar
            class="lg:flex-wrap lg:items-center lg:justify-end lg:rounded-b-isla lg:border-t lg:border-(--ax-borde) lg:bg-(--ax-tarjeta) lg:px-5 lg:py-3.5"
            data-prueba="traer-pie"
        >
            <slot name="pie" />
        </PanelBarraAccion>
    </section>
</template>
