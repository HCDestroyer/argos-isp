<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { TableColumn } from '@nuxt/ui'
import Decimal from 'decimal.js'

/**
 * Fiscal › «Por certificar» (C3 de la certificación opcional al cobrar; tableros `CertCajaPendientes`
 * y `CertCajaPendientesMovil`, aprobados por el PM el 16 dic 2026; `GET /fel/pendientes`): lo
 * cobrado sin certificar con su antigüedad (0–7, 8–15, 16–30, más de 30 días), por caja, por cajero
 * o por factura con selección, «Certificar» por caja o lo elegido (`POST /fel/lotes`, nivel 1) y el
 * cuadre con 2.1.11 (solo aquí aparece el número de cuenta). Si no se pudo leer, el error con
 * «Reintentar» y ninguna cifra.
 */
const emit = defineEmits<{ cantidad: [cantidad: number | null] }>()

const { puede, enlace } = usePermisos()
const toast = useToast()

type Agrupar = 'caja' | 'cajero' | 'factura'
const agrupar = ref<Agrupar>('caja')
const datos = shallowRef<PendientesCertificar | null>(null)
const facturas = shallowRef<NonNullable<PendientesCertificar['facturas']>>([])
const cargando = ref(false)
const problema = ref<Problem | null>(null)
const elegidas = ref<number[]>([])
const puedeCertificar = computed(() => puede('fel.certificar'))

const TRAMOS: { tramo: '0_7' | '8_15' | '16_30' | 'mas_30', etiqueta: string, clase: string }[] = [
    { tramo: '0_7', etiqueta: '0 a 7 días', clase: 'bg-orange-300' },
    { tramo: '8_15', etiqueta: '8 a 15', clase: 'bg-orange-400' },
    { tramo: '16_30', etiqueta: '16 a 30', clase: 'bg-orange-600' },
    { tramo: 'mas_30', etiqueta: 'más de 30', clase: 'bg-orange-900' },
]

const MOTIVOS: Record<string, string> = { no_la_pidio: 'No la pidió', certificar_luego: 'La certifico luego', falta_nit: 'Falta el NIT' }

async function cargar() {
    cargando.value = true
    problema.value = null
    const resultado = await useDte().pendientes({ agrupar: agrupar.value, ...(agrupar.value === 'factura' ? { limit: 500 } : {}) })
    cargando.value = false
    if (!resultado.ok) {
        datos.value = null
        problema.value = resultado.problema
        emit('cantidad', null)
        return
    }
    datos.value = resultado.data
    facturas.value = resultado.data.facturas ?? []
    elegidas.value = elegidas.value.filter(id => facturas.value.some(f => f.factura_id === id))
    emit('cantidad', resultado.data.resumen.cantidad)
}

watch(agrupar, () => void cargar())
onMounted(() => void cargar())

const resumen = computed(() => datos.value?.resumen ?? null)
const dias = (fecha: string | null) => (fecha ? Math.max(0, Math.round((Date.parse(`${hoyGuatemala()}T00:00:00Z`) - Date.parse(`${fechaGuatemala(fecha)}T00:00:00Z`)) / 86_400_000)) : null)
const diasMasVieja = computed(() => dias(resumen.value?.mas_antigua ?? null))
const totalTramos = computed(() => (resumen.value ? resumen.value.tramos.reduce((suma, t) => suma.plus(t.total), new Decimal(0)) : new Decimal(0)))
function anchoTramo(total: string): string {
    return totalTramos.value.isZero() ? '0%' : `${new Decimal(total).div(totalTramos.value).times(100).toFixed(2)}%`
}
function tramoDe(tramos: { tramo: string, cantidad: number }[], tramo: string): string {
    const cantidad = tramos.find(t => t.tramo === tramo)?.cantidad ?? 0
    return cantidad ? String(cantidad) : '—'
}
const cuadra = computed(() => (datos.value ? new Decimal(datos.value.cuadre.diferencia).isZero() : null))

/* Certificar: por caja (sus facturas) o las elegidas, con `POST /fel/lotes` (nivel 1). */
const lote = ref<{ ids: number[], titulo: string } | null>(null)
const loteAbierto = computed({
    get: () => lote.value !== null,
    set: (valor: boolean) => {
        if (!valor) {
            lote.value = null
        }
    },
})

async function certificarCaja(cajaId: number | null, nombre: string) {
    const resultado = await useDte().pendientes({ agrupar: 'factura', limit: 500 })
    if (!resultado.ok) {
        toast.add(avisoCombinado({ gravedad: 'error', titulo: 'No se pudieron leer las facturas', descripcion: resultado.problema.detail ?? resultado.problema.title, icono: 'i-lucide-circle-alert' }))
        return
    }
    const ids = (resultado.data.facturas ?? []).filter(f => f.caja_id === cajaId).map(f => f.factura_id)
    lote.value = { ids, titulo: `¿Certificar las ${ids.length} facturas de ${nombre}?` }
}

function certificarElegidas() {
    lote.value = { ids: [...elegidas.value], titulo: `¿Certificar las ${elegidas.value.length} facturas elegidas?` }
}

function certificarTodas() {
    void certificarCaja(null, 'todas las cajas')
}

async function ejecutarLote(): Promise<Resultado<LoteCertificacion>> {
    const ids = lote.value?.ids ?? []
    return useDte().certificarLote({ facturas: ids }, nuevaClaveIdempotencia())
}

function alCertificar(resultado: LoteCertificacion) {
    toast.add(avisoCombinado({ gravedad: 'info', titulo: 'Certificando en la SAT', descripcion: `${resultado.solicitadas.length} ${resultado.solicitadas.length === 1 ? 'factura' : 'facturas'} en la cola${resultado.errores.length ? ` · ${resultado.errores.length} no se pudieron pedir` : ''}`, icono: 'i-lucide-shield-check' }))
    elegidas.value = []
    void cargar()
}

const columnasFacturas: TableColumn<NonNullable<PendientesCertificar['facturas']>[number]>[] = [
    { id: 'elegir', header: '', meta: { class: { th: 'w-0', td: 'w-0' } } },
    { accessorKey: 'factura_id', header: 'Factura' },
    { accessorKey: 'cliente_nombre', header: 'Cliente', meta: SOLO_ANCHO },
    { accessorKey: 'caja_nombre', header: 'Caja · cajero', meta: SOLO_ESCRITORIO },
    { accessorKey: 'total', header: 'Total', meta: { class: { th: 'text-right', td: 'text-right' } } },
    { accessorKey: 'dias', header: 'Días', meta: { class: { th: 'text-right', td: 'text-right' } } },
]

function alternar(id: number, valor: boolean | 'indeterminate') {
    elegidas.value = valor === true ? [...new Set([...elegidas.value, id])] : elegidas.value.filter(e => e !== id)
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-4 p-3 sm:p-4"
        data-prueba="por-certificar"
    >
        <div class="flex flex-wrap items-center justify-between gap-2">
            <UTabs
                v-model="agrupar"
                :items="[{ label: 'Por caja', value: 'caja' }, { label: 'Por cajero', value: 'cajero' }, { label: 'Facturas', value: 'factura' }]"
                :content="false"
                size="sm"
                aria-label="Ver por caja, por cajero o por factura"
            />
            <span class="text-xs text-muted">Plazo para certificar: {{ datos?.plazo_dias ? `${datos.plazo_dias} días` : 'por confirmar con el contador' }}</span>
        </div>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <USkeleton
            v-else-if="cargando && !datos"
            class="h-64 w-full"
        />
        <UEmpty
            v-else-if="resumen && !resumen.cantidad"
            icon="i-lucide-shield-check"
            title="Todo lo cobrado está certificado"
            description="No hay facturas cobradas esperando la SAT."
            variant="naked"
            data-prueba="por-certificar-vacio"
        />
        <template v-else-if="datos && resumen">
            <UAlert
                color="warning"
                variant="subtle"
                icon="i-lucide-shield-alert"
                :title="`${resumen.cantidad} ${resumen.cantidad === 1 ? 'factura cobrada sigue' : 'facturas cobradas siguen'} sin certificar · ${formatearQuetzales(resumen.total)}`"
                :description="`Su IVA (${formatearQuetzales(resumen.iva)}) no entra a la declaración hasta certificarlas.${resumen.mes_cerrado.cantidad ? ` ${resumen.mes_cerrado.cantidad} son de un mes que ya cerró.` : ''}`"
                :actions="puedeCertificar ? [{ label: `Certificar las ${resumen.cantidad}`, icon: 'i-lucide-shield-check', color: 'neutral', variant: 'outline', onClick: certificarTodas }] : undefined"
                data-prueba="por-certificar-alerta"
            />
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div class="rounded-2xl bg-(--ax-panel) px-4 py-3">
                    <span class="text-xs text-muted">Cobrado sin certificar</span>
                    <p class="text-2xl font-bold tabular-nums text-highlighted">
                        {{ formatearQuetzales(resumen.total) }}
                    </p>
                    <span class="text-xs text-muted">{{ resumen.cantidad }} facturas</span>
                </div>
                <div class="rounded-2xl bg-(--ax-panel) px-4 py-3">
                    <span class="text-xs text-muted">IVA que espera</span>
                    <p class="text-2xl font-bold tabular-nums text-highlighted">
                        {{ formatearQuetzales(resumen.iva) }}
                    </p>
                    <span class="text-xs text-muted">no entra a la declaración hasta certificar</span>
                </div>
                <div class="rounded-2xl bg-(--ax-panel) px-4 py-3">
                    <span class="text-xs text-muted">La más vieja</span>
                    <p
                        class="text-2xl font-bold tabular-nums"
                        :class="diasMasVieja !== null && diasMasVieja >= datos.alerta_dias ? 'text-warning' : 'text-highlighted'"
                    >
                        {{ diasMasVieja === null ? '—' : `${diasMasVieja} días` }}
                    </p>
                    <span class="text-xs text-muted">cobrada el {{ resumen.mas_antigua ? formatearFecha(resumen.mas_antigua) : '—' }}</span>
                </div>
                <div class="rounded-2xl bg-(--ax-panel) px-4 py-3">
                    <span class="text-xs text-muted">De un mes ya cerrado</span>
                    <p
                        class="text-2xl font-bold tabular-nums"
                        :class="resumen.mes_cerrado.cantidad ? 'text-warning' : 'text-highlighted'"
                    >
                        {{ resumen.mes_cerrado.cantidad }}
                    </p>
                    <span class="text-xs text-muted">{{ formatearQuetzales(resumen.mes_cerrado.total) }}</span>
                </div>
            </div>
            <div class="flex flex-col gap-1.5">
                <div
                    class="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-(--ax-panel)"
                    role="img"
                    :aria-label="`Antigüedad: ${resumen.tramos.map(t => `${TRAMOS.find(x => x.tramo === t.tramo)?.etiqueta} ${t.cantidad}`).join(', ')}`"
                >
                    <span
                        v-for="t in TRAMOS"
                        :key="t.tramo"
                        :class="t.clase"
                        :style="{ width: anchoTramo(resumen.tramos.find(x => x.tramo === t.tramo)?.total ?? '0') }"
                    />
                </div>
                <ul class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    <li
                        v-for="t in TRAMOS"
                        :key="t.tramo"
                        class="flex items-center gap-1.5"
                    >
                        <span
                            class="size-2 rounded-full"
                            :class="t.clase"
                        />{{ t.etiqueta }} · <strong class="text-default">{{ formatearQuetzales(resumen.tramos.find(x => x.tramo === t.tramo)?.total ?? '0') }}</strong> · {{ resumen.tramos.find(x => x.tramo === t.tramo)?.cantidad ?? 0 }}
                    </li>
                </ul>
            </div>

            <!-- Por caja. -->
            <ul
                v-if="agrupar === 'caja'"
                class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde)"
                data-prueba="por-certificar-cajas"
            >
                <li
                    v-for="caja in datos.cajas ?? []"
                    :key="caja.caja_id ?? 0"
                    class="flex flex-wrap items-center gap-3 px-4 py-3"
                >
                    <div class="flex min-w-0 flex-1 flex-col">
                        <span class="truncate font-semibold text-highlighted">{{ caja.caja_nombre ?? 'Sin caja' }}</span>
                        <span class="text-xs text-muted">{{ caja.cantidad }} facturas · IVA {{ formatearQuetzales(caja.iva) }} · 0–7: {{ tramoDe(caja.tramos, '0_7') }} · 8–15: {{ tramoDe(caja.tramos, '8_15') }} · 16–30: {{ tramoDe(caja.tramos, '16_30') }} · +30: {{ tramoDe(caja.tramos, 'mas_30') }}</span>
                    </div>
                    <span class="font-bold tabular-nums text-highlighted">{{ formatearQuetzales(caja.total) }}</span>
                    <span
                        class="w-20 text-end text-sm tabular-nums"
                        :class="(dias(caja.mas_antigua) ?? 0) >= datos.alerta_dias ? 'text-warning' : 'text-muted'"
                    >{{ dias(caja.mas_antigua) }} días</span>
                    <UButton
                        v-if="puedeCertificar"
                        label="Certificar"
                        icon="i-lucide-shield-check"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="rounded-full"
                        @click="certificarCaja(caja.caja_id, caja.caja_nombre ?? 'sin caja')"
                    />
                </li>
            </ul>

            <!-- Por cajero: cuántas no certificó y con qué motivo. -->
            <ul
                v-else-if="agrupar === 'cajero'"
                class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde)"
                data-prueba="por-certificar-cajeros"
            >
                <li
                    v-for="cajero in datos.cajeros ?? []"
                    :key="cajero.cajero_id ?? 0"
                    class="flex flex-wrap items-center gap-3 px-4 py-3"
                >
                    <div class="flex min-w-0 flex-1 flex-col">
                        <span class="truncate font-semibold text-highlighted">{{ cajero.cajero_nombre ?? 'Sin cajero' }}</span>
                        <span class="text-xs text-muted">{{ cajero.cantidad }} facturas · {{ cajero.omitidas }} no las certificó al cobrar<template v-if="cajero.motivos.length">
                            · {{ cajero.motivos.map(m => `${m.motivo ? MOTIVOS[m.motivo] : 'sin motivo'} ${m.cantidad}`).join(', ') }}
                        </template></span>
                    </div>
                    <span class="font-bold tabular-nums text-highlighted">{{ formatearQuetzales(cajero.total) }}</span>
                    <span class="w-20 text-end text-sm tabular-nums text-muted">{{ dias(cajero.mas_antigua) }} días</span>
                </li>
            </ul>

            <!-- Por factura, con selección. -->
            <template v-else>
                <UTable
                    :data="facturas"
                    :columns="columnasFacturas"
                    :loading="cargando"
                    class="rounded-2xl border border-(--ax-borde)"
                    :ui="{ thead: 'bg-(--ax-cabecera-tabla)', th: 'text-xs uppercase', td: 'py-2.5' }"
                    data-prueba="por-certificar-facturas"
                >
                    <template #elegir-cell="{ row }">
                        <UCheckbox
                            v-if="puedeCertificar"
                            :model-value="elegidas.includes(row.original.factura_id)"
                            :aria-label="`Elegir la factura #${row.original.factura_id}`"
                            @update:model-value="(valor) => alternar(row.original.factura_id, valor)"
                        />
                    </template>
                    <template #factura_id-cell="{ row }">
                        <div class="flex flex-col">
                            <ULink
                                :to="enlace(`/facturas/${row.original.factura_id}`)"
                                class="font-semibold text-highlighted hover:text-primary"
                            >#{{ row.original.factura_id }} · {{ etiquetaPeriodo(row.original.periodo) }}</ULink>
                            <span class="text-xs text-muted">{{ row.original.certificacion === 'omitida' ? `No se certificó al cobrar${row.original.motivo ? ` · ${MOTIVOS[row.original.motivo]}` : ''}` : row.original.dte_estado === 'rechazado' ? `La SAT la rechazó${row.original.dte_error ? `: ${row.original.dte_error}` : ''}` : 'En cola' }}</span>
                        </div>
                    </template>
                    <template #caja_nombre-cell="{ row }">
                        <span class="text-sm">{{ [row.original.caja_nombre, row.original.cajero_nombre].filter(Boolean).join(' · ') || '—' }}</span>
                    </template>
                    <template #total-cell="{ row }">
                        <span class="font-semibold tabular-nums">{{ formatearQuetzales(row.original.total) }}</span>
                    </template>
                    <template #dias-cell="{ row }">
                        <span
                            class="tabular-nums"
                            :class="row.original.en_alerta ? 'font-semibold text-warning' : 'text-muted'"
                        >{{ row.original.dias }}</span>
                    </template>
                </UTable>
                <div
                    v-if="elegidas.length"
                    class="sticky bottom-2 mx-auto flex items-center gap-3 rounded-full bg-[#0F172A] px-4 py-2 text-sm text-[#F8FAFC] shadow-lg"
                    data-prueba="isla-por-certificar"
                >
                    <span role="status">{{ elegidas.length }} {{ elegidas.length === 1 ? 'factura elegida' : 'facturas elegidas' }}</span>
                    <UButton
                        label="Certificar"
                        icon="i-lucide-shield-check"
                        size="sm"
                        class="rounded-full"
                        @click="certificarElegidas"
                    />
                    <UButton
                        icon="i-lucide-x"
                        color="neutral"
                        variant="ghost"
                        size="sm"
                        aria-label="Quitar selección"
                        class="text-[#F8FAFC]"
                        @click="elegidas = []"
                    />
                </div>
            </template>

            <!-- Cuadre con el libro (solo aquí aparece la cuenta). -->
            <section
                class="flex flex-col gap-2 rounded-2xl border border-(--ax-borde) p-4"
                aria-labelledby="titulo-cuadre-2111"
                data-prueba="cuadre-2111"
            >
                <header class="flex flex-wrap items-center justify-between gap-2">
                    <h3
                        id="titulo-cuadre-2111"
                        class="text-sm font-semibold text-highlighted"
                    >
                        Cuadre con el libro <span class="font-normal text-muted">· cuenta 2.1.11 IVA por certificar, al día de hoy</span>
                    </h3>
                    <UBadge
                        :label="cuadra ? 'Cuadra' : `No cuadra · ${formatearQuetzales(datos.cuadre.diferencia)}`"
                        :icon="cuadra ? 'i-lucide-check' : 'i-lucide-triangle-alert'"
                        :color="cuadra ? 'success' : 'error'"
                        variant="subtle"
                        class="rounded-full"
                    />
                </header>
                <div class="grid items-center gap-2 sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
                    <div class="rounded-xl bg-(--ax-panel) px-3 py-2">
                        <span class="text-xs text-muted">IVA de lo cobrado sin certificar</span>
                        <p class="font-bold tabular-nums">
                            {{ formatearQuetzales(datos.cuadre.iva_cobrado_sin_certificar) }}
                        </p>
                    </div>
                    <span
                        class="text-center text-muted"
                        aria-hidden="true"
                    >+</span>
                    <div class="rounded-xl bg-(--ax-panel) px-3 py-2">
                        <span class="text-xs text-muted">IVA de avisos de cobro aún sin pagar</span>
                        <p class="font-bold tabular-nums">
                            {{ formatearQuetzales(datos.cuadre.iva_avisos_sin_pagar) }}
                        </p>
                    </div>
                    <span
                        class="text-center text-muted"
                        aria-hidden="true"
                    >=</span>
                    <div class="rounded-xl bg-(--ax-panel) px-3 py-2">
                        <span class="text-xs text-muted">Saldo de 2.1.11 en el libro</span>
                        <p class="font-bold tabular-nums">
                            {{ formatearQuetzales(datos.cuadre.saldo_2111) }}
                        </p>
                    </div>
                </div>
            </section>
        </template>

        <ConfirmacionModal
            v-model:open="loteAbierto"
            :titulo="lote?.titulo ?? 'Certificar'"
            efecto="Se mandan a la SAT; cada una queda en la cola de certificación. Las que no se puedan pedir se listan con su motivo."
            confirmar="Certificar"
            icono="i-lucide-shield-check"
            color="primary"
            compacta
            :ejecutar="ejecutarLote"
            @hecho="alCertificar"
        />
    </div>
</template>
