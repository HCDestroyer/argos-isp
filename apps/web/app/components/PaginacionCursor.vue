<script setup lang="ts">
/**
 * Controles de una lista con cursor: la API solo da "siguiente", así que se muestra el número
 * de página y los botones anterior/siguiente (sin total). Va debajo de `UTable`.
 *
 * Con `v-model:limite` muestra «Ver 25 / 50 / 100» (patrón `Aud1216Listas`) y, sin total de la API,
 * «hay más» cuando existe otra página (decisión 9 del PM, 16 dic).
 */
const props = withDefaults(defineProps<{
    pagina: number
    hayAnterior: boolean
    haySiguiente: boolean
    cargando?: boolean
    /** Filas en la página actual, para el texto de la izquierda. */
    filas?: number
    /** Filas por página elegidas (`useLimiteLista`); sin él no se muestra «Ver». */
    limite?: LimiteLista
}>(), {
    cargando: false,
    filas: undefined,
    limite: undefined,
})

const emit = defineEmits<{
    'anterior': []
    'siguiente': []
    'update:limite': [limite: LimiteLista]
}>()

const conLimite = computed(() => props.limite !== undefined)
</script>

<template>
    <div
        class="flex items-center justify-between gap-3"
        :class="conLimite ? 'flex-wrap' : 'border-t border-default pt-3'"
    >
        <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <div
                v-if="conLimite"
                class="flex items-center gap-2"
                data-prueba="ver-limite"
            >
                <span class="text-sm text-muted">Ver</span>
                <UFieldGroup
                    size="xs"
                    role="group"
                    aria-label="Filas por página"
                >
                    <UButton
                        v-for="opcion in LIMITES_LISTA"
                        :key="opcion"
                        :label="String(opcion)"
                        color="neutral"
                        :variant="limite === opcion ? 'solid' : 'outline'"
                        :aria-pressed="limite === opcion"
                        :aria-label="`Ver ${opcion} por página`"
                        :disabled="cargando"
                        class="tabular-nums"
                        @click="limite !== opcion && emit('update:limite', opcion)"
                    />
                </UFieldGroup>
            </div>
            <p
                class="text-sm text-muted"
                data-prueba="paginacion-texto"
            >
                Página {{ pagina }}<span
                    v-if="filas !== undefined"
                    :class="conLimite ? 'max-sm:hidden' : ''"
                > · {{ filas }} {{ filas === 1 ? 'fila' : 'filas' }}</span><template v-if="conLimite && haySiguiente">
                    · hay más
                </template>
            </p>
        </div>

        <!-- Con «Ver», en el teléfono los botones quedan solo con la flecha (todo en una línea). -->
        <div class="flex gap-2">
            <UButton
                label="Anterior"
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="outline"
                size="sm"
                aria-label="Anterior"
                :ui="conLimite ? { label: 'max-sm:sr-only' } : undefined"
                :disabled="!hayAnterior || cargando"
                @click="emit('anterior')"
            />
            <UButton
                label="Siguiente"
                trailing-icon="i-lucide-chevron-right"
                color="neutral"
                variant="outline"
                size="sm"
                aria-label="Siguiente"
                :ui="conLimite ? { label: 'max-sm:sr-only' } : undefined"
                :disabled="!haySiguiente || cargando"
                @click="emit('siguiente')"
            />
        </div>
    </div>
</template>
