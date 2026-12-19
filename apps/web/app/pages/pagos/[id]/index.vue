<script setup lang="ts">
import type { Problem, Schema } from '@argosisp/contracts'
import type { DropdownMenuItem } from '@nuxt/ui'
import Decimal from 'decimal.js'

/**
 * Ficha del pago (`/pagos/:id`; tablero `Pagos1216Ficha`, aprobado por el PM el 16 dic 2026; API
 * #449 y #460): franja con la identidad (recibo, monto, estado, cliente, fecha, caja y cajero),
 * contadores (facturas, saldo a favor, comprobante, SAT), una acción principal («Reimprimir recibo»)
 * y «Más». Pestañas dentro de la tarjeta: Resumen (datos, facturas que cubre y saldo a favor,
 * comprobante y FEL), Contabilidad (asiento del cobro y su reverso) e Historial.
 */
definePageMeta({ permiso: 'pagos.ver' })

const route = useRoute()
const { puede, enlace } = usePermisos()
const toast = useToast()
const { reimprimir, reimprimiendo } = useReimpresionPago()
const telefono = useTelefono()

const pagoId = computed(() => Number(route.params.id))

const pago = shallowRef<PagoDetalle | null>(null)
const cargando = ref(true)
const problema = ref<Problem | null>(null)

const asientos = shallowRef<Asiento[]>([])
const cargandoAsientos = ref(false)
const problemaAsientos = ref<Problem | null>(null)

const historial = shallowRef<EntradaHistorialPago[]>([])
const cargandoHistorial = ref(false)
const problemaHistorial = ref<Problem | null>(null)

const etiquetas = ref<Record<number, string>>({})
const estadosFactura = ref<Record<number, Schema<'Factura'>['estado']>>({})

/** Acción en ventana (anular, certificar, agregar o reemplazar comprobante). */
const accion = ref<AccionModalPago | null>(null)

/*
 * Fase 4: proveedor de cobro (pasarela, agente o débito con fecha de corte) y su liquidación. El
 * nombre viene en el pago; la cuenta puente sale de `GET /cobros/proveedores` (`bancos.ver`).
 */
const proveedores = shallowRef<ProveedorCobro[]>([])
const proveedor = computed(() => (pago.value?.proveedor_cobro_id ? proveedores.value.find(p => p.id === pago.value?.proveedor_cobro_id) ?? null : null))
const nombreProveedor = computed(() => {
    const actual = pago.value
    if (!actual?.proveedor_cobro_id) {
        return ''
    }
    const nombre = actual.proveedor_cobro_nombre ?? proveedor.value?.nombre ?? `Proveedor #${actual.proveedor_cobro_id}`
    return proveedor.value ? `${nombre} · ${proveedor.value.cuenta_codigo}` : nombre
})

/*
 * Cerrar diferencia (`pagos.cerrar_diferencia`, recomendación 7): solo cuando el pago dejó un saldo
 * pequeño en sus facturas. Con `facturas.ver` se lee cuánto quedó; sin él, se ofrece y la API decide.
 */
const saldosFacturas = ref<Record<number, Decimal> | null>(null)
const pendienteFacturas = computed(() => (saldosFacturas.value ? Object.values(saldosFacturas.value).reduce((suma, saldo) => suma.plus(saldo), new Decimal(0)) : null))
const diferenciaAbierta = ref(false)
const diferenciaCerrada = shallowRef<DiferenciaCerrada | null>(null)
const puedeCerrarDiferencia = computed(() => puede('pagos.cerrar_diferencia') && pago.value !== null && pago.value.estado === 'registrado'
    && pago.value.aplicaciones.length > 0 && (pendienteFacturas.value === null || pendienteFacturas.value.gt(0)))

/** Cómo quedaron los servicios tras anular (si la API lo devuelve). */
const evaluados = shallowRef<ServicioEvaluado[]>([])

useHead(() => ({ title: `${pago.value ? identidadPago(pago.value) : `Pago #${route.params.id}`} · ArgosIsp` }))

const puedeMover = computed(() => (puede('pagos.desaplicar') || puede('pagos.reasignar')) && pago.value?.estado === 'registrado')
const saldoFavor = computed(() => (pago.value ? saldoAFavorPago(pago.value) : null))
const facturas = computed(() => (pago.value ? [...new Map(pago.value.aplicaciones.map(a => [a.factura_id, a])).values()] : []))
const sat = computed(() => (pago.value ? presentacionSat(pago.value.sat, pago.value.estado === 'anulado') : null))

async function cargarProveedores(actual: Pago) {
    if (!actual.proveedor_cobro_id || !puede('bancos.ver')) {
        return
    }
    const resultado = await useProveedoresCobro().listar()
    proveedores.value = resultado.ok ? resultado.data : []
}

/** Número y periodo de cada factura (con `facturas.ver`), su estado y lo que aún deben. */
async function cargarFacturas(actual: Pago) {
    saldosFacturas.value = null
    if (!puede('facturas.ver') || !actual.aplicaciones.length) {
        return
    }
    const ids = [...new Set(actual.aplicaciones.map(a => a.factura_id))]
    const leidas = await Promise.all(ids.map(id => useFacturas().ver(id)))
    const nuevas: Record<number, string> = {}
    const estados: Record<number, Schema<'Factura'>['estado']> = {}
    const saldos: Record<number, Decimal> = {}
    for (const leida of leidas) {
        if (!leida.ok) {
            continue
        }
        const periodo = leida.data.periodo ? etiquetaPeriodo(leida.data.periodo) : ''
        nuevas[leida.data.id] = [periodo ? `${periodo.charAt(0).toUpperCase()}${periodo.slice(1)}` : null, numeroFactura(leida.data)].filter(Boolean).join(' · ')
        estados[leida.data.id] = leida.data.estado
        if (['emitida', 'parcial', 'vencida'].includes(leida.data.estado)) {
            saldos[leida.data.id] = saldoFactura(leida.data)
        }
    }
    etiquetas.value = nuevas
    estadosFactura.value = estados
    if (actual.estado === 'registrado' && leidas.every(r => r.ok)) {
        saldosFacturas.value = saldos
    }
}

async function cargarAsientos(actual: Pago) {
    if (!puede('libro.ver')) {
        return
    }
    cargandoAsientos.value = true
    const resultado = await useLibro().asientosDe('pago', actual.id, sumarDiasFecha(fechaGuatemala(actual.created_at), -1))
    cargandoAsientos.value = false
    asientos.value = resultado.ok ? resultado.data : []
    problemaAsientos.value = resultado.ok ? null : resultado.problema
}

async function cargarHistorial() {
    cargandoHistorial.value = true
    const resultado = await usePagos().historial(pagoId.value)
    cargandoHistorial.value = false
    historial.value = resultado.ok ? resultado.data.data : []
    problemaHistorial.value = resultado.ok ? null : resultado.problema
}

function reintentarAsientos() {
    if (pago.value) {
        void cargarAsientos(pago.value)
    }
}

async function cargar(silencioso = false) {
    if (!silencioso) {
        cargando.value = true
    }
    problema.value = null
    const resultado = await usePagos().ver(pagoId.value)
    cargando.value = false
    if (!resultado.ok) {
        pago.value = null
        problema.value = resultado.problema
        return
    }
    pago.value = resultado.data
    void cargarAsientos(resultado.data)
    void cargarProveedores(resultado.data)
    void cargarFacturas(resultado.data)
    void cargarHistorial()
}

function cerrarDiferencia(motivo: string, clave: string) {
    return usePagos().cerrarDiferencia(pagoId.value, motivo, clave)
}

function alCerrarDiferencia(resultado: DiferenciaCerrada) {
    diferenciaCerrada.value = resultado
    toast.add(avisoCombinado({
        gravedad: 'exito',
        titulo: 'Diferencia cerrada',
        descripcion: `${formatearQuetzales(resultado.monto)} como gasto en ${resultado.diferencias.length} ${resultado.diferencias.length === 1 ? 'factura' : 'facturas'} (tope ${formatearQuetzales(resultado.tope)})`,
        icono: 'i-lucide-scissors',
    }))
    void cargar(true)
}

function alHecho(nombre: AccionModalPago, cambiado: Pago | null) {
    if (nombre === 'anular' && cambiado) {
        evaluados.value = (cambiado.servicios ?? []).filter(s => s.cambiado)
    }
    void cargar(true)
}

watch(pagoId, () => void cargar())
onMounted(() => void cargar())

/** Pestañas dentro de la tarjeta del pago (Resumen, Contabilidad, Historial). */
const pestana = ref<'resumen' | 'contabilidad' | 'historial'>('resumen')
const itemsPestanas = computed<PestanaItem[]>(() => [
    { label: 'Resumen', value: 'resumen', icon: 'i-lucide-list' },
    ...(puede('libro.ver') ? [{ label: 'Contabilidad', value: 'contabilidad', icon: 'i-lucide-book-open' }] : []),
    { label: 'Historial', value: 'historial', icon: 'i-lucide-history', ...(historial.value.length ? { contador: historial.value.length } : {}) },
])

function abrir(nombre: AccionModalPago) {
    accion.value = nombre
}

function abrirDiferencia() {
    diferenciaAbierta.value = true
}

/** «Más»: lo que el rol puede y el estado permite (lo apagado lleva su motivo). */
const itemsMas = computed<DropdownMenuItem[][]>(() => {
    const actual = pago.value
    if (!actual) {
        return []
    }
    const acciones = actual.acciones ?? []
    const motivoAnulado = actual.estado === 'anulado' ? 'El pago está anulado' : undefined
    const principales: DropdownMenuItem[] = []
    const certificar = accionDePago(acciones, 'certificar') ?? accionDePago(acciones, 'reintentar_sat')
    if (certificar) {
        principales.push({ label: certificar.accion === 'reintentar_sat' ? 'Reintentar en la SAT' : 'Certificar ahora', icon: 'i-lucide-shield-check', disabled: !certificar.permitida, description: certificar.motivo?.texto, onSelect: () => abrir('certificar') })
    }
    if (!actual.comprobante && !actual.comprobante_id && aceptaComprobante(actual.metodo) && puede('pagos.adjuntar_comprobante')) {
        principales.push({ label: 'Adjuntar comprobante', icon: 'i-lucide-paperclip', disabled: Boolean(motivoAnulado), description: motivoAnulado, onSelect: () => abrir('adjuntar') })
    }
    const cuenta: DropdownMenuItem[] = []
    const alCliente = enlace(`/clientes/${actual.cliente_id}?tab=cuenta`)
    if (alCliente) {
        cuenta.push({ label: 'Ir al cliente', icon: 'i-lucide-user', to: alCliente })
    }
    if (puede('pagos.registrar')) {
        cuenta.push({ label: 'Cobrar otra vez', icon: ICONOS.cobrar, to: `/cobro?cliente=${actual.cliente_id}` })
    }
    const cuidado: DropdownMenuItem[] = []
    if (puedeCerrarDiferencia.value) {
        cuidado.push({ label: 'Cerrar diferencia', icon: 'i-lucide-scissors', description: pendienteFacturas.value ? `Quedan ${formatearQuetzales(pendienteFacturas.value)}` : undefined, onSelect: abrirDiferencia })
    }
    const mover = accionDePago(acciones, 'mover_a_favor') ?? accionDePago(acciones, 'mover_a_factura')
    if (mover || puede('pagos.desaplicar') || puede('pagos.reasignar')) {
        const apagado = mover ? !mover.permitida : !puedeMover.value
        cuidado.push({ label: 'Mover a otra factura o a saldo a favor', icon: 'i-lucide-arrow-right-left', color: 'error', disabled: apagado || !actual.aplicaciones.length, description: mover?.motivo?.texto ?? motivoAnulado, to: apagado ? undefined : `/pagos/${actual.id}/mover?factura=${actual.aplicaciones[0]?.factura_id ?? ''}` })
    }
    const anular = accionDePago(acciones, 'anular')
    if (anular || puede('pagos.anular')) {
        cuidado.push({ label: 'Anular pago', icon: ICONOS.anular, color: 'error', disabled: anular ? !anular.permitida : Boolean(motivoAnulado), description: anular?.motivo?.texto ?? motivoAnulado, onSelect: () => abrir('anular') })
    }
    return [principales, cuenta, cuidado].filter(grupo => grupo.length)
})

const iconosHistorial: Record<string, string> = {
    'pagos.registrar': ICONOS.cobrar,
    'pagos.anular': ICONOS.anular,
    'pagos.reimprimir_recibo': ICONOS.imprimir,
    'pagos.adjuntar_comprobante': 'i-lucide-paperclip',
    'pagos.reemplazar_comprobante': 'i-lucide-refresh-cw',
    'pagos.cerrar_diferencia': 'i-lucide-scissors',
    'pagos.desaplicar': 'i-lucide-arrow-right-left',
    'pagos.reasignar': 'i-lucide-arrow-right-left',
}

function lineaHistorial(entrada: EntradaHistorialPago): string {
    return [
        entrada.actor.nombre ?? (entrada.actor.tipo === 'sistema' ? 'Sistema' : 'Alguien'),
        entrada.caja ? `${entrada.caja.nombre}${entrada.turno_id ? `, turno #${entrada.turno_id}` : ''}` : null,
        entrada.detalle.motivo ? `«${entrada.detalle.motivo}»` : null,
    ].filter(Boolean).join(' · ')
}
</script>

<template>
    <PanelPagina
        id="pago"
        :titulo="pago ? identidadPago(pago) : `Pago #${route.params.id}`"
        icono="i-lucide-banknote"
        encabezado-propio
    >
        <div
            v-if="cargando && !pago"
            class="flex flex-col gap-4"
        >
            <USkeleton class="h-24 w-full rounded-isla" />
            <USkeleton class="h-64 w-full rounded-isla" />
        </div>

        <UEmpty
            v-else-if="problema?.status === 404"
            icon="i-lucide-file-x"
            title="Pago no encontrado"
            :description="`No existe un pago con id ${route.params.id}.`"
            :actions="[{ label: 'Volver a pagos', to: '/pagos', icon: 'i-lucide-arrow-left', color: 'neutral', variant: 'subtle' }]"
        />

        <ProblemaAlerta
            v-else-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />

        <div
            v-else-if="pago"
            class="flex min-h-0 flex-col gap-4"
        >
            <!-- Franja: identidad, contadores, una acción principal y «Más». -->
            <section
                class="surface-card @container flex flex-wrap items-center gap-x-4 gap-y-3 rounded-isla p-4 sm:px-5"
                :aria-label="`Pago ${identidadPago(pago)}`"
                data-prueba="franja-pago"
            >
                <div class="flex min-w-0 flex-[1_1_16rem] items-center gap-3">
                    <span
                        class="pastilla-icono size-14 shrink-0 bg-success/10 text-success"
                        aria-hidden="true"
                    >
                        <UIcon
                            :name="ICONOS_METODO[pago.metodo]"
                            class="size-6"
                        />
                    </span>
                    <div class="flex min-w-0 flex-col gap-0.5">
                        <div class="flex min-w-0 flex-wrap items-center gap-2">
                            <h1
                                class="truncate text-xl font-bold tracking-[-0.02em] sm:text-2xl"
                                :class="pago.estado === 'anulado' ? 'text-muted' : 'text-highlighted'"
                            >
                                {{ identidadPago(pago) }} · <span :class="pago.estado === 'anulado' ? 'line-through' : ''">{{ formatearQuetzales(pago.monto) }}</span>
                            </h1>
                            <EstadoPagoBadge :estado="pago.estado" />
                            <UBadge
                                v-if="esPagoHistorico(pago)"
                                label="Importado"
                                icon="i-lucide-import"
                                color="neutral"
                                variant="outline"
                                data-prueba="pago-historico"
                            />
                        </div>
                        <p class="truncate text-sm text-muted">
                            <ULink
                                v-if="enlace(`/clientes/${pago.cliente_id}?tab=cuenta`)"
                                :to="enlace(`/clientes/${pago.cliente_id}?tab=cuenta`)"
                                class="text-default hover:text-primary"
                            >{{ pago.cliente_nombre ?? `Cliente #${pago.cliente_id}` }}</ULink>
                            <span v-else>{{ pago.cliente_nombre ?? `Cliente #${pago.cliente_id}` }}</span>
                            · {{ formatearFechaHora(pago.created_at) }} · {{ cajaOCajero(pago).linea }}<template v-if="pago.cajero_nombre">
                                · {{ pago.cajero_nombre }}
                            </template>
                        </p>
                    </div>
                </div>
                <dl
                    class="grid grid-cols-4 divide-x divide-(--ax-borde) rounded-2xl border border-(--ax-borde) text-sm max-sm:w-full"
                    aria-label="Contadores del pago"
                >
                    <div class="flex flex-col px-3 py-1.5">
                        <dt class="text-xs text-muted">
                            Facturas
                        </dt>
                        <dd class="font-bold text-highlighted tabular-nums">
                            {{ facturas.length }}
                        </dd>
                    </div>
                    <div class="flex flex-col px-3 py-1.5">
                        <dt class="text-xs text-muted">
                            Saldo a favor
                        </dt>
                        <dd class="font-bold text-highlighted tabular-nums">
                            {{ formatearQuetzales(saldoFavor ?? '0') }}
                        </dd>
                    </div>
                    <div class="flex flex-col px-3 py-1.5">
                        <dt class="text-xs text-muted">
                            Comprobante
                        </dt>
                        <dd class="font-bold text-highlighted tabular-nums">
                            {{ pago.tiene_comprobante ? 1 : 0 }}
                        </dd>
                    </div>
                    <div class="flex flex-col px-3 py-1.5">
                        <dt class="text-xs text-muted">
                            SAT
                        </dt>
                        <dd
                            class="font-bold tabular-nums"
                            :class="sat?.color === 'warning' ? 'text-warning' : sat?.color === 'error' ? 'text-error' : sat?.color === 'success' ? 'text-success' : 'text-highlighted'"
                        >
                            {{ pago.sat && pago.sat.facturas ? `${pago.sat.certificadas} de ${pago.sat.facturas}` : (sat?.etiqueta ?? '—') }}
                        </dd>
                    </div>
                </dl>
                <div
                    v-if="!telefono"
                    class="flex shrink-0 items-center gap-2"
                >
                    <UButton
                        label="Reimprimir recibo"
                        :icon="ICONOS.imprimir"
                        size="lg"
                        class="glow-brand rounded-full px-5"
                        :loading="reimprimiendo"
                        data-prueba="reimprimir-recibo"
                        @click="reimprimir(pago)"
                    />
                    <UDropdownMenu
                        v-if="itemsMas.length"
                        :items="itemsMas"
                        :content="{ align: 'end' }"
                    >
                        <UButton
                            label="Más"
                            icon="i-lucide-ellipsis"
                            color="neutral"
                            variant="outline"
                            size="lg"
                            class="rounded-full"
                            aria-label="Más acciones del pago"
                            data-prueba="mas-pago"
                        />
                    </UDropdownMenu>
                </div>
            </section>

            <UAlert
                v-if="diferenciaCerrada"
                color="success"
                variant="subtle"
                icon="i-lucide-scissors"
                :title="`Diferencia de ${formatearQuetzales(diferenciaCerrada.monto)} cerrada`"
                data-prueba="resultado-diferencia"
            >
                <template #description>
                    <ul class="flex flex-col gap-0.5">
                        <li
                            v-for="diferencia in diferenciaCerrada.diferencias"
                            :key="diferencia.diferencia_id"
                            data-prueba="diferencia-cerrada"
                        >
                            <ULink
                                v-if="puede('facturas.ver')"
                                :to="enlace(`/facturas/${diferencia.factura_id}`)"
                                class="underline"
                            >Factura #{{ diferencia.factura_id }}</ULink>
                            <span v-else>Factura #{{ diferencia.factura_id }}</span>:
                            {{ formatearQuetzales(diferencia.monto) }} a gasto (5.3.05 Diferencias de cobro) · asiento #{{ diferencia.asiento_id }}
                        </li>
                    </ul>
                </template>
            </UAlert>

            <UAlert
                v-if="pago.estado === 'anulado'"
                color="neutral"
                variant="subtle"
                icon="i-lucide-ban"
                title="Pago anulado"
                :description="[pago.anulado_en ? formatearFechaHora(pago.anulado_en) : null, pago.motivo_anulacion].filter(Boolean).join(' · ') || undefined"
                data-prueba="pago-anulado"
            />

            <UAlert
                v-for="servicio in evaluados"
                :key="servicio.servicio_id"
                color="warning"
                variant="subtle"
                :icon="ESTADOS_SERVICIO[servicio.estado].icono"
                :title="`Servicio ${servicio.servicio_id}: ${ESTADOS_SERVICIO[servicio.de].etiqueta} → ${ESTADOS_SERVICIO[servicio.estado].etiqueta}`"
                :description="servicio.motivo"
            />

            <div class="surface-card flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-isla p-3 sm:p-4">
                <Pestanas
                    v-model="pestana"
                    :items="itemsPestanas"
                    etiqueta="Secciones del pago"
                />

                <div
                    v-if="pestana === 'resumen'"
                    class="grid gap-4 lg:grid-cols-2"
                >
                    <div class="flex min-w-0 flex-col gap-4">
                        <section
                            class="flex flex-col gap-2 rounded-2xl border border-(--ax-borde) p-4"
                            aria-labelledby="titulo-datos-pago"
                        >
                            <h3
                                id="titulo-datos-pago"
                                class="flex items-center gap-2 text-sm font-semibold text-highlighted"
                            >
                                <UIcon
                                    name="i-lucide-banknote"
                                    class="size-4"
                                />
                                Datos del pago
                            </h3>
                            <dl class="flex flex-col divide-y divide-(--ax-borde) text-sm">
                                <div class="flex justify-between gap-3 py-2">
                                    <dt class="text-muted">
                                        Monto
                                    </dt>
                                    <dd class="font-semibold tabular-nums">
                                        {{ formatearQuetzales(pago.monto) }}
                                    </dd>
                                </div>
                                <div
                                    v-if="new Decimal(pago.comision).gt(0)"
                                    class="flex justify-between gap-3 py-2"
                                >
                                    <dt class="text-muted">
                                        Comisión
                                    </dt>
                                    <dd class="tabular-nums">
                                        {{ formatearQuetzales(pago.comision) }}
                                    </dd>
                                </div>
                                <div class="flex justify-between gap-3 py-2">
                                    <dt class="text-muted">
                                        Método
                                    </dt>
                                    <dd class="text-end">
                                        {{ [ETIQUETAS_METODO[pago.metodo], pago.banco_origen_nombre, referenciaPago(pago)].filter(Boolean).join(' · ') }}
                                    </dd>
                                </div>
                                <div
                                    v-if="pago.cuenta_bancaria_nombre"
                                    class="flex justify-between gap-3 py-2"
                                >
                                    <dt class="text-muted">
                                        Cuenta de destino
                                    </dt>
                                    <dd class="text-end">
                                        {{ pago.cuenta_bancaria_nombre }}
                                    </dd>
                                </div>
                                <div class="flex justify-between gap-3 py-2">
                                    <dt class="text-muted">
                                        {{ pago.caja_id ? 'Caja' : 'Origen' }}
                                    </dt>
                                    <dd class="text-end">
                                        {{ [cajaOCajero(pago).linea, pago.turno_id ? `turno #${pago.turno_id}` : null].filter(Boolean).join(' · ') }}
                                    </dd>
                                </div>
                                <div class="flex justify-between gap-3 py-2">
                                    <dt class="text-muted">
                                        Cobró
                                    </dt>
                                    <dd class="text-end">
                                        {{ pago.cajero_nombre ?? 'Sistema' }}
                                    </dd>
                                </div>
                                <div
                                    v-if="pago.proveedor_cobro_id"
                                    class="flex justify-between gap-3 py-2"
                                    data-prueba="pago-proveedor"
                                >
                                    <dt class="text-muted">
                                        Proveedor de cobro
                                    </dt>
                                    <dd class="text-end">
                                        <ULink
                                            :to="enlace('/configuracion/proveedores-cobro')"
                                            class="hover:text-primary"
                                        >
                                            {{ nombreProveedor }}
                                        </ULink>
                                    </dd>
                                </div>
                                <div
                                    v-if="pago.proveedor_cobro_id"
                                    class="flex justify-between gap-3 py-2"
                                    data-prueba="pago-liquidacion"
                                >
                                    <dt class="text-muted">
                                        Liquidación
                                    </dt>
                                    <dd class="text-end">
                                        <ULink
                                            v-if="pago.liquidacion_id"
                                            :to="enlace(`/cobros/liquidaciones/${pago.liquidacion_id}`)"
                                            class="hover:text-primary"
                                        >
                                            Liquidación #{{ pago.liquidacion_id }}
                                        </ULink>
                                        <UBadge
                                            v-else
                                            label="Por liquidar"
                                            icon="i-lucide-hourglass"
                                            color="warning"
                                            variant="subtle"
                                            size="sm"
                                        />
                                    </dd>
                                </div>
                                <div
                                    v-if="esPagoHistorico(pago) && (pago.origen || pago.id_externo)"
                                    class="flex justify-between gap-3 py-2"
                                >
                                    <dt class="text-muted">
                                        Sistema de origen
                                    </dt>
                                    <dd class="font-mono text-end text-xs">
                                        {{ [pago.origen, pago.id_externo].filter(Boolean).join(' · ') }}
                                    </dd>
                                </div>
                                <div class="flex justify-between gap-3 py-2">
                                    <dt class="text-muted">
                                        Nota
                                    </dt>
                                    <dd class="text-end">
                                        {{ pago.nota ?? '—' }}
                                    </dd>
                                </div>
                            </dl>
                            <p
                                v-if="esPagoHistorico(pago)"
                                class="text-xs text-dimmed"
                            >
                                Pago histórico de otro sistema, con su fecha original: no pasó por caja ni bancos.
                            </p>
                        </section>

                        <section
                            class="flex flex-col gap-2 rounded-2xl border border-(--ax-borde) p-4"
                            aria-labelledby="titulo-facturas-ficha"
                        >
                            <header class="flex items-center justify-between gap-2">
                                <h3
                                    id="titulo-facturas-ficha"
                                    class="flex items-center gap-2 text-sm font-semibold text-highlighted"
                                >
                                    <UIcon
                                        name="i-lucide-receipt-text"
                                        class="size-4"
                                    />
                                    Facturas que cubre
                                </h3>
                            </header>
                            <ul class="flex flex-col divide-y divide-(--ax-borde) text-sm">
                                <li
                                    v-for="aplicacion in facturas"
                                    :key="aplicacion.factura_id"
                                    class="flex items-center justify-between gap-3 py-2"
                                >
                                    <ULink
                                        v-if="puede('facturas.ver')"
                                        :to="`/facturas/${aplicacion.factura_id}`"
                                        class="min-w-0 truncate font-semibold text-highlighted hover:text-primary"
                                    >{{ etiquetas[aplicacion.factura_id] ?? `Factura #${aplicacion.factura_id}` }}</ULink>
                                    <span
                                        v-else
                                        class="min-w-0 truncate font-semibold"
                                    >Factura #{{ aplicacion.factura_id }}</span>
                                    <span class="flex shrink-0 items-center gap-2">
                                        <span class="font-semibold tabular-nums">{{ formatearQuetzales(aplicacion.monto) }}</span>
                                        <EstadoFacturaBadge
                                            v-if="estadosFactura[aplicacion.factura_id]"
                                            :estado="estadosFactura[aplicacion.factura_id]!"
                                            size="sm"
                                        />
                                        <UButton
                                            v-if="puedeMover && new Decimal(aplicacion.monto).gt(0)"
                                            :to="`/pagos/${pagoId}/mover?factura=${aplicacion.factura_id}`"
                                            label="Mover"
                                            icon="i-lucide-arrow-right-left"
                                            color="primary"
                                            variant="link"
                                            size="sm"
                                            :data-prueba="`mover-aplicacion-${aplicacion.factura_id}`"
                                        />
                                    </span>
                                </li>
                                <li
                                    v-if="!facturas.length"
                                    class="py-2 text-muted"
                                >
                                    No se aplicó a facturas: todo quedó como saldo a favor del cliente.
                                </li>
                                <li class="flex items-center justify-between gap-3 py-2 font-semibold">
                                    <span>Saldo a favor que dejó</span>
                                    <span class="tabular-nums">{{ formatearQuetzales(saldoFavor ?? '0') }}</span>
                                </li>
                                <li
                                    v-if="pendienteFacturas && pendienteFacturas.gt(0)"
                                    class="flex items-center justify-between gap-3 py-2 text-muted"
                                    data-prueba="pago-saldo-facturas"
                                >
                                    <span>Saldo pendiente en sus facturas</span>
                                    <span class="tabular-nums">{{ formatearQuetzales(pendienteFacturas) }}</span>
                                </li>
                            </ul>
                        </section>
                    </div>
                    <div class="flex min-w-0 flex-col gap-4">
                        <PagoComprobanteSeccion
                            :pago="pago"
                            @cambiado="cargar(true)"
                        />
                        <PagoFelSeccion
                            :pago="pago"
                            :etiquetas="etiquetas"
                            @recargar="cargar(true)"
                        />
                    </div>
                </div>

                <section
                    v-else-if="pestana === 'contabilidad' && puede('libro.ver')"
                    class="flex flex-col gap-2"
                >
                    <h3 class="sr-only">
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
                        No se encontró el asiento de este pago en el libro diario.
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

                <section
                    v-else-if="pestana === 'historial'"
                    class="flex flex-col"
                    data-prueba="historial-pago"
                >
                    <h3 class="sr-only">
                        Historial del pago
                    </h3>
                    <ProblemaAlerta
                        v-if="problemaHistorial"
                        :problema="problemaHistorial"
                        :reintentar="cargarHistorial"
                        :reintentando="cargandoHistorial"
                    />
                    <USkeleton
                        v-else-if="cargandoHistorial && !historial.length"
                        class="h-40 w-full"
                    />
                    <ul
                        v-else
                        class="flex flex-col divide-y divide-(--ax-borde)"
                    >
                        <li
                            v-for="(entrada, indice) in historial"
                            :key="`${entrada.accion}-${entrada.en}-${indice}`"
                            class="flex items-start gap-3 py-3"
                        >
                            <span
                                class="pastilla-icono size-9 shrink-0 bg-primary/10 text-primary"
                                aria-hidden="true"
                            >
                                <UIcon
                                    :name="iconosHistorial[entrada.accion] ?? 'i-lucide-circle-dot'"
                                    class="size-4"
                                />
                            </span>
                            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span class="text-sm font-semibold text-highlighted">{{ entrada.titulo }}<template v-if="entrada.detalle.monto && entrada.accion !== 'pagos.registrar'">
                                    · {{ formatearQuetzales(entrada.detalle.monto) }}
                                </template></span>
                                <span class="text-xs text-muted">{{ lineaHistorial(entrada) }}</span>
                                <details
                                    v-if="entrada.tecnico.canal || entrada.tecnico.request_id"
                                    class="text-xs text-muted"
                                >
                                    <summary class="cursor-pointer">
                                        Detalle técnico (canal y solicitud)
                                    </summary>
                                    <span class="font-mono">{{ [entrada.tecnico.canal, entrada.tecnico.request_id].filter(Boolean).join(' · ') }}</span>
                                </details>
                            </div>
                            <span class="shrink-0 text-xs text-muted">{{ formatearFechaHora(entrada.en) }}</span>
                        </li>
                        <li
                            v-if="!historial.length"
                            class="py-3 text-sm text-muted"
                        >
                            Sin movimientos registrados.
                        </li>
                    </ul>
                </section>
            </div>

            <!-- Teléfono: «Reimprimir recibo» fijo abajo y «Más». -->
            <div
                v-if="telefono"
                class="sticky bottom-0 z-10 flex items-center gap-2 bg-(--ax-fondo)/90 py-2 backdrop-blur"
            >
                <UButton
                    label="Reimprimir recibo"
                    :icon="ICONOS.imprimir"
                    size="lg"
                    block
                    class="flex-1 rounded-full"
                    :loading="reimprimiendo"
                    @click="reimprimir(pago)"
                />
                <UDropdownMenu
                    v-if="itemsMas.length"
                    :items="itemsMas"
                    :content="{ align: 'end' }"
                >
                    <UButton
                        icon="i-lucide-ellipsis"
                        color="neutral"
                        variant="outline"
                        size="lg"
                        class="rounded-full"
                        aria-label="Más acciones del pago"
                        data-prueba="mas-pago"
                    />
                </UDropdownMenu>
            </div>

            <AccionMotivoModal
                v-model:open="diferenciaAbierta"
                titulo="Cerrar diferencia"
                :descripcion="`${identidadPago(pago)} · ${pendienteFacturas ? `saldo ${formatearQuetzales(pendienteFacturas)} en sus facturas` : (pago.cliente_nombre ?? '')}`"
                efecto="Cierra como gasto (5.3.05 Diferencias de cobro) el saldo pequeño que dejó este pago en cada factura, hasta el tope de la empresa. No toca el IVA ni el DTE; las facturas quedan pagadas. Si el saldo supera el tope, la API no lo cierra. Anular el pago revierte la diferencia."
                confirmar="Cerrar diferencia"
                icono="i-lucide-scissors"
                color="warning"
                placeholder="Ej.: el cliente pagó Q 0.33 de menos por redondeo"
                :ejecutar="cerrarDiferencia"
                @hecho="alCerrarDiferencia"
            />
            <PagoAccionesModales
                v-model:accion="accion"
                :pago="pago"
                @hecho="alHecho"
            />
        </div>
    </PanelPagina>
</template>
