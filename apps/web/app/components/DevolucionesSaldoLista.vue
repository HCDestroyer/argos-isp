<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { TabsItem } from '@nuxt/ui'
import Decimal from 'decimal.js'

/**
 * Devoluciones de saldo a favor (B5, tableros ContaB5DevolverFicha y ContaB5Devoluciones).
 * - Con `clienteId` (ficha del cliente, pestaña Pagos): las del cliente, con su menú ⋯.
 * - Sin él (Facturación › Pagos › «Devoluciones de saldo»): todas, con Vigentes, Anuladas y Todas,
 *   el buscador, lo devuelto en el mes y la vista rápida con «De dónde salió» y «Anular devolución».
 * Anular pide motivo (nivel 2); un 409 `devolucion_conciliada` se muestra en la ventana.
 */
const props = withDefaults(defineProps<{
    clienteId?: number | null
    telefono?: boolean
}>(), {
    clienteId: null,
    telefono: false,
})

const emit = defineEmits<{
    anulada: [devolucion: DevolucionSaldo]
}>()

const { puede, enlace } = usePermisos()
const isla = useIsla()
const hoy = hoyGuatemala()
const deCliente = computed(() => props.clienteId !== null)

const filtro = ref<'vig' | 'anu' | 'tod'>('vig')
const busqueda = ref('')
const devoluciones = shallowRef<DevolucionSaldo[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

const itemsFiltro = computed<TabsItem[]>(() => [
    { label: 'Vigentes', value: 'vig' },
    { label: 'Anuladas', value: 'anu' },
    ...(props.telefono ? [] : [{ label: 'Todas', value: 'tod' }]),
])

async function cargar() {
    if (!puede('pagos.ver')) {
        devoluciones.value = []
        return
    }
    cargando.value = true
    problema.value = null
    const resultado = await useDevolucionesSaldo().listar(props.clienteId ? { cliente_id: props.clienteId } : {}, undefined, 200)
    cargando.value = false
    devoluciones.value = resultado.ok ? resultado.data.data : null
    problema.value = resultado.ok ? null : resultado.problema
    if (elegida.value) {
        elegida.value = devoluciones.value?.find(d => d.id === elegida.value?.id) ?? null
    }
}

onMounted(cargar)

const visibles = computed(() => (devoluciones.value ?? [])
    .filter(d => deCliente.value || (filtro.value === 'vig' ? d.estado === 'vigente' : filtro.value === 'anu' ? d.estado === 'anulada' : true))
    .filter(d => coincideDevolucion(d, busqueda.value)))

const delMes = computed(() => {
    const lista = (devoluciones.value ?? []).filter(d => d.estado === 'vigente' && d.fecha.slice(0, 7) === hoy.slice(0, 7))
    return { monto: lista.reduce((s, d) => s.plus(d.monto), new Decimal(0)), cantidad: lista.length }
})
const nombreMes = computed(() => ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'][Number(hoy.slice(5, 7)) - 1])

/* Vista rápida (solo en la lista de todas). */
const elegida = shallowRef<DevolucionSaldo | null>(null)

function textoFuente(fuente: DevolucionSaldo['fuentes'][number]): string {
    return `${FUENTES_DEVOLUCION[fuente.tipo]} #${fuente.id}`
}

/* Anular con motivo. */
const aAnular = shallowRef<DevolucionSaldo | null>(null)
const anulando = computed({
    get: () => aAnular.value !== null,
    set: (valor) => {
        if (!valor) {
            aAnular.value = null
        }
    },
})

const resumenAnular = computed<ResumenConfirmacion[]>(() => (aAnular.value
    ? [
            { etiqueta: 'Cómo', valor: `${METODOS_DEVOLUCION[aAnular.value.metodo].etiqueta} ${aAnular.value.referencia}` },
            { etiqueta: 'Cuenta', valor: aAnular.value.cuenta_nombre },
            { etiqueta: 'Fecha', valor: formatearDiaMes(aAnular.value.fecha) },
        ]
    : []))

async function anular(motivo: string, clave: string): Promise<Resultado<DevolucionSaldo>> {
    if (!aAnular.value) {
        return { ok: false, problema: { type: 'about:blank', title: 'Sin devolución', status: 0 } }
    }
    const resultado = await useDevolucionesSaldo().anular(aAnular.value.id, motivo, clave)
    return resultado.ok ? resultado : { ok: false, problema: problemaDevolucion(resultado.problema) }
}

function alAnular(devolucion: DevolucionSaldo) {
    isla.avisarHecho(`Devolución anulada · ${formatearQuetzales(devolucion.monto)} volvieron a ser saldo a favor de ${devolucion.cliente_nombre}`)
    emit('anulada', devolucion)
    void cargar()
}

function acciones(devolucion: DevolucionSaldo): AccionFila[] {
    const lista: AccionFila[] = []
    if (puede('libro.ver')) {
        lista.push({ etiqueta: 'Ver el asiento en el libro', icono: 'i-lucide-book-open', descripcion: `Asiento #${devolucion.asiento_id}`, to: `/libro?asiento=${devolucion.asiento_id}` })
    }
    const [fuente] = devolucion.fuentes
    if (fuente?.tipo === 'pago') {
        lista.push({ etiqueta: 'De dónde salió', icono: 'i-lucide-files', descripcion: `${textoFuente(fuente)} · ${formatearQuetzales(fuente.monto)}`, to: enlace(`/pagos/${fuente.id}`) })
    }
    if (devolucion.estado === 'vigente' && puede('pagos.anular_devolucion')) {
        lista.push({ etiqueta: 'Anular devolución', icono: 'i-lucide-x', color: 'error', descripcion: 'El saldo vuelve al cliente', alElegir: () => (aAnular.value = devolucion) })
    }
    return lista
}

defineExpose({ cargar })
</script>

<template>
    <section
        class="flex min-h-0 min-w-0 flex-1 flex-col"
        aria-label="Devoluciones de saldo"
        data-prueba="devoluciones-lista"
    >
        <div
            v-if="!deCliente"
            class="flex flex-wrap items-center gap-2.5 px-3 pt-3 sm:px-4"
        >
            <UTabs
                v-model="filtro"
                :items="itemsFiltro"
                :content="false"
                size="xs"
                :class="telefono ? 'w-full' : 'w-auto'"
                :ui="{ trigger: telefono ? 'flex-1' : '' }"
                aria-label="Devoluciones vigentes, anuladas o todas"
                data-prueba="filtro-devoluciones"
            />
            <UInput
                v-if="!telefono"
                v-model="busqueda"
                icon="i-lucide-search"
                placeholder="Cliente, número de transferencia o cheque…"
                aria-label="Buscar devolución"
                class="w-full sm:w-80"
                :ui="{ base: 'rounded-full' }"
            />
            <span class="flex-1" />
            <span
                v-if="devoluciones && !telefono"
                class="text-xs text-muted"
                data-prueba="devoluciones-mes"
            >{{ nombreMes }}: <strong class="tabular-nums text-highlighted">{{ formatearQuetzales(delMes.monto) }}</strong> devueltos en {{ delMes.cantidad }}</span>
        </div>
        <h3
            v-else
            class="flex items-baseline gap-2 px-1 pt-2 text-xs font-semibold tracking-wide text-muted uppercase"
        >
            Devoluciones de saldo <span class="font-normal tracking-normal normal-case">· el dinero que se le regresó</span>
        </h3>

        <UAlert
            v-if="!puede('pagos.anular_devolucion')"
            class="mx-3 mt-3 sm:mx-4"
            color="neutral"
            variant="subtle"
            icon="i-lucide-eye"
            title="Solo puedes ver."
            :description="deCliente ? 'Devolver saldo necesita el permiso «Devolver saldo a favor»; anular una devolución, «Anular devolución».' : 'Anular una devolución necesita el permiso «Anular devolución». Para devolver, entra a la ficha del cliente.'"
        />

        <div
            v-if="problema"
            class="p-3 sm:p-4"
        >
            <ProblemaAlerta
                :problema="{ ...problema, title: 'No se pudieron leer las devoluciones.', detail: `${problema.detail ?? problema.title}. ${deCliente ? 'El saldo a favor no se muestra hasta leerlas.' : 'No se muestra ningún total hasta leerlas.'}` }"
                :reintentar="cargar"
                :reintentando="cargando"
            />
        </div>
        <div
            v-else-if="!devoluciones"
            class="flex flex-col gap-2 p-3 sm:p-4"
            aria-busy="true"
        >
            <USkeleton
                v-for="n in 4"
                :key="n"
                class="h-10 w-full"
            />
        </div>
        <UEmpty
            v-else-if="!visibles.length"
            class="py-8"
            icon="i-lucide-undo-2"
            :title="deCliente ? 'Aún no se le ha devuelto nada' : 'No hay devoluciones de saldo'"
            :description="deCliente ? 'Cuando le devuelvas su saldo a favor por transferencia o cheque, queda aquí con su número.' : 'Se registran desde la ficha de cada cliente, junto a su saldo a favor.'"
            variant="naked"
            data-prueba="devoluciones-vacio"
        />
        <div
            v-else
            class="mt-3 flex min-h-0 flex-1"
        >
            <div
                role="table"
                aria-label="Devoluciones de saldo"
                class="flex min-h-0 min-w-0 flex-1 flex-col"
            >
                <div
                    role="row"
                    class="hidden gap-x-4 border-y border-(--ax-borde) bg-(--ax-cabecera-tabla) px-4 py-2 text-xs font-semibold text-muted uppercase lg:grid"
                    :class="deCliente ? 'grid-cols-[5.5rem_minmax(0,1.1fr)_minmax(0,1.1fr)_7rem_minmax(0,1.8fr)_2.25rem]' : 'grid-cols-[5rem_minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_6.5rem_minmax(0,1.2fr)]'"
                >
                    <span role="columnheader">Fecha</span>
                    <span
                        v-if="!deCliente"
                        role="columnheader"
                    >Cliente</span>
                    <span role="columnheader">Cómo</span>
                    <span role="columnheader">Cuenta</span>
                    <span
                        role="columnheader"
                        class="text-end"
                    >Monto</span>
                    <span role="columnheader">Estado</span>
                    <span
                        v-if="deCliente"
                        role="columnheader"
                    ><span class="sr-only">Acciones</span></span>
                </div>
                <ul
                    role="rowgroup"
                    class="min-h-0 flex-1 divide-y divide-(--ax-borde) overflow-y-auto max-lg:rounded-2xl max-lg:ring max-lg:ring-(--ax-borde)"
                    :class="deCliente ? '' : 'max-lg:mx-3'"
                    data-prueba="devoluciones-filas"
                >
                    <li
                        v-for="d in visibles"
                        :key="d.id"
                        role="row"
                        class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3"
                        :class="[
                            deCliente ? 'lg:grid-cols-[5.5rem_minmax(0,1.1fr)_minmax(0,1.1fr)_7rem_minmax(0,1.8fr)_2.25rem]' : 'cursor-pointer lg:grid-cols-[5rem_minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_6.5rem_minmax(0,1.2fr)]',
                            d.estado === 'anulada' ? 'bg-(--ax-panel)' : '',
                            elegida?.id === d.id ? 'shadow-[inset_3px_0_0_var(--ui-primary)]' : '',
                        ]"
                        :data-devolucion="d.id"
                        @click="deCliente ? undefined : (elegida = d)"
                    >
                        <span
                            role="cell"
                            class="hidden text-sm lg:block"
                        >{{ formatearFechaCorta(d.fecha) }}</span>
                        <span
                            v-if="!deCliente"
                            role="cell"
                            class="min-w-0"
                        >
                            <span class="block truncate font-semibold text-highlighted">{{ d.cliente_nombre }}</span>
                            <span class="block text-xs text-muted">{{ d.cliente_codigo }}</span>
                        </span>
                        <span
                            role="cell"
                            class="min-w-0"
                            :class="deCliente ? '' : 'max-lg:hidden'"
                        >
                            <span class="flex items-center gap-1.5 text-sm">
                                <UIcon
                                    :name="METODOS_DEVOLUCION[d.metodo].icono"
                                    class="size-3.5 shrink-0"
                                />
                                {{ METODOS_DEVOLUCION[d.metodo].etiqueta }}
                            </span>
                            <span class="block font-mono text-xs text-muted">{{ d.referencia }}</span>
                        </span>
                        <span
                            role="cell"
                            class="truncate text-sm max-lg:hidden"
                        >{{ d.cuenta_nombre }}</span>
                        <span
                            role="cell"
                            class="text-end font-bold tabular-nums"
                            :class="d.estado === 'anulada' ? 'text-dimmed line-through' : 'text-highlighted'"
                        >{{ formatearQuetzales(d.monto) }}</span>
                        <span
                            role="cell"
                            class="col-span-2 flex min-w-0 flex-wrap items-center gap-x-2 lg:col-span-1 lg:block"
                        >
                            <UBadge
                                :label="estadoDevolucion(d).etiqueta"
                                :icon="estadoDevolucion(d).icono"
                                :color="estadoDevolucion(d).color"
                                variant="soft"
                                class="rounded-full"
                            />
                            <span class="truncate text-xs text-muted lg:block">
                                <span class="lg:hidden">{{ formatearFechaCorta(d.fecha) }} · </span>{{ detalleDevolucion(d, deCliente) }}
                            </span>
                        </span>
                        <span
                            v-if="deCliente"
                            role="cell"
                            class="text-end max-lg:hidden"
                        >
                            <ContaMenuFila
                                :acciones="acciones(d)"
                                :nombre="`Devolución ${d.referencia}`"
                            />
                        </span>
                    </li>
                </ul>
            </div>

            <!-- Vista rápida: no quita ancho a la lista en el teléfono (va encima). -->
            <aside
                v-if="!deCliente && elegida"
                class="flex w-96 shrink-0 flex-col border-l border-(--ax-borde) max-lg:fixed max-lg:inset-0 max-lg:z-50 max-lg:w-full max-lg:bg-(--ui-bg)"
                aria-label="Detalle de la devolución"
                data-prueba="devolucion-vista-rapida"
            >
                <div class="flex items-center gap-3 border-b border-(--ax-borde) p-4">
                    <span class="pastilla-icono pastilla-tono tono-marca size-9 shrink-0 rounded-lg">
                        <UIcon
                            name="i-lucide-undo-2"
                            class="size-4"
                        />
                    </span>
                    <div class="min-w-0 flex-1">
                        <p class="truncate font-semibold text-highlighted">
                            Devolución a {{ elegida.cliente_nombre }}
                        </p>
                        <p class="text-xs text-muted">
                            {{ METODOS_DEVOLUCION[elegida.metodo].etiqueta }} {{ elegida.referencia }} · {{ formatearFechaCorta(elegida.fecha) }}
                        </p>
                    </div>
                    <UButton
                        icon="i-lucide-x"
                        color="neutral"
                        variant="ghost"
                        aria-label="Cerrar"
                        @click="elegida = null"
                    />
                </div>
                <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm">
                    <dl class="flex flex-col gap-2">
                        <div class="flex justify-between gap-3">
                            <dt class="text-muted">
                                Monto
                            </dt>
                            <dd class="font-bold tabular-nums">
                                {{ formatearQuetzales(elegida.monto) }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3">
                            <dt class="text-muted">
                                Cuenta
                            </dt>
                            <dd class="text-end">
                                {{ elegida.cuenta_nombre }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3">
                            <dt class="text-muted">
                                Registró
                            </dt>
                            <dd
                                class="text-end"
                                data-prueba="devolucion-registro"
                            >
                                {{ [quienRegistro(elegida), formatearFechaHora(elegida.created_at)].filter(Boolean).join(' · ') }}
                            </dd>
                        </div>
                        <div class="flex items-center justify-between gap-3">
                            <dt class="text-muted">
                                Estado
                            </dt>
                            <dd>
                                <UBadge
                                    :label="estadoDevolucion(elegida).etiqueta"
                                    :icon="estadoDevolucion(elegida).icono"
                                    :color="estadoDevolucion(elegida).color"
                                    variant="soft"
                                    class="rounded-full"
                                />
                            </dd>
                        </div>
                    </dl>
                    <p class="text-xs font-semibold tracking-wide text-muted uppercase">
                        De dónde salió
                    </p>
                    <ul class="flex flex-col gap-1">
                        <li
                            v-for="fuente in elegida.fuentes"
                            :key="`${fuente.tipo}-${fuente.id}`"
                            class="flex justify-between gap-3"
                        >
                            <span>{{ textoFuente(fuente) }}</span>
                            <span class="tabular-nums">{{ formatearQuetzales(fuente.monto) }}</span>
                        </li>
                        <li
                            v-if="!elegida.fuentes.length"
                            class="text-muted"
                        >
                            —
                        </li>
                    </ul>
                    <p class="text-xs font-semibold tracking-wide text-muted uppercase">
                        Motivo
                    </p>
                    <p>{{ elegida.motivo }}</p>
                    <template v-if="elegida.estado === 'anulada'">
                        <p class="text-xs font-semibold tracking-wide text-muted uppercase">
                            Anulada
                        </p>
                        <p>{{ estadoDevolucion(elegida).detalle }}</p>
                    </template>
                </div>
                <div class="flex items-center gap-2 border-t border-(--ax-borde) p-3">
                    <UButton
                        v-if="puede('libro.ver')"
                        label="Ver en el libro"
                        icon="i-lucide-book-open"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :to="`/libro?asiento=${elegida.asiento_id}`"
                    />
                    <span class="flex-1" />
                    <UButton
                        v-if="elegida.estado === 'vigente' && puede('pagos.anular_devolucion')"
                        label="Anular devolución"
                        icon="i-lucide-x"
                        color="error"
                        variant="outline"
                        size="sm"
                        data-prueba="anular-devolucion"
                        @click="aAnular = elegida"
                    />
                </div>
            </aside>
        </div>

        <AccionMotivoModal
            v-model:open="anulando"
            :titulo="`¿Anular la devolución de ${aAnular ? formatearQuetzales(aAnular.monto) : ''}?`"
            :efecto="aAnular ? `Los ${formatearQuetzales(aAnular.monto)} vuelven a ser saldo a favor de ${aAnular.cliente_nombre} y se aplican solos a sus facturas pendientes (si tiene un servicio cortado, puede reactivarse). En el libro queda un reverso con fecha de hoy.` : ''"
            confirmar="Anular devolución"
            icono="i-lucide-x"
            :resumen="resumenAnular"
            placeholder="Ej.: el banco rechazó la transferencia"
            :ejecutar="anular"
            @hecho="alAnular"
        />
    </section>
</template>
