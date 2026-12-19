<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Sección «Comprobante» del pago (vista rápida y ficha; tableros `AdjPago`, `AdjPagoMovil` y
 * `Pagos1216Vista`): miniatura, «Ver» (visor), «Descargar» y «Reemplazar»; sin comprobante,
 * «Agregar comprobante» (solo transferencia, depósito, agente y remesa). Con el pago anulado el
 * archivo se queda y se puede ver, pero no se agrega ni se reemplaza. Sin `pagos.ver_comprobante`
 * se dice que hay uno sin mostrarlo.
 */
const props = withDefaults(defineProps<{
    pago: Pago
    /** Sin tarjeta propia. */
    plana?: boolean
}>(), {
    plana: false,
})

const emit = defineEmits<{ cambiado: [pago: Pago] }>()
const { puede, enlace } = usePermisos()

const comprobante = computed(() => props.pago.comprobante ?? null)
const puedeVer = computed(() => puede('pagos.ver_comprobante'))
const anulado = computed(() => props.pago.estado === 'anulado')
const puedeAgregar = computed(() => !anulado.value && !comprobante.value && aceptaComprobante(props.pago.metodo) && puede('pagos.adjuntar_comprobante'))
const puedeReemplazar = computed(() => !anulado.value && Boolean(comprobante.value) && puede('pagos.reemplazar_comprobante'))

const url = ref<string | null>(null)
const cargando = ref(false)
const problema = ref<Problem | null>(null)
const visorAbierto = ref(false)
const modal = ref<'agregar' | 'reemplazar' | null>(null)
const modalAbierto = computed({
    get: () => modal.value !== null,
    set: (valor: boolean) => {
        if (!valor) {
            modal.value = null
        }
    },
})

function liberar() {
    if (url.value) {
        URL.revokeObjectURL(url.value)
    }
    url.value = null
}

async function cargar() {
    liberar()
    problema.value = null
    const actual = comprobante.value
    if (!actual || !puedeVer.value) {
        return
    }
    cargando.value = true
    const resultado = await usePagos().comprobante(props.pago.id)
    cargando.value = false
    if (comprobante.value?.id !== actual.id) {
        return
    }
    if (resultado.ok) {
        url.value = URL.createObjectURL(resultado.data)
    }
    else {
        problema.value = resultado.problema
    }
}

watch(() => `${props.pago.id}-${comprobante.value?.id ?? 0}`, cargar, { immediate: true })
onBeforeUnmount(liberar)

function descargar() {
    if (!url.value || !comprobante.value) {
        return
    }
    const a = document.createElement('a')
    a.href = url.value
    a.download = comprobante.value.nombre ?? `comprobante-${props.pago.id}`
    a.click()
}

const detalle = computed(() => {
    const actual = comprobante.value
    return actual ? `${etiquetaTipoComprobante(actual.tipo)} · ${formatearTamano(actual.tamano)} · ${textoOrigenComprobante(actual)}` : ''
})

function alTerminar(pago: Pago) {
    const agregado = pago.comprobante?.origen !== 'reemplazo'
    useToast().add(avisoCombinado({
        gravedad: 'exito',
        titulo: agregado ? 'Comprobante agregado' : 'Comprobante reemplazado',
        descripcion: `${pago.comprobante?.nombre ?? 'El archivo'} · ${identidadPago(pago)}${agregado ? '' : ' · el anterior queda en el historial'}`,
        icono: 'i-lucide-paperclip',
        accion: { etiqueta: 'Ver', icono: 'i-lucide-eye', alElegir: () => { visorAbierto.value = true } },
    }))
    emit('cambiado', pago)
}
</script>

<template>
    <section
        :class="plana ? 'flex flex-col gap-3' : 'flex flex-col gap-3 rounded-2xl border border-(--ax-borde) p-4'"
        aria-labelledby="titulo-comprobante-pago"
        data-prueba="pago-comprobante"
        :data-estado="comprobante ? (puedeVer ? 'con' : 'sinpermiso') : 'sin'"
    >
        <header class="flex items-center justify-between gap-2">
            <h3
                id="titulo-comprobante-pago"
                class="flex items-center gap-2 text-sm font-semibold text-highlighted"
            >
                <UIcon
                    name="i-lucide-paperclip"
                    class="size-4"
                />
                Comprobante
            </h3>
            <span class="text-xs text-muted">{{ comprobante ? '1 archivo' : 'sin archivo' }}</span>
        </header>

        <template v-if="comprobante">
            <p
                v-if="!puedeVer"
                class="flex items-center gap-2 rounded-xl bg-(--ax-panel) px-3 py-2 text-sm text-muted"
            >
                <UIcon
                    name="i-lucide-lock"
                    class="size-4 shrink-0"
                />
                Este pago tiene comprobante. Para verlo hace falta el permiso «Ver el comprobante de un pago».
            </p>
            <template v-else>
                <div class="flex min-w-0 items-center gap-3 rounded-2xl border border-(--ax-borde) p-2.5">
                    <span
                        class="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-(--ax-panel)"
                        aria-hidden="true"
                    >
                        <USkeleton
                            v-if="cargando"
                            class="size-full"
                        />
                        <img
                            v-else-if="url && !esPdfComprobante(comprobante.tipo)"
                            :src="url"
                            alt=""
                            class="size-full object-cover"
                        >
                        <UIcon
                            v-else
                            :name="problema ? 'i-lucide-image-off' : 'i-lucide-file-text'"
                            class="size-5 text-muted"
                        />
                    </span>
                    <div class="flex min-w-0 flex-1 flex-col">
                        <span
                            class="truncate text-sm font-semibold text-highlighted"
                            :title="comprobante.nombre ?? undefined"
                        >{{ comprobante.nombre ?? 'comprobante' }}</span>
                        <span class="text-xs text-muted">{{ detalle }}</span>
                        <span
                            v-if="comprobante.origen === 'reemplazo' && comprobante.motivo"
                            class="text-xs text-muted"
                        >Motivo: {{ comprobante.motivo }}</span>
                    </div>
                    <UButton
                        label="Ver"
                        icon="i-lucide-zoom-in"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="rounded-full"
                        :disabled="!url"
                        data-prueba="ver-comprobante-pago"
                        @click="visorAbierto = true"
                    />
                </div>
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                    :reintentar="cargar"
                    :reintentando="cargando"
                />
                <div class="flex flex-wrap items-center gap-3">
                    <UButton
                        label="Descargar"
                        icon="i-lucide-download"
                        color="primary"
                        variant="link"
                        size="sm"
                        class="px-0"
                        :disabled="!url"
                        @click="descargar"
                    />
                    <UButton
                        v-if="puedeReemplazar"
                        label="Reemplazar"
                        icon="i-lucide-refresh-cw"
                        color="primary"
                        variant="link"
                        size="sm"
                        class="px-0"
                        data-prueba="reemplazar-comprobante"
                        @click="modal = 'reemplazar'"
                    />
                </div>
            </template>
            <p
                v-if="anulado"
                class="text-xs text-muted"
            >
                El pago está anulado: su comprobante se queda y se puede ver, pero no se cambia.
            </p>
        </template>

        <template v-else>
            <div
                v-if="pago.comprobante_id"
                class="flex items-center justify-between gap-2 text-sm"
            >
                <span class="text-muted">Boleta aprobada del portal</span>
                <ULink
                    v-if="enlace(`/comprobantes/${pago.comprobante_id}`)"
                    :to="enlace(`/comprobantes/${pago.comprobante_id}`)"
                    class="font-semibold text-primary"
                >Ver boleta</ULink>
            </div>
            <div
                v-else
                class="flex flex-col gap-1"
            >
                <span class="text-sm font-semibold text-highlighted">Este pago no tiene comprobante</span>
                <span class="text-xs text-muted">{{ puedeAgregar ? 'Se puede agregar la foto o el PDF ahora; queda en la bitácora con tu nombre.' : aceptaComprobante(pago.metodo) ? (anulado ? 'El pago está anulado: ya no se le agrega.' : 'Para agregarlo hace falta el permiso «Agregar el comprobante a un pago».') : 'Con este método no se adjunta comprobante.' }}</span>
            </div>
            <UButton
                v-if="puedeAgregar"
                label="Agregar comprobante"
                icon="i-lucide-paperclip"
                class="self-start rounded-full"
                data-prueba="agregar-comprobante"
                @click="modal = 'agregar'"
            />
        </template>

        <ComprobanteVisor
            v-if="comprobante"
            v-model:open="visorAbierto"
            :url="url"
            :nombre="comprobante.nombre ?? 'comprobante'"
            :tipo="comprobante.tipo"
            :detalle="detalle"
        />
        <PagoComprobanteModal
            v-if="modal"
            v-model:open="modalAbierto"
            :pago="pago"
            :modo="modal"
            @hecho="alTerminar"
        />
    </section>
</template>
