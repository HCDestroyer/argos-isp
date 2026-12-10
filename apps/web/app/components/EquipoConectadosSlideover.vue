<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Equipos conectados en panel lateral (tablero `Pend1203EquipoAcciones`): se leen a pedido por el
 * TR-069 de SmartOLT, una vez por minuto (`GET …/equipo/hosts`, `servicios.ver_equipo`). Señal: verde
 * buena, ámbar débil.
 */
const props = defineProps<{
    servicioId: number
    codigo: string
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ leidos: [cantidad: number] }>()

const hosts = shallowRef<HostEquipo[] | null>(null)
const problema = ref<Problem | null>(null)
const leyendo = ref(false)
const leidoEn = ref<number | null>(null)
const ahora = ref(Date.now())
let reloj: ReturnType<typeof setInterval> | null = null

const ESPERA_MS = 60_000
const restante = computed(() => (leidoEn.value ? Math.max(0, Math.ceil((leidoEn.value + ESPERA_MS - ahora.value) / 1000)) : 0))

async function leer() {
    leyendo.value = true
    problema.value = null
    const r = await useEquipoGestionado().hosts(props.servicioId)
    leyendo.value = false
    hosts.value = r.ok ? r.data.data : null
    problema.value = r.ok ? null : r.problema
    if (r.ok) {
        leidoEn.value = Date.now()
        emit('leidos', r.data.data.length)
    }
}

watch(abierto, (valor) => {
    if (valor) {
        if (!leidoEn.value || restante.value === 0) {
            void leer()
        }
        reloj = setInterval(() => {
            ahora.value = Date.now()
        }, 1000)
    }
    else if (reloj) {
        clearInterval(reloj)
    }
})
onBeforeUnmount(() => {
    if (reloj) {
        clearInterval(reloj)
    }
})

const porWifi = computed(() => (hosts.value ?? []).filter(h => h.senal_wifi_dbm !== null || /wlan|wifi|802/i.test(h.interfaz ?? '')).length)

function senal(host: HostEquipo): { label: string, color: 'success' | 'warning' | 'neutral', icon: string } {
    if (host.senal_wifi_dbm === null) {
        return { label: 'Cable', color: 'neutral', icon: 'i-lucide-ethernet-port' }
    }
    return { label: `${host.senal_wifi_dbm} dBm`.replace('-', '−'), color: host.senal_wifi_dbm >= -67 ? 'success' : 'warning', icon: 'i-lucide-wifi' }
}

const leidoTexto = computed(() => {
    if (!leidoEn.value) {
        return ''
    }
    const segundos = Math.round((ahora.value - leidoEn.value) / 1000)
    return segundos < 60 ? `leído hace ${segundos} s` : `leído hace ${Math.round(segundos / 60)} min`
})
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :ui="{ content: 'sm:max-w-[27.5rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
    >
        <template #title>
            <ModalTitulo
                texto="Equipos conectados"
                icono="i-lucide-users"
            />
        </template>
        <template #description>
            <span class="ps-13">{{ codigo }}{{ leidoTexto ? ` · ${leidoTexto} por el TR-069 de SmartOLT` : '' }}</span>
        </template>
        <template #body>
            <div
                class="flex flex-col gap-3"
                data-prueba="equipos-conectados"
            >
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                    :reintentar="leer"
                    :reintentando="leyendo"
                />
                <USkeleton
                    v-else-if="!hosts"
                    class="h-40 w-full"
                />
                <template v-else>
                    <p class="text-sm text-muted">
                        {{ formatearEntero(hosts.length) }} equipos · {{ formatearEntero(porWifi) }} por Wi-Fi y {{ formatearEntero(hosts.length - porWifi) }} por cable. Señal: verde buena, ámbar débil.
                    </p>
                    <div
                        v-for="(host, i) in hosts"
                        :key="host.mac ?? i"
                        class="flex items-center gap-3 border-b border-(--ax-borde) py-2.5 last:border-b-0"
                        data-prueba="host"
                    >
                        <div class="flex min-w-0 flex-1 flex-col">
                            <span class="truncate font-semibold text-highlighted">{{ host.nombre ?? 'Sin nombre' }}</span>
                            <span class="truncate font-mono text-xs text-muted">{{ [host.ip, host.mac].filter(Boolean).join(' · ') }}</span>
                            <span
                                v-if="host.interfaz"
                                class="text-xs text-muted"
                            >{{ host.interfaz }}</span>
                        </div>
                        <UBadge
                            :label="senal(host).label"
                            :icon="senal(host).icon"
                            :color="senal(host).color"
                            variant="soft"
                        />
                    </div>
                    <p
                        v-if="!hosts.length"
                        class="text-sm text-muted"
                    >
                        La ONU no reporta equipos conectados.
                    </p>
                </template>
            </div>
        </template>
        <template #footer>
            <span class="text-sm text-muted">{{ restante ? `Se puede leer otra vez en ${restante} s` : 'Se lee a pedido, una vez por minuto' }}</span>
            <UButton
                label="Leer otra vez"
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="outline"
                :disabled="restante > 0"
                :loading="leyendo"
                @click="leer"
            />
        </template>
    </USlideover>
</template>
