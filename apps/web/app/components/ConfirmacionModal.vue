<script setup lang="ts" generic="T">
import type { Problem } from '@argosisp/contracts'
import type { ButtonProps } from '@nuxt/ui'

/**
 * Confirmación de una acción explícita sin motivo (niveles 1 y 3 de la regla de confirmación,
 * `utils/confirmacion.ts`): título en pregunta con el verbo, `resumen` en pares (cliente, monto,
 * cuántos, empresa), una línea con la consecuencia (`efecto`) y el botón con el mismo verbo.
 * `escribir` pide teclear un nombre o año para habilitar el botón (nivel 3); `compacta` deja el foco
 * en el botón para que Enter confirme (revisión en serie). El error de la API se muestra aquí y nada
 * cambia; al terminar emite `hecho` con la respuesta.
 */
const props = withDefaults(defineProps<{
    titulo: string
    /** Debajo del título: de qué se trata («Comercial El Progreso · Servicio S-000003»). */
    descripcion?: string
    /** Qué pasa al confirmar, en una frase. */
    efecto: string
    confirmar: string
    icono?: string
    color?: ButtonProps['color']
    resumen?: ResumenConfirmacion[]
    /** Nivel 3: lo que hay que escribir para habilitar el botón (`RB-Centro`, `2026`). */
    escribir?: string
    /** Foco en el botón al abrir: Enter confirma. */
    compacta?: boolean
    ejecutar: () => Promise<Resultado<T>>
}>(), {
    descripcion: undefined,
    icono: 'i-lucide-ban',
    color: 'error',
    resumen: () => [],
    escribir: undefined,
    compacta: false,
})

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ hecho: [resultado: T] }>()

const enviando = ref(false)
const problema = ref<Problem | null>(null)
const escrito = ref('')
const idEscribir = useId()
const listo = computed(() => !props.escribir || coincideEscrito(escrito.value, props.escribir))
const botonConfirmar = useTemplateRef<{ $el: HTMLElement }>('botonConfirmar')

/** Compacta: el foco empieza en el botón de confirmar (Enter confirma), no en «Volver». */
const contenido = computed(() => props.compacta && !props.escribir
    ? {
            onOpenAutoFocus: (evento: Event) => {
                evento.preventDefault()
                void nextTick(() => botonConfirmar.value?.$el?.focus())
            },
        }
    : {})

watch(abierto, (valor) => {
    if (valor) {
        problema.value = null
        escrito.value = ''
    }
})

async function confirmarAccion() {
    if (!listo.value || enviando.value) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = await props.ejecutar()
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
        :content="contenido"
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
            <div class="flex flex-col gap-4">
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
                    v-if="escribir"
                    :label="`Escriba ${escribir} para confirmar`"
                    :name="idEscribir"
                >
                    <UInput
                        v-model="escrito"
                        :placeholder="escribir"
                        autofocus
                        autocomplete="off"
                        class="w-full"
                        data-prueba="escribir-confirmar"
                        @keydown.enter.prevent="confirmarAccion"
                    />
                </UFormField>
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
            </div>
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
                    ref="botonConfirmar"
                    :label="confirmar"
                    :icon="icono"
                    :color="color"
                    :loading="enviando"
                    :disabled="!listo"
                    data-prueba="confirmar-accion"
                    @click="confirmarAccion"
                />
            </div>
        </template>
    </UModal>
</template>
