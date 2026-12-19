<script setup lang="ts">
/**
 * Lista con búsqueda y filtros fijos (decisión del PM del 16 dic, patrón `Aud1216Listas`): el
 * encabezado de la página, la búsqueda, los filtros y la cabecera de columnas quedan quietos; solo
 * las filas se desplazan dentro de la tarjeta y la paginación queda fija al pie.
 *
 * Huecos, de arriba abajo:
 * - `#encima`: lo que va sobre la tarjeta (contadores que filtran; después, el panel de búsqueda
 *   avanzada). No se desplaza.
 * - `#antes`: lo que va antes del buscador en escritorio (pestañas de la lista, tablero
 *   `Busqueda1216Resultados`). En el teléfono no aparece: va en la hoja de filtros.
 * - `#busqueda`: el buscador. Siempre visible, también en el teléfono.
 * - `#junto`: lo que va junto al buscador, también en el teléfono («Guardadas», «Búsqueda
 *   avanzada», el contador).
 * - `#filtros`: accesos rápidos, «Más filtros», «Limpiar». En el teléfono se pliegan en el botón
 *   «Filtros (n)» junto al buscador.
 * - `#panel`: el panel de filtros que abre la pantalla («Más filtros»); se pliega con `#filtros`.
 * - `#chips`: los criterios puestos (chips de la búsqueda avanzada), entre los filtros y la tabla.
 * - por defecto: la tabla (`UTable` con `sticky` y `class="min-h-0 flex-1"`, que es quien desplaza
 *   las filas con la cabecera fija) o el error con «Reintentar».
 * - `#pie`: la paginación (`PaginacionCursor`).
 *
 * El componente ocupa el alto que queda en `PanelPagina` (`min-h-0 flex-1`). En una pantalla muy
 * baja la tarjeta conserva un mínimo y entonces se desplaza la página entera.
 */
withDefaults(defineProps<{
    /** Filtros puestos, para «Filtros (n)» del teléfono. */
    filtrosActivos?: number
    /** Nombre accesible de la zona de búsqueda y filtros. */
    etiqueta?: string
    /**
     * Teléfono: «Filtros (n)» abre la hoja de filtros de la pantalla (búsqueda avanzada) en lugar
     * de desplegar `#filtros` bajo el buscador; `#filtros` queda solo en escritorio.
     */
    hojaFiltros?: boolean
}>(), {
    filtrosActivos: 0,
    etiqueta: 'Buscar y filtrar',
    hojaFiltros: false,
})

defineEmits<{
    /** Con `hojaFiltros`: «Filtros (n)» del teléfono. */
    abrirFiltros: []
}>()

/** Teléfono: filtros desplegados bajo el buscador. En escritorio no cambia nada. */
const filtrosAbiertos = defineModel<boolean>('filtrosAbiertos', { default: false })
</script>

<template>
    <div
        class="flex min-h-0 flex-1 flex-col gap-4"
        data-prueba="lista-fija"
    >
        <div
            v-if="$slots.encima"
            class="shrink-0"
        >
            <slot name="encima" />
        </div>

        <div class="surface-card flex min-h-72 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl">
            <div
                class="flex shrink-0 flex-col gap-3 p-3 sm:p-4"
                role="search"
                :aria-label="etiqueta"
                data-prueba="lista-fija-barra"
            >
                <div class="flex flex-wrap items-center gap-2">
                    <div
                        v-if="$slots.antes"
                        class="hidden shrink-0 items-center gap-1.5 sm:flex"
                    >
                        <slot name="antes" />
                    </div>
                    <div
                        class="flex min-w-0 flex-1 items-center gap-2"
                        :class="[$slots.antes ? '' : 'sm:flex-initial', hojaFiltros ? 'basis-full sm:basis-0' : '']"
                    >
                        <div
                            class="min-w-0 flex-1"
                            :class="$slots.antes ? '' : 'sm:flex-initial'"
                        >
                            <slot name="busqueda" />
                        </div>
                        <UButton
                            v-if="($slots.filtros || $slots.panel) && !hojaFiltros"
                            icon="i-lucide-sliders-horizontal"
                            :label="filtrosActivos ? `Filtros (${filtrosActivos})` : 'Filtros'"
                            color="neutral"
                            :variant="filtrosAbiertos ? 'subtle' : 'outline'"
                            :aria-expanded="filtrosAbiertos"
                            :aria-controls="[$slots.filtros ? 'lista-fija-accesos' : '', $slots.panel ? 'lista-fija-filtros' : ''].filter(Boolean).join(' ')"
                            size="sm"
                            class="shrink-0 rounded-full sm:hidden"
                            data-prueba="filtros-telefono"
                            @click="filtrosAbiertos = !filtrosAbiertos"
                        />
                    </div>
                    <div
                        v-if="$slots.junto || hojaFiltros"
                        class="flex shrink-0 items-center gap-2"
                        :class="hojaFiltros ? 'w-full sm:w-auto' : ''"
                    >
                        <UButton
                            v-if="hojaFiltros"
                            icon="i-lucide-sliders-horizontal"
                            :label="filtrosActivos ? `Filtros (${filtrosActivos})` : 'Filtros'"
                            :color="filtrosActivos ? 'primary' : 'neutral'"
                            :variant="filtrosActivos ? 'subtle' : 'outline'"
                            aria-haspopup="dialog"
                            size="sm"
                            class="shrink-0 rounded-full sm:hidden"
                            data-prueba="filtros-telefono"
                            @click="$emit('abrirFiltros')"
                        />
                        <slot name="junto" />
                    </div>
                    <div
                        v-if="$slots.filtros"
                        id="lista-fija-accesos"
                        class="w-full flex-wrap items-center gap-1.5 sm:flex sm:w-auto"
                        :class="filtrosAbiertos && !hojaFiltros ? 'flex' : 'hidden'"
                        data-prueba="lista-fija-filtros"
                    >
                        <slot name="filtros" />
                    </div>
                </div>
                <div
                    v-if="$slots.panel"
                    id="lista-fija-filtros"
                    class="max-h-[45dvh] overflow-y-auto sm:block sm:max-h-none sm:overflow-visible"
                    :class="filtrosAbiertos ? 'block' : 'hidden'"
                >
                    <slot name="panel" />
                </div>
            </div>

            <div
                v-if="$slots.chips"
                class="shrink-0 px-3 pb-3 sm:px-4"
            >
                <slot name="chips" />
            </div>

            <div
                class="flex min-h-0 flex-1 flex-col"
                data-prueba="lista-fija-filas"
            >
                <slot />
            </div>

            <div
                v-if="$slots.pie"
                class="shrink-0 border-t border-(--ax-borde) px-3 py-2 sm:px-4"
            >
                <slot name="pie" />
            </div>
        </div>
    </div>
</template>
