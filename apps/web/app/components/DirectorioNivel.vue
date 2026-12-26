<script setup lang="ts">
/**
 * Control segmentado del nivel de una empresa en «Quién puede buscar» (tablero `DirAlcance`):
 * Ninguno · Resultado · Básica · Servicios, con «Como su rol» primero en una persona. Lo que el
 * servidor no permite queda apagado; la explicación («Este servidor te deja ver hasta …») va en el
 * encabezado de cada servidor: el de aquí y el del servidor, gana el menor.
 */
const props = withDefaults(defineProps<{
    /** El nivel más alto que deja ver ese servidor. */
    tope: NivelDirectorio
    /** Nombre del servidor y la empresa, para el lector de pantalla. */
    etiqueta: string
    /** En una persona: la opción «Como su rol» (valor `rol`). */
    conRol?: boolean
}>(), {
    conRol: false,
})

const valor = defineModel<NivelAlcance | 'rol'>({ required: true })

const opciones = computed(() => [
    ...(props.conRol ? [{ label: 'Como su rol', value: 'rol' }] : []),
    ...ORDEN_NIVELES.map((nivel) => {
        return { label: NIVELES[nivel].etiqueta, value: nivel, disabled: pasaDelTope(nivel, props.tope) }
    }),
])

const elegido = computed<string>({
    get: () => valor.value,
    set: (nuevo) => {
        if (nuevo === 'rol' || (ORDEN_NIVELES as readonly string[]).includes(nuevo)) {
            valor.value = nuevo as NivelAlcance | 'rol'
        }
    },
})
</script>

<template>
    <UTabs
        v-model="elegido"
        :items="opciones"
        :content="false"
        size="xs"
        :aria-label="`Nivel en ${etiqueta}`"
        class="min-w-0 max-w-full"
        :ui="{ list: 'max-w-full overflow-x-auto', trigger: 'shrink-0 px-2.5 data-disabled:opacity-40' }"
        data-prueba="nivel-directorio"
    />
</template>
