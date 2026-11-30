<script setup lang="ts">
import type { Schema } from '@argosisp/contracts'

type Factura = Schema<'Factura'>

/**
 * Facturas pendientes con casilla para elegir cuáles paga (tablero NuevoCobro): mes, aviso y
 * vencimiento, estado y saldo. Las marcadas se aplican en el orden de la pantalla (`facturas[]`
 * de `POST /pagos`). Toda la fila marca o desmarca.
 * Caja sin factura (tablero B11CajaSinFactura): las que no se pueden cobrar en la caja elegida salen
 * apagadas con «No se puede cobrar aquí» y el porqué en rojo; un cargo que no se factura lleva su
 * chip «No se factura» y se cobra en cualquier caja.
 */
const props = withDefaults(defineProps<{
    facturas: Factura[]
    marcadas: number[]
    /** Nombre de cada servicio, para nombrar el servicio de cada factura (cuando no van agrupadas). */
    servicios?: Map<number, string>
    etiqueta?: string
    /** Las facturas ya van bajo el encabezado de su servicio: no se repite el nombre. */
    agrupadas?: boolean
    /** Por qué no se puede cobrar cada factura en la caja elegida (pago mixto, B11). */
    noCobrables?: Map<number, NoCobrable>
}>(), {
    noCobrables: () => new Map(),
    servicios: () => new Map(),
    etiqueta: 'Facturas pendientes',
    agrupadas: false,
})

const emit = defineEmits<{
    marcar: [facturaId: number, valor: boolean]
}>()

const hoy = hoyGuatemala()

function servicioDe(factura: Factura): string | null {
    if (props.agrupadas || factura.servicio_id === null) {
        return null
    }
    return props.servicios.get(factura.servicio_id) ?? `servicio ${factura.servicio_id}`
}

function titulo(factura: Factura): string {
    const periodo = etiquetaPeriodo(factura.periodo)
    return periodo.charAt(0).toUpperCase() + periodo.slice(1)
}

function vence(factura: Factura): string {
    return `${facturaVencida(factura, hoy) ? 'venció' : 'vence'} ${formatearFechaCorta(factura.vence_en)}`
}

function alternar(factura: Factura) {
    if (props.noCobrables.has(factura.id)) {
        return
    }
    emit('marcar', factura.id, !props.marcadas.includes(factura.id))
}
</script>

<template>
    <ul
        class="flex flex-col divide-y divide-(--ax-borde)"
        :aria-label="etiqueta"
    >
        <li
            v-for="factura in facturas"
            :key="factura.id"
            class="flex items-center gap-3 px-4 py-3 transition-colors"
            :class="noCobrables.has(factura.id) ? 'cursor-not-allowed bg-(--ax-panel)' : ['cursor-pointer hover:bg-(--ax-fila-hover)', marcadas.includes(factura.id) ? 'bg-primary/5' : '']"
            :data-factura="factura.id"
            :data-no-cobrable="noCobrables.get(factura.id)?.codigo"
            :data-clicable="noCobrables.has(factura.id) ? undefined : ''"
            @click="alternar(factura)"
        >
            <UCheckbox
                :model-value="marcadas.includes(factura.id)"
                :disabled="noCobrables.has(factura.id)"
                :aria-label="`Pagar ${titulo(factura).toLowerCase()} (aviso ${factura.id})`"
                size="lg"
                @click.stop
                @update:model-value="emit('marcar', factura.id, $event === true)"
            />
            <div
                class="flex min-w-0 flex-1 flex-col"
                :class="noCobrables.has(factura.id) ? 'opacity-70' : ''"
            >
                <span class="flex min-w-0 flex-wrap items-center gap-2">
                    <span
                        class="truncate text-[0.9375rem] font-semibold"
                        :class="noCobrables.has(factura.id) ? 'text-muted' : 'text-highlighted'"
                    >{{ titulo(factura) }}</span>
                    <UBadge
                        v-if="noCobrables.has(factura.id)"
                        label="No se puede cobrar aquí"
                        icon="i-lucide-lock"
                        color="error"
                        variant="subtle"
                        size="sm"
                        class="rounded-full"
                    />
                    <UBadge
                        v-else-if="factura.no_fiscal === 'cargo_no_facturable'"
                        label="No se factura"
                        icon="i-lucide-tag"
                        color="info"
                        variant="subtle"
                        size="sm"
                        class="rounded-full"
                    />
                </span>
                <span class="truncate text-xs text-muted">
                    A-{{ factura.id }} · {{ vence(factura) }}<template v-if="servicioDe(factura)"> · {{ servicioDe(factura) }}</template><template v-if="noCobrables.get(factura.id)?.codigo === 'abono_con_factura'"> · abonó {{ formatearQuetzales(factura.pagado) }}</template><template v-else-if="noCobrables.get(factura.id)?.codigo === 'certificada' && factura.fel_serie"> · certificada {{ numeroFactura(factura) }}</template>
                </span>
                <span
                    v-if="noCobrables.get(factura.id)"
                    class="mt-0.5 text-xs text-error"
                    data-prueba="porque-no-cobrable"
                >{{ noCobrables.get(factura.id)?.texto }}</span>
            </div>
            <UBadge
                :label="facturaVencida(factura, hoy) ? 'Vencida' : factura.estado === 'emitida' ? 'Por vencer' : ESTADOS_FACTURA[factura.estado].etiqueta"
                :icon="facturaVencida(factura, hoy) ? ESTADOS_FACTURA.vencida.icono : 'i-lucide-clock'"
                :color="facturaVencida(factura, hoy) ? 'error' : 'neutral'"
                variant="subtle"
                size="sm"
                class="shrink-0 rounded-full"
            />
            <span class="w-24 shrink-0 text-end text-[0.9375rem] font-bold tabular-nums text-highlighted">{{ formatearQuetzales(saldoFactura(factura)) }}</span>
        </li>
    </ul>
</template>
