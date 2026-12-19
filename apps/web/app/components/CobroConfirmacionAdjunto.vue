<script setup lang="ts">
/**
 * Miniatura del comprobante en la confirmación del cobro (tablero `CertCajaCobrar`, estado
 * `{"m":"conf"}`): «Comprobante adjunto · boleta-88213490.jpg · se guarda con el pago» con «Ver».
 */
const props = defineProps<{
    adjunto: AdjuntoPago
    vistaPrevia: string | null
}>()

const visorAbierto = ref(false)
const nombre = computed(() => props.adjunto.nombre ?? 'comprobante')
</script>

<template>
    <div
        class="flex min-w-0 items-center gap-3 rounded-2xl border border-(--ax-borde) p-2.5"
        data-prueba="confirmacion-adjunto"
    >
        <span
            class="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-(--ax-panel)"
            aria-hidden="true"
        >
            <img
                v-if="vistaPrevia && !esPdfComprobante(adjunto.tipo)"
                :src="vistaPrevia"
                alt=""
                class="size-full object-cover"
            >
            <UIcon
                v-else
                name="i-lucide-file-text"
                class="size-5 text-muted"
            />
        </span>
        <div class="flex min-w-0 flex-1 flex-col">
            <span class="text-sm font-semibold text-highlighted">Comprobante adjunto</span>
            <span
                class="truncate text-xs text-muted"
                :title="nombre"
            >{{ nombre }} · se guarda con el pago</span>
        </div>
        <UButton
            label="Ver"
            icon="i-lucide-eye"
            color="neutral"
            variant="ghost"
            size="sm"
            @click="visorAbierto = true"
        />
        <ComprobanteVisor
            v-model:open="visorAbierto"
            :url="vistaPrevia"
            :nombre="nombre"
            :tipo="adjunto.tipo"
            :detalle="`${etiquetaTipoComprobante(adjunto.tipo)} · ${formatearTamano(adjunto.tamano)}`"
            :descargable="false"
        />
    </div>
</template>
