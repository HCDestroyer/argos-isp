<script setup lang="ts">
/**
 * Confirmación del cobro (pedido del PM, 16 dic 2026; tableros `CertCajaCobrar` y
 * `CertCajaCobrarMovil`, estado `{"m":"conf"}`): antes de registrar el pago se ve el resumen
 * (cliente, facturas, método, recibido, vuelto y total) con «Volver» y «Confirmar cobro». En
 * escritorio es una ventana; en el teléfono, una hoja que sube desde abajo.
 *
 * El foco empieza en «Confirmar cobro»: Enter confirma. Mientras se registra, el botón queda en
 * espera y deshabilitado, la ventana no se cierra y un segundo `confirmar` se ignora (la página
 * guarda la misma `Idempotency-Key`: nunca se cobra dos veces).
 *
 * `#adjunto` va debajo del resumen (la miniatura del comprobante, cuando exista) y `#extra` debajo
 * de él: ahí va el interruptor «Certificar factura (FEL)» de la certificación en caja, que hace
 * otra tarea.
 */
const props = withDefaults(defineProps<{
    cliente: string
    facturas: string[]
    total: string
    metodo: string
    recibido?: string | null
    vuelto?: string | null
    otros?: ResumenConfirmacion[]
    enviando?: boolean
    /** Texto del botón (con FEL apagada: «Confirmar cobro sin certificar»). */
    textoConfirmar?: string
}>(), {
    recibido: null,
    vuelto: null,
    otros: () => [],
    enviando: false,
    textoConfirmar: 'Confirmar cobro',
})

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ confirmar: [] }>()

const telefono = useTelefono()
const botonConfirmar = useTemplateRef<{ $el: HTMLElement }>('botonConfirmar')

/** Enter confirma: el foco empieza en el botón y no en «Volver» ni en la «×». */
function enfocarConfirmar(evento: Event) {
    evento.preventDefault()
    void nextTick(() => botonConfirmar.value?.$el?.focus())
}

function confirmar() {
    if (props.enviando) {
        return
    }
    emit('confirmar')
}

function volver() {
    if (!props.enviando) {
        abierto.value = false
    }
}
</script>

<template>
    <UModal
        v-if="!telefono"
        v-model:open="abierto"
        title="Confirmar el cobro"
        :description="`${cliente} · ${total}`"
        :dismissible="!enviando"
        :close="!enviando"
        :content="{ onOpenAutoFocus: enfocarConfirmar }"
        :ui="{ content: 'sm:max-w-[33.75rem]', description: 'sr-only', footer: 'justify-between' }"
    >
        <template #title>
            <span class="flex items-center gap-3">
                <span
                    class="pastilla-icono bg-success/10 text-success"
                    aria-hidden="true"
                >
                    <UIcon
                        name="i-lucide-banknote"
                        class="size-5"
                    />
                </span>
                <span>Confirmar el cobro</span>
            </span>
        </template>
        <template #body>
            <div class="flex min-w-0 flex-col gap-3">
                <CobroConfirmacionResumen
                    :cliente="cliente"
                    :facturas="facturas"
                    :total="total"
                    :metodo="metodo"
                    :recibido="recibido"
                    :vuelto="vuelto"
                    :otros="otros"
                />
                <slot name="adjunto" />
                <!-- Lugar del interruptor «Certificar factura (FEL)» (certificación en caja). -->
                <div
                    v-if="$slots.extra"
                    data-prueba="confirmacion-extra"
                >
                    <slot name="extra" />
                </div>
            </div>
        </template>
        <template #footer>
            <UButton
                label="Volver"
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                data-prueba="volver-cobro"
                @click="volver"
            />
            <UButton
                ref="botonConfirmar"
                :label="textoConfirmar"
                icon="i-lucide-check"
                color="success"
                :loading="enviando"
                :disabled="enviando"
                aria-keyshortcuts="Enter"
                data-prueba="confirmar-cobro"
                @click="confirmar"
            />
        </template>
    </UModal>
    <UDrawer
        v-else
        v-model:open="abierto"
        direction="bottom"
        title="Confirmar el cobro"
        :description="`${cliente} · ${total}`"
        :dismissible="!enviando"
        :content="{ onOpenAutoFocus: enfocarConfirmar }"
        :ui="{ description: 'sr-only', body: 'flex min-w-0 flex-col gap-3', footer: 'flex-row gap-2 pb-[max(1rem,env(safe-area-inset-bottom))]' }"
    >
        <template #title>
            <span class="flex items-center gap-3">
                <span
                    class="pastilla-icono bg-success/10 text-success"
                    aria-hidden="true"
                >
                    <UIcon
                        name="i-lucide-banknote"
                        class="size-5"
                    />
                </span>
                <span>Confirmar el cobro</span>
            </span>
        </template>
        <template #body>
            <CobroConfirmacionResumen
                :cliente="cliente"
                :facturas="facturas"
                :total="total"
                :metodo="metodo"
                :recibido="recibido"
                :vuelto="vuelto"
                :otros="otros"
            />
            <slot name="adjunto" />
            <div
                v-if="$slots.extra"
                data-prueba="confirmacion-extra"
            >
                <slot name="extra" />
            </div>
        </template>
        <template #footer>
            <UButton
                label="Volver"
                color="neutral"
                variant="outline"
                size="lg"
                class="justify-center rounded-full px-5"
                :disabled="enviando"
                data-prueba="volver-cobro"
                @click="volver"
            />
            <UButton
                ref="botonConfirmar"
                :label="textoConfirmar"
                icon="i-lucide-check"
                color="success"
                size="lg"
                class="flex-1 justify-center rounded-full"
                :loading="enviando"
                :disabled="enviando"
                aria-keyshortcuts="Enter"
                data-prueba="confirmar-cobro"
                @click="confirmar"
            />
        </template>
    </UDrawer>
</template>
