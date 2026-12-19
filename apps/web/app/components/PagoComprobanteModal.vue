<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «Agregar comprobante» (nivel 1) y «Reemplazar comprobante» (nivel 2, con motivo) de un pago ya
 * registrado (tableros `AdjPago` y `Pagos1216Acciones`, estados `agregar` y `reemplazar`). El
 * archivo se sube al elegirlo y el botón lo liga al pago; queda en la bitácora con nombre y hora.
 * Un error se muestra aquí con «Reintentar» (misma `Idempotency-Key`) y nada cambia.
 */
const props = defineProps<{
    pago: Pago
    modo: 'agregar' | 'reemplazar'
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ hecho: [pago: Pago] }>()

const adjunto = shallowRef<AdjuntoPago | null>(null)
const subiendo = ref(false)
const motivo = ref('')
const enviando = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

const { puede } = usePermisos()
const reemplazar = computed(() => props.modo === 'reemplazar')
/** Cada modo con el permiso de su acción; quien abre la ventana ya lo comprueba, aquí se repite por si acaso. */
const permitido = computed(() => (reemplazar.value ? puede('pagos.reemplazar_comprobante') : puede('pagos.adjuntar_comprobante')))
const motivoValido = computed(() => !reemplazar.value || (motivo.value.trim().length >= 5 && motivo.value.trim().length <= 500))
const listo = computed(() => permitido.value && Boolean(adjunto.value) && !subiendo.value && motivoValido.value && !enviando.value)

const resumen = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Pago', valor: `${identidadPago(props.pago)} · ${props.pago.cliente_nombre ?? `Cliente #${props.pago.cliente_id}`} · ${formatearQuetzales(props.pago.monto)}` },
    { etiqueta: 'Método', valor: [ETIQUETAS_METODO[props.pago.metodo], referenciaPago(props.pago)].filter(Boolean).join(' · ') },
    { etiqueta: 'Cobró', valor: [props.pago.cajero_nombre, formatearFechaHora(props.pago.created_at)].filter(Boolean).join(' · ') },
    ...(reemplazar.value && props.pago.comprobante ? [{ etiqueta: 'Comprobante actual', valor: props.pago.comprobante.nombre ?? 'comprobante' }] : []),
])

watch(abierto, (valor) => {
    if (valor) {
        adjunto.value = null
        motivo.value = ''
        problema.value = null
        clave = nuevaClaveIdempotencia()
    }
})

async function confirmar() {
    const elegido = adjunto.value
    if (!elegido || !listo.value) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = reemplazar.value && props.pago.comprobante
        ? await usePagos().reemplazarComprobante(props.pago.id, { adjunto_id: elegido.adjunto_id, comprobante_id: props.pago.comprobante.id, motivo: motivo.value.trim() }, clave)
        : await usePagos().adjuntarComprobante(props.pago.id, elegido.adjunto_id, clave)
    enviando.value = false
    if (!resultado.ok) {
        problema.value = { ...resultado.problema, detail: textoProblemaComprobante(resultado.problema) }
        return
    }
    abierto.value = false
    emit('hecho', resultado.data)
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        :title="reemplazar ? `¿Reemplazar el comprobante del pago ${identidadPago(pago)}?` : `¿Agregar el comprobante al pago ${identidadPago(pago)}?`"
        :description="reemplazar ? 'El anterior queda en el historial del pago.' : 'Queda en la bitácora del pago con tu nombre y la hora.'"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[33.75rem]', description: 'sr-only', footer: 'justify-between' }"
        data-prueba="modal-comprobante-pago"
    >
        <template #title>
            <span class="flex items-center gap-3">
                <span
                    class="pastilla-icono tono-marca pastilla-tono"
                    aria-hidden="true"
                >
                    <UIcon
                        :name="reemplazar ? 'i-lucide-refresh-cw' : 'i-lucide-paperclip'"
                        class="size-5"
                    />
                </span>
                <span>{{ reemplazar ? `¿Reemplazar el comprobante del pago ${identidadPago(pago)}?` : `¿Agregar el comprobante al pago ${identidadPago(pago)}?` }}</span>
            </span>
        </template>
        <template #body>
            <div class="flex flex-col gap-3">
                <ConfirmacionResumen :filas="resumen" />
                <UAlert
                    v-if="!permitido"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-lock"
                    :description="reemplazar ? 'Para reemplazar el comprobante hace falta el permiso «Reemplazar el comprobante de un pago».' : 'Para agregar el comprobante hace falta el permiso «Agregar el comprobante a un pago».'"
                />
                <UFormField
                    label="Comprobante (foto o PDF)"
                    :hint="AYUDA_TIPOS_COMPROBANTE"
                    required
                >
                    <ComprobanteAdjuntoCampo
                        v-model:adjunto="adjunto"
                        v-model:subiendo="subiendo"
                        :modo="modo"
                        :ayuda="ayudaComprobante(pago.metodo)"
                        ayuda-listo=""
                        ayuda-error="Reintenta la subida o elige otro archivo."
                        texto-listo="Listo para agregar"
                    />
                </UFormField>
                <UFormField
                    v-if="reemplazar"
                    label="Motivo"
                    name="motivo"
                    required
                    help="Queda en el historial del pago junto con tu nombre. De 5 a 500 caracteres."
                >
                    <UTextarea
                        v-model="motivo"
                        :rows="2"
                        autoresize
                        placeholder="Ej.: la foto anterior salió borrosa"
                        class="w-full"
                        data-prueba="motivo-reemplazo"
                    />
                </UFormField>
                <UAlert
                    v-else
                    color="neutral"
                    variant="subtle"
                    icon="i-lucide-info"
                    description="Queda en la bitácora del pago con tu nombre y la hora. No cambia el monto ni las facturas."
                />
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                    :reintentar="confirmar"
                    :reintentando="enviando"
                />
            </div>
        </template>
        <template #footer>
            <UButton
                label="Cancelar"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="abierto = false"
            />
            <UButton
                :label="reemplazar ? 'Reemplazar comprobante' : 'Agregar comprobante'"
                :icon="reemplazar ? 'i-lucide-refresh-cw' : 'i-lucide-paperclip'"
                :color="reemplazar ? 'warning' : 'primary'"
                :loading="enviando"
                :disabled="!listo"
                class="rounded-full"
                data-prueba="confirmar-comprobante-pago"
                @click="confirmar"
            />
        </template>
    </UModal>
</template>
