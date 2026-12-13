<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * Ajustes › Portal del cliente › Contraseña del portal (A5; tablero PortalCliente, PM 13 dic 2026;
 * antes `/configuracion/portal-contrasena`): la contraseña por defecto con la que entran al portal
 * los clientes de la empresa activa que aún no eligieron la suya. Es de cada empresa. La API nunca
 * la devuelve: se ve si está configurada y desde cuándo, y solo se puede escribir una nueva.
 * Cambiarla requiere `portal.configurar_contrasena_defecto` (solo admin); un 409 relee la versión.
 */
const { puede } = usePermisos()
const toast = useToast()

const defecto = shallowRef<PortalContrasenaDefecto | null>(null)
const cargando = ref(false)
const problema = ref<Problem | null>(null)

const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaContrasenaDefecto>({ contrasena: '', confirmacion: '' })
const visible = ref(false)
const enviando = ref(false)
const problemaGuardar = ref<Problem | null>(null)
/** La API respondió 409: ya se releyó la versión actual y se puede volver a guardar. */
const conflicto = ref(false)

const editable = computed(() => puede('portal.configurar_contrasena_defecto'))

/** Sin empresa activa («Todas»), la API responde 422 `empresa_requerida`: se pide elegir una. */
const problemaVisible = computed<Problem | null>(() => {
    if (problema.value && codigoProblema(problema.value) === 'empresa_requerida') {
        return { ...problema.value, title: 'Elige una empresa', detail: 'La contraseña del portal es de cada empresa: elige una en «Empresa», arriba.' }
    }
    return problema.value
})

/** «Desde el 28 nov 2026 · 16:40. Por seguridad nunca se vuelve a mostrar…» (tablero PortalCliente). */
const textoDesde = computed(() => {
    const d = defecto.value
    if (!d?.configurada) {
        return 'Los clientes sin contraseña propia solo pueden entrar con código. Escribe una para que entren con su número de documento.'
    }
    const desde = d.actualizada_en ? `Desde el ${formatearDiaMesAnio(d.actualizada_en)} · ${formatearHora(d.actualizada_en)}. ` : ''
    return `${desde}Por seguridad nunca se vuelve a mostrar; si la olvidas, escribe una nueva.`
})

function limpiarFormulario() {
    estado.contrasena = ''
    estado.confirmacion = ''
    visible.value = false
    formulario.value?.clear()
}

async function cargar() {
    cargando.value = true
    const resultado = await usePortalContrasena().verDefecto()
    cargando.value = false
    problema.value = resultado.ok ? null : resultado.problema
    defecto.value = resultado.ok ? resultado.data : null
}

async function guardar(evento: FormSubmitEvent<SalidaContrasenaDefecto>) {
    if (!defecto.value) {
        return
    }
    enviando.value = true
    problemaGuardar.value = null
    conflicto.value = false
    const resultado = await usePortalContrasena().configurarDefecto({ contrasena: evento.data.contrasena, version: defecto.value.version })
    enviando.value = false
    if (!resultado.ok) {
        if (resultado.problema.status === 409) {
            // Otra persona la cambió: se relee la versión y lo escrito se conserva para volver a guardar.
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
    const primera = !defecto.value.configurada
    defecto.value = resultado.data
    limpiarFormulario()
    toast.add({
        title: primera ? 'Contraseña del portal configurada' : 'Contraseña del portal cambiada',
        description: 'Los clientes sin contraseña propia entran con ella y el portal les pide cambiarla.',
        icon: 'i-lucide-key-round',
        color: 'success',
    })
}

onMounted(cargar)
</script>

<template>
    <div
        class="flex w-full max-w-3xl flex-col gap-4"
        data-prueba="pestana-contrasena"
    >
        <AjustesEmpresaFila />

        <ProblemaAlerta
            v-if="problemaVisible"
            :problema="problemaVisible"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <div
            v-else-if="!defecto"
            class="flex flex-col gap-3"
        >
            <USkeleton class="h-16" />
            <USkeleton class="h-48" />
        </div>
        <template v-else>
            <div
                class="flex items-center gap-3 rounded-2xl bg-(--ax-panel) p-3.5"
                data-prueba="estado-contrasena-defecto"
                :data-estado="defecto.configurada ? 'configurada' : 'sin-configurar'"
            >
                <span
                    class="pastilla-icono pastilla-tono"
                    :class="defecto.configurada ? 'tono-exito' : 'tono-aviso'"
                >
                    <UIcon
                        :name="defecto.configurada ? 'i-lucide-lock' : 'i-lucide-lock-open'"
                        class="size-4"
                    />
                </span>
                <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="text-sm font-semibold text-highlighted">Contraseña por defecto</span>
                        <UBadge
                            :label="defecto.configurada ? 'Configurada' : 'Sin configurar'"
                            :icon="defecto.configurada ? 'i-lucide-lock' : 'i-lucide-lock-open'"
                            :color="defecto.configurada ? 'success' : 'warning'"
                            variant="subtle"
                            size="sm"
                        />
                    </div>
                    <span class="text-xs text-muted">{{ textoDesde }}</span>
                </div>
            </div>
            <p class="text-sm text-toned">
                Con ella entran al portal, con su número de documento, los clientes que aún no eligieron una contraseña propia.
            </p>

            <UAlert
                color="info"
                variant="subtle"
                icon="i-lucide-shield-check"
                data-prueba="aviso-cambio-obligatorio"
            >
                <template #description>
                    <strong class="font-semibold">El cliente debe cambiarla la primera vez que entre.</strong> El portal no le deja ver su cuenta hasta que elija una propia. Cambiar esta no afecta a quien ya tiene la suya ni cierra sesiones.
                </template>
            </UAlert>

            <UForm
                v-if="editable"
                id="form-contrasena-defecto"
                ref="formulario"
                :schema="esquemaContrasenaDefecto"
                :state="estado"
                class="flex flex-col gap-3 border-t border-(--ax-borde) pt-4"
                @submit="guardar"
            >
                <h3 class="text-mini font-bold tracking-[0.06em] text-muted uppercase">
                    {{ defecto.configurada ? 'Cambiar la contraseña' : 'Configurar la contraseña' }}
                </h3>
                <div class="grid gap-4 sm:grid-cols-2">
                    <!-- La ayuda reserva la línea del error de abajo: al quitarse «No coincide» la fila no
                         salta (el clic en el ojo caía fuera del botón). -->
                    <UFormField
                        label="Contraseña nueva"
                        name="contrasena"
                        help="De 8 a 128 caracteres."
                        required
                    >
                        <UInput
                            v-model="estado.contrasena"
                            :type="visible ? 'text' : 'password'"
                            icon="i-lucide-lock"
                            placeholder="De 8 a 128 caracteres"
                            autocomplete="new-password"
                            class="w-full"
                            data-prueba="contrasena-defecto"
                            :ui="{ trailing: 'pe-1' }"
                        >
                            <template #trailing>
                                <UButton
                                    color="neutral"
                                    variant="link"
                                    size="sm"
                                    :icon="visible ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                                    :aria-label="visible ? 'Ocultar contraseña' : 'Mostrar contraseña'"
                                    :aria-pressed="visible"
                                    @click="visible = !visible"
                                />
                            </template>
                        </UInput>
                    </UFormField>
                    <UFormField
                        label="Confirmar contraseña"
                        name="confirmacion"
                        required
                    >
                        <UInput
                            v-model="estado.confirmacion"
                            :type="visible ? 'text' : 'password'"
                            icon="i-lucide-lock"
                            placeholder="Escríbela otra vez"
                            autocomplete="new-password"
                            class="w-full"
                            data-prueba="confirmacion-defecto"
                        />
                    </UFormField>
                </div>

                <UAlert
                    v-if="conflicto"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-git-compare"
                    title="Alguien más cambió la contraseña mientras escribías"
                    description="Ya se cargó el estado actual. Si igual quieres reemplazarla por la tuya, vuelve a guardar."
                    data-prueba="conflicto-version"
                />
                <ProblemaAlerta
                    v-else-if="problemaGuardar && problemaGuardar.status !== 422"
                    :problema="problemaGuardar"
                />

                <div class="flex flex-wrap items-center gap-2 max-lg:hidden">
                    <UButton
                        type="submit"
                        :label="defecto.configurada ? 'Cambiar contraseña' : 'Guardar contraseña'"
                        icon="i-lucide-check"
                        class="glow-brand"
                        :loading="enviando"
                        data-prueba="guardar-contrasena-defecto"
                    />
                    <UButton
                        label="Limpiar"
                        color="neutral"
                        variant="ghost"
                        :disabled="enviando || (!estado.contrasena && !estado.confirmacion)"
                        @click="limpiarFormulario"
                    />
                </div>
                <!-- Teléfono: la acción fija abajo (tablero PortalClienteMovil). -->
                <PanelBarraAccion
                    estirar
                    class="lg:hidden"
                >
                    <UButton
                        label="Limpiar"
                        color="neutral"
                        variant="ghost"
                        :disabled="enviando || (!estado.contrasena && !estado.confirmacion)"
                        @click="limpiarFormulario"
                    />
                    <UButton
                        type="submit"
                        form="form-contrasena-defecto"
                        :label="defecto.configurada ? 'Cambiar contraseña' : 'Guardar contraseña'"
                        icon="i-lucide-check"
                        :loading="enviando"
                        data-prueba="guardar-contrasena-defecto-movil"
                    />
                </PanelBarraAccion>
            </UForm>
            <p
                v-else
                class="text-sm text-muted"
                data-prueba="solo-lectura"
            >
                Solo lectura: cambiarla requiere el permiso portal.configurar_contrasena_defecto (rol admin).
            </p>
        </template>
    </div>
</template>
