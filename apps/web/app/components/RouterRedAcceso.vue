<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { SelectItem, TableColumn } from '@nuxt/ui'

/**
 * Red de acceso del router (`contratos/red-acceso.md` §7, A1), tercera sección de «Red e IPs»
 * (tablero `Redes1216RouterRed`, pregunta 8 del PM): una fila por VLAN con por dónde llega (OLT y
 * puerto PON), su servidor PPPoE con el `local-address` (solo lectura: sale del gateway de la red),
 * la red que entrega y sus servicios, y el menú ⋯; filtros por OLT y puerto PON. Crear y editar con
 * los permisos de cada acción; lo adoptado del router lleva candado (Argos no lo toca). «Detectar
 * en el router» e «Importar» en `RedAccesoDescubrir`.
 *
 * `embebida`: dentro de «Red e IPs», sin su propia tarjeta; «Detectar en el router» y «Nueva VLAN»
 * van en la barra de secciones de quien la monta (`abrirDescubrir`, `abrirVlan`).
 */
const props = withDefaults(defineProps<{
    router: RouterNas
    embebida?: boolean
}>(), {
    embebida: false,
})

const emit = defineEmits<{
    /** Algo cambió (VLAN, servidor, adopción): quien la monta relee su resumen. */
    cambiado: []
}>()

const { puede } = usePermisos()
const toast = useToast()

const red = shallowRef<RedAccesoRouter | null>(null)
const direccionamiento = shallowRef<DireccionamientoRouter | null>(null)
const olts = shallowRef<Olt[]>([])
const problema = ref<Problem | null>(null)
const cargando = ref(false)

async function cargar() {
    cargando.value = true
    const [lectura, redes, catalogo] = await Promise.all([
        useRedAcceso().ver(props.router.id),
        useRouters().direccionamiento(props.router.id),
        useOlts().listar(),
    ])
    cargando.value = false
    red.value = lectura.ok ? lectura.data : null
    problema.value = lectura.ok ? null : lectura.problema
    direccionamiento.value = redes.ok ? redes.data : null
    olts.value = catalogo.ok ? catalogo.data.data : []
}

/** Relee y avisa a quien la monta (su cifra del resumen). */
async function alCambiar() {
    await cargar()
    emit('cambiado')
}

watch(() => props.router.id, () => void cargar(), { immediate: true })

/* Filtros por OLT y puerto PON. */
const TODOS = 0
const oltFiltro = ref<number>(TODOS)
const puertoFiltro = ref<number>(TODOS)
watch(oltFiltro, () => {
    puertoFiltro.value = TODOS
})

const itemsOlt = computed<SelectItem[]>(() => [
    { label: 'Todas las OLT', value: TODOS },
    ...(red.value?.olts ?? []).map(o => ({ label: o.nombre, value: o.id })),
])
const itemsPuerto = computed<SelectItem[]>(() => [
    { label: 'Todos los puertos', value: TODOS },
    ...(red.value?.olts.find(o => o.id === oltFiltro.value)?.puertos ?? []).map(p => ({ label: p.identificador, value: p.id })),
])

const vlansVisibles = computed(() => (red.value?.vlans ?? []).filter((vlan) => {
    if (oltFiltro.value !== TODOS && vlan.puerto_pon?.olt_id !== oltFiltro.value) {
        return false
    }
    return puertoFiltro.value === TODOS || vlan.puerto_pon_id === puertoFiltro.value
}))
const filtrando = computed(() => oltFiltro.value !== TODOS)

function servidorDe(vlan: Vlan): ServidorPppoe | undefined {
    return red.value?.servidores_pppoe.find(s => s.vlan_id === vlan.id)
}

/** Servidores en una interfaz física o bridge (sin VLAN): solo sin filtro de OLT. */
const sinVlan = computed(() => (filtrando.value ? [] : (red.value?.servidores_pppoe ?? []).filter(s => s.vlan_id === null)))

function redDe(servidor: ServidorPppoe) {
    return direccionamiento.value?.redes_ipv4.find(r => r.id === servidor.red_ipv4_id) ?? null
}

function poolDe(id: number | null) {
    return id ? (direccionamiento.value?.bloques_ipv6 ?? []).flatMap(b => b.pools).find(p => p.id === id) ?? null : null
}

const ESTADOS: Record<Vlan['estado'], { etiqueta: string, icono: string, color: 'success' | 'neutral', explicacion: string }> = {
    administrado: { etiqueta: 'De Argos', icono: 'i-lucide-circle-check', color: 'success', explicacion: 'Argos lo escribe en el router con su comentario argosisp.' },
    adoptado: { etiqueta: 'Adoptado', icono: 'i-lucide-lock', color: 'neutral', explicacion: 'Ya existía en el router: Argos no lo toca.' },
}

const vacio = computed(() => red.value !== null && !red.value.vlans.length && !red.value.servidores_pppoe.length)

/* Modales */
const vlanAbierta = ref(false)
const vlanEditada = shallowRef<Vlan | null>(null)
const servidorAbierto = ref(false)
const servidorEditado = shallowRef<ServidorPppoe | null>(null)
const vlanParaServidor = ref<number | null>(null)
const descubrirAbierto = ref(false)
const oltsAbierto = ref(false)
/** Deriva de lo administrado y conflictos: la vista previa de «Reconciliar» (lee el router). */
const derivaAbierta = ref(false)

function abrirVlan(vlan: Vlan | null) {
    vlanEditada.value = vlan
    vlanAbierta.value = true
}

function abrirServidor(servidor: ServidorPppoe | null, vlan: Vlan | null = null) {
    servidorEditado.value = servidor
    vlanParaServidor.value = vlan?.id ?? null
    servidorAbierto.value = true
}

/* Tomar control de lo adoptado (§4.1) */
const tomarControlAbierto = ref(false)
const objetivoControl = shallowRef<{ entidad: VistaPreviaTomarControl['entidad'], id: number, nombre: string } | null>(null)

function abrirTomarControl(entidad: VistaPreviaTomarControl['entidad'], id: number, nombre: string) {
    objetivoControl.value = { entidad, id, nombre }
    tomarControlAbierto.value = true
}

/** «Asignar red» desde lo que falta: abre la edición del servidor. */
function completarControl() {
    const objetivo = objetivoControl.value
    const servidor = objetivo?.entidad === 'servidor_pppoe' ? red.value?.servidores_pppoe.find(s => s.id === objetivo.id) : undefined
    const vlan = objetivo?.entidad === 'vlan' ? red.value?.vlans.find(v => v.id === objetivo.id) : undefined
    if (servidor && puede('servidores_pppoe.editar')) {
        abrirServidor(servidor)
    }
    else if (vlan && puede('vlans.editar')) {
        abrirVlan(vlan)
    }
}

/* Eliminar */
const porEliminar = shallowRef<{ tipo: 'vlan', fila: Vlan } | { tipo: 'servidor', fila: ServidorPppoe } | null>(null)
const eliminarAbierto = ref(false)

function pedirEliminar(objetivo: { tipo: 'vlan', fila: Vlan } | { tipo: 'servidor', fila: ServidorPppoe }) {
    porEliminar.value = objetivo
    eliminarAbierto.value = true
}

const textoEliminar = computed(() => {
    const objetivo = porEliminar.value
    if (!objetivo) {
        return { titulo: '', efecto: '' }
    }
    const enRouter = objetivo.fila.estado === 'administrado' ? ' Argos lo borra también del router (solo lo que tiene su comentario).' : ' Es adoptado: solo se borra de Argos, el router queda igual.'
    return objetivo.tipo === 'vlan'
        ? { titulo: `Eliminar VLAN ${objetivo.fila.vlan_id}`, efecto: `Se quita la VLAN ${objetivo.fila.nombre}.${enRouter}` }
        : { titulo: `Eliminar ${objetivo.fila.nombre}`, efecto: `Se quita el servidor PPPoE.${enRouter}` }
})

function ejecutarEliminar(): Promise<Resultado<null>> {
    const objetivo = porEliminar.value
    if (!objetivo) {
        return Promise.resolve({ ok: true, data: null })
    }
    return objetivo.tipo === 'vlan' ? useRedAcceso().eliminarVlan(objetivo.fila.id) : useRedAcceso().eliminarServidor(objetivo.fila.id)
}

function alEliminar() {
    toast.add({ title: `${textoEliminar.value.titulo.replace('Eliminar ', '')} eliminado`, icon: 'i-lucide-trash-2', color: 'success' })
    void alCambiar()
}

/* Una fila por VLAN (y por servidor en una interfaz sin VLAN). */
interface FilaAcceso {
    clave: string
    vlan: Vlan | null
    servidor: ServidorPppoe | null
}

const filas = computed<FilaAcceso[]>(() => [
    ...vlansVisibles.value.map(vlan => ({ clave: `vlan-${vlan.id}`, vlan, servidor: servidorDe(vlan) ?? null })),
    ...sinVlan.value.map(servidor => ({ clave: `servidor-${servidor.id}`, vlan: null, servidor })),
])

const columnas: TableColumn<FilaAcceso>[] = [
    { id: 'vlan', header: 'VLAN' },
    { id: 'llega', header: 'Por dónde llega', meta: { class: { th: 'hidden md:table-cell', td: 'hidden md:table-cell' } } },
    { id: 'servidor', header: 'Servidor PPPoE' },
    { id: 'red', header: 'Red que entrega', meta: { class: { th: 'hidden sm:table-cell', td: 'hidden sm:table-cell' } } },
    { id: 'servicios', header: 'Servicios', meta: { class: { th: 'hidden sm:table-cell w-24', td: 'hidden sm:table-cell' } } },
    { id: 'acciones', header: '', meta: { class: { th: 'w-12', td: 'text-end' } } },
]

/** «y IPv6 cuando haya bloque» o los pools que entrega. */
function textoIpv6(servidor: ServidorPppoe): string {
    const enlace = poolDe(servidor.ipv6_pool_enlace_id)
    const delegacion = poolDe(servidor.ipv6_pool_delegacion_id)
    if (!enlace && !delegacion) {
        return (direccionamiento.value?.bloques_ipv6.length ?? 0) ? 'sin pools IPv6' : 'y IPv6 cuando haya bloque'
    }
    return [enlace?.prefijo, delegacion?.prefijo].filter(Boolean).join(' · ')
}

function accionesFila(fila: FilaAcceso): AccionFila[] {
    const lista: AccionFila[] = []
    const { vlan, servidor } = fila
    if (vlan && puede('vlans.editar')) {
        lista.push({ etiqueta: `Editar VLAN ${vlan.vlan_id}`, icono: ICONOS.editar, alElegir: () => abrirVlan(vlan) })
    }
    if (servidor && puede('servidores_pppoe.editar')) {
        lista.push({ etiqueta: `Editar ${servidor.nombre}`, icono: ICONOS.editar, descripcion: 'Red, pools IPv6, perfil y autenticación', alElegir: () => abrirServidor(servidor) })
    }
    if (vlan && !servidor && puede('servidores_pppoe.crear')) {
        lista.push({ etiqueta: 'Agregar servidor PPPoE', icono: 'i-lucide-plus', alElegir: () => abrirServidor(null, vlan) })
    }
    if (puede('red_acceso.tomar_control')) {
        if (vlan?.estado === 'adoptado') {
            lista.push({ etiqueta: `Tomar control de la VLAN ${vlan.vlan_id}`, icono: 'i-lucide-hand', grupo: 'Adoptado', descripcion: 'Argos pasa a escribirla en el router', alElegir: () => abrirTomarControl('vlan', vlan.id, `VLAN ${vlan.vlan_id}`) })
        }
        if (servidor?.estado === 'adoptado') {
            lista.push({ etiqueta: `Tomar control de ${servidor.nombre}`, icono: 'i-lucide-hand', grupo: 'Adoptado', descripcion: 'Argos pasa a escribirlo en el router', alElegir: () => abrirTomarControl('servidor_pppoe', servidor.id, servidor.nombre) })
        }
    }
    if (servidor && puede('servidores_pppoe.eliminar')) {
        lista.push(servidor.servicios === 0
            ? { etiqueta: `Eliminar ${servidor.nombre}`, icono: 'i-lucide-trash-2', color: 'error', alElegir: () => pedirEliminar({ tipo: 'servidor', fila: servidor }) }
            : { etiqueta: `Eliminar ${servidor.nombre}`, icono: 'i-lucide-trash-2', color: 'error', apagada: true, descripcion: `Tiene ${formatearEntero(servidor.servicios)} servicios: muévelos antes` })
    }
    if (vlan && puede('vlans.eliminar')) {
        lista.push(servidor
            ? { etiqueta: `Eliminar VLAN ${vlan.vlan_id}`, icono: 'i-lucide-trash-2', color: 'error', apagada: true, descripcion: 'Tiene un servidor PPPoE: elimínalo antes' }
            : { etiqueta: `Eliminar VLAN ${vlan.vlan_id}`, icono: 'i-lucide-trash-2', color: 'error', alElegir: () => pedirEliminar({ tipo: 'vlan', fila: vlan }) })
    }
    return lista
}

defineExpose({
    abrirDescubrir: () => {
        descubrirAbierto.value = true
    },
    abrirVlan,
})
</script>

<template>
    <component
        :is="embebida ? 'div' : 'section'"
        class="flex min-w-0 flex-col gap-3"
        :class="embebida ? '' : 'surface-card p-4 sm:p-6'"
        :aria-label="embebida ? undefined : 'Red de acceso'"
        data-prueba="router-red-acceso"
    >
        <div
            v-if="!embebida"
            class="flex flex-wrap items-center justify-between gap-2"
        >
            <h2 class="flex items-center gap-2 text-base font-semibold text-highlighted">
                <UIcon
                    name="i-lucide-sliders-horizontal"
                    class="size-5 text-primary"
                />
                Red de acceso
            </h2>
            <div class="flex flex-wrap gap-2">
                <UButton
                    v-if="puede('red_acceso.descubrir')"
                    label="Detectar en el router"
                    icon="i-lucide-refresh-cw"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    data-prueba="abrir-descubrir"
                    @click="descubrirAbierto = true"
                />
                <UButton
                    v-if="puede('vlans.crear')"
                    label="Nueva VLAN"
                    icon="i-lucide-plus"
                    class="rounded-full"
                    data-prueba="nueva-vlan"
                    @click="abrirVlan(null)"
                />
            </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
            <template v-if="red?.olts.length">
                <USelect
                    v-model="oltFiltro"
                    :items="itemsOlt"
                    class="w-full sm:w-52"
                    aria-label="Filtrar por OLT"
                    data-prueba="filtro-olt"
                />
                <USelect
                    v-if="oltFiltro !== TODOS"
                    v-model="puertoFiltro"
                    :items="itemsPuerto"
                    class="w-full sm:w-44"
                    aria-label="Filtrar por puerto PON"
                    data-prueba="filtro-puerto"
                />
            </template>
            <span class="flex-1" />
            <UButton
                v-if="puede('routers.reconciliar')"
                label="Revisar deriva"
                icon="i-lucide-git-compare"
                color="neutral"
                variant="ghost"
                size="sm"
                data-prueba="abrir-deriva"
                @click="derivaAbierta = true"
            />
            <UButton
                label="OLT y puertos PON"
                icon="i-lucide-server"
                color="neutral"
                variant="ghost"
                size="sm"
                data-prueba="abrir-olts"
                @click="oltsAbierto = true"
            />
            <UButton
                v-if="puede('servidores_pppoe.crear')"
                label="Nuevo servidor PPPoE"
                icon="i-lucide-plus"
                color="neutral"
                variant="ghost"
                size="sm"
                data-prueba="nuevo-servidor-pppoe"
                @click="abrirServidor(null)"
            />
        </div>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <USkeleton
            v-else-if="!red"
            class="h-40 w-full"
        />
        <template v-else>
            <UAlert
                v-if="red.servicios_sin_servidor > 0 && red.servidores_pppoe.length"
                color="info"
                variant="subtle"
                icon="i-lucide-info"
                :title="`${red.servicios_sin_servidor.toLocaleString('es-GT')} ${red.servicios_sin_servidor === 1 ? 'servicio PPPoE sin servidor' : 'servicios PPPoE sin servidor'}`"
                description="Se asignan al editar cada servicio. Mientras, conservan el perfil de antes."
                data-prueba="servicios-sin-servidor"
            />
            <UEmpty
                v-if="vacio"
                icon="i-lucide-cable"
                title="Sin red de acceso registrada"
                description="Crea las VLAN y sus servidores PPPoE, o detecta lo que ya tiene el router y adóptalo."
                variant="naked"
                data-prueba="red-acceso-vacia"
            />
            <p
                v-else-if="!filas.length"
                class="text-sm text-muted"
            >
                Ninguna VLAN en ese puerto.
            </p>
            <UTable
                v-else
                :data="filas"
                :columns="columnas"
                :class="embebida ? '-mx-3 sm:-mx-4' : ''"
                :ui="{ thead: 'bg-(--ax-cabecera-tabla)', th: 'text-xs', td: 'py-2.5 align-top' }"
                data-prueba="arbol-red-acceso"
            >
                <template #vlan-cell="{ row }">
                    <div
                        class="flex min-w-0 flex-col"
                        :data-vlan="row.original.vlan?.id"
                        :data-servidor="row.original.vlan ? undefined : row.original.servidor?.id"
                    >
                        <span class="flex items-center gap-1 text-sm font-semibold text-highlighted">
                            {{ row.original.vlan ? `VLAN ${row.original.vlan.vlan_id}` : 'Sin VLAN' }}
                            <UIcon
                                v-if="row.original.vlan?.estado === 'adoptado'"
                                name="i-lucide-lock"
                                class="size-3.5 text-muted"
                                :title="ESTADOS.adoptado.explicacion"
                                aria-label="Adoptada: Argos no la toca"
                            />
                        </span>
                        <span class="font-mono text-xs text-muted">{{ row.original.vlan?.interfaz_padre ?? row.original.servidor?.interfaz }}</span>
                    </div>
                </template>
                <template #llega-cell="{ row }">
                    <div class="flex min-w-0 flex-col">
                        <span class="flex items-center gap-1 text-sm">
                            <UIcon
                                :name="row.original.vlan?.punto_acceso?.tipo === 'antena' ? 'i-lucide-radio-tower' : 'i-lucide-server'"
                                class="size-3.5 text-muted"
                            />
                            {{ row.original.vlan?.puerto_pon?.olt_nombre ?? row.original.vlan?.punto_acceso?.nombre ?? 'Directo' }}
                        </span>
                        <span class="text-xs text-muted">{{ row.original.vlan?.puerto_pon ? `puerto PON ${row.original.vlan.puerto_pon.identificador}` : 'sin OLT' }}</span>
                    </div>
                </template>
                <template #servidor-cell="{ row }">
                    <div
                        v-if="row.original.servidor"
                        class="flex min-w-0 flex-col"
                        :data-servidor="row.original.vlan ? row.original.servidor.id : undefined"
                    >
                        <span class="flex items-center gap-1 font-mono text-sm font-semibold text-highlighted">
                            {{ row.original.servidor.nombre }}
                            <UIcon
                                v-if="row.original.servidor.estado === 'adoptado'"
                                name="i-lucide-lock"
                                class="size-3.5 text-muted"
                                :title="ESTADOS.adoptado.explicacion"
                                aria-label="Adoptado: Argos no lo toca"
                            />
                            <UBadge
                                v-if="!row.original.servidor.activo"
                                label="Inactivo"
                                color="neutral"
                                variant="subtle"
                                size="sm"
                            />
                        </span>
                        <span
                            class="text-xs"
                            :class="row.original.servidor.local_address ? 'text-muted' : 'text-warning'"
                            :data-prueba="`local-address-${row.original.servidor.id}`"
                        >{{ row.original.servidor.local_address ? `local-address ${row.original.servidor.local_address}${row.original.servidor.local_address_derivado ? ` (${MARCA_GATEWAY_DERIVADO})` : ' (sale del gateway)'}` : 'Sin red IPv4' }}</span>
                    </div>
                    <div
                        v-else
                        class="flex flex-wrap items-center gap-2"
                    >
                        <span class="text-sm text-muted">Sin servidor PPPoE</span>
                        <UButton
                            v-if="puede('servidores_pppoe.crear') && row.original.vlan"
                            label="Agregar"
                            icon="i-lucide-plus"
                            color="neutral"
                            variant="outline"
                            size="xs"
                            class="rounded-full"
                            :data-prueba="`agregar-servidor-vlan-${row.original.vlan.id}`"
                            @click="abrirServidor(null, row.original.vlan)"
                        />
                    </div>
                </template>
                <template #red-cell="{ row }">
                    <div
                        v-if="row.original.servidor"
                        class="flex min-w-0 flex-col"
                    >
                        <span class="font-mono text-sm font-semibold text-highlighted">{{ redDe(row.original.servidor)?.cidr ?? 'Sin red: el router asigna' }}</span>
                        <span class="truncate text-xs text-muted">{{ textoIpv6(row.original.servidor) }}</span>
                    </div>
                    <span
                        v-else
                        class="text-muted"
                    >—</span>
                </template>
                <template #servicios-cell="{ row }">
                    <b class="text-highlighted tabular-nums">{{ row.original.servidor ? formatearEntero(row.original.servidor.servicios) : '—' }}</b>
                </template>
                <template #acciones-cell="{ row }">
                    <ContaMenuFila
                        :acciones="accionesFila(row.original)"
                        :nombre="row.original.vlan ? `VLAN ${row.original.vlan.vlan_id}` : (row.original.servidor?.nombre ?? '')"
                    />
                </template>
            </UTable>
            <p
                v-if="filas.length"
                class="flex items-center gap-1.5 text-xs text-muted"
            >
                <UIcon
                    name="i-lucide-info"
                    class="size-3.5 shrink-0"
                />
                Cada VLAN muestra la red que entrega: así se ve de dónde sale la IP de cada servicio. Lo adoptado del router lleva candado.
            </p>
        </template>

        <VlanModal
            v-if="puede('vlans.crear') || puede('vlans.editar')"
            v-model:open="vlanAbierta"
            :router-id="router.id"
            :vlan="vlanEditada"
            :olts="olts"
            @guardado="alCambiar"
        />
        <ServidorPppoeModal
            v-if="puede('servidores_pppoe.crear') || puede('servidores_pppoe.editar')"
            v-model:open="servidorAbierto"
            :router-id="router.id"
            :servidor="servidorEditado"
            :vlans="red?.vlans ?? []"
            :servidores="red?.servidores_pppoe ?? []"
            :direccionamiento="direccionamiento"
            :vlan-inicial="vlanParaServidor"
            @guardado="alCambiar"
        />
        <RedAccesoDescubrir
            v-if="puede('red_acceso.descubrir')"
            v-model:open="descubrirAbierto"
            :router="router"
            :direccionamiento="direccionamiento"
            @importado="alCambiar"
        />
        <RouterReconciliarModal
            v-if="puede('routers.reconciliar')"
            v-model:open="derivaAbierta"
            :router="router"
            @reconciliado="alCambiar"
        />
        <OltsSlideover
            v-if="puede('red_acceso.ver')"
            v-model:open="oltsAbierto"
            @cambiado="alCambiar"
        />
        <TomarControlModal
            v-if="objetivoControl && puede('red_acceso.tomar_control')"
            :id="objetivoControl.id"
            v-model:open="tomarControlAbierto"
            :entidad="objetivoControl.entidad"
            :nombre="objetivoControl.nombre"
            @tomado="alCambiar"
            @completar="completarControl"
        />
        <ConfirmacionModal
            v-if="puede('vlans.eliminar') || puede('servidores_pppoe.eliminar')"
            v-model:open="eliminarAbierto"
            :titulo="textoEliminar.titulo"
            :efecto="textoEliminar.efecto"
            confirmar="Eliminar"
            icono="i-lucide-trash-2"
            :ejecutar="ejecutarEliminar"
            @hecho="alEliminar"
        />
    </component>
</template>
