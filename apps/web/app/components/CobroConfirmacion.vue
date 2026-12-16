<script setup lang="ts">
/**
 * Confirmación del cobro (pedido del PM, 16 dic 2026): antes de registrar el pago se ve el
 * resumen (cliente, facturas, total, método, recibido y vuelto) con «Confirmar cobro» y «Volver».
 * El foco empieza en «Confirmar cobro»: Enter confirma. Mientras se registra, el botón queda en
 * espera y deshabilitado y la ventana no se cierra; quien la usa ignora un segundo `confirmar`
 * (la página guarda la misma `Idempotency-Key`, así que nunca se cobra dos veces).
 *
 * El hueco `#extra` queda debajo del resumen y arriba de los botones: ahí va después el
 * interruptor «Certificar factura (FEL)» de la certificación opcional (lo construye A3/A4 con la
 * API de certificación).
 */
const props = withDefaults(defineProps<{
    cliente: string
    /** Una línea por factura marcada («Septiembre 2026 · Q 150.00»). */
    facturas: string[]
    total: string
    metodo: string
    /** Solo efectivo. */
    recibido?: string | null
    vuelto?: string | null
    /** Otros pares del resumen (caja, cuenta, referencia). */
    otros?: ResumenConfirmacion[]
    enviando?: boolean
}>(), {
    recibido: null,
    vuelto: null,
    otros: () => [],
    enviando: false,
})

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ confirmar: [] }>()

const botonConfirmar = useTemplateRef<{ $el: HTMLElement }>('botonConfirmar')

const filas = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Cliente', valor: props.cliente },
    { etiqueta: 'Método', valor: props.metodo },
    ...props.otros,
    ...(props.recibido !== null ? [{ etiqueta: 'Recibido', valor: props.recibido }] : []),
    ...(props.vuelto !== null ? [{ etiqueta: 'Vuelto', valor: props.vuelto }] : []),
])

/** Enter confirma: el foco empieza en el botón y no en «Volver». */
const contenido = {
    onOpenAutoFocus: (evento: Event) => {
        evento.preventDefault()
        void nextTick(() => botonConfirmar.value?.$el?.focus())
    },
}

function confirmar() {
    if (props.enviando) {
        return
    }
    emit('confirmar')
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        title="¿Confirmar el cobro?"
        :description="`${cliente} · ${total}`"
        :dismissible="!enviando"
        :close="!enviando"
        :content="contenido"
        :ui="{ content: 'sm:max-w-modal-corto' }"
    >
        <template #title>
            <ModalTitulo
                texto="¿Confirmar el cobro?"
                icono="i-lucide-banknote"
                tipo="info"
            />
        </template>
        <template #body>
            <div
                class="flex min-w-0 flex-col gap-4"
                data-prueba="confirmacion-cobro"
            >
                <div class="flex items-baseline justify-between gap-3">
                    <span class="text-sm text-muted">Total a cobrar</span>
                    <span
                        class="text-2xl font-bold tabular-nums text-highlighted"
                        data-prueba="confirmacion-total"
                    >{{ total }}</span>
                </div>
                <div class="flex min-w-0 flex-col gap-1">
                    <span class="text-sm text-muted">{{ facturas.length === 1 ? 'Factura' : `Facturas (${facturas.length})` }}</span>
                    <ul
                        v-if="facturas.length"
                        class="flex max-h-40 min-w-0 flex-col gap-0.5 overflow-y-auto text-sm font-medium text-highlighted"
                        data-prueba="confirmacion-facturas"
                    >
                        <li
                            v-for="factura in facturas"
                            :key="factura"
                            class="break-words"
                        >
                            {{ factura }}
                        </li>
                    </ul>
                    <p
                        v-else
                        class="text-sm text-highlighted"
                    >
                        Se aplica a las facturas más antiguas
                    </p>
                </div>
                <ConfirmacionResumen :filas="filas" />
                <!-- Hueco para lo que se decide al cobrar (p. ej. «Certificar factura (FEL)»). -->
                <div
                    v-if="$slots.extra"
                    data-prueba="confirmacion-extra"
                >
                    <slot name="extra" />
                </div>
            </div>
        </template>
        <template #footer>
            <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <UButton
                    label="Volver"
                    color="neutral"
                    variant="ghost"
                    class="justify-center"
                    :disabled="enviando"
                    data-prueba="volver-cobro"
                    @click="abierto = false"
                />
                <UButton
                    ref="botonConfirmar"
                    label="Confirmar cobro"
                    icon="i-lucide-banknote"
                    color="success"
                    class="justify-center"
                    :loading="enviando"
                    :disabled="enviando"
                    aria-keyshortcuts="Enter"
                    data-prueba="confirmar-cobro"
                    @click="confirmar"
                />
            </div>
        </template>
    </UModal>
</template>
