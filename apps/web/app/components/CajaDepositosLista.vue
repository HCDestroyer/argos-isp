<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { TabsItem } from '@nuxt/ui'

/**
 * Depósitos de efectivo en «Cajas y efectivo › Custodia y depósitos» (B5, tableros ContaB5Depositos y
 * ContaB5DepositosMovil; decisión 2 del PM, 14 dic 2026): los vigentes de fábrica y los anulados aparte
 * con el filtro «Anulados». Tres cifras (en camino, llegaron al banco y anulados del mes), la lista con
 * su menú ⋯ y «Anular depósito» con motivo (nivel 2) mientras el banco no lo muestra. En el teléfono,
 * Vigentes y Anulados; tocar un depósito abre su detalle con «Anular depósito» fijo abajo.
 */
const props = withDefaults(defineProps<{
    telefono?: boolean
}>(), {
    telefono: false,
})

const emit = defineEmits<{
    anulado: [deposito: DepositoCaja]
}>()

const { puede } = usePermisos()
const toast = useToast()
const isla = useIsla()
const hoy = hoyGuatemala()

const puedeAnular = computed(() => puede('cajas.anular_deposito'))

const filtro = ref<FiltroAnulados>('vig')
const busqueda = ref('')
const depositos = shallowRef<DepositoCaja[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

const itemsFiltro = computed<TabsItem[]>(() => [
    { label: 'Vigentes', value: 'vig' },
    { label: 'Anulados', value: 'anu' },
    ...(props.telefono ? [] : [{ label: 'Todos', value: 'tod' }]),
])

/** Se leen todos (`anulados=incluir`) para las tres cifras; la lista muestra lo del filtro. */
async function cargar() {
    cargando.value = true
    problema.value = null
    const resultado = await useDepositos().listar('tod', undefined, 200)
    cargando.value = false
    depositos.value = resultado.ok ? resultado.data.data : null
    problema.value = resultado.ok ? null : resultado.problema
}

onMounted(cargar)

const visibles = computed(() => (depositos.value ?? [])
    .filter(d => (filtro.value === 'vig' ? !d.anulado : filtro.value === 'anu' ? d.anulado : true))
    .filter(d => coincideDeposito(d, busqueda.value))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id))

const resumen = computed(() => (depositos.value ? resumenDepositos(depositos.value, hoy) : null))
const mes = computed(() => ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][Number(hoy.slice(5, 7)) - 1])

function horaDe(deposito: DepositoCaja): string {
    const dias = diasEntreFechas(deposito.fecha, hoy)
    const prefijo = dias === 0 ? 'hoy' : dias === 1 ? 'ayer' : formatearFecha(deposito.fecha).slice(0, 5)
    return `${prefijo} ${formatearHora(deposito.created_at)}`
}

/* Anular: nivel 2 con motivo. */
const aAnular = shallowRef<DepositoCaja | null>(null)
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
            { etiqueta: 'Boleta', valor: aAnular.value.boleta },
            { etiqueta: 'Monto', valor: formatearQuetzales(aAnular.value.monto) },
            { etiqueta: 'Cuenta', valor: aAnular.value.cuenta_nombre },
            { etiqueta: 'Salió de', valor: origenDeposito(aAnular.value).titulo },
        ]
    : []))

const efectoAnular = computed(() => {
    const d = aAnular.value
    if (!d) {
        return ''
    }
    const destino = d.origen === 'custodia' ? `a la custodia de ${d.custodio_nombre ?? 'quien lo depositó'}` : `al turno de ${d.caja_nombre ?? 'la caja'}`
    return `Los ${formatearQuetzales(d.monto)} vuelven ${destino} y dejan de estar «en camino al banco». La boleta ${d.boleta} queda libre para usarla otra vez. En el libro queda un asiento de reverso con fecha de hoy; el original no se borra.`
})

async function anular(motivo: string, clave: string): Promise<Resultado<DepositoCaja>> {
    if (!aAnular.value) {
        return { ok: false, problema: { type: 'about:blank', title: 'Sin depósito', status: 0 } }
    }
    const resultado = await useDepositos().anular(aAnular.value.id, motivo, clave)
    return resultado.ok ? resultado : { ok: false, problema: problemaAnularDeposito(resultado.problema) }
}

function alAnular(deposito: DepositoCaja) {
    detalle.value = null
    const destino = deposito.origen === 'custodia' ? `la custodia de ${deposito.custodio_nombre ?? 'quien lo depositó'}` : 'su turno'
    isla.avisarHecho(`Depósito ${deposito.boleta} anulado · ${formatearQuetzales(deposito.monto)} volvió a ${destino}`, {
        accion: props.telefono ? undefined : { etiqueta: 'Ver anulados', alElegir: () => (filtro.value = 'anu'), prueba: 'ver-anulados' },
    })
    emit('anulado', deposito)
    void cargar()
}

async function verBoleta(deposito: DepositoCaja) {
    const fallo = await abrirPdf(() => useDepositos().archivo(deposito.id), deposito.archivo_nombre ?? `boleta-${deposito.boleta}`)
    if (fallo) {
        toast.add({ title: 'No se pudo abrir la boleta', description: fallo.detail ?? fallo.title, icon: 'i-lucide-circle-alert', color: 'error' })
    }
}

function acciones(deposito: DepositoCaja): AccionFila[] {
    const lista: AccionFila[] = []
    if (deposito.con_archivo) {
        const quien = deposito.registrado_por_nombre ? ` que subió ${deposito.registrado_por_nombre}` : ' que se subió al depositar'
        lista.push({ etiqueta: 'Ver la boleta', icono: 'i-lucide-image', descripcion: deposito.archivo_tipo === 'application/pdf' ? `PDF${quien}` : `Foto${quien}`, alElegir: () => void verBoleta(deposito) })
    }
    if (deposito.estado === 'acreditado' && !deposito.anulado && puede('bancos.ver')) {
        lista.push({ etiqueta: 'Ver la conciliación', icono: 'i-lucide-landmark', descripcion: deposito.acreditado_en ? `Estado de cuenta del ${formatearFechaCorta(deposito.acreditado_en)}` : undefined, to: '/bancos/extractos' })
    }
    else if (puede('libro.ver')) {
        // directo al asiento del depósito; sin él (versión anterior de la API), el diario filtrado por depósitos
        lista.push(deposito.asiento_id
            ? { etiqueta: 'Ver el asiento en el libro', icono: 'i-lucide-book-open', descripcion: `Asiento #${deposito.asiento_id}`, to: `/libro?asiento=${deposito.asiento_id}` }
            : { etiqueta: 'Ver el asiento en el libro', icono: 'i-lucide-book-open', descripcion: `Depósito del ${formatearFechaCorta(deposito.fecha)}`, to: '/libro?origen=deposito' })
    }
    if (puedeAnular.value && !deposito.anulado) {
        const enBanco = deposito.estado === 'acreditado'
        const enAprobacion = !enBanco && Boolean(deposito.diferencia_pendiente_id)
        const bloqueado = enBanco || enAprobacion
        lista.push({
            etiqueta: 'Anular depósito',
            icono: bloqueado ? 'i-lucide-lock' : 'i-lucide-x',
            color: 'error',
            apagada: bloqueado,
            descripcion: enBanco
                ? `Ya está en el banco (conciliado el ${formatearFechaCorta(deposito.acreditado_en ?? deposito.fecha)}). Para anularlo, primero anula esa conciliación.`
                : enAprobacion
                    ? 'Una diferencia por aprobar lo usa. Primero apruébala o recházala en la conciliación.'
                    : `El efectivo vuelve ${deposito.origen === 'custodia' ? `a la custodia de ${deposito.custodio_nombre ?? 'quien lo depositó'}` : 'al turno'}`,
            alElegir: bloqueado ? undefined : () => (aAnular.value = deposito),
        })
    }
    return lista
}

/* Teléfono: detalle a pantalla completa con «Anular depósito» abajo. */
const detalle = shallowRef<DepositoCaja | null>(null)
const detalleAbierto = computed({
    get: () => detalle.value !== null,
    set: (valor) => {
        if (!valor) {
            detalle.value = null
        }
    },
})

/** Nunca una ventana encima de otra: se cierra el detalle y se abre la confirmación. */
function anularDesdeDetalle() {
    const deposito = detalle.value
    detalle.value = null
    void nextTick(() => {
        aAnular.value = deposito
    })
}

defineExpose({ cargar })
</script>

<template>
    <section
        class="flex shrink-0 flex-col"
        aria-label="Depósitos"
        data-prueba="depositos-lista"
    >
        <div class="flex flex-wrap items-center gap-2.5 px-3 pt-3 sm:px-4">
            <UTabs
                v-model="filtro"
                :items="itemsFiltro"
                :content="false"
                size="xs"
                :class="telefono ? 'w-full' : 'w-auto'"
                :ui="{ trigger: telefono ? 'flex-1' : '' }"
                aria-label="Depósitos vigentes, anulados o todos"
                data-prueba="filtro-depositos"
            />
            <UInput
                v-if="!telefono"
                v-model="busqueda"
                icon="i-lucide-search"
                placeholder="Boleta, banco o persona…"
                aria-label="Buscar depósito"
                class="w-full sm:w-72"
                :ui="{ base: 'rounded-full' }"
            />
            <span class="flex-1" />
            <span
                v-if="!telefono"
                class="text-xs text-muted"
            >Los anulados no se borran: se ven con el filtro «Anulados».</span>
        </div>

        <UAlert
            v-if="!puedeAnular"
            class="mx-3 mt-3 sm:mx-4"
            color="neutral"
            variant="subtle"
            icon="i-lucide-eye"
            title="Solo puedes ver."
            description="Anular un depósito necesita el permiso «Anular depósito». Pídeselo a un administrador."
            data-prueba="depositos-solo-lectura"
        />

        <!-- Error: sin cifras ni lista. -->
        <div
            v-if="problema"
            class="p-3 sm:p-4"
        >
            <ProblemaAlerta
                :problema="{ ...problema, title: 'No se pudieron leer los depósitos.', detail: `${problema.detail ?? problema.title}. No se muestra ningún total hasta leerlos.` }"
                :reintentar="cargar"
                :reintentando="cargando"
            />
        </div>

        <!-- Cargando. -->
        <div
            v-else-if="!depositos"
            class="flex flex-col gap-3 p-3 sm:p-4"
            aria-busy="true"
        >
            <div class="flex gap-2.5">
                <USkeleton
                    v-for="n in (telefono ? 1 : 3)"
                    :key="n"
                    class="h-18 flex-1 rounded-xl"
                />
            </div>
            <USkeleton
                v-for="n in 5"
                :key="`f${n}`"
                class="h-10 w-full"
            />
        </div>

        <template v-else>
            <div
                v-if="resumen"
                class="flex gap-2.5 px-3 pt-3 sm:px-4"
                data-prueba="depositos-kpis"
            >
                <ContaKpi
                    titulo="En camino al banco"
                    icono="i-lucide-clock"
                    :valor="formatearQuetzales(resumen.enCamino.monto)"
                    :detalle="`${resumen.enCamino.cantidad} ${resumen.enCamino.cantidad === 1 ? 'depósito' : 'depósitos'}${resumen.enCamino.masViejo ? ` · el más viejo de ${resumen.enCamino.masViejo}` : ''}`"
                />
                <ContaKpi
                    v-if="!telefono"
                    :titulo="`Llegaron al banco en ${mes}`"
                    icono="i-lucide-check"
                    :valor="formatearQuetzales(resumen.enBanco.monto)"
                    :detalle="`${resumen.enBanco.cantidad} ${resumen.enBanco.cantidad === 1 ? 'depósito conciliado' : 'depósitos conciliados'}`"
                />
                <ContaKpi
                    v-if="!telefono"
                    :titulo="`Anulados en ${mes}`"
                    icono="i-lucide-circle-x"
                    :valor="String(resumen.anulados.cantidad)"
                    :detalle="`${formatearQuetzales(resumen.anulados.monto)} · volvieron a la custodia`"
                />
            </div>

            <UEmpty
                v-if="!visibles.length"
                class="py-10"
                icon="i-lucide-landmark"
                :title="filtro === 'anu' ? 'No hay depósitos anulados' : 'No hay depósitos en camino al banco'"
                :description="filtro === 'anu' ? 'Un depósito anulado sigue aquí con su motivo.' : 'Cuando alguien deposite el efectivo de su custodia o de un turno, aparece aquí hasta que el banco lo muestre.'"
                variant="naked"
                data-prueba="depositos-vacio"
            />

            <div
                v-else
                role="table"
                aria-label="Depósitos"
                class="mt-3 flex flex-col"
            >
                <div
                    role="row"
                    class="hidden grid-cols-[6rem_minmax(0,1.35fr)_minmax(0,1.35fr)_7.5rem_minmax(0,1.25fr)_2.25rem] gap-x-4 border-y border-(--ax-borde) bg-(--ax-cabecera-tabla) px-4 py-2 text-xs font-semibold text-muted uppercase lg:grid"
                >
                    <span role="columnheader">Fecha</span>
                    <span role="columnheader">Boleta y cuenta</span>
                    <span role="columnheader">De dónde salió el efectivo</span>
                    <span
                        role="columnheader"
                        class="text-end"
                    >Monto</span>
                    <span role="columnheader">Estado</span>
                    <span role="columnheader"><span class="sr-only">Acciones</span></span>
                </div>
                <ul
                    role="rowgroup"
                    class="divide-y divide-(--ax-borde) max-lg:mx-3 max-lg:rounded-2xl max-lg:ring max-lg:ring-(--ax-borde)"
                    data-prueba="depositos-filas"
                >
                    <li
                        v-for="d in visibles"
                        :key="d.id"
                        role="row"
                        class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 lg:grid-cols-[6rem_minmax(0,1.35fr)_minmax(0,1.35fr)_7.5rem_minmax(0,1.25fr)_2.25rem]"
                        :class="d.anulado ? 'bg-(--ax-panel)' : ''"
                        :data-deposito="d.id"
                        @click="telefono ? (detalle = d) : undefined"
                    >
                        <span
                            role="cell"
                            class="hidden text-sm lg:block"
                        >
                            {{ formatearFechaCorta(d.fecha) }}
                            <span class="block text-xs text-muted">{{ horaDe(d) }}</span>
                        </span>
                        <span
                            role="cell"
                            class="min-w-0"
                        >
                            <span
                                class="block font-mono font-semibold"
                                :class="d.anulado ? 'text-dimmed line-through' : 'text-highlighted'"
                            >{{ d.boleta }}</span>
                            <span class="block truncate text-xs text-muted max-lg:hidden">{{ d.cuenta_nombre }}</span>
                        </span>
                        <span
                            role="cell"
                            class="min-w-0 max-lg:hidden"
                        >
                            <span class="flex items-center gap-1.5 truncate text-sm">
                                <UIcon
                                    :name="origenDeposito(d).icono"
                                    class="size-3.5 shrink-0"
                                />
                                {{ origenDeposito(d).titulo }}
                            </span>
                            <span class="block truncate text-xs text-muted">{{ origenDeposito(d).detalle }}</span>
                        </span>
                        <span
                            role="cell"
                            class="text-end font-bold tabular-nums"
                            :class="d.anulado ? 'text-dimmed line-through' : 'text-highlighted'"
                        >{{ formatearQuetzales(d.monto) }}</span>
                        <span
                            role="cell"
                            class="col-span-2 flex min-w-0 flex-wrap items-center gap-x-2 lg:col-span-1 lg:block"
                        >
                            <UBadge
                                :label="estadoDepositoCaja(d, hoy).etiqueta"
                                :icon="estadoDepositoCaja(d, hoy).icono"
                                :color="estadoDepositoCaja(d, hoy).color"
                                variant="soft"
                                class="rounded-full"
                                :data-estado-deposito="d.anulado ? 'anulado' : d.estado"
                            />
                            <span class="truncate text-xs text-muted lg:block">
                                <span class="lg:hidden">{{ formatearFechaCorta(d.fecha) }} · {{ origenDeposito(d).titulo }}</span>
                                <span class="max-lg:hidden">{{ estadoDepositoCaja(d, hoy).detalle }}</span>
                            </span>
                        </span>
                        <span
                            role="cell"
                            class="text-end max-lg:hidden"
                        >
                            <ContaMenuFila
                                :acciones="acciones(d)"
                                :nombre="`Depósito ${d.boleta}`"
                            />
                        </span>
                    </li>
                </ul>
            </div>
        </template>

        <p
            v-if="!telefono"
            class="mt-auto flex items-center gap-2 border-t border-(--ax-borde) px-4 py-3 text-xs text-muted"
        >
            <UIcon
                name="i-lucide-info"
                class="size-4 shrink-0"
            />
            Un depósito se anula solo mientras el banco no lo muestra. El efectivo vuelve a quien lo tenía y en el libro queda un reverso con fecha de hoy.
        </p>

        <AccionMotivoModal
            v-model:open="anulando"
            :titulo="`¿Anular el depósito ${aAnular?.boleta ?? ''}?`"
            :efecto="efectoAnular"
            confirmar="Anular depósito"
            icono="i-lucide-x"
            :resumen="resumenAnular"
            placeholder="Ej.: la boleta se registró dos veces"
            :ejecutar="anular"
            @hecho="alAnular"
        />

        <!-- Teléfono: detalle del depósito a pantalla completa. -->
        <UModal
            v-model:open="detalleAbierto"
            fullscreen
            :title="detalle ? `Depósito ${detalle.boleta}` : 'Depósito'"
            :description="detalle ? `${detalle.cuenta_nombre} · ${horaDe(detalle)}` : undefined"
        >
            <template #body>
                <div
                    v-if="detalle"
                    class="flex flex-col gap-3"
                    data-prueba="deposito-detalle"
                >
                    <dl class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl px-4 ring ring-(--ax-borde)">
                        <div class="flex items-center justify-between gap-3 py-2.5">
                            <dt class="text-sm text-muted">
                                Estado
                            </dt>
                            <dd>
                                <UBadge
                                    :label="estadoDepositoCaja(detalle, hoy).etiqueta"
                                    :icon="estadoDepositoCaja(detalle, hoy).icono"
                                    :color="estadoDepositoCaja(detalle, hoy).color"
                                    variant="soft"
                                    class="rounded-full"
                                />
                            </dd>
                        </div>
                        <div class="flex items-center justify-between gap-3 py-2.5">
                            <dt class="text-sm text-muted">
                                Monto
                            </dt>
                            <dd class="font-bold tabular-nums text-highlighted">
                                {{ formatearQuetzales(detalle.monto) }}
                            </dd>
                        </div>
                        <div class="flex items-center justify-between gap-3 py-2.5">
                            <dt class="text-sm text-muted">
                                Cuenta
                            </dt>
                            <dd class="text-end text-sm">
                                {{ detalle.cuenta_nombre }}
                            </dd>
                        </div>
                        <div class="flex items-center justify-between gap-3 py-2.5">
                            <dt class="text-sm text-muted">
                                Salió de
                            </dt>
                            <dd class="text-end text-sm">
                                {{ origenDeposito(detalle).titulo }}
                            </dd>
                        </div>
                        <div class="flex items-center justify-between gap-3 py-2.5">
                            <dt class="text-sm text-muted">
                                Depositado
                            </dt>
                            <dd class="text-end text-sm">
                                {{ horaDe(detalle) }}
                            </dd>
                        </div>
                    </dl>
                    <UButton
                        v-if="detalle.con_archivo"
                        label="Ver la boleta"
                        icon="i-lucide-image"
                        color="neutral"
                        variant="outline"
                        block
                        @click="verBoleta(detalle)"
                    />
                    <UAlert
                        v-if="!puedeAnular"
                        color="neutral"
                        variant="subtle"
                        icon="i-lucide-eye"
                        title="Solo puedes ver."
                        description="Anular un depósito necesita el permiso «Anular depósito»."
                    />
                    <UAlert
                        v-else-if="!detalle.anulado && detalle.estado === 'en_transito' && detalle.diferencia_pendiente_id"
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-lock"
                        title="Todavía no se puede anular."
                        description="Una diferencia por aprobar lo usa. Primero apruébala o recházala en la conciliación."
                        data-prueba="deposito-en-aprobacion"
                    />
                </div>
            </template>
            <template
                v-if="detalle && puedeAnular && !detalle.anulado && detalle.estado === 'en_transito' && !detalle.diferencia_pendiente_id"
                #footer
            >
                <UButton
                    label="Anular depósito"
                    icon="i-lucide-x"
                    color="error"
                    variant="outline"
                    block
                    size="lg"
                    data-prueba="anular-deposito-telefono"
                    @click="anularDesdeDetalle"
                />
            </template>
        </UModal>
    </section>
</template>
