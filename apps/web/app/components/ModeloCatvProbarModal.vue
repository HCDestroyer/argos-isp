<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «¿Cómo quieres probar …?» (tablero `TvCatvModelos`, `{"m":"probar"}`): con lo que guarda el ACS o en
 * vivo con un servicio de cable con una ONU de ese modelo (`GET /servicios?modelo_onu=`). Prueba la ruta
 * guardada (`POST …/:id/probar`) o, antes de guardar, la escrita (`POST …/modelos-catv/probar`). Nunca
 * cambia nada en el equipo. 422 `equipo_sin_acs` y 409 `acs_no_operativo` se ven con su texto.
 */
const props = defineProps<{
    /** Guardado: se prueba por su id. */
    guardado: ModeloCatv | null
    /** Sin guardar: lo escrito en el formulario. */
    borrador: DatosPruebaRutaCatv | null
}>()
const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ probado: [prueba: PruebaRutaCatv, guardado: ModeloCatv | null] }>()

const { puede } = usePermisos()
const datos = computed(() => props.guardado ?? props.borrador)
const modo = ref<'acs' | 'vivo'>('acs')
const servicioId = ref<number | undefined>(undefined)
const servicios = shallowRef<Servicio[] | null>(null)
const problemaServicios = ref<Problem | null>(null)
const problema = ref<Problem | null>(null)
const resultado = shallowRef<PruebaRutaCatv | null>(null)
const probando = ref(false)

async function cargarServicios() {
    const modelo = datos.value?.modelo
    if (!modelo) {
        return
    }
    problemaServicios.value = null
    if (!puede('servicios.ver')) {
        problemaServicios.value = problemaSinPermiso('servicios.ver')
        return
    }
    const r = await useServicios().listar({ modelo_onu: modelo, limit: 50 })
    servicios.value = r.ok ? r.data.data : null
    problemaServicios.value = r.ok ? null : r.problema
}

watch(abierto, (v) => {
    if (v) {
        modo.value = 'acs'
        servicioId.value = undefined
        servicios.value = null
        problema.value = null
        resultado.value = null
    }
})
watch(modo, (m) => {
    if (m === 'vivo' && servicios.value === null) {
        void cargarServicios()
    }
})

const itemsServicios = computed(() => (servicios.value ?? []).map(s => ({ label: `${s.codigo} · ${nombreCliente(s)}`, value: s.id })))
const resumen = computed(() => (datos.value
    ? [
            { etiqueta: 'Modelo', valor: datos.value.modelo },
            { etiqueta: 'Ruta', valor: datos.value.ruta },
            { etiqueta: 'Espera', valor: `${datos.value.valor_encendido} (encendido) o ${datos.value.valor_apagado} (apagado)` },
        ]
    : []))

async function probar() {
    const d = datos.value
    if (!d || !puede('acs.probar_modelo_catv') || (modo.value === 'vivo' && !servicioId.value)) {
        return
    }
    probando.value = true
    problema.value = null
    const servicio = modo.value === 'vivo' ? (servicioId.value ?? null) : null
    if (props.guardado) {
        const r = await useModelosCatv().probar(props.guardado.id, servicio)
        probando.value = false
        if (!r.ok) {
            problema.value = r.problema
            return
        }
        resultado.value = r.data
        // La prueba de un guardado deja su resultado en el modelo (la lista lo pinta).
        emit('probado', r.data, r.data.modelo)
        return
    }
    const r = await useModelosCatv().probarSinGuardar({ ...d, servicio_id: servicio })
    probando.value = false
    if (!r.ok) {
        problema.value = r.problema
        return
    }
    resultado.value = r.data
    emit('probado', r.data, null)
}

const presentacion = computed(() => (resultado.value ? resultadoPruebaCatv(resultado.value) : null))
</script>

<template>
    <UModal
        v-model:open="abierto"
        :title="datos ? `¿Cómo quieres probar ${datos.modelo}?` : 'Probar'"
    >
        <template #body>
            <div
                class="flex flex-col gap-3"
                data-prueba="catv-probar"
            >
                <ConfirmacionResumen :filas="resumen" />
                <URadioGroup
                    v-model="modo"
                    variant="card"
                    :items="[
                        { value: 'acs', label: 'Con lo que guarda el ACS', description: 'Rápido. Lee el último valor que el ACS guardó de un equipo de este modelo.' },
                        { value: 'vivo', label: 'En vivo con un servicio', description: 'Le pide el valor a la ONU en este momento. Tarda unos segundos.' },
                    ]"
                    :ui="{ fieldset: 'gap-2', item: 'w-full' }"
                    data-prueba="catv-probar-modo"
                />
                <UFormField
                    v-if="modo === 'vivo'"
                    label="Servicio"
                    required
                    help="Uno de cable con una ONU de este modelo en el ACS."
                >
                    <ProblemaAlerta
                        v-if="problemaServicios"
                        :problema="problemaServicios"
                        :reintentar="cargarServicios"
                    />
                    <USelectMenu
                        v-else
                        v-model="servicioId"
                        :items="itemsServicios"
                        value-key="value"
                        :loading="servicios === null"
                        placeholder="Elige un servicio"
                        class="w-full"
                        data-prueba="catv-probar-servicio"
                    />
                    <p
                        v-if="servicios && !servicios.length"
                        class="pt-1 text-xs text-warning"
                    >
                        Ningún servicio tiene una ONU de este modelo.
                    </p>
                </UFormField>
                <p class="flex items-start gap-2 rounded-lg bg-(--ax-panel) p-3 text-sm text-muted">
                    <UIcon
                        name="i-lucide-shield"
                        class="mt-0.5 size-4 shrink-0"
                    />
                    <span><b class="text-highlighted">No cambia nada en el equipo.</b> Solo lee el valor y revisa que se pueda escribir.</span>
                </p>
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
                <UAlert
                    v-if="presentacion"
                    :color="presentacion.color"
                    variant="subtle"
                    :icon="presentacion.color === 'success' ? 'i-lucide-check' : 'i-lucide-triangle-alert'"
                    :title="presentacion.titulo"
                    :description="presentacion.texto"
                    data-prueba="catv-probar-resultado"
                />
            </div>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    :label="resultado ? 'Cerrar' : 'Cancelar'"
                    color="neutral"
                    variant="ghost"
                    @click="abierto = false"
                />
                <UButton
                    label="Probar"
                    icon="i-lucide-refresh-cw"
                    :loading="probando"
                    :disabled="modo === 'vivo' && !servicioId"
                    data-prueba="catv-probar-ok"
                    @click="probar"
                />
            </div>
        </template>
    </UModal>
</template>
