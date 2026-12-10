<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * «Cambiar clave» de un equipo del cliente o de la antena de la torre (tablero
 * `Pend1203EquiposCliente`, pendiente de aprobación): un diálogo de 1 a 2 campos. Argos solo la
 * anota, cifrada; no la cambia en el equipo. Quien abre el diálogo pasa cómo guardarla.
 */
const props = withDefaults(defineProps<{
    titulo: string
    resumen: ResumenConfirmacion[]
    usuarioInicial: string | null
    /** La antena de la torre edita el usuario en su formulario: aquí solo la clave. */
    conUsuario?: boolean
    guardar: (usuario: string | null, clave: string) => Promise<Resultado<unknown>>
}>(), { conUsuario: true })

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ hecho: [] }>()

const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaClaveEquipo>({ usuario: '', clave: '' })
const enviando = ref(false)
const verClave = ref(false)
const problema = ref<Problem | null>(null)

watch(abierto, (valor) => {
    if (valor) {
        Object.assign(estado, { usuario: props.usuarioInicial ?? '', clave: '' })
        problema.value = null
        verClave.value = false
        formulario.value?.clear()
    }
})

async function enviar(evento: FormSubmitEvent<EntradaClaveEquipo>) {
    enviando.value = true
    problema.value = null
    const r = await props.guardar(evento.data.usuario.trim() || null, evento.data.clave)
    enviando.value = false
    if (r.ok) {
        abierto.value = false
        emit('hecho')
        return
    }
    problema.value = r.problema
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
                :texto="titulo"
                icono="i-lucide-key-round"
            />
        </template>
        <template #body>
            <UForm
                id="form-clave-equipo"
                ref="formulario"
                :schema="esquemaClaveEquipo"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-4"
                data-prueba="form-clave-equipo"
                @submit="enviar"
            >
                <ConfirmacionResumen :filas="resumen" />
                <div
                    class="grid gap-4"
                    :class="conUsuario ? 'sm:grid-cols-2' : ''"
                >
                    <UFormField
                        v-if="conUsuario"
                        label="Usuario"
                        name="usuario"
                    >
                        <UInput
                            v-model="estado.usuario"
                            autocomplete="off"
                            class="w-full"
                            data-prueba="clave-equipo-usuario"
                        />
                    </UFormField>
                    <UFormField
                        label="Clave nueva"
                        name="clave"
                        required
                        help="Se guarda cifrada; nadie la ve sin permiso."
                    >
                        <UInput
                            v-model="estado.clave"
                            :type="verClave ? 'text' : 'password'"
                            autocomplete="new-password"
                            icon="i-lucide-lock"
                            class="w-full"
                            :ui="{ trailing: 'pe-1' }"
                            data-prueba="clave-equipo-clave"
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
                    Argos solo la anota: no la cambia en el equipo. Cámbiala primero en el equipo.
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
                    label="Cancelar"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="abierto = false"
                />
                <UButton
                    type="submit"
                    form="form-clave-equipo"
                    label="Guardar clave"
                    icon="i-lucide-check"
                    :loading="enviando"
                    class="glow-brand"
                    data-prueba="clave-equipo-guardar"
                />
            </div>
        </template>
    </UModal>
</template>
