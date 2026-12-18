<script setup lang="ts">
/**
 * Lado derecho del encabezado de abrir y cerrar caja (diseño «Abrir y cerrar caja», 16 dic, pieza
 * 1), en el slot `#actions` de `UModal`: en el centro «Antes de cobrar», «Caja abierta», «Turno
 * cerrado» o los pasos Contar · Revisar · Entregar; a la derecha la ayuda y cerrar. En el teléfono
 * la flecha «Atrás» va a la izquierda del título (la ventana es a pantalla completa) y cerrar no se
 * repite. Cerrar y Atrás avisan con `salir`: la ventana decide si pide confirmar.
 */
const props = withDefaults(defineProps<{
    /** Pastilla del centro; sin ella y sin pasos, el centro queda vacío. */
    pastilla?: { texto: string, icono: string } | null
    /** Pasos del cierre y el actual (1 a 3). */
    pasos?: readonly string[]
    paso?: number
}>(), {
    pastilla: null,
    pasos: () => [],
    paso: 1,
})

const emit = defineEmits<{
    salir: []
}>()

const conPasos = computed(() => props.pasos.length > 0)
</script>

<template>
    <UButton
        icon="i-lucide-chevron-left"
        color="neutral"
        variant="outline"
        aria-label="Atrás"
        class="-order-1 shrink-0 rounded-full sm:hidden"
        data-prueba="turno-atras"
        @click="emit('salir')"
    />
    <div class="hidden min-w-0 flex-1 justify-center px-4 md:flex">
        <ol
            v-if="conPasos"
            class="flex items-center gap-2"
            aria-label="Pasos del cierre"
        >
            <template
                v-for="(titulo, indice) in pasos"
                :key="titulo"
            >
                <li
                    class="flex items-center gap-2 text-sm font-semibold"
                    :class="paso === indice + 1 ? 'text-primary' : paso > indice + 1 ? 'text-success' : 'text-muted'"
                    :aria-current="paso === indice + 1 ? 'step' : undefined"
                >
                    <span
                        class="flex size-6 items-center justify-center rounded-full text-xs"
                        :class="paso === indice + 1 ? 'bg-primary text-inverted ring-4 ring-primary/15' : paso > indice + 1 ? 'bg-(--ax-success-fondo) text-success' : 'bg-(--ax-panel) text-muted'"
                    >
                        <UIcon
                            v-if="paso > indice + 1"
                            name="i-lucide-check"
                            class="size-3.5"
                        />
                        <template v-else>{{ indice + 1 }}</template>
                    </span>
                    {{ titulo }}
                </li>
                <li
                    v-if="indice < pasos.length - 1"
                    class="h-px w-11 bg-(--ax-borde)"
                    aria-hidden="true"
                />
            </template>
        </ol>
        <UBadge
            v-else-if="pastilla"
            :label="pastilla.texto"
            :icon="pastilla.icono"
            color="neutral"
            variant="soft"
            class="rounded-full px-3 py-1"
            data-prueba="turno-pastilla"
        />
    </div>
    <span
        v-if="!conPasos && !pastilla"
        class="flex-1 max-md:hidden"
    />
    <span class="ms-auto flex shrink-0 items-center gap-1 md:ms-0">
        <AyudaBoton solo-icono />
        <UButton
            icon="i-lucide-x"
            color="neutral"
            variant="ghost"
            aria-label="Cerrar"
            class="max-sm:hidden"
            data-prueba="turno-cerrar"
            @click="emit('salir')"
        />
    </span>
</template>
