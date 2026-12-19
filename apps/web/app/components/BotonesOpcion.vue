<script setup lang="ts" generic="T extends string | number | boolean | null">
/**
 * Elección de una opción entre pocas, como pestañas segmentadas (barra gris, activa blanca; sistema
 * visual del 30 nov): «Da igual · Sí · No», «Cliente · Servicio · Las dos».
 */
defineProps<{
    opciones: { valor: T, etiqueta: string }[]
    etiqueta: string
}>()

const modelo = defineModel<T>({ required: true })
</script>

<template>
    <div
        class="inline-flex w-fit flex-wrap gap-0.5 rounded-xl bg-(--ax-panel) p-0.5"
        role="radiogroup"
        :aria-label="etiqueta"
    >
        <UButton
            v-for="opcion in opciones"
            :key="String(opcion.valor)"
            :label="opcion.etiqueta"
            color="neutral"
            variant="ghost"
            size="sm"
            role="radio"
            :aria-checked="modelo === opcion.valor"
            class="rounded-lg"
            :class="modelo === opcion.valor ? 'bg-(--ax-tarjeta) font-semibold text-primary shadow-sm' : 'text-muted'"
            @click="modelo = opcion.valor"
        />
    </div>
</template>
