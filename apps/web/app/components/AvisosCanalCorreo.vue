<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Avisos › Canales › Correo (tablero `Avisos`, estado `c: co`): «Enviar correos», servidor SMTP,
 * puerto, cifrado, usuario, contraseña (nunca vuelve: `***`), remitente y nombre visible, y la
 * prueba con el error real del servidor (`notificaciones.probar`). Se guarda con la isla.
 */
const props = defineProps<{
    config: ConfiguracionNotificaciones
    /** Global (`null`) o la empresa elegida en «Configuración de». */
    empresaId: number | null
    bloqueado: boolean
}>()

const form = defineModel<FormularioNotificaciones>('form', { required: true })

const { puede } = usePermisos()
const itemsTls = Object.entries(TLS_CORREO).map(([value, label]) => ({ label, value }))

const destino = ref('')
const probando = ref(false)
const resultado = ref<{ ok: true, prueba: ResultadoPruebaCanal } | { ok: false, problema: Problem }>()

async function probar() {
    probando.value = true
    const r = await useNotificaciones().probar(props.empresaId, { canal: 'correo', destino: destino.value.trim() || null })
    probando.value = false
    resultado.value = r.ok ? { ok: true, prueba: r.data } : { ok: false, problema: r.problema }
}

watch(() => props.empresaId, () => {
    resultado.value = undefined
})
</script>

<template>
    <section
        class="flex flex-col gap-4 p-4 sm:p-5"
        aria-labelledby="titulo-correo"
        data-prueba="canal-correo"
    >
        <div class="flex flex-wrap items-center gap-3">
            <span class="pastilla-icono pastilla-tono tono-marca">
                <UIcon
                    name="i-lucide-mail"
                    class="size-5"
                />
            </span>
            <h2
                id="titulo-correo"
                class="flex-1 text-base font-semibold text-highlighted"
            >
                Correo (SMTP)
            </h2>
            <USwitch
                v-model="form.correo.activo"
                color="success"
                :disabled="bloqueado"
                label="Enviar correos"
                :ui="{ root: 'flex-row-reverse gap-3', label: 'text-muted font-normal' }"
            />
        </div>
        <div class="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <UFormField
                name="correo.host"
                label="Servidor"
            >
                <UInput
                    v-model="form.correo.host"
                    :disabled="bloqueado"
                    placeholder="smtp.dominio.gt"
                    class="w-full"
                />
            </UFormField>
            <UFormField
                name="correo.puerto"
                label="Puerto"
            >
                <UInput
                    v-model="form.correo.puerto"
                    :disabled="bloqueado"
                    inputmode="numeric"
                    placeholder="587"
                    class="w-full"
                />
            </UFormField>
            <UFormField
                name="correo.tls"
                label="Cifrado"
            >
                <USelect
                    v-model="form.correo.tls"
                    :items="itemsTls"
                    :disabled="bloqueado"
                    class="w-full"
                />
            </UFormField>
            <UFormField
                name="correo.usuario"
                label="Usuario"
            >
                <UInput
                    v-model="form.correo.usuario"
                    :disabled="bloqueado"
                    autocomplete="off"
                    class="w-full"
                />
            </UFormField>
            <CampoSecreto
                v-model="form.secretos.password"
                :guardado="config.correo.password"
                etiqueta="Contraseña"
                nombre="correo.password"
                :disabled="bloqueado"
            />
            <UFormField
                name="correo.remitente"
                label="Remitente"
            >
                <UInput
                    v-model="form.correo.remitente"
                    :disabled="bloqueado"
                    type="email"
                    placeholder="no-responder@dominio.gt"
                    class="w-full"
                />
            </UFormField>
            <UFormField
                name="correo.nombre_visible"
                label="Nombre visible"
                help="Lleva el nombre comercial de la empresa"
            >
                <UInput
                    v-model="form.correo.nombre_visible"
                    :disabled="bloqueado"
                    class="w-full"
                />
            </UFormField>
        </div>

        <div
            v-if="puede('notificaciones.probar')"
            class="flex flex-col gap-3 border-t border-default pt-4"
        >
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 class="text-sm font-semibold text-highlighted">
                    Probar
                </h3>
                <span class="text-sm text-muted">Manda un correo de prueba con la configuración guardada (guarda primero si cambiaste algo).</span>
            </div>
            <div class="flex flex-col gap-2 sm:flex-row sm:items-end">
                <UFormField
                    label="Correo de destino de la prueba"
                    class="flex-1"
                >
                    <UInput
                        v-model="destino"
                        type="email"
                        placeholder="correo@destino.gt"
                        class="w-full"
                    />
                </UFormField>
                <UButton
                    label="Enviar prueba"
                    icon="i-lucide-send"
                    color="neutral"
                    variant="outline"
                    :loading="probando"
                    class="justify-center"
                    data-prueba="probar-correo"
                    @click="probar"
                />
            </div>
            <ResultadoPrueba :resultado="resultado" />
        </div>
    </section>
</template>
