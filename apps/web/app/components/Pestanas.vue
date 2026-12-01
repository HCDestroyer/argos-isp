<script setup lang="ts" generic="T extends string | number">
import type { BadgeProps, TabsItem } from '@nuxt/ui'

/**
 * Pestañas segmentadas del panel: el único envoltorio (auditoría visual del 30 nov 2026, P2). El
 * estilo (barra gris, activa blanca, texto índigo) es del tema (`app.config.ts`, `tabs`); aquí solo
 * va lo que se repetía en cada pantalla:
 *
 * - la barra se desplaza dentro de sí en el teléfono (nunca la página);
 * - contadores grises (`contador`), rojos solo si piden acción (`tono: 'error'`);
 * - con `to` en una pestaña, elegirla navega a esa página; sin `to`, cambia el `v-model`.
 *
 * Va siempre dentro de la misma tarjeta que su contenido.
 */
const props = defineProps<{
    items: PestanaItem[]
    /** Nombre accesible de la lista de pestañas. */
    etiqueta?: string
}>()

const modelo = defineModel<T>({ required: true })

function contador(item: PestanaItem): TabsItem['badge'] {
    const valor = item.contador ?? (typeof item.badge === 'number' || typeof item.badge === 'string' ? item.badge : null)
    if (valor === null || valor === undefined || valor === '') {
        return typeof item.badge === 'object' ? item.badge : undefined
    }
    const badge: BadgeProps = {
        label: typeof valor === 'number' ? valor.toLocaleString('es-GT') : valor,
        color: item.tono === 'error' ? 'error' : 'neutral',
        variant: 'soft',
        size: 'sm',
    }
    return badge
}

const items = computed<TabsItem[]>(() => props.items.map(({ to: _to, contador: _contador, tono: _tono, ...item }) => ({
    ...item,
    badge: contador({ ...item, contador: _contador, tono: _tono }),
})))

const valor = computed({
    get: () => modelo.value,
    set: (nuevo: string | number) => {
        const elegido = props.items.find(p => String(p.value) === String(nuevo))
        if (elegido?.to) {
            void navigateTo(elegido.to)
            return
        }
        modelo.value = (typeof modelo.value === 'number' ? Number(nuevo) : String(nuevo)) as T
    },
})
</script>

<template>
    <UTabs
        v-model="valor"
        :items="items"
        :content="false"
        :aria-label="etiqueta"
        class="min-w-0 max-w-full"
        :ui="{
            list: 'w-auto max-w-full self-start overflow-x-auto',
            trigger: 'shrink-0 grow-0',
            leadingIcon: 'size-4',
            label: 'whitespace-nowrap',
            trailingBadge: 'tabular-nums',
        }"
    />
</template>
