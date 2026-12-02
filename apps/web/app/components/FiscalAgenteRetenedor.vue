<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import { z } from 'zod'

/**
 * «Agente de retención del IVA» en Régimen e impuestos (tablero PlanEmpresaConfig, aprobado por el
 * PM el 30 nov 2026). Un interruptor que explica lo que Argos hace solo: agrega la frase tipo 2
 * «Agente de Retención del IVA», suma «Retenciones de IVA» al calendario fiscal y aplica desde la
 * fecha de la resolución (lo emitido antes no cambia). Al cambiarlo, una ventana pide la fecha
 * («Desde», obligatoria) y el número de resolución (opcional): `POST /fiscal/agente-retenedor`
 * (`fiscal.configurar`). Lee la marca vigente de `GET /fiscal/agente-retenedor`.
 */
const props = defineProps<{
    empresaId: number
}>()

const { puede } = usePermisos()
const toast = useToast()
const hoy = hoyGuatemala()

const marca = shallowRef<AgenteRetenedorIva | null>(null)
const cargando = ref(true)
const problema = ref<Problem | null>(null)

const abierto = ref(false)
const esquema = z.object({
    desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Elige la fecha de la resolución').refine(valor => valor <= hoy, 'No puede ser una fecha futura'),
    resolucion: z.string().trim().max(60).optional(),
})
const estado = reactive({ desde: hoy, resolucion: '' })
const enviando = ref(false)
const problemaEnvio = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

async function cargar() {
    cargando.value = true
    problema.value = null
    const resultado = await useParametrosFiscales().agenteRetenedor(props.empresaId)
    cargando.value = false
    marca.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
}

onMounted(cargar)

/** El interruptor no cambia nada solo: abre la ventana que pide la fecha (y el número). */
function alternar() {
    estado.desde = hoy
    estado.resolucion = ''
    problemaEnvio.value = null
    clave = nuevaClaveIdempotencia()
    abierto.value = true
}

const activar = computed(() => !(marca.value?.activo ?? false))

async function guardar() {
    enviando.value = true
    problemaEnvio.value = null
    const numero = estado.resolucion.trim()
    const resultado = await useParametrosFiscales().marcarAgenteRetenedor({
        activo: activar.value,
        vigente_desde: estado.desde,
        empresa_id: props.empresaId,
        ...(numero || activar.value ? { resolucion: { numero: numero || null, fecha: estado.desde } } : {}),
    }, clave)
    enviando.value = false
    if (!resultado.ok) {
        problemaEnvio.value = resultado.problema
        return
    }
    marca.value = resultado.data.agente_retenedor_iva
    abierto.value = false
    toast.add({
        title: resultado.data.activo ? 'Marcada como agente de retención del IVA' : 'Ya no es agente de retención del IVA',
        description: `Desde el ${formatearFecha(resultado.data.vigente_desde)}${resultado.data.activo ? ' · la frase tipo 2 se agrega sola' : ''}`,
        icon: 'i-lucide-badge-percent',
        color: 'success',
    })
}
</script>

<template>
    <section
        class="flex flex-col gap-3"
        data-prueba="agente-retenedor"
    >
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <USkeleton
            v-else-if="cargando || !marca"
            class="h-16 w-full"
        />
        <template v-else>
            <div class="flex items-start gap-3">
                <USwitch
                    :model-value="marca.activo"
                    :disabled="!puede('fiscal.configurar')"
                    label="Agente de retención del IVA"
                    :description="marca.activo
                        ? `Desde el ${formatearFecha(marca.desde ?? '')}${marca.resolucion?.numero ? ` · resolución ${marca.resolucion.numero}` : ''}`
                        : 'La SAT no ha designado a esta empresa como agente de retención.'"
                    size="lg"
                    data-prueba="agente-retenedor-interruptor"
                    @update:model-value="alternar"
                />
            </div>
            <ul class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) p-3 text-sm text-muted">
                <li class="flex items-start gap-2">
                    <UIcon
                        name="i-lucide-check"
                        class="mt-0.5 size-4 shrink-0 text-success"
                    />
                    Agrega sola la frase tipo 2 «{{ marca.frase.texto }}» a sus facturas.
                </li>
                <li class="flex items-start gap-2">
                    <UIcon
                        name="i-lucide-check"
                        class="mt-0.5 size-4 shrink-0 text-success"
                    />
                    Agrega «Retenciones de IVA» cada mes al calendario fiscal.
                </li>
                <li class="flex items-start gap-2">
                    <UIcon
                        name="i-lucide-check"
                        class="mt-0.5 size-4 shrink-0 text-success"
                    />
                    Aplica desde la fecha de la resolución; lo emitido antes no cambia.
                </li>
            </ul>
            <p class="text-xs text-muted">
                Que los clientes le retengan IVA a la empresa no es una marca de la empresa: se marca en cada cliente.
            </p>
        </template>

        <UModal
            v-model:open="abierto"
            :dismissible="!enviando"
            :ui="{ content: 'sm:max-w-[28rem]' }"
        >
            <template #title>
                <ModalTitulo
                    :texto="activar ? '¿Marcar como agente de retención del IVA?' : '¿Terminar la designación?'"
                    icono="i-lucide-badge-percent"
                    :tipo="activar ? 'info' : 'advertencia'"
                />
            </template>
            <template #body>
                <UForm
                    id="form-agente-retenedor"
                    :schema="esquema"
                    :state="estado"
                    class="flex flex-col gap-4"
                    @submit="guardar"
                >
                    <UFormField
                        label="Desde"
                        name="desde"
                        required
                        :help="activar ? 'La fecha de la resolución de la SAT: desde ese día las facturas llevan la frase.' : 'Desde ese día las facturas ya no llevan la frase.'"
                    >
                        <CampoFecha
                            v-model="estado.desde"
                            :max="hoy"
                            class="w-full sm:w-56"
                            data-prueba="agente-retenedor-desde"
                        />
                    </UFormField>
                    <UFormField
                        v-if="activar"
                        label="Número de resolución"
                        name="resolucion"
                        hint="Opcional"
                    >
                        <UInput
                            v-model="estado.resolucion"
                            class="w-full"
                            data-prueba="agente-retenedor-resolucion"
                        />
                    </UFormField>
                    <ProblemaAlerta
                        v-if="problemaEnvio"
                        :problema="problemaEnvio"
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
                        form="form-agente-retenedor"
                        :label="activar ? 'Marcar como agente' : 'Terminar designación'"
                        :loading="enviando"
                        data-prueba="agente-retenedor-guardar"
                    />
                </div>
            </template>
        </UModal>
    </section>
</template>
