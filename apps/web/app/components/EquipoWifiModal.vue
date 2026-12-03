<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * «Cambiar nombre o clave del Wi-Fi» (tablero `Pend1203EquipoAcciones`): banda (2.4, 5 o las dos),
 * SSID con su contador y las reglas de SmartOLT a la vista, clave nueva (vacía = no cambia). 422 en
 * el campo, 429 con la hora en que se puede otra vez. `POST …/equipo/wifi`
 * (`servicios.cambiar_wifi_equipo`). Argos no guarda la clave ni la vuelve a mostrar.
 */
const props = defineProps<{
    servicioId: number
    /** Bandas que tiene la ONU; la primera elegida al abrir. */
    bandas: ('2.4' | '5')[]
    /** SSID actual por banda, para empezar con él. */
    ssids: Partial<Record<'2.4' | '5', string>>
    bandaInicial?: '2.4' | '5'
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ hecho: [resultado: WifiEquipoCambiado] }>()

const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaWifiEquipo>({ banda: '2.4', ssid: '', clave: '' })
const enviando = ref(false)
const verClave = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

const itemsBanda = computed(() => [
    ...props.bandas.map(b => ({ value: b, label: `${b} GHz` })),
    ...(props.bandas.length > 1 ? [{ value: 'ambas' as const, label: 'Las dos' }] : []),
])

watch(abierto, (valor) => {
    if (valor) {
        const banda = props.bandaInicial ?? props.bandas[0] ?? '2.4'
        Object.assign(estado, { banda, ssid: props.ssids[banda] ?? '', clave: '' })
        problema.value = null
        clave = nuevaClaveIdempotencia()
        formulario.value?.clear()
    }
})
watch(() => estado.banda, (banda) => {
    if (banda !== 'ambas') {
        estado.ssid = props.ssids[banda] ?? estado.ssid
    }
})

const limite = computed(() => (problema.value ? limiteWifi(problema.value) : null))

async function enviar(evento: FormSubmitEvent<EntradaWifiEquipo>) {
    enviando.value = true
    problema.value = null
    const datos = evento.data
    const r = await useEquipoGestionado().cambiarWifi(props.servicioId, {
        banda: datos.banda,
        ssid: datos.ssid.trim() || null,
        clave: datos.clave || null,
    }, clave)
    enviando.value = false
    if (r.ok) {
        abierto.value = false
        emit('hecho', r.data)
        return
    }
    problema.value = r.problema
    if (r.problema.status >= 400 && r.problema.status < 500 && r.problema.status !== 409) {
        clave = nuevaClaveIdempotencia()
    }
    if (r.problema.status === 422) {
        const errores = erroresDeFormulario(r.problema)
        formulario.value?.setErrors(errores.length ? errores : [{ name: 'ssid', message: r.problema.detail ?? 'SmartOLT no acepta ese valor' }])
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
                texto="Cambiar nombre o clave del Wi-Fi"
                icono="i-lucide-wifi"
            />
        </template>
        <template #body>
            <UForm
                id="form-wifi-equipo"
                ref="formulario"
                :schema="esquemaWifiEquipo"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-4"
                data-prueba="form-wifi-equipo"
                @submit="enviar"
            >
                <UFormField
                    label="Banda"
                    name="banda"
                >
                    <URadioGroup
                        v-model="estado.banda"
                        :items="itemsBanda"
                        orientation="horizontal"
                        variant="table"
                        data-prueba="wifi-banda"
                    />
                </UFormField>
                <UFormField
                    label="Nombre de la red (SSID)"
                    name="ssid"
                    help="1 a 32 caracteres, sin «&» ni tildes."
                >
                    <template #hint>
                        <span class="text-xs text-muted tabular-nums">{{ estado.ssid.length }} / 32</span>
                    </template>
                    <UInput
                        v-model="estado.ssid"
                        autocomplete="off"
                        class="w-full"
                        data-prueba="wifi-ssid"
                    />
                </UFormField>
                <UFormField
                    name="clave"
                    help="Letras, números y símbolos sin tildes. Argos no la guarda ni la muestra después."
                >
                    <template #label>
                        Clave nueva <span class="font-normal text-muted">· vacía = no cambia</span>
                    </template>
                    <UInput
                        v-model="estado.clave"
                        :type="verClave ? 'text' : 'password'"
                        icon="i-lucide-lock"
                        placeholder="8 a 32 caracteres"
                        autocomplete="new-password"
                        class="w-full"
                        :ui="{ trailing: 'pe-1' }"
                        data-prueba="wifi-clave"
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
                <p
                    v-if="!limite"
                    class="text-sm text-muted"
                >
                    Cambia la red principal de esa banda. Los equipos del cliente se desconectan del Wi-Fi y deben volver a entrar.
                </p>
                <UAlert
                    v-if="limite"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-clock"
                    title="Ya se hicieron 5 cambios en la última hora."
                    :description="limite"
                    data-prueba="wifi-429"
                />
                <ProblemaAlerta
                    v-else-if="problema && problema.status !== 422"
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
                    form="form-wifi-equipo"
                    label="Cambiar Wi-Fi"
                    icon="i-lucide-check"
                    :loading="enviando"
                    :disabled="Boolean(limite)"
                    class="glow-brand"
                    data-prueba="wifi-confirmar"
                />
            </div>
        </template>
    </UModal>
</template>
