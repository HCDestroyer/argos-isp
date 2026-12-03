<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «Omitidos siempre» de una cuenta de SmartOLT (tablero PlanSmartoltImportarEntrada, «Omitidos
 * siempre (2) · volver a sugerir»): lo que alguien pidió no volver a sugerir, quién y cuándo, con
 * «Volver a sugerir» en cada fila (acción corta, sin confirmar: se puede omitir otra vez).
 */
const props = defineProps<{ instanciaId: number }>()
const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ cambio: [tipo: OmitidoSmartOlt['tipo'], smartoltId: string] }>()

const toast = useToast()
const api = useSmartoltTraida()
const omitidos = shallowRef<OmitidoSmartOlt[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const quitando = ref<string | null>(null)

async function cargar() {
    cargando.value = true
    const r = await api.listarOmitidos(props.instanciaId)
    cargando.value = false
    omitidos.value = r.ok ? r.data : null
    problema.value = r.ok ? null : r.problema
}

watch(abierto, (v) => {
    if (v) {
        void cargar()
    }
})

const NOMBRE_TIPO: Record<OmitidoSmartOlt['tipo'], string> = { olt: 'OLT', puerto_pon: 'Puerto PON', vlan: 'VLAN', zona: 'Zona', plan: 'Velocidad' }

async function volverASugerir(o: OmitidoSmartOlt) {
    quitando.value = `${o.tipo}:${o.smartolt_id}`
    const r = await api.volverASugerir(props.instanciaId, o.tipo, o.smartolt_id)
    quitando.value = null
    if (!r.ok) {
        toast.add({ title: r.problema.title, description: r.problema.detail, icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    toast.add({ title: `${o.nombre ?? o.smartolt_id} vuelve a sugerirse`, icon: 'i-lucide-eye', color: 'success' })
    await cargar()
    emit('cambio', o.tipo, o.smartolt_id)
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        title="Omitidos siempre"
        description="No se vuelven a sugerir al traer de SmartOLT. «Volver a sugerir» los devuelve a la próxima traída."
    >
        <template #body>
            <ProblemaAlerta
                v-if="problema"
                :problema="problema"
                :reintentar="cargar"
                :reintentando="cargando"
            />
            <USkeleton
                v-else-if="!omitidos"
                class="h-24 w-full"
            />
            <p
                v-else-if="!omitidos.length"
                class="py-6 text-center text-sm text-muted"
            >
                No hay nada omitido siempre en esta cuenta.
            </p>
            <ul
                v-else
                class="flex flex-col divide-y divide-(--ax-borde)"
                data-prueba="omitidos-lista"
            >
                <li
                    v-for="o in omitidos"
                    :key="`${o.tipo}:${o.smartolt_id}`"
                    class="flex items-center gap-3 py-2.5"
                >
                    <UIcon
                        :name="ICONO_TIPO[o.tipo]"
                        class="size-4 shrink-0 text-muted"
                    />
                    <span class="flex min-w-0 flex-1 flex-col">
                        <span class="truncate font-semibold text-highlighted">{{ o.nombre ?? o.smartolt_id }}</span>
                        <span class="text-xs text-muted">{{ NOMBRE_TIPO[o.tipo] }} · {{ cuandoFue(o.omitido_en) }}{{ o.omitido_por ? ` por ${o.omitido_por}` : '' }}</span>
                    </span>
                    <UButton
                        label="Volver a sugerir"
                        icon="i-lucide-eye"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :loading="quitando === `${o.tipo}:${o.smartolt_id}`"
                        @click="volverASugerir(o)"
                    />
                </li>
            </ul>
        </template>
    </UModal>
</template>
