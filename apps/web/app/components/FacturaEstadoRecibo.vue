<script setup lang="ts">
import type { Schema } from '@argosisp/contracts'
import type { BadgeProps } from '@nuxt/ui'

/**
 * Estado de una factura con su recibo (tablero B11FacturaRecibo): «Pagada · Recibo #N» cuando la
 * pagó un recibo de pago (caja sin factura o cargo que no se factura); «Pendiente · Recibo #122
 * anulado» cuando se anuló el pago de su recibo y volvió a deberse; si no, su estado de siempre.
 */
const props = withDefaults(defineProps<{
    factura: Pick<Schema<'Factura'>, 'estado' | 'recibo_numero' | 'recibo_anulado_numero'>
    estado: EstadoFactura
    size?: BadgeProps['size']
}>(), {
    size: 'md',
})

const conRecibo = computed(() => etiquetaPagadaConRecibo(props.factura))
const reciboAnulado = computed(() => etiquetaReciboAnulado(props.factura, props.estado))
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
    <UBadge
        v-else-if="reciboAnulado"
        :label="reciboAnulado"
        icon="i-lucide-clock"
        :color="estado === 'vencida' ? 'error' : 'warning'"
        variant="subtle"
        :size="size"
        data-prueba="recibo-anulado"
    />
    <EstadoFacturaBadge
        v-else
        :estado="estado"
        :size="size"
    />
</template>
