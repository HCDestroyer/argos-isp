<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { Problem, Schema } from '@argosisp/contracts'

/**
 * Vista rápida del pago al lado de la lista (tablero `Pagos1216Vista`, recomendación 1 del PM):
 * estado, método, caja y turno, quién cobró; las facturas que cubre y el saldo a favor que dejó; el
 * comprobante y la factura electrónica. Pie: «Abrir el pago», «Reimprimir recibo» y «⋯». No le
 * quita espacio a la lista (sin velo); se cierra con Esc o la ×.
 */
const props = defineProps<{
    pagoId: number | null
    /** Items del «⋯» del pie (el mismo menú de la fila). */
    menu?: DropdownMenuItem[][]
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ cambiado: [pago: Pago] }>()

const { puede } = usePermisos()
const { reimprimir, reimprimiendo } = useReimpresionPago()

const pago = shallowRef<PagoDetalle | null>(null)
const cargando = ref(false)
const problema = ref<Problem | null>(null)
const etiquetas = ref<Record<number, string>>({})
const estadosFactura = ref<Record<number, Schema<'Factura'>['estado']>>({})

async function cargarFacturas(actual: PagoDetalle) {
    if (!puede('facturas.ver')) {
        return
    }
    const ids = [...new Set(actual.aplicaciones.map(a => a.factura_id))].slice(0, 12)
    const leidas = await Promise.all(ids.map(id => useFacturas().ver(id)))
    const nuevas: Record<number, string> = {}
    const estados: Record<number, Schema<'Factura'>['estado']> = {}
    for (const leida of leidas) {
        if (leida.ok) {
            const periodo = leida.data.periodo ? etiquetaPeriodo(leida.data.periodo) : ''
            nuevas[leida.data.id] = [periodo ? `${periodo.charAt(0).toUpperCase()}${periodo.slice(1)}` : null, numeroFactura(leida.data)].filter(Boolean).join(' · ')
            estados[leida.data.id] = leida.data.estado
        }
    }
    etiquetas.value = nuevas
    estadosFactura.value = estados
}

async function cargar(silencioso = false) {
    const id = props.pagoId
    if (!id) {
        pago.value = null
        return
    }
    if (!silencioso) {
        cargando.value = true
    }
    problema.value = null
    const resultado = await usePagos().ver(id)
    if (props.pagoId !== id) {
        return
    }
    cargando.value = false
    if (!resultado.ok) {
        pago.value = null
        problema.value = resultado.problema
        return
    }
    pago.value = resultado.data
    if (!silencioso) {
        void cargarFacturas(resultado.data)
    }
}

watch(() => [props.pagoId, abierto.value] as const, ([id, visible]) => {
    if (id && visible) {
        void cargar()
    }
}, { immediate: true })

function alCambiar(cambiado: Pago) {
    void cargar(true)
    emit('cambiado', cambiado)
}

const titulo = computed(() => (pago.value ? `${identidadPago(pago.value)} · ${formatearQuetzales(pago.value.monto)}` : 'Pago'))
const subtitulo = computed(() => (pago.value ? [pago.value.cliente_nombre, pago.value.cliente_codigo].filter(Boolean).join(' · ') : undefined))
const saldoFavor = computed(() => (pago.value ? saldoAFavorPago(pago.value) : null))
const facturas = computed(() => (pago.value ? [...new Map(pago.value.aplicaciones.map(a => [a.factura_id, a])).values()] : []))
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :title="titulo"
        :description="subtitulo ?? 'Vista rápida del pago'"
        :overlay="false"
        :modal="false"
        inset
        :ui="{
            content: 'max-w-md rounded-isla bg-(--ax-tarjeta) ring ring-(--ax-borde) shadow-(--ax-sombra-flotante) sm:max-w-[27.5rem] lg:top-[4.5rem] lg:max-h-[calc(100%-5.5rem)]',
            header: 'items-center gap-3 border-b border-(--ax-borde) px-5 py-4',
            wrapper: 'min-w-0 flex-1',
            title: 'min-w-0',
            description: 'sr-only',
            body: 'flex flex-col gap-3 px-5 py-4',
            footer: 'items-center justify-between gap-2 border-t border-(--ax-borde) px-5 py-3',
        }"
        data-prueba="vista-pago"
    >
        <template #title>
            <span class="flex min-w-0 items-center gap-3">
                <span
                    class="pastilla-icono size-11 shrink-0 bg-success/10 text-success"
                    aria-hidden="true"
                >
                    <UIcon
                        :name="pago ? ICONOS_METODO[pago.metodo] : 'i-lucide-banknote'"
                        class="size-5"
                    />
                </span>
                <span class="flex min-w-0 flex-col">
                    <span class="truncate text-lg font-bold text-highlighted">{{ titulo }}</span>
                    <span
                        v-if="subtitulo"
                        class="truncate text-meta font-normal text-muted"
                    >{{ subtitulo }}</span>
                </span>
            </span>
        </template>
        <template #body>
            <div
                v-if="cargando"
                class="flex flex-col gap-3"
            >
                <USkeleton class="h-24 w-full" />
                <USkeleton class="h-32 w-full" />
                <USkeleton class="h-24 w-full" />
            </div>
            <ProblemaAlerta
                v-else-if="problema"
                :problema="problema"
                :reintentar="() => cargar()"
                :reintentando="cargando"
            />
            <template v-else-if="pago">
                <dl class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) px-3 py-2.5 text-sm">
                    <div class="flex items-baseline justify-between gap-3">
                        <dt class="text-muted">
                            Estado
                        </dt>
                        <dd>
                            <EstadoPagoBadge
                                :estado="pago.estado"
                                size="sm"
                            />
                        </dd>
                    </div>
                    <div class="flex items-baseline justify-between gap-3">
                        <dt class="text-muted">
                            Método
                        </dt>
                        <dd class="text-end font-semibold text-highlighted">
                            {{ [ETIQUETAS_METODO[pago.metodo], referenciaPago(pago)].filter(Boolean).join(' · ') }}
                        </dd>
                    </div>
                    <div class="flex items-baseline justify-between gap-3">
                        <dt class="text-muted">
                            {{ pago.caja_id ? 'Caja' : 'Origen' }}
                        </dt>
                        <dd class="text-end font-semibold text-highlighted">
                            {{ [cajaOCajero(pago).linea, pago.turno_id ? `turno #${pago.turno_id}` : null].filter(Boolean).join(' · ') }}
                        </dd>
                    </div>
                    <div class="flex items-baseline justify-between gap-3">
                        <dt class="text-muted">
                            Cobró
                        </dt>
                        <dd class="text-end font-semibold text-highlighted">
                            {{ [pago.cajero_nombre ?? 'Sistema', formatearFechaHora(pago.created_at)].join(' · ') }}
                        </dd>
                    </div>
                    <div
                        v-if="pago.estado === 'anulado'"
                        class="flex items-baseline justify-between gap-3"
                    >
                        <dt class="text-muted">
                            Anulado
                        </dt>
                        <dd class="text-end font-semibold text-highlighted">
                            {{ [pago.anulado_en ? formatearFechaHora(pago.anulado_en) : null, pago.motivo_anulacion].filter(Boolean).join(' · ') }}
                        </dd>
                    </div>
                </dl>

                <section
                    class="flex flex-col gap-2 rounded-2xl border border-(--ax-borde) p-4"
                    aria-labelledby="titulo-facturas-pago"
                    data-prueba="pago-facturas"
                >
                    <header class="flex items-center justify-between gap-2">
                        <h3
                            id="titulo-facturas-pago"
                            class="flex items-center gap-2 text-sm font-semibold text-highlighted"
                        >
                            <UIcon
                                name="i-lucide-receipt-text"
                                class="size-4"
                            />
                            Facturas que cubre
                        </h3>
                        <span class="text-xs text-muted">{{ facturas.length }} {{ facturas.length === 1 ? 'factura' : 'facturas' }}</span>
                    </header>
                    <ul class="flex flex-col divide-y divide-(--ax-borde) text-sm">
                        <li
                            v-for="aplicacion in facturas"
                            :key="aplicacion.factura_id"
                            class="flex items-center justify-between gap-3 py-2"
                        >
                            <span class="min-w-0 truncate font-semibold text-highlighted">{{ etiquetas[aplicacion.factura_id] ?? `Factura #${aplicacion.factura_id}` }}</span>
                            <span class="flex shrink-0 items-center gap-2">
                                <span class="font-semibold tabular-nums">{{ formatearQuetzales(aplicacion.monto) }}</span>
                                <EstadoFacturaBadge
                                    v-if="estadosFactura[aplicacion.factura_id]"
                                    :estado="estadosFactura[aplicacion.factura_id]!"
                                    size="sm"
                                />
                            </span>
                        </li>
                        <li class="flex items-center justify-between gap-3 py-2 font-semibold">
                            <span>Saldo a favor que dejó</span>
                            <span class="tabular-nums">{{ formatearQuetzales(saldoFavor ?? '0') }}</span>
                        </li>
                    </ul>
                </section>

                <PagoComprobanteSeccion
                    :pago="pago"
                    @cambiado="alCambiar"
                />
                <PagoFelSeccion
                    :pago="pago"
                    :etiquetas="etiquetas"
                    @recargar="cargar(true)"
                />
            </template>
        </template>
        <template #footer>
            <UButton
                v-if="pagoId && puede('pagos.ver')"
                :to="`/pagos/${pagoId}`"
                label="Abrir el pago"
                icon="i-lucide-external-link"
                color="primary"
                variant="link"
                class="px-0"
                data-prueba="abrir-pago"
            />
            <div class="flex items-center gap-2">
                <UButton
                    v-if="pago"
                    label="Reimprimir recibo"
                    :icon="ICONOS.imprimir"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    :loading="reimprimiendo"
                    data-prueba="reimprimir-recibo"
                    @click="reimprimir(pago)"
                />
                <UDropdownMenu
                    v-if="menu?.length"
                    :items="menu"
                    :content="{ align: 'end' }"
                >
                    <UButton
                        icon="i-lucide-ellipsis"
                        color="neutral"
                        variant="outline"
                        class="rounded-full"
                        aria-label="Más acciones del pago"
                    />
                </UDropdownMenu>
            </div>
        </template>
    </USlideover>
</template>
