<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import Decimal from 'decimal.js'

/**
 * Cierre del turno de una caja de cobros en 3 pasos (tableros NuevoCierreCaja y PlanCajas,
 * `cajas.cerrar`; decisión del PM del 29 nov: el último paso es «Entregar», como en PlanCajas):
 *
 * 1. **Contar**: billetes y monedas; al lado, lo que debe haber según el resumen del turno
 *    (`GET /cajas/turno-actual/resumen`) y si falta o sobra.
 * 2. **Revisar**: lo cobrado por método y el motivo si hay diferencia (obligatorio).
 * 3. **Entregar**: lo contado, lo que queda en la caja para dar cambio (el fondo fijo: el de la caja
 *    o el de la empresa, `GET /cajas/ajustes`) y a quién se entrega el resto: las personas que da
 *    `GET /cajas/receptores` (con `cajas.recibir_entrega`), o «Lo deposito yo» si la empresa lo permite. «Cerrar y entregar»
 *    llama `POST /cajas/:id/cerrar` con `entregado_a` (sin `fondo_siguiente`: la API deja el fondo
 *    fijo, B1) y la API registra la entrega (`caja.entregada`).
 *
 * Después se muestra el resultado oficial (diferencia de la API, entrega e imprimir el corte).
 * Si el resumen no se puede leer no se muestra ningún «debe haber» inventado: se puede contar y
 * cerrar igual, y la API calcula la diferencia.
 */
const props = defineProps<{
    caja: Caja
}>()

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    hecho: [turno: TurnoCaja]
}>()

const usuario = useUsuarioActual()
const { puede } = usePermisos()
const impresion = useImpresionCaja()

/** 1 Contar, 2 Revisar, 3 Entregar; 4 = cerrada (resultado de la API). */
const paso = ref<1 | 2 | 3 | 4>(1)
const resumen = shallowRef<ResumenTurnoCaja | null>(null)
const cargando = ref(false)
const problemaResumen = ref<Problem | null>(null)
const conteo = ref<ConteoEfectivo>({})
const motivoTipo = ref<string | null>(null)
const nota = ref('')
const entregadoA = ref<number | undefined>(undefined)
const ajustes = shallowRef<AjustesCajas | null>(null)
const problemaAjustes = ref<Problem | null>(null)
const cargandoAjustes = ref(false)
const receptores = shallowRef<ReceptoresEntrega | null>(null)
const problemaReceptores = ref<Problem | null>(null)
const cargandoReceptores = ref(false)
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const cerrado = shallowRef<TurnoCaja | null>(null)
let clave = nuevaClaveIdempotencia()

const MOTIVOS = ['Faltó cambio', 'Error al cobrar', 'Billete falso', 'Otro']
const PASOS = [
    { numero: 1, titulo: 'Contar' },
    { numero: 2, titulo: 'Revisar' },
    { numero: 3, titulo: 'Entregar' },
] as const

const yo = computed(() => usuario.value?.id ?? null)
const contado = computed(() => totalConteo(conteo.value))
const esperado = computed(() => (resumen.value ? new Decimal(resumen.value.esperado) : null))
const diferencia = computed(() => (esperado.value ? contado.value.minus(esperado.value) : null))
const hayDiferencia = computed(() => Boolean(diferencia.value && !diferencia.value.isZero()))
const motivo = computed(() => [motivoTipo.value, nota.value.trim()].filter(Boolean).join(': '))

/** Fondo fijo con el que queda la caja: el propio o, sin él, el fondo de cambio de la empresa. */
const fondoFijo = computed(() => {
    const valor = props.caja.fondo_fijo_efectivo ?? props.caja.fondo_fijo ?? ajustes.value?.fondo_cobros
    return valor ? new Decimal(valor) : null
})
const reparto = computed(() => (fondoFijo.value ? repartoCierre(contado.value, fondoFijo.value) : null))
const hayEntrega = computed(() => Boolean(reparto.value?.entrega.gt(0)))
/** Personas que pueden recibir el efectivo («Nombre · Rol») y, si la empresa lo permite, «Lo deposito yo». */
const opcionesEntrega = computed(() => [
    ...(receptores.value?.data ?? []).filter(r => r.id !== yo.value).map(r => ({ label: etiquetaReceptor(r), value: r.id })),
    ...(receptores.value?.autoentrega && yo.value !== null ? [{ label: 'Lo deposito yo', value: yo.value }] : []),
])
const esAutoentrega = computed(() => entregadoA.value !== undefined && entregadoA.value === yo.value)
const nombreReceptor = computed(() => opcionesEntrega.value.find(o => o.value === entregadoA.value)?.label.split(' · ')[0] ?? null)

/** Duración del turno: «9 h 14 min». */
const duracion = computed(() => {
    const desde = resumen.value?.abierto_en
    if (!desde) {
        return null
    }
    const minutos = Math.max(0, Math.round((Date.now() - new Date(desde).getTime()) / 60_000))
    return `${Math.floor(minutos / 60)} h ${minutos % 60} min`
})

const subtitulo = computed(() => {
    if (!resumen.value) {
        return props.caja.turno_abierto_por_nombre ?? ''
    }
    const quien = resumen.value.abierto_por_nombre ?? props.caja.turno_abierto_por_nombre
    return [quien, `abierta ${formatearHora(resumen.value.abierto_en)}`, duracion.value].filter(Boolean).join(' · ')
})

/** Cobros por método (paso 2): efectivo contado; los demás se concilian en Bancos. */
const METODOS_CIERRE: Record<string, { etiqueta: string, icono: string, detalle: string }> = {
    caja: { etiqueta: 'Efectivo', icono: 'i-lucide-banknote', detalle: 'contado' },
    debito: { etiqueta: 'Tarjeta', icono: 'i-lucide-credit-card', detalle: 'cuadrar con el cierre del POS' },
    transferencia: { etiqueta: 'Transferencias', icono: 'i-lucide-zap', detalle: 'se concilian en Bancos' },
    ach: { etiqueta: 'ACH', icono: 'i-lucide-zap', detalle: 'se concilian en Bancos' },
    deposito: { etiqueta: 'Depósitos', icono: 'i-lucide-landmark', detalle: 'se concilian en Bancos' },
    remesa: { etiqueta: 'Remesas', icono: 'i-lucide-send', detalle: 'se concilian en Bancos' },
    agente: { etiqueta: 'Agente bancario', icono: 'i-lucide-store', detalle: 'los liquida el proveedor' },
}
const porMetodo = computed(() => (resumen.value?.cobros.por_metodo ?? []).map(m => ({
    ...m,
    ...(METODOS_CIERRE[m.metodo] ?? { etiqueta: m.metodo, icono: 'i-lucide-circle-dollar-sign', detalle: '' }),
})))

async function cargarResumen() {
    if (!puede('cajas.ver')) {
        return
    }
    cargando.value = true
    problemaResumen.value = null
    const resultado = await useCajas().resumen(props.caja.id)
    cargando.value = false
    resumen.value = resultado.ok ? resultado.data : null
    problemaResumen.value = resultado.ok ? null : resultado.problema
}

/** `GET /cajas/ajustes`: fondo de cambio de la empresa (si la caja no tiene uno propio) y «lo deposito yo». */
async function cargarAjustes() {
    if (!puede('cajas.ver')) {
        return
    }
    cargandoAjustes.value = true
    problemaAjustes.value = null
    const resultado = await useCustodia().ajustes()
    cargandoAjustes.value = false
    ajustes.value = resultado.ok ? resultado.data : null
    problemaAjustes.value = resultado.ok ? null : resultado.problema
}

/** `GET /cajas/receptores`: quién puede recibir el efectivo de esta caja y si se permite «Lo deposito yo». */
async function cargarReceptores() {
    cargandoReceptores.value = true
    problemaReceptores.value = null
    const resultado = await useCustodia().receptores(props.caja.id)
    cargandoReceptores.value = false
    receptores.value = resultado.ok ? resultado.data : null
    problemaReceptores.value = resultado.ok ? null : resultado.problema
}

watch(abierto, (valor) => {
    if (valor) {
        paso.value = 1
        conteo.value = {}
        motivoTipo.value = null
        nota.value = ''
        entregadoA.value = undefined
        problema.value = null
        cerrado.value = null
        clave = nuevaClaveIdempotencia()
        void cargarResumen()
        void cargarAjustes()
        void cargarReceptores()
    }
}, { immediate: true })

/** Con una sola opción (p. ej. solo «Lo deposito yo»), ya queda elegida. */
watch(opcionesEntrega, (opciones) => {
    if (entregadoA.value === undefined && opciones.length === 1) {
        entregadoA.value = opciones[0]?.value
    }
})

function ponerEnCero() {
    conteo.value = {}
}

const errorPaso2 = computed<string | null>(() => {
    if (hayDiferencia.value && motivo.value.length < 3) {
        return 'Hay diferencia: elige el motivo y escribe la nota.'
    }
    return null
})

const errorPaso3 = computed<string | null>(() => {
    if (!reparto.value) {
        return 'Sin el fondo fijo no se sabe cuánto entregas: reintenta leer los ajustes de cajas.'
    }
    if (hayEntrega.value && entregadoA.value === undefined) {
        return 'Elige a quién se lo entregas.'
    }
    return null
})

async function cerrar() {
    if (errorPaso2.value || errorPaso3.value || enviando.value) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = await useCajas().cerrar(props.caja.id, {
        contado: contado.value.toFixed(2),
        denominaciones: denominacionesDelConteo(conteo.value),
        motivo: motivo.value || null,
        ...(hayEntrega.value && entregadoA.value !== undefined ? { entregado_a: entregadoA.value } : {}),
    }, clave)
    enviando.value = false
    if (!resultado.ok) {
        problema.value = resultado.problema
        if (resultado.problema.status >= 400 && resultado.problema.status < 500 && resultado.problema.status !== 409) {
            clave = nuevaClaveIdempotencia()
        }
        return
    }
    cerrado.value = resultado.data
    paso.value = 4
    void useMiCaja().refrescar()
    emit('hecho', resultado.data)
}

/** Efectivo que salió de la caja con el cierre (lo que no quedó de fondo), según la API. */
const entregado = computed(() => {
    const turno = cerrado.value
    if (!turno?.contado) {
        return null
    }
    return turno.entregado_monto ?? new Decimal(turno.contado).minus(turno.fondo_siguiente ?? turno.contado).toFixed(2)
})

const imprimiendo = ref<FormatoImpresion | null>(null)
async function imprimirCorte(formato: FormatoImpresion) {
    imprimiendo.value = formato
    await nextTick()
    if (typeof window.print === 'function') {
        window.print()
    }
    imprimiendo.value = null
}
const formatoCaja = computed(() => impresion.formatoDe(props.caja.id))
</script>

<template>
    <UModal
        v-model:open="abierto"
        :dismissible="!enviando && paso !== 2 && paso !== 3"
        :ui="{ content: `${paso >= 3 ? 'sm:max-w-[32.5rem]' : 'sm:max-w-modal-ancho'} max-sm:h-dvh max-sm:max-h-dvh max-sm:rounded-none`, header: 'gap-3', body: 'p-0 sm:p-0', footer: 'bg-(--ax-cabecera-tabla)' }"
    >
        <template #title>
            <span class="flex items-center gap-3">
                <span class="pastilla-icono hidden bg-(--ax-success-fondo) text-success sm:flex">
                    <UIcon
                        :name="paso >= 3 ? 'i-lucide-banknote' : 'i-lucide-wallet'"
                        class="size-5"
                    />
                </span>
                <span
                    v-if="paso === 3"
                    class="flex flex-col"
                >
                    <span class="max-sm:hidden">Cerrar el turno · paso 3 de 3: entregar</span>
                    <span class="sm:hidden">Cerrar el turno</span>
                    <span
                        class="text-xs font-normal text-muted sm:hidden"
                        data-prueba="cierre-subtitulo"
                    >Paso 3 de 3 · Entregar</span>
                </span>
                <span
                    v-else
                    class="flex flex-col"
                >
                    <span>Cerrar {{ caja.nombre }}</span>
                    <span
                        class="text-xs font-normal text-muted"
                        data-prueba="cierre-subtitulo"
                    >
                        <span class="sm:hidden">{{ paso === 4 ? 'Cerrada' : `Paso ${paso} de 3 · ${PASOS[paso - 1]?.titulo}` }}</span>
                        <span class="hidden sm:inline">{{ subtitulo }}</span>
                    </span>
                </span>
            </span>
        </template>
        <template #description>
            <span class="sr-only">Contar el efectivo, revisar el día y cerrar la caja</span>
        </template>
        <template #actions>
            <ol
                v-if="paso < 3"
                class="hidden flex-1 items-center gap-2 px-4 md:flex"
                aria-label="Pasos del cierre"
            >
                <template
                    v-for="(p, indice) in PASOS"
                    :key="p.numero"
                >
                    <li
                        class="flex items-center gap-2 text-sm font-semibold"
                        :class="paso === p.numero ? 'text-primary' : paso > p.numero ? 'text-success' : 'text-muted'"
                        :aria-current="paso === p.numero ? 'step' : undefined"
                    >
                        <span
                            class="flex size-6 items-center justify-center rounded-full text-xs"
                            :class="paso === p.numero ? 'bg-primary text-inverted ring-4 ring-primary/15' : paso > p.numero ? 'bg-(--ax-success-fondo) text-success' : 'bg-(--ax-panel) text-muted'"
                        >
                            <UIcon
                                v-if="paso > p.numero"
                                name="i-lucide-check"
                                class="size-3.5"
                            />
                            <template v-else>{{ p.numero }}</template>
                        </span>
                        {{ p.titulo }}
                    </li>
                    <li
                        v-if="indice < PASOS.length - 1"
                        class="h-px min-w-10 flex-1 bg-(--ax-borde)"
                        aria-hidden="true"
                    />
                </template>
            </ol>
            <span
                class="me-8 flex"
                :class="paso >= 3 ? 'ms-auto' : ''"
            >
                <AyudaBoton solo-icono />
            </span>
        </template>

        <template #body>
            <!-- Paso 1: contar el efectivo. -->
            <div
                v-if="paso === 1"
                class="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_20.625rem]"
                data-prueba="cierre-paso-contar"
            >
                <div class="flex flex-col gap-3">
                    <div class="flex items-center gap-2">
                        <h3 class="text-[0.9375rem] font-bold text-highlighted">
                            Cuenta el efectivo
                        </h3>
                        <span class="hidden flex-1 text-xs text-muted sm:inline">cantidad de billetes y monedas</span>
                        <span class="flex-1 sm:hidden" />
                        <UButton
                            label="Poner en cero"
                            color="primary"
                            variant="link"
                            size="sm"
                            @click="ponerEnCero"
                        />
                    </div>
                    <CajaConteo v-model="conteo" />
                </div>

                <aside
                    class="flex h-fit flex-col gap-0 rounded-2xl bg-(--ax-panel) p-4 max-lg:hidden"
                    aria-label="Efectivo en caja"
                    data-prueba="cierre-efectivo"
                >
                    <h3 class="mb-2 text-sm font-bold text-highlighted">
                        Efectivo en caja
                    </h3>
                    <ProblemaAlerta
                        v-if="problemaResumen"
                        :problema="problemaResumen"
                        :reintentar="cargarResumen"
                        :reintentando="cargando"
                    />
                    <USkeleton
                        v-else-if="cargando && !resumen"
                        class="h-32 w-full"
                    />
                    <dl
                        v-else-if="resumen"
                        class="flex flex-col divide-y divide-(--ax-borde) text-sm"
                    >
                        <div class="flex justify-between gap-2 py-2">
                            <dt class="text-muted">
                                Fondo inicial
                            </dt>
                            <dd class="font-semibold tabular-nums">
                                {{ formatearQuetzales(resumen.fondo_inicial) }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-2 py-2">
                            <dt class="text-muted">
                                Cobros en efectivo ({{ resumen.efectivo_cobrado.cantidad }})
                            </dt>
                            <dd class="font-semibold tabular-nums">
                                {{ formatearQuetzales(resumen.efectivo_cobrado.monto) }}
                            </dd>
                        </div>
                        <div
                            v-if="new Decimal(resumen.ingresos.monto).gt(resumen.ingresos.cobros_efectivo.monto)"
                            class="flex justify-between gap-2 py-2"
                        >
                            <dt class="text-muted">
                                Otros ingresos
                            </dt>
                            <dd class="font-semibold tabular-nums">
                                {{ formatearQuetzales(new Decimal(resumen.ingresos.monto).minus(resumen.ingresos.cobros_efectivo.monto)) }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-2 py-2">
                            <dt class="text-muted">
                                Retiros<template v-if="resumen.retiros.cantidad">
                                    ({{ resumen.retiros.cantidad }})
                                </template>
                            </dt>
                            <dd class="font-semibold tabular-nums">
                                {{ new Decimal(resumen.retiros.monto).isZero() ? formatearQuetzales('0.00') : `− ${formatearQuetzales(resumen.retiros.monto)}` }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-2 py-2.5">
                            <dt class="font-semibold text-highlighted">
                                Debe haber
                            </dt>
                            <dd
                                class="text-lg font-bold tabular-nums text-highlighted"
                                data-prueba="cierre-esperado"
                            >
                                {{ formatearQuetzales(resumen.esperado) }}
                            </dd>
                        </div>
                    </dl>
                    <div class="flex justify-between gap-2 border-t border-(--ax-borde) py-2.5 text-sm">
                        <span class="font-semibold text-highlighted">Contado</span>
                        <span
                            class="text-lg font-bold tabular-nums text-highlighted"
                            data-prueba="cierre-contado"
                        >{{ formatearQuetzales(contado) }}</span>
                    </div>
                    <template v-if="diferencia">
                        <div
                            class="mt-1 flex items-center justify-between gap-2 rounded-xl px-3 py-2.5"
                            :class="diferencia.isZero() ? 'bg-(--ax-success-fondo) text-success' : diferencia.isNegative() ? 'bg-(--ax-error-fondo) text-error' : 'bg-(--ax-warning-fondo) text-warning'"
                            data-prueba="cierre-diferencia"
                        >
                            <span class="flex items-center gap-1.5 text-sm font-semibold">
                                <UIcon
                                    :name="iconoDiferencia(diferencia)"
                                    class="size-4"
                                />
                                {{ diferencia.isZero() ? 'Cuadra' : diferencia.isNegative() ? 'Falta' : 'Sobra' }}
                            </span>
                            <span class="text-xl font-bold tabular-nums">{{ diferencia.isZero() ? formatearQuetzales('0.00') : `${diferencia.isNegative() ? '−' : '+'} ${formatearQuetzales(diferencia.abs())}` }}</span>
                        </div>
                        <p class="mt-2 text-xs text-muted">
                            {{ diferencia.isZero() ? 'Todo cuadra. Puedes revisar y cerrar.' : 'Vuelve a contar. Si la diferencia sigue, en el siguiente paso explicas el motivo.' }}
                        </p>
                    </template>
                    <p
                        v-else-if="problemaResumen"
                        class="mt-2 text-xs text-muted"
                    >
                        Sin el resumen no se calcula aquí la diferencia: la API la calcula al cerrar.
                    </p>
                </aside>
            </div>

            <!-- Paso 2: revisar el día. -->
            <div
                v-else-if="paso === 2"
                class="flex flex-col gap-4 p-4 sm:p-5"
                data-prueba="cierre-paso-revisar"
            >
                <h3 class="text-[0.9375rem] font-bold text-highlighted">
                    Revisa el día
                </h3>
                <ProblemaAlerta
                    v-if="problemaResumen"
                    :problema="problemaResumen"
                    :reintentar="cargarResumen"
                    :reintentando="cargando"
                />
                <div
                    v-else-if="resumen"
                    class="overflow-hidden rounded-2xl border border-(--ax-borde)"
                >
                    <div class="flex justify-between bg-(--ax-cabecera-tabla) px-4 py-2 text-mini font-semibold tracking-wider text-muted uppercase">
                        <span>Método</span>
                        <span>Total</span>
                    </div>
                    <ul
                        class="divide-y divide-(--ax-borde)"
                        aria-label="Cobros del turno por método"
                    >
                        <li
                            v-for="m in porMetodo"
                            :key="m.metodo"
                            class="flex items-center gap-3 px-4 py-3"
                            :data-metodo="m.metodo"
                        >
                            <span class="pastilla-icono size-9 shrink-0 bg-primary/10 text-primary">
                                <UIcon
                                    :name="m.icono"
                                    class="size-4"
                                />
                            </span>
                            <span class="flex min-w-0 flex-1 flex-col">
                                <span class="font-semibold text-highlighted">{{ m.etiqueta }}</span>
                                <span class="text-xs text-muted">{{ m.cantidad }} {{ m.cantidad === 1 ? 'cobro' : 'cobros' }}<template v-if="m.detalle"> · {{ m.detalle }}</template></span>
                            </span>
                            <UBadge
                                v-if="m.metodo === 'caja' && diferencia"
                                :label="etiquetaCuadre(diferencia)"
                                :color="colorDiferencia(diferencia)"
                                :icon="iconoDiferencia(diferencia)"
                                variant="subtle"
                                size="sm"
                                class="rounded-full"
                            />
                            <UBadge
                                v-else-if="m.metodo !== 'caja'"
                                label="Informativo"
                                icon="i-lucide-info"
                                color="neutral"
                                variant="subtle"
                                size="sm"
                                class="rounded-full"
                            />
                            <span class="w-28 text-end font-bold tabular-nums text-highlighted">{{ formatearQuetzales(m.monto) }}</span>
                        </li>
                        <li
                            v-if="!porMetodo.length"
                            class="px-4 py-3 text-sm text-muted"
                        >
                            Sin cobros en este turno.
                        </li>
                    </ul>
                    <div class="flex items-center gap-2 border-t border-(--ax-borde) px-4 py-3">
                        <span class="font-bold text-highlighted">Total cobrado</span>
                        <span class="flex-1 text-xs text-muted">{{ resumen.cobros.cantidad }} {{ resumen.cobros.cantidad === 1 ? 'cobro' : 'cobros' }}</span>
                        <span
                            class="text-lg font-bold tabular-nums text-highlighted"
                            data-prueba="cierre-total-cobrado"
                        >{{ formatearQuetzales(resumen.cobros.monto) }}</span>
                    </div>
                </div>

                <!-- Certificación opcional al cobrar (C3, tablero `CertCajaCierre`): no detiene el cierre. -->
                <div
                    v-if="resumen?.facturas"
                    class="overflow-hidden rounded-2xl border border-(--ax-borde)"
                    data-prueba="cierre-facturas"
                >
                    <div class="flex justify-between bg-(--ax-cabecera-tabla) px-4 py-2 text-mini font-semibold tracking-wider text-muted uppercase">
                        <span>Facturas de este turno</span>
                        <span>Total</span>
                    </div>
                    <ul
                        class="divide-y divide-(--ax-borde)"
                        aria-label="Facturas de este turno"
                    >
                        <li class="flex items-center gap-3 px-4 py-3">
                            <span class="pastilla-icono size-9 shrink-0 bg-success/10 text-success">
                                <UIcon
                                    name="i-lucide-shield-check"
                                    class="size-4"
                                />
                            </span>
                            <span class="flex min-w-0 flex-1 flex-col">
                                <span class="font-semibold text-highlighted">Certificadas</span>
                                <span class="text-xs text-muted">{{ resumen.facturas.certificadas.cantidad }} {{ resumen.facturas.certificadas.cantidad === 1 ? 'factura' : 'facturas' }} · el cliente ya tiene su factura</span>
                            </span>
                            <UBadge
                                label="En la SAT"
                                icon="i-lucide-check"
                                color="success"
                                variant="subtle"
                                size="sm"
                                class="rounded-full"
                            />
                            <span class="w-28 text-end font-bold tabular-nums text-highlighted">{{ formatearQuetzales(resumen.facturas.certificadas.monto) }}</span>
                        </li>
                        <li
                            class="flex items-center gap-3 px-4 py-3"
                            data-prueba="cierre-sin-certificar"
                        >
                            <span class="pastilla-icono size-9 shrink-0 bg-warning/15 text-warning">
                                <UIcon
                                    name="i-lucide-clock"
                                    class="size-4"
                                />
                            </span>
                            <span class="flex min-w-0 flex-1 flex-col">
                                <span class="font-semibold text-highlighted">Sin certificar</span>
                                <span class="text-xs text-muted">{{ resumen.facturas.sin_certificar.cantidad }} {{ resumen.facturas.sin_certificar.cantidad === 1 ? 'factura' : 'facturas' }}</span>
                            </span>
                            <UBadge
                                v-if="resumen.facturas.sin_certificar.cantidad"
                                label="Quedan pendientes"
                                icon="i-lucide-clock"
                                color="warning"
                                variant="subtle"
                                size="sm"
                                class="rounded-full"
                            />
                            <span class="w-28 text-end font-bold tabular-nums text-highlighted">{{ formatearQuetzales(resumen.facturas.sin_certificar.monto) }}</span>
                        </li>
                    </ul>
                    <div class="flex items-center gap-2 border-t border-(--ax-borde) px-4 py-3">
                        <span class="font-bold text-highlighted">Total facturado y cobrado</span>
                        <span class="flex-1 text-end text-xs text-muted">{{ resumen.facturas.certificadas.cantidad + resumen.facturas.sin_certificar.cantidad }} facturas</span>
                        <span class="w-28 text-end text-lg font-bold tabular-nums text-highlighted">{{ formatearQuetzales(new Decimal(resumen.facturas.certificadas.monto).plus(resumen.facturas.sin_certificar.monto)) }}</span>
                    </div>
                </div>
                <UAlert
                    v-if="resumen?.facturas?.sin_certificar.cantidad"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-info"
                    title="No detienen el cierre."
                    :description="`${resumen.facturas.sin_certificar.cantidad === 1 ? 'La factura sigue' : `Las ${resumen.facturas.sin_certificar.cantidad} siguen`} en Fiscal › Por certificar para que contabilidad las certifique.`"
                    data-prueba="cierre-por-certificar"
                />

                <div
                    v-if="hayDiferencia && diferencia"
                    class="flex flex-col gap-3 rounded-2xl border border-warning/40 bg-(--ax-warning-fondo) p-4"
                    data-prueba="cierre-motivo"
                >
                    <p class="text-sm font-bold text-warning">
                        Hay una diferencia de {{ diferencia.isNegative() ? '−' : '+' }} {{ formatearQuetzales(diferencia.abs()) }}: explica por qué
                    </p>
                    <div
                        class="flex flex-wrap gap-2"
                        role="group"
                        aria-label="Motivo de la diferencia"
                    >
                        <UButton
                            v-for="m in MOTIVOS"
                            :key="m"
                            :label="m"
                            :color="motivoTipo === m ? 'primary' : 'neutral'"
                            :variant="motivoTipo === m ? 'solid' : 'outline'"
                            :aria-pressed="motivoTipo === m"
                            class="rounded-full bg-(--ax-tarjeta)"
                            :class="motivoTipo === m ? 'bg-primary' : ''"
                            @click="motivoTipo = m"
                        />
                    </div>
                    <UTextarea
                        v-model="nota"
                        :rows="2"
                        placeholder="Nota (obligatoria)"
                        aria-label="Nota del motivo de la diferencia"
                        class="w-full"
                    />
                </div>

                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
            </div>

            <!-- Paso 3: entregar (tablero PlanCajas, ventana «Cerrar y entregar»). -->
            <div
                v-else-if="paso === 3"
                class="flex flex-col gap-4 p-4 sm:p-5"
                data-prueba="cierre-paso-entregar"
            >
                <ProblemaAlerta
                    v-if="problemaAjustes"
                    :problema="problemaAjustes"
                    :reintentar="cargarAjustes"
                    :reintentando="cargandoAjustes"
                />
                <USkeleton
                    v-if="!fondoFijo && !problemaAjustes"
                    class="h-32 w-full"
                />
                <dl
                    v-if="reparto"
                    class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde) bg-(--ax-panel) px-4 text-sm"
                    data-prueba="cierre-reparto"
                >
                    <div class="flex items-center justify-between gap-2 py-3">
                        <dt class="text-muted">
                            Contaste
                        </dt>
                        <dd class="shrink-0 whitespace-nowrap flex items-center gap-2">
                            <span
                                class="font-bold tabular-nums text-highlighted"
                                data-prueba="cierre-contaste"
                            >{{ formatearQuetzales(contado) }}</span>
                            <UBadge
                                v-if="diferencia"
                                :label="etiquetaCuadre(diferencia)"
                                :color="colorDiferencia(diferencia)"
                                :icon="iconoDiferencia(diferencia)"
                                variant="subtle"
                                size="sm"
                                class="rounded-full"
                            />
                        </dd>
                    </div>
                    <div class="flex items-center justify-between gap-2 py-3">
                        <dt class="text-muted">
                            Queda en la caja para dar cambio (fondo fijo)
                        </dt>
                        <dd
                            class="shrink-0 whitespace-nowrap font-bold tabular-nums text-highlighted"
                            data-prueba="cierre-fondo"
                        >
                            {{ formatearQuetzales(reparto.fondo) }}
                        </dd>
                    </div>
                    <div class="flex items-center justify-between gap-2 py-3">
                        <dt class="font-bold text-highlighted">
                            Entregas
                        </dt>
                        <dd
                            class="shrink-0 whitespace-nowrap text-lg font-bold tabular-nums text-highlighted"
                            data-prueba="cierre-entregas"
                        >
                            {{ formatearQuetzales(reparto.entrega) }}
                        </dd>
                    </div>
                </dl>

                <template v-if="reparto && hayEntrega">
                    <UFormField
                        label="A quién se lo entregas"
                        required
                        help="Solo personas con permiso de recibir efectivo. «Lo deposito yo» lo deja a tu nombre."
                    >
                        <ProblemaAlerta
                            v-if="problemaReceptores"
                            :problema="problemaReceptores"
                            :reintentar="cargarReceptores"
                            :reintentando="cargandoReceptores"
                        />
                        <USkeleton
                            v-else-if="!receptores"
                            class="h-8 w-full"
                        />
                        <USelectMenu
                            v-else-if="opcionesEntrega.length"
                            v-model="entregadoA"
                            :items="opcionesEntrega"
                            value-key="value"
                            placeholder="Elegir persona…"
                            icon="i-lucide-user"
                            :search-input="false"
                            aria-label="A quién se lo entregas"
                            class="w-full"
                            data-prueba="cierre-entrega"
                        />
                        <p
                            v-else
                            class="text-sm text-muted"
                            data-prueba="cierre-sin-receptores"
                        >
                            Nadie de esta empresa puede recibir efectivo y la empresa no permite «Lo deposito yo».
                        </p>
                    </UFormField>
                    <UAlert
                        v-if="entregadoA !== undefined"
                        color="info"
                        variant="subtle"
                        icon="i-lucide-info"
                        data-prueba="cierre-aviso-entrega"
                        :description="esAutoentrega
                            ? `Los ${formatearQuetzales(reparto.entrega)} pasan a tu custodia en el acto y siguen a tu nombre hasta que los deposites.`
                            : `${nombreReceptor ?? 'Quien recibe'} recibe un aviso y confirma con su usuario. Hasta que diga «Recibí», los ${formatearQuetzales(reparto.entrega)} siguen a tu nombre.`"
                    />
                </template>
                <p
                    v-else-if="reparto"
                    class="text-sm text-muted"
                    data-prueba="cierre-sin-entrega"
                >
                    No hay efectivo para entregar: todo lo contado queda en la caja para dar cambio.
                </p>

                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
            </div>

            <!-- Cerrada: el resultado oficial de la API. -->
            <div
                v-else-if="cerrado"
                class="flex flex-col items-center gap-4 px-4 py-10 text-center sm:py-16"
                data-prueba="resultado-cierre"
            >
                <span class="flex size-20 items-center justify-center rounded-full bg-(--ax-success-fondo) text-success">
                    <UIcon
                        name="i-lucide-check"
                        class="size-10"
                    />
                </span>
                <h3 class="text-2xl font-bold text-highlighted">
                    Caja cerrada
                </h3>
                <p class="text-sm text-muted">
                    {{ caja.nombre }}<template v-if="cerrado.cerrado_por_nombre ?? cerrado.abierto_por_nombre">
                        · {{ cerrado.cerrado_por_nombre ?? cerrado.abierto_por_nombre }}
                    </template> · {{ formatearHora(cerrado.abierto_en) }} a {{ cerrado.cerrado_en ? formatearHora(cerrado.cerrado_en) : '—' }} · corte <span class="font-mono">#{{ cerrado.id }}</span>
                </p>
                <div class="grid w-full max-w-lg grid-cols-3 gap-2">
                    <div class="flex flex-col rounded-xl bg-(--ax-panel) p-3 text-start">
                        <span class="text-xs text-muted">Cobrado</span>
                        <span class="text-lg font-bold tabular-nums text-highlighted sm:text-xl">{{ resumen ? formatearQuetzales(resumen.cobros.monto) : '—' }}</span>
                    </div>
                    <div class="flex flex-col rounded-xl bg-(--ax-panel) p-3 text-start">
                        <span class="text-xs text-muted">Entregado</span>
                        <span
                            class="text-lg font-bold tabular-nums text-highlighted sm:text-xl"
                            data-prueba="cierre-a-entregar"
                        >{{ entregado ? formatearQuetzales(entregado) : '—' }}</span>
                    </div>
                    <div class="flex flex-col rounded-xl bg-(--ax-panel) p-3 text-start">
                        <span class="text-xs text-muted">Diferencia</span>
                        <span
                            class="text-lg font-bold tabular-nums sm:text-xl"
                            :class="colorDiferencia(cerrado.diferencia) === 'success' ? 'text-success' : colorDiferencia(cerrado.diferencia) === 'error' ? 'text-error' : 'text-warning'"
                            data-prueba="cierre-diferencia-oficial"
                        >{{ cerrado.diferencia ? (new Decimal(cerrado.diferencia).isZero() ? 'Cuadra' : `${new Decimal(cerrado.diferencia).isNegative() ? '−' : '+'} ${formatearQuetzales(new Decimal(cerrado.diferencia).abs())}`) : '—' }}</span>
                    </div>
                </div>
                <p
                    v-if="cerrado.entregado_a"
                    class="text-sm text-muted"
                    data-prueba="cierre-entregado-a"
                >
                    {{ cerrado.entregado_a === cerrado.cerrado_por ? 'En tu custodia («Lo deposito yo») hasta que lo deposites.' : `Por recibir: ${cerrado.entregado_a_nombre ?? 'quien recibe'} confirma con «Recibí».` }}
                </p>
                <div class="flex flex-wrap justify-center gap-2">
                    <UButton
                        label="Imprimir corte (POS)"
                        :icon="ICONOS.imprimir"
                        color="neutral"
                        :variant="formatoCaja === 'pos_80' ? 'solid' : 'outline'"
                        class="rounded-full"
                        @click="imprimirCorte('pos_80')"
                    />
                    <UButton
                        label="Carta"
                        :icon="ICONOS.imprimir"
                        color="neutral"
                        :variant="formatoCaja === 'carta' ? 'solid' : 'outline'"
                        class="rounded-full"
                        @click="imprimirCorte('carta')"
                    />
                </div>
                <UButton
                    label="Listo"
                    size="lg"
                    class="glow-brand rounded-full px-8"
                    data-prueba="cierre-listo"
                    @click="abierto = false"
                />
                <CajaCorteImpresion
                    v-if="imprimiendo"
                    :caja="caja"
                    :turno="cerrado"
                    :resumen="resumen"
                    :formato="imprimiendo"
                />
            </div>
        </template>

        <template
            v-if="paso < 4"
            #footer
        >
            <div class="flex w-full flex-wrap items-center justify-between gap-3">
                <p
                    class="hidden text-sm text-muted sm:block"
                    data-prueba="cierre-pie"
                >
                    <template v-if="paso === 1">
                        Contado {{ formatearQuetzales(contado) }}<template v-if="esperado">
                            · debe haber {{ formatearQuetzales(esperado) }}
                        </template>
                    </template>
                    <template v-else-if="paso === 2">
                        Al cerrar ya no se pueden registrar cobros en esta caja.
                    </template>
                </p>
                <div
                    v-if="paso === 1"
                    class="flex w-full items-center gap-3 sm:hidden"
                >
                    <span class="text-sm text-muted">Contado</span>
                    <span class="flex-1 text-lg font-bold tabular-nums text-highlighted">{{ formatearQuetzales(contado) }}</span>
                    <UBadge
                        v-if="diferencia"
                        :label="etiquetaCuadre(diferencia)"
                        :color="colorDiferencia(diferencia)"
                        variant="subtle"
                        class="rounded-full"
                    />
                </div>
                <p
                    v-if="(paso === 2 && errorPaso2) || (paso === 3 && errorPaso3 && fondoFijo)"
                    class="w-full text-xs text-warning sm:w-auto"
                    data-prueba="cierre-falta"
                >
                    {{ paso === 2 ? errorPaso2 : errorPaso3 }}
                </p>
                <div class="flex w-full gap-2 sm:w-auto">
                    <UButton
                        v-if="paso === 2"
                        label="Atrás"
                        :icon="ICONOS.volver"
                        color="neutral"
                        variant="outline"
                        class="rounded-full"
                        @click="paso = 1"
                    />
                    <UButton
                        v-else-if="paso === 3"
                        label="Atrás"
                        color="neutral"
                        variant="ghost"
                        class="rounded-full"
                        :disabled="enviando"
                        @click="paso = 2"
                    />
                    <UButton
                        v-if="paso === 1"
                        label="Revisar"
                        trailing-icon="i-lucide-chevron-right"
                        class="glow-brand flex-1 justify-center rounded-full sm:flex-none"
                        data-prueba="cierre-revisar"
                        @click="paso = 2"
                    />
                    <UButton
                        v-else-if="paso === 2"
                        label="Entregar"
                        trailing-icon="i-lucide-chevron-right"
                        class="glow-brand flex-1 justify-center rounded-full sm:flex-none"
                        :disabled="Boolean(errorPaso2)"
                        data-prueba="cierre-a-entregar-paso"
                        @click="paso = 3"
                    />
                    <UButton
                        v-else
                        :label="hayEntrega ? 'Cerrar y entregar' : 'Cerrar el turno'"
                        icon="i-lucide-check"
                        class="glow-brand flex-1 justify-center rounded-full sm:flex-none"
                        :loading="enviando"
                        :disabled="Boolean(errorPaso2 || errorPaso3)"
                        data-prueba="cierre-confirmar"
                        @click="cerrar"
                    />
                </div>
            </div>
        </template>
    </UModal>
</template>
