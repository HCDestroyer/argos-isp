<script setup lang="ts">
/**
 * Ayuda de la caja de Clientes (tablero `Busqueda1216Simple`, `q: ayuda`): al enfocar la caja vacía
 * dice qué se puede escribir. La última línea abre la búsqueda avanzada para combinar criterios.
 */
defineEmits<{
    avanzada: []
}>()

const TIPOS: { icono: string, titulo: string, ejemplo: string, nuevo?: boolean }[] = [
    { icono: 'i-lucide-user', titulo: 'Nombre, código o nombre fiscal', ejemplo: 'Rosa Méndez · C-000412 · Comercial El Progreso' },
    { icono: 'i-lucide-id-card', titulo: 'NIT o DPI', ejemplo: '1234567-8 · 2598 45678 0101' },
    { icono: 'i-lucide-phone', titulo: 'Teléfono, móvil o correo', ejemplo: '5512-3344 · rosa@correo.com · contacto del servicio' },
    { icono: 'i-lucide-map-pin', titulo: 'Dirección del cliente o de sus servicios', ejemplo: '5a calle zona 1 · aldea el rosario · sin tildes ni mayúsculas', nuevo: true },
    { icono: 'i-lucide-receipt-text', titulo: 'Número de factura o recibo', ejemplo: '4512 · A-4512 · FAC-A 004512 · UUID del DTE · R-009581 · número de Mikrowisp', nuevo: true },
    { icono: 'i-lucide-network', titulo: 'Usuario PPPoE o IP', ejemplo: 'rosa.mendez · 100.64.3.21 · 2803:d100:1a::/56' },
]
</script>

<template>
    <div
        class="flex flex-col gap-1 rounded-2xl bg-(--ax-tarjeta) p-2 shadow-(--ax-sombra-flotante) ring ring-(--ax-borde)"
        data-prueba="ayuda-busqueda"
    >
        <p class="px-2 pt-1 pb-1 text-xs font-semibold tracking-[0.04em] text-muted uppercase">
            Escribe cualquiera de estos datos
        </p>
        <ul class="flex flex-col gap-0.5">
            <li
                v-for="tipo in TIPOS"
                :key="tipo.titulo"
                class="flex items-start gap-3 rounded-xl px-2 py-2"
                :class="tipo.nuevo ? 'bg-primary/5' : ''"
            >
                <span
                    class="pastilla-icono size-8 shrink-0 rounded-lg bg-(--ax-panel) text-muted"
                    aria-hidden="true"
                >
                    <UIcon
                        :name="tipo.icono"
                        class="size-4"
                    />
                </span>
                <span class="flex min-w-0 flex-col">
                    <span class="flex items-center gap-2 text-sm text-highlighted">
                        {{ tipo.titulo }}
                        <UBadge
                            v-if="tipo.nuevo"
                            label="nuevo"
                            color="primary"
                            variant="soft"
                            size="sm"
                        />
                    </span>
                    <span class="text-xs text-muted">{{ tipo.ejemplo }}</span>
                </span>
            </li>
        </ul>
        <USeparator class="my-1" />
        <UButton
            color="primary"
            variant="ghost"
            icon="i-lucide-sliders-horizontal"
            class="justify-start rounded-xl"
            data-prueba="ayuda-avanzada"
            @mousedown.prevent
            @click="$emit('avanzada')"
        >
            <span class="flex flex-col items-start text-start">
                <span class="text-sm">Combinar criterios: <strong>Búsqueda avanzada</strong></span>
                <span class="text-xs font-normal text-muted">saldo, zona, estado, fechas, contacto…</span>
            </span>
        </UButton>
    </div>
</template>
