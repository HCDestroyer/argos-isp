<script setup lang="ts" generic="T extends string">
/**
 * Pastillas de filtro con su contador («Todos 13», «Por revisar 5»): la elegida en índigo y el
 * resto con contorno (tablero `Avisos`). Un grupo de botones con `aria-pressed`.
 */
defineProps<{
    items: { valor: T, etiqueta: string, contador?: number | null }[]
    etiqueta: string
}>()

const modelo = defineModel<T>({ required: true })
</script>

<template>
    <div
        class="flex flex-wrap items-center gap-2"
        role="group"
        :aria-label="etiqueta"
    >
        <UButton
            v-for="item in items"
            :key="item.valor"
            :color="modelo === item.valor ? 'primary' : 'neutral'"
            :variant="modelo === item.valor ? 'solid' : 'outline'"
            :aria-pressed="modelo === item.valor"
            class="rounded-full"
            :data-pastilla="item.valor"
            @click="modelo = item.valor"
        >
            {{ item.etiqueta }}
            <UBadge
                v-if="item.contador !== undefined && item.contador !== null"
                :label="String(item.contador)"
                color="neutral"
                variant="subtle"
                size="sm"
                class="tabular-nums"
                :class="modelo === item.valor ? 'bg-white text-primary-700 ring-0 dark:text-primary-800' : ''"
            />
        </UButton>
    </div>
</template>
