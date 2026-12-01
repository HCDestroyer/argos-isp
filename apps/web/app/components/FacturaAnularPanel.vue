<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { StepperItem } from '@nuxt/ui'
import Decimal from 'decimal.js'

/**
 * «Anular factura» guiado (tablero PlanFacturaAnular, aprobado por el PM el 30 nov 2026): panel
 * lateral en 3 pasos. 1 · Motivo (de una lista y explicado; si solo está mal el NIT o el nombre,
 * sugiere Sustituir). 2 · El pago (solo si tiene pagos): saldo a favor (marcado de fábrica),
 * pasarlo a otra factura del mismo cliente y empresa, o devolver el dinero anulando el pago (pide
 * «Entiendo»). 3 · Revisar: el resumen de `POST /facturas/:id/anular/simular` (pago, SAT, libro,
 * servicio y cliente); el botón rojo es la confirmación (nivel 2: el motivo queda en la
 * bitácora). Hecho: cada parte con su estado. Fuera del plazo de la SAT, el mismo flujo emite la
 * nota de crédito por el total («Anular con nota de crédito»); fuera de la ventana de notas, se
 * explica por qué ya no se puede.
 */
const props = defineProps<{
    factura: FacturaDetalle
    /** Número a la vista (FAC-A 004513 o #id). */
    numero: string
    clienteNombre: string
    /** Sustituir está permitido: el paso 1 lo sugiere. */
    puedeSustituir?: boolean
    /** Abrir directo en «Ya no se puede» (la acción vino con `fuera_de_ventana`). */
    fueraDeVentana?: boolean
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
    hecho: [resultado: FacturaAnulada]
    sustituir: []
}>()

const { puede } = usePermisos()
const hoy = hoyGuatemala()

type Paso = 'motivo' | 'pago' | 'revisar' | 'hecho' | 'ya_no'
const paso = ref<Paso>('motivo')

const motivo = ref<string>(MOTIVOS_ANULACION[0])
const itemsMotivo: string[] = [...MOTIVOS_ANULACION]
const explicacion = ref('')
const errorExplicacion = ref<string | null>(null)
const modo = ref<ModoPagosAnulacion>('saldo_a_favor')
const destinoId = ref<number | undefined>(undefined)
const entiendo = ref(false)

/** Fuera del plazo de la SAT para anular el DTE: el mismo flujo emite la nota de crédito. */
const conNotaCredito = computed(() => props.factura.fel_estado === 'certificado'
    && typeof props.factura.anulable_hasta === 'string' && hoy > props.factura.anulable_hasta)

/* Lectura inicial: pagos aplicados y las tres salidas con su permiso. */
const inicial = shallowRef<SimulacionAnulacion | null>(null)
const cargandoInicial = ref(false)
const problemaInicial = ref<Problem | null>(null)

/* Pagos completos (a qué otras facturas fue cada uno). */
const pagos = shallowRef<Pago[]>([])
/* Facturas a las que se puede pasar el pago (mismo cliente y empresa, con saldo). */
const destinos = shallowRef<Factura[]>([])
const problemaDestinos = ref<Problem | null>(null)

/* Paso «Revisar». */
const simulacion = shallowRef<SimulacionAnulacion | null>(null)
const simulando = ref(false)
const problemaSimulacion = ref<Problem | null>(null)

const enviando = ref(false)
const problemaEnvio = ref<Problem | null>(null)
const resultado = shallowRef<FacturaAnulada | null>(null)
let clave = nuevaClaveIdempotencia()

const conPagos = computed(() => (inicial.value?.pagos_aplicados.length ?? 0) > 0)
const aplicadoAFactura = computed(() => (inicial.value?.pagos_aplicados ?? []).reduce((s, p) => s.plus(p.monto), new Decimal(0)))
const modos = computed(() => inicial.value?.modos ?? [])

const pasos = computed<StepperItem[]>(() => [
    { title: 'Motivo', value: 'motivo', icon: 'i-lucide-pencil' },
    ...(conPagos.value ? [{ title: 'El pago', value: 'pago', icon: 'i-lucide-banknote' }] : []),
    { title: 'Revisar', value: 'revisar', icon: 'i-lucide-list-checks' },
])

function cuerpo(): DatosAnularFactura {
    const datos: DatosAnularFactura = { motivo: motivoAnulacion(motivo.value, explicacion.value) }
    if (conPagos.value) {
        datos.pagos = modo.value === 'otra_factura' && destinoId.value
            ? { modo: 'otra_factura', factura_destino_id: destinoId.value }
            : { modo: modo.value }
    }
    if (conNotaCredito.value) {
        datos.nota_credito = true
    }
    return datos
}

function esFueraDeVentana(problema: Problem): boolean {
    return problema.type.endsWith(':nota_fuera_de_plazo') || problema.type.endsWith('/nota_fuera_de_plazo')
}

async function cargarInicial() {
    cargandoInicial.value = true
    problemaInicial.value = null
    const respuesta = await useFacturas().simularAnulacion(props.factura.id, conNotaCredito.value ? { nota_credito: true } : {})
    cargandoInicial.value = false
    if (!respuesta.ok) {
        inicial.value = null
        if (esFueraDeVentana(respuesta.problema)) {
            paso.value = 'ya_no'
            return
        }
        problemaInicial.value = respuesta.problema
        return
    }
    inicial.value = respuesta.data
    // El primero permitido, saldo a favor primero (recomendado por el PM).
    modo.value = respuesta.data.modos.find(m => m.permitido)?.modo ?? 'saldo_a_favor'
    if (respuesta.data.pagos_aplicados.length) {
        void cargarPagos(respuesta.data)
        void cargarDestinos()
    }
}

async function cargarPagos(datos: SimulacionAnulacion) {
    if (!puede('pagos.ver')) {
        return
    }
    const ids = [...new Set(datos.pagos_aplicados.map(p => p.pago_id))]
    const leidos = await Promise.all(ids.map(id => usePagos().ver(id)))
    pagos.value = leidos.flatMap(r => (r.ok ? [r.data] : []))
}

async function cargarDestinos() {
    problemaDestinos.value = null
    const respuesta = await useFacturas().listar({ cliente_id: props.factura.cliente_id, pestana: 'pendientes', limit: 50 })
    if (!respuesta.ok) {
        destinos.value = []
        problemaDestinos.value = respuesta.problema
        return
    }
    destinos.value = respuesta.data.data.filter(f => f.id !== props.factura.id && f.empresa_id === props.factura.empresa_id && f.tipo !== 'mora')
    destinoId.value ??= destinos.value[0]?.id
}

watch(abierto, (valor) => {
    if (!valor) {
        return
    }
    paso.value = props.fueraDeVentana ? 'ya_no' : 'motivo'
    motivo.value = MOTIVOS_ANULACION[0]
    explicacion.value = ''
    errorExplicacion.value = null
    destinoId.value = undefined
    entiendo.value = false
    simulacion.value = null
    problemaSimulacion.value = null
    problemaEnvio.value = null
    resultado.value = null
    pagos.value = []
    destinos.value = []
    clave = nuevaClaveIdempotencia()
    if (!props.fueraDeVentana) {
        void cargarInicial()
    }
}, { immediate: true })

/** Las otras facturas que tocó cada pago (para «A FAC-A 004402 (octubre)» y el aviso de devolver). */
const otrasAplicaciones = computed(() => pagos.value.flatMap(p => p.aplicaciones
    .filter(a => a.factura_id !== props.factura.id && new Decimal(a.monto).gt(0))
    .map(a => ({ pagoId: p.id, facturaId: a.factura_id, monto: a.monto }))))

const motivoModo = (valor: ModoPagosAnulacion) => modos.value.find(m => m.modo === valor)
const itemsModo = computed(() => (Object.keys(MODOS_PAGO_ANULACION) as ModoPagosAnulacion[]).map((valor) => {
    const permiso = motivoModo(valor)
    const sinDestino = valor === 'otra_factura' && !destinos.value.length && !problemaDestinos.value
    return {
        value: valor,
        label: MODOS_PAGO_ANULACION[valor].etiqueta,
        description: permiso && !permiso.permitido
            ? (permiso.motivo ?? 'No tienes el permiso')
            : sinDestino ? 'El cliente no tiene otra factura pendiente en esta empresa.' : MODOS_PAGO_ANULACION[valor].descripcion,
        disabled: !permiso?.permitido || sinDestino,
    }
}))
const itemsDestino = computed(() => destinos.value.map(f => ({
    label: `${numeroFactura(f)} · ${etiquetaPeriodo(f.periodo)} · saldo ${formatearQuetzales(saldoFactura(f))}`,
    value: f.id,
})))

const pagoListo = computed(() => {
    if (modo.value === 'otra_factura') {
        return destinoId.value !== undefined
    }
    if (modo.value === 'anular_pago') {
        return entiendo.value
    }
    return true
})

async function revisar() {
    paso.value = 'revisar'
    simulando.value = true
    problemaSimulacion.value = null
    const respuesta = await useFacturas().simularAnulacion(props.factura.id, cuerpo())
    simulando.value = false
    simulacion.value = respuesta.ok ? respuesta.data : null
    problemaSimulacion.value = respuesta.ok ? null : respuesta.problema
}

function siguiente() {
    if (paso.value === 'motivo') {
        if (explicacion.value.trim().length < 3) {
            errorExplicacion.value = 'Explica en pocas palabras qué pasó (queda en la bitácora y en la SAT).'
            return
        }
        errorExplicacion.value = null
        if (conPagos.value) {
            paso.value = 'pago'
            return
        }
        void revisar()
        return
    }
    if (paso.value === 'pago' && pagoListo.value) {
        void revisar()
    }
}

function atras() {
    if (paso.value === 'revisar') {
        paso.value = conPagos.value ? 'pago' : 'motivo'
    }
    else if (paso.value === 'pago') {
        paso.value = 'motivo'
    }
}

async function anular() {
    enviando.value = true
    problemaEnvio.value = null
    const respuesta = await useFacturas().anularCon(props.factura.id, cuerpo(), clave)
    enviando.value = false
    if (!respuesta.ok) {
        problemaEnvio.value = respuesta.problema
        if (esFueraDeVentana(respuesta.problema)) {
            paso.value = 'ya_no'
        }
        return
    }
    resultado.value = respuesta.data
    paso.value = 'hecho'
    emit('hecho', respuesta.data)
}

/* Lo que se va a hacer (paso 3) o lo que se hizo (Hecho), leído de la API. */
const resumen = computed<ResumenAnulacion | null>(() => resultado.value?.anulacion ?? simulacion.value?.anulacion ?? null)

interface Parte {
    clave: string
    titulo: string
    texto: string
    icono: string
    tono: 'tono-exito' | 'tono-aviso' | 'tono-marca' | 'tono-neutro' | 'tono-error'
}

function textoPago(p: ResumenAnulacion['pagos'][number]): string {
    if (p.pago_anulado) {
        return `Se anula el pago completo (${formatearQuetzales(p.monto_pago)}): se registra el reverso y sus otras facturas vuelven a deber.`
    }
    const partes: string[] = []
    if (p.a_factura) {
        partes.push(`${formatearQuetzales(p.a_factura.monto)} pasan a la factura #${p.a_factura.factura_id}`)
    }
    if (new Decimal(p.a_saldo_a_favor).gt(0)) {
        partes.push(`${formatearQuetzales(p.a_saldo_a_favor)} pasan a saldo a favor de ${props.clienteNombre}`)
    }
    const resto = new Decimal(p.monto_pago).minus(p.aplicado)
    return `${partes.join(' y ') || 'No cambia'}.${resto.gt(0) ? ` Lo demás del pago (${formatearQuetzales(resto)}) no cambia.` : ''} La caja no cambia.`
}

const partes = computed<Parte[]>(() => {
    const r = resumen.value
    if (!r) {
        return []
    }
    const lista: Parte[] = r.pagos.map(p => ({
        clave: `pago-${p.pago_id}`,
        titulo: `Pago #${p.pago_id} · ${etiquetaMetodoPago(p.metodo).toLocaleLowerCase('es-GT')}`,
        texto: textoPago(p),
        icono: p.pago_anulado ? 'i-lucide-undo-2' : 'i-lucide-circle-dollar-sign',
        tono: p.pago_anulado ? 'tono-error' : 'tono-exito',
    }))
    const otras = r.facturas.filter(f => f.factura_id !== props.factura.id && f.estado_antes !== f.estado_despues)
    if (otras.length) {
        lista.push({
            clave: 'otras',
            titulo: 'Otras facturas del cliente',
            texto: otras.map(f => `#${f.factura_id}: ${etiquetaEstadoFactura(f.estado_antes)} → ${etiquetaEstadoFactura(f.estado_despues)} (saldo ${formatearQuetzales(f.saldo_despues)})`).join(' · '),
            icono: 'i-lucide-files',
            tono: 'tono-aviso',
        })
    }
    const sat = textoCaminoSat(r.sat, props.numero)
    lista.push({ clave: 'sat', titulo: sat.titulo, texto: sat.texto, icono: r.sat.camino === 'nota_credito' ? 'i-lucide-file-minus' : 'i-lucide-shield-check', tono: sat.color === 'warning' ? 'tono-aviso' : 'tono-neutro' })
    lista.push({
        clave: 'libro',
        titulo: 'Libro',
        texto: r.asientos.length
            ? `${r.asientos.length === 1 ? 'Queda 1 asiento' : `Quedan ${r.asientos.length} asientos`}: ${r.asientos.map(a => a.descripcion).join(' · ')}.`
            : 'Se revierte el asiento de la factura.',
        icono: 'i-lucide-book-open',
        tono: 'tono-marca',
    })
    if (r.servicio) {
        lista.push({
            clave: 'servicio',
            titulo: `Servicio #${r.servicio.servicio_id}`,
            texto: r.servicio.cambiado
                ? `Pasa de ${textoEstadoServicio(r.servicio.de)} a ${textoEstadoServicio(r.servicio.a)}.`
                : `No cambia: sigue ${textoEstadoServicio(r.servicio.a)}. Si quedara algo vencido, se revisaría para el corte.`,
            icono: 'i-lucide-wifi',
            tono: r.servicio.cambiado ? 'tono-aviso' : 'tono-neutro',
        })
    }
    lista.push({
        clave: 'cliente',
        titulo: 'Cliente',
        texto: `Debe ${formatearQuetzales(r.cliente.saldo_antes)} → ${formatearQuetzales(r.cliente.saldo_despues)} · saldo a favor ${formatearQuetzales(r.cliente.saldo_a_favor_antes)} → ${formatearQuetzales(r.cliente.saldo_a_favor_despues)}. No se le envía nada.`,
        icono: 'i-lucide-user',
        tono: 'tono-neutro',
    })
    return lista
})

function textoEstadoServicio(estado: string): string {
    return Object.hasOwn(ESTADOS_SERVICIO, estado) ? ESTADOS_SERVICIO[estado as keyof typeof ESTADOS_SERVICIO].etiqueta : estado
}

const resumenPares = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Motivo', valor: motivoAnulacion(motivo.value, explicacion.value) },
    ...(conPagos.value
        ? [{ etiqueta: 'El pago', valor: `${MODOS_PAGO_ANULACION[modo.value].corta} · ${formatearQuetzales(aplicadoAFactura.value)}` }]
        : []),
])

const tituloHecho = computed(() => {
    const sat = resultado.value?.anulacion.sat.resultado
    if (sat === 'esperando_confirmacion') {
        return 'Anulación pedida a la SAT'
    }
    if (sat === 'acreditada') {
        return 'Factura acreditada con nota de crédito'
    }
    return 'Factura anulada'
})

const saldoAFavorNuevo = computed(() => (resultado.value
    ? resultado.value.anulacion.pagos.reduce((s, p) => s.plus(p.a_saldo_a_favor), new Decimal(0))
    : new Decimal(0)))

const textoBoton = computed(() => (conNotaCredito.value ? 'Anular con nota de crédito' : 'Anular factura'))
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[40rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
        data-prueba="anular-factura"
    >
        <template #title>
            <ModalTitulo
                :texto="`Anular factura ${numero}`"
                icono="i-lucide-circle-x"
                tipo="peligro"
            />
        </template>
        <template #description>
            {{ clienteNombre }} · {{ etiquetaPeriodo(factura.periodo) }} · {{ formatearQuetzales(factura.total) }}
        </template>

        <template #body>
            <div class="flex flex-col gap-4">
                <UStepper
                    v-if="paso === 'motivo' || paso === 'pago' || paso === 'revisar'"
                    :model-value="paso"
                    :items="pasos"
                    size="xs"
                    disabled
                    class="w-full"
                    data-prueba="anular-pasos"
                />

                <!-- Ya no se puede: fuera del plazo de la SAT y de la ventana de notas. -->
                <template v-if="paso === 'ya_no'">
                    <UAlert
                        color="error"
                        variant="subtle"
                        icon="i-lucide-lock"
                        title="Esta factura ya no se puede anular ni acreditar."
                        description="Pasó el plazo de la SAT para anularla y la SAT ya no acepta notas de crédito sobre ella."
                        data-prueba="anular-ya-no"
                    />
                    <dl class="flex flex-col divide-y divide-(--ax-borde) rounded-xl bg-(--ax-panel) px-4 text-sm">
                        <div class="flex justify-between gap-3 py-2.5">
                            <dt class="text-muted">
                                Emitida
                            </dt>
                            <dd>{{ formatearFecha(factura.emitida_en) }}</dd>
                        </div>
                        <div
                            v-if="factura.anulable_hasta"
                            class="flex justify-between gap-3 py-2.5"
                        >
                            <dt class="text-muted">
                                Plazo de la SAT para anular
                            </dt>
                            <dd>venció el {{ formatearFecha(factura.anulable_hasta) }}</dd>
                        </div>
                        <div
                            v-if="factura.nota_hasta"
                            class="flex justify-between gap-3 py-2.5"
                        >
                            <dt class="text-muted">
                                Notas de crédito
                            </dt>
                            <dd>hasta el {{ formatearFecha(factura.nota_hasta) }}</dd>
                        </div>
                    </dl>
                    <p class="text-sm text-muted">
                        Si hay que corregir algo, contabilidad lo hace con un ajuste en el libro.
                    </p>
                </template>

                <ProblemaAlerta
                    v-else-if="problemaInicial"
                    :problema="problemaInicial"
                    :reintentar="cargarInicial"
                    :reintentando="cargandoInicial"
                />

                <!-- 1 · Motivo. -->
                <template v-else-if="paso === 'motivo'">
                    <UAlert
                        color="info"
                        variant="subtle"
                        icon="i-lucide-info"
                        data-prueba="anular-aviso-estado"
                    >
                        <template #description>
                            Esta factura está <strong>{{ estadoCobroFactura(factura, hoy).etiqueta.toLocaleLowerCase('es-GT') }}</strong>
                            y su estado en la SAT es <strong>{{ estadoSatFactura(factura).etiqueta.toLocaleLowerCase('es-GT') }}</strong>.
                            <template v-if="conPagos">
                                En el siguiente paso eliges qué pasa con el pago;
                            </template>
                            nada se hace hasta que confirmes al final.
                        </template>
                    </UAlert>
                    <UAlert
                        v-if="conNotaCredito"
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-file-minus"
                        title="Ya pasó el plazo para anularla en la SAT"
                        :description="`Venció el ${formatearFecha(factura.anulable_hasta ?? '')}. En el mismo paso se hace una nota de crédito por todo el total.`"
                        data-prueba="anular-con-nota"
                    />
                    <UFormField
                        label="Motivo"
                        required
                    >
                        <USelect
                            v-model="motivo"
                            :items="itemsMotivo"
                            class="w-full"
                            data-prueba="anular-motivo"
                        />
                    </UFormField>
                    <UFormField
                        label="Explica qué pasó"
                        required
                        help="Queda en la bitácora y en la SAT."
                        :error="errorExplicacion ?? undefined"
                    >
                        <UTextarea
                            v-model="explicacion"
                            :rows="3"
                            autoresize
                            class="w-full"
                            data-prueba="anular-explicacion"
                        />
                    </UFormField>
                    <UAlert
                        v-if="puedeSustituir"
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-replace"
                        title="¿Solo está mal el NIT o el nombre?"
                        description="No la anules: sustitúyela y sale una nueva igual con los datos bien."
                        :actions="[{ label: 'Sustituir', color: 'neutral', variant: 'outline', icon: 'i-lucide-replace', onClick: () => { abierto = false; emit('sustituir') } }]"
                    />
                </template>

                <!-- 2 · El pago. -->
                <template v-else-if="paso === 'pago' && inicial">
                    <section
                        v-for="pago in [...new Set(inicial.pagos_aplicados.map(p => p.pago_id))]"
                        :key="pago"
                        class="flex flex-col gap-2 rounded-xl bg-(--ax-panel) p-4"
                        data-prueba="anular-pago"
                    >
                        <div class="flex items-center gap-3">
                            <span class="pastilla-icono pastilla-tono tono-exito size-10 shrink-0 rounded-xl">
                                <UIcon
                                    name="i-lucide-banknote"
                                    class="size-5"
                                />
                            </span>
                            <div class="flex min-w-0 flex-col">
                                <span class="font-semibold text-highlighted">
                                    Pago #{{ pago }} · {{ etiquetaMetodoPago(inicial.pagos_aplicados.find(p => p.pago_id === pago)?.metodo ?? '').toLocaleLowerCase('es-GT') }}
                                    · {{ formatearQuetzales(inicial.pagos_aplicados.find(p => p.pago_id === pago)?.pago_monto) }}
                                </span>
                                <span
                                    v-if="pagos.find(p => p.id === pago)"
                                    class="text-xs text-muted"
                                >{{ formatearFechaHora(pagos.find(p => p.id === pago)!.created_at) }}</span>
                            </div>
                        </div>
                        <dl class="flex flex-col divide-y divide-(--ax-borde) text-sm">
                            <div
                                v-for="aplicado in inicial.pagos_aplicados.filter(p => p.pago_id === pago)"
                                :key="`a${aplicado.factura_id}`"
                                class="flex justify-between gap-3 py-2"
                            >
                                <dt class="text-muted">
                                    {{ aplicado.factura_id === factura.id ? `A esta factura (${etiquetaPeriodo(factura.periodo).toLocaleLowerCase('es-GT')})` : `A su recargo #${aplicado.factura_id}` }}
                                </dt>
                                <dd class="font-semibold tabular-nums">
                                    {{ formatearQuetzales(aplicado.monto) }}
                                </dd>
                            </div>
                            <div
                                v-for="otra in otrasAplicaciones.filter(o => o.pagoId === pago && !inicial?.pagos_aplicados.some(p => p.factura_id === o.facturaId))"
                                :key="`o${otra.facturaId}`"
                                class="flex justify-between gap-3 py-2"
                            >
                                <dt class="text-muted">
                                    A la factura #{{ otra.facturaId }}
                                </dt>
                                <dd class="tabular-nums">
                                    {{ formatearQuetzales(otra.monto) }}
                                </dd>
                            </div>
                        </dl>
                    </section>

                    <UFormField :label="`¿Qué hacemos con los ${formatearQuetzales(aplicadoAFactura)} de esta factura?`">
                        <URadioGroup
                            v-model="modo"
                            :items="itemsModo"
                            variant="card"
                            :ui="{ fieldset: 'flex flex-col gap-2' }"
                            data-prueba="anular-modo"
                        />
                    </UFormField>

                    <UFormField
                        v-if="modo === 'otra_factura'"
                        label="¿A qué factura?"
                        required
                        help="Del mismo cliente y empresa; lo que no quepa en su saldo queda a favor."
                    >
                        <ProblemaAlerta
                            v-if="problemaDestinos"
                            :problema="problemaDestinos"
                            :reintentar="cargarDestinos"
                        />
                        <USelect
                            v-else
                            v-model="destinoId"
                            :items="itemsDestino"
                            class="w-full"
                            data-prueba="anular-destino"
                        />
                    </UFormField>

                    <template v-if="modo === 'anular_pago'">
                        <UAlert
                            color="warning"
                            variant="subtle"
                            icon="i-lucide-triangle-alert"
                            data-prueba="anular-devolver-aviso"
                        >
                            <template #description>
                                El pago se anula <strong>completo</strong><template v-if="otrasAplicaciones.length">
                                    : {{ otrasAplicaciones.map(o => `la factura #${o.facturaId} (${formatearQuetzales(o.monto)})`).join(', ') }} vuelve a quedar pendiente
                                </template> y el servicio se revisa para el corte.
                            </template>
                        </UAlert>
                        <UCheckbox
                            v-model="entiendo"
                            :label="otrasAplicaciones.length ? 'Entiendo que esas facturas vuelven a quedar pendientes' : 'Entiendo que el pago se anula completo'"
                            data-prueba="anular-entiendo"
                        />
                    </template>
                </template>

                <!-- 3 · Revisar. -->
                <template v-else-if="paso === 'revisar'">
                    <ProblemaAlerta
                        v-if="problemaSimulacion"
                        :problema="problemaSimulacion"
                        :reintentar="revisar"
                        :reintentando="simulando"
                    />
                    <USkeleton
                        v-else-if="simulando || !simulacion"
                        class="h-72 w-full"
                    />
                    <template v-else>
                        <UAlert
                            v-if="simulacion.anulacion.sat.camino === 'nota_credito'"
                            color="warning"
                            variant="subtle"
                            icon="i-lucide-file-minus"
                            title="Ya pasó el plazo para anularla en la SAT"
                            description="Se hará una nota de crédito por todo el total en el mismo paso. Tú solo eliges qué pasa con el pago."
                        />
                        <p class="text-sm font-semibold text-highlighted">
                            Esto es lo que va a pasar
                        </p>
                        <ul
                            class="flex flex-col divide-y divide-(--ax-borde)"
                            data-prueba="anular-resumen"
                        >
                            <li
                                v-for="parte in partes"
                                :key="parte.clave"
                                class="flex items-start gap-3 py-3"
                                :data-parte="parte.clave"
                            >
                                <span
                                    class="pastilla-icono pastilla-tono size-9 shrink-0 rounded-xl"
                                    :class="parte.tono"
                                >
                                    <UIcon
                                        :name="parte.icono"
                                        class="size-4"
                                    />
                                </span>
                                <div class="flex min-w-0 flex-col">
                                    <span class="font-semibold text-highlighted">{{ parte.titulo }}</span>
                                    <span class="text-sm text-muted">{{ parte.texto }}</span>
                                </div>
                            </li>
                        </ul>
                        <ConfirmacionResumen :filas="resumenPares" />
                        <p class="flex items-start gap-2 text-xs text-muted">
                            <UIcon
                                name="i-lucide-lock"
                                class="mt-0.5 size-3.5 shrink-0"
                            />
                            No se puede deshacer. Queda en la bitácora con tu nombre, el motivo y lo que elegiste para el pago.
                        </p>
                    </template>
                    <ProblemaAlerta
                        v-if="problemaEnvio"
                        :problema="problemaEnvio"
                    />
                </template>

                <!-- Hecho. -->
                <template v-else-if="paso === 'hecho' && resultado">
                    <div class="flex flex-col items-center gap-2 py-4 text-center">
                        <span class="pastilla-icono pastilla-tono tono-exito size-14 rounded-full">
                            <UIcon
                                name="i-lucide-check"
                                class="size-7"
                            />
                        </span>
                        <p
                            class="text-lg font-bold text-highlighted"
                            data-prueba="anular-hecho"
                        >
                            {{ tituloHecho }}
                        </p>
                        <p
                            v-if="resultado.anulacion.sat.resultado === 'esperando_confirmacion'"
                            class="max-w-sm text-sm text-muted"
                        >
                            La factura se anula sola cuando la SAT confirme. Mientras tanto dice «Anulación en proceso».
                        </p>
                    </div>
                    <ul class="flex flex-col divide-y divide-(--ax-borde)">
                        <li
                            v-if="saldoAFavorNuevo.gt(0)"
                            class="flex items-start gap-3 py-3"
                        >
                            <span class="pastilla-icono pastilla-tono tono-exito size-8 shrink-0 rounded-full">
                                <UIcon
                                    name="i-lucide-check"
                                    class="size-4"
                                />
                            </span>
                            <div class="flex flex-col">
                                <span class="font-semibold text-highlighted">{{ formatearQuetzales(saldoAFavorNuevo) }} a favor de {{ clienteNombre }}</span>
                                <span class="text-sm text-muted">Se aplica a su próxima factura.</span>
                            </div>
                        </li>
                        <li
                            v-for="pago in resultado.anulacion.pagos.filter(p => p.a_factura || p.pago_anulado)"
                            :key="`p${pago.pago_id}`"
                            class="flex items-start gap-3 py-3"
                        >
                            <span class="pastilla-icono pastilla-tono tono-exito size-8 shrink-0 rounded-full">
                                <UIcon
                                    name="i-lucide-check"
                                    class="size-4"
                                />
                            </span>
                            <div class="flex flex-col">
                                <span class="font-semibold text-highlighted">Pago #{{ pago.pago_id }}</span>
                                <span class="text-sm text-muted">{{ textoPago(pago) }}</span>
                            </div>
                        </li>
                        <li class="flex items-start gap-3 py-3">
                            <span class="pastilla-icono pastilla-tono tono-exito size-8 shrink-0 rounded-full">
                                <UIcon
                                    name="i-lucide-check"
                                    class="size-4"
                                />
                            </span>
                            <div class="flex flex-col">
                                <span class="font-semibold text-highlighted">Asiento revertido</span>
                                <span class="text-sm text-muted">{{ resultado.anulacion.asientos.map(a => `#${a.id} · ${a.descripcion}`).join(' · ') || 'Sin asiento que revertir' }}</span>
                            </div>
                        </li>
                        <li class="flex items-start gap-3 py-3">
                            <span
                                class="pastilla-icono pastilla-tono size-8 shrink-0 rounded-full"
                                :class="resultado.anulacion.sat.resultado === 'esperando_confirmacion' ? 'tono-aviso' : 'tono-exito'"
                            >
                                <UIcon
                                    :name="resultado.anulacion.sat.resultado === 'esperando_confirmacion' ? 'i-lucide-clock' : 'i-lucide-check'"
                                    class="size-4"
                                />
                            </span>
                            <div class="flex flex-col">
                                <span class="font-semibold text-highlighted">
                                    {{ resultado.anulacion.sat.resultado === 'esperando_confirmacion' ? 'SAT: esperando confirmación' : resultado.anulacion.sat.resultado === 'acreditada' ? `Nota de crédito${resultado.anulacion.sat.nota_credito ? ` #${resultado.anulacion.sat.nota_credito.id}` : ''}` : 'SAT: nada pendiente' }}
                                </span>
                                <span class="text-sm text-muted">
                                    {{ resultado.anulacion.sat.resultado === 'esperando_confirmacion' ? 'Si la SAT la rechaza, la factura sigue vigente y te avisamos aquí y en Avisos.' : textoCaminoSat(resultado.anulacion.sat, numero).texto }}
                                </span>
                            </div>
                        </li>
                    </ul>
                </template>

                <USkeleton
                    v-else-if="cargandoInicial"
                    class="h-60 w-full"
                />
            </div>
        </template>

        <template #footer>
            <template v-if="paso === 'hecho'">
                <UButton
                    v-if="saldoAFavorNuevo.gt(0) && puede('clientes.ver')"
                    :to="`/clientes/${factura.cliente_id}?tab=cuenta`"
                    label="Ver el saldo a favor"
                    color="neutral"
                    variant="outline"
                />
                <span v-else />
                <UButton
                    label="Volver a la factura"
                    data-prueba="anular-volver"
                    @click="abierto = false"
                />
            </template>
            <template v-else-if="paso === 'ya_no'">
                <UButton
                    label="Cerrar"
                    color="neutral"
                    variant="ghost"
                    @click="abierto = false"
                />
            </template>
            <template v-else>
                <UButton
                    v-if="paso === 'motivo'"
                    label="Cancelar"
                    color="neutral"
                    variant="ghost"
                    @click="abierto = false"
                />
                <UButton
                    v-else
                    label="Atrás"
                    icon="i-lucide-chevron-left"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="atras"
                />
                <UButton
                    v-if="paso === 'revisar'"
                    :label="textoBoton"
                    :icon="conNotaCredito ? 'i-lucide-file-minus' : 'i-lucide-circle-x'"
                    color="error"
                    :loading="enviando"
                    :disabled="!simulacion || simulando"
                    data-prueba="anular-confirmar"
                    @click="anular"
                />
                <UButton
                    v-else
                    :label="paso === 'pago' ? 'Revisar' : 'Siguiente'"
                    trailing-icon="i-lucide-chevron-right"
                    :disabled="(paso === 'pago' && !pagoListo) || cargandoInicial || !!problemaInicial"
                    data-prueba="anular-siguiente"
                    @click="siguiente"
                />
            </template>
        </template>
    </USlideover>
</template>
