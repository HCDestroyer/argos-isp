<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { TableColumn } from '@nuxt/ui'

/**
 * Reporte «Cobros en cajas sin factura» (tableros B11ReporteRecibos y B11ReporteRecibosMovil,
 * aprobados por el PM el 30 nov 2026): `GET /recibos` (`contabilidad.ver_cuentas_internas`, A3).
 * Pestañas Todos / Caja sin factura / Cargos que no se facturan, periodo, caja y cliente; número,
 * fecha, caja, cliente, qué pagó, por qué, monto y Vigente o Anulado (tachado y fuera de la suma).
 * Abajo, el resumen de todo el periodo que da la API (`resumen`, decisión 7 del PM): total vigente,
 * cantidad y lo anulado aparte, no solo lo de la página. Un recibo se abre en un panel lateral.
 */
definePageMeta({ permiso: 'contabilidad.ver_cuentas_internas' })

useHead({ title: 'Cobros en cajas sin factura · ArgosIsp' })

const route = useRoute()
const router = useRouter()
const { empresaId } = useEmpresaActiva()
const { puede } = usePermisos()

type Motivo = 'todos' | Recibo['motivo']
const FECHA = /^\d{4}-\d{2}-\d{2}$/
const texto = (valor: unknown) => (typeof valor === 'string' && FECHA.test(valor) ? valor : '')
const hoy = hoyGuatemala()
const motivo = ref<Motivo>(route.query.motivo === 'caja_sin_factura' || route.query.motivo === 'cargo_no_facturable' ? route.query.motivo : 'todos')
const desde = ref(texto(route.query.desde) || `${hoy.slice(0, 7)}-01`)
const hasta = ref(texto(route.query.hasta) || hoy)
const cajaId = ref<number | undefined>(Number(route.query.caja) || undefined)
const clienteId = ref(Number(route.query.cliente) || 0)
const clienteElegido = shallowRef<Cliente | null>(null)

const recibos = shallowRef<Recibo[]>([])
const resumen = shallowRef<PaginaRecibos['resumen'] | null>(null)
const siguiente = ref<string | null>(null)
const cargando = ref(false)
const leido = ref(false)
const problema = ref<Problem | null>(null)

const cajas = shallowRef<Caja[]>([])
const itemsCaja = computed(() => [{ label: 'Todas las cajas', value: 0 }, ...cajas.value.map(c => ({ label: c.nombre, value: c.id }))])
const caja = computed<number>({
    get: () => cajaId.value ?? 0,
    set: (valor) => {
        cajaId.value = valor || undefined
    },
})

function filtros(): FiltrosRecibos {
    return {
        ...(desde.value ? { desde: desde.value } : {}),
        ...(hasta.value ? { hasta: hasta.value } : {}),
        ...(cajaId.value ? { caja_id: cajaId.value } : {}),
        ...(clienteId.value ? { cliente_id: clienteId.value } : {}),
        ...(motivo.value !== 'todos' ? { motivo: motivo.value } : {}),
        limit: 50,
    }
}

async function cargar(mas = false) {
    cargando.value = true
    problema.value = null
    const resultado = await useRecibos().listar({ ...filtros(), ...(mas && siguiente.value ? { cursor: siguiente.value } : {}) })
    cargando.value = false
    leido.value = true
    if (!resultado.ok) {
        problema.value = resultado.problema
        if (!mas) {
            recibos.value = []
            resumen.value = null
        }
        return
    }
    resumen.value = resultado.data.resumen
    recibos.value = mas ? [...recibos.value, ...resultado.data.data] : resultado.data.data
    siguiente.value = resultado.data.nextCursor
}

async function cargarCajas() {
    if (!puede('cajas.ver')) {
        return
    }
    const resultado = await useCajas().listar()
    cajas.value = resultado.ok ? resultado.data.filter(c => !esCajaChica(c)) : []
}

watch([motivo, desde, hasta, cajaId, clienteId], () => {
    void router.replace({
        query: {
            ...(motivo.value !== 'todos' ? { motivo: motivo.value } : {}),
            desde: desde.value || undefined,
            hasta: hasta.value || undefined,
            caja: cajaId.value ? String(cajaId.value) : undefined,
            cliente: clienteId.value ? String(clienteId.value) : undefined,
        },
    })
    void cargar()
})
watch(empresaId, () => {
    void cargar()
    void cargarCajas()
})
onMounted(() => {
    void cargar()
    void cargarCajas()
})

/** Teléfono (bajo 1024 px): pestañas cortas del tablero B11ReporteRecibosMovil. */
const telefono = ref(false)
let consulta: MediaQueryList | null = null
function medir() {
    telefono.value = !(consulta?.matches ?? true)
}
onMounted(() => {
    consulta = window.matchMedia('(min-width: 1024px)')
    medir()
    consulta.addEventListener('change', medir)
})
onBeforeUnmount(() => consulta?.removeEventListener('change', medir))

const pestanas = computed<PestanaItem[]>(() => [
    { label: 'Todos', value: 'todos' },
    { label: 'Caja sin factura', value: 'caja_sin_factura', icon: telefono.value ? undefined : 'i-lucide-receipt-text' },
    { label: telefono.value ? 'No se factura' : 'Cargos que no se facturan', value: 'cargo_no_facturable', icon: telefono.value ? undefined : 'i-lucide-tag' },
])

const rango = computed(() => rangoRecibos(recibos.value))

const columnas: TableColumn<Recibo>[] = [
    { accessorKey: 'numero', header: 'Recibo', meta: { class: { th: 'w-20', td: 'w-20' } } },
    { accessorKey: 'created_at', header: 'Fecha', meta: { class: { th: 'w-32', td: 'w-32' } } },
    { accessorKey: 'caja_nombre', header: 'Caja', meta: { class: { th: 'max-xl:hidden', td: 'max-xl:hidden' } } },
    { accessorKey: 'cliente_nombre', header: 'Cliente' },
    { id: 'que', header: 'Qué pagó', meta: { class: { th: 'max-lg:hidden', td: 'max-lg:hidden' } } },
    { accessorKey: 'motivo', header: 'Por qué', meta: { class: { th: 'w-40', td: 'w-40' } } },
    { accessorKey: 'monto', header: 'Monto', meta: { class: { th: 'w-28 text-end', td: 'w-28 text-end' } } },
    { accessorKey: 'anulado', header: 'Estado', meta: { class: { th: 'w-28', td: 'w-28' } } },
]

/* Detalle de un recibo (panel lateral). */
const elegido = shallowRef<Recibo | null>(null)
const detalleAbierto = ref(false)
function abrir(recibo: Recibo) {
    elegido.value = recibo
    detalleAbierto.value = true
}
function alElegir(_evento: Event, fila: { original: Recibo }) {
    abrir(fila.original)
}

function exportar() {
    const enlace = document.createElement('a')
    enlace.href = URL.createObjectURL(new Blob(['\uFEFF', csvRecibos(recibos.value)], { type: 'text/csv;charset=utf-8' }))
    enlace.download = `cobros-sin-factura-${desde.value || 'inicio'}-${hasta.value || hoy}.csv`
    enlace.click()
    URL.revokeObjectURL(enlace.href)
}
</script>

<template>
    <PanelPagina
        id="reporte-recibos"
        titulo="Cobros en cajas sin factura"
        icono="i-lucide-receipt-text"
        descripcion="Recibos de pago: lo cobrado en cajas sin factura y los cargos que no se facturan"
    >
        <div class="flex flex-col gap-3 lg:min-h-0 lg:flex-1">
            <UAlert
                color="primary"
                variant="subtle"
                icon="i-lucide-lock"
                description="Solo lo ven quienes tienen permiso de ver los ingresos sin factura. Estos cobros no van a la SAT ni a la declaración."
                data-prueba="aviso-cuentas-internas"
            />

            <section class="surface-card flex flex-col rounded-2xl lg:min-h-0 lg:flex-1 lg:overflow-hidden">
                <div class="flex flex-wrap items-center gap-3 border-b border-(--ax-borde) p-3 sm:px-4">
                    <Pestanas
                        v-model="motivo"
                        data-prueba="pestanas-conta"
                        :items="pestanas"
                        etiqueta="Por qué se dio el recibo"
                        class="max-lg:w-full"
                    />
                    <span class="flex-1" />
                    <UButton
                        label="Exportar"
                        icon="i-lucide-file-spreadsheet"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="max-lg:hidden"
                        :disabled="!recibos.length"
                        data-prueba="exportar-recibos"
                        @click="exportar"
                    />
                </div>
                <div class="grid gap-2 px-3 py-3 sm:grid-cols-2 sm:px-4 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
                    <ClienteSelector
                        v-model="clienteId"
                        :seleccionado="clienteElegido"
                        placeholder="Cliente…"
                        class="w-full sm:col-span-2 lg:col-span-1"
                        @elegido="clienteElegido = $event"
                    />
                    <CampoFecha
                        v-model="desde"
                        aria-label="Desde"
                        class="w-full lg:w-40"
                    />
                    <CampoFecha
                        v-model="hasta"
                        aria-label="Hasta"
                        class="w-full lg:w-40"
                    />
                    <USelect
                        v-if="puede('cajas.ver')"
                        v-model="caja"
                        :items="itemsCaja"
                        icon="i-lucide-credit-card"
                        aria-label="Caja"
                        class="w-full sm:col-span-2 lg:col-span-1 lg:w-48"
                        data-prueba="filtro-caja"
                    />
                </div>

                <ProblemaAlerta
                    v-if="problema"
                    class="m-3"
                    :problema="problema"
                    :reintentar="() => cargar()"
                    :reintentando="cargando"
                />
                <USkeleton
                    v-else-if="!leido"
                    class="m-4 h-40"
                />
                <template v-else>
                    <!-- Escritorio -->
                    <div class="min-h-0 flex-1 overflow-y-auto max-lg:hidden">
                        <UTable
                            :data="recibos"
                            :columns="columnas"
                            :loading="cargando"
                            sticky
                            :ui="{ root: 'rounded-none bg-transparent ring-0 shadow-none dark:shadow-none', td: 'py-3', tr: 'cursor-pointer' }"
                            data-prueba="tabla-recibos"
                            @select="alElegir"
                        >
                            <template #numero-cell="{ row }">
                                <span
                                    class="font-mono font-semibold text-highlighted"
                                    :data-recibo="row.original.numero"
                                >#{{ row.original.numero }}</span>
                            </template>
                            <template #created_at-cell="{ row }">
                                <span class="text-sm whitespace-nowrap text-muted">{{ formatearFechaCorta(row.original.created_at) }} {{ formatearHora(row.original.created_at) }}</span>
                            </template>
                            <template #caja_nombre-cell="{ row }">
                                <span class="text-sm">{{ row.original.caja_nombre ?? '—' }}</span>
                            </template>
                            <template #cliente_nombre-cell="{ row }">
                                <span class="block max-w-48 truncate font-semibold text-highlighted">{{ row.original.cliente_nombre ?? `Cliente ${row.original.cliente_id}` }}</span>
                            </template>
                            <template #que-cell="{ row }">
                                <span class="block max-w-56 truncate text-sm">{{ lineasRecibo(row.original).map(l => l.descripcion).join(' · ') }}</span>
                            </template>
                            <template #motivo-cell="{ row }">
                                <UBadge
                                    :label="MOTIVOS_RECIBO[row.original.motivo].corta"
                                    :icon="MOTIVOS_RECIBO[row.original.motivo].icono"
                                    :color="MOTIVOS_RECIBO[row.original.motivo].color"
                                    variant="subtle"
                                    size="sm"
                                />
                            </template>
                            <template #monto-cell="{ row }">
                                <span
                                    class="font-semibold whitespace-nowrap tabular-nums"
                                    :class="row.original.anulado ? 'text-dimmed line-through' : 'text-highlighted'"
                                >{{ formatearQuetzales(row.original.monto) }}</span>
                            </template>
                            <template #anulado-cell="{ row }">
                                <UBadge
                                    :label="row.original.anulado ? 'Anulado' : 'Vigente'"
                                    :icon="row.original.anulado ? 'i-lucide-x' : 'i-lucide-check'"
                                    :color="row.original.anulado ? 'error' : 'success'"
                                    variant="subtle"
                                    size="sm"
                                />
                            </template>
                            <template #empty>
                                <UEmpty
                                    icon="i-lucide-receipt-text"
                                    title="Sin recibos en el periodo"
                                    description="Prueba con otro periodo, caja o cliente."
                                    variant="naked"
                                />
                            </template>
                        </UTable>
                    </div>

                    <!-- Teléfono -->
                    <ul
                        class="mx-3 mb-3 divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde) lg:hidden"
                        aria-label="Recibos"
                    >
                        <li
                            v-for="recibo in recibos"
                            :key="recibo.id"
                            :data-recibo="recibo.numero"
                        >
                            <UButton
                                color="neutral"
                                variant="ghost"
                                class="flex w-full items-start gap-3 rounded-none px-3 py-3 text-start"
                                @click="abrir(recibo)"
                            >
                                <span class="w-11 shrink-0 font-mono font-semibold text-highlighted">#{{ recibo.numero }}</span>
                                <span class="flex min-w-0 flex-1 flex-col gap-1">
                                    <span class="truncate font-semibold text-highlighted">{{ recibo.cliente_nombre ?? `Cliente ${recibo.cliente_id}` }}</span>
                                    <span class="truncate text-xs text-muted">{{ formatearFechaCorta(recibo.created_at) }} · {{ recibo.caja_nombre ?? 'Sin caja' }}</span>
                                    <UBadge
                                        :label="recibo.anulado ? 'Anulado' : MOTIVOS_RECIBO[recibo.motivo].corta"
                                        :icon="recibo.anulado ? 'i-lucide-x' : MOTIVOS_RECIBO[recibo.motivo].icono"
                                        :color="recibo.anulado ? 'error' : MOTIVOS_RECIBO[recibo.motivo].color"
                                        variant="subtle"
                                        size="sm"
                                        class="self-start"
                                    />
                                </span>
                                <span
                                    class="font-semibold tabular-nums"
                                    :class="recibo.anulado ? 'text-dimmed line-through' : 'text-highlighted'"
                                >{{ formatearQuetzales(recibo.monto) }}</span>
                            </UButton>
                        </li>
                        <li
                            v-if="!recibos.length"
                            class="px-3 py-4 text-sm text-muted"
                        >
                            Sin recibos en el periodo.
                        </li>
                    </ul>

                    <div class="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-(--ax-borde) px-4 py-3 text-sm text-muted">
                        <span
                            class="flex-1"
                            data-prueba="rango-recibos"
                        >
                            Mostrando {{ recibos.length }}<template v-if="rango">
                                · del #{{ rango.desde }} al #{{ rango.hasta }}{{ rango.sinSaltos ? ', sin saltos' : '' }}
                            </template>
                            <UButton
                                v-if="siguiente"
                                label="Cargar más"
                                color="primary"
                                variant="link"
                                size="sm"
                                :loading="cargando"
                                class="px-1"
                                @click="cargar(true)"
                            />
                        </span>
                        <span
                            v-if="resumen"
                            data-prueba="suma-recibos"
                        >
                            Total del periodo, sin anulados: <strong class="tabular-nums text-highlighted">{{ formatearQuetzales(resumen.total_vigente) }}</strong>
                            · {{ resumen.cantidad }} {{ resumen.cantidad === 1 ? 'recibo' : 'recibos' }}<template v-if="resumen.cantidad_anulados">
                                · {{ resumen.cantidad_anulados }} {{ resumen.cantidad_anulados === 1 ? 'anulado' : 'anulados' }} ({{ formatearQuetzales(resumen.anulados) }})
                            </template>
                        </span>
                    </div>
                </template>
            </section>
        </div>

        <div class="lg:hidden">
            <PanelBarraAccion estirar>
                <UButton
                    label="Exportar"
                    icon="i-lucide-file-spreadsheet"
                    color="neutral"
                    variant="outline"
                    size="lg"
                    class="justify-center rounded-full"
                    :disabled="!recibos.length"
                    @click="exportar"
                />
            </PanelBarraAccion>
        </div>

        <ReciboDetalleSlideover
            v-if="elegido"
            v-model:open="detalleAbierto"
            :recibo="elegido"
        />
    </PanelPagina>
</template>
