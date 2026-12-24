<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { SelectItem } from '@nuxt/ui'

/**
 * Direcciones IP (tablero RedIps, decisión 29 del PM): todas las redes de todos los routers en un
 * solo lugar. Arriba, «¿De quién es?»: escribe una IPv4, una IPv6 o un prefijo y dice el cliente, su
 * servicio y desde cuándo (`GET /ip/:ip`, `ip.resolver`). Contadores, pestañas IPv4 / IPv6 / IPs
 * fijas y públicas, filtro por router y orden, y el detalle de la red elegida al lado.
 *
 * Lo que la API aún no da, sin datos inventados (anotado en `.claude/integration/a4.md`):
 * - Buscar quién tenía una IP en una fecha pasada (decisión 28, en construcción en
 *   `agente/a1-operacion-pm`): con otra fecha que hoy, la búsqueda dice «no disponible».
 * - IP pública como adicional (decisión 30, misma rama) y la lista de IPs fijas asignadas.
 * El mapa IP por IP de la red elegida (`GET /redes-ipv4/:id/mapa`) ya se dibuja en su detalle
 * (`RedIpv4Mapa`); los prefijos IPv6 asignados de un pool los da `GET /ipv6-pools/:id/mapa`, aún sin pantalla.
 */
definePageMeta({ permiso: 'redes.ver' })

useHead({ title: 'Direcciones IP · ArgosIsp' })

const route = useRoute()
const { puede } = usePermisos()

/* ¿De quién es? */
const consulta = ref(typeof route.query.ip === 'string' ? route.query.ip : '')
const fecha = ref<'hoy' | 'otra'>('hoy')
const fechaOtra = ref('')
const buscando = ref(false)
const problemaBusqueda = ref<Problem | null>(null)
const encontrado = shallowRef<{ resolucion: ResolucionIp, servicio: Servicio | null, sesion: Sesion | null } | null>(null)
const buscado = ref('')

const itemsFecha: SelectItem[] = [
    { label: 'Hoy', value: 'hoy', icon: 'i-lucide-calendar' },
    { label: 'Otra fecha…', value: 'otra', icon: 'i-lucide-calendar-clock' },
]

async function buscar() {
    const ip = consulta.value.trim()
    if (!ip || fecha.value === 'otra') {
        buscado.value = ip
        encontrado.value = null
        problemaBusqueda.value = null
        return
    }
    buscando.value = true
    problemaBusqueda.value = null
    encontrado.value = null
    buscado.value = ip
    const resultado = await useIp().duenoDe(ip)
    if (!resultado.ok) {
        buscando.value = false
        problemaBusqueda.value = resultado.problema
        return
    }
    const [servicio, sesion] = await Promise.all([
        puede('servicios.ver') ? useServicios().ver(resultado.data.servicio_id) : null,
        puede('sesiones.ver') ? useSesiones().activaDe(resultado.data.servicio_id) : null,
    ])
    buscando.value = false
    encontrado.value = {
        resolucion: resultado.data,
        servicio: servicio?.ok ? servicio.data : null,
        sesion: sesion?.ok ? sesion.data : null,
    }
}

onMounted(() => {
    if (consulta.value) {
        void buscar()
    }
})

/*
 * IP pública pendiente (respuesta 11 del PM a los tableros `Pend1203*`): servicios que cambiaron de
 * router y conservan la IP pública anterior (`GET /servicios/ip-publica-pendiente/resumen`), con
 * «Ver» a la lista filtrada. Si no se puede leer, «No se pudo leer» con «Reintentar».
 */
const ipPendiente = shallowRef<ResumenIpPublicaPendiente | null>(null)
const problemaIpPendiente = ref<Problem | null>(null)
async function cargarIpPendiente() {
    problemaIpPendiente.value = null
    ipPendiente.value = null
    if (!puede('servicios.ver')) {
        return
    }
    const r = await useServicios().resumenIpPublicaPendiente()
    ipPendiente.value = r.ok ? r.data : null
    problemaIpPendiente.value = r.ok ? null : r.problema
}
onMounted(cargarIpPendiente)

/* Redes de todos los routers (`GET /routers/:id/direccionamiento`). */
const routers = shallowRef<RouterNas[]>([])
const direcciones = ref<Record<number, DireccionamientoRouter | null>>({})
const cargando = ref(true)
const problema = ref<Problem | null>(null)

async function cargar() {
    // Las redes salen del direccionamiento de cada router (`routers.ver`); la página pide `redes.ver`.
    if (!puede('routers.ver')) {
        cargando.value = false
        problema.value = problemaSinPermiso('routers.ver')
        return
    }
    cargando.value = true
    problema.value = null
    const resultado = await leerTodas(cursor => useRouters().listar({ activo: true, limit: 200 }, cursor))
    if (!resultado.ok) {
        cargando.value = false
        problema.value = resultado.problema
        return
    }
    routers.value = resultado.data.filas
    const nuevas: Record<number, DireccionamientoRouter | null> = {}
    await Promise.all(routers.value.map(async (nas) => {
        const r = await useRouters().direccionamiento(nas.id)
        nuevas[nas.id] = r.ok ? r.data : null
    }))
    direcciones.value = nuevas
    cargando.value = false
}

onMounted(cargar)

const fallidos = computed(() => routers.value.filter(r => direcciones.value[r.id] === null))
const nombreRouter = computed(() => new Map(routers.value.map(r => [r.id, r.nombre])))

const TODOS = 'todos'
const routerFiltro = ref<string>(TODOS)
const vista = ref<'ipv4' | 'ipv6' | 'fijas'>('ipv4')
const filtro = ref<FiltroRedes>('todas')

const routersVisibles = computed(() => routers.value.filter(r => routerFiltro.value === TODOS || String(r.id) === routerFiltro.value))

/** Redes agrupadas por router (tablero `Redes1216Direcciones`), más llenas primero dentro de cada uno. */
const grupos = computed<GrupoRedes[]>(() => routersVisibles.value
    .map(r => ({ id: r.id, nombre: r.nombre, redes: ordenarRedes((direcciones.value[r.id]?.redes_ipv4 ?? []).filter(red => pasaFiltro(red, filtro.value))) }))
    .filter(g => g.redes.length))
const redes = computed(() => grupos.value.flatMap(g => g.redes))
const redesSinFiltro = computed(() => routersVisibles.value.flatMap(r => direcciones.value[r.id]?.redes_ipv4 ?? []))

const bloques = computed(() => routersVisibles.value
    .flatMap(r => (direcciones.value[r.id]?.bloques_ipv6 ?? []).map(b => ({ ...b, router_id: r.id }))))

const todasRedes = computed(() => routers.value.flatMap(r => direcciones.value[r.id]?.redes_ipv4 ?? []))
const contadores = computed(() => {
    // Las de gestión (equipos propios) no cuentan en las cifras de clientes.
    const privadas = resumenIpv4(todasRedes.value.filter(r => tipoRed(r) === 'clientes'))
    const publicasLista = todasRedes.value.filter(r => tipoRed(r) === 'publica')
    const publicas = resumenIpv4(publicasLista)
    const leidos = routers.value.map(r => direcciones.value[r.id]).filter((d): d is DireccionamientoRouter => Boolean(d))
    const conIpv6 = leidos.filter(d => d.planes.some(p => p.ipv6 !== null))
    const listos = conIpv6.filter(d => d.bloques_ipv6.length && !agruparAvisoIpv6(d.planes))
    return {
        privadas,
        publicas: { ...publicas, libres: publicasLista.reduce((t, r) => t + r.ocupacion.libres, 0) },
        ipv6: { listos: listos.length, routers: conIpv6.length },
    }
})

const pestanas = computed<PestanaItem[]>(() => [
    { label: 'IPv4', value: 'ipv4', icon: 'i-lucide-network', contador: cargando.value ? null : redesSinFiltro.value.length },
    { label: 'IPv6', value: 'ipv6', icon: 'i-lucide-globe', contador: cargando.value ? null : bloques.value.length },
    { label: 'IPs fijas y públicas', value: 'fijas', icon: 'i-lucide-map-pin' },
])

const filtros = computed<PestanaItem[]>(() => [
    { label: `Todas · ${redesSinFiltro.value.length}`, value: 'todas' },
    { label: `Llenas · ${redesSinFiltro.value.filter(r => pasaFiltro(r, 'llenas')).length}`, value: 'llenas' },
    { label: `Públicas · ${redesSinFiltro.value.filter(r => pasaFiltro(r, 'publicas')).length}`, value: 'publicas' },
    { label: `Gestión · ${redesSinFiltro.value.filter(r => pasaFiltro(r, 'gestion')).length}`, value: 'gestion' },
])

const itemsRouter = computed<SelectItem[]>(() => [{ label: 'Todos los routers', value: TODOS }, ...routers.value.map(r => ({ label: r.nombre, value: String(r.id) }))])

/** Planes de cada router que toman IP de sus redes (para «Planes que la usan»). */
function planesDe(routerId: number): string[] | null {
    const d = direcciones.value[routerId]
    return d ? d.planes.filter(p => p.ipv4.origen === 'redes').map(p => p.nombre) : null
}

/* Vista rápida: al lado en pantalla ancha; a pantalla completa en el teléfono. */
const elegidaId = ref<number | null>(null)
const elegida = computed(() => todasRedes.value.find(r => r.id === elegidaId.value) ?? null)
const rapidaMovil = ref(false)
/** `?red=<id>`: la red que se abre (enlace «Abrir» del aviso de red repetida en `RedIpv4Panel`). */
const redPedida = computed(() => Number(route.query.red) || null)
let redAplicada: number | null = null
watch([redes, redPedida], ([lista, pedida]) => {
    const red = pedida !== null && pedida !== redAplicada ? todasRedes.value.find(r => r.id === pedida) : undefined
    if (red) {
        redAplicada = pedida
        elegidaId.value = red.id
        rapidaMovil.value = !esPantallaAncha()
        return
    }
    if (elegidaId.value === null && esPantallaAncha()) {
        elegidaId.value = lista[0]?.id ?? null
    }
})
function elegir(red: RedIpv4) {
    elegidaId.value = red.id
    rapidaMovil.value = !esPantallaAncha()
}

/* Agregar o editar una red (panel lateral, `redes.crear` / `redes.editar`): el router es su primer campo. */
const panelAbierto = ref(false)
const panelRed = shallowRef<RedIpv4 | null>(null)

function editar(red: RedIpv4) {
    if (!puede('redes.editar')) {
        return
    }
    rapidaMovil.value = false
    panelRed.value = red
    panelAbierto.value = true
}

function agregar() {
    panelRed.value = null
    panelAbierto.value = true
}

async function alGuardar(red: RedIpv4) {
    await cargar()
    elegidaId.value = red.id
}

/* Mover una red a otro router. */
const migrarAbierto = ref(false)
const migrarRed = shallowRef<RedIpv4 | null>(null)
function mover(red: RedIpv4) {
    rapidaMovil.value = false
    migrarRed.value = red
    migrarAbierto.value = true
}
const acompanantes = computed(() => (migrarRed.value && puede('ipv6.migrar') ? (direcciones.value[migrarRed.value.router_id]?.bloques_ipv6 ?? []) : []))
</script>

<template>
    <PanelPagina
        id="direcciones-ip"
        titulo="Direcciones IP"
        icono="i-lucide-network"
        descripcion="Todas las redes de todos los routers, agrupadas por router"
    >
        <div class="flex flex-col gap-4">
            <!-- ¿De quién es? (un solo campo destacado). -->
            <section
                v-if="puede('ip.resolver')"
                class="surface-card flex flex-col gap-2 rounded-2xl p-3 sm:p-4"
                aria-label="¿De quién es esta IP?"
                data-prueba="de-quien-es"
            >
                <UForm
                    :state="{ consulta }"
                    class="flex flex-col gap-2 lg:flex-row lg:items-center"
                    @submit="buscar"
                >
                    <UInput
                        v-model="consulta"
                        icon="i-lucide-search"
                        placeholder="Escribe una IP o un prefijo: te dice de quién es…"
                        aria-label="IP o prefijo a buscar"
                        size="xl"
                        class="w-full font-mono lg:flex-1"
                        :ui="{ base: 'rounded-full ring-2 ring-primary/60' }"
                        autocomplete="off"
                    />
                    <div class="flex flex-wrap items-center gap-2">
                        <USelect
                            v-model="fecha"
                            :items="itemsFecha"
                            aria-label="Cuándo"
                            size="xl"
                            class="w-40 rounded-full"
                        />
                        <UInput
                            v-if="fecha === 'otra'"
                            v-model="fechaOtra"
                            type="datetime-local"
                            aria-label="Fecha y hora a consultar"
                            size="xl"
                            class="w-56"
                        />
                        <UButton
                            type="submit"
                            label="¿De quién es?"
                            size="xl"
                            class="glow-brand rounded-full px-6"
                            :loading="buscando"
                            data-prueba="buscar-ip"
                        />
                    </div>
                </UForm>

                <SeccionSinApi
                    v-if="fecha === 'otra' && buscado"
                    titulo="Buscar por fecha: no disponible todavía"
                    descripcion="Pronto podrás buscar quién tenía una IP en una fecha y hora, con un permiso propio y la consulta registrada en la bitácora. Por ahora solo se puede saber quién la tiene hoy."
                    icono="i-lucide-calendar-clock"
                    data-prueba="ip-por-fecha-no-disponible"
                />
                <UAlert
                    v-else-if="problemaBusqueda?.status === 404"
                    color="neutral"
                    variant="subtle"
                    icon="i-lucide-search-x"
                    :title="`Nadie tiene ${buscado} ahora`"
                    description="Ni una sesión abierta ni una asignación vigente la usan."
                    data-prueba="ip-sin-dueno"
                />
                <ProblemaAlerta
                    v-else-if="problemaBusqueda"
                    :problema="problemaBusqueda"
                    :reintentar="buscar"
                    :reintentando="buscando"
                />
                <div
                    v-else-if="encontrado"
                    class="flex flex-wrap items-center gap-3 rounded-xl border border-(--ax-borde) px-4 py-3"
                    data-prueba="ip-dueno"
                >
                    <span class="font-mono text-sm font-semibold text-highlighted">{{ buscado }}</span>
                    <div class="flex min-w-0 flex-1 flex-col">
                        <span class="text-sm">
                            <span class="font-semibold text-highlighted">{{ encontrado.servicio?.cliente_nombre ?? `Cliente ${encontrado.resolucion.cliente_id}` }}</span>
                            <span class="text-muted"> · {{ encontrado.servicio ? [encontrado.servicio.user_ppp, encontrado.servicio.plan_nombre].filter(Boolean).join(' · ') : `Servicio ${encontrado.resolucion.servicio_id}` }}</span>
                        </span>
                        <span class="text-xs text-muted">
                            {{ encontrado.sesion ? `Conectada desde ${formatearFechaHora(encontrado.sesion.inicio)} (${formatearDuracion(encontrado.sesion.inicio)})` : 'Asignada al servicio, sin sesión abierta' }} · en {{ encontrado.resolucion.prefijo }}
                        </span>
                    </div>
                    <UButton
                        :to="`/servicios/${encontrado.resolucion.servicio_id}`"
                        label="Abrir"
                        variant="link"
                        trailing-icon="i-lucide-arrow-right"
                    />
                </div>
            </section>

            <div class="surface-card flex min-w-0 flex-col gap-3 overflow-hidden rounded-isla p-3 sm:p-4">
                <div class="flex flex-wrap items-center gap-2">
                    <Pestanas
                        v-model="vista"
                        :items="pestanas"
                        etiqueta="Ver direcciones"
                        data-prueba="pestanas-ips"
                    />
                    <span class="flex-1" />
                    <USelect
                        v-model="routerFiltro"
                        :items="itemsRouter"
                        icon="i-lucide-router"
                        aria-label="Filtrar por router"
                        class="w-48 rounded-full"
                        data-prueba="filtro-router"
                    />
                    <UButton
                        v-if="puede('redes.crear') && routers.length"
                        label="Agregar red"
                        :icon="ICONOS.crear"
                        class="rounded-full"
                        data-prueba="agregar-red"
                        @click="agregar"
                    />
                </div>

                <UAlert
                    v-if="!puede('redes.crear')"
                    color="neutral"
                    variant="subtle"
                    icon="i-lucide-eye"
                    title="Solo puedes ver."
                    description="Agregar redes necesita el permiso «redes.crear»."
                    :ui="{ root: 'border-s-4 border-s-(--ui-text-muted)' }"
                    data-prueba="ips-solo-lectura"
                />

                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                    :reintentar="cargar"
                    :reintentando="cargando"
                />
                <UAlert
                    v-else-if="fallidos.length"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-circle-x"
                    :title="`No se pudieron leer las redes de ${unirY(fallidos.map(r => r.nombre))}.`"
                    :description="fallidos.length < routers.length ? `Las cifras no se muestran hasta leer todas. Las de ${unirY(routers.filter(r => direcciones[r.id]).map(r => r.nombre))} sí se leyeron.` : 'Las cifras no se muestran hasta leerlas.'"
                    :actions="[{ label: 'Reintentar', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: cargando, onClick: () => void cargar() }]"
                    :ui="{ root: 'border-s-4 border-s-error' }"
                    data-prueba="ips-error-routers"
                />
                <div
                    v-else-if="!cargando"
                    class="grid grid-cols-2 gap-2.5 lg:grid-cols-4"
                    data-prueba="contadores-ips"
                >
                    <ContaKpi
                        titulo="IPv4 privadas"
                        icono="i-lucide-network"
                        :valor="formatearEntero(contadores.privadas.usadas)"
                        :detalle="`de ${formatearEntero(contadores.privadas.total)} usadas`"
                    />
                    <ContaKpi
                        titulo="IPv4 públicas"
                        icono="i-lucide-globe"
                        :valor="formatearEntero(contadores.publicas.usadas)"
                        :detalle="`de ${formatearEntero(contadores.publicas.total)} · ${formatearEntero(contadores.publicas.libres)} libres`"
                    />
                    <div
                        v-if="puede('servicios.ver')"
                        class="flex min-w-0 flex-col gap-0.5 rounded-xl bg-(--ax-panel) px-3.5 py-2.5"
                        data-prueba="contador-ip-publica-pendiente"
                    >
                        <span class="flex items-center gap-1.5 text-xs text-muted">
                            <UIcon
                                name="i-lucide-triangle-alert"
                                class="size-3.5"
                            />IP pública pendiente
                        </span>
                        <template v-if="problemaIpPendiente">
                            <span class="text-sm text-muted">No se pudo leer</span>
                            <UButton
                                label="Reintentar"
                                variant="link"
                                size="xs"
                                class="self-start px-0"
                                @click="cargarIpPendiente"
                            />
                        </template>
                        <USkeleton
                            v-else-if="!ipPendiente"
                            class="h-7 w-12"
                        />
                        <span
                            v-else
                            class="flex items-baseline gap-2"
                        >
                            <b class="text-xl font-bold text-highlighted tabular-nums sm:text-2xl">{{ formatearEntero(ipPendiente.total) }}</b>
                            <UButton
                                v-if="ipPendiente.total"
                                label="Ver"
                                variant="link"
                                size="xs"
                                class="px-0"
                                to="/servicios?ip_publica=1"
                                data-prueba="ver-ip-publica-pendiente"
                            />
                        </span>
                    </div>
                    <ContaKpi
                        titulo="IPv6"
                        icono="i-lucide-globe"
                        :valor="String(contadores.ipv6.listos)"
                        :detalle="`de ${contadores.ipv6.routers} ${contadores.ipv6.routers === 1 ? 'router' : 'routers'} listo`"
                    />
                </div>

                <template v-if="!problema && vista === 'ipv4'">
                    <div
                        v-if="redesSinFiltro.length"
                        class="flex flex-wrap items-center gap-2"
                    >
                        <Pestanas
                            v-model="filtro"
                            :items="filtros"
                            etiqueta="Filtrar redes"
                            data-prueba="filtro-redes"
                        />
                        <span class="flex-1" />
                        <span class="hidden text-xs text-muted sm:inline">Agrupadas por router · más llenas primero</span>
                    </div>
                    <div
                        class="-mx-3 grid min-w-0 border-t border-(--ax-borde) sm:-mx-4"
                        :class="elegida ? 'xl:grid-cols-[minmax(0,1fr)_23rem]' : ''"
                    >
                        <div class="min-w-0">
                            <div
                                v-if="cargando"
                                class="flex flex-col gap-3 p-4"
                                aria-busy="true"
                            >
                                <USkeleton
                                    v-for="n in 8"
                                    :key="n"
                                    class="h-6 w-full"
                                />
                            </div>
                            <UEmpty
                                v-else-if="!redesSinFiltro.length"
                                icon="i-lucide-network"
                                title="Todavía no hay redes"
                                description="Las redes se agregan por router. Elige uno y escribe la red: la calculadora rellena el resto."
                                variant="naked"
                                class="py-16"
                                :actions="puede('redes.crear') && routers.length ? [{ label: 'Agregar red', icon: 'i-lucide-plus', class: 'rounded-full', onClick: agregar }] : undefined"
                                data-prueba="ips-vacio"
                            />
                            <UEmpty
                                v-else-if="!grupos.length"
                                icon="i-lucide-filter"
                                title="Ninguna red con ese filtro"
                                variant="naked"
                                class="py-10"
                            />
                            <RedesIpv4Lista
                                v-else
                                :grupos="grupos"
                                agrupada
                                :elegida-id="elegidaId"
                                @elegir="elegir"
                                @editar="editar"
                                @mover="mover"
                            />
                        </div>
                        <aside
                            v-if="elegida"
                            class="hidden min-h-0 min-w-0 border-s border-(--ax-borde) xl:flex"
                            aria-label="Vista rápida de la red"
                            data-prueba="detalle-red"
                        >
                            <RedIpv4Rapida
                                :red="elegida"
                                :router-nombre="nombreRouter.get(elegida.router_id) ?? null"
                                :planes="planesDe(elegida.router_id)"
                                @editar="editar(elegida)"
                                @mover="mover(elegida)"
                                @cerrar="elegidaId = null"
                            />
                        </aside>
                    </div>
                </template>
                <ul
                    v-else-if="!problema && vista === 'ipv6'"
                    class="-mx-3 flex flex-col sm:-mx-4"
                    data-prueba="lista-ipv6"
                >
                    <li
                        v-for="bloque in bloques"
                        :key="bloque.id"
                        class="flex flex-col gap-2 border-t border-(--ax-borde) px-3 py-3 sm:px-4"
                    >
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="font-mono text-sm font-semibold text-highlighted">{{ bloque.prefijo }}</span>
                            <span class="text-xs text-muted">{{ nombreRouter.get(bloque.router_id) }}{{ bloque.proveedor ? ` · ${bloque.proveedor}` : '' }}</span>
                        </div>
                        <div
                            v-for="pool in bloque.pools"
                            :key="pool.id"
                            class="grid grid-cols-[minmax(0,1fr)_minmax(0,12rem)] items-center gap-3"
                        >
                            <span class="truncate font-mono text-xs text-default">{{ pool.prefijo }} · {{ pool.tipo === 'enlace' ? 'enlace' : 'delegación' }} /{{ pool.tamano_entrega }}</span>
                            <RedUso :ocupacion="pool.ocupacion" />
                        </div>
                    </li>
                    <li
                        v-if="!bloques.length"
                        class="p-4"
                    >
                        <UEmpty
                            icon="i-lucide-globe"
                            title="Sin bloques IPv6"
                            description="Se agregan en la ficha de cada router, sección IPv6."
                            variant="naked"
                        />
                    </li>
                </ul>
                <SeccionSinApi
                    v-else-if="!problema"
                    titulo="IPs fijas y públicas: no disponible todavía"
                    descripcion="La IP pública como adicional cobrado (se libera al quitarla o al retirar el servicio) y la lista de IPs fijas asignadas están en construcción en la API. Las redes estáticas y públicas ya se ven en la pestaña IPv4."
                    icono="i-lucide-globe"
                />
            </div>
        </div>

        <USlideover
            v-if="elegida"
            v-model:open="rapidaMovil"
            :title="elegida.cidr"
            :description="[elegida.nombre, nombreRouter.get(elegida.router_id)].filter(Boolean).join(' · ')"
            class="xl:hidden"
            :ui="{ content: 'max-w-none sm:max-w-md', title: 'font-mono', footer: 'gap-2' }"
            data-prueba="rapida-movil"
        >
            <template #body>
                <RedIpv4Rapida
                    :red="elegida"
                    :router-nombre="nombreRouter.get(elegida.router_id) ?? null"
                    :planes="planesDe(elegida.router_id)"
                    sin-cabecera
                />
            </template>
            <template
                v-if="puede('redes.editar') || puede('redes.migrar')"
                #footer
            >
                <UButton
                    v-if="puede('redes.editar')"
                    label="Editar"
                    :icon="ICONOS.editar"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    @click="editar(elegida)"
                />
                <UButton
                    v-if="puede('redes.migrar')"
                    label="Mover"
                    icon="i-lucide-arrow-right-left"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    @click="mover(elegida)"
                />
            </template>
        </USlideover>

        <RedIpv4Panel
            v-model:open="panelAbierto"
            :router-id="panelRed ? panelRed.router_id : (routerFiltro !== TODOS ? Number(routerFiltro) : (routers.length === 1 ? routers[0]!.id : null))"
            :router-nombre="panelRed ? nombreRouter.get(panelRed.router_id) ?? null : null"
            :routers="routers"
            :red="panelRed"
            @guardado="alGuardar"
        />
        <PoolMigrarModal
            v-if="migrarRed"
            v-model:open="migrarAbierto"
            tipo="red"
            :entidad="migrarRed"
            :acompanantes="acompanantes"
            @migrado="cargar"
        />
    </PanelPagina>
</template>
