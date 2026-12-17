<script setup lang="ts">
import type { SelectItem, TableColumn } from '@nuxt/ui'
import { h } from 'vue'

definePageMeta({ permiso: 'servicios.ver' })

useHead({ title: 'Servicios · ArgosIsp' })

const route = useRoute()
const router = useRouter()
const { puede, enlace } = usePermisos()
const { conSelector: variasEmpresas, nombre: nombreEmpresa } = useEmpresaActiva()
const serviciosApi = useServicios()

/** Valor de los `USelect` para "sin filtro" (Reka UI no admite `''` como valor de un ítem). */
const TODOS = 'todos'

function textoQuery(valor: unknown): string {
    return typeof valor === 'string' ? valor : ''
}

function estadoQuery(valor: unknown): EstadoServicio | typeof TODOS {
    const texto = textoQuery(valor)
    return esEstadoServicio(texto) ? texto : TODOS
}

function idQuery(valor: unknown): number {
    const id = Number(textoQuery(valor))
    return Number.isInteger(id) && id > 0 ? id : 0
}

const busqueda = ref(textoQuery(route.query.q))
const estado = ref<EstadoServicio | typeof TODOS>(estadoQuery(route.query.estado))
const routerId = ref(textoQuery(route.query.router) || TODOS)
const planId = ref(textoQuery(route.query.plan) || TODOS)
const clienteId = ref(idQuery(route.query.cliente))
/** «Ver los 120» desde un punto de acceso (Red › Red de acceso): `?punto=` → `punto_acceso_id`. */
const puntoId = ref(idQuery(route.query.punto))
/** «Ver sus servicios» desde una red IPv4 (Red e IPs, Direcciones IP): `?red=` → `red_ipv4_id`. */
const redId = ref(idQuery(route.query.red))
/** «Ver» desde Red › Direcciones IP: servicios con «IP pública pendiente» (`contratos/antenas.md` §4). */
const ipPublicaPendiente = ref(['1', 'true'].includes(textoQuery(route.query.ip_publica)))
const zonaId = ref(textoQuery(route.query.zona) || TODOS)
const conDeuda = ref(['1', 'true'].includes(textoQuery(route.query.deuda)))
const tipo = ref<TipoConexion | typeof TODOS>(esTipoConexion(route.query.tipo) ? route.query.tipo : TODOS)
/** Tipo de plan (`?tipo=` de la API); en la URL del panel es `tipo_plan` porque `tipo` ya es la conexión. */
const tipoPlan = ref<TipoPlan | typeof TODOS>(esTipoPlan(route.query.tipo_plan) ? route.query.tipo_plan : TODOS)
const itemsTipoPlan: SelectItem[] = [{ label: 'Todos los tipos de plan', value: TODOS }, ...ITEMS_TIPO_PLAN]

const itemsTipo = [
    { label: 'Todos los tipos', value: TODOS },
    ...(Object.keys(TIPOS_CONEXION) as TipoConexion[]).map(t => ({ label: TIPOS_CONEXION[t].etiqueta, value: t, icon: TIPOS_CONEXION[t].icono })),
]
const clienteElegido = shallowRef<Cliente | null>(null)

const verRouters = computed(() => puede('routers.ver'))
const verPlanes = computed(() => puede('planes.ver'))
const verZonas = computed(() => puede('zonas.ver'))

const routers = shallowRef<RouterNas[]>([])
const planes = shallowRef<Plan[]>([])
const zonas = shallowRef<Zona[]>([])

const itemsEstado: SelectItem[] = [
    { label: 'Todos menos retirados', value: TODOS },
    ...ESTADOS_FILTRO.map(e => ({ label: e.etiqueta, value: e.estado, icon: ESTADOS_SERVICIO[e.estado].icono })),
]

const itemsRouter = computed<SelectItem[]>(() => [
    { label: 'Todos los routers', value: TODOS },
    ...routers.value.map(r => ({ label: r.nombre, value: String(r.id) })),
])

const itemsPlan = computed<SelectItem[]>(() => [
    { label: 'Todos los planes', value: TODOS },
    ...planes.value.map(p => ({ label: p.nombre, value: String(p.id) })),
])

const itemsZona = computed<SelectItem[]>(() => [
    { label: 'Todas las zonas', value: TODOS },
    ...zonas.value.map(z => ({ label: z.nombre, value: String(z.id) })),
])

function filtros(): FiltrosServicios {
    const resultado: FiltrosServicios = { limit: LIMITE_SERVICIOS }
    const q = busqueda.value.trim()
    if (q) {
        resultado.q = q
    }
    if (estado.value !== TODOS) {
        resultado.estado = estado.value
    }
    if (routerId.value !== TODOS) {
        resultado.router_id = Number(routerId.value)
    }
    if (planId.value !== TODOS) {
        resultado.plan_id = Number(planId.value)
    }
    if (clienteId.value) {
        resultado.cliente_id = clienteId.value
    }
    if (redId.value) {
        resultado.red_ipv4_id = redId.value
    }
    if (puntoId.value) {
        resultado.punto_acceso_id = puntoId.value
    }
    if (ipPublicaPendiente.value) {
        resultado.ip_publica_pendiente = true
    }
    if (zonaId.value !== TODOS) {
        resultado.zona_id = Number(zonaId.value)
    }
    if (tipo.value !== TODOS) {
        resultado.tipo_conexion = tipo.value
    }
    if (tipoPlan.value !== TODOS) {
        resultado.tipo = tipoPlan.value
    }
    // `false` en la API es "sin deuda"; apagado no se manda.
    if (conDeuda.value) {
        resultado.con_deuda_vencida = true
    }
    return resultado
}

const lista = usePaginacionCursor(cursor => serviciosApi.listar(filtros(), cursor))
/**
 * Sin filtro de estado no se muestran los retirados: viven en «Retirados» (`?estado=retirado`).
 * La API no tiene «todos menos retirados», así que se quitan de cada página (pedido a A1 en `a4.md`).
 */
const filasVisibles = computed(() => (estado.value === TODOS ? lista.filas.value.filter(s => s.estado !== 'retirado') : lista.filas.value))
const ocultosRetirados = computed(() => lista.filas.value.length - filasVisibles.value.length)
/** Insignia "Seguridad" de Horus por fila (solo con `horus.ver` y el conector activo). */
const seguridad = useSeguridadServicios(lista.filas)

/** Vista rápida (clic en la fila fuera de los enlaces). */
const vistaAbierta = ref(false)
const vistaServicio = shallowRef<Servicio | null>(null)

const columnas = computed<TableColumn<Servicio>[]>(() => {
    // El plan va dentro de la celda "Servicio" para que el estado quepa a 1280 px. Los nombres
    // vienen en `Servicio` (`cliente_nombre`, `router_nombre`…): no hace falta `routers.ver`.
    return [
        { accessorKey: 'user_ppp', header: 'Servicio' },
        { accessorKey: 'cliente_id', header: 'Cliente', meta: SOLO_ANCHO },
        // Con la vista rápida abierta, Router y Direcciones se ven en ella: la tabla cabe en lo que
        // queda visible de la tarjeta (auditoría visual del 30 nov 2026, P1).
        ...(vistaAbierta.value
            ? []
            : [
                    { accessorKey: 'router_id', header: 'Router', meta: SOLO_XL },
                    { accessorKey: 'ipv4', header: 'Direcciones', meta: SOLO_XL },
                ] as TableColumn<Servicio>[]),
        // En el teléfono el estado va dentro de la celda del servicio (la fila no se ensancha).
        { accessorKey: 'estado', header: 'Estado', meta: SOLO_ANCHO },
        { id: 'acciones', header: () => h('span', { class: 'sr-only' }, 'Acciones'), meta: { class: { td: 'w-0 text-end', th: 'w-0' } } },
    ]
})

/*
 * Vista rápida (clic en la fila fuera de los enlaces) y acciones por fila: iconos con tooltip y
 * menú contextual agrupado (clic derecho). Las acciones de estado viven en la ficha, con su motivo.
 */
const toastCopia = useToast()

function abrirVista(servicio: Servicio) {
    vistaServicio.value = servicio
    vistaAbierta.value = true
}

async function copiar(texto: string, que: string) {
    try {
        await navigator.clipboard.writeText(texto)
        toastCopia.add({ title: `${que} copiada`, description: texto, icon: 'i-lucide-copy-check', color: 'success' })
    }
    catch {
        toastCopia.add({ title: `No se pudo copiar la ${que.toLowerCase()}`, description: texto, icon: 'i-lucide-circle-alert', color: 'error' })
    }
}

function accionesServicio(servicio: Servicio): AccionFila[] {
    const acciones: AccionFila[] = [
        { etiqueta: 'Vista rápida', icono: ICONOS.vistaRapida, alElegir: () => abrirVista(servicio), grupo: 'Ver' },
        { etiqueta: 'Abrir ficha del servicio', icono: ICONOS.abrir, to: `/servicios/${servicio.id}`, soloMenu: true, grupo: 'Ver' },
    ]
    if (enlace(`/clientes/${servicio.cliente_id}`)) {
        acciones.push({ etiqueta: 'Abrir ficha del cliente', icono: 'i-lucide-user', to: `/clientes/${servicio.cliente_id}`, soloMenu: true, grupo: 'Ver' })
    }
    if (puede('pagos.registrar')) {
        acciones.push({ etiqueta: 'Cobrar al cliente', icono: ICONOS.cobrar, to: `/cobro?cliente=${servicio.cliente_id}`, grupo: 'Cobro' })
    }
    if (servicio.ipv4) {
        const ip = servicio.ipv4
        acciones.push({ etiqueta: 'Copiar IPv4', icono: ICONOS.copiar, alElegir: () => void copiar(ip, 'IPv4'), soloMenu: true, grupo: 'Red' })
    }
    return acciones
}

const menuFila = useMenuFila(accionesServicio)

function alElegirFila(_evento: Event, fila: { original: Servicio }) {
    abrirVista(fila.original)
}

/** «Más filtros»: abierto si llegó con alguno de esos filtros en la URL. */
const masFiltrosAbierto = ref(Boolean(route.query.router || route.query.plan || route.query.zona || route.query.cliente || route.query.tipo || route.query.tipo_plan))

const hayFiltros = computed(() => busqueda.value.trim() !== ''
    || estado.value !== TODOS
    || routerId.value !== TODOS
    || planId.value !== TODOS
    || clienteId.value !== 0
    || puntoId.value !== 0
    || redId.value !== 0
    || ipPublicaPendiente.value
    || zonaId.value !== TODOS
    || tipo.value !== TODOS
    || tipoPlan.value !== TODOS
    || conDeuda.value)

/**
 * Accesos rápidos: "Todos" (sin retirados), "Cortados" (suspendido), "Limitados", "Por instalar"
 * (`pendiente_instalacion`), "Con deuda" vencida y "Retirados".
 */
interface AccesoServicios {
    etiqueta: string
    estado: EstadoServicio | typeof TODOS
    deuda: boolean
    color: 'neutral' | 'error' | 'warning' | 'info'
}

const accesos: AccesoServicios[] = [
    { etiqueta: 'Todos', estado: TODOS, deuda: false, color: 'neutral' },
    { etiqueta: 'Cortados', estado: 'suspendido', deuda: false, color: 'error' },
    { etiqueta: 'Limitados', estado: 'limitado', deuda: false, color: 'warning' },
    { etiqueta: 'Por instalar', estado: 'pendiente_instalacion', deuda: false, color: 'info' },
    { etiqueta: 'Con deuda', estado: TODOS, deuda: true, color: 'warning' },
    { etiqueta: 'Retirados', estado: 'retirado', deuda: false, color: 'neutral' },
]

function accesoActivo(acceso: AccesoServicios): boolean {
    return estado.value === acceso.estado && conDeuda.value === acceso.deuda
}

function elegirAcceso(acceso: AccesoServicios) {
    estado.value = acceso.estado
    conDeuda.value = acceso.deuda
}

async function aplicarFiltros() {
    const query: Record<string, string> = {}
    const q = busqueda.value.trim()
    if (q) {
        query.q = q
    }
    if (estado.value !== TODOS) {
        query.estado = estado.value
    }
    if (routerId.value !== TODOS) {
        query.router = routerId.value
    }
    if (planId.value !== TODOS) {
        query.plan = planId.value
    }
    if (clienteId.value) {
        query.cliente = String(clienteId.value)
    }
    if (redId.value) {
        query.red = String(redId.value)
    }
    if (puntoId.value) {
        query.punto = String(puntoId.value)
    }
    if (ipPublicaPendiente.value) {
        query.ip_publica = '1'
    }
    if (zonaId.value !== TODOS) {
        query.zona = zonaId.value
    }
    if (tipo.value !== TODOS) {
        query.tipo = tipo.value
    }
    if (tipoPlan.value !== TODOS) {
        query.tipo_plan = tipoPlan.value
    }
    if (conDeuda.value) {
        query.deuda = '1'
    }
    await router.replace({ query })
    await lista.recargar()
}

function limpiarFiltros() {
    busqueda.value = ''
    estado.value = TODOS
    routerId.value = TODOS
    planId.value = TODOS
    clienteId.value = 0
    clienteElegido.value = null
    puntoId.value = 0
    redId.value = 0
    ipPublicaPendiente.value = false
    zonaId.value = TODOS
    tipo.value = TODOS
    tipoPlan.value = TODOS
    conDeuda.value = false
}

let temporizador: ReturnType<typeof setTimeout> | undefined
watch(busqueda, () => {
    clearTimeout(temporizador)
    temporizador = setTimeout(aplicarFiltros, 300)
})
watch([estado, routerId, planId, clienteId, puntoId, redId, ipPublicaPendiente, zonaId, tipo, tipoPlan, conDeuda], aplicarFiltros)
onBeforeUnmount(() => clearTimeout(temporizador))

onMounted(async () => {
    void lista.recargar()
    const [resultadoRouters, resultadoPlanes, resultadoZonas, resultadoCliente] = await Promise.all([
        verRouters.value ? useRouters().listar() : null,
        verPlanes.value ? usePlanes().listar() : null,
        verZonas.value ? useZonas().listar() : null,
        clienteId.value && puede('clientes.ver') ? useClientes().ver(clienteId.value) : null,
    ])
    if (resultadoZonas?.ok) {
        zonas.value = resultadoZonas.data
    }
    if (resultadoRouters?.ok) {
        routers.value = resultadoRouters.data.data
    }
    if (resultadoPlanes?.ok) {
        planes.value = resultadoPlanes.data.data
    }
    if (resultadoCliente?.ok) {
        clienteElegido.value = resultadoCliente.data
    }
})
</script>

<template>
    <PanelPagina
        id="servicios"
        titulo="Servicios"
        icono="i-lucide-wifi"
    >
        <template #accion-principal>
            <UButton
                v-if="puede('servicios.crear')"
                to="/servicios/nuevo"
                icon="i-lucide-plus"
                label="Nuevo servicio"
                size="lg"
                class="glow-brand rounded-full px-5"
            />
        </template>

        <div class="surface-card flex min-w-0 flex-col overflow-hidden rounded-2xl">
            <!-- Tarjeta de la lista (sistema visual): buscador, accesos por estado y «Más filtros» dentro. -->
            <div class="flex flex-col gap-3 p-3 sm:p-4">
                <div class="flex flex-wrap items-center gap-2">
                    <UInput
                        v-model="busqueda"
                        icon="i-lucide-search"
                        placeholder="Usuario PPP, IP o nombre del cliente"
                        aria-label="Buscar servicios"
                        class="w-full sm:w-80"
                        :ui="{ base: 'rounded-full' }"
                        :loading="lista.cargando.value"
                    >
                        <template
                            v-if="busqueda"
                            #trailing
                        >
                            <UButton
                                icon="i-lucide-x"
                                color="neutral"
                                variant="link"
                                size="sm"
                                aria-label="Borrar búsqueda"
                                @click="busqueda = ''"
                            />
                        </template>
                    </UInput>
                    <div
                        class="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label="Accesos rápidos por estado"
                    >
                        <UButton
                            v-for="acceso in accesos"
                            :key="acceso.etiqueta"
                            :label="acceso.etiqueta"
                            :color="accesoActivo(acceso) ? 'primary' : 'neutral'"
                            :variant="accesoActivo(acceso) ? 'solid' : 'outline'"
                            :aria-pressed="accesoActivo(acceso)"
                            size="sm"
                            class="rounded-full"
                            @click="elegirAcceso(acceso)"
                        />
                        <UButton
                            icon="i-lucide-filter"
                            label="Más filtros"
                            color="neutral"
                            :variant="masFiltrosAbierto ? 'subtle' : 'outline'"
                            :aria-expanded="masFiltrosAbierto"
                            aria-controls="filtros-servicios"
                            size="sm"
                            class="rounded-full"
                            data-prueba="mas-filtros"
                            @click="masFiltrosAbierto = !masFiltrosAbierto"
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

                <div
                    v-show="masFiltrosAbierto"
                    id="filtros-servicios"
                    class="grid gap-3 rounded-xl bg-(--ax-panel) p-3 sm:grid-cols-2 lg:grid-cols-4"
                    role="group"
                    aria-label="Filtros de servicios"
                >
                    <USelect
                        v-model="estado"
                        :items="itemsEstado"
                        icon="i-lucide-activity"
                        aria-label="Filtrar por estado"
                        class="w-full"
                    />
                    <USelect
                        v-if="verRouters"
                        v-model="routerId"
                        :items="itemsRouter"
                        icon="i-lucide-router"
                        aria-label="Filtrar por router"
                        class="w-full"
                    />
                    <USelect
                        v-if="verPlanes"
                        v-model="planId"
                        :items="itemsPlan"
                        icon="i-lucide-gauge"
                        aria-label="Filtrar por plan"
                        class="w-full"
                    />
                    <USelect
                        v-if="verZonas"
                        v-model="zonaId"
                        :items="itemsZona"
                        icon="i-lucide-map-pin"
                        aria-label="Filtrar por zona"
                        class="w-full"
                    />
                    <ClienteSelector
                        v-model="clienteId"
                        :seleccionado="clienteElegido"
                        placeholder="Filtrar por cliente: nombre, NIT o teléfono"
                        aria-label="Filtrar por cliente"
                        class="w-full sm:col-span-2"
                        @elegido="clienteElegido = $event"
                    />
                    <USelect
                        v-model="tipo"
                        :items="itemsTipo"
                        icon="i-lucide-cable"
                        aria-label="Filtrar por tipo de conexión"
                        class="w-full"
                        data-prueba="filtro-tipo"
                    />
                    <USelect
                        v-model="tipoPlan"
                        :items="itemsTipoPlan"
                        icon="i-lucide-tag"
                        aria-label="Filtrar por tipo de plan"
                        class="w-full"
                        data-prueba="filtro-tipo-plan"
                    />
                    <USwitch
                        v-model="conDeuda"
                        label="Con deuda vencida"
                        class="sm:col-span-2 lg:col-span-4"
                    />
                </div>
            </div>

            <ProblemaAlerta
                v-if="lista.problema.value"
                :problema="lista.problema.value"
                :reintentar="lista.recargar"
                :reintentando="lista.cargando.value"
                class="mx-3 mb-3 sm:mx-4"
            />

            <template v-else>
                <ProblemaAlerta
                    v-if="seguridad.problema.value"
                    :problema="{ ...seguridad.problema.value, title: `Seguridad de Horus: ${seguridad.problema.value.title}` }"
                    :reintentar="seguridad.recargar"
                    :reintentando="seguridad.cargando.value"
                />
                <p
                    v-else-if="seguridad.pausa.value"
                    class="flex items-center gap-1.5 px-3 pb-2 text-sm text-muted sm:px-4"
                    data-prueba="seguridad-pausa"
                >
                    <UIcon
                        name="i-lucide-timer"
                        class="size-4"
                    />
                    Seguridad: {{ seguridad.pausa.value }}; se muestra el último dato conocido.
                </p>
                <div
                    v-if="redId"
                    class="flex items-center gap-2 px-3 pb-2 text-sm text-muted sm:px-4"
                    data-prueba="filtro-red-ipv4"
                >
                    <UIcon
                        name="i-lucide-network"
                        class="size-4"
                    />
                    Solo los servicios con una IP de una red.
                    <UButton
                        label="Quitar"
                        variant="link"
                        size="sm"
                        class="p-0"
                        @click="redId = 0"
                    />
                </div>
                <div
                    v-if="puntoId"
                    class="flex items-center gap-2 px-3 pb-2 text-sm text-muted sm:px-4"
                    data-prueba="filtro-punto-acceso"
                >
                    <UIcon
                        name="i-lucide-radio-tower"
                        class="size-4"
                    />
                    Solo los servicios de un punto de acceso.
                    <UButton
                        label="Quitar"
                        variant="link"
                        size="sm"
                        class="p-0"
                        @click="puntoId = 0"
                    />
                </div>
                <div
                    v-if="ipPublicaPendiente"
                    class="flex items-center gap-2 px-3 pb-2 text-sm text-muted sm:px-4"
                    data-prueba="filtro-ip-publica-pendiente"
                >
                    <UIcon
                        name="i-lucide-globe-lock"
                        class="size-4 text-warning"
                    />
                    Solo los que conservan la IP pública de su router anterior («IP pública pendiente»).
                    <UButton
                        label="Quitar"
                        variant="link"
                        size="sm"
                        class="p-0"
                        @click="ipPublicaPendiente = false"
                    />
                </div>
                <UContextMenu :items="menuFila.items.value">
                    <UTable
                        data-prueba="tabla-servicios"
                        :data="filasVisibles"
                        :columns="columnas"
                        :loading="lista.cargando.value"
                        sticky
                        :ui="{ thead: 'bg-(--ax-cabecera-tabla)', th: 'text-xs', td: 'py-3' }"
                        :class="vistaAbierta ? 'lg:pe-[22rem]' : ''"
                        data-menu-contextual
                        @select="alElegirFila"
                        @contextmenu="menuFila.alContextmenu"
                    >
                        <template #acciones-cell="{ row }">
                            <AccionesFila
                                :acciones="accionesServicio(row.original)"
                                :nombre="etiquetaServicio(row.original)"
                            />
                        </template>

                        <template #user_ppp-cell="{ row }">
                            <div class="flex max-w-72 min-w-44 items-start gap-3 whitespace-normal">
                                <span class="pastilla-icono tono-marca pastilla-tono hidden sm:inline-flex">
                                    <UIcon
                                        name="i-lucide-wifi"
                                        class="size-5"
                                    />
                                </span>
                                <div class="flex min-w-36 flex-col">
                                    <ULink
                                        :to="`/servicios/${row.original.id}`"
                                        class="font-mono text-sm font-semibold text-highlighted hover:text-primary"
                                    >
                                        {{ etiquetaServicio(row.original) }}
                                    </ULink>
                                    <span class="text-xs text-muted">
                                        #{{ row.original.id }} · {{ nombrePlan(row.original) }}<template v-if="variasEmpresas"> · {{ nombreEmpresa(row.original.empresa_id) }}</template>
                                        <template v-if="!esPppoe(row.original)"> · {{ TIPOS_CONEXION[tipoConexionDe(row.original)].corta }}</template>
                                        <template v-if="row.original.costo_override"> · {{ formatearQuetzales(row.original.costo_override) }} precio especial</template>
                                    </span>
                                    <TipoPlanBadge
                                        :tipo="row.original.plan_tipo"
                                        size="sm"
                                        class="mt-1 self-start"
                                    />
                                    <span class="truncate text-xs text-muted sm:hidden">{{ nombreCliente(row.original) }}</span>
                                    <span class="mt-1 flex flex-wrap gap-1 sm:hidden">
                                        <EstadoServicioBadge
                                            :estado="row.original.estado"
                                            size="sm"
                                        />
                                        <UBadge
                                            v-if="row.original.promesa_activa"
                                            :label="PROMESA_ACTIVA.etiqueta"
                                            :icon="PROMESA_ACTIVA.icono"
                                            :color="PROMESA_ACTIVA.color"
                                            variant="outline"
                                            size="sm"
                                        />
                                    </span>
                                    <span
                                        v-if="row.original.ipv4"
                                        class="font-mono text-xs text-muted sm:hidden"
                                    >{{ row.original.ipv4 }}</span>
                                </div>
                            </div>
                        </template>

                        <template #cliente_id-cell="{ row }">
                            <div class="flex max-w-56 min-w-32 flex-col whitespace-normal">
                                <ULink
                                    :to="enlace(`/clientes/${row.original.cliente_id}`)"
                                    class="text-sm text-default hover:text-primary"
                                >
                                    {{ nombreCliente(row.original) }}
                                </ULink>
                                <span
                                    v-if="nombreZona(row.original)"
                                    class="text-xs text-muted"
                                >{{ nombreZona(row.original) }}</span>
                            </div>
                        </template>

                        <template #router_id-cell="{ row }">
                            <span class="text-sm">{{ nombreRouter(row.original) }}</span>
                        </template>

                        <template #ipv4-cell="{ row }">
                            <div class="flex flex-col font-mono text-xs">
                                <span class="text-sm">{{ row.original.ipv4 ?? 'Sin IPv4' }}</span>
                                <span
                                    v-if="row.original.prefijo_delegado_v6"
                                    class="text-muted"
                                >{{ row.original.prefijo_delegado_v6 }}</span>
                            </div>
                        </template>

                        <template #estado-cell="{ row }">
                            <div class="flex max-w-48 flex-wrap items-center gap-1">
                                <EstadoServicioBadge
                                    :estado="row.original.estado"
                                    size="sm"
                                />
                                <UBadge
                                    v-if="row.original.promesa_activa"
                                    :label="PROMESA_ACTIVA.etiqueta"
                                    :icon="PROMESA_ACTIVA.icono"
                                    :color="PROMESA_ACTIVA.color"
                                    variant="outline"
                                    size="sm"
                                />
                                <SuspensionManualBadge
                                    :servicio="row.original"
                                    size="sm"
                                    con-motivo
                                />
                                <SeguridadHorusBadge
                                    v-if="seguridad.de(row.original.id)"
                                    :estado="seguridad.de(row.original.id)?.estado ?? null"
                                    :hallazgos-abiertos="seguridad.de(row.original.id)?.hallazgos"
                                    :marca="seguridad.de(row.original.id)?.marca"
                                    size="sm"
                                />
                            </div>
                        </template>

                        <template #empty>
                            <UEmpty
                                icon="i-lucide-search-x"
                                :title="hayFiltros ? 'Ningún servicio coincide' : 'Todavía no hay servicios'"
                                :description="hayFiltros ? 'Prueba con otro estado, router, plan, zona o búsqueda.' : undefined"
                                variant="naked"
                            />
                        </template>
                    </UTable>
                </UContextMenu>

                <p
                    v-if="ocultosRetirados"
                    class="px-3 pt-2 text-xs text-muted sm:px-4"
                    data-prueba="retirados-ocultos"
                >
                    {{ ocultosRetirados === 1 ? '1 servicio retirado de esta página' : `${ocultosRetirados} servicios retirados de esta página` }} no se muestra{{ ocultosRetirados === 1 ? '' : 'n' }}: están en «Retirados».
                </p>
                <div class="border-t border-(--ax-borde) px-3 py-2 sm:px-4">
                    <PaginacionCursor
                        :pagina="lista.pagina.value"
                        :hay-anterior="lista.hayAnterior.value"
                        :hay-siguiente="lista.haySiguiente.value"
                        :cargando="lista.cargando.value"
                        :filas="filasVisibles.length"
                        @anterior="lista.anterior"
                        @siguiente="lista.siguiente"
                    />
                </div>
            </template>
        </div>
        <ServicioVistaRapida
            v-model:open="vistaAbierta"
            :servicio="vistaServicio"
        />
    </PanelPagina>
</template>
