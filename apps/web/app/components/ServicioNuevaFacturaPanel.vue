<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import Decimal from 'decimal.js'

/**
 * «Nueva factura» del servicio (tablero PlanServicioAcciones, aprobado por el PM el 30 nov 2026):
 * la **mensualidad** del servicio, igual que la del cobro automático, que nunca se duplica. Lee
 * `GET /servicios/:id/periodos-facturables` y muestra la última emitida, la que toca y los meses
 * siguientes para adelantar; el total, el vencimiento y el saldo a favor que se aplica solo. El
 * botón dice el mes y el total («Emitir diciembre · Q 325.00») y llama
 * `POST /servicios/:id/facturas-periodo` (`facturas.emitir_periodos`). «Otro cargo» (el cargo
 * suelto) queda en el pie; los meses anteriores o con otro monto, en la pantalla completa.
 */
const props = defineProps<{
    servicio: Servicio
    /** El usuario puede emitir un cargo suelto (`facturas.emitir_cargo_unico`). */
    conOtroCargo?: boolean
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
    hecho: [resultado: FacturasPeriodoEmitidas]
    otroCargo: []
}>()

const { enlace } = usePermisos()
const datos = shallowRef<PeriodosFacturables | null>(null)
const cargando = ref(false)
const problema = ref<Problem | null>(null)
const elegidos = ref<string[]>([])
const enviando = ref(false)
const problemaEnvio = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

/** Lo que se ve: la última ya emitida, las que tocan y hasta 3 meses para adelantar. */
const visibles = computed(() => {
    const periodos = datos.value?.periodos ?? []
    const emitidas = periodos.filter(p => p.estado === 'emitida' || p.estado === 'bonificada')
    return [
        ...emitidas.slice(-1),
        ...periodos.filter(p => p.estado === 'pendiente'),
        ...periodos.filter(p => p.estado === 'futuro').slice(0, 3),
    ]
})
const emitibles = computed(() => visibles.value.filter(p => (p.estado === 'pendiente' || p.estado === 'futuro') && p.monto !== null))

async function cargar() {
    cargando.value = true
    problema.value = null
    const resultado = await useFacturasPeriodo().periodos(props.servicio.id)
    cargando.value = false
    datos.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
    // La que toca, marcada; si no hay ninguna pendiente, nada (adelantar es una decisión).
    elegidos.value = emitibles.value.filter(p => p.estado === 'pendiente').map(p => p.periodo)
}

watch(abierto, (valor) => {
    if (valor) {
        datos.value = null
        problemaEnvio.value = null
        clave = nuevaClaveIdempotencia()
        void cargar()
    }
}, { immediate: true })

/** Se emiten en orden: marcar un mes marca los anteriores; desmarcarlo, los siguientes. */
function alternar(periodo: string, marcar: boolean) {
    const orden = emitibles.value.map(p => p.periodo)
    const indice = orden.indexOf(periodo)
    elegidos.value = marcar ? orden.slice(0, indice + 1) : orden.slice(0, indice)
}

const seleccion = computed(() => emitibles.value.filter(p => elegidos.value.includes(p.periodo)))
const total = computed(() => seleccion.value.reduce((s, p) => s.plus(p.monto ?? '0'), new Decimal(0)))
const cubre = computed(() => seleccion.value.reduce((s, p) => s.plus(p.pagado ?? '0'), new Decimal(0)))
const porCobrar = computed(() => Decimal.max(total.value.minus(cubre.value), 0))
const saldoAFavor = computed(() => new Decimal(datos.value?.saldo_a_favor ?? '0'))

const textoBoton = computed(() => {
    if (!seleccion.value.length) {
        return 'Elige un mes'
    }
    const primero = seleccion.value[0]!
    const nombre = seleccion.value.length === 1 ? etiquetaPeriodo(primero.periodo).split(' ')[0] : `${seleccion.value.length} meses`
    return `Emitir ${nombre} · ${formatearQuetzales(total.value)}`
})

function etiquetaEstado(periodo: PeriodoFacturable): { etiqueta: string, color: 'success' | 'warning' | 'info' | 'neutral', icono: string } {
    switch (periodo.estado) {
        case 'emitida':
            return { etiqueta: 'Ya emitida', color: 'neutral', icono: 'i-lucide-check' }
        case 'bonificada':
            return { etiqueta: 'Bonificada', color: 'neutral', icono: 'i-lucide-hand-heart' }
        case 'pendiente':
            return { etiqueta: 'Pendiente', color: 'warning', icono: 'i-lucide-clock' }
        default:
            return { etiqueta: 'Futuro', color: 'info', icono: 'i-lucide-calendar' }
    }
}

function detalle(periodo: PeriodoFacturable): string {
    if (periodo.estado === 'emitida') {
        return periodo.factura_id ? `Emitida · factura #${periodo.factura_id}` : 'Emitida'
    }
    if (periodo.estado === 'bonificada') {
        return 'Quedó en cero'
    }
    const vence = `vence ${formatearFechaCorta(periodo.vence_en)}`
    if (periodo.error) {
        return periodo.error
    }
    return periodo.estado === 'pendiente' ? `La que toca · ${vence}` : `Adelantado · ${vence}`
}

async function emitir() {
    if (!seleccion.value.length) {
        return
    }
    enviando.value = true
    problemaEnvio.value = null
    const resultado = await useFacturasPeriodo().emitir(props.servicio.id, { periodos: seleccion.value.map(p => p.periodo) }, clave)
    enviando.value = false
    if (!resultado.ok) {
        problemaEnvio.value = resultado.problema
        return
    }
    emit('hecho', resultado.data)
    abierto.value = false
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[40rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]', footer: 'flex-wrap justify-between gap-2' }"
        data-prueba="nueva-factura-mensualidad"
    >
        <template #title>
            <ModalTitulo
                :texto="`Nueva factura · ${etiquetaServicio(servicio)}`"
                icono="i-lucide-receipt"
            />
        </template>
        <template #description>
            Mensualidad del servicio · {{ nombreCliente(servicio) }}
        </template>

        <template #body>
            <div class="flex flex-col gap-4">
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                    :reintentar="cargar"
                    :reintentando="cargando"
                />
                <USkeleton
                    v-else-if="cargando || !datos"
                    class="h-80 w-full"
                />
                <UAlert
                    v-else-if="!datos.emitible"
                    color="neutral"
                    variant="subtle"
                    icon="i-lucide-info"
                    title="Este servicio no se factura ahora"
                    :description="datos.motivo === 'servicio_pendiente_instalacion' ? 'Está pendiente de instalación: se factura desde que se activa.' : datos.motivo === 'sin_plantilla' ? 'No tiene plantilla de facturación asignada.' : 'Está retirado.'"
                />
                <template v-else>
                    <UAlert
                        color="info"
                        variant="subtle"
                        icon="i-lucide-info"
                        description="Es la mensualidad del servicio: sale igual que la del cobro automático (plan, adicionales y descuentos) y no se duplica nunca."
                    />
                    <UFormField label="¿Qué mes?">
                        <ul
                            class="flex flex-col divide-y divide-(--ax-borde) rounded-xl ring-1 ring-(--ax-borde)"
                            data-prueba="periodos-mensualidad"
                        >
                            <li
                                v-for="periodo in visibles"
                                :key="periodo.periodo"
                                class="flex items-center gap-3 px-3 py-2.5"
                                :class="periodo.estado === 'emitida' || periodo.estado === 'bonificada' ? 'opacity-70' : ''"
                                :data-periodo="periodo.periodo"
                            >
                                <UCheckbox
                                    :model-value="periodo.estado === 'emitida' || periodo.estado === 'bonificada' ? false : elegidos.includes(periodo.periodo)"
                                    :disabled="!emitibles.includes(periodo)"
                                    :aria-label="`Emitir ${etiquetaMes(periodo.periodo)}`"
                                    @update:model-value="valor => alternar(periodo.periodo, valor === true)"
                                />
                                <div class="flex min-w-0 flex-1 flex-col">
                                    <span class="font-semibold text-highlighted">{{ etiquetaMes(periodo.periodo) }}</span>
                                    <span
                                        class="text-xs"
                                        :class="periodo.error ? 'text-error' : 'text-muted'"
                                    >{{ detalle(periodo) }}</span>
                                </div>
                                <UBadge
                                    :label="etiquetaEstado(periodo).etiqueta"
                                    :icon="etiquetaEstado(periodo).icono"
                                    :color="etiquetaEstado(periodo).color"
                                    variant="subtle"
                                    size="sm"
                                    class="max-sm:hidden"
                                />
                                <span class="w-24 text-end font-semibold tabular-nums">{{ periodo.monto ? formatearQuetzales(periodo.monto) : '—' }}</span>
                            </li>
                        </ul>
                    </UFormField>
                    <p class="text-xs text-muted">
                        Puedes marcar los siguientes para cobrar por adelantado.
                    </p>

                    <dl
                        v-if="seleccion.length"
                        class="flex flex-col divide-y divide-(--ax-borde) rounded-xl bg-(--ax-panel) px-4 text-sm"
                        data-prueba="resumen-mensualidad"
                    >
                        <div
                            v-for="periodo in seleccion"
                            :key="periodo.periodo"
                            class="flex justify-between gap-3 py-2"
                        >
                            <dt class="text-muted">
                                {{ nombrePlan(servicio) }} · {{ etiquetaMes(periodo.periodo).toLocaleLowerCase('es-GT') }}
                            </dt>
                            <dd class="tabular-nums">
                                {{ formatearQuetzales(periodo.monto) }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="font-semibold text-highlighted">
                                Total
                            </dt>
                            <dd class="text-lg font-bold tabular-nums text-highlighted">
                                {{ formatearQuetzales(total) }}
                            </dd>
                        </div>
                        <div class="flex justify-between gap-3 py-2">
                            <dt class="text-muted">
                                Vence
                            </dt>
                            <dd>{{ seleccion.map(p => formatearFechaCorta(p.vence_en)).join(' · ') }}</dd>
                        </div>
                    </dl>

                    <UAlert
                        v-if="saldoAFavor.gt(0) && seleccion.length"
                        color="success"
                        variant="subtle"
                        icon="i-lucide-circle-dollar-sign"
                        data-prueba="saldo-a-favor-mensualidad"
                    >
                        <template #description>
                            {{ nombreCliente(servicio) }} tiene <strong>{{ formatearQuetzales(saldoAFavor) }} a favor</strong>: se aplica solo a esta factura. Quedan por cobrar <strong>{{ formatearQuetzales(porCobrar) }}</strong>.
                        </template>
                    </UAlert>

                    <p class="text-sm text-muted">
                        ¿Meses antes de que se instalara, o con otro monto?
                        <ULink
                            :to="enlace(`/servicios/${servicio.id}/facturas-periodo`)"
                            class="font-semibold text-primary"
                        >Varios meses o adelantado</ULink>
                    </p>
                </template>
                <ProblemaAlerta
                    v-if="problemaEnvio"
                    :problema="problemaEnvio"
                />
            </div>
        </template>

        <template #footer>
            <UButton
                v-if="conOtroCargo"
                label="Otro cargo"
                icon="i-lucide-tag"
                color="neutral"
                variant="outline"
                data-prueba="otro-cargo"
                @click="abierto = false; emit('otroCargo')"
            />
            <span v-else />
            <div class="flex gap-2">
                <UButton
                    label="Cancelar"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="abierto = false"
                />
                <UButton
                    :label="textoBoton"
                    icon="i-lucide-check"
                    :loading="enviando"
                    :disabled="!seleccion.length || !datos?.emitible"
                    data-prueba="emitir-mensualidad"
                    @click="emitir"
                />
            </div>
        </template>
    </USlideover>
</template>
