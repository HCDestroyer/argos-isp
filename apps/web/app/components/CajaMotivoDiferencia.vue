<script setup lang="ts" generic="T extends string">
import type Decimal from 'decimal.js'

/**
 * El mismo bloque de motivo al abrir y al cerrar la caja (diseño «Abrir y cerrar caja», 16 dic):
 * «Hay una diferencia de − Q 20.00: explica por qué», el motivo de una lista y la nota
 * obligatoria. Rojo si falta, ámbar si sobra. Al abrir va debajo de «Efectivo en caja»; al cerrar,
 * en «Revisar».
 */
defineProps<{
    diferencia: Decimal
    opciones: readonly { valor: T, etiqueta: string }[]
    /** `cierre-motivo` o `apertura-motivo`. */
    prueba: string
}>()

const motivo = defineModel<T | null>('motivo', { required: true })
const nota = defineModel<string>('nota', { required: true })
</script>

<template>
    <div
        class="flex flex-col gap-3 rounded-2xl border p-4"
        :class="diferencia.isNegative() ? 'border-error/30 bg-(--ax-error-fondo)' : 'border-warning/40 bg-(--ax-warning-fondo)'"
        :data-prueba="prueba"
    >
        <p
            class="text-sm font-bold"
            :class="diferencia.isNegative() ? 'text-error' : 'text-warning'"
        >
            Hay una diferencia de {{ diferenciaConSigno(diferencia) }}: explica por qué
        </p>
        <div
            class="flex flex-wrap gap-2"
            role="group"
            aria-label="Motivo de la diferencia"
        >
            <UButton
                v-for="opcion in opciones"
                :key="opcion.valor"
                :label="opcion.etiqueta"
                :color="motivo === opcion.valor ? 'primary' : 'neutral'"
                variant="outline"
                :aria-pressed="motivo === opcion.valor"
                class="rounded-full"
                :class="motivo === opcion.valor ? 'bg-primary/10' : 'bg-(--ax-tarjeta)'"
                @click="motivo = opcion.valor"
            />
        </div>
        <UTextarea
            v-model="nota"
            :rows="2"
            autoresize
            placeholder="Nota (obligatoria)"
            aria-label="Nota del motivo de la diferencia"
            class="w-full"
        />
        <p class="text-xs text-muted">
            Queda en la bitácora y en el corte con tu nombre.
        </p>
    </div>
</template>
