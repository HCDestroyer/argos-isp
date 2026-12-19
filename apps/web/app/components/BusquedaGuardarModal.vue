<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'
import * as z from 'zod'

/**
 * «¿Cómo se llama esta búsqueda?» (tablero `Busqueda1216Resultados`, `m: guardar`): nombre y, con
 * `busquedas.compartir`, «Compartir con el equipo». Se guardan los criterios, no los clientes.
 * `POST /busquedas-guardadas` con `Idempotency-Key`; 409 si ya tienes una con ese nombre.
 */
const props = defineProps<{
    criterios: CriteriosBusqueda
    sugerido: string
    empresa: string | null
}>()

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    guardada: [busqueda: BusquedaGuardada]
}>()

const { puede } = usePermisos()
const busquedas = useBusquedasGuardadas()
const idFormulario = useId()

/** Espejo de `nombreBusqueda()` de la API: 1 a 80 caracteres. */
const esquema = z.object({
    nombre: z.string().trim().min(1, 'Escribe un nombre').max(80, 'Máximo 80 caracteres'),
    compartida: z.boolean(),
})
type Datos = z.output<typeof esquema>

const estado = reactive<Datos>({ nombre: '', compartida: false })
const enviando = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

watch(abierto, (valor) => {
    if (valor) {
        estado.nombre = props.sugerido.slice(0, 80)
        estado.compartida = false
        problema.value = null
        clave = nuevaClaveIdempotencia()
    }
})

async function enviar(evento: FormSubmitEvent<Datos>) {
    enviando.value = true
    problema.value = null
    const resultado = await busquedas.guardar({ lista: 'clientes', nombre: evento.data.nombre, criterios: props.criterios, compartida: evento.data.compartida }, clave)
    enviando.value = false
    if (!resultado.ok) {
        problema.value = resultado.problema
        // Otro nombre es otro intento: una clave nueva para no repetir la respuesta del 409.
        clave = nuevaClaveIdempotencia()
        return
    }
    abierto.value = false
    emit('guardada', resultado.data)
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        title="¿Cómo se llama esta búsqueda?"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-modal-corto' }"
    >
        <template #title>
            <ModalTitulo
                texto="¿Cómo se llama esta búsqueda?"
                icono="i-lucide-bookmark"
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
                <UFormField
                    label="Nombre"
                    name="nombre"
                    required
                >
                    <UInput
                        v-model="estado.nombre"
                        autofocus
                        maxlength="80"
                        placeholder="Ej.: Para cortar mañana"
                        class="w-full"
                        data-prueba="guardar-nombre"
                    />
                </UFormField>
                <USwitch
                    v-if="puede('busquedas.compartir')"
                    v-model="estado.compartida"
                    label="Compartir con el equipo"
                    :description="`La ven todos los de ${empresa ?? 'la empresa'} que pueden ver clientes. Cada uno ve solo lo que su permiso le deja.`"
                    data-prueba="guardar-compartir"
                />
                <p class="text-xs text-muted">
                    Se guardan los criterios, no los clientes: al abrirla otro día, trae los que cumplan ese día.
                </p>
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
            </UForm>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    label="Cancelar"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="abierto = false"
                />
                <UButton
                    type="submit"
                    :form="idFormulario"
                    label="Guardar"
                    icon="i-lucide-bookmark"
                    :loading="enviando"
                    data-prueba="guardar-confirmar"
                />
            </div>
        </template>
    </UModal>
</template>
