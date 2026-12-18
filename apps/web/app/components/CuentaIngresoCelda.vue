<script setup lang="ts">
/**
 * La cuenta de un plan, concepto o adicional en «Cuentas de ingreso» (tablero `CuentasIngreso`):
 * código y nombre; debajo «Propia» en índigo con quién y cuándo la cambió, o «La de siempre» en
 * gris; `nota` para lo que falta («Falta la de cable: va con internet»).
 */
const props = withDefaults(defineProps<{
    cuenta: CuentaIngreso
    propia: boolean
    actualizadoPor?: { nombre: string } | null
    actualizadoEn?: string | null
    nota?: string
    /** «Internet», «IPTV» en un combo. */
    componente?: string
}>(), {
    actualizadoPor: null,
    actualizadoEn: null,
    nota: undefined,
    componente: undefined,
})

const quien = computed(() => (props.propia ? textoQuienCambio(props.actualizadoPor, props.actualizadoEn, fecha => formatearFechaCorta(fecha)) : ''))
</script>

<template>
    <div
        class="flex min-w-0 gap-3"
        :data-cuenta="cuenta.codigo"
        :data-propia="propia ? 'si' : 'no'"
    >
        <span
            v-if="componente"
            class="w-14 shrink-0 pt-px text-xs text-muted"
        >{{ componente }}</span>
        <div class="flex min-w-0 flex-col gap-0.5">
            <p class="flex min-w-0 items-baseline gap-2 text-sm">
                <span
                    class="shrink-0 font-semibold tabular-nums"
                    :class="propia ? 'text-primary' : 'text-muted'"
                >{{ cuenta.codigo }}</span>
                <span
                    class="min-w-0 break-words"
                    :class="propia ? 'font-semibold text-highlighted' : 'text-default'"
                >{{ cuenta.nombre }}</span>
            </p>
            <p class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                <UBadge
                    :label="propia ? 'Propia' : 'La de siempre'"
                    :color="propia ? 'primary' : 'neutral'"
                    variant="subtle"
                    size="sm"
                />
                <span v-if="quien">{{ quien }}</span>
                <span v-if="nota">{{ nota }}</span>
            </p>
        </div>
    </div>
</template>
