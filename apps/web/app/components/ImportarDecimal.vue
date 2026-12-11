<script setup lang="ts">
/**
 * Separador decimal de los archivos (tablero `Pend1210ImportarCsvConexion`): control segmentado
 * Punto / Coma con la opción elegida en blanco sobre la barra gris, como las pestañas del sistema
 * visual. `ejemplo` agrega «· 1,250.50» y «· 1.250,50» (el general); sin él, el de cada archivo.
 */
const props = withDefaults(defineProps<{
    nombre: string
    ejemplo?: boolean
    disabled?: boolean
}>(), {
    ejemplo: false,
    disabled: false,
})

const decimal = defineModel<DecimalCsv>({ required: true })

const opciones = computed<{ valor: DecimalCsv, etiqueta: string }[]>(() => [
    { valor: 'punto', etiqueta: props.ejemplo ? 'Punto · 1,250.50' : 'Punto' },
    { valor: 'coma', etiqueta: props.ejemplo ? 'Coma · 1.250,50' : 'Coma' },
])
</script>

<template>
    <div
        role="group"
        :aria-label="props.nombre"
        class="inline-flex shrink-0 gap-0.5 rounded-lg bg-(--ax-panel) p-0.5"
    >
        <UButton
            v-for="o in opciones"
            :key="o.valor"
            :label="o.etiqueta"
            size="xs"
            color="neutral"
            variant="ghost"
            :disabled="props.disabled"
            :aria-pressed="decimal === o.valor"
            class="rounded-md px-2"
            :class="decimal === o.valor ? 'bg-(--ax-pestana-activa) font-semibold text-highlighted shadow-xs ring ring-(--ax-pestana-borde)' : 'text-muted'"
            :data-decimal="o.valor"
            @click="decimal = o.valor"
        />
    </div>
</template>
