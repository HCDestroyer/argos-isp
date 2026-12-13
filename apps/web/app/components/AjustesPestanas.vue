<script setup lang="ts">
/**
 * Pestañas segmentadas dentro de la tarjeta de un ajuste agrupado (tableros Bancos, PortalCliente y
 * Respaldos, PM 13 dic 2026): barra gris con la elegida en blanco, cada una con su ícono y, si
 * hace falta, una insignia («Pronto»). En el teléfono ocupan el ancho, repartidas por igual.
 */
const props = defineProps<{
    items: { id: string, etiqueta: string, icono: string, insignia?: string }[]
}>()

const elegida = defineModel<string>({ required: true })

const tabs = computed(() => props.items.map(item => ({
    label: item.etiqueta,
    value: item.id,
    icon: item.icono,
    ...(item.insignia ? { badge: { label: item.insignia, color: 'neutral' as const, variant: 'soft' as const, size: 'sm' as const, class: 'max-sm:hidden' } } : {}),
})))
</script>

<template>
    <UTabs
        v-model="elegida"
        :items="tabs"
        :content="false"
        class="min-w-0 max-w-full max-lg:w-full"
        :ui="{
            list: 'w-full lg:w-auto max-w-full self-start overflow-x-auto',
            trigger: 'grow max-lg:basis-0 lg:shrink-0 lg:grow-0',
            leadingIcon: 'size-4 max-sm:hidden',
        }"
        data-prueba="pestanas-ajuste"
    />
</template>
