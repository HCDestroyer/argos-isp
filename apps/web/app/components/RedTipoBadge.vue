<script setup lang="ts">
/** Para qué es una red: Clientes, Pública o Gestión, con su ícono. */
const props = defineProps<{
    red: RedIpv4
}>()

const tipo = computed(() => TIPOS_RED[tipoRed(props.red)])
</script>

<template>
    <UBadge
        :label="tipo.etiqueta"
        :icon="tipo.icono"
        :color="tipo.color"
        variant="subtle"
        size="sm"
        class="rounded-full"
        data-prueba="tipo-red"
    />
</template>
