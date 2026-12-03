<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * Configuración · empresa (A5): contacto, horario e instrucciones de pago. Salen en el aviso de
 * cobro (`{{empresa.*}}`), en el portal y en las notificaciones. Sin `empresa.editar` se ve en
 * modo lectura. `version: 0` = nunca se guardó (valores por defecto). Guardar y descartar van en
 * la isla dinámica (PM, 3 dic 2026).
 */
definePageMeta({ permiso: 'empresa.ver' })

useHead({ title: 'Contacto y pagos · ArgosIsp' })

const { puede } = usePermisos()

const empresa = shallowRef<Empresa | null>(null)
const cargando = ref(false)
const problema = ref<Problem | null>(null)

const formulario = useTemplateRef('formulario')
const idFormulario = useId()
const estado = reactive<EntradaEmpresa>({
    nombre: '', nit: '', direccion: '', telefono: '', telefono_alterno: '', whatsapp: '', correo: '', horario: '', instrucciones_pago: '',
})
const enviando = ref(false)
const problemaGuardar = ref<Problem | null>(null)

const editable = computed(() => puede('empresa.editar'))
const conflicto = computed(() => problemaGuardar.value?.status === 409)

function rellenar(datos: Empresa) {
    empresa.value = datos
    Object.assign(estado, entradaDesdeEmpresa(datos))
    formulario.value?.clear()
}

async function cargar() {
    cargando.value = true
    const resultado = await useEmpresa().ver()
    cargando.value = false
    problema.value = resultado.ok ? null : resultado.problema
    if (resultado.ok) {
        problemaGuardar.value = null
        rellenar(resultado.data)
    }
}

async function enviar(datos: SalidaEmpresa): Promise<Problem | null> {
    if (!empresa.value) {
        return null
    }
    enviando.value = true
    problemaGuardar.value = null
    const resultado = await useEmpresa().editar({ ...datos, version: empresa.value.version })
    enviando.value = false
    if (!resultado.ok) {
        problemaGuardar.value = resultado.problema
        if (resultado.problema.status === 422) {
            formulario.value?.setErrors(erroresDeFormulario(resultado.problema))
        }
        return resultado.problema
    }
    rellenar(resultado.data)
    return null
}

/** Isla dinámica: cambios sin guardar, Guardar y Descartar (Enter en un campo también guarda). */
const cambios = useCambiosFormulario<SalidaEmpresa>({
    formulario: () => formulario.value,
    cantidad: () => (editable.value && empresa.value ? contarCambios(estado, entradaDesdeEmpresa(empresa.value)) : 0),
    enviar,
    descartar: () => empresa.value && rellenar(empresa.value),
    vigilar: () => estado,
})

function guardar(_evento: FormSubmitEvent<SalidaEmpresa>) {
    void cambios.guardar()
}

onMounted(cargar)
</script>

<template>
    <ConfiguracionMarco
        id="empresa"
    >
        <div class="flex w-full max-w-4xl flex-col gap-4">
            <ProblemaAlerta
                v-if="problema"
                :problema="problema"
                :reintentar="cargar"
                :reintentando="cargando"
            />
            <div
                v-else-if="!empresa"
                class="flex flex-col gap-3"
            >
                <USkeleton class="h-10" />
                <USkeleton class="h-40" />
            </div>
            <template v-else>
                <UAlert
                    v-if="empresa.version === 0"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-info"
                    title="Aún no se ha guardado"
                    description="Se muestran los valores por defecto. Complétalos para que el aviso de cobro y el portal muestren tus datos de contacto."
                />
                <UForm
                    :id="idFormulario"
                    ref="formulario"
                    :schema="esquemaEmpresa"
                    :state="estado"
                    :disabled="!editable"
                    class="flex flex-col gap-6"
                    @submit="guardar"
                >
                    <ConfiguracionBloque
                        titulo="Lo que ve el cliente en avisos y portal"
                        icono="i-lucide-contact"
                    >
                        <div class="grid gap-4 py-2 sm:grid-cols-2">
                            <UFormField
                                label="Nombre comercial"
                                name="nombre"
                                required
                                class="sm:col-span-2"
                            >
                                <UInput
                                    v-model="estado.nombre"
                                    class="w-full"
                                />
                            </UFormField>
                            <UFormField
                                label="NIT"
                                name="nit"
                            >
                                <UInput
                                    v-model="estado.nit"
                                    placeholder="1234567-8"
                                    class="w-full"
                                />
                            </UFormField>
                            <UFormField
                                label="Correo"
                                name="correo"
                            >
                                <UInput
                                    v-model="estado.correo"
                                    type="email"
                                    placeholder="cobros@tuempresa.com.gt"
                                    class="w-full"
                                />
                            </UFormField>
                            <UFormField
                                label="Dirección"
                                name="direccion"
                                class="sm:col-span-2"
                            >
                                <UInput
                                    v-model="estado.direccion"
                                    class="w-full"
                                />
                            </UFormField>
                        </div>
                    </ConfiguracionBloque>

                    <ConfiguracionBloque
                        titulo="Atención al cliente"
                        icono="i-lucide-headset"
                    >
                        <div class="grid gap-4 py-2 sm:grid-cols-3">
                            <UFormField
                                label="Teléfono"
                                name="telefono"
                            >
                                <UInput
                                    v-model="estado.telefono"
                                    inputmode="tel"
                                    placeholder="7765-4321"
                                    class="w-full"
                                />
                            </UFormField>
                            <UFormField
                                label="Teléfono alterno"
                                name="telefono_alterno"
                            >
                                <UInput
                                    v-model="estado.telefono_alterno"
                                    inputmode="tel"
                                    class="w-full"
                                />
                            </UFormField>
                            <UFormField
                                label="WhatsApp"
                                name="whatsapp"
                            >
                                <UInput
                                    v-model="estado.whatsapp"
                                    inputmode="tel"
                                    placeholder="5555-1234"
                                    class="w-full"
                                />
                            </UFormField>
                            <UFormField
                                label="Horario"
                                name="horario"
                                class="sm:col-span-3"
                            >
                                <UInput
                                    v-model="estado.horario"
                                    placeholder="Lunes a viernes de 8:00 a 17:00, sábado de 8:00 a 12:00"
                                    class="w-full"
                                />
                            </UFormField>
                        </div>
                    </ConfiguracionBloque>

                    <ConfiguracionBloque
                        titulo="Instrucciones de pago"
                        icono="i-lucide-wallet"
                        descripcion="Acompañan las cuentas para depósito en el aviso de cobro y en el portal."
                    >
                        <UFormField
                            name="instrucciones_pago"
                            :help="`${(estado.instrucciones_pago ?? '').length} / 1000`"
                        >
                            <UTextarea
                                v-model="estado.instrucciones_pago"
                                :rows="4"
                                autoresize
                                placeholder="Deposita a nombre de… y envía la boleta por WhatsApp con tu número de cliente."
                                class="w-full"
                            />
                        </UFormField>
                    </ConfiguracionBloque>

                    <UAlert
                        v-if="conflicto"
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-git-compare"
                        title="Alguien más guardó estos datos"
                        description="Recarga para ver la versión actual; tus cambios sin guardar se perderán."
                        :actions="[{ label: 'Recargar', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', onClick: cargar }]"
                        data-prueba="conflicto-version"
                    />
                    <ProblemaAlerta
                        v-else-if="problemaGuardar && problemaGuardar.status !== 422"
                        :problema="problemaGuardar"
                    />
                    <p class="text-sm text-muted">
                        {{ editable ? `Versión ${empresa.version} · Sale en el aviso de cobro, el portal y las notificaciones.` : 'Solo lectura: editar requiere el permiso empresa.editar.' }}
                    </p>
                </UForm>
            </template>
        </div>
    </ConfiguracionMarco>
</template>
