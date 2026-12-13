<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Avisos › Canales › Telegram (tablero `Avisos`, estado `c: te`): token del bot (nunca vuelve:
 * `***`), nombre, avisos a clientes, chat del equipo, secreto y ruta del webhook, y la prueba con el
 * error real de la Bot API (`notificaciones.probar`). Se guarda con la isla.
 */
const props = defineProps<{
    config: ConfiguracionNotificaciones
    empresaId: number | null
    bloqueado: boolean
}>()

const form = defineModel<FormularioNotificaciones>('form', { required: true })

const { puede } = usePermisos()
const destino = ref('')
const probando = ref(false)
const resultado = ref<{ ok: true, prueba: ResultadoPruebaCanal } | { ok: false, problema: Problem }>()

async function probar() {
    probando.value = true
    const r = await useNotificaciones().probar(props.empresaId, { canal: 'telegram', destino: destino.value.trim() || null })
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
        aria-labelledby="titulo-telegram"
        data-prueba="canal-telegram"
    >
        <div class="flex items-center gap-3">
            <span class="pastilla-icono pastilla-tono tono-marca">
                <UIcon
                    name="i-lucide-send"
                    class="size-5"
                />
            </span>
            <h2
                id="titulo-telegram"
                class="text-base font-semibold text-highlighted"
            >
                Telegram
            </h2>
        </div>
        <div class="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <CampoSecreto
                v-model="form.secretos.token"
                :guardado="config.telegram.token"
                etiqueta="Token del bot"
                nombre="telegram.token"
                placeholder="123456:ABC…"
                :disabled="bloqueado"
            />
            <UFormField
                name="telegram.bot_nombre"
                label="Nombre del bot"
            >
                <UInput
                    v-model="form.telegram.bot_nombre"
                    :disabled="bloqueado"
                    placeholder="@ArgosNetBot"
                    class="w-full"
                />
            </UFormField>
        </div>
        <USwitch
            v-model="form.telegram.clientes_activo"
            color="success"
            :disabled="bloqueado"
            label="Avisos a clientes"
            description="Los clientes que escribieron al bot reciben sus avisos por Telegram."
        />
        <div class="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
            <UFormField
                name="telegram.chat_equipo"
                label="Chat del equipo"
                help="Grupo de Telegram donde llegan las alertas al equipo"
            >
                <UInput
                    v-model="form.telegram.chat_equipo"
                    :disabled="bloqueado"
                    placeholder="-1001234567890"
                    class="w-full font-mono"
                />
            </UFormField>
            <CampoSecreto
                v-model="form.secretos.webhook_secreto"
                :guardado="config.telegram.webhook_secreto"
                etiqueta="Secreto del webhook"
                nombre="telegram.webhook_secreto"
                :disabled="bloqueado"
            />
            <DatoFicha
                v-if="config.telegram.webhook_ruta"
                etiqueta="Ruta del webhook"
                :valor="config.telegram.webhook_ruta"
                mono
                class="sm:col-span-2"
            />
        </div>

        <div
            v-if="puede('notificaciones.probar')"
            class="flex flex-col gap-3 border-t border-default pt-4"
        >
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 class="text-sm font-semibold text-highlighted">
                    Probar
                </h3>
                <span class="text-sm text-muted">Manda un mensaje de prueba al chat que indiques (por defecto, el del equipo).</span>
            </div>
            <div class="flex flex-col gap-2 sm:flex-row sm:items-end">
                <UFormField
                    label="Chat de destino de la prueba"
                    class="flex-1"
                >
                    <UInput
                        v-model="destino"
                        placeholder="-1001234567890"
                        class="w-full font-mono"
                    />
                </UFormField>
                <UButton
                    label="Enviar prueba"
                    icon="i-lucide-send"
                    color="neutral"
                    variant="outline"
                    :loading="probando"
                    class="justify-center"
                    data-prueba="probar-telegram"
                    @click="probar"
                />
            </div>
            <ResultadoPrueba :resultado="resultado" />
        </div>
    </section>
</template>
