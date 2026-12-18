<script setup lang="ts">
/**
 * Factura electrónica en la confirmación del cobro (cambio del PM del 16 dic 2026: el interruptor va
 * en la confirmación, debajo del resumen; tableros `CertCajaCobrar` y `CertCajaCobrarMovil`).
 *
 * Con empresa opcional, caja «El cajero elige» y `pagos.elegir_certificacion`: el interruptor
 * «Certificar factura (FEL)» (viene como diga la caja). Apagado, el motivo corto opcional y el botón
 * de confirmar dice «Confirmar cobro sin certificar» (lo decide la página). Sin interruptor, una
 * línea fija: «La factura se certifica al cobrar» o «… después». Con la FEL apagada, nada.
 */
defineProps<{
    modo: ModoCertificacion
}>()

const certificar = defineModel<boolean>('certificar', { default: true })
const motivo = defineModel<MotivoNoCertificar | null>('motivo', { default: null })

function elegirMotivo(valor: MotivoNoCertificar) {
    motivo.value = motivo.value === valor ? null : valor
}
</script>

<template>
    <div
        v-if="modo !== 'nada'"
        class="flex flex-col gap-2"
        data-prueba="cobro-certificacion"
        :data-modo="modo"
    >
        <template v-if="modo === 'interruptor'">
            <div
                class="flex items-center gap-3 rounded-2xl border px-3 py-2.5"
                :class="certificar ? 'border-success/30 bg-(--ax-success-fondo)' : 'border-warning/40 bg-(--ax-warning-fondo)'"
            >
                <span
                    class="pastilla-icono size-9 shrink-0"
                    :class="certificar ? 'bg-success/10 text-success' : 'bg-warning/15 text-warning'"
                    aria-hidden="true"
                >
                    <UIcon
                        name="i-lucide-shield-check"
                        class="size-4"
                    />
                </span>
                <div class="flex min-w-0 flex-1 flex-col">
                    <span
                        id="titulo-certificar-fel"
                        class="text-sm font-semibold text-highlighted"
                    >Certificar factura (FEL)</span>
                    <span class="text-xs text-muted">{{ certificar ? 'Se manda a la SAT al confirmar: el cliente recibe sus facturas.' : 'No se manda a la SAT ahora. Quedan pagadas y se certifican después desde el pago.' }}</span>
                </div>
                <USwitch
                    v-model="certificar"
                    color="success"
                    size="lg"
                    aria-labelledby="titulo-certificar-fel"
                    data-prueba="interruptor-certificar"
                />
            </div>
            <div
                v-if="!certificar"
                class="flex flex-col gap-1.5"
                data-prueba="motivo-no-certificar"
            >
                <span class="text-xs font-semibold text-default">¿Por qué no se certifica? <span class="font-normal text-muted">opcional</span></span>
                <div
                    class="flex flex-wrap gap-1.5"
                    role="group"
                    aria-label="Por qué no se certifica (opcional)"
                >
                    <UButton
                        v-for="opcion in MOTIVOS_NO_CERTIFICAR"
                        :key="opcion.valor"
                        :label="opcion.etiqueta"
                        :color="motivo === opcion.valor ? 'primary' : 'neutral'"
                        :variant="motivo === opcion.valor ? 'subtle' : 'outline'"
                        :aria-pressed="motivo === opcion.valor"
                        size="sm"
                        class="rounded-full"
                        @click="elegirMotivo(opcion.valor)"
                    />
                </div>
            </div>
        </template>
        <div
            v-else
            class="flex items-start gap-3 rounded-2xl border px-3 py-2.5"
            :class="modo === 'despues' ? 'border-warning/40 bg-(--ax-warning-fondo)' : 'border-success/30 bg-(--ax-success-fondo)'"
        >
            <span
                class="pastilla-icono size-8 shrink-0"
                :class="modo === 'despues' ? 'bg-warning/15 text-warning' : 'bg-success/10 text-success'"
                aria-hidden="true"
            >
                <UIcon
                    :name="modo === 'despues' ? 'i-lucide-clock' : 'i-lucide-shield-check'"
                    class="size-4"
                />
            </span>
            <div class="flex min-w-0 flex-col">
                <span class="text-sm font-semibold text-highlighted">{{ modo === 'despues' ? 'La factura se certifica después' : 'La factura se certifica al cobrar' }}</span>
                <span class="text-xs text-muted">{{
                    modo === 'despues'
                        ? 'Esta caja no certifica al cobrar: quedan pagadas y sin certificar, y el cliente se lleva su recibo.'
                        : modo === 'sin_permiso'
                            ? 'Lo eligió la caja. Para decidirlo en cada cobro hace falta el permiso «Elegir si se certifica al cobrar».'
                            : 'El cliente recibe sus facturas de la SAT.'
                }}</span>
            </div>
        </div>
    </div>
</template>
