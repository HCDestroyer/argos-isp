<script setup lang="ts" generic="T">
import type { Problem } from '@argosisp/contracts'
import type { ButtonProps, FormSubmitEvent } from '@nuxt/ui'
import * as z from 'zod'

/**
 * Confirmación con motivo de una acción explícita (`POST /facturas/:id/anular`,
 * `POST /pagos/:id/anular`…): nivel 2 de la regla de confirmación (`utils/confirmacion.ts`), con el
 * `resumen` arriba y el botón con el verbo; con `escribir`, nivel 3 (teclear el nombre o el año
 * habilita el botón). Una `Idempotency-Key` por apertura: reintentar tras un corte de red no repite
 * la acción. Con 501, 409 o 422 el error se muestra aquí y nada cambia.
 */
const props = withDefaults(defineProps<{
    titulo: string
    descripcion?: string
    /** Qué pasa al confirmar, en una frase. */
    efecto: string
    confirmar: string
    icono?: string
    color?: ButtonProps['color']
    placeholder?: string
    /** Nombre del campo (por defecto «Motivo»; «Nota» al supervisar un check de cierre). */
    etiqueta?: string
    resumen?: ResumenConfirmacion[]
    /** Nivel 3: lo que hay que escribir para habilitar el botón (`RB-Centro`, `S-000412`). */
    escribir?: string
    /** Mínimo de caracteres del motivo, espejo del validador de la API (por defecto 3). */
    minimo?: number
    ejecutar: (motivo: string, claveIdempotencia: string) => Promise<Resultado<T>>
}>(), {
    descripcion: undefined,
    resumen: () => [],
    escribir: undefined,
    minimo: 3,
    icono: 'i-lucide-ban',
    color: 'error',
    placeholder: 'Ej.: se emitió con el plan equivocado',
    etiqueta: 'Motivo',
})

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    hecho: [resultado: T]
}>()

const idFormulario = useId()
const esquema = computed(() => (props.minimo === 3
    ? esquemaMotivo
    : z.object({ motivo: z.string().trim().min(props.minimo, `Escribe el motivo (al menos ${props.minimo} caracteres)`).max(500, 'Máximo 500 caracteres') })))
const estado = reactive<{ motivo: string }>({ motivo: '' })
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const escrito = ref('')
const listo = computed(() => !props.escribir || coincideEscrito(escrito.value, props.escribir))
let claveIdempotencia = nuevaClaveIdempotencia()

watch(abierto, (valor) => {
    if (valor) {
        estado.motivo = ''
        escrito.value = ''
        problema.value = null
        claveIdempotencia = nuevaClaveIdempotencia()
    }
})

async function enviar(evento: FormSubmitEvent<DatosMotivo>) {
    if (!listo.value) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = await props.ejecutar(evento.data.motivo, claveIdempotencia)
    enviando.value = false
    if (resultado.ok) {
        abierto.value = false
        emit('hecho', resultado.data)
        return
    }
    problema.value = resultado.problema
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        :title="titulo"
        :description="descripcion"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-modal-corto' }"
    >
        <template #title>
            <ModalTitulo
                :texto="titulo"
                :icono="icono"
                :tipo="color === 'error' ? 'peligro' : color === 'warning' ? 'advertencia' : 'info'"
            />
        </template>
        <template #body>
            <UForm
                :id="idFormulario"
                :schema="esquema"
                :state="estado"
                class="flex flex-col gap-4"
                @submit="enviar"
            >
                <ConfirmacionResumen
                    v-if="resumen.length"
                    :filas="resumen"
                />
                <p
                    class="text-sm text-muted"
                    data-prueba="efecto-confirmacion"
                >
                    {{ efecto }}
                </p>

                <UFormField
                    :label="etiqueta"
                    name="motivo"
                    required
                    help="Queda en la bitácora junto con tu usuario."
                >
                    <UTextarea
                        v-model="estado.motivo"
                        :rows="3"
                        autofocus
                        :placeholder="placeholder"
                        class="w-full"
                    />
                </UFormField>

                <UFormField
                    v-if="escribir"
                    :label="`Escriba ${escribir} para confirmar`"
                    name="escribir"
                >
                    <UInput
                        v-model="escrito"
                        :placeholder="escribir"
                        autocomplete="off"
                        class="w-full"
                        data-prueba="escribir-confirmar"
                    />
                </UFormField>

                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
            </UForm>
        </template>

        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    label="Volver"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="abierto = false"
                />
                <UButton
                    type="submit"
                    :form="idFormulario"
                    :label="confirmar"
                    :icon="icono"
                    :color="color"
                    :loading="enviando"
                    :disabled="!listo"
                    data-prueba="confirmar-motivo"
                />
            </div>
        </template>
    </UModal>
</template>
