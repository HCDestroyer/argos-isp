<script setup lang="ts">
/** Tipo de servicio (Internet, Cable, IPTV, Mixto) con ícono + texto + color fijo (`utils/tiposServicio.ts`). */
const props = withDefaults(defineProps<{
    tipo: TipoServicio
    size?: 'sm' | 'md'
}>(), {
    size: 'sm',
})

const visual = computed(() => TIPOS_SERVICIO[props.tipo])
</script>

<template>
    <UBadge
        :label="visual.etiqueta"
        :icon="visual.icono"
        color="neutral"
        variant="soft"
        :size="size"
        :class="['rounded-full ring-0', visual.clases]"
        :ui="{ leadingIcon: 'text-current' }"
        :data-tipo-servicio="tipo"
    />
</template>
