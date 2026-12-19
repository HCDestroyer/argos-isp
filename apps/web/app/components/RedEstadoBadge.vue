<script setup lang="ts">
/** Estado de uso de una red con ícono y texto (Con espacio, Casi llena, Agotada, Sin usar). */
const props = defineProps<{
    ocupacion: OcupacionPool
}>()

const estado = computed(() => ESTADOS_RED[estadoRed(props.ocupacion)])
</script>

<template>
    <UBadge
        :label="estado.etiqueta"
        :icon="estado.icono"
        :color="estado.color"
        variant="subtle"
        size="sm"
        class="rounded-full"
        data-prueba="estado-red"
    />
</template>
