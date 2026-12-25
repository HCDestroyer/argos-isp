<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { h } from 'vue'

definePageMeta({ permiso: 'clientes.ver' })

useHead({ title: 'Clientes · ArgosIsp' })

/*
 * Lista de clientes con la búsqueda avanzada aprobada por el PM el 16 dic (tableros
 * `Busqueda1216Simple`, `Busqueda1216Avanzada`, `Busqueda1216Resultados` y `Busqueda1216Movil`),
 * sobre la lista con búsqueda y filtros fijos (`ListaFija`, patrón `Aud1216Listas`):
 * - la caja encuentra además por dirección y por número de factura o recibo; cada fila dice por qué
 *   coincidió y una factura exacta sale arriba con «Abrir factura» (Enter);
 * - «Búsqueda avanzada» abre el panel lateral de criterios (en el teléfono, «Filtros (n)» abre la
 *   misma hoja a pantalla completa); los criterios quedan como chips con contador, Limpiar,
 *   Guardar, Compartir y Exportar; «Guardadas» lista las mías y las del equipo;
 * - las 4 tarjetas de arriba se quitaron (recomendación 8): las pestañas son los atajos.
 * La URL lleva todos los criterios: «Compartir» copia el enlace y «Atrás» vuelve a la misma búsqueda.
 */

const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()
const clientesApi = useClientes()
const busquedasApi = useBusquedasGuardadas()
const empresaActiva = useEmpresaActiva()
const toast = useToast()

const filtros = reactive<EstadoFiltrosClientes>(leerFiltrosClientes(route.query))

interface Opcion {
    id: number
    nombre: string
}

const zonas = shallowRef<Opcion[]>([])
const routers = shallowRef<Opcion[]>([])
const planes = shallowRef<Opcion[]>([])
const campos = shallowRef<{ clave: string, etiqueta: string }[]>([])

const verZonas = computed(() => puede('zonas.ver'))
const verRouters = computed(() => puede('routers.ver'))
const verPlanes = computed(() => puede('planes.ver'))
const puedeGuardar = computed(() => puede('busquedas.guardar'))
const puedeExportar = computed(() => puede('clientes.exportar'))

const empresas = computed<Opcion[]>(() => empresaActiva.empresas.value.map(e => ({ id: e.id, nombre: e.nombre_comercial })))
const nombreEmpresa = computed(() => empresaActiva.empresa.value?.nombre_comercial ?? (empresas.value.length === 1 ? empresas.value[0]?.nombre ?? null : null))

const nombresZona = computed(() => new Map(zonas.value.map(z => [z.id, z.nombre])))

const nombres = computed<NombresCriterios>(() => ({
    zona: id => nombresZona.value.get(id) ?? `Zona ${id}`,
    router: id => routers.value.find(r => r.id === id)?.nombre ?? `Router ${id}`,
    plan: id => planes.value.find(p => p.id === id)?.nombre ?? `Plan ${id}`,
    empresa: id => empresas.value.find(e => e.id === id)?.nombre ?? `Empresa ${id}`,
    campo: clave => campos.value.find(c => c.clave === clave)?.etiqueta ?? clave,
}))

const criterios = computed(() => criteriosClientes(filtros, nombres.value))
const hayFiltros = computed(() => hayFiltrosClientes(filtros))
const acceso = computed(() => accesoRapidoClientes(filtros))
const busqueda = computed(() => filtros.q.trim())

/** Pestañas segmentadas de la tarjeta (atajos de los criterios de estado y deuda). */
const pestanas: { acceso: AccesoRapidoClientes, etiqueta: string }[] = [
    { acceso: 'todos', etiqueta: 'Todos' },
    { acceso: 'al_dia', etiqueta: 'Al día' },
    { acceso: 'deuda', etiqueta: 'Con deuda' },
    { acceso: 'cortados', etiqueta: 'Suspendidos' },
]

/* Lista: la página de la API trae además la factura exacta (solo con `q`, primera página). */
const facturaExacta = shallowRef<FacturaExactaCliente | null>(null)
const limite = useLimiteLista('clientes')
const lista = usePaginacionCursor(async (cursor) => {
    const resultado = await clientesApi.listar({ ...filtrosApiClientes(filtros), limit: limite.value }, cursor)
    if (!cursor) {
        facturaExacta.value = resultado.ok ? (resultado.data.factura_exacta ?? null) : null
    }
    return resultado
})
watch(limite, () => void lista.recargar())

/* Contador de la barra de criterios (`GET /clientes/contar`): sin número si no se pudo leer. */
const total = ref<number | null>(null)
const contando = ref(false)
let pedidoConteo = 0

async function contar() {
    const actual = ++pedidoConteo
    if (!hayFiltros.value) {
        total.value = null
        contando.value = false
        return
    }
    contando.value = true
    const resultado = await clientesApi.contar(filtrosApiClientes(filtros))
    if (actual !== pedidoConteo) {
        return
    }
    contando.value = false
    total.value = resultado.ok ? resultado.data : null
}

/* Teléfono: «Filtros (n)» cuenta los criterios puestos. */
const filtrosPuestos = computed(() => criterios.value.length)

const columnas = computed<TableColumn<Cliente>[]>(() => {
    const base: TableColumn<Cliente>[] = [
        { accessorKey: 'nombre', header: 'Cliente' },
        { id: 'porque', header: () => h('span', {}, ['Dirección', h('span', { class: 'font-normal normal-case text-muted' }, ' · o por qué coincide')]), meta: SOLO_ANCHO },
        { accessorKey: 'telefono', header: 'Teléfono', meta: SOLO_ESCRITORIO },
    ]
    if (verZonas.value) {
        base.push({ accessorKey: 'zona_id', header: 'Zona', meta: SOLO_ESCRITORIO })
    }
    base.push({ id: 'servicios', header: 'Servicios', meta: SOLO_ANCHO })
    // Teléfono: tarjeta sin botones (tablero `Busqueda1216Movil`); Cobrar va en la vista rápida y el menú.
    base.push({ id: 'acciones', header: () => h('span', { class: 'sr-only' }, 'Acciones'), meta: { class: { td: 'hidden w-0 text-end sm:table-cell', th: 'hidden w-0 sm:table-cell' } } })
    return base
})

/** Estados con servicios, en el orden de urgencia (el que pide acción primero). */
const ORDEN_ESTADOS: EstadoServicio[] = ['suspendido', 'limitado', 'activo', 'pendiente_instalacion', 'retirado']

function estadosDe(cliente: Cliente): { estado: EstadoServicio, cantidad: number }[] {
    const resumen = cliente.servicios_resumen
    if (!resumen) {
        return []
    }
    return ORDEN_ESTADOS.filter(e => resumen[e] > 0).map(e => ({ estado: e, cantidad: resumen[e] }))
}

/** «Debe Q 600.00 · la más vieja venció hace 74 días»; nada si no se pudo leer o no debe. */
function textoDeuda(cliente: Cliente): string | null {
    if (cliente.saldo === null || cliente.saldo === undefined || Number(cliente.saldo) <= 0) {
        return null
    }
    const debe = `Debe ${formatearQuetzales(cliente.saldo)}`
    if (cliente.deuda_dias === null || cliente.deuda_dias === undefined) {
        return debe
    }
    return `${debe} · la más vieja venció hace ${cliente.deuda_dias} ${cliente.deuda_dias === 1 ? 'día' : 'días'}`
}

/** Teléfono (tablero `Busqueda1216Movil`): «debe Q 600.00 · 74 días». */
function textoDeudaCorto(cliente: Cliente): string | null {
    if (cliente.saldo === null || cliente.saldo === undefined || Number(cliente.saldo) <= 0) {
        return null
    }
    const debe = `debe ${formatearQuetzales(cliente.saldo)}`
    return cliente.deuda_dias === null || cliente.deuda_dias === undefined ? debe : `${debe} · ${cliente.deuda_dias} ${cliente.deuda_dias === 1 ? 'día' : 'días'}`
}

/**
 * Por qué está la fila: la coincidencia con la caja que la explica (la primera que no es el nombre,
 * que ya se ve) o, con el criterio «Dirección contiene», la dirección del cliente con lo buscado
 * resaltado. `null` = se muestra la dirección sin más.
 */
function porqueDe(cliente: Cliente): { coincidencia: CoincidenciaCliente, busqueda: string } | null {
    const deCaja = (cliente.coincidencias ?? []).find(c => c.campo !== 'nombre')
    if (deCaja) {
        return { coincidencia: deCaja, busqueda: busqueda.value }
    }
    const direccion = filtros.direccion.trim()
    if (direccion && filtros.direccionEn !== 'servicio' && cliente.direccion && partesResaltadas(cliente.direccion, direccion).some(p => p.resaltado)) {
        return { coincidencia: { campo: 'direccion', etiqueta: 'Dirección', texto: cliente.direccion, servicio_id: null, factura_id: null }, busqueda: direccion }
    }
    return null
}

/*
 * Acciones de cada fila (iconos con tooltip y menú contextual con clic derecho) y vista rápida
 * lateral (maestro-detalle): clic en la fila fuera del nombre.
 */
const vistaAbierta = ref(false)
const vistaCliente = shallowRef<Cliente | null>(null)

function abrirVista(cliente: Cliente) {
    vistaCliente.value = cliente
    vistaAbierta.value = true
}

function accionesCliente(cliente: Cliente): AccionFila[] {
    const acciones: AccionFila[] = [
        { etiqueta: 'Vista rápida', icono: ICONOS.vistaRapida, alElegir: () => abrirVista(cliente), soloMenu: true, grupo: 'Ver' },
        { etiqueta: 'Abrir ficha del cliente', icono: ICONOS.abrir, to: `/clientes/${cliente.id}`, soloMenu: true, grupo: 'Ver' },
        { etiqueta: 'Estado de cuenta', icono: 'i-lucide-receipt-text', to: `/clientes/${cliente.id}?tab=cuenta`, soloMenu: true, grupo: 'Ver' },
    ]
    if (puede('pagos.registrar')) {
        acciones.push({ etiqueta: 'Cobrar a este cliente', icono: ICONOS.cobrar, to: `/cobro?cliente=${cliente.id}`, soloMenu: true, grupo: 'Cobro' })
    }
    if (puede('promesas.crear') && puede('servicios.ver')) {
        acciones.push({ etiqueta: 'Promesa de pago', icono: 'i-lucide-hand', alElegir: () => abrirVista(cliente), soloMenu: true, grupo: 'Cobro' })
    }
    if (puede('clientes.editar')) {
        acciones.push({ etiqueta: 'Editar datos del cliente', icono: ICONOS.editar, to: `/clientes/${cliente.id}/editar`, soloMenu: true, grupo: 'Cliente' })
    }
    if (puede('servicios.crear')) {
        acciones.push({ etiqueta: 'Agregar servicio', icono: ICONOS.crear, to: `/clientes/${cliente.id}?tab=servicios&nuevo_servicio=1`, soloMenu: true, grupo: 'Cliente' })
    }
    return acciones
}

const menuFila = useMenuFila(accionesCliente)

function alElegirFila(_evento: Event, fila: { original: Cliente }) {
    abrirVista(fila.original)
}

/*
 * URL ↔ filtros. Escribir en la caja reemplaza la entrada del historial; aplicar criterios (panel,
 * chips, pestañas, guardadas) agrega una, así «Atrás» vuelve a la búsqueda anterior.
 */
const textoUrl = (query: Record<string, unknown>) => JSON.stringify(query)
let ultimaUrl = textoUrl(queryFiltrosClientes(filtros))

async function aplicarFiltros(modo: 'push' | 'replace' = 'push') {
    const query = queryFiltrosClientes(filtros)
    const texto = textoUrl(query)
    if (texto !== ultimaUrl) {
        ultimaUrl = texto
        await (modo === 'push' ? router.push({ query }) : router.replace({ query }))
    }
    await Promise.all([lista.recargar(), contar()])
}

watch(() => route.query, (query) => {
    const leidos = leerFiltrosClientes(query)
    const texto = textoUrl(queryFiltrosClientes(leidos))
    if (texto === ultimaUrl) {
        return
    }
    // «Atrás» o un enlace a otra búsqueda: la pantalla toma lo de la URL.
    ultimaUrl = texto
    Object.assign(filtros, leidos)
    void lista.recargar()
    void contar()
})

let temporizador: ReturnType<typeof setTimeout> | undefined
watch(() => filtros.q, () => {
    clearTimeout(temporizador)
    temporizador = setTimeout(() => void aplicarFiltros('replace'), 300)
})
onBeforeUnmount(() => clearTimeout(temporizador))
// Al salir (clic en un cliente a menos de 300 ms de escribir) la búsqueda pendiente no debe
// escribirse en la URL: `router.replace({ query })` sobre `/clientes` cancelaba la navegación a la
// ficha, que en `nuxt dev` tarda en cargar sus módulos (`tests/e2e/lealtad.spec.ts` en CI).
// `onBeforeUnmount` llega tarde: la lista sigue montada hasta que la ficha termina de cargar.
onBeforeRouteLeave(() => {
    clearTimeout(temporizador)
})

function poner(nuevos: EstadoFiltrosClientes) {
    clearTimeout(temporizador)
    Object.assign(filtros, clonarFiltrosClientes(nuevos))
    void aplicarFiltros('push')
}

function limpiarFiltros() {
    poner(filtrosClientesVacios())
}

function quitarCriterio(criterio: CriterioCliente) {
    const nuevos = clonarFiltrosClientes(filtros)
    criterio.quitar(nuevos)
    poner(nuevos)
}

function elegirAcceso(elegido: AccesoRapidoClientes) {
    poner(aplicarAccesoRapidoClientes(filtros, elegido))
}

/* Caja de búsqueda: ayuda al enfocarla vacía; Enter abre la factura exacta. */
const cajaEnfocada = ref(false)
const ayudaVisible = computed(() => cajaEnfocada.value && !filtros.q)

function alEnter() {
    // La API solo da la factura exacta con `facturas.ver`; se comprueba igual antes de abrirla.
    if (facturaExacta.value && !lista.cargando.value && puede('facturas.ver')) {
        void navigateTo(`/facturas/${facturaExacta.value.id}`)
    }
}

const clienteFactura = computed(() => (facturaExacta.value ? lista.filas.value.find(c => c.id === facturaExacta.value?.cliente_id) ?? null : null))

/* Búsqueda avanzada (panel lateral; hoja a pantalla completa en el teléfono). */
const avanzadaAbierta = ref(false)

function abrirAvanzada() {
    cajaEnfocada.value = false
    avanzadaAbierta.value = true
}

/* Guardar, Guardadas y gestionar. */
const guardadas = shallowRef<BusquedaGuardada[]>([])
const cargandoGuardadas = ref(false)
const errorGuardadas = ref(false)
const guardarAbierto = ref(false)
const gestionarAbierto = ref(false)
const criteriosAGuardar = shallowRef<CriteriosBusqueda>({})
const nombreSugerido = ref('')

async function cargarGuardadas() {
    cargandoGuardadas.value = true
    const resultado = await busquedasApi.listar('clientes')
    cargandoGuardadas.value = false
    errorGuardadas.value = !resultado.ok
    guardadas.value = resultado.ok ? resultado.data : []
}

function abrirGuardar(desde: EstadoFiltrosClientes = filtros) {
    const api = filtrosApiClientes(desde)
    delete api.limit
    criteriosAGuardar.value = { ...api }
    nombreSugerido.value = criteriosClientes(desde, nombres.value).slice(0, 3).map(c => `${c.etiqueta} ${c.valor}`).join(' · ')
    guardarAbierto.value = true
}

function guardarDesdeAvanzada(desde: EstadoFiltrosClientes) {
    poner(desde)
    avanzadaAbierta.value = false
    abrirGuardar(desde)
}

function alGuardar(guardada: BusquedaGuardada) {
    toast.add({ title: 'Búsqueda guardada', description: `«${guardada.nombre}» está en Guardadas.`, color: 'success', icon: 'i-lucide-bookmark' })
    void cargarGuardadas()
}

function elegirGuardada(guardada: BusquedaGuardada) {
    poner(filtrosDesdeCriterios(guardada.criterios))
}

/* Compartir: copia el enlace con los criterios. */
async function compartir() {
    const enlace = new URL(router.resolve({ path: '/clientes', query: queryFiltrosClientes(filtros) }).href, window.location.origin).toString()
    try {
        await navigator.clipboard.writeText(enlace)
        toast.add({ title: 'Enlace copiado', description: 'Quien lo abra ve los mismos criterios, con lo que su permiso le deja ver.', color: 'success', icon: 'i-lucide-link' })
    }
    catch {
        toast.add({ title: 'No se pudo copiar el enlace', description: enlace, color: 'warning', icon: 'i-lucide-link' })
    }
}

/* Exportar (`clientes.exportar`). */
const exportarAbierto = ref(false)
const filtrosExportar = computed(() => {
    const api = filtrosApiClientes(filtros)
    delete api.limit
    return api
})

onMounted(async () => {
    void lista.recargar()
    void contar()
    void cargarGuardadas()
    const [resultadoZonas, resultadoRouters, resultadoPlanes, resultadoCampos] = await Promise.all([
        verZonas.value ? useZonas().listar() : null,
        verRouters.value ? useRouters().listar() : null,
        verPlanes.value ? usePlanes().listar() : null,
        useCamposPersonalizados().listar(true),
    ])
    if (resultadoZonas?.ok) {
        zonas.value = resultadoZonas.data.map(z => ({ id: z.id, nombre: z.nombre }))
    }
    if (resultadoRouters?.ok) {
        routers.value = resultadoRouters.data.data.map(r => ({ id: r.id, nombre: r.nombre }))
    }
    if (resultadoPlanes?.ok) {
        planes.value = resultadoPlanes.data.data.map(p => ({ id: p.id, nombre: p.nombre }))
    }
    if (resultadoCampos.ok) {
        campos.value = resultadoCampos.data.map(c => ({ clave: c.clave, etiqueta: c.etiqueta }))
    }
})
</script>

<template>
    <PanelPagina
        id="clientes"
        titulo="Clientes"
        icono="i-lucide-users"
        sin-descripcion
    >
        <template #accion-principal>
            <UButton
                v-if="puede('clientes.crear')"
                to="/clientes/nuevo"
                icon="i-lucide-plus"
                label="Nuevo cliente"
                size="lg"
                class="glow-brand rounded-full px-5"
                data-prueba="nuevo-cliente"
            />
        </template>

        <ListaFija
            hoja-filtros
            :filtros-activos="filtrosPuestos"
            etiqueta="Buscar y filtrar clientes"
            @abrir-filtros="abrirAvanzada"
        >
            <!-- Pestañas: atajos de estado y deuda (las 4 tarjetas se quitaron, recomendación 8). -->
            <template #antes>
                <div
                    class="flex gap-0.5 rounded-xl bg-(--ax-panel) p-0.5"
                    role="group"
                    aria-label="Filtrar por estado de cuenta"
                    data-prueba="pestanas-clientes"
                >
                    <UButton
                        v-for="pestanaLista in pestanas"
                        :key="pestanaLista.acceso"
                        :label="pestanaLista.etiqueta"
                        color="neutral"
                        variant="ghost"
                        :aria-pressed="acceso === pestanaLista.acceso"
                        size="sm"
                        class="rounded-lg"
                        :class="acceso === pestanaLista.acceso ? 'bg-(--ax-tarjeta) font-semibold text-primary shadow-sm' : 'text-muted'"
                        :data-acceso="pestanaLista.acceso"
                        @click="elegirAcceso(pestanaLista.acceso)"
                    />
                </div>
            </template>

            <template #busqueda>
                <div class="relative">
                    <UInput
                        v-model="filtros.q"
                        icon="i-lucide-search"
                        placeholder="Nombre, NIT, teléfono, dirección, factura o IP…"
                        aria-label="Buscar clientes por nombre, NIT, teléfono, dirección, factura, usuario PPP o IP"
                        class="w-full"
                        :ui="{ base: 'rounded-full' }"
                        :loading="lista.cargando.value"
                        @focus="cajaEnfocada = true"
                        @blur="cajaEnfocada = false"
                        @keydown.enter.prevent="alEnter"
                        @keydown.esc="cajaEnfocada = false"
                    >
                        <template
                            v-if="filtros.q"
                            #trailing
                        >
                            <UButton
                                icon="i-lucide-x"
                                color="neutral"
                                variant="link"
                                size="sm"
                                aria-label="Borrar búsqueda"
                                @click="filtros.q = ''"
                            />
                        </template>
                    </UInput>
                    <ClientesAyudaBusqueda
                        v-if="ayudaVisible"
                        class="absolute inset-x-0 top-full z-30 mt-2 sm:w-[29rem]"
                        @avanzada="abrirAvanzada"
                    />
                </div>
            </template>

            <template #junto>
                <BusquedasGuardadasMenu
                    :busquedas="guardadas"
                    :cargando="cargandoGuardadas"
                    :error="errorGuardadas"
                    :puede-guardar="puedeGuardar"
                    :hay-criterios="hayFiltros"
                    @elegir="elegirGuardada"
                    @guardar="abrirGuardar()"
                    @gestionar="gestionarAbierto = true"
                    @reintentar="cargarGuardadas"
                />
                <UButton
                    label="Búsqueda avanzada"
                    icon="i-lucide-sliders-horizontal"
                    color="primary"
                    :variant="criterios.length ? 'subtle' : 'outline'"
                    class="hidden shrink-0 rounded-full sm:inline-flex"
                    :class="criterios.length ? '' : 'text-default ring-(--ax-borde)'"
                    aria-haspopup="dialog"
                    data-prueba="busqueda-avanzada-abrir"
                    @click="abrirAvanzada"
                >
                    <template
                        v-if="criterios.length"
                        #trailing
                    >
                        <UBadge
                            :label="String(criterios.length)"
                            size="sm"
                            variant="solid"
                            class="rounded-full"
                            data-prueba="contador-filtros"
                        />
                    </template>
                </UButton>
                <span
                    v-if="hayFiltros && total !== null"
                    class="ms-auto text-sm text-muted sm:hidden"
                    data-prueba="total-telefono"
                >
                    <strong class="text-highlighted tabular-nums">{{ total.toLocaleString('en-US') }}</strong> {{ total === 1 ? 'cliente' : 'clientes' }}
                </span>
            </template>

            <template
                v-if="criterios.length || facturaExacta || (busqueda && total !== null)"
                #chips
            >
                <div class="flex flex-col gap-3">
                    <!-- Factura exacta: sale arriba con «Abrir factura» (Enter la abre) e «Ir al cliente». -->
                    <div
                        v-if="facturaExacta"
                        class="flex flex-col gap-3 rounded-xl bg-primary/5 p-3 ring ring-primary/20 sm:flex-row sm:items-center"
                        data-prueba="factura-exacta"
                    >
                        <span
                            class="pastilla-icono size-10 shrink-0 rounded-xl bg-(--ax-info-fondo) text-info"
                            aria-hidden="true"
                        >
                            <UIcon
                                name="i-lucide-receipt-text"
                                class="size-5"
                            />
                        </span>
                        <div class="flex min-w-0 flex-1 flex-col">
                            <p class="truncate font-semibold text-highlighted">
                                Factura {{ facturaExacta.numero }}
                                <span
                                    v-if="clienteFactura"
                                    class="text-sm font-normal text-muted"
                                > · {{ clienteFactura.nombre }}</span>
                            </p>
                            <p class="text-xs text-muted">
                                Coincide exacto con el número de la factura. Enter la abre.
                            </p>
                        </div>
                        <div class="flex shrink-0 gap-2">
                            <UButton
                                :to="`/clientes/${facturaExacta.cliente_id}`"
                                label="Ir al cliente"
                                icon="i-lucide-user"
                                color="neutral"
                                variant="outline"
                                size="sm"
                                class="rounded-full"
                            />
                            <UButton
                                v-if="puede('facturas.ver')"
                                :to="`/facturas/${facturaExacta.id}`"
                                label="Abrir factura"
                                icon="i-lucide-corner-down-left"
                                size="sm"
                                class="rounded-full"
                                data-prueba="abrir-factura-exacta"
                            />
                        </div>
                    </div>

                    <ClientesCriteriosBarra
                        v-if="criterios.length"
                        :criterios="criterios"
                        :total="total"
                        :contando="contando"
                        :puede-guardar="puedeGuardar"
                        :puede-exportar="puedeExportar"
                        @quitar="quitarCriterio"
                        @criterio="abrirAvanzada"
                        @limpiar="limpiarFiltros"
                        @guardar="abrirGuardar()"
                        @compartir="compartir"
                        @exportar="exportarAbierto = true"
                    />
                    <p
                        v-else-if="busqueda && total !== null && !facturaExacta"
                        class="hidden text-sm text-muted sm:block"
                        data-prueba="criterios-total"
                    >
                        <strong class="text-highlighted tabular-nums">{{ total.toLocaleString('en-US') }}</strong>
                        {{ total === 1 ? 'cliente coincide' : 'clientes coinciden' }} con «{{ busqueda }}»
                    </p>
                </div>
            </template>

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
                        class="@container min-h-0 flex-1"
                        :ui="{ thead: 'bg-(--ax-cabecera-tabla)', th: 'text-xs', td: 'py-3' }"
                        data-menu-contextual
                        @select="alElegirFila"
                        @contextmenu="menuFila.alContextmenu"
                    >
                        <template #nombre-cell="{ row }">
                            <!-- Nombre largo: hasta dos líneas, sin ensanchar la tabla. -->
                            <div class="flex max-w-[calc(100vw-4.5rem)] min-w-0 flex-col gap-0.5 sm:max-w-xs sm:min-w-40">
                                <div class="flex items-start gap-2">
                                    <ULink
                                        :to="`/clientes/${row.original.id}`"
                                        class="line-clamp-2 min-w-0 flex-1 font-semibold wrap-anywhere whitespace-normal text-highlighted hover:text-primary"
                                        :title="row.original.nombre"
                                    >
                                        {{ row.original.nombre }}
                                    </ULink>
                                    <!-- Teléfono: el estado va a la derecha del nombre. -->
                                    <EstadoServicioBadge
                                        v-if="estadosDe(row.original)[0]"
                                        :estado="estadosDe(row.original)[0]!.estado"
                                        class="shrink-0 sm:hidden"
                                    />
                                </div>
                                <span class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                                    <span class="font-mono">{{ row.original.codigo }}</span>
                                    <span class="hidden sm:inline">· alta {{ formatearFecha(row.original.created_at) }}</span>
                                    <span
                                        v-if="textoDeudaCorto(row.original)"
                                        class="sm:hidden"
                                    >· {{ textoDeudaCorto(row.original) }}</span>
                                    <UBadge
                                        v-if="row.original.tipo === 'empresa'"
                                        label="Empresa"
                                        color="neutral"
                                        variant="outline"
                                        size="sm"
                                    />
                                    <UBadge
                                        v-if="row.original.duplicado"
                                        :label="`Grupo ${row.original.duplicado.grupo_id} · ${row.original.duplicado.clientes.length} clientes`"
                                        icon="i-lucide-users"
                                        color="warning"
                                        variant="soft"
                                        size="sm"
                                        data-prueba="grupo-duplicado"
                                    />
                                </span>
                                <ClienteCoincidencia
                                    v-if="porqueDe(row.original)"
                                    v-bind="porqueDe(row.original)!"
                                    class="sm:hidden"
                                />
                            </div>
                        </template>

                        <template #porque-cell="{ row }">
                            <!-- Ancho fijo según el ancho de la tabla (`@container`), no de la ventana: con el menú
                                 abierto a 1280 px la tabla mide ~970 px y baja a 10rem, como la columna flexible del
                                 tablero `Busqueda1216Simple`. El texto se corta con «…» (título con la dirección
                                 completa) y la tabla nunca es más ancha que su tarjeta. -->
                            <div class="flex w-40 flex-col gap-0.5 @5xl:w-56 2xl:w-80">
                                <ClienteCoincidencia
                                    v-if="porqueDe(row.original)"
                                    v-bind="porqueDe(row.original)!"
                                />
                                <span
                                    v-else
                                    class="truncate text-sm"
                                    :title="row.original.direccion ?? undefined"
                                >{{ row.original.direccion ?? '—' }}</span>
                                <span
                                    v-if="textoDeuda(row.original)"
                                    class="truncate text-xs text-muted"
                                    data-prueba="fila-deuda"
                                >{{ textoDeuda(row.original) }}</span>
                            </div>
                        </template>

                        <template #telefono-cell="{ row }">
                            <div class="flex flex-col text-sm">
                                <span class="whitespace-nowrap tabular-nums">{{ row.original.telefono ?? '—' }}</span>
                                <span
                                    v-if="row.original.movil"
                                    class="text-xs whitespace-nowrap text-muted"
                                >{{ row.original.movil }}</span>
                            </div>
                        </template>

                        <template #zona_id-cell="{ row }">
                            {{ row.original.zona_id ? (nombresZona.get(row.original.zona_id) ?? `Zona ${row.original.zona_id}`) : '—' }}
                        </template>

                        <template #servicios-cell="{ row }">
                            <div
                                class="flex flex-col items-start gap-1"
                                data-prueba="fila-servicios"
                            >
                                <UBadge
                                    v-for="item in estadosDe(row.original)"
                                    :key="item.estado"
                                    :label="item.cantidad > 1 ? `${ESTADOS_SERVICIO[item.estado].etiqueta} · ${item.cantidad}` : ESTADOS_SERVICIO[item.estado].etiqueta"
                                    :icon="ESTADOS_SERVICIO[item.estado].icono"
                                    :color="ESTADOS_SERVICIO[item.estado].color"
                                    variant="soft"
                                    size="sm"
                                    class="rounded-full"
                                />
                                <span
                                    v-if="row.original.servicios_resumen && !estadosDe(row.original).length"
                                    class="text-xs text-muted"
                                >Sin servicios</span>
                            </div>
                        </template>

                        <template #acciones-cell="{ row }">
                            <div class="flex items-center justify-end gap-1">
                                <UButton
                                    v-if="puede('pagos.registrar')"
                                    :to="`/cobro?cliente=${row.original.id}`"
                                    :icon="ICONOS.cobrar"
                                    label="Cobrar"
                                    color="neutral"
                                    variant="outline"
                                    size="sm"
                                    class="rounded-full"
                                    :aria-label="`Cobrar a ${row.original.nombre}`"
                                    :ui="{ label: 'hidden md:inline' }"
                                />
                                <UDropdownMenu
                                    :items="menuFila.itemsDe(row.original)"
                                    :content="{ align: 'end' }"
                                >
                                    <UButton
                                        icon="i-lucide-ellipsis"
                                        color="neutral"
                                        variant="ghost"
                                        size="sm"
                                        :aria-label="`Más acciones: ${row.original.nombre}`"
                                        data-prueba="acciones-cliente"
                                    />
                                </UDropdownMenu>
                            </div>
                        </template>

                        <template #empty>
                            <ClientesSinResultados
                                v-if="criterios.length && !lista.cargando.value"
                                :filtros="filtros"
                                :criterios="criterios"
                                :empresa="nombreEmpresa"
                                @quitar="quitarCriterio"
                                @quitar-busqueda="filtros.q = ''"
                                @limpiar="limpiarFiltros"
                            />
                            <UEmpty
                                v-else
                                icon="i-lucide-search-x"
                                :title="hayFiltros ? (busqueda ? `Ningún cliente coincide con «${busqueda}»` : 'Ningún cliente coincide') : 'Todavía no hay clientes'"
                                :description="hayFiltros ? 'Prueba con otra búsqueda: dirección, factura, teléfono o nombre.' : undefined"
                                :actions="hayFiltros ? [{ label: 'Limpiar', icon: 'i-lucide-filter-x', color: 'neutral', variant: 'subtle', onClick: limpiarFiltros }, { label: 'Búsqueda avanzada', icon: 'i-lucide-sliders-horizontal', color: 'neutral', variant: 'outline', onClick: abrirAvanzada }] : puede('clientes.crear') && !lista.cargando.value ? [{ label: 'Crear el primer cliente', icon: 'i-lucide-user-plus', to: '/clientes/nuevo' }] : undefined"
                                variant="naked"
                            />
                        </template>
                    </UTable>
                </UContextMenu>
            </template>

            <template
                v-if="!lista.problema.value"
                #pie
            >
                <PaginacionCursor
                    :pagina="lista.pagina.value"
                    :hay-anterior="lista.hayAnterior.value"
                    :hay-siguiente="lista.haySiguiente.value"
                    :cargando="lista.cargando.value"
                    :filas="lista.filas.value.length"
                    :limite="limite"
                    @update:limite="limite = $event"
                    @anterior="lista.anterior"
                    @siguiente="lista.siguiente"
                />
            </template>
        </ListaFija>

        <ClientesBusquedaAvanzada
            v-model:open="avanzadaAbierta"
            :filtros="filtros"
            :nombres="nombres"
            :zonas="verZonas ? zonas : []"
            :routers="verRouters ? routers : []"
            :planes="verPlanes ? planes : []"
            :empresas="empresas"
            :campos="campos"
            :puede-guardar="puedeGuardar"
            @aplicar="poner"
            @guardar="guardarDesdeAvanzada"
        />
        <BusquedaGuardarModal
            v-model:open="guardarAbierto"
            :criterios="criteriosAGuardar"
            :sugerido="nombreSugerido"
            :empresa="nombreEmpresa"
            @guardada="alGuardar"
        />
        <BusquedasGuardadasGestionar
            v-model:open="gestionarAbierto"
            :busquedas="guardadas"
            @cambio="cargarGuardadas"
        />
        <ClientesExportarModal
            v-model:open="exportarAbierto"
            :filtros="filtrosExportar"
            :total="total"
            :criterios="criterios.length"
        />
        <ClienteVistaRapida
            v-model:open="vistaAbierta"
            :cliente="vistaCliente"
            :nombre-zona="vistaCliente?.zona_id ? (nombresZona.get(vistaCliente.zona_id) ?? null) : null"
        />
    </PanelPagina>
</template>
