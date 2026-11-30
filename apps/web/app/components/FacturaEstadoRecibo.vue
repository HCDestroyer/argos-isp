<script setup lang="ts">
import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'

/**
 * Estado de una factura con su recibo (tablero B11FacturaRecibo): «Pagada · Recibo #N» cuando la
 * pagó un recibo de pago (caja sin factura o cargo que no se factura); si no, su estado de siempre.
 */
const props = withDefaults(defineProps<{
    factura: Pick<Schema<'Factura'>, 'estado' | 'recibo_numero'>
    estado: EstadoFactura
    size?: BadgeProps['size']
}>(), {
    size: 'md',
})

const conRecibo = computed(() => etiquetaPagadaConRecibo(props.factura))
</script>

<template>
    <UBadge
        v-if="conRecibo"
        :label="conRecibo"
        icon="i-lucide-receipt-text"
        color="success"
        variant="subtle"
        :size="size"
        data-prueba="pagada-con-recibo"
    />
    <EstadoFacturaBadge
        v-else
        :estado="estado"
        :size="size"
    />
</template>
