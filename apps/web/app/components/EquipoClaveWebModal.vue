<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * «Usuario y clave de la ONU» (tablero `Pend1203EquipoAcciones`; respuesta 5 del PM): la entrada a la
 * página web de la ONU, no el Wi-Fi ni el PPPoE. Solo admin y técnico
 * (`servicios.cambiar_clave_web_equipo`); Argos no la guarda y queda en la bitácora sin el valor.
 * `POST …/equipo/clave-web`.
 */
const props = defineProps<{
    servicioId: number
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ hecho: [] }>()

const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaClaveWeb>({ usuario: '', clave: '' })
const enviando = ref(false)
const verClave = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

watch(abierto, (valor) => {
    if (valor) {
        Object.assign(estado, { usuario: '', clave: '' })
        problema.value = null
        verClave.value = false
        clave = nuevaClaveIdempotencia()
        formulario.value?.clear()
    }
})

async function enviar(evento: FormSubmitEvent<EntradaClaveWeb>) {
    enviando.value = true
    problema.value = null
    const r = await useEquipoGestionado().cambiarClaveWeb(props.servicioId, { usuario: evento.data.usuario.trim(), clave: evento.data.clave }, clave)
    enviando.value = false
    if (r.ok) {
        abierto.value = false
        emit('hecho')
        return
    }
    problema.value = r.problema
    if (r.problema.status >= 400 && r.problema.status < 500 && r.problema.status !== 409) {
        clave = nuevaClaveIdempotencia()
    }
    if (r.problema.status === 422) {
        formulario.value?.setErrors(erroresDeFormulario(r.problema))
    }
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        :dismissible="!enviando"
    >
        <template #title>
            <ModalTitulo
                texto="Usuario y clave de la ONU"
                icono="i-lucide-lock"
            />
        </template>
        <template #body>
            <UForm
                id="form-clave-web"
                ref="formulario"
                :schema="esquemaClaveWeb"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-4"
                data-prueba="form-clave-web"
                @submit="enviar"
            >
                <p class="text-sm text-muted">
                    Es la entrada a la página web de la ONU (no el Wi-Fi ni el PPPoE). Solo admin y técnico.
                </p>
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Usuario"
                        name="usuario"
                        required
                        help="5 a 16 caracteres"
                    >
                        <UInput
                            v-model="estado.usuario"
                            autocomplete="off"
                            class="w-full"
                            data-prueba="clave-web-usuario"
                        />
                    </UFormField>
                    <UFormField
                        label="Clave"
                        name="clave"
                        required
                        help="8 a 16, letras y números"
                    >
                        <UInput
                            v-model="estado.clave"
                            :type="verClave ? 'text' : 'password'"
                            autocomplete="new-password"
                            class="w-full"
                            :ui="{ trailing: 'pe-1' }"
                            data-prueba="clave-web-clave"
                        >
                            <template #trailing>
                                <UButton
                                    :icon="verClave ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                                    color="neutral"
                                    variant="link"
                                    size="sm"
                                    :aria-label="verClave ? 'Ocultar clave' : 'Ver clave'"
                                    @click="verClave = !verClave"
                                />
                            </template>
                        </UInput>
                    </UFormField>
                </div>
                <p class="text-sm text-muted">
                    Argos no la guarda ni la muestra después. Queda en la bitácora sin el valor.
                </p>
                <ProblemaAlerta
                    v-if="problema && (problema.status !== 422 || !problema.errors?.length)"
                    :problema="problema"
                />
            </UForm>
        </template>
        <template #footer>
            <div class="flex w-full justify-between gap-2">
                <UButton
                    label="Volver"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="abierto = false"
                />
                <UButton
                    type="submit"
                    form="form-clave-web"
                    label="Cambiar usuario y clave"
                    icon="i-lucide-check"
                    :loading="enviando"
                    class="glow-brand"
                    data-prueba="clave-web-confirmar"
                />
            </div>
        </template>
    </UModal>
</template>
