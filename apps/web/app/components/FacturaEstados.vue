<script setup lang="ts">
import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'

/**
 * Los dos estados de una factura (tablero PlanFacturaEstados): Cobro y SAT, cada uno con ícono,
 * texto y color. La etiqueta de la SAT es gris cuando todo está bien y solo se pinta cuando hay que
 * hacer algo. `solo` pinta uno de los dos (las columnas Cobro y SAT de una tabla); `etiquetas`
 * antepone «Cobro» y «SAT» (franja de la ficha).
 */
const props = withDefaults(defineProps<{
    factura: Pick<Schema<'Factura'>, 'estado' | 'total' | 'pagado' | 'vence_en' | 'recibo_numero' | 'recibo_anulado_numero' | 'fel_estado' | 'fel_accion' | 'fel_modo' | 'no_fiscal'>
    solo?: 'cobro' | 'sat'
    etiquetas?: boolean
    notaCredito?: number | null
    size?: BadgeProps['size']
}>(), {
    solo: undefined,
    etiquetas: false,
    notaCredito: null,
    size: 'md',
})

const hoy = hoyGuatemala()
const cobro = computed(() => estadoCobroFactura(props.factura, hoy, props.notaCredito))
const sat = computed(() => estadoSatFactura(props.factura))
</script>

<template>
    <span
        class="inline-flex flex-wrap items-center gap-x-3 gap-y-1"
        data-prueba="factura-estados"
    >
        <span
            v-if="solo !== 'sat'"
            class="inline-flex items-center gap-1.5"
        >
            <span
                v-if="etiquetas"
                class="text-xs text-muted"
            >Cobro</span>
            <UBadge
                :label="cobro.etiqueta"
                :icon="cobro.icono"
                :color="cobro.color"
                variant="subtle"
                :size="size"
                class="whitespace-nowrap"
                :data-cobro="cobro.clave"
            />
        </span>
        <span
            v-if="solo !== 'cobro'"
            class="inline-flex items-center gap-1.5"
        >
            <span
                v-if="etiquetas"
                class="text-xs text-muted"
            >SAT</span>
            <UBadge
                :label="sat.etiqueta"
                :icon="sat.icono"
                :color="sat.color"
                variant="subtle"
                :size="size"
                :title="sat.ayuda"
                class="whitespace-nowrap"
                :data-sat="sat.clave"
            />
        </span>
    </span>
</template>
