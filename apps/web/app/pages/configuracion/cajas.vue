<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'
import Decimal from 'decimal.js'

/**
 * Ajustes › Facturación y cobro › Cajas y efectivo (tableros B11AjustesCajas y B11AjustesCajasMovil,
 * aprobados por el PM el 30 nov 2026): por empresa, `GET`/`PUT /cajas/ajustes` (A3, B1 y B9).
 * Fondo de cambio de las cajas de cobros, fondo fijo de la caja chica (sin tope por gasto), plazo
 * para depositar en días hábiles, tope por persona en custodia y «Lo deposito yo». El 409 de
 * `version` se muestra arriba con «No se guardó nada» y se carga lo nuevo. Editar pide
 * `cajas.configurar`; sin él se ve de solo lectura.
 */
definePageMeta({ permiso: 'cajas.ver' })

useHead({ title: 'Cajas y efectivo · Ajustes · ArgosIsp' })

const { puede } = usePermisos()
const toast = useToast()
const { eleccion, empresaId, empresa } = useEmpresaActiva()
const enTodas = computed(() => eleccion.value === 'todas' || empresaId.value === null)

const ajustes = shallowRef<AjustesCajas | null>(null)
const cargando = ref(false)
const problema = ref<Problem | null>(null)
const editable = computed(() => puede('cajas.configurar'))

const formulario = useTemplateRef('formulario')
const idFormulario = useId()
const estado = reactive<EntradaAjustesCajas>({ fondo_cobros: '', fondo_caja_chica: '', custodia_plazo_dias: 1, custodia_tope: '', autoentrega: true })
const enviando = ref(false)
const problemaGuardar = ref<Problem | null>(null)
/** 409: otro guardó antes; ya se cargó lo nuevo y el aviso queda arriba hasta el siguiente guardado. */
const conflicto = ref(false)

function igual(a: string, b: string): boolean {
    try {
        return new Decimal(a || '0').equals(b || '0')
    }
    catch {
        return false
    }
}

const sinCambios = computed(() => ajustes.value === null || (
    igual(estado.fondo_cobros, ajustes.value.fondo_cobros)
    && igual(estado.fondo_caja_chica, ajustes.value.fondo_caja_chica)
    && igual(estado.custodia_tope, ajustes.value.custodia_tope)
    && estado.custodia_plazo_dias === ajustes.value.custodia_plazo_dias
    && estado.autoentrega === ajustes.value.autoentrega))

function rellenar(datos: AjustesCajas) {
    ajustes.value = datos
    estado.fondo_cobros = datos.fondo_cobros
    estado.fondo_caja_chica = datos.fondo_caja_chica
    estado.custodia_plazo_dias = datos.custodia_plazo_dias
    estado.custodia_tope = datos.custodia_tope
    estado.autoentrega = datos.autoentrega
    formulario.value?.clear()
}

async function cargar() {
    if (enTodas.value) {
        return
    }
    cargando.value = true
    const resultado = await useAjustesCajas().ver(empresaId.value)
    cargando.value = false
    problema.value = resultado.ok ? null : resultado.problema
    if (resultado.ok) {
        rellenar(resultado.data)
    }
    else {
        ajustes.value = null
    }
}

async function guardar(evento: FormSubmitEvent<EntradaAjustesCajas>) {
    if (!ajustes.value) {
        return
    }
    const actual = ajustes.value
    const datos = evento.data
    const cambios: CambiosAjustesCajas = {}
    if (!igual(datos.fondo_cobros, actual.fondo_cobros)) {
        cambios.fondo_cobros = new Decimal(datos.fondo_cobros).toFixed(2)
    }
    if (!igual(datos.fondo_caja_chica, actual.fondo_caja_chica)) {
        cambios.fondo_caja_chica = new Decimal(datos.fondo_caja_chica).toFixed(2)
    }
    if (!igual(datos.custodia_tope, actual.custodia_tope)) {
        cambios.custodia_tope = new Decimal(datos.custodia_tope).toFixed(2)
    }
    if (datos.custodia_plazo_dias !== actual.custodia_plazo_dias) {
        cambios.custodia_plazo_dias = datos.custodia_plazo_dias
    }
    if (datos.autoentrega !== actual.autoentrega) {
        cambios.autoentrega = datos.autoentrega
    }
    enviando.value = true
    problemaGuardar.value = null
    const resultado = await useAjustesCajas().guardar(actual.empresa_id, actual.version, cambios)
    enviando.value = false
    if (!resultado.ok) {
        if (resultado.problema.status === 409) {
            conflicto.value = true
            await cargar()
            return
        }
        problemaGuardar.value = resultado.problema
        if (resultado.problema.status === 422) {
            formulario.value?.setErrors(erroresDeFormulario(resultado.problema))
        }
        return
    }
    conflicto.value = false
    rellenar(resultado.data)
    toast.add({ title: 'Ajustes de cajas guardados', description: `Para ${empresa.value?.nombre_comercial ?? 'la empresa activa'}.`, icon: 'i-lucide-circle-check', color: 'success' })
}

function recargar() {
    ajustes.value = null
    problema.value = null
    conflicto.value = false
    void cargar()
}

watch(empresaId, recargar)
onMounted(recargar)
</script>

<template>
    <ConfiguracionMarco
        id="configuracion-cajas"
        empresas
    >
        <UAlert
            v-if="enTodas"
            color="info"
            variant="subtle"
            icon="i-lucide-building"
            title="Elige una empresa"
            description="Cada empresa tiene sus ajustes de cajas: elige una arriba."
            data-prueba="ajustes-cajas-elige-empresa"
        />
        <ProblemaAlerta
            v-else-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <USkeleton
            v-else-if="!ajustes"
            class="h-96"
        />
        <template v-else>
            <UAlert
                v-if="conflicto"
                color="error"
                variant="subtle"
                icon="i-lucide-circle-alert"
                data-prueba="ajustes-cajas-409"
            >
                <template #description>
                    <strong>Alguien cambió estos ajustes mientras los editabas.</strong> No se guardó nada. Ya se cargó lo nuevo: revísalo y vuelve a guardar.
                </template>
            </UAlert>
            <UForm
                :id="idFormulario"
                ref="formulario"
                :schema="esquemaAjustesCajas"
                :state="estado"
                :disabled="!editable || enviando"
                class="surface-card flex flex-col rounded-2xl px-4 sm:px-6"
                @submit="guardar"
            >
                <h2 class="mt-4 flex items-center gap-1.5 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                    <UIcon
                        name="i-lucide-banknote"
                        class="size-3.5"
                    />Cajas de cobros
                </h2>
                <AjustesCajasFila
                    icono="i-lucide-banknote"
                    titulo="Fondo de cambio"
                    ayuda="Lo que se queda en cada caja de cobros al cerrar el turno, para dar vuelto. El resto se entrega."
                >
                    <UFormField
                        name="fondo_cobros"
                        required
                    >
                        <UInput
                            v-model="estado.fondo_cobros"
                            inputmode="decimal"
                            class="w-38"
                            :ui="{ base: 'text-end tabular-nums' }"
                            aria-label="Fondo de cambio"
                            data-prueba="ajuste-fondo-cobros"
                        >
                            <template #leading>
                                <span class="text-sm text-muted">Q</span>
                            </template>
                        </UInput>
                    </UFormField>
                </AjustesCajasFila>

                <h2 class="mt-4 flex items-center gap-1.5 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                    <UIcon
                        name="i-lucide-wallet"
                        class="size-3.5"
                    />Caja chica
                </h2>
                <AjustesCajasFila
                    icono="i-lucide-wallet"
                    titulo="Fondo fijo de la caja chica"
                >
                    <template #ayuda>
                        Se repone solo por lo gastado. <strong>No hay tope por gasto</strong>: el límite es lo que hay en la caja y cada gasto lleva su comprobante.
                    </template>
                    <UFormField
                        name="fondo_caja_chica"
                        required
                    >
                        <UInput
                            v-model="estado.fondo_caja_chica"
                            inputmode="decimal"
                            class="w-38"
                            :ui="{ base: 'text-end tabular-nums' }"
                            aria-label="Fondo fijo de la caja chica"
                            data-prueba="ajuste-fondo-chica"
                        >
                            <template #leading>
                                <span class="text-sm text-muted">Q</span>
                            </template>
                        </UInput>
                    </UFormField>
                </AjustesCajasFila>

                <h2 class="mt-4 flex items-center gap-1.5 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                    <UIcon
                        name="i-lucide-shield-check"
                        class="size-3.5"
                    />Custodia · efectivo que ya salió de una caja y aún no llega al banco
                </h2>
                <AjustesCajasFila
                    icono="i-lucide-clock"
                    titulo="Plazo para depositar"
                    ayuda="Días hábiles que una persona puede tener el efectivo antes de depositarlo. Si se pasa, Argos avisa en el inicio de contabilidad; no detiene los cobros."
                >
                    <UFormField
                        name="custodia_plazo_dias"
                        required
                        :help="estado.custodia_plazo_dias === 1 ? 'día hábil' : 'días hábiles'"
                        :ui="{ help: 'text-center' }"
                    >
                        <UInputNumber
                            v-model="estado.custodia_plazo_dias"
                            :min="0"
                            :max="30"
                            :step="1"
                            class="w-32"
                            aria-label="Plazo para depositar"
                            data-prueba="ajuste-plazo"
                        />
                    </UFormField>
                </AjustesCajasFila>
                <AjustesCajasFila
                    icono="i-lucide-shield-check"
                    titulo="Tope por persona"
                    ayuda="Efectivo máximo en custodia de una sola persona. Pasarse solo avisa."
                >
                    <UFormField
                        name="custodia_tope"
                        required
                    >
                        <UInput
                            v-model="estado.custodia_tope"
                            inputmode="decimal"
                            class="w-38"
                            :ui="{ base: 'text-end tabular-nums' }"
                            aria-label="Tope por persona"
                            data-prueba="ajuste-tope"
                        >
                            <template #leading>
                                <span class="text-sm text-muted">Q</span>
                            </template>
                        </UInput>
                    </UFormField>
                </AjustesCajasFila>
                <AjustesCajasFila
                    icono="i-lucide-user"
                    titulo="«Lo deposito yo»"
                    ayuda="El cajero puede entregarse el efectivo a sí mismo y depositarlo él. Útil cuando son pocas personas. Apagado, siempre lo recibe otra persona."
                >
                    <USwitch
                        v-model="estado.autoentrega"
                        size="lg"
                        aria-label="«Lo deposito yo»"
                        data-prueba="ajuste-autoentrega"
                    />
                </AjustesCajasFila>
                <ProblemaAlerta
                    v-if="problemaGuardar"
                    class="mb-4"
                    :problema="problemaGuardar"
                />
            </UForm>
        </template>

        <template
            v-if="ajustes && !enTodas"
            #pie
        >
            <span
                class="me-auto text-sm text-muted"
                data-prueba="ajustes-cajas-pie"
            >
                Cambia solo lo de {{ empresa?.nombre_comercial ?? 'la empresa activa' }}. Una caja con fondo propio no cambia.
            </span>
            <template v-if="editable">
                <UButton
                    label="Descartar"
                    color="neutral"
                    variant="ghost"
                    :disabled="sinCambios || enviando"
                    @click="ajustes && rellenar(ajustes)"
                />
                <UButton
                    type="submit"
                    :form="idFormulario"
                    label="Guardar"
                    icon="i-lucide-check"
                    :loading="enviando"
                    :disabled="sinCambios"
                    class="glow-brand"
                    data-prueba="ajustes-cajas-guardar"
                />
            </template>
        </template>
    </ConfiguracionMarco>
</template>
