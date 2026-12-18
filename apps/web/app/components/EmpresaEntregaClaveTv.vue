<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * La entrega de la clave de TV de la empresa, de solo lectura en Ajustes › Empresas (pregunta 1 del
 * PM, tablero `TvNodo`): se cambia en Ajustes › Integraciones › Nodo › Entrega de la clave.
 */
const props = defineProps<{
    empresaId: number
}>()

const { puede } = usePermisos()
const { enlace } = usePermisos()
const ajustes = shallowRef<AjustesIptvEmpresa | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

async function cargar() {
    if (!puede('empresas.ver')) {
        return
    }
    cargando.value = true
    const r = await useEmpresas().iptv(props.empresaId)
    cargando.value = false
    ajustes.value = r.ok ? r.data : null
    problema.value = r.ok ? null : r.problema
}
onMounted(cargar)
watch(() => props.empresaId, cargar)
</script>

<template>
    <div
        v-if="puede('empresas.ver')"
        class="flex flex-wrap items-center gap-3 rounded-xl border border-default p-3"
        data-prueba="empresa-entrega-tv"
    >
        <UIcon
            name="i-lucide-tv"
            class="size-4 text-muted"
        />
        <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-highlighted">
                Entrega de la clave de TV
            </p>
            <ProblemaAlerta
                v-if="problema"
                :problema="problema"
                :reintentar="cargar"
                :reintentando="cargando"
            />
            <USkeleton
                v-else-if="!ajustes"
                class="h-4 w-48"
            />
            <p
                v-else
                class="text-sm text-muted"
            >
                {{ ENTREGAS_CLAVE_TV[ajustes.entrega_credenciales].etiqueta }} · {{ ENTREGAS_CLAVE_TV[ajustes.entrega_credenciales].texto }}
            </p>
        </div>
        <UButton
            v-if="enlace('/configuracion/integraciones/nodo')"
            label="Cambiar en Nodo"
            icon="i-lucide-arrow-right"
            trailing
            variant="link"
            size="sm"
            :to="enlace('/configuracion/integraciones/nodo?pestana=entrega')"
            data-prueba="empresa-entrega-tv-enlace"
        />
    </div>
</template>
