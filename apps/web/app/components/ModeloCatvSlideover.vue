<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * Agregar o editar la ruta del cable de un modelo de ONU (tablero `TvCatvModelos`, `{"m":"nuevo|editar"}`)
 * en panel lateral: modelo, ruta TR-069, valores de encendido y apagado, tipo y nota. «Probar antes de
 * guardar» (◆7) abre la prueba con lo escrito. `POST` o `PUT` con `version`: 422 en la ruta o el valor
 * de apagado junto al campo, 409 por otra persona y 409 `modelo_catv_repetido`.
 */
const props = defineProps<{
    /** null = agregar. */
    modelo: ModeloCatv | null
    /** Al agregar desde «modelos del ACS sin ruta»: el modelo ya escrito. */
    sugerido?: string
}>()
const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ guardado: [modelo: ModeloCatv] }>()

const { puede } = usePermisos()
const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaModeloCatv>(estadoModeloCatv(null))
const problema = ref<Problem | null>(null)
const enviando = ref(false)

watch(abierto, (v) => {
    if (v) {
        Object.assign(estado, estadoModeloCatv(props.modelo, props.sugerido ?? ''))
        problema.value = null
        formulario.value?.clear()
    }
})

const tipos = (Object.keys(TIPOS_VALOR_CATV) as EntradaModeloCatv['tipo_valor'][]).map(v => ({ label: TIPOS_VALOR_CATV[v], value: v }))
function alCambiarTipo(tipo: EntradaModeloCatv['tipo_valor']) {
    const actuales = Object.values(VALORES_TIPO_CATV).some(v => v.encendido === estado.valor_encendido && v.apagado === estado.valor_apagado)
    estado.tipo_valor = tipo
    if (actuales || (!estado.valor_encendido && !estado.valor_apagado)) {
        estado.valor_encendido = VALORES_TIPO_CATV[tipo].encendido
        estado.valor_apagado = VALORES_TIPO_CATV[tipo].apagado
    }
}

async function guardar(evento: FormSubmitEvent<SalidaModeloCatv>) {
    if (!puede('acs.guardar_modelo_catv')) {
        return
    }
    enviando.value = true
    problema.value = null
    const datos = { ...evento.data, nota: evento.data.nota || null }
    const r = props.modelo
        ? await useModelosCatv().editar(props.modelo.id, { ...datos, version: props.modelo.version })
        : await useModelosCatv().crear(datos)
    enviando.value = false
    if (!r.ok) {
        problema.value = r.problema
        formulario.value?.setErrors(erroresDeFormulario(r.problema))
        return
    }
    emit('guardado', r.data)
    abierto.value = false
}

const probarAbierto = ref(false)
const borrador = computed<DatosPruebaRutaCatv | null>(() => {
    const r = esquemaModeloCatv.safeParse(estado)
    return r.success ? { modelo: r.data.modelo, ruta: r.data.ruta, valor_encendido: r.data.valor_encendido, valor_apagado: r.data.valor_apagado, tipo_valor: r.data.tipo_valor } : null
})
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :title="modelo ? `Editar ${modelo.modelo}` : 'Agregar modelo'"
        description="La ruta es el interruptor del cable dentro de la ONU. Cambia según el fabricante; Argos nunca inventa una."
    >
        <template #body>
            <UForm
                ref="formulario"
                :schema="esquemaModeloCatv"
                :state="estado"
                class="flex flex-col gap-4"
                data-prueba="catv-form"
                @submit="guardar"
            >
                <UFormField
                    name="modelo"
                    label="Modelo de ONU"
                    required
                    help="Como lo informa el ACS (clase de producto)."
                >
                    <UInput
                        v-model="estado.modelo"
                        class="w-full"
                        placeholder="HG8247H"
                        data-prueba="catv-modelo"
                    />
                </UFormField>
                <UFormField
                    name="ruta"
                    label="Ruta TR-069"
                    required
                >
                    <UInput
                        v-model="estado.ruta"
                        class="w-full font-mono"
                        placeholder="InternetGatewayDevice.X_HW_CATV.Enable"
                        data-prueba="catv-ruta"
                    />
                </UFormField>
                <UFormField
                    name="tipo_valor"
                    label="Tipo"
                    required
                >
                    <USelect
                        :model-value="estado.tipo_valor"
                        :items="tipos"
                        class="w-full"
                        data-prueba="catv-tipo"
                        @update:model-value="alCambiarTipo"
                    />
                </UFormField>
                <div class="grid grid-cols-2 gap-3">
                    <UFormField
                        name="valor_encendido"
                        label="Encendido"
                        required
                    >
                        <UInput
                            v-model="estado.valor_encendido"
                            class="w-full font-mono"
                            data-prueba="catv-encendido"
                        />
                    </UFormField>
                    <UFormField
                        name="valor_apagado"
                        label="Apagado"
                        required
                    >
                        <UInput
                            v-model="estado.valor_apagado"
                            class="w-full font-mono"
                            data-prueba="catv-apagado"
                        />
                    </UFormField>
                </div>
                <UFormField
                    name="nota"
                    label="Nota"
                    help="Dónde se probó o de dónde salió la ruta."
                >
                    <UTextarea
                        v-model="estado.nota"
                        :rows="2"
                        autoresize
                        class="w-full"
                    />
                </UFormField>
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
                <div class="flex flex-wrap justify-end gap-2">
                    <UButton
                        v-if="puede('acs.probar_modelo_catv')"
                        label="Probar antes de guardar"
                        icon="i-lucide-refresh-cw"
                        color="neutral"
                        variant="outline"
                        :disabled="!borrador"
                        data-prueba="catv-probar-borrador"
                        @click="probarAbierto = true"
                    />
                    <UButton
                        type="submit"
                        label="Guardar"
                        icon="i-lucide-save"
                        :loading="enviando"
                        data-prueba="catv-guardar"
                    />
                </div>
            </UForm>
            <ModeloCatvProbarModal
                v-model:open="probarAbierto"
                :guardado="null"
                :borrador="borrador"
            />
        </template>
    </USlideover>
</template>
