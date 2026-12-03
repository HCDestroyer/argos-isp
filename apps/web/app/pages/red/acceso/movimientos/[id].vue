<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { TableColumn } from '@nuxt/ui'

/**
 * Movimiento de un punto de acceso a otro router (tablero `Pend1203AntenaMovimiento`, aprobado por el
 * PM el 3 dic 2026): movidos, no movidos con «Reintentar los fallidos», de ellos «IP pública
 * pendiente» con su lista (respuesta 11: también el contador de Red › Direcciones IP), la limpieza
 * pendiente del router anterior, los servicios con su resultado y el historial del punto. Mientras el
 * job corre, se vuelve a leer cada 3 s. `GET /puntos-acceso/movimientos/:id` (`red_acceso.ver`).
 */
definePageMeta({ permiso: 'red_acceso.ver' })

const route = useRoute()
const { puede } = usePermisos()
const id = computed(() => Number(route.params.id))

const movimiento = shallowRef<MovimientoPuntoAcceso | null>(null)
const punto = shallowRef<PuntoAcceso | null>(null)
const tramos = shallowRef<TramoRouterPunto[]>([])
const resumen = shallowRef<MovimientoPuntoAccesoResumen | null>(null)
const servicios = shallowRef<Map<number, Servicio>>(new Map())
const problema = ref<Problem | null>(null)
const cargando = ref(false)
let temporizador: ReturnType<typeof setTimeout> | null = null

useHead(() => ({ title: `Movimiento #${id.value} · Red de acceso · ArgosIsp` }))

async function leerMovimiento() {
    const r = await usePuntosAcceso().movimiento(id.value)
    if (!r.ok) {
        problema.value = r.problema
        return false
    }
    movimiento.value = r.data
    problema.value = null
    return true
}

async function cargar() {
    cargando.value = true
    if (temporizador) {
        clearTimeout(temporizador)
    }
    const ok = await leerMovimiento()
    if (ok && movimiento.value) {
        const puntoId = movimiento.value.punto_acceso_id
        const [p, h, s, m] = await Promise.all([
            usePuntosAcceso().ver(puntoId),
            usePuntosAcceso().historial(puntoId),
            puede('servicios.ver') ? leerTodas(cursor => useServicios().listar({ punto_acceso_id: puntoId, limit: 200 }, cursor)) : null,
            leerTodas(cursor => usePuntosAcceso().movimientos(puntoId, undefined, cursor), 4),
        ])
        resumen.value = m.ok ? m.data.filas.find(x => x.id === id.value) ?? null : null
        punto.value = p.ok ? p.data : null
        tramos.value = h.ok ? h.data : []
        servicios.value = s?.ok ? new Map(s.data.filas.map(x => [x.id, x])) : new Map()
    }
    cargando.value = false
    programar()
}

function programar() {
    if (movimiento.value?.estado === 'en_curso') {
        temporizador = setTimeout(async () => {
            await leerMovimiento()
            programar()
        }, 3000)
    }
}

onMounted(cargar)
onBeforeUnmount(() => {
    if (temporizador) {
        clearTimeout(temporizador)
    }
})

/* Routers: el tramo que abrió este movimiento y el anterior. */
const tramoNuevo = computed(() => tramos.value.find(t => t.movimiento_id === id.value) ?? null)
const tramoAnterior = computed(() => (tramoNuevo.value ? tramos.value.find(t => t.hasta === tramoNuevo.value!.desde && t.id !== tramoNuevo.value!.id) ?? null : null))
const routerA = computed(() => resumen.value?.a_router_nombre ?? tramoNuevo.value?.router_nombre ?? `Router ${movimiento.value?.a_router_id ?? ''}`)
const routerDe = computed(() => resumen.value?.de_router_nombre ?? tramoAnterior.value?.router_nombre ?? (movimiento.value?.de_router_id ? `Router ${movimiento.value.de_router_id}` : 'Sin router'))
const nombrePunto = computed(() => punto.value?.etiqueta ?? `Punto ${movimiento.value?.punto_acceso_id ?? ''}`)
const estado = computed(() => (movimiento.value ? estadoMovimiento(movimiento.value) : null))

type Pestana = 'resumen' | 'servicios' | 'historial'
const pestana = ref<Pestana>('resumen')
const pestanas = computed<PestanaItem[]>(() => [
    { label: 'Resumen', value: 'resumen' },
    { label: 'Servicios', value: 'servicios', contador: movimiento.value?.total ?? 0 },
    { label: punto.value?.tipo === 'pon' ? 'Historial del puerto' : 'Historial de la antena', value: 'historial' },
])

type FilaServicio = MovimientoPuntoAcceso['servicios'][number]
const ipPendientes = computed(() => movimiento.value?.servicios.filter(s => s.ip_publica_pendiente) ?? [])
const fallidos = computed(() => movimiento.value?.servicios.filter(s => s.resultado === 'fallido') ?? [])

function codigo(fila: FilaServicio): string {
    return servicios.value.get(fila.servicio_id)?.codigo ?? `#${fila.servicio_id}`
}
function cliente(fila: FilaServicio): string {
    return servicios.value.get(fila.servicio_id)?.cliente_nombre ?? '—'
}
function ipv4(fila: FilaServicio): string {
    const ip = servicios.value.get(fila.servicio_id)?.ipv4
    if (!ip) {
        return '—'
    }
    return fila.ip_publica_pendiente ? `${ip} (conserva)` : ip
}

const columnasServicios: TableColumn<FilaServicio>[] = [
    { id: 'servicio', header: 'Servicio' },
    { id: 'cliente', header: 'Cliente' },
    { id: 'ipv4', header: 'IPv4' },
    { id: 'resultado', header: 'Resultado' },
]
const columnasIp: TableColumn<FilaServicio>[] = [
    { id: 'servicio', header: 'Servicio' },
    { id: 'cliente', header: 'Cliente' },
    { id: 'ipv4', header: 'IP que conserva' },
    { id: 'motivo', header: 'Por qué' },
    { id: 'ver', header: '' },
]

function descargarPendientes() {
    descargarCsv(`ip-publica-pendiente-movimiento-${id.value}.csv`, [
        ['Servicio', 'Cliente', 'IP que conserva', 'Por qué'],
        ...ipPendientes.value.map(f => [codigo(f), cliente(f), servicios.value.get(f.servicio_id)?.ipv4 ?? '', f.motivo ?? `${routerA.value} no tenía IP pública libre`]),
    ])
}

const reintentando = ref(false)
const problemaReintento = ref<Problem | null>(null)
async function reintentar() {
    reintentando.value = true
    problemaReintento.value = null
    const r = await usePuntosAcceso().reintentarMovimiento(id.value)
    reintentando.value = false
    if (!r.ok) {
        problemaReintento.value = r.problema
        return
    }
    movimiento.value = r.data
    seguirMovimientoIsla(id.value, nombrePunto.value, routerA.value, (m) => {
        movimiento.value = m
    })
    programar()
}
</script>

<template>
    <PanelPagina
        id="movimiento-punto"
        :titulo="`Movimiento de ${nombrePunto}`"
        icono="i-lucide-arrow-left-right"
        descripcion="Cada servicio pasa con su IP del rango nuevo; los fallidos se reintentan sin repetir los movidos"
    >
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <USkeleton
            v-else-if="!movimiento || !estado"
            class="h-80 w-full"
        />
        <section
            v-else
            class="surface-card flex min-w-0 flex-col overflow-hidden rounded-isla lg:min-h-0 lg:flex-1"
            data-prueba="movimiento"
            :data-estado="movimiento.estado"
        >
            <header class="flex flex-wrap items-start gap-3 border-b border-(--ax-borde) p-4">
                <div class="flex min-w-0 flex-1 flex-col">
                    <h2 class="text-lg font-bold text-highlighted">
                        {{ nombrePunto }}: {{ routerDe }} → {{ routerA }}
                    </h2>
                    <p class="text-meta text-muted">
                        Movimiento #{{ movimiento.id }} · {{ formatearFechaHora(movimiento.created_at) }}{{ resumen?.iniciado_por_nombre ? ` · ${resumen.iniciado_por_nombre}` : '' }} · «{{ movimiento.motivo }}»
                    </p>
                </div>
                <UBadge
                    :label="estado.label"
                    :icon="estado.icon"
                    :color="estado.color"
                    variant="soft"
                    size="lg"
                    data-prueba="estado-movimiento"
                />
            </header>

            <div class="grid grid-cols-2 gap-2 px-4 pt-4 sm:grid-cols-4">
                <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                    <span class="flex items-center gap-1 text-xs text-muted"><UIcon
                        name="i-lucide-check"
                        class="size-3.5 text-success"
                    />Movidos</span>
                    <span
                        class="text-xl font-bold text-highlighted tabular-nums"
                        data-prueba="kpi-movidos"
                    >{{ formatearEntero(movimiento.movidos) }}</span>
                </div>
                <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                    <span class="flex items-center gap-1 text-xs text-muted"><UIcon
                        name="i-lucide-x"
                        class="size-3.5 text-error"
                    />No se movieron</span>
                    <span
                        class="text-xl font-bold text-highlighted tabular-nums"
                        data-prueba="kpi-fallidos"
                    >{{ formatearEntero(movimiento.fallidos) }}</span>
                </div>
                <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                    <span class="flex items-center gap-1 text-xs text-muted"><UIcon
                        name="i-lucide-clock"
                        class="size-3.5"
                    />Pendientes</span>
                    <span class="text-xl font-bold text-highlighted tabular-nums">{{ formatearEntero(movimiento.pendientes) }}</span>
                </div>
                <div class="flex flex-col rounded-xl bg-(--ax-warning-fondo) px-3 py-2 text-warning">
                    <span class="flex items-center gap-1 text-xs"><UIcon
                        name="i-lucide-triangle-alert"
                        class="size-3.5"
                    />De ellos, IP pública pendiente</span>
                    <span class="text-xl font-bold tabular-nums">{{ formatearEntero(movimiento.ip_publica_pendiente) }}</span>
                </div>
            </div>

            <div class="px-4 pt-4">
                <Pestanas
                    v-model="pestana"
                    :items="pestanas"
                    etiqueta="Movimiento"
                />
            </div>

            <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
                <template v-if="pestana === 'resumen'">
                    <section
                        v-if="movimiento.ip_publica_pendiente"
                        class="flex flex-col gap-2 border-b border-(--ax-borde) p-4"
                        data-prueba="ip-publica-pendiente"
                    >
                        <div class="flex items-center gap-2">
                            <h3 class="flex-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                                IP pública pendiente · {{ formatearEntero(movimiento.ip_publica_pendiente) }}
                            </h3>
                            <UButton
                                label="Descargar (CSV)"
                                variant="link"
                                size="sm"
                                class="p-0"
                                @click="descargarPendientes"
                            />
                        </div>
                        <p class="text-sm text-muted">
                            Conservan su IP pública anterior y navegan. Se quita la marca sola cuando reciben una IP pública de {{ routerA }} (por ejemplo, al agregar una red pública y editar el servicio).
                        </p>
                        <UTable
                            :data="ipPendientes"
                            :columns="columnasIp"
                            :ui="{ th: 'px-2 py-2', td: 'px-2 py-2.5' }"
                        >
                            <template #servicio-cell="{ row }">
                                <span class="font-mono text-sm font-semibold text-highlighted">{{ codigo(row.original) }}</span>
                            </template>
                            <template #cliente-cell="{ row }">
                                {{ cliente(row.original) }}
                            </template>
                            <template #ipv4-cell="{ row }">
                                <span class="font-mono text-sm">{{ servicios.get(row.original.servicio_id)?.ipv4 ?? '—' }}</span>
                            </template>
                            <template #motivo-cell="{ row }">
                                <span class="text-sm text-muted">{{ row.original.motivo ?? `${routerA} no tenía IP pública libre` }}</span>
                            </template>
                            <template #ver-cell="{ row }">
                                <UButton
                                    v-if="puede('servicios.ver')"
                                    label="Ver servicio"
                                    variant="link"
                                    size="sm"
                                    class="p-0"
                                    :to="`/servicios/${row.original.servicio_id}`"
                                />
                            </template>
                        </UTable>
                    </section>

                    <section
                        class="flex flex-col gap-2 border-b border-(--ax-borde) p-4"
                        data-prueba="no-movidos"
                    >
                        <div class="flex items-center gap-2">
                            <h3 class="flex-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                                No se movieron · {{ formatearEntero(fallidos.length) }}
                            </h3>
                            <UButton
                                v-if="fallidos.length && movimiento.estado !== 'en_curso' && puede('puntos_acceso.mover_router')"
                                label="Reintentar los fallidos"
                                icon="i-lucide-refresh-cw"
                                color="neutral"
                                variant="outline"
                                size="sm"
                                :loading="reintentando"
                                data-prueba="reintentar-fallidos"
                                @click="reintentar"
                            />
                        </div>
                        <ProblemaAlerta
                            v-if="problemaReintento"
                            :problema="problemaReintento"
                        />
                        <div
                            v-for="fila in fallidos"
                            :key="fila.servicio_id"
                            class="flex items-start gap-3 rounded-xl border border-error/30 bg-(--ax-error-fondo) p-3"
                            data-prueba="fallido"
                        >
                            <UIcon
                                name="i-lucide-x"
                                class="mt-0.5 size-4 shrink-0 text-error"
                            />
                            <div class="flex min-w-0 flex-1 flex-col">
                                <span class="font-semibold text-highlighted">{{ codigo(fila) }} · {{ cliente(fila) }}</span>
                                <span class="text-sm text-muted">{{ fila.motivo ?? 'Sin motivo' }}</span>
                            </div>
                            <UButton
                                v-if="puede('servicios.editar')"
                                label="Editar servicio"
                                variant="link"
                                size="sm"
                                class="p-0"
                                :to="`/servicios/${fila.servicio_id}`"
                            />
                        </div>
                        <p
                            v-if="!fallidos.length"
                            class="text-sm text-muted"
                        >
                            {{ movimiento.estado === 'en_curso' ? 'Ninguno por ahora.' : 'Todos se movieron.' }}
                        </p>
                    </section>

                    <section class="flex flex-col gap-2 p-4">
                        <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                            Limpieza en {{ routerDe }}
                        </h3>
                        <div
                            class="flex items-start gap-3 rounded-xl p-3"
                            :class="movimiento.limpieza_pendiente.length ? 'border border-warning/40 bg-(--ax-warning-fondo)' : 'bg-(--ax-panel)'"
                            data-prueba="limpieza"
                        >
                            <UIcon
                                :name="movimiento.limpieza_pendiente.length ? 'i-lucide-clock' : 'i-lucide-check'"
                                class="mt-0.5 size-4 shrink-0"
                                :class="movimiento.limpieza_pendiente.length ? 'text-warning' : 'text-success'"
                            />
                            <div class="flex flex-col text-sm">
                                <span class="font-semibold text-highlighted">{{ movimiento.limpieza_pendiente.length ? 'Pendiente' : 'Sin pendientes' }}</span>
                                <span class="text-muted">{{ movimiento.limpieza_pendiente.length ? `${routerDe} no respondió. Argos quita las colas y los secrets viejos en cuanto vuelva; no afecta a los clientes.` : `Argos quita de ${routerDe} las colas y los secrets viejos de cada servicio movido.` }}</span>
                            </div>
                        </div>
                    </section>
                </template>

                <UTable
                    v-else-if="pestana === 'servicios'"
                    :data="movimiento.servicios"
                    :columns="columnasServicios"
                    :ui="{ th: 'px-4 py-2.5', td: 'px-4 py-3' }"
                    data-prueba="servicios-movimiento"
                >
                    <template #servicio-cell="{ row }">
                        <span class="font-mono text-sm font-semibold text-highlighted">{{ codigo(row.original) }}</span>
                    </template>
                    <template #cliente-cell="{ row }">
                        {{ cliente(row.original) }}
                    </template>
                    <template #ipv4-cell="{ row }">
                        <span class="font-mono text-sm text-muted">{{ ipv4(row.original) }}</span>
                    </template>
                    <template #resultado-cell="{ row }">
                        <UBadge
                            :label="resultadoServicioMovido(row.original).label"
                            :icon="resultadoServicioMovido(row.original).icon"
                            :color="resultadoServicioMovido(row.original).color"
                            variant="soft"
                        />
                    </template>
                </UTable>

                <div
                    v-else
                    class="px-4"
                >
                    <PuntoAccesoHistorial :punto-id="movimiento.punto_acceso_id" />
                </div>
            </div>
        </section>
    </PanelPagina>
</template>
