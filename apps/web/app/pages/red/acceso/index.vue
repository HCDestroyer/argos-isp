<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { SelectItem, TableColumn } from '@nuxt/ui'

/**
 * Red › Red de acceso (tablero `Pend1203PuntosAcceso`, aprobado por el PM el 3 dic 2026; respuesta 9:
 * es la vista principal). Puertos PON y antenas lado a lado con las mismas columnas (router, tipo,
 * rango con su ocupación, servicios y estado) y el detalle a la derecha con «Editar», «Mover a otro
 * router» y «⋯». La vista por OLT, puerto y VLAN queda como detalle del puerto PON
 * (`/red/acceso/olts`). Datos: `GET /puntos-acceso` (`red_acceso.ver`, `contratos/antenas.md` §7).
 * En el teléfono (tablero `Pend1203AntenasMovil`), lista y ficha a pantalla completa.
 */
definePageMeta({ permiso: 'red_acceso.ver' })

useHead({ title: 'Red de acceso · ArgosIsp' })

const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()
const { empresas } = useEmpresaActiva()

const puntos = shallowRef<PuntoAcceso[]>([])
const cargando = ref(true)
const problema = ref<Problem | null>(null)

async function cargar() {
    cargando.value = true
    problema.value = null
    const r = await leerTodas(cursor => usePuntosAcceso().listar({}, cursor))
    cargando.value = false
    if (!r.ok) {
        problema.value = r.problema
        return
    }
    puntos.value = r.data.filas
    if (elegidoId.value === null && esEscritorio()) {
        elegidoId.value = filas.value[0]?.id ?? null
    }
}
onMounted(cargar)

/* Pestañas y filtros (en la URL, así «Atrás» vuelve igual). */
type Pestana = 'todos' | 'pon' | 'antena'
function textoQuery(valor: unknown): string {
    return typeof valor === 'string' ? valor : ''
}
const pestana = ref<Pestana>((['pon', 'antena'] as const).find(p => p === route.query.tipo) ?? 'todos')
const busqueda = ref(textoQuery(route.query.q))
const routerFiltro = ref(textoQuery(route.query.router) || 'todos')
const zonaFiltro = ref(textoQuery(route.query.zona) || 'todas')
const elegidoId = ref<number | null>(Number(route.query.punto) || null)

watch([pestana, busqueda, routerFiltro, zonaFiltro, elegidoId], () => {
    void router.replace({
        query: {
            ...(pestana.value !== 'todos' ? { tipo: pestana.value } : {}),
            ...(busqueda.value.trim() ? { q: busqueda.value.trim() } : {}),
            ...(routerFiltro.value !== 'todos' ? { router: routerFiltro.value } : {}),
            ...(zonaFiltro.value !== 'todas' ? { zona: zonaFiltro.value } : {}),
            ...(elegidoId.value ? { punto: String(elegidoId.value) } : {}),
        },
    })
})

const porFiltros = computed(() => {
    const texto = busqueda.value.trim().toLowerCase()
    return puntos.value
        .filter(p => routerFiltro.value === 'todos' || String(p.router_id) === routerFiltro.value)
        .filter(p => zonaFiltro.value === 'todas' || String(p.zona_id) === zonaFiltro.value)
        .filter(p => !texto || [p.etiqueta, p.router_nombre, p.antena?.marca, p.antena?.modelo, p.antena?.ssid, p.olt_nombre].some(v => v?.toLowerCase().includes(texto)))
})
const filas = computed(() => porFiltros.value.filter(p => pestana.value === 'todos' || p.tipo === pestana.value))
const pestanas = computed<PestanaItem[]>(() => [
    { label: 'Todos', value: 'todos', contador: porFiltros.value.length },
    { label: 'Puertos PON', value: 'pon', icon: ICONO_PON, contador: porFiltros.value.filter(p => p.tipo === 'pon').length },
    { label: 'Antenas', value: 'antena', icon: ICONO_ANTENA, contador: porFiltros.value.filter(p => p.tipo === 'antena').length },
])

const itemsRouter = computed<SelectItem[]>(() => [
    { label: 'Todos los routers', value: 'todos' },
    ...[...new Map(puntos.value.filter(p => p.router_id !== null).map(p => [p.router_id, p.router_nombre ?? `Router ${p.router_id}`])).entries()]
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(([id, nombre]) => ({ label: nombre, value: String(id) })),
])
const itemsZona = computed<SelectItem[]>(() => [
    { label: 'Zona', value: 'todas' },
    ...[...new Map(puntos.value.filter(p => p.zona_id !== null).map(p => [p.zona_id, p.zona_nombre ?? `Zona ${p.zona_id}`])).entries()]
        .map(([id, nombre]) => ({ label: nombre, value: String(id) })),
])

const elegido = computed(() => puntos.value.find(p => p.id === elegidoId.value) ?? null)
const nombreEmpresa = computed(() => empresas.value.find(e => e.id === elegido.value?.empresa_id)?.nombre_comercial ?? null)

const columnas: TableColumn<PuntoAcceso>[] = [
    { id: 'punto', header: 'Punto de acceso', meta: { class: { td: 'min-w-56 max-w-72' } } },
    { id: 'router', header: 'Router' },
    { id: 'tipo', header: 'Tipo' },
    { id: 'rango', header: 'Rango de IP', meta: { class: { td: 'w-44' } } },
    { id: 'servicios', header: 'Servicios', meta: { class: { th: 'text-end', td: 'text-end' } } },
    { id: 'estado', header: 'Estado' },
]
const metaFilas = metaFilaElegida<PuntoAcceso>(p => p.id === elegidoId.value)

function elegir(id: number) {
    elegidoId.value = id
}

/* Formulario, mover y lo que cambió. */
const formAbierto = ref(false)
const editando = ref<PuntoAcceso | null>(null)
const moverAbierto = ref(false)

function nuevaAntena() {
    editando.value = null
    formAbierto.value = true
}
function editar() {
    editando.value = elegido.value
    formAbierto.value = true
}

function reemplazar(punto: PuntoAcceso) {
    const existe = puntos.value.some(p => p.id === punto.id)
    puntos.value = existe ? puntos.value.map(p => (p.id === punto.id ? punto : p)) : [...puntos.value, punto]
    elegidoId.value = punto.id
    // La clave se anota desde el formulario abierto: su versión sigue a la nueva.
    if (editando.value?.id === punto.id) {
        editando.value = punto
    }
}

async function alCambiar(punto: PuntoAcceso | null) {
    if (punto) {
        reemplazar(punto)
        return
    }
    elegidoId.value = null
    await cargar()
}

function alMover(movimiento: MovimientoPuntoAcceso, routerNuevo: string | null) {
    const punto = elegido.value
    void cargar()
    if (movimiento.estado !== 'en_curso') {
        return
    }
    seguirMovimientoIsla(movimiento.id, punto?.etiqueta ?? 'el punto', routerNuevo, () => void cargar())
}

const oltsAbierto = ref(false)
</script>

<template>
    <PanelPagina
        id="red-acceso"
        titulo="Red de acceso"
        icono="i-lucide-cable"
        descripcion="Por dónde llega cada cliente: puertos PON y antenas, con su router, su rango y sus servicios"
    >
        <template #acciones>
            <UButton
                v-if="puede('olts.crear') || puede('olts.editar')"
                label="Agregar OLT"
                icon="i-lucide-plus"
                color="neutral"
                variant="outline"
                class="rounded-full"
                data-prueba="agregar-olt"
                @click="oltsAbierto = true"
            />
        </template>
        <template #accion-principal>
            <UButton
                v-if="puede('antenas.crear')"
                label="Agregar antena"
                :icon="ICONO_ANTENA"
                size="lg"
                class="glow-brand rounded-full px-5"
                data-prueba="agregar-antena"
                @click="nuevaAntena"
            />
        </template>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />

        <div
            v-else
            class="grid min-w-0 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_21.25rem]"
        >
            <!-- Lista: PON y antenas lado a lado. -->
            <section
                class="surface-card min-w-0 flex-col overflow-hidden rounded-isla lg:flex lg:min-h-0"
                :class="elegido ? 'hidden' : 'flex'"
                aria-label="Puntos de acceso"
                data-prueba="lista-puntos"
            >
                <div class="flex flex-wrap items-center gap-2 p-3 sm:px-4">
                    <Pestanas
                        v-model="pestana"
                        :items="pestanas"
                        etiqueta="Tipo de punto"
                        data-prueba="pestanas-puntos"
                    />
                    <span class="hidden flex-1 sm:block" />
                    <UInput
                        v-model="busqueda"
                        icon="i-lucide-search"
                        placeholder="Buscar punto o router…"
                        aria-label="Buscar punto o router"
                        class="w-full sm:w-48"
                        :ui="{ base: 'rounded-full' }"
                        data-prueba="buscar-punto"
                    />
                    <USelect
                        v-model="routerFiltro"
                        :items="itemsRouter"
                        icon="i-lucide-server"
                        aria-label="Router"
                        class="min-w-40"
                    />
                    <USelect
                        v-model="zonaFiltro"
                        :items="itemsZona"
                        icon="i-lucide-map"
                        aria-label="Zona"
                        class="min-w-28"
                    />
                </div>

                <USkeleton
                    v-if="cargando && !puntos.length"
                    class="mx-4 mb-4 h-60"
                />
                <template v-else>
                    <UTable
                        :data="filas"
                        :columns="columnas"
                        :meta="metaFilas"
                        class="hidden min-h-0 flex-1 lg:block"
                        :ui="{ th: 'px-4 py-2.5', td: 'px-4 py-3' }"
                        data-prueba="tabla-puntos"
                        @select="(_e: Event, fila: { original: PuntoAcceso }) => elegir(fila.original.id)"
                    >
                        <template #punto-cell="{ row }">
                            <span
                                class="flex min-w-0 items-center gap-2.5"
                                :data-punto="row.original.id"
                            >
                                <span class="pastilla-icono size-9 shrink-0 rounded-xl bg-(--ax-panel) text-muted">
                                    <UIcon
                                        :name="iconoPunto(row.original)"
                                        class="size-4"
                                    />
                                </span>
                                <span class="flex min-w-0 flex-col">
                                    <span class="truncate font-semibold text-highlighted">{{ row.original.etiqueta }}</span>
                                    <span class="truncate text-xs text-muted">{{ subtituloPunto(row.original) }}</span>
                                </span>
                            </span>
                        </template>
                        <template #router-cell="{ row }">
                            <span class="text-sm">{{ row.original.router_nombre ?? 'Sin router' }}</span>
                        </template>
                        <template #tipo-cell="{ row }">
                            <UBadge
                                :label="tipoPunto(row.original)"
                                :icon="iconoPunto(row.original)"
                                color="neutral"
                                variant="soft"
                            />
                        </template>
                        <template #rango-cell="{ row }">
                            <RangoOcupacion
                                :ocupacion="row.original.ocupacion"
                                :cidr="textoRango(row.original)"
                                compacta
                            />
                        </template>
                        <template #servicios-cell="{ row }">
                            <span class="font-semibold text-highlighted tabular-nums">{{ formatearEntero(row.original.servicios) }}</span>
                        </template>
                        <template #estado-cell="{ row }">
                            <UBadge
                                :label="estadoPunto(row.original).label"
                                :icon="estadoPunto(row.original).icon"
                                :color="estadoPunto(row.original).color"
                                variant="soft"
                            />
                        </template>
                        <template #empty>
                            <UEmpty
                                icon="i-lucide-cable"
                                title="Sin puntos de acceso aquí"
                                :description="puntos.length ? 'Ninguno coincide con los filtros.' : 'Agrega una antena o trae las OLT de SmartOLT.'"
                                variant="naked"
                            />
                        </template>
                    </UTable>

                    <!-- Teléfono: tarjetas con rango y ocupación (tablero AntenasMovil). -->
                    <ul
                        class="flex flex-col lg:hidden"
                        data-prueba="lista-puntos-movil"
                    >
                        <li
                            v-for="punto in filas"
                            :key="punto.id"
                            class="border-t border-(--ax-borde)"
                        >
                            <UButton
                                color="neutral"
                                variant="ghost"
                                block
                                class="flex-col items-stretch gap-2 rounded-none px-4 py-3 text-start"
                                :data-punto="punto.id"
                                @click="elegir(punto.id)"
                            >
                                <span class="flex items-center gap-2.5">
                                    <span class="pastilla-icono size-9 shrink-0 rounded-xl bg-(--ax-panel) text-muted">
                                        <UIcon
                                            :name="iconoPunto(punto)"
                                            class="size-4"
                                        />
                                    </span>
                                    <span class="flex min-w-0 flex-1 flex-col">
                                        <span class="truncate font-semibold text-highlighted">{{ punto.etiqueta }}</span>
                                        <span class="truncate text-xs text-muted">{{ punto.router_nombre ?? 'Sin router' }} · {{ tipoPunto(punto) }} · {{ formatearEntero(punto.servicios) }} servicios</span>
                                    </span>
                                    <UBadge
                                        v-if="!punto.activo || punto.movimiento_en_curso_id"
                                        :label="estadoPunto(punto).label"
                                        :icon="estadoPunto(punto).icon"
                                        :color="estadoPunto(punto).color"
                                        variant="soft"
                                        size="sm"
                                    />
                                </span>
                                <RangoOcupacion
                                    :ocupacion="punto.ocupacion"
                                    :cidr="textoRango(punto)"
                                />
                            </UButton>
                        </li>
                        <li
                            v-if="!filas.length"
                            class="px-4 py-8 text-center text-sm text-muted"
                        >
                            Sin puntos de acceso aquí.
                        </li>
                    </ul>
                </template>

                <p class="mt-auto flex items-center gap-1.5 border-t border-(--ax-borde) px-4 py-3 text-xs text-muted">
                    <UIcon
                        name="i-lucide-info"
                        class="size-4 shrink-0"
                    />
                    Puertos PON y antenas funcionan igual: cuelgan de un router, pueden tener su propio rango y se mueven con sus clientes.
                </p>
            </section>

            <!-- Detalle. -->
            <PuntoAccesoDetalle
                v-if="elegido"
                :punto="elegido"
                :empresa="nombreEmpresa"
                class="lg:min-h-0"
                @editar="editar"
                @mover="moverAbierto = true"
                @cambiado="alCambiar"
                @volver="elegidoId = null"
            />
            <section
                v-else
                class="surface-card hidden flex-col items-center justify-center gap-2 rounded-isla p-6 text-center text-sm text-muted lg:flex"
            >
                <UIcon
                    name="i-lucide-mouse-pointer-click"
                    class="size-6"
                />
                Elige un punto de la lista para ver su rango, equipo y servicios.
            </section>
        </div>

        <AntenaSlideover
            v-if="puede('antenas.crear') || puede('antenas.editar')"
            v-model:open="formAbierto"
            :punto="editando"
            :puntos="puntos"
            @guardado="reemplazar"
        />
        <PuntoMoverSlideover
            v-if="elegido && puede('puntos_acceso.mover_router')"
            v-model:open="moverAbierto"
            :punto="elegido"
            :puntos="puntos"
            @movido="alMover"
        />
        <OltsSlideover
            v-if="puede('olts.crear') || puede('olts.editar')"
            v-model:open="oltsAbierto"
            @cambiado="cargar"
        />
    </PanelPagina>
</template>
