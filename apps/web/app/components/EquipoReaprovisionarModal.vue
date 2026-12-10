<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'
import { z } from 'zod'

/**
 * «Volver a aprovisionar…» (tablero `Pend1203EquipoGestion`, confirmación de nivel 1 con resumen):
 * cambiar la ONU (serie nueva) o repetir la autorización con la misma, y el motivo. Con la misma serie
 * ya autorizada (409 `equipo_ya_autorizado`) ofrece «Volver a aplicar configuración». 422 en la serie;
 * 409 `equipo_no_encontrado`, `equipo_en_uso`, `perfil_sin_mapear` y 422 `onu_sin_capacidad` con su
 * texto. `POST …/equipo/reaprovisionar` (`servicios.reaprovisionar_equipo`).
 */
const props = defineProps<{
    servicioId: number
    codigo: string
    cliente: string
    serieActual: string | null
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ hecho: [resultado: ReaprovisionarEquipo], reaplicar: [] }>()

const { puede } = usePermisos()

const esquema = z.object({
    serie: z.string().trim().max(64, 'Hasta 64 caracteres'),
    motivo: z.string().trim().max(500, 'Hasta 500 caracteres'),
})
type Entrada = z.input<typeof esquema>

const formulario = useTemplateRef('formulario')
const estado = reactive<Entrada>({ serie: '', motivo: '' })
const enviando = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

const yaAutorizado = computed(() => problema.value !== null && codigoProblema(problema.value) === 'equipo_ya_autorizado')

watch(abierto, (v) => {
    if (v) {
        Object.assign(estado, { serie: '', motivo: '' })
        problema.value = null
        clave = nuevaClaveIdempotencia()
        formulario.value?.clear()
    }
})
watch(() => estado.serie, () => {
    if (yaAutorizado.value) {
        problema.value = null
        clave = nuevaClaveIdempotencia()
    }
})

async function enviar(evento: FormSubmitEvent<z.output<typeof esquema>>) {
    enviando.value = true
    problema.value = null
    const r = await useEquipoGestionado().reaprovisionar(props.servicioId, { serie: evento.data.serie || null, motivo: evento.data.motivo || null }, clave)
    enviando.value = false
    if (r.ok) {
        abierto.value = false
        emit('hecho', r.data)
        return
    }
    problema.value = r.problema
    if (r.problema.status >= 400 && r.problema.status < 500) {
        clave = nuevaClaveIdempotencia()
    }
    if (r.problema.status === 422 && r.problema.errors?.length) {
        formulario.value?.setErrors(erroresDeFormulario(r.problema))
    }
}

function reaplicar() {
    abierto.value = false
    emit('reaplicar')
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        :dismissible="!enviando"
    >
        <template #title>
            <ModalTitulo
                :texto="`¿Volver a aprovisionar la ONU de ${cliente}?`"
                icono="i-lucide-router"
            />
        </template>
        <template #body>
            <UForm
                id="form-reaprovisionar"
                ref="formulario"
                :schema="esquema"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-4"
                data-prueba="form-reaprovisionar"
                @submit="enviar"
            >
                <ConfirmacionResumen :filas="[{ etiqueta: 'Servicio', valor: codigo }, { etiqueta: 'ONU actual', valor: serieActual ?? '—' }, { etiqueta: 'ONU nueva', valor: estado.serie.trim() || 'La misma' }]" />
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Serie de la ONU nueva"
                        name="serie"
                        help="Vacía = la misma ONU."
                    >
                        <UInput
                            v-model="estado.serie"
                            autocomplete="off"
                            class="w-full font-mono"
                            data-prueba="reaprovisionar-serie"
                        />
                    </UFormField>
                    <UFormField
                        label="Motivo"
                        name="motivo"
                    >
                        <UInput
                            v-model="estado.motivo"
                            placeholder="Opcional"
                            class="w-full"
                        />
                    </UFormField>
                </div>
                <p class="text-sm text-muted">
                    SmartOLT la vuelve a autorizar con el perfil de su OLT y el Wi-Fi inicial. El cliente se desconecta unos segundos.
                </p>
                <UAlert
                    v-if="yaAutorizado"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-info"
                    title="Esa ONU ya está autorizada."
                    description="Para reenviarle su configuración, usa «Volver a aplicar configuración»."
                    :actions="puede('servicios.reaplicar_equipo') ? [{ label: 'Volver a aplicar configuración', color: 'info', variant: 'outline', onClick: reaplicar }] : undefined"
                    data-prueba="reaprovisionar-ya-autorizado"
                />
                <ProblemaAlerta
                    v-else-if="problema && (problema.status !== 422 || !problema.errors?.length)"
                    :problema="problema"
                    data-prueba="reaprovisionar-error"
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
                    form="form-reaprovisionar"
                    label="Volver a aprovisionar"
                    icon="i-lucide-router"
                    :loading="enviando"
                    class="glow-brand"
                    data-prueba="reaprovisionar-confirmar"
                />
            </div>
        </template>
    </UModal>
</template>
