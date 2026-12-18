<script setup lang="ts">
/**
 * Pantalla final de abrir y cerrar caja (diseño «Abrir y cerrar caja», 16 dic): el ícono en su
 * círculo, el título, una línea con la caja y el turno, las mismas tres cifras (Debía haber ·
 * Contaste · Diferencia) y las acciones. También la usan «ya abierta», «ya cerrada» (409) y «sin
 * permiso», sin cifras. En el teléfono las acciones bajan al fondo, a lo ancho.
 */
const props = withDefaults(defineProps<{
    tono: 'exito' | 'advertencia' | 'error' | 'neutral'
    icono: string
    titulo: string
    linea?: string | null
    cifras?: { debia: string | null, contaste: string | null, diferencia: string | null } | null
    nota?: string | null
    prueba: string
}>(), {
    linea: null,
    cifras: null,
    nota: null,
})

const CIRCULO = {
    exito: 'bg-(--ax-success-fondo) text-success',
    advertencia: 'bg-(--ax-warning-fondo) text-warning',
    error: 'bg-(--ax-error-fondo) text-error',
    neutral: 'bg-(--ax-panel) text-muted',
} as const

/** Diferencia en verde si cuadra, en rojo si falta, en ámbar si sobra. */
const tonoDiferencia = computed(() => {
    const valor = props.cifras?.diferencia
    if (!valor || valor === 'Cuadra') {
        return 'text-success'
    }
    return valor.startsWith('−') ? 'text-error' : 'text-warning'
})
</script>

<template>
    <div
        class="flex min-h-full flex-col items-center justify-center gap-4 px-4 py-8 text-center sm:py-12"
        :data-prueba="prueba"
    >
        <span
            class="flex size-20 shrink-0 items-center justify-center rounded-full"
            :class="CIRCULO[tono]"
        >
            <UIcon
                :name="icono"
                class="size-9"
            />
        </span>
        <h3 class="text-2xl font-bold text-highlighted">
            {{ titulo }}
        </h3>
        <p
            v-if="linea"
            class="max-w-xl text-sm text-muted"
        >
            {{ linea }}
        </p>
        <div
            v-if="cifras"
            class="grid w-full max-w-xl grid-cols-1 gap-2 sm:grid-cols-3"
        >
            <div class="flex flex-col rounded-xl bg-(--ax-panel) p-3 text-start">
                <span class="text-xs text-muted">Debía haber</span>
                <span class="text-xl font-bold tabular-nums text-highlighted">{{ cifras.debia ?? '—' }}</span>
            </div>
            <div class="flex flex-col rounded-xl bg-(--ax-panel) p-3 text-start">
                <span class="text-xs text-muted">Contaste</span>
                <span class="text-xl font-bold tabular-nums text-highlighted">{{ cifras.contaste ?? '—' }}</span>
            </div>
            <div class="flex flex-col rounded-xl bg-(--ax-panel) p-3 text-start">
                <span class="text-xs text-muted">Diferencia</span>
                <span
                    class="text-xl font-bold tabular-nums"
                    :class="cifras.diferencia ? tonoDiferencia : 'text-highlighted'"
                    :data-prueba="`${prueba}-diferencia`"
                >{{ cifras.diferencia ?? '—' }}</span>
            </div>
        </div>
        <slot />
        <p
            v-if="nota"
            class="max-w-xl text-sm text-muted"
        >
            {{ nota }}
        </p>
        <div class="flex w-full flex-wrap justify-center gap-2 max-sm:mt-auto max-sm:flex-col sm:w-auto">
            <slot name="acciones" />
        </div>
    </div>
</template>
