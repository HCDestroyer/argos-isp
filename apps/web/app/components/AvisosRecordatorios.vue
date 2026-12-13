<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Avisos › Recordatorios (tablero `Avisos`, estado `t: rec`): los tres recordatorios de pago con
 * cuándo, la hora de Guatemala y si están activos; «Editar» abre la ventana corta de 3 campos. Su
 * texto es el aviso «Recordatorio de pago n» de Avisos y textos.
 */
const emit = defineEmits<{ textos: [] }>()

const toast = useToast()
const { puede } = usePermisos()
const editable = computed(() => puede('notificaciones.editar'))
const recordatorios = shallowRef<RecordatorioPago[]>([])
const cargando = ref(false)
const problema = ref<Problem | null>(null)
const recordatorio = shallowRef<RecordatorioPago | null>(null)
const abierto = ref(false)

async function cargar() {
    cargando.value = true
    const resultado = await useRecordatoriosPago().listar()
    cargando.value = false
    recordatorios.value = resultado.ok ? [...resultado.data].sort((a, b) => a.orden - b.orden) : []
    problema.value = resultado.ok ? null : resultado.problema
}

onMounted(cargar)

function editar(r: RecordatorioPago) {
    recordatorio.value = r
    abierto.value = true
}

function alGuardar(r: RecordatorioPago) {
    recordatorios.value = recordatorios.value.map(x => (x.id === r.id ? r : x))
    toast.add({ title: `Recordatorio ${r.orden} guardado`, description: `${diasRecordatorio(r.dias)} · ${r.hora.slice(0, 5)} h`, color: 'success', icon: 'i-lucide-circle-check' })
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col"
        data-prueba="recordatorios"
    >
        <p class="px-4 py-3 text-sm text-muted sm:px-5">
            Hasta tres recordatorios por factura sin pagar, por el canal preferido de cada cliente. Su texto es el aviso «Recordatorio de pago n» de
            <UButton
                label="Avisos y textos"
                variant="link"
                class="p-0 align-baseline"
                @click="emit('textos')"
            />.
        </p>
        <div
            v-if="problema"
            class="px-4 pb-4 sm:px-5"
        >
            <ProblemaAlerta
                :problema="problema"
                :reintentar="cargar"
                :reintentando="cargando"
            />
        </div>
        <template v-else>
            <div
                class="hidden grid-cols-[9rem_minmax(0,1fr)_11rem_7rem_6rem] gap-3 border-y border-default bg-elevated/50 px-4 py-2.5 text-xs font-semibold tracking-wide text-muted uppercase sm:grid sm:px-5"
                aria-hidden="true"
            >
                <span>Recordatorio</span>
                <span>Cuándo</span>
                <span>Hora</span>
                <span>Estado</span>
                <span />
            </div>
            <div
                v-if="cargando && !recordatorios.length"
                class="flex flex-col gap-2 p-4"
            >
                <USkeleton
                    v-for="n in 3"
                    :key="n"
                    class="h-10 w-full"
                />
            </div>
            <div
                v-for="r in recordatorios"
                :key="r.id"
                class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-default px-4 py-3.5 text-sm sm:grid-cols-[9rem_minmax(0,1fr)_11rem_7rem_6rem] sm:px-5"
                :data-recordatorio="r.orden"
            >
                <span class="font-semibold text-highlighted">Recordatorio {{ r.orden }}</span>
                <span class="col-start-1 sm:col-start-auto">{{ diasRecordatorio(r.dias) }}</span>
                <span class="col-start-1 text-muted sm:col-start-auto">a las {{ r.hora.slice(0, 5) }} h (Guatemala)</span>
                <div class="col-start-1 sm:col-start-auto">
                    <UBadge
                        :label="r.activo ? 'Activo' : 'Apagado'"
                        :icon="r.activo ? 'i-lucide-check' : 'i-lucide-ban'"
                        :color="r.activo ? 'success' : 'neutral'"
                        variant="subtle"
                    />
                </div>
                <UButton
                    v-if="editable"
                    label="Editar"
                    icon="i-lucide-pencil"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    class="col-start-2 row-span-4 row-start-1 justify-self-end sm:col-start-auto sm:row-span-1 sm:row-start-auto"
                    :aria-label="`Editar el recordatorio ${r.orden}`"
                    :data-prueba="`editar-recordatorio-${r.orden}`"
                    @click="editar(r)"
                />
            </div>
        </template>

        <RecordatorioPagoModal
            v-if="recordatorio && editable"
            v-model:open="abierto"
            :recordatorio="recordatorio"
            @guardado="alGuardar"
        />
    </div>
</template>
