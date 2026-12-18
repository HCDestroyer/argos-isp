<script setup lang="ts">
/**
 * El paso de contar de abrir y cerrar caja (diseño «Abrir y cerrar caja», 16 dic, pieza 2): el
 * mismo «Cuenta el efectivo» por billete y moneda con «Poner en cero» a la izquierda y la tarjeta
 * «Efectivo en caja» a la derecha (slot `tarjeta`), con lo que va debajo de ella (el motivo al
 * abrir). Arriba del conteo, la caja a elegir cuando se abre desde Cobrar (slot `arriba`). En el
 * teléfono, una sola columna: la caja, «Efectivo en caja», el conteo y el motivo.
 */
const conteo = defineModel<ConteoEfectivo>({ required: true })

defineProps<{
    prueba: string
}>()
</script>

<template>
    <div
        class="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_20.625rem] lg:items-start lg:gap-6"
        :data-prueba="prueba"
    >
        <div class="contents lg:flex lg:flex-col lg:gap-3">
            <div
                v-if="$slots.arriba"
                class="order-1"
            >
                <slot name="arriba" />
            </div>
            <div class="order-3 flex flex-col gap-3">
                <div class="flex items-center gap-2">
                    <h3 class="text-[0.9375rem] font-bold text-highlighted">
                        Cuenta el efectivo
                    </h3>
                    <span class="hidden flex-1 text-xs text-muted sm:inline">cantidad de billetes y monedas</span>
                    <span class="flex-1 sm:hidden" />
                    <UButton
                        label="Poner en cero"
                        color="primary"
                        variant="link"
                        size="sm"
                        @click="conteo = {}"
                    />
                </div>
                <CajaConteo v-model="conteo" />
            </div>
        </div>
        <div class="contents lg:flex lg:flex-col lg:gap-3">
            <div class="order-2">
                <slot name="tarjeta" />
            </div>
            <div
                v-if="$slots.debajo"
                class="order-4"
            >
                <slot name="debajo" />
            </div>
        </div>
    </div>
</template>
