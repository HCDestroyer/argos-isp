<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import { z } from 'zod'

/**
 * «Enviar al cliente» (tablero PlanFacturaAcciones; pregunta 5 del PM): manda por correo el
 * documento que corresponde (la factura de la SAT, el aviso de cobro o el recibo) con
 * `POST /facturas/:id/enviar`. WhatsApp se ve deshabilitado con su motivo: la mensajería de Iris
 * aún no manda documentos (la API respondería `no_disponible`). Sale del sistema: confirmación
 * nivel 1, con el resumen (qué, a quién y por dónde) y el botón con el verbo.
 */
const props = defineProps<{
    factura: FacturaDetalle
    numero: string
    clienteNombre: string
    /** Correo de la ficha del cliente (o null si no tiene). */
    correoCliente: string | null
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ hecho: [envio: EnvioFactura] }>()

const esquema = z.object({ correo: z.email('Escribe un correo válido').max(254) })
const estado = reactive({ correo: '' })
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const envio = shallowRef<EnvioFactura | null>(null)
let clave = nuevaClaveIdempotencia()

watch(abierto, (valor) => {
    if (valor) {
        estado.correo = props.correoCliente ?? ''
        problema.value = null
        envio.value = null
        clave = nuevaClaveIdempotencia()
    }
}, { immediate: true })

const documento = computed(() => DOCUMENTOS_FACTURA[props.factura.documento ?? 'factura'])
const resumen = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Qué se envía', valor: documento.value },
    { etiqueta: 'Cliente', valor: props.clienteNombre },
    { etiqueta: 'Factura', valor: `${props.numero} · ${formatearQuetzales(props.factura.total)}` },
])

async function enviar() {
    enviando.value = true
    problema.value = null
    const correo = estado.correo.trim()
    const resultado = await useFacturas().enviar(props.factura.id, {
        canales: ['correo'],
        ...(correo && correo !== props.correoCliente ? { correo } : {}),
    }, clave)
    enviando.value = false
    if (!resultado.ok) {
        problema.value = resultado.problema
        return
    }
    envio.value = resultado.data
    emit('hecho', resultado.data)
}

const ESTADOS_ENVIO: Record<EnvioFactura['canales'][number]['estado'], { etiqueta: string, color: 'success' | 'neutral' | 'warning' | 'error', icono: string }> = {
    enviado: { etiqueta: 'Enviado', color: 'success', icono: 'i-lucide-check' },
    no_disponible: { etiqueta: 'No disponible', color: 'neutral', icono: 'i-lucide-ban' },
    sin_destino: { etiqueta: 'Sin destino', color: 'warning', icono: 'i-lucide-triangle-alert' },
    fallido: { etiqueta: 'Falló', color: 'error', icono: 'i-lucide-circle-x' },
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[28rem]' }"
        data-prueba="enviar-factura"
    >
        <template #title>
            <ModalTitulo
                :texto="envio ? 'Factura enviada' : '¿Enviar al cliente?'"
                icono="i-lucide-send"
            />
        </template>
        <template #description>
            {{ numero }} · {{ clienteNombre }}
        </template>

        <template #body>
            <div
                v-if="envio"
                class="flex flex-col gap-2"
                data-prueba="enviar-resultado"
            >
                <div
                    v-for="canal in envio.canales"
                    :key="canal.canal"
                    class="flex items-start justify-between gap-3 rounded-xl bg-(--ax-panel) p-3 text-sm"
                >
                    <div class="flex min-w-0 flex-col">
                        <span class="font-semibold text-highlighted">{{ canal.canal === 'correo' ? 'Correo' : 'WhatsApp' }}</span>
                        <span class="text-xs text-muted">{{ canal.destino ?? canal.detalle ?? '—' }}</span>
                    </div>
                    <UBadge
                        :label="ESTADOS_ENVIO[canal.estado].etiqueta"
                        :icon="ESTADOS_ENVIO[canal.estado].icono"
                        :color="ESTADOS_ENVIO[canal.estado].color"
                        variant="subtle"
                    />
                </div>
            </div>
            <UForm
                v-else
                id="form-enviar-factura"
                :schema="esquema"
                :state="estado"
                class="flex flex-col gap-4"
                @submit="enviar"
            >
                <ConfirmacionResumen :filas="resumen" />
                <UFormField
                    label="Correo"
                    name="correo"
                    required
                    :help="correoCliente ? 'El de la ficha del cliente; puedes cambiarlo solo para este envío.' : 'El cliente no tiene correo en su ficha: escribe uno para este envío.'"
                >
                    <UInput
                        v-model="estado.correo"
                        type="email"
                        icon="i-lucide-mail"
                        class="w-full"
                        data-prueba="enviar-correo"
                    />
                </UFormField>
                <div class="flex items-start gap-3 rounded-xl bg-(--ax-panel) p-3 opacity-70">
                    <UIcon
                        name="i-lucide-message-circle"
                        class="mt-0.5 size-4 shrink-0 text-muted"
                    />
                    <div class="flex flex-col text-sm">
                        <span class="font-semibold text-muted">WhatsApp</span>
                        <span
                            class="text-xs text-muted"
                            data-prueba="enviar-whatsapp-motivo"
                        >Todavía no: la mensajería de Iris aún no manda documentos. Sale por correo.</span>
                    </div>
                </div>
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                    con-errores
                />
            </UForm>
        </template>

        <template #footer>
            <div class="flex w-full justify-between gap-2">
                <template v-if="envio">
                    <span />
                    <UButton
                        label="Listo"
                        @click="abierto = false"
                    />
                </template>
                <template v-else>
                    <UButton
                        label="Volver"
                        color="neutral"
                        variant="ghost"
                        :disabled="enviando"
                        @click="abierto = false"
                    />
                    <UButton
                        type="submit"
                        form="form-enviar-factura"
                        label="Enviar por correo"
                        icon="i-lucide-send"
                        :loading="enviando"
                        data-prueba="enviar-confirmar"
                    />
                </template>
            </div>
        </template>
    </UModal>
</template>
