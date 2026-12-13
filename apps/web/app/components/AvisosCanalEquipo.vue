<script setup lang="ts">
/**
 * Avisos › Canales › Alertas al equipo (tablero `Avisos`, estado `c: eq`): no van a los clientes.
 * Alertas por Telegram al chat del equipo (solo en la global) y el correo de contabilidad para los
 * avisos fiscales. Sus textos están en Avisos y textos › Alertas al equipo.
 */
defineProps<{
    empresaId: number | null
    bloqueado: boolean
}>()

const form = defineModel<FormularioNotificaciones>('form', { required: true })
const emit = defineEmits<{ textos: [] }>()
</script>

<template>
    <section
        class="flex flex-col gap-4 p-4 sm:p-5"
        data-prueba="alertas-equipo"
    >
        <div class="flex flex-wrap items-center gap-3">
            <span class="pastilla-icono pastilla-tono tono-aviso">
                <UIcon
                    name="i-lucide-triangle-alert"
                    class="size-5"
                />
            </span>
            <h2 class="text-base font-semibold text-highlighted">
                Alertas al equipo
            </h2>
            <span class="text-sm text-muted">No van a los clientes: avisan a tu equipo.</span>
        </div>
        <USwitch
            v-if="empresaId === null"
            v-model="form.telegram.alertas_activo"
            color="success"
            :disabled="bloqueado"
            label="Alertas al chat del equipo por Telegram"
            description="Caídas del servidor RADIUS, CoA fallidos, routers sin respuesta… Solo en la configuración global."
        />
        <UFormField
            name="correo.contabilidad"
            label="Correo de contabilidad"
            description="Avisos fiscales: integridad del libro, DTE rechazado, contingencia FEL y notas anuladas. Varios, separados por coma."
            :error="errorListaCorreos(form.correo.contabilidad)"
            class="max-w-xl"
        >
            <UInput
                v-model="form.correo.contabilidad"
                :disabled="bloqueado"
                placeholder="contabilidad@dominio.gt, contador@despacho.gt"
                class="w-full"
                data-prueba="correo-contabilidad"
            />
        </UFormField>
        <p class="text-sm text-muted">
            Los textos de estas alertas están en
            <UButton
                label="Avisos y textos › Alertas al equipo"
                variant="link"
                class="p-0 align-baseline"
                @click="emit('textos')"
            />.
        </p>
    </section>
</template>
