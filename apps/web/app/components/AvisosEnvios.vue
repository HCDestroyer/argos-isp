<script setup lang="ts">
import type { SelectItem, TableColumn } from '@nuxt/ui'

/**
 * Avisos › Envíos (tablero `Avisos`, estados `t: env` y `d: env`): registro de cada aviso que salió
 * (o no salió, y por qué) con filtros por cliente, aviso, canal y estado, paginación por cursor y el
 * detalle en un panel lateral («Omitido: ya salió por WhatsApp»). Los filtros iniciales pueden venir
 * en la URL (`canal`, `estado`, `evento`, `cliente_id`), como los conservaba `/notificaciones?tab=envios`.
 */
const props = defineProps<{
    eventos: EventoNotificacion[] | null
}>()

const route = useRoute()
const { puede } = usePermisos()
const nombres = useNombresClientes()

const TODOS = 'todos'
type Estado = EnvioNotificacion['estado']

function deQuery(nombre: string): string | null {
    const valor = route.query[nombre]
    return typeof valor === 'string' && valor ? valor : null
}

const canalInicial = deQuery('canal')
const estadoInicial = deQuery('estado')
const filtroCanal = ref<CanalAviso | typeof TODOS>(canalInicial && canalInicial in CANALES_AVISO ? canalInicial as CanalAviso : TODOS)
const filtroEstado = ref<Estado | typeof TODOS>(estadoInicial && estadoInicial in ESTADOS_ENVIO ? estadoInicial as Estado : TODOS)
const filtroEvento = ref<string | undefined>(deQuery('evento') ?? undefined)
const clienteId = ref(Number(deQuery('cliente_id')) || 0)
const clienteElegido = shallowRef<Cliente | null>(null)

const itemsCanal: SelectItem[] = [
    { label: 'Todos los canales', value: TODOS },
    ...(Object.keys(CANALES_AVISO) as CanalAviso[]).map(c => ({ label: CANALES_AVISO[c].etiqueta, value: c, icon: CANALES_AVISO[c].icono })),
]
const itemsEstado: SelectItem[] = [
    { label: 'Todos los estados', value: TODOS },
    ...(Object.keys(ESTADOS_ENVIO) as Estado[]).map(e => ({ label: ESTADOS_ENVIO[e].etiqueta, value: e, icon: ESTADOS_ENVIO[e].icono })),
]
const itemsEvento = computed(() => (props.eventos ?? [])
    .filter(e => e.grupo !== 'alerta')
    .map(e => ({ label: e.nombre, value: e.evento }))
    .sort((a, b) => a.label.localeCompare(b.label, 'es')))

function filtros(): FiltrosEnvios {
    const f: FiltrosEnvios = {}
    if (filtroCanal.value !== TODOS) {
        f.canal = filtroCanal.value
    }
    if (filtroEstado.value !== TODOS) {
        f.estado = filtroEstado.value
    }
    if (filtroEvento.value) {
        f.evento = filtroEvento.value
    }
    if (clienteId.value) {
        f.cliente_id = clienteId.value
    }
    return f
}

const envios = usePaginacionCursor(cursor => useEnviosNotificacion().listar(filtros(), cursor))

watch(() => envios.filas.value, (filas) => {
    if (puede('clientes.ver')) {
        void nombres.cargar(filas.map(e => e.cliente_id).filter((id): id is number => id !== null))
    }
})
watch([filtroCanal, filtroEstado, filtroEvento, clienteId], () => void envios.recargar())
onMounted(() => void envios.recargar())

function alElegirCliente(cliente: Cliente) {
    clienteElegido.value = cliente
    nombres.recordar(cliente.id, cliente.nombre)
}

function nombreEvento(evento: string): string {
    return props.eventos?.find(e => e.evento === evento)?.nombre ?? evento
}

/** «13 dic, 10:41» en hora de Guatemala. */
function fechaCorta(valor: string): string {
    return `${formatearFechaCorta(valor)}, ${formatearHora(valor)}`
}

function nombreCliente(id: number | null): string {
    return id === null ? 'Equipo' : nombres.nombre(id)
}

/** Motivos de «omitido» que la API da como código. */
const MOTIVOS: Record<string, string> = {
    entregado_por_iris: 'ya salió por WhatsApp',
}

function motivo(envio: EnvioNotificacion): string | null {
    return envio.motivo ? (MOTIVOS[envio.motivo] ?? envio.motivo) : null
}

const columnas: TableColumn<EnvioNotificacion>[] = [
    { id: 'fecha', header: 'Fecha', meta: { class: { th: 'hidden sm:table-cell', td: 'hidden sm:table-cell' } } },
    { id: 'cliente', header: 'Cliente', meta: { class: { th: 'hidden lg:table-cell', td: 'hidden lg:table-cell' } } },
    { accessorKey: 'evento', header: 'Aviso', meta: { class: { td: 'whitespace-normal min-w-40' } } },
    { accessorKey: 'canal', header: 'Canal', meta: { class: { th: 'hidden md:table-cell', td: 'hidden md:table-cell' } } },
    { accessorKey: 'destino', header: 'Destino', meta: { class: { th: 'hidden 2xl:table-cell', td: 'hidden 2xl:table-cell' } } },
    { accessorKey: 'estado', header: 'Estado' },
    { id: 'acciones', header: '', meta: { class: { td: 'text-right w-0' } } },
]

const envio = shallowRef<EnvioNotificacion | null>(null)
const detalleAbierto = ref(false)

function ver(e: EnvioNotificacion) {
    envio.value = e
    detalleAbierto.value = true
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col"
        data-prueba="avisos-envios"
    >
        <div class="grid gap-2 px-4 py-3 sm:grid-cols-2 sm:px-5 lg:grid-cols-[minmax(0,1fr)_14rem_11rem_11rem]">
            <ClienteSelector
                v-if="puede('clientes.ver')"
                v-model="clienteId"
                :seleccionado="clienteElegido"
                placeholder="Filtrar por cliente"
                aria-label="Filtrar por cliente"
                class="w-full"
                @elegido="alElegirCliente"
            />
            <USelectMenu
                v-model="filtroEvento"
                :items="itemsEvento"
                value-key="value"
                icon="i-lucide-search"
                placeholder="Filtrar por aviso"
                aria-label="Filtrar por aviso"
                :search-input="{ placeholder: 'Buscar un aviso…' }"
                clear
                class="w-full"
                data-prueba="filtro-evento-envio"
            />
            <USelect
                v-model="filtroCanal"
                :items="itemsCanal"
                aria-label="Filtrar envíos por canal"
                class="w-full"
            />
            <USelect
                v-model="filtroEstado"
                :items="itemsEstado"
                aria-label="Filtrar envíos por estado"
                class="w-full"
                data-prueba="filtro-estado-envio"
            />
        </div>
        <div
            v-if="envios.problema.value"
            class="px-4 pb-4 sm:px-5"
        >
            <ProblemaAlerta
                :problema="envios.problema.value"
                :reintentar="envios.recargar"
                :reintentando="envios.cargando.value"
            />
        </div>
        <template v-else>
            <UTable
                :data="envios.filas.value"
                :columns="columnas"
                :loading="envios.cargando.value"
                :ui="{ td: 'py-2.5', tr: 'cursor-pointer' }"
                data-prueba="tabla-envios"
                @select="(_e, fila) => ver(fila.original)"
            >
                <template #fecha-cell="{ row }">
                    <span class="text-sm whitespace-nowrap text-muted">{{ fechaCorta(row.original.created_at) }}</span>
                </template>
                <template #cliente-cell="{ row }">
                    <span class="text-sm font-semibold text-highlighted">{{ nombreCliente(row.original.cliente_id) }}</span>
                </template>
                <template #evento-cell="{ row }">
                    <div
                        class="flex min-w-0 flex-col gap-0.5"
                        :data-envio="row.original.id"
                    >
                        <span class="text-sm text-default">{{ nombreEvento(row.original.evento) }}</span>
                        <span class="text-xs text-muted lg:hidden">{{ nombreCliente(row.original.cliente_id) }}</span>
                        <span class="text-xs text-muted sm:hidden">{{ fechaCorta(row.original.created_at) }}</span>
                        <span class="hidden truncate text-xs text-muted md:block 2xl:hidden">{{ row.original.destino }}</span>
                        <span class="text-xs text-muted md:hidden">
                            <UIcon
                                :name="CANALES_AVISO[row.original.canal].icono"
                                class="size-3 align-middle"
                            /> {{ CANALES_AVISO[row.original.canal].etiqueta }}
                        </span>
                    </div>
                </template>
                <template #canal-cell="{ row }">
                    <span class="inline-flex items-center gap-1.5 text-sm">
                        <UIcon
                            :name="CANALES_AVISO[row.original.canal].icono"
                            class="size-4"
                        />
                        {{ CANALES_AVISO[row.original.canal].etiqueta }}
                    </span>
                </template>
                <template #destino-cell="{ row }">
                    <span class="text-sm text-muted">{{ row.original.destino }}</span>
                </template>
                <template #estado-cell="{ row }">
                    <div class="flex flex-col items-start gap-0.5">
                        <UBadge
                            :label="ESTADOS_ENVIO[row.original.estado].etiqueta"
                            :icon="ESTADOS_ENVIO[row.original.estado].icono"
                            :color="ESTADOS_ENVIO[row.original.estado].color"
                            variant="subtle"
                        />
                        <span
                            v-if="row.original.fallback_de"
                            class="text-xs text-muted"
                        >respaldo del #{{ row.original.fallback_de }}</span>
                    </div>
                </template>
                <template #acciones-cell="{ row }">
                    <UButton
                        icon="i-lucide-chevron-right"
                        color="neutral"
                        variant="ghost"
                        size="sm"
                        :aria-label="`Ver el envío ${row.original.id}`"
                        :data-prueba="`ver-envio-${row.original.id}`"
                        @click.stop="ver(row.original)"
                    />
                </template>
                <template #empty>
                    <UEmpty
                        icon="i-lucide-send"
                        title="No hay envíos con estos filtros"
                        variant="naked"
                    />
                </template>
            </UTable>
            <div class="flex flex-wrap items-center gap-2 border-t border-default px-4 py-3 sm:px-5">
                <span class="flex-1 text-xs text-muted">Más recientes primero · hora de Guatemala</span>
                <PaginacionCursor
                    :pagina="envios.pagina.value"
                    :hay-anterior="envios.hayAnterior.value"
                    :hay-siguiente="envios.haySiguiente.value"
                    :cargando="envios.cargando.value"
                    :filas="envios.filas.value.length"
                    @anterior="envios.anterior"
                    @siguiente="envios.siguiente"
                />
            </div>
        </template>

        <USlideover
            v-model:open="detalleAbierto"
            :title="envio ? `Envío #${formatearEntero(envio.id)}` : 'Envío'"
            :description="envio ? `${nombreEvento(envio.evento)} · ${CANALES_AVISO[envio.canal].etiqueta}` : undefined"
            :ui="{ content: 'sm:max-w-md', body: 'flex flex-col gap-4' }"
        >
            <template #body>
                <template v-if="envio">
                    <UAlert
                        v-if="envio.estado === 'omitido' || envio.estado === 'fallido'"
                        :color="envio.estado === 'fallido' ? 'error' : 'info'"
                        variant="subtle"
                        :icon="envio.estado === 'fallido' ? 'i-lucide-circle-x' : 'i-lucide-info'"
                        :title="envio.estado === 'fallido' ? 'Fallido.' : `Omitido${motivo(envio) ? `: ${motivo(envio)}` : ''}.`"
                        :description="envio.estado === 'fallido' ? (envio.error ?? undefined) : undefined"
                        data-prueba="motivo-envio"
                    />
                    <dl
                        class="flex flex-col divide-y divide-default text-sm"
                        data-prueba="detalle-envio"
                    >
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Cliente
                            </dt>
                            <dd class="text-right">
                                {{ nombreCliente(envio.cliente_id) }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Aviso
                            </dt>
                            <dd class="text-right">
                                {{ nombreEvento(envio.evento) }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Canal
                            </dt>
                            <dd class="text-right break-all">
                                {{ CANALES_AVISO[envio.canal].etiqueta }} · {{ envio.destino }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Estado
                            </dt>
                            <dd class="text-right">
                                {{ ESTADOS_ENVIO[envio.estado].etiqueta }} · {{ envio.intentos }} {{ envio.intentos === 1 ? 'intento' : 'intentos' }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Fecha
                            </dt>
                            <dd class="text-right">
                                {{ formatearFechaHora(envio.created_at) }} (Guatemala)
                            </dd>
                        </div>
                        <div
                            v-if="envio.enviado_en"
                            class="flex justify-between gap-3 py-2"
                        >
                            <dt class="text-muted">
                                Enviado
                            </dt>
                            <dd class="text-right">
                                {{ formatearFechaHora(envio.enviado_en) }}
                            </dd>
                        </div>
                        <div
                            v-if="envio.motivo"
                            class="flex justify-between gap-3 py-2"
                        >
                            <dt class="text-muted">
                                Motivo
                            </dt>
                            <dd class="text-right font-mono text-xs">
                                {{ envio.motivo }}
                            </dd>
                        </div>
                        <div
                            v-if="envio.error"
                            class="flex justify-between gap-3 py-2"
                        >
                            <dt class="text-muted">
                                Error
                            </dt>
                            <dd class="text-right text-error">
                                {{ envio.error }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Origen
                            </dt>
                            <dd class="text-right font-mono text-xs break-all">
                                {{ envio.origen }}
                            </dd>
                        </div>
                    </dl>
                    <section
                        v-if="envio.cuerpo"
                        class="flex flex-col gap-2"
                    >
                        <h3 class="text-xs font-semibold tracking-wide text-muted uppercase">
                            {{ envio.estado === 'enviado' ? 'Lo que se envió' : 'Lo que se iba a enviar' }}
                        </h3>
                        <div class="rounded-xl border border-default bg-elevated/50 p-3 text-sm whitespace-pre-line">
                            <p v-if="envio.asunto">
                                <span class="font-semibold">Asunto:</span> {{ envio.asunto }}
                            </p>{{ envio.cuerpo }}
                        </div>
                    </section>
                </template>
            </template>
            <template #footer>
                <div class="flex w-full justify-end">
                    <UButton
                        v-if="envio?.cliente_id && puede('clientes.ver')"
                        label="Ver cliente"
                        icon="i-lucide-user"
                        color="neutral"
                        variant="outline"
                        :to="`/clientes/${envio.cliente_id}`"
                    />
                </div>
            </template>
        </USlideover>
    </div>
</template>
