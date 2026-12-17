<script setup lang="ts">
import type { Problem, Schema } from '@argosisp/contracts'
import type { SelectItem, TableColumn, TableRow } from '@nuxt/ui'

/**
 * Facturación › Pagos (diseño del 16 dic aprobado por el PM con las 8 recomendaciones; tableros
 * `Pagos1216Lista`, `Pagos1216Vista` y `Pagos1216Acciones`; API #449 y #460).
 *
 * Patrón de listas: búsqueda (cliente, recibo, boleta o referencia) y filtros fijos (fechas, método,
 * caja o cajero, comprobante y SAT), cabecera fija y scroll solo en las filas, «Ver 25/50/100».
 * El clic en la fila abre la vista rápida al lado; el menú «⋯» (el mismo del clic derecho) trae lo
 * frecuente primero y, separadas y en rojo, «Mover» y «Anular pago». Lo que el rol no puede se
 * esconde; lo que el estado no permite se apaga con su motivo.
 */

definePageMeta({ permiso: 'pagos.ver' })

useHead({ title: 'Pagos · ArgosIsp' })

const route = useRoute()
const router = useRouter()
const { puede, enlace } = usePermisos()
const { reimprimir } = useReimpresionPago()
const telefono = useTelefono()

const TODOS = 'todos'

function textoQuery(valor: unknown): string {
    return typeof valor === 'string' ? valor : ''
}

function idQuery(valor: unknown): number {
    const id = Number(textoQuery(valor))
    return Number.isInteger(id) && id > 0 ? id : 0
}

function enumQuery<T extends string>(valor: unknown, opciones: readonly T[]): T | typeof TODOS {
    const texto = textoQuery(valor)
    return (opciones as readonly string[]).includes(texto) ? (texto as T) : TODOS
}

/** Pestañas (tablero ContaB5Devoluciones): Pagos, Anulados y «Devoluciones de saldo». */
const vista = ref<'pagos' | 'anulados' | 'devoluciones'>(route.query.pestana === 'devoluciones' ? 'devoluciones' : route.query.estado === 'anulado' ? 'anulados' : 'pagos')

const q = ref(textoQuery(route.query.q))
/** Lo que se busca, 300 ms después de dejar de escribir. */
const qAplicada = ref(q.value)
let temporizadorBusqueda: ReturnType<typeof setTimeout> | undefined
watch(q, (valor) => {
    clearTimeout(temporizadorBusqueda)
    temporizadorBusqueda = setTimeout(() => {
        qAplicada.value = valor
    }, 300)
})
onBeforeUnmount(() => clearTimeout(temporizadorBusqueda))
const clienteId = ref(idQuery(route.query.cliente))
const PERIODOS = ['hoy', '7', '30', 'mes'] as const
const periodo = ref<typeof PERIODOS[number] | typeof TODOS>(enumQuery(route.query.periodo, PERIODOS))
const metodo = ref<MetodoPago | typeof TODOS>(enumQuery(route.query.metodo, Object.keys(ETIQUETAS_METODO) as MetodoPago[]))
const cajaId = ref(textoQuery(route.query.caja) || TODOS)
const comprobante = ref<'con' | 'sin' | typeof TODOS>(enumQuery(route.query.comprobante, ['con', 'sin'] as const))
const sat = ref<'sin_certificar' | 'rechazada' | typeof TODOS>(enumQuery(route.query.sat, ['sin_certificar', 'rechazada'] as const))

const cajas = shallowRef<Caja[]>([])
const problemaCajas = ref<Problem | null>(null)

const itemsPeriodo: SelectItem[] = [
    { label: 'Todas las fechas', value: TODOS },
    { label: 'Hoy', value: 'hoy' },
    { label: 'Últimos 7 días', value: '7' },
    { label: 'Últimos 30 días', value: '30' },
    { label: 'Este mes', value: 'mes' },
]
const itemsMetodo: SelectItem[] = [
    { label: 'Método', value: TODOS },
    ...Object.entries(ETIQUETAS_METODO).map(([valor, etiqueta]) => ({ label: etiqueta, value: valor })),
]
const itemsCaja = computed<SelectItem[]>(() => [
    { label: 'Caja o cajero', value: TODOS },
    ...cajas.value.map(c => ({ label: c.nombre, value: `caja:${c.id}` })),
    ...[...new Map(cajas.value.filter(c => c.cajero_id && c.cajero_nombre).map(c => [c.cajero_id, c.cajero_nombre])).entries()]
        .map(([id, nombre]) => ({ label: `Cobró: ${nombre}`, value: `cajero:${id}` })),
])
const itemsComprobante: SelectItem[] = [
    { label: 'Comprobante', value: TODOS },
    { label: 'Con comprobante', value: 'con' },
    { label: 'Sin comprobante', value: 'sin' },
]
const itemsSat: SelectItem[] = [
    { label: 'SAT', value: TODOS },
    { label: 'Sin certificar', value: 'sin_certificar' },
    { label: 'Rechazada', value: 'rechazada' },
]

const pestanasPagos = computed<PestanaItem[]>(() => [
    { label: 'Pagos', value: 'pagos', icon: 'i-lucide-hand-coins', ...(vista.value === 'pagos' && cantidad.value !== null ? { badge: cantidad.value.toLocaleString('es-GT') } : {}) },
    { label: 'Anulados', value: 'anulados', icon: 'i-lucide-ban', ...(vista.value === 'anulados' && cantidad.value !== null ? { badge: cantidad.value.toLocaleString('es-GT') } : {}) },
    { label: 'Devoluciones de saldo', value: 'devoluciones', icon: 'i-lucide-undo-2' },
])

/** Días de Guatemala → instantes UTC (la API filtra `created_at`). */
function rangoPeriodo(): { desde?: string } {
    const hoy = hoyGuatemala()
    switch (periodo.value) {
        case 'hoy':
            return { desde: inicioDiaGuatemala(hoy) }
        case '7':
            return { desde: inicioDiaGuatemala(sumarDiasFecha(hoy, -6)) }
        case '30':
            return { desde: inicioDiaGuatemala(sumarDiasFecha(hoy, -29)) }
        case 'mes':
            return { desde: inicioDiaGuatemala(`${hoy.slice(0, 7)}-01`) }
        default:
            return {}
    }
}

const limite = useLimiteLista('pagos')
const cantidad = ref<number | null>(null)

function filtros(): FiltrosPagos {
    const resultado: FiltrosPagos = { limit: limite.value, con_cantidad: true, ...rangoPeriodo() }
    if (qAplicada.value.trim()) {
        resultado.q = qAplicada.value.trim()
    }
    if (clienteId.value) {
        resultado.cliente_id = clienteId.value
    }
    if (metodo.value !== TODOS) {
        resultado.metodo = metodo.value
    }
    if (vista.value === 'anulados') {
        resultado.estado = 'anulado'
    }
    if (cajaId.value.startsWith('caja:')) {
        resultado.caja_id = Number(cajaId.value.slice(5))
    }
    else if (cajaId.value.startsWith('cajero:')) {
        resultado.cajero_id = Number(cajaId.value.slice(7))
    }
    if (comprobante.value !== TODOS) {
        resultado.comprobante = comprobante.value
    }
    if (sat.value !== TODOS) {
        resultado.sat = sat.value
    }
    return resultado
}

const lista = usePaginacionCursor(async (cursor) => {
    const resultado = await usePagos().listar(filtros(), cursor)
    if (resultado.ok && !cursor) {
        cantidad.value = (resultado.data as Schema<'PaginaPagos'>).cantidad ?? null
    }
    return resultado
})

const columnas: TableColumn<Pago>[] = [
    { accessorKey: 'created_at', header: 'Fecha' },
    { accessorKey: 'cliente_nombre', header: 'Cliente', meta: SOLO_ANCHO },
    { accessorKey: 'monto', header: 'Monto', meta: { class: { th: 'text-right', td: 'text-right' } } },
    { accessorKey: 'metodo', header: 'Método', meta: SOLO_ESCRITORIO },
    { id: 'caja', header: 'Caja o cajero', meta: SOLO_XL },
    { accessorKey: 'estado', header: 'Estado', meta: SOLO_ANCHO },
    { id: 'clip', header: () => h(resolveComponent('UIcon'), { 'name': 'i-lucide-paperclip', 'class': 'size-3.5', 'aria-label': 'Comprobante' }), meta: { class: { th: 'w-0', td: 'w-0' } } },
    { id: 'sat', header: 'SAT', meta: SOLO_ANCHO },
    { id: 'acciones', header: '', meta: { class: { td: 'w-0 text-right' } } },
]

const hayFiltros = computed(() => q.value.trim() !== '' || clienteId.value !== 0 || periodo.value !== TODOS || metodo.value !== TODOS
    || cajaId.value !== TODOS || comprobante.value !== TODOS || sat.value !== TODOS)

/* Vista rápida y acciones en ventanas. */
const vistaId = ref<number | null>(null)
const vistaAbierta = ref(false)
const pagoAccion = shallowRef<Pago | null>(null)
const accion = ref<AccionModalPago | null>(null)

function abrirVista(pago: Pago) {
    vistaId.value = pago.id
    vistaAbierta.value = true
}

function abrirAccion(pago: Pago, nombre: AccionModalPago) {
    pagoAccion.value = pago
    accion.value = nombre
}

function alSeleccionarFila(_evento: Event, fila: TableRow<Pago>) {
    abrirVista(fila.original)
}

const anulado = (pago: Pago) => pago.estado === 'anulado'
const MOTIVO_ANULADO = 'El pago está anulado'

/** Menú «⋯» y clic derecho de la fila (orden y permisos del tablero `Pagos1216Lista`). */
const menuFila = useMenuFila<Pago>((pago) => {
    const acciones: AccionFila[] = [
        { etiqueta: 'Ver ficha', icono: ICONOS.ver, alElegir: () => abrirVista(pago), soloMenu: true },
        { etiqueta: 'Abrir el pago', icono: 'i-lucide-external-link', to: `/pagos/${pago.id}`, soloMenu: true },
        { etiqueta: 'Ver o reimprimir recibo', icono: ICONOS.imprimir, descripcion: `${identidadPago(pago)} · ticket de la caja o PDF`, alElegir: () => void reimprimir(pago), soloMenu: true },
    ]
    if (pago.tiene_comprobante && puede('pagos.ver_comprobante')) {
        acciones.push({ etiqueta: 'Ver comprobante', icono: 'i-lucide-paperclip', descripcion: pago.comprobante?.nombre ?? 'boleta aprobada', alElegir: () => abrirVista(pago), soloMenu: true })
    }
    else if (!pago.tiene_comprobante && aceptaComprobante(pago.metodo) && puede('pagos.adjuntar_comprobante')) {
        acciones.push({ etiqueta: 'Adjuntar comprobante', icono: 'i-lucide-paperclip', descripcion: anulado(pago) ? MOTIVO_ANULADO : 'Foto o PDF de la boleta o la transferencia', apagada: anulado(pago), alElegir: () => abrirAccion(pago, 'adjuntar'), soloMenu: true })
    }
    const satPago = pago.sat
    if (satPago && (satPago.estado === 'sin_certificar' || satPago.estado === 'rechazada') && (puede('fel.certificar') || puede('pagos.elegir_certificacion'))) {
        const faltan = satPago.facturas - satPago.certificadas
        acciones.push({
            etiqueta: satPago.estado === 'rechazada' ? 'Reintentar en la SAT' : 'Certificar ahora',
            icono: satPago.estado === 'rechazada' ? 'i-lucide-refresh-cw' : 'i-lucide-shield-check',
            descripcion: anulado(pago) ? MOTIVO_ANULADO : `${faltan} ${faltan === 1 ? 'factura sin certificar' : 'facturas sin certificar'}`,
            apagada: anulado(pago),
            alElegir: () => abrirAccion(pago, 'certificar'),
            soloMenu: true,
        })
    }
    const alCliente = enlace(`/clientes/${pago.cliente_id}?tab=cuenta`)
    if (alCliente) {
        acciones.push({ etiqueta: 'Ir al cliente', icono: 'i-lucide-user', to: alCliente, soloMenu: true, grupo: 'Cliente' })
    }
    if (puede('pagos.registrar')) {
        acciones.push({ etiqueta: 'Cobrar otra vez', icono: ICONOS.cobrar, to: `/cobro?cliente=${pago.cliente_id}`, soloMenu: true, grupo: 'Cliente' })
    }
    if (puede('pagos.desaplicar') || puede('pagos.reasignar')) {
        acciones.push({ etiqueta: 'Mover a otra factura o a saldo a favor', icono: 'i-lucide-arrow-right-left', descripcion: anulado(pago) ? MOTIVO_ANULADO : 'Con motivo · el pago sigue registrado', apagada: anulado(pago) || !pago.aplicaciones.length, to: anulado(pago) || !pago.aplicaciones.length ? undefined : `/pagos/${pago.id}/mover?factura=${pago.aplicaciones[0]?.factura_id ?? ''}`, color: 'error', soloMenu: true })
    }
    if (puede('pagos.anular')) {
        const cuantas = new Set(pago.aplicaciones.map(a => a.factura_id)).size
        acciones.push({ etiqueta: 'Anular pago', icono: ICONOS.anular, descripcion: anulado(pago) ? MOTIVO_ANULADO : `Con motivo${cuantas ? ` · ${cuantas === 1 ? 'la factura vuelve' : `las ${cuantas} facturas vuelven`} a deber` : ''}`, apagada: anulado(pago), alElegir: () => abrirAccion(pago, 'anular'), color: 'error', soloMenu: true })
    }
    return acciones
})

const pagoVista = computed(() => lista.filas.value.find(p => p.id === vistaId.value) ?? null)

function alHecho() {
    void lista.recargar()
}

async function aplicarFiltros() {
    const query: Record<string, string> = {}
    if (vista.value !== 'pagos') {
        query.pestana = vista.value
    }
    if (qAplicada.value.trim()) {
        query.q = qAplicada.value.trim()
    }
    if (clienteId.value) {
        query.cliente = String(clienteId.value)
    }
    for (const [clave, valor] of Object.entries({ periodo: periodo.value, metodo: metodo.value, caja: cajaId.value, comprobante: comprobante.value, sat: sat.value })) {
        if (valor !== TODOS) {
            query[clave] = valor
        }
    }
    await router.replace({ query })
    if (vista.value !== 'devoluciones') {
        await lista.recargar()
    }
}

function limpiarFiltros() {
    q.value = ''
    clienteId.value = 0
    periodo.value = TODOS
    metodo.value = TODOS
    cajaId.value = TODOS
    comprobante.value = TODOS
    sat.value = TODOS
}

async function cargarCajas() {
    if (!puede('cajas.ver')) {
        return
    }
    const resultado = await useCajas().listar()
    cajas.value = resultado.ok ? resultado.data : []
    problemaCajas.value = resultado.ok ? null : resultado.problema
}

watch([vista, qAplicada, clienteId, periodo, metodo, cajaId, comprobante, sat, limite], aplicarFiltros)

onMounted(() => {
    if (vista.value !== 'devoluciones') {
        void lista.recargar()
    }
    void cargarCajas()
})
</script>

<template>
    <PanelPagina
        id="pagos"
        titulo="Pagos"
        descripcion="Lo que se cobró, dónde, quién lo cobró y si ya está en la SAT"
        icono="i-lucide-hand-coins"
    >
        <template #accion-principal>
            <UButton
                v-if="puede('pagos.registrar')"
                :to="clienteId ? `/cobro?cliente=${clienteId}` : '/cobro'"
                :icon="ICONOS.cobrar"
                label="Cobrar"
                color="success"
                size="lg"
                class="rounded-full px-5"
            />
        </template>

        <div class="surface-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl">
            <div class="flex flex-col gap-3 border-b border-(--ax-borde) p-3 sm:p-4">
                <Pestanas
                    v-model="vista"
                    :items="pestanasPagos"
                    etiqueta="Pagos, anulados y devoluciones de saldo"
                    data-prueba="pestanas-pagos"
                />
                <div
                    v-if="vista !== 'devoluciones'"
                    class="flex flex-wrap items-center gap-2"
                    role="search"
                    aria-label="Buscar y filtrar pagos"
                >
                    <UInput
                        v-model="q"
                        icon="i-lucide-search"
                        placeholder="Cliente, recibo, boleta o referencia…"
                        aria-label="Buscar pagos"
                        class="w-full sm:w-72 sm:flex-1"
                        :ui="{ base: 'rounded-full' }"
                        data-prueba="buscar-pagos"
                    />
                    <USelect
                        v-model="periodo"
                        :items="itemsPeriodo"
                        icon="i-lucide-calendar"
                        aria-label="Fechas"
                        class="min-w-36"
                        :ui="{ base: 'rounded-full' }"
                    />
                    <USelect
                        v-model="metodo"
                        :items="itemsMetodo"
                        icon="i-lucide-wallet-cards"
                        aria-label="Método"
                        class="min-w-32"
                        :ui="{ base: 'rounded-full' }"
                    />
                    <USelect
                        v-if="puede('cajas.ver') && !problemaCajas"
                        v-model="cajaId"
                        :items="itemsCaja"
                        icon="i-lucide-wallet"
                        aria-label="Caja o cajero"
                        class="min-w-36"
                        :ui="{ base: 'rounded-full' }"
                    />
                    <UButton
                        v-else-if="problemaCajas"
                        label="Cajas · Reintentar"
                        icon="i-lucide-circle-alert"
                        color="error"
                        variant="soft"
                        size="sm"
                        class="rounded-full"
                        :title="problemaCajas.detail ?? problemaCajas.title"
                        @click="cargarCajas"
                    />
                    <USelect
                        v-model="comprobante"
                        :items="itemsComprobante"
                        icon="i-lucide-paperclip"
                        aria-label="Comprobante"
                        class="min-w-36"
                        :ui="{ base: 'rounded-full' }"
                        data-prueba="filtro-comprobante"
                    />
                    <USelect
                        v-model="sat"
                        :items="itemsSat"
                        icon="i-lucide-shield-check"
                        aria-label="SAT"
                        class="min-w-28"
                        :ui="{ base: 'rounded-full' }"
                        data-prueba="filtro-sat"
                    />
                    <UButton
                        v-if="clienteId"
                        :label="`Cliente #${clienteId}`"
                        trailing-icon="i-lucide-x"
                        color="neutral"
                        variant="soft"
                        size="sm"
                        class="rounded-full"
                        aria-label="Quitar el filtro por cliente"
                        @click="clienteId = 0"
                    />
                    <UButton
                        v-if="hayFiltros"
                        label="Limpiar"
                        icon="i-lucide-filter-x"
                        color="neutral"
                        variant="ghost"
                        size="sm"
                        @click="limpiarFiltros"
                    />
                </div>
            </div>

            <DevolucionesSaldoLista
                v-if="vista === 'devoluciones'"
                :telefono="telefono"
            />
            <template v-else>
                <div
                    v-if="lista.problema.value"
                    class="p-3 sm:p-4"
                >
                    <ProblemaAlerta
                        :problema="lista.problema.value"
                        :reintentar="lista.recargar"
                        :reintentando="lista.cargando.value"
                    />
                </div>

                <template v-else>
                    <UContextMenu :items="menuFila.items.value">
                        <UTable
                            :data="lista.filas.value"
                            :columns="columnas"
                            :loading="lista.cargando.value"
                            sticky
                            class="min-h-0 flex-1"
                            :ui="{ thead: 'bg-(--ax-cabecera-tabla)', th: 'text-xs uppercase', td: 'py-3', tr: 'cursor-pointer data-[seleccionada=true]:bg-primary/5' }"
                            data-menu-contextual
                            data-prueba="tabla-pagos"
                            @select="alSeleccionarFila"
                            @contextmenu="menuFila.alContextmenu"
                        >
                            <template #created_at-cell="{ row }">
                                <div class="flex min-w-28 flex-col">
                                    <span class="text-sm text-highlighted">{{ formatearFechaHora(row.original.created_at) }}</span>
                                    <span class="font-mono text-xs text-muted">{{ identidadPago(row.original) }}</span>
                                    <span class="truncate text-xs font-semibold text-default sm:hidden">{{ row.original.cliente_nombre }}</span>
                                </div>
                            </template>

                            <template #cliente_nombre-cell="{ row }">
                                <div class="flex min-w-0 flex-col">
                                    <span class="truncate text-sm font-semibold text-highlighted">{{ row.original.cliente_nombre ?? `Cliente #${row.original.cliente_id}` }}</span>
                                    <span class="text-xs text-muted">{{ row.original.cliente_codigo }}</span>
                                </div>
                            </template>

                            <template #monto-cell="{ row }">
                                <span
                                    class="font-bold tabular-nums"
                                    :class="row.original.estado === 'anulado' ? 'text-muted line-through' : 'text-highlighted'"
                                >{{ formatearQuetzales(row.original.monto) }}</span>
                            </template>

                            <template #metodo-cell="{ row }">
                                <div class="flex flex-col items-start gap-0.5">
                                    <UBadge
                                        :label="ETIQUETAS_METODO[row.original.metodo]"
                                        :icon="ICONOS_METODO[row.original.metodo]"
                                        color="info"
                                        variant="subtle"
                                        size="sm"
                                        class="rounded-full"
                                    />
                                    <span
                                        v-if="referenciaPago(row.original)"
                                        class="font-mono text-xs text-muted"
                                    >{{ referenciaPago(row.original) }}</span>
                                    <span
                                        v-if="esPagoHistorico(row.original)"
                                        class="text-xs text-dimmed"
                                        data-prueba="pago-historico"
                                    >Importado (histórico)</span>
                                </div>
                            </template>

                            <template #caja-cell="{ row }">
                                <div class="flex min-w-0 flex-col">
                                    <span class="truncate text-sm">{{ cajaOCajero(row.original).linea }}</span>
                                    <span
                                        v-if="cajaOCajero(row.original).sub"
                                        class="truncate text-xs text-muted"
                                    >{{ cajaOCajero(row.original).sub }}</span>
                                </div>
                            </template>

                            <template #estado-cell="{ row }">
                                <EstadoPagoBadge
                                    :estado="row.original.estado"
                                    size="sm"
                                />
                            </template>

                            <template #clip-cell="{ row }">
                                <UIcon
                                    v-if="row.original.tiene_comprobante"
                                    name="i-lucide-paperclip"
                                    class="size-4 text-primary"
                                    aria-label="Tiene comprobante"
                                    data-prueba="clip-comprobante"
                                />
                            </template>

                            <template #sat-cell="{ row }">
                                <div
                                    v-if="presentacionSat(row.original.sat, row.original.estado === 'anulado')"
                                    class="flex flex-col items-start gap-0.5"
                                >
                                    <UBadge
                                        :label="presentacionSat(row.original.sat, row.original.estado === 'anulado')!.etiqueta"
                                        :icon="presentacionSat(row.original.sat, row.original.estado === 'anulado')!.icono"
                                        :color="presentacionSat(row.original.sat, row.original.estado === 'anulado')!.color"
                                        variant="subtle"
                                        size="sm"
                                        class="rounded-full"
                                    />
                                    <span class="text-xs text-muted">{{ presentacionSat(row.original.sat, row.original.estado === 'anulado')!.detalle }}</span>
                                </div>
                            </template>

                            <template #acciones-cell="{ row }">
                                <UDropdownMenu
                                    :items="menuFila.itemsDe(row.original)"
                                    :content="{ align: 'end' }"
                                >
                                    <UButton
                                        icon="i-lucide-ellipsis"
                                        color="neutral"
                                        variant="ghost"
                                        size="sm"
                                        :aria-label="`Más acciones del pago ${identidadPago(row.original)}`"
                                        data-prueba="menu-pago"
                                        @click.stop
                                    />
                                </UDropdownMenu>
                            </template>

                            <template #empty>
                                <UEmpty
                                    icon="i-lucide-search-x"
                                    :title="hayFiltros ? 'Ningún pago coincide' : vista === 'anulados' ? 'No hay pagos anulados' : 'Todavía no hay pagos'"
                                    :description="hayFiltros ? 'Prueba con otra búsqueda, fechas, método, caja, comprobante o SAT.' : undefined"
                                    :actions="hayFiltros ? [{ label: 'Limpiar filtros', icon: 'i-lucide-filter-x', color: 'neutral', variant: 'subtle', onClick: limpiarFiltros }] : undefined"
                                    variant="naked"
                                />
                            </template>
                        </UTable>
                    </UContextMenu>

                    <PaginacionCursor
                        v-model:limite="limite"
                        :pagina="lista.pagina.value"
                        :hay-anterior="lista.hayAnterior.value"
                        :hay-siguiente="lista.haySiguiente.value"
                        :cargando="lista.cargando.value"
                        :filas="lista.filas.value.length"
                        class="border-t border-(--ax-borde) px-3 py-2"
                        @anterior="lista.anterior"
                        @siguiente="lista.siguiente"
                    />
                </template>
            </template>
        </div>

        <PagoVistaRapida
            v-model:open="vistaAbierta"
            :pago-id="vistaId"
            :menu="pagoVista ? menuFila.itemsDe(pagoVista) : []"
            @cambiado="alHecho"
        />
        <PagoAccionesModales
            v-if="pagoAccion"
            v-model:accion="accion"
            :pago="pagoAccion"
            @hecho="alHecho"
        />
    </PanelPagina>
</template>
