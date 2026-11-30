<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'
import { z } from 'zod'

/**
 * Nuevo o editar concepto de cargo (tableros B11CargoNoFacturable y B11CargoNoFacturableMovil):
 * nombre, tipo, si lleva IVA, la cuenta de ingreso y «¿Se factura?». Apagado, el concepto se cobra
 * con un recibo: no va a la SAT, no lleva IVA y su ingreso va a «Ingresos sin factura» (4.3.01, la
 * pone Argos al emitir). Cambiar «¿Se factura?» pide `facturas.cargo_no_facturable`; el resto,
 * `facturas.configurar_conceptos`. `PUT` solo con lo que cambió y su `version` (409).
 */
const props = defineProps<{
    concepto: ConceptoCargo | null
    empresa: string
}>()

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    hecho: [concepto: ConceptoCargo]
}>()

const { puede } = usePermisos()

/** Espejo de `crearConceptoCargoValidator` / `editarConceptoCargoValidator` (A3). */
const esquema = z.object({
    nombre: z.string().trim().min(2, 'Escribe al menos 2 caracteres').max(120, 'Máximo 120 caracteres'),
    tipo: z.enum(['otro', 'producto']),
    cuenta_codigo: z.string().trim().regex(/^4(\.\d+)+$/, 'Una cuenta de ingreso del plan (ej. 4.1.03)'),
    gravable: z.boolean(),
    facturable: z.boolean(),
})
type Entrada = z.input<typeof esquema>

const formulario = useTemplateRef('formulario')
const estado = reactive<Entrada>({ nombre: '', tipo: 'otro', cuenta_codigo: '4.1.03', gravable: true, facturable: true })
const enviando = ref(false)
const problema = ref<Problem | null>(null)

const editable = computed(() => puede('facturas.configurar_conceptos'))
const cambiaFacturable = computed(() => editable.value && puede('facturas.cargo_no_facturable'))
const itemsTipo = [{ label: 'Servicio', value: 'otro' }, { label: 'Producto', value: 'producto' }]

watch(abierto, (valor) => {
    if (!valor) {
        return
    }
    estado.nombre = props.concepto?.nombre ?? ''
    estado.tipo = props.concepto?.tipo ?? 'otro'
    estado.cuenta_codigo = props.concepto?.cuenta_codigo ?? '4.1.03'
    estado.gravable = props.concepto?.gravable ?? true
    estado.facturable = props.concepto?.facturable ?? true
    problema.value = null
    formulario.value?.clear()
}, { immediate: true })

async function enviar(evento: FormSubmitEvent<z.output<typeof esquema>>) {
    enviando.value = true
    problema.value = null
    const datos = evento.data
    let resultado: Resultado<ConceptoCargo>
    if (props.concepto) {
        const actual = props.concepto
        const cambios: CambiosConceptoCargo = { version: actual.version }
        if (datos.nombre !== actual.nombre) {
            cambios.nombre = datos.nombre
        }
        if (datos.tipo !== actual.tipo) {
            cambios.tipo = datos.tipo
        }
        if (datos.cuenta_codigo !== actual.cuenta_codigo) {
            cambios.cuenta_codigo = datos.cuenta_codigo
        }
        if (datos.gravable !== actual.gravable) {
            cambios.gravable = datos.gravable
        }
        if (datos.facturable !== (actual.facturable ?? true)) {
            cambios.facturable = datos.facturable
        }
        resultado = await useConceptosCargo().editar(actual.id, cambios)
    }
    else {
        resultado = await useConceptosCargo().crear({ ...datos, ...(datos.facturable ? {} : { gravable: false }) })
    }
    enviando.value = false
    if (!resultado.ok) {
        problema.value = resultado.problema
        if (resultado.problema.status === 422) {
            formulario.value?.setErrors(erroresDeFormulario(resultado.problema))
        }
        return
    }
    abierto.value = false
    emit('hecho', resultado.data)
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[32.5rem] sm:m-4 sm:rounded-[1.375rem] sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
    >
        <template #title>
            <ModalTitulo
                :texto="concepto ? 'Editar concepto' : 'Nuevo concepto'"
                icono="i-lucide-file-text"
            />
        </template>
        <template #description>
            <span class="ps-13">Conceptos de cargo · {{ empresa }}</span>
        </template>
        <template #body>
            <UForm
                id="form-concepto-cargo"
                ref="formulario"
                :schema="esquema"
                :state="estado"
                :disabled="!editable || enviando"
                class="flex flex-col gap-4"
                @submit="enviar"
            >
                <ProblemaAlerta
                    v-if="problema && (problema.status !== 422 || !problema.errors?.length)"
                    :problema="problema"
                />
                <UFormField
                    label="Nombre"
                    name="nombre"
                    required
                >
                    <UInput
                        v-model="estado.nombre"
                        class="w-full"
                        data-prueba="concepto-nombre"
                    />
                </UFormField>
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Tipo"
                        name="tipo"
                        required
                    >
                        <USelect
                            v-model="estado.tipo"
                            :items="itemsTipo"
                            class="w-full"
                        />
                    </UFormField>
                    <UFormField label="Empresa">
                        <UInput
                            :model-value="empresa"
                            disabled
                            class="w-full"
                        />
                    </UFormField>
                </div>

                <div class="flex items-center gap-3 rounded-2xl border border-(--ax-borde) px-4 py-3">
                    <div class="min-w-0 flex-1">
                        <p class="text-sm font-semibold text-highlighted">
                            ¿Se factura?
                        </p>
                        <p class="text-xs text-muted">
                            Apágalo solo si este cobro nunca debe ir a la SAT. Pide el permiso de cargos que no se facturan.
                        </p>
                    </div>
                    <USwitch
                        v-model="estado.facturable"
                        size="lg"
                        :disabled="!cambiaFacturable"
                        aria-label="¿Se factura?"
                        data-prueba="concepto-facturable"
                    />
                </div>

                <template v-if="!estado.facturable">
                    <UAlert
                        color="info"
                        variant="subtle"
                        icon="i-lucide-receipt-text"
                        data-prueba="concepto-no-se-factura"
                    >
                        <template #description>
                            <strong>Este cargo no se factura.</strong> Al cobrarlo se entrega un recibo con número de la empresa. No va a la SAT, no lleva IVA y su ingreso va a «Ingresos sin factura».
                        </template>
                    </UAlert>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Cuenta de ingreso"
                            help="La pone Argos"
                        >
                            <UInput
                                model-value="4.3.01 Ingresos sin factura"
                                disabled
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Lleva IVA"
                            help="Sin factura no hay IVA"
                        >
                            <UInput
                                model-value="No aplica"
                                disabled
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                </template>
                <div
                    v-else
                    class="grid gap-4 sm:grid-cols-2"
                >
                    <UFormField
                        label="Cuenta de ingreso"
                        name="cuenta_codigo"
                        required
                        help="Una cuenta de ingreso imputable del plan"
                    >
                        <UInput
                            v-model="estado.cuenta_codigo"
                            class="w-full font-mono"
                        />
                    </UFormField>
                    <UFormField
                        label="Lleva IVA"
                        name="gravable"
                    >
                        <USwitch
                            v-model="estado.gravable"
                            :label="estado.gravable ? 'Sí, incluido en el precio' : 'No'"
                        />
                    </UFormField>
                </div>
                <p class="text-xs text-muted">
                    Cambiarlo no toca los cargos ya emitidos. Un cargo no puede mezclar conceptos que se facturan con conceptos que no.
                </p>
            </UForm>
        </template>
        <template #footer>
            <UButton
                label="Cancelar"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="abierto = false"
            />
            <UButton
                v-if="editable"
                type="submit"
                form="form-concepto-cargo"
                label="Guardar"
                icon="i-lucide-check"
                :loading="enviando"
                class="glow-brand"
                data-prueba="concepto-guardar"
            />
        </template>
    </USlideover>
</template>
