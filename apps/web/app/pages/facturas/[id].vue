<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { DropdownMenuItem, TableColumn, TabsItem } from '@nuxt/ui'
import Decimal from 'decimal.js'

/**
 * Ficha de una factura (tablero OperFacturaDetalle): franja con el número, estado, saldo y las
 * acciones (Cobrar, Nota de crédito y «⋯» con sustituir, anular y el aviso en PDF); a la izquierda
 * una tarjeta con pestañas (líneas y pagos, factura electrónica, historial) y a la derecha la
 * impresión con su vista previa (Carta o POS 80 mm).
 */
definePageMeta({ permiso: 'facturas.ver' })

const route = useRoute()
const { puede, enlace } = usePermisos()
const toast = useToast()
const nombres = useNombresClientes()

const facturaId = computed(() => Number(route.params.id))

const factura = shallowRef<FacturaDetalle | null>(null)
/** Resumen de la confirmación de «Certificar» (C2 de la auditoría visual). */
const resumenCertificar = computed<ResumenConfirmacion[]>(() => factura.value
    ? [
            { etiqueta: 'Factura', valor: factura.value.fel_serie && factura.value.fel_numero ? numeroFactura(factura.value) : `#${factura.value.id}` },
            { etiqueta: 'Cliente', valor: nombres.nombre(factura.value.cliente_id) },
            { etiqueta: 'Total', valor: formatearQuetzales(factura.value.total) },
        ]
    : [])
const cargando = ref(true)
const problema = ref<Problem | null>(null)

const pagos = shallowRef<Pago[]>([])
const cargandoPagos = ref(false)
const problemaPagos = ref<Problem | null>(null)

const asientos = shallowRef<Asiento[]>([])
const cargandoAsientos = ref(false)
const problemaAsientos = ref<Problem | null>(null)

useHead(() => ({ title: `Factura #${route.params.id} · ArgosIsp` }))

/** Nota de crédito: factura con saldo (emitida, parcial o vencida) y `facturas.nota_credito`. */
const notaAbierta = ref(false)
const puedeNotaCredito = computed(() => puede('facturas.nota_credito') && accion('nota_credito')?.permitida === true)
/** Servicios que la última nota de crédito reactivó (o dejó igual, con el motivo). */
const evaluadosNota = shallowRef<ServicioEvaluado[]>([])

function alEmitirNota(nota: NotaCreditoEmitida) {
    const reactivados = nota.servicios.filter(s => s.cambiado && s.estado === 'activo')
    evaluadosNota.value = nota.servicios
    toast.add({
        title: `Nota de crédito #${nota.id} emitida`,
        description: `${formatearQuetzales(nota.monto)} · saldo ${formatearQuetzales(saldoFactura(nota.factura))}${reactivados.length ? ' · servicio reactivado' : ''}`,
        icon: 'i-lucide-file-minus',
        color: 'success',
    })
    void cargar()
}

/** La anulación pendiente con el certificador (la SAT aún no confirma). */
const anulacionPendiente = computed(() => factura.value?.fel_estado === 'anulacion_pendiente')

const tipoVisual = computed(() => tipoFacturaVisual(factura.value?.tipo))

/** Aviso de lo que no es una factura normal: acreditada por notas (H16). */
const avisoNoFiscal = computed<string | null>(() => {
    if (!factura.value) {
        return null
    }
    if (factura.value.estado === 'acreditada') {
        return 'Cubierta entera por notas de crédito internas, sin ningún cobro: no es una venta y no se certifica en FEL.'
    }
    return null
})

/** Sustituir (`facturas.sustituir`): solo una factura de servicio vigente (no una mora). La API decide el resto (409). */
const sustituirAbierto = ref(false)
const puedeSustituir = computed(() => puede('facturas.sustituir') && accion('sustituir')?.permitida === true)

function alSustituir(sustitucion: SustitucionFactura) {
    toast.add({
        title: `Factura #${sustitucion.original.id} sustituida`,
        description: sustitucion.tipo === 'nota_credito'
            ? `Acreditada con la nota de crédito #${sustitucion.nota_credito_id ?? '—'} (NCRE) · nueva factura #${sustitucion.nueva.id}`
            : `Anulada · nueva factura #${sustitucion.nueva.id}`,
        icon: 'i-lucide-replace',
        color: 'success',
    })
    void navigateTo(`/facturas/${sustitucion.nueva.id}`)
}

/** Por certificar (obligatoria + «al emitir»): aún no es deuda; el saldo no se muestra como pendiente. */
const porCertificar = computed(() => factura.value?.estado === 'por_certificar')
const pendiente = computed(() => (factura.value && factura.value.estado !== 'anulada' && !porCertificar.value ? saldoFactura(factura.value) : null))

const columnasLineas: TableColumn<FacturaLinea>[] = [
    { accessorKey: 'concepto', header: 'Descripción', meta: { class: { td: 'whitespace-normal' } } },
    { accessorKey: 'cantidad', header: 'Cant.', meta: { class: { th: 'hidden text-right sm:table-cell', td: 'hidden text-right sm:table-cell' } } },
    { accessorKey: 'precio_unitario', header: 'Precio', meta: { class: { th: 'hidden text-right sm:table-cell', td: 'hidden text-right sm:table-cell' } } },
    { accessorKey: 'total', header: 'Importe', meta: { class: { th: 'text-right', td: 'text-right' } } },
]

interface PagoAplicado {
    pago: Pago
    aplicado: string
}

const pagosAplicados = computed<PagoAplicado[]>(() => pagos.value.map(pago => ({
    pago,
    aplicado: pago.aplicaciones.filter(a => a.factura_id === facturaId.value).reduce((suma, a) => suma.plus(a.monto), new Decimal(0)).toFixed(2),
})))

/** Reasignar o desaplicar el pago (`pagos.reasignar` o `pagos.desaplicar`): pago vigente con algo aplicado aquí. */
function puedeMoverPago(aplicado: PagoAplicado): boolean {
    return (puede('pagos.desaplicar') || puede('pagos.reasignar')) && aplicado.pago.estado === 'registrado'
        && new Decimal(aplicado.aplicado).gt(0) && factura.value !== null && !['anulada', 'castigada'].includes(factura.value.estado)
}

/** Cantidad con hasta 3 decimales, sin ceros de más (`1.000` → `1`). */
function cantidad(valor: string): string {
    return new Decimal(valor).toString()
}

async function cargarPagos(actual: Factura) {
    if (!puede('pagos.ver')) {
        return
    }
    cargandoPagos.value = true
    const resultado = await usePagos().deFactura(actual.cliente_id, actual.id)
    cargandoPagos.value = false
    pagos.value = resultado.ok ? resultado.data : []
    problemaPagos.value = resultado.ok ? null : resultado.problema
}

async function cargarAsientos(actual: Factura) {
    if (!puede('libro.ver')) {
        return
    }
    cargandoAsientos.value = true
    // El asiento lleva la fecha contable de la emisión; los reversos, la de la anulación.
    const desde = sumarDiasFecha(fechaGuatemala(actual.emitida_en), -1)
    const resultado = await useLibro().asientosDe(actual.tipo === 'mora' ? 'mora' : 'factura', actual.id, desde)
    // Los asientos de sus notas de crédito (`NotaCredito.asiento_id`), uno por uno.
    const deNotas = await Promise.all((factura.value?.notas_credito ?? [])
        .flatMap(nota => (nota.asiento_id === null ? [] : [useLibro().asiento(nota.asiento_id)])))
    cargandoAsientos.value = false
    const fallo = (!resultado.ok ? resultado.problema : null) ?? deNotas.flatMap(r => (r.ok ? [] : [r.problema]))[0] ?? null
    asientos.value = resultado.ok && !fallo ? [...resultado.data, ...deNotas.flatMap(r => (r.ok ? [r.data] : []))] : []
    problemaAsientos.value = fallo
}

/** Correo de la ficha del cliente (para «Enviar»); null si no tiene o no se puede leer. */
const correoCliente = ref<string | null>(null)
async function cargarCorreo(clienteId: number) {
    correoCliente.value = null
    if (!puede('clientes.ver')) {
        return
    }
    const resultado = await useClientes().ver(clienteId)
    correoCliente.value = resultado.ok ? (resultado.data.email ?? null) : null
}

async function cargar() {
    cargando.value = true
    problema.value = null
    const resultado = await useFacturas().ver(facturaId.value)
    cargando.value = false
    if (!resultado.ok) {
        factura.value = null
        problema.value = resultado.problema
        return
    }
    factura.value = resultado.data
    void nombres.cargar([resultado.data.cliente_id])
    if (accion('enviar')?.permitida) {
        void cargarCorreo(resultado.data.cliente_id)
    }
    void cargarPagos(resultado.data)
    void cargarAsientos(resultado.data)
}

function reintentarPagos() {
    if (factura.value) {
        void cargarPagos(factura.value)
    }
}

function reintentarAsientos() {
    if (factura.value) {
        void cargarAsientos(factura.value)
    }
}

/** Terminó «Anular factura»: el panel ya mostró el resultado; aquí se avisa y se relee. */
function alAnular(anulada: FacturaAnulada) {
    const sat = anulada.anulacion.sat.resultado
    toast.add({
        title: sat === 'esperando_confirmacion' ? 'Anulación enviada al certificador' : sat === 'acreditada' ? 'Factura acreditada con nota de crédito' : 'Factura anulada',
        description: `Factura ${numeroVisible.value} · ${anulada.anulacion.pagos.length ? `${anulada.anulacion.pagos.length} ${anulada.anulacion.pagos.length === 1 ? 'pago resuelto' : 'pagos resueltos'} · ` : ''}se registró el asiento de reverso`,
        icon: sat === 'esperando_confirmacion' ? 'i-lucide-hourglass' : 'i-lucide-circle-x',
        color: sat === 'esperando_confirmacion' ? 'warning' : 'success',
    })
    void cargar()
}

/** El DTE cambió de estado (certificado, anulado…): se relee la factura. */
function alCambiarDte() {
    void cargar()
}

const pestana = ref<'lineas' | 'fel' | 'historial'>('lineas')
const pestanas = computed<TabsItem[]>(() => [
    { label: 'Líneas y pagos', value: 'lineas', icon: 'i-lucide-list' },
    ...(puede('fel.ver') ? [{ label: 'Factura electrónica', value: 'fel', icon: 'i-lucide-badge-check' }] : []),
    { label: 'Historial', value: 'historial', icon: 'i-lucide-history' },
])

const hoy = hoyGuatemala()
const diasVencida = computed(() => (factura.value ? diasVencidaFactura(factura.value, hoy) : 0))
/** Insignia del estado: «Vencida hace 11 días» cuando aplica. */
/** B11: fuera de la SAT (caja sin factura o cargo que no se factura): «Pagada · Recibo #N». */
const sinSat = computed(() => (factura.value ? numeroSinSat(factura.value) : null))
/** El pago vigente que dejó el recibo: el que imprime y al que enlaza «Recibo #N». */
const pagoDelRecibo = computed(() => (factura.value?.recibo_numero ? pagosAplicados.value.find(a => a.pago.estado !== 'anulado')?.pago ?? null : null))
const tonoFranja = computed(() => {
    const estado = factura.value?.estado
    if (diasVencida.value > 0 || estado === 'vencida') {
        return 'tono-error'
    }
    if (estado === 'pagada') {
        return 'tono-exito'
    }
    return estado === 'parcial' || estado === 'por_certificar' ? 'tono-aviso' : 'tono-marca'
})

/* Acciones de la factura (tablero PlanFacturaAcciones): salen de `acciones[]` de la API. */
/** Lo que manda la API, y además con el permiso en la sesión (la API ya no manda lo que el rol no permite). */
const acciones = computed<AccionFactura[]>(() => (factura.value?.acciones ?? []).filter(a => puede(a.permiso)))
function accion(nombre: AccionFactura['accion']): AccionFactura | undefined {
    return acciones.value.find(a => a.accion === nombre)
}
const numeroVisible = computed(() => (factura.value ? (factura.value.fel_serie && factura.value.fel_numero ? numeroFactura(factura.value) : `#${factura.value.id}`) : ''))
/** Título de la factura: «Mensualidad noviembre 2026», el cargo o el recargo. */
const concepto = computed(() => {
    const actual = factura.value
    if (!actual) {
        return ''
    }
    if (actual.tipo === 'mora') {
        return `Recargo por mora · ${etiquetaPeriodo(actual.periodo).toLocaleLowerCase('es-GT')}`
    }
    if (actual.cargo_unico) {
        return actual.lineas[0]?.concepto ?? 'Factura manual'
    }
    return `Mensualidad ${etiquetaPeriodo(actual.periodo).toLocaleLowerCase('es-GT')}`
})
/** La barra: solo lo principal que se puede hacer (lo que no se puede no sale aquí). */
const ORDEN_BARRA: AccionFactura['accion'][] = ['cobrar', 'reintentar_sat', 'certificar', 'imprimir', 'enviar']
const barra = computed(() => ORDEN_BARRA.flatMap(nombre => acciones.value.filter(a => a.accion === nombre && a.grupo === 'principal' && a.permitida)))
/** La tarjeta «Qué se puede hacer y por qué»: lo permitido primero, después lo gris con el motivo. */
const explicadas = computed(() => [...acciones.value.filter(a => a.permitida), ...acciones.value.filter(a => !a.permitida)]
    .filter(a => a.accion !== 'historial' && a.accion !== 'descargar_xml'))

const anularAbierto = ref(false)
const enviarAbierto = ref(false)
const reintentarAbierto = ref(false)
const certificarAbierto = ref(false)
let claveSat = nuevaClaveIdempotencia()

function reintentarSat() {
    const dte = factura.value?.dte_id
    return dte ? useDte().reintentar(dte, claveSat) : Promise.resolve<Resultado<Dte>>({ ok: false, problema: { type: 'about:blank', title: 'Sin DTE', status: 409, detail: 'La factura no tiene documento en la SAT para reintentar.' } })
}
function certificarAhora() {
    return useDte().certificarFactura(facturaId.value, claveSat)
}
function alMandarSat() {
    toast.add({ title: 'Enviada a la SAT', description: `Factura ${numeroVisible.value} · el estado se actualiza solo`, icon: 'i-lucide-send', color: 'success' })
    void cargar()
}

const imprimiendo = ref(false)
/** Imprimir: el PDF que corresponde (`GET /facturas/:id/pdf`), en otra pestaña. */
async function imprimir() {
    if (!factura.value || imprimiendo.value) {
        return
    }
    const id = factura.value.id
    imprimiendo.value = true
    const fallo = await abrirPdf(() => useFacturas().pdf(id), `factura-${id}.pdf`)
    imprimiendo.value = false
    if (fallo) {
        toast.add({ title: 'No se pudo generar el PDF', description: fallo.detail ?? fallo.title, icon: 'i-lucide-circle-alert', color: 'error' })
    }
}

async function descargarXml() {
    const dte = factura.value?.dte_id
    if (!dte) {
        return
    }
    const resultado = await useDte().xml(dte)
    if (!resultado.ok) {
        toast.add({ title: 'No se pudo descargar el XML', description: resultado.problema.detail ?? resultado.problema.title, icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    const url = URL.createObjectURL(new Blob([resultado.data], { type: 'application/xml' }))
    const enlaceXml = document.createElement('a')
    enlaceXml.href = url
    enlaceXml.download = `dte-${dte}.xml`
    enlaceXml.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function alEnviar(envio: EnvioFactura) {
    const correo = envio.canales.find(c => c.canal === 'correo')
    toast.add({
        title: envio.enviado ? 'Factura enviada' : 'No se envió',
        description: correo?.destino ? `Por correo a ${correo.destino}` : (correo?.detalle ?? undefined),
        icon: envio.enviado ? 'i-lucide-send' : 'i-lucide-circle-alert',
        color: envio.enviado ? 'success' : 'warning',
    })
}

/** Ejecuta una acción de la barra, de «Más» o de la tarjeta. */
function ejecutar(nombre: AccionFactura['accion']) {
    const actual = factura.value
    if (!actual) {
        return
    }
    switch (nombre) {
        case 'cobrar':
            if (puede('pagos.registrar')) {
                void navigateTo(`/cobro?cliente=${actual.cliente_id}`)
            }
            break
        case 'imprimir':
            void imprimir()
            break
        case 'enviar':
            enviarAbierto.value = true
            break
        case 'reintentar_sat':
        case 'certificar':
            // La API ya filtró por permiso; se comprueba igual (fel.certificar) antes de abrir.
            if (puede('fel.certificar')) {
                claveSat = nuevaClaveIdempotencia()
                reintentarAbierto.value = nombre === 'reintentar_sat'
                certificarAbierto.value = nombre === 'certificar'
            }
            break
        case 'nota_credito':
            notaAbierta.value = true
            break
        case 'sustituir':
            sustituirAbierto.value = true
            break
        case 'anular':
            anularAbierto.value = true
            break
        case 'descargar_xml':
            void descargarXml()
            break
        case 'historial':
            pestana.value = 'historial'
            break
    }
}

/** Anular fuera de la ventana de notas: el panel explica por qué ya no se puede. */
const anularFueraDeVentana = computed(() => accion('anular')?.motivo?.codigo === 'fuera_de_ventana')

const GRUPOS_MAS: { grupo: AccionFactura['grupo'], titulo: string }[] = [
    { grupo: 'corregir', titulo: 'Corregir' },
    { grupo: 'documento', titulo: 'Documento' },
    { grupo: 'cuidado', titulo: 'Cuidado' },
]

/**
 * «Más»: Corregir (nota de crédito, sustituir), Documento (XML, historial) y Cuidado (anular). Lo
 * que no se puede sale gris con el motivo; lo que el rol no permite no sale (la API no lo manda).
 */
function itemsMas(conPrincipal: boolean): DropdownMenuItem[][] {
    const grupos: DropdownMenuItem[][] = []
    if (conPrincipal) {
        const principal = acciones.value.filter(a => a.grupo === 'principal' && a.permitida && a.accion !== 'cobrar' && a.accion !== 'imprimir')
        if (principal.length) {
            grupos.push(principal.map(a => ({ label: etiquetaAccionFactura(a.accion, factura.value?.documento), icon: ACCIONES_FACTURA_VISTA[a.accion].icono, onSelect: () => ejecutar(a.accion) })))
        }
    }
    for (const { grupo, titulo } of GRUPOS_MAS) {
        const items = acciones.value.filter(a => a.grupo === grupo)
        if (!items.length) {
            continue
        }
        grupos.push([
            { type: 'label', label: titulo },
            ...items.map(a => ({
                label: etiquetaAccionFactura(a.accion, factura.value?.documento),
                description: a.permitida ? (a.detalle ?? undefined) : a.motivo?.texto,
                icon: ACCIONES_FACTURA_VISTA[a.accion].icono,
                color: a.accion === 'anular' && a.permitida ? 'error' as const : undefined,
                disabled: !a.permitida && !(a.accion === 'anular' && anularFueraDeVentana.value),
                onSelect: () => ejecutar(a.accion),
            })),
        ])
    }
    return grupos
}
const masAcciones = computed(() => itemsMas(false))
const masTelefono = computed(() => itemsMas(true))

watch(facturaId, cargar)
onMounted(cargar)
</script>

<template>
    <PanelPagina
        id="factura"
        :titulo="factura ? `Factura ${numeroFactura(factura)}` : `Factura #${route.params.id}`"
        icono="i-lucide-receipt-text"
        encabezado-propio
    >
        <div
            v-if="cargando && !factura"
            class="flex flex-col gap-4"
        >
            <USkeleton class="h-20 w-full rounded-isla" />
            <USkeleton class="h-96 w-full rounded-isla" />
        </div>

        <UEmpty
            v-else-if="problema?.status === 404"
            icon="i-lucide-file-x"
            title="Factura no encontrada"
            :description="`No existe una factura con id ${route.params.id}.`"
            :actions="[{ label: 'Volver a facturas', to: '/facturas', icon: 'i-lucide-arrow-left', color: 'neutral', variant: 'subtle' }]"
        />

        <ProblemaAlerta
            v-else-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />

        <div
            v-else-if="factura"
            class="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
        >
            <!-- Franja (tablero PlanFacturaAcciones): número, concepto, Cobro y SAT, saldo y la barra. -->
            <header
                class="surface-card flex flex-col gap-4 rounded-isla p-4 lg:flex-row lg:items-center"
                data-prueba="franja-factura"
            >
                <div class="flex min-w-0 flex-1 items-center gap-4">
                    <span
                        class="pastilla-icono pastilla-tono hidden size-12 shrink-0 rounded-2xl sm:inline-flex"
                        :class="tonoFranja"
                    >
                        <UIcon
                            name="i-lucide-receipt-text"
                            class="size-6"
                        />
                    </span>
                    <div class="flex min-w-0 flex-col gap-1.5">
                        <div class="flex flex-wrap items-center gap-2">
                            <span
                                class="rounded-lg bg-(--ax-panel) px-2 py-0.5 font-mono text-sm font-semibold text-highlighted ring-1 ring-(--ax-borde)"
                                data-prueba="factura-numero"
                            >{{ sinSat ? 'sin número' : numeroVisible }}</span>
                            <h1 class="truncate text-xl font-bold tracking-[-0.02em] text-highlighted">
                                {{ concepto }}
                            </h1>
                            <UBadge
                                v-if="tipoVisual"
                                :label="tipoVisual.etiqueta"
                                :icon="tipoVisual.icono"
                                :color="tipoVisual.color"
                                variant="outline"
                                :data-tipo="factura.tipo"
                            />
                        </div>
                        <FacturaEstados
                            :factura="factura"
                            :nota-credito="factura.estado === 'acreditada' ? (factura.notas_credito?.find(n => !n.anulada_en)?.id ?? null) : null"
                            etiquetas
                        />
                        <p class="text-meta text-muted">
                            <ULink
                                :to="enlace(`/clientes/${factura.cliente_id}?tab=cuenta`)"
                                class="text-default underline underline-offset-2 hover:text-primary"
                            >{{ nombres.nombre(factura.cliente_id) }}</ULink>
                            <template v-if="factura.servicio_id">
                                ·
                                <ULink
                                    :to="enlace(`/servicios/${factura.servicio_id}`)"
                                    class="text-default underline underline-offset-2 hover:text-primary"
                                >servicio {{ factura.servicio_id }}</ULink>
                            </template>
                            · emitida el {{ formatearFecha(factura.emitida_en) }} · {{ diasVencida > 0 ? 'venció' : 'vence' }} el {{ formatearFecha(factura.vence_en) }}
                            <template v-if="factura.factura_origen_id">
                                · {{ relacionOrigen(factura.tipo) }}
                                <ULink
                                    :to="`/facturas/${factura.factura_origen_id}`"
                                    class="text-default underline underline-offset-2 hover:text-primary"
                                >factura #{{ factura.factura_origen_id }}</ULink>
                            </template>
                        </p>
                    </div>
                </div>
                <div
                    class="flex flex-wrap items-center gap-3 lg:justify-end"
                    role="group"
                    aria-label="Acciones de la factura"
                    data-prueba="barra-factura"
                >
                    <div
                        v-if="pendiente !== null"
                        class="me-1 flex flex-col items-start lg:items-end"
                    >
                        <span class="text-xs text-muted">Saldo</span>
                        <span
                            class="text-2xl font-bold tabular-nums"
                            :class="pendiente.gt(0) ? 'text-error' : 'text-success'"
                            data-prueba="factura-saldo"
                        >{{ formatearQuetzales(pendiente) }}</span>
                    </div>
                    <UButton
                        v-for="(boton, indice) in barra"
                        :key="boton.accion"
                        :label="boton.accion === 'cobrar' && pendiente ? `Cobrar ${formatearQuetzales(pendiente)}` : etiquetaAccionFactura(boton.accion, factura.documento)"
                        :icon="ACCIONES_FACTURA_VISTA[boton.accion].icono"
                        :color="boton.accion === 'cobrar' ? 'success' : (indice === 0 ? 'primary' : 'neutral')"
                        :variant="boton.accion === 'cobrar' || indice === 0 ? 'solid' : 'outline'"
                        :loading="boton.accion === 'imprimir' && imprimiendo"
                        size="lg"
                        class="rounded-full"
                        :class="boton.accion === 'cobrar' || indice === 0 ? '' : 'hidden sm:inline-flex'"
                        :title="boton.detalle ?? undefined"
                        :data-prueba="`accion-${boton.accion}`"
                        @click="ejecutar(boton.accion)"
                    />
                    <UDropdownMenu
                        v-if="masAcciones.length"
                        :items="masAcciones"
                        :content="{ align: 'end' }"
                        :ui="{ content: 'w-72', itemDescription: 'whitespace-normal' }"
                    >
                        <UButton
                            icon="i-lucide-ellipsis"
                            color="neutral"
                            variant="ghost"
                            class="boton-flotante boton-circulo hidden sm:inline-flex"
                            aria-label="Más acciones de la factura"
                            data-prueba="mas-acciones-factura"
                        />
                    </UDropdownMenu>
                </div>
            </header>

            <UAlert
                v-if="factura.fel_estado === 'rechazado' && factura.estado !== 'anulada'"
                color="error"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                title="La SAT la rechazó"
                :description="`«${factura.fel_error ?? 'Sin detalle del certificador'}». Corrige el dato y reintenta; el cobro no cambia.`"
                :actions="puede('clientes.editar') ? [{ label: 'Corregir NIT', icon: 'i-lucide-pencil', color: 'neutral', variant: 'outline', to: `/clientes/${factura.cliente_id}/editar` }] : []"
                data-prueba="factura-rechazada"
            />

            <UAlert
                v-if="avisoNoFiscal"
                title="Factura acreditada"
                :description="avisoNoFiscal"
                icon="i-lucide-info"
                color="neutral"
                variant="subtle"
                data-prueba="factura-no-fiscal"
            />
            <UAlert
                v-if="porCertificar"
                color="neutral"
                variant="subtle"
                icon="i-lucide-file-clock"
                title="Por certificar: todavía no es deuda"
                description="La FEL de la empresa es obligatoria y esta factura se certifica al emitirse: no tiene asiento, no se cobra ni cuenta para el corte hasta que la SAT la autorice."
                data-prueba="factura-por-certificar"
            />
            <UAlert
                v-if="factura.sustituida_por"
                color="neutral"
                variant="subtle"
                icon="i-lucide-replace"
                :title="`Sustituida por la factura #${factura.sustituida_por}`"
                description="Esta factura se reemplazó por otra del mismo periodo (anulada o acreditada con una NCRE por su saldo)."
                :actions="[{ label: `Ver factura #${factura.sustituida_por}`, to: `/facturas/${factura.sustituida_por}`, color: 'neutral', variant: 'outline', icon: 'i-lucide-arrow-right' }]"
                data-prueba="factura-sustituida-por"
            />
            <UAlert
                v-if="factura.sustituye_a"
                color="info"
                variant="subtle"
                icon="i-lucide-replace"
                :title="`Sustituye a la factura #${factura.sustituye_a}`"
                :actions="[{ label: `Ver factura #${factura.sustituye_a}`, to: `/facturas/${factura.sustituye_a}`, color: 'neutral', variant: 'outline', icon: 'i-lucide-arrow-left' }]"
                data-prueba="factura-sustituye-a"
            />
            <UAlert
                v-if="anulacionPendiente"
                color="warning"
                variant="subtle"
                icon="i-lucide-hourglass"
                title="Anulación pendiente con el certificador"
                description="La factura se anula cuando la SAT lo confirme. Mientras tanto no recibe pagos ni notas de crédito."
                data-prueba="factura-anulacion-pendiente"
            />
            <UAlert
                v-for="evaluado in evaluadosNota.filter(e => e.cambiado)"
                :key="`nc${evaluado.servicio_id}`"
                color="success"
                variant="subtle"
                icon="i-lucide-wifi"
                :title="`Servicio #${evaluado.servicio_id}: ${evaluado.de} → ${evaluado.estado}`"
                :description="evaluado.motivo"
                data-prueba="nota-reactivacion"
            />

            <div class="grid gap-4 lg:min-h-0 lg:flex-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
                <section class="surface-card flex min-h-0 min-w-0 flex-col overflow-hidden rounded-isla">
                    <div class="flex items-center justify-between gap-2 border-b border-(--ax-borde) p-3 sm:p-4">
                        <Pestanas
                            v-model="pestana"
                            :items="pestanas"
                            etiqueta="Secciones de la factura"
                        />
                        <AyudaBoton solo-icono />
                    </div>

                    <!-- Líneas, totales, pagos y notas de crédito. -->
                    <div
                        v-show="pestana === 'lineas'"
                        class="flex flex-col"
                    >
                        <UTable
                            :data="factura.lineas"
                            :columns="columnasLineas"
                            :ui="{ root: 'rounded-none bg-transparent ring-0 shadow-none dark:shadow-none' }"
                        >
                            <template #concepto-cell="{ row }">
                                <div class="flex flex-col">
                                    <span class="text-sm font-semibold text-highlighted">{{ row.original.concepto }}</span>
                                    <span class="text-xs text-muted sm:hidden">
                                        {{ cantidad(row.original.cantidad) }} × {{ formatearQuetzales(row.original.precio_unitario) }}
                                    </span>
                                    <span
                                        v-if="!row.original.gravable"
                                        class="text-xs text-muted"
                                    >Exenta</span>
                                </div>
                            </template>
                            <template #cantidad-cell="{ row }">
                                <span class="tabular-nums">{{ cantidad(row.original.cantidad) }}</span>
                            </template>
                            <template #precio_unitario-cell="{ row }">
                                <span class="tabular-nums">{{ formatearQuetzales(row.original.precio_unitario) }}</span>
                            </template>
                            <template #total-cell="{ row }">
                                <span class="tabular-nums">{{ formatearQuetzales(row.original.total) }}</span>
                            </template>
                            <template #empty>
                                <UEmpty
                                    icon="i-lucide-list"
                                    title="Sin líneas"
                                    variant="naked"
                                />
                            </template>
                        </UTable>

                        <dl
                            class="ms-auto flex w-full max-w-xs flex-col divide-y divide-(--ax-borde) px-4 py-2 text-sm"
                            data-prueba="totales-factura"
                        >
                            <div class="flex justify-between py-2">
                                <dt class="text-muted">
                                    Subtotal sin IVA
                                </dt>
                                <dd class="tabular-nums">
                                    {{ formatearQuetzales(factura.subtotal) }}
                                </dd>
                            </div>
                            <div class="flex justify-between py-2">
                                <dt class="text-muted">
                                    IVA
                                </dt>
                                <dd class="tabular-nums">
                                    {{ formatearQuetzales(factura.iva) }}
                                </dd>
                            </div>
                            <div class="flex justify-between py-2">
                                <dt class="font-semibold text-highlighted">
                                    Total
                                </dt>
                                <dd class="text-lg font-bold tabular-nums text-highlighted">
                                    {{ formatearQuetzales(factura.total) }}
                                </dd>
                            </div>
                            <div class="flex justify-between py-2">
                                <dt class="text-muted">
                                    Pagado
                                </dt>
                                <dd class="tabular-nums">
                                    − {{ formatearQuetzales(factura.pagado) }}
                                </dd>
                            </div>
                            <div
                                v-if="factura.acreditado && factura.acreditado !== '0.00'"
                                class="flex justify-between py-2"
                                data-prueba="factura-acreditado"
                            >
                                <dt class="text-muted">
                                    De lo pagado, notas de crédito
                                </dt>
                                <dd class="tabular-nums">
                                    {{ formatearQuetzales(factura.acreditado) }}
                                </dd>
                            </div>
                            <div class="flex justify-between py-2">
                                <dt class="font-semibold text-error">
                                    Saldo
                                </dt>
                                <dd class="text-lg font-bold tabular-nums text-error">
                                    {{ pendiente ? formatearQuetzales(pendiente) : (porCertificar ? 'Por certificar' : 'Anulada') }}
                                </dd>
                            </div>
                        </dl>

                        <section
                            v-if="puede('pagos.ver')"
                            class="flex flex-col gap-1 px-4 pb-4"
                            aria-labelledby="titulo-pagos"
                        >
                            <h3
                                id="titulo-pagos"
                                class="border-b border-(--ax-borde) pb-2 text-xs font-semibold tracking-[0.06em] text-muted uppercase"
                            >
                                Pagos aplicados
                            </h3>
                            <ProblemaAlerta
                                v-if="problemaPagos"
                                :problema="problemaPagos"
                                :reintentar="reintentarPagos"
                                :reintentando="cargandoPagos"
                            />
                            <USkeleton
                                v-else-if="cargandoPagos && !pagosAplicados.length"
                                class="h-12 w-full"
                            />
                            <p
                                v-else-if="!pagosAplicados.length"
                                class="py-2 text-sm text-muted"
                            >
                                Sin pagos aplicados.
                            </p>
                            <ul
                                v-else
                                class="flex flex-col divide-y divide-(--ax-borde)"
                            >
                                <li
                                    v-for="aplicado in pagosAplicados"
                                    :key="aplicado.pago.id"
                                    class="flex items-center gap-3 py-2.5"
                                >
                                    <span class="pastilla-icono pastilla-tono tono-exito size-9 shrink-0 rounded-xl">
                                        <UIcon
                                            :name="ICONOS.cobrar"
                                            class="size-4"
                                        />
                                    </span>
                                    <div class="flex min-w-0 flex-1 flex-col">
                                        <ULink
                                            :to="`/pagos/${aplicado.pago.id}`"
                                            class="text-sm font-semibold text-highlighted hover:text-primary"
                                        >
                                            Pago #{{ aplicado.pago.id }} · {{ ETIQUETAS_METODO[aplicado.pago.metodo].toLowerCase() }}
                                        </ULink>
                                        <span class="text-xs text-muted">{{ formatearFechaHora(aplicado.pago.created_at) }}</span>
                                    </div>
                                    <ULink
                                        v-if="factura.recibo_numero && pagoDelRecibo?.id === aplicado.pago.id"
                                        :to="`/recibos/pago/${aplicado.pago.id}`"
                                        class="text-sm font-semibold text-primary"
                                        data-prueba="enlace-recibo"
                                    >
                                        {{ nombreRecibo(factura.recibo_numero) }}
                                    </ULink>
                                    <EstadoPagoBadge
                                        :estado="aplicado.pago.estado"
                                        size="sm"
                                    />
                                    <span class="font-semibold tabular-nums">{{ formatearQuetzales(aplicado.aplicado) }}</span>
                                    <UButton
                                        v-if="puedeMoverPago(aplicado)"
                                        :to="`/pagos/${aplicado.pago.id}/mover?factura=${factura.id}`"
                                        icon="i-lucide-arrow-right-left"
                                        color="neutral"
                                        variant="ghost"
                                        size="sm"
                                        :aria-label="`Mover el pago #${aplicado.pago.id} a saldo a favor o a otra factura`"
                                        title="Pasar a saldo a favor o a otra factura"
                                        :data-prueba="`mover-pago-${aplicado.pago.id}`"
                                    />
                                </li>
                            </ul>
                        </section>

                        <section
                            class="flex flex-col gap-1 px-4 pb-4"
                            aria-labelledby="titulo-notas"
                            data-prueba="notas-credito"
                        >
                            <h3
                                id="titulo-notas"
                                class="border-b border-(--ax-borde) pb-2 text-xs font-semibold tracking-[0.06em] text-muted uppercase"
                            >
                                Notas de crédito
                            </h3>
                            <p
                                v-if="!factura.notas_credito?.length"
                                class="py-2 text-sm text-muted"
                            >
                                Ninguna. Una nota de crédito baja el saldo sin que entre dinero (descuento, días sin servicio, error).
                            </p>
                            <ul
                                v-else
                                class="flex flex-col divide-y divide-(--ax-borde)"
                            >
                                <li
                                    v-for="nota in factura.notas_credito"
                                    :key="nota.id"
                                    class="flex flex-wrap items-start justify-between gap-2 py-2"
                                >
                                    <div class="flex min-w-0 flex-col">
                                        <div class="flex flex-wrap items-center gap-2">
                                            <ULink
                                                :to="`/notas-credito/${nota.id}`"
                                                class="text-sm font-semibold text-highlighted hover:text-primary"
                                            >
                                                Nota #{{ nota.id }} · {{ formatearFecha(nota.fecha) }}
                                            </ULink>
                                            <UBadge
                                                v-if="nota.anulada_en"
                                                label="Anulada"
                                                icon="i-lucide-ban"
                                                color="neutral"
                                                variant="subtle"
                                                size="sm"
                                            />
                                        </div>
                                        <span class="text-xs text-muted">{{ nota.motivo }}<template v-if="nota.created_by_nombre"> · {{ nota.created_by_nombre }}</template></span>
                                    </div>
                                    <div class="flex flex-col items-end">
                                        <span class="font-semibold tabular-nums">{{ formatearQuetzales(nota.monto) }}</span>
                                        <span class="text-xs tabular-nums text-muted">IVA {{ formatearQuetzales(nota.iva) }}</span>
                                    </div>
                                </li>
                            </ul>
                        </section>
                    </div>

                    <!-- Factura electrónica. -->
                    <div
                        v-if="puede('fel.ver')"
                        v-show="pestana === 'fel'"
                        class="p-4"
                        data-prueba="factura-fel"
                    >
                        <UAlert
                            v-if="sinSat"
                            color="neutral"
                            variant="subtle"
                            icon="i-lucide-receipt-text"
                            data-prueba="fel-sin-sat"
                        >
                            <template #description>
                                <strong>No se certifica.</strong>
                                {{ factura.no_fiscal === 'cargo_no_facturable' ? 'Es un cargo que no se factura' : 'Se pagó completa en una caja sin factura' }}, así que no va a la SAT ni al libro de ventas.<template v-if="factura.recibo_numero">
                                    Lo que se entregó al cliente es el {{ nombreRecibo(factura.recibo_numero) }}.
                                </template>
                            </template>
                        </UAlert>
                        <DteDocumento
                            v-else
                            tipo="factura"
                            :documento-id="factura.id"
                            :dte-id="factura.dte_id ?? null"
                            :certificable="factura.estado !== 'anulada' && factura.estado !== 'acreditada'"
                            :sin-certificar="factura.estado === 'acreditada' ? 'Sin DTE: acreditada por notas de crédito internas, no es una venta y no se certifica.' : null"
                            :refrescar="`${factura.version}-${factura.estado}-${factura.fel_estado ?? ''}`"
                            :accion="factura.fel_accion ?? null"
                            :modo="factura.fel_modo ?? null"
                            :resumen="resumenCertificar"
                            @cambiado="alCambiarDte"
                        />
                    </div>

                    <!-- Historial: fechas, clave y asientos del libro. -->
                    <div
                        v-show="pestana === 'historial'"
                        class="flex flex-col gap-4 p-4"
                    >
                        <dl class="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                            <DatoFicha
                                etiqueta="Emitida"
                                :valor="formatearFechaHora(factura.emitida_en)"
                            />
                            <DatoFicha
                                etiqueta="Vence"
                                :valor="formatearFecha(factura.vence_en)"
                            />
                            <DatoFicha
                                v-if="factura.vencida_en"
                                etiqueta="Marcada vencida"
                                :valor="formatearFechaHora(factura.vencida_en)"
                            />
                            <DatoFicha
                                v-if="factura.certificar_al"
                                etiqueta="Certificar"
                                :valor="CERTIFICAR_AL[factura.certificar_al].etiqueta"
                            />
                            <DatoFicha
                                v-if="factura.origen"
                                etiqueta="Importada de"
                                :valor="`${factura.origen}${factura.id_externo ? ` · ${factura.id_externo}` : ''}`"
                                mono
                            />
                            <DatoFicha
                                etiqueta="Clave"
                                :valor="`${factura.clave_unica} · versión ${factura.version}`"
                                mono
                            />
                        </dl>

                        <section
                            v-if="puede('libro.ver')"
                            class="flex flex-col gap-2"
                        >
                            <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                                Asientos del libro
                            </h3>
                            <ProblemaAlerta
                                v-if="problemaAsientos"
                                :problema="problemaAsientos"
                                :reintentar="reintentarAsientos"
                                :reintentando="cargandoAsientos"
                            />
                            <USkeleton
                                v-else-if="cargandoAsientos && !asientos.length"
                                class="h-24 w-full"
                            />
                            <p
                                v-else-if="!asientos.length"
                                class="text-sm text-muted"
                            >
                                No se encontró el asiento de esta factura en el libro diario.
                            </p>
                            <div
                                v-else
                                class="grid gap-3 lg:grid-cols-2"
                            >
                                <AsientoContable
                                    v-for="asiento in asientos"
                                    :key="asiento.id"
                                    :asiento="asiento"
                                    :con-origen="false"
                                />
                            </div>
                        </section>
                    </div>
                </section>

                <!-- Qué se puede hacer y por qué (tablero PlanFacturaAcciones). -->
                <section
                    v-if="explicadas.length"
                    class="surface-card flex min-h-0 flex-col overflow-hidden rounded-isla"
                    aria-labelledby="titulo-que-se-puede"
                    data-prueba="que-se-puede"
                >
                    <h2
                        id="titulo-que-se-puede"
                        class="flex items-center gap-2 border-b border-(--ax-borde) p-4 font-semibold text-highlighted"
                    >
                        <UIcon
                            name="i-lucide-list"
                            class="size-4.5"
                        />Qué se puede hacer y por qué
                    </h2>
                    <ul class="flex min-h-0 flex-1 flex-col divide-y divide-(--ax-borde) overflow-y-auto px-4">
                        <li
                            v-for="item in explicadas"
                            :key="item.accion"
                            class="py-1.5"
                            :data-accion="item.accion"
                            :data-permitida="item.permitida ? 'si' : 'no'"
                        >
                            <UButton
                                color="neutral"
                                variant="ghost"
                                class="w-full items-start gap-3 px-1 text-start"
                                :disabled="!item.permitida"
                                :data-prueba="item.permitida ? (item.accion === 'nota_credito' ? 'abrir-nota-credito' : `hacer-${item.accion}`) : undefined"
                                @click="ejecutar(item.accion)"
                            >
                                <span
                                    class="pastilla-icono pastilla-tono size-7 shrink-0 rounded-full"
                                    :class="item.permitida ? 'tono-exito' : 'tono-neutro'"
                                >
                                    <UIcon
                                        :name="item.permitida ? 'i-lucide-check' : 'i-lucide-circle-slash'"
                                        class="size-3.5"
                                    />
                                </span>
                                <span class="flex min-w-0 flex-col">
                                    <span
                                        class="text-sm font-semibold"
                                        :class="item.permitida ? 'text-highlighted' : 'text-muted'"
                                    >{{ etiquetaAccionFactura(item.accion, factura.documento) }}</span>
                                    <span class="text-xs font-normal whitespace-normal text-muted">{{ item.permitida ? (item.detalle ?? 'Se puede') : item.motivo?.texto }}</span>
                                </span>
                            </UButton>
                        </li>
                    </ul>
                    <p class="flex items-start gap-2 border-t border-(--ax-borde) p-4 text-xs text-muted">
                        <UIcon
                            name="i-lucide-info"
                            class="mt-0.5 size-3.5 shrink-0"
                        />
                        Lo que no se puede, no sale en la barra: sale aquí y en «Más», gris, con el porqué.
                    </p>
                </section>
            </div>

            <!-- Teléfono: «Más», Imprimir y Cobrar fijos abajo (PlanFacturaAccionesMovil). -->
            <RedBarraTelefono>
                <UDropdownMenu
                    v-if="masTelefono.length"
                    :items="masTelefono"
                    :content="{ align: 'start', side: 'top' }"
                    :ui="{ content: 'w-72', itemDescription: 'whitespace-normal' }"
                >
                    <UButton
                        icon="i-lucide-ellipsis"
                        color="neutral"
                        variant="outline"
                        size="lg"
                        class="rounded-full"
                        aria-label="Más acciones de la factura"
                        data-prueba="mas-acciones-telefono"
                    />
                </UDropdownMenu>
                <UButton
                    v-if="accion('imprimir')?.permitida"
                    :label="etiquetaAccionFactura('imprimir', factura.documento)"
                    :icon="ACCIONES_FACTURA_VISTA.imprimir.icono"
                    color="neutral"
                    variant="outline"
                    size="lg"
                    class="flex-1 justify-center rounded-full"
                    :loading="imprimiendo"
                    @click="imprimir"
                />
                <UButton
                    v-if="accion('cobrar')?.permitida && pendiente"
                    :label="`Cobrar ${formatearQuetzales(pendiente)}`"
                    :icon="ICONOS.cobrar"
                    color="success"
                    size="lg"
                    class="flex-[2] justify-center rounded-full"
                    @click="ejecutar('cobrar')"
                />
            </RedBarraTelefono>

            <NotaCreditoModal
                v-if="puedeNotaCredito"
                v-model:open="notaAbierta"
                :factura="factura"
                @hecho="alEmitirNota"
            />

            <SustituirFacturaModal
                v-if="puedeSustituir"
                v-model:open="sustituirAbierto"
                :factura="factura"
                @hecho="alSustituir"
            />

            <FacturaAnularPanel
                v-if="puede('facturas.anular') && accion('anular')"
                v-model:open="anularAbierto"
                :factura="factura"
                :numero="numeroVisible"
                :cliente-nombre="nombres.nombre(factura.cliente_id)"
                :puede-sustituir="puedeSustituir"
                :fuera-de-ventana="anularFueraDeVentana"
                @hecho="alAnular"
                @sustituir="sustituirAbierto = true"
            />

            <FacturaEnviarModal
                v-if="puede('facturas.enviar') && accion('enviar')?.permitida"
                v-model:open="enviarAbierto"
                :factura="factura"
                :numero="numeroVisible"
                :cliente-nombre="nombres.nombre(factura.cliente_id)"
                :correo-cliente="correoCliente"
                @hecho="alEnviar"
            />

            <ConfirmacionModal
                v-if="puede('fel.certificar')"
                v-model:open="reintentarAbierto"
                titulo="¿Reintentar en la SAT?"
                :descripcion="`Sale otra vez con los datos de la ficha del cliente`"
                :resumen="resumenCertificar"
                efecto="El documento sale de nuevo al certificador; si la SAT lo acepta queda certificado y ya solo se anula."
                confirmar="Reintentar en la SAT"
                icono="i-lucide-refresh-cw"
                color="primary"
                :ejecutar="reintentarSat"
                @hecho="alMandarSat"
            />
            <ConfirmacionModal
                v-if="puede('fel.certificar')"
                v-model:open="certificarAbierto"
                titulo="¿Certificar en la SAT?"
                :resumen="resumenCertificar"
                efecto="La factura sale al certificador; una vez certificada solo se anula o se acredita."
                confirmar="Certificar"
                icono="i-lucide-shield-check"
                color="primary"
                :ejecutar="certificarAhora"
                @hecho="alMandarSat"
            />
        </div>
    </PanelPagina>
</template>
