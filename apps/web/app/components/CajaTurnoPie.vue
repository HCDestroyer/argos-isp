<script setup lang="ts">
import type Decimal from 'decimal.js'

/**
 * Pie de abrir y cerrar caja (diseño «Abrir y cerrar caja», 16 dic, pieza 4): a la izquierda
 * «Contado · debe haber» con su chip (o un texto del paso); a la derecha «Cancelar» o «Atrás» sin
 * borde y la acción en índigo (slot). En el teléfono, lo contado y el chip arriba y los botones
 * abajo, a lo ancho.
 */
const props = withDefaults(defineProps<{
    /** Con lo contado se muestra el resumen; sin él, `texto`. */
    contado?: Decimal | null
    esperado?: Decimal | null
    /** Sin lo que debe haber porque no se pudo leer: «· sin «debe haber»». */
    sinEsperado?: boolean
    texto?: string | null
    /** Aviso en ámbar de lo que falta para seguir. */
    falta?: string | null
    prefijo: string
}>(), {
    contado: null,
    esperado: null,
    sinEsperado: false,
    texto: null,
    falta: null,
})

const diferencia = computed(() => (props.contado && props.esperado ? props.contado.minus(props.esperado) : null))
</script>

<template>
    <div class="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
        <div
            class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted"
            :data-prueba="`${prefijo}-pie`"
        >
            <template v-if="contado">
                <span>Contado</span>
                <strong class="text-lg font-bold tabular-nums text-highlighted sm:text-sm">{{ formatearQuetzales(contado) }}</strong>
                <span
                    v-if="esperado"
                    class="max-sm:hidden"
                >· debe haber <strong class="font-bold tabular-nums text-highlighted">{{ formatearQuetzales(esperado) }}</strong></span>
                <span
                    v-else-if="sinEsperado"
                    class="max-sm:hidden"
                >· sin «debe haber»</span>
                <span class="flex-1 sm:hidden" />
                <UBadge
                    v-if="diferencia"
                    :label="etiquetaCuadre(diferencia)"
                    :color="colorDiferencia(diferencia)"
                    :icon="iconoDiferencia(diferencia)"
                    variant="subtle"
                    size="sm"
                    class="rounded-full"
                    :data-prueba="`${prefijo}-chip`"
                />
            </template>
            <span v-else-if="texto">{{ texto }}</span>
            <span
                v-if="falta"
                class="w-full text-xs text-warning"
                :data-prueba="`${prefijo}-falta`"
            >{{ falta }}</span>
        </div>
        <div class="flex w-full shrink-0 items-center gap-2 sm:w-auto">
            <slot />
        </div>
    </div>
</template>
