<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import Decimal from 'decimal.js'

/**
 * «Pareja con retención» (B10, tablero `PlanContaConciliar`, panel «Coincide: el cliente retuvo
 * IVA»): la línea del banco es igual a lo que debe llegar de una factura de un cliente que retiene
 * (saldo − retención de IVA − retención de ISR). Muestra la cuenta y, con
 * `bancos.conciliar_con_retencion`, «Registrar el pago y conciliar»
 * (`POST /bancos/extractos/lineas/:id/conciliar-con-retencion`): el pago queda con su retención
 * «por recibir» y la factura pagada completa. «No es esta» vuelve a la lista de lo registrado.
 */
const props = defineProps<{
    linea: LineaExtracto
    parejas: ParejaConRetencion[]
}>()

const emit = defineEmits<{
    hecho: [resultado: ResultadoConciliarConRetencion]
    descartar: []
}>()

const { puede } = usePermisos()

const facturaElegida = ref<number>(props.parejas[0]?.factura_id ?? 0)
const pareja = computed(() => props.parejas.find(p => p.factura_id === facturaElegida.value) ?? props.parejas[0] ?? null)
const enviando = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()

watch(() => props.linea.id, () => {
    facturaElegida.value = props.parejas[0]?.factura_id ?? 0
    problema.value = null
    clave = nuevaClaveIdempotencia()
})
watch(facturaElegida, () => {
    clave = nuevaClaveIdempotencia()
})

const retieneIva = computed(() => Boolean(pareja.value && new Decimal(pareja.value.retencion_iva).gt(0)))
const retieneIsr = computed(() => Boolean(pareja.value && new Decimal(pareja.value.retencion_isr).gt(0)))
const titulo = computed(() => {
    if (retieneIva.value && retieneIsr.value) {
        return 'Coincide: el cliente retuvo IVA e ISR'
    }
    return retieneIsr.value ? 'Coincide: el cliente retuvo ISR' : 'Coincide: el cliente retuvo IVA'
})
const subtitulo = computed(() => {
    const nombre = pareja.value?.cliente_nombre ?? 'El cliente'
    if (retieneIva.value && retieneIsr.value) {
        return `${nombre} es agente retenedor de IVA y retiene ISR. El depósito esperado ya descuenta sus retenciones`
    }
    return retieneIsr.value
        ? `${nombre} retiene ISR. El depósito esperado ya descuenta su retención`
        : `${nombre} es agente retenedor de IVA. El depósito esperado ya descuenta su retención`
})
const totalRetenido = computed(() => (pareja.value ? new Decimal(pareja.value.retencion_iva).plus(pareja.value.retencion_isr) : new Decimal(0)))
const cuentaRetenida = computed(() => {
    if (retieneIva.value && retieneIsr.value) {
        return 'IVA e ISR retenidos por cobrar a la SAT'
    }
    return retieneIsr.value ? 'ISR retenido por cobrar a la SAT' : 'IVA retenido por cobrar a la SAT'
})
const itemsFacturas = computed(() => props.parejas.map(p => ({
    value: p.factura_id,
    label: `Factura ${numeroFactura({ id: p.factura_id, fel_serie: p.fel_serie, fel_numero: p.fel_numero })} · ${p.cliente_nombre ?? `cliente ${p.cliente_id}`}`,
    description: `${formatearFechaCorta(p.emitida)} · ${p.descripcion}`,
})))
/** Sin abonos se parte del total de la factura (como el tablero); con abonos, de su saldo. */
const partida = computed(() => (pareja.value && new Decimal(pareja.value.pendiente).equals(pareja.value.total)
    ? { etiqueta: 'Total de la factura', monto: pareja.value.total }
    : { etiqueta: 'Saldo de la factura', monto: pareja.value?.pendiente ?? '0' }))

async function registrar() {
    if (!pareja.value || enviando.value) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = await useExtractos().conciliarConRetencion(props.linea.id, pareja.value.factura_id, clave)
    enviando.value = false
    if (!resultado.ok) {
        problema.value = resultado.problema
        return
    }
    clave = nuevaClaveIdempotencia()
    emit('hecho', resultado.data)
}
</script>

<template>
    <div
        v-if="pareja"
        class="flex flex-col lg:min-h-0 lg:flex-1"
        data-prueba="pareja-retencion"
    >
        <div class="grid content-start gap-3 p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            <div>
                <p class="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
                    <UIcon
                        name="i-lucide-corner-down-right"
                        class="size-3.5"
                    />
                    Movimiento elegido · {{ formatearFechaCorta(linea.fecha) }} · {{ formatearQuetzales(linea.monto) }}
                </p>
                <h3 class="mt-1 text-base font-bold text-highlighted">
                    {{ titulo }}
                </h3>
                <p class="text-sm text-muted">
                    {{ subtitulo }}
                </p>
            </div>

            <URadioGroup
                v-model="facturaElegida"
                variant="card"
                color="primary"
                :items="itemsFacturas"
                aria-label="Factura de la pareja"
                :ui="{ fieldset: 'flex flex-col gap-2', item: 'items-center rounded-xl has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary/5', label: 'font-bold text-highlighted', wrapper: 'flex-1' }"
                data-prueba="pareja-facturas"
            >
                <template #label="{ item }">
                    <span class="flex items-center justify-between gap-3">
                        <span>{{ typeof item === 'object' ? item.label : item }}</span>
                        <span class="shrink-0 tabular-nums">{{ formatearQuetzales(parejas.find(p => typeof item === 'object' && p.factura_id === item.value)?.pendiente ?? '0') }}</span>
                    </span>
                </template>
            </URadioGroup>

            <div class="rounded-xl border border-(--ax-borde) p-3">
                <p class="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
                    <UIcon
                        name="i-lucide-shield-check"
                        class="size-3.5"
                    />
                    Cómo se llega al monto del banco
                </p>
                <dl
                    class="divide-y divide-(--ax-borde) text-sm"
                    data-prueba="pareja-cuenta"
                >
                    <div class="flex items-center justify-between gap-3 py-2">
                        <dt class="text-muted">
                            {{ partida.etiqueta }}
                        </dt>
                        <dd class="tabular-nums">
                            {{ formatearQuetzales(partida.monto) }}
                        </dd>
                    </div>
                    <div
                        v-for="r in pareja.retenciones"
                        :key="r.codigo"
                        class="flex items-center justify-between gap-3 py-2"
                    >
                        <dt class="flex flex-wrap items-center gap-2 text-muted">
                            {{ etiquetaRetencion(r) }}
                            <UBadge
                                label="por su tipo de impuesto"
                                color="info"
                                variant="soft"
                                size="sm"
                                class="rounded-full"
                            />
                        </dt>
                        <dd class="whitespace-nowrap tabular-nums">
                            − {{ formatearQuetzales(r.monto) }}
                        </dd>
                    </div>
                    <div class="flex items-center justify-between gap-3 py-2 font-bold">
                        <dt class="text-highlighted">
                            Debe llegar al banco
                        </dt>
                        <dd
                            class="tabular-nums text-success"
                            data-prueba="pareja-a-recibir"
                        >
                            {{ formatearQuetzales(pareja.a_recibir) }} · cuadra
                        </dd>
                    </div>
                </dl>
            </div>

            <UAlert
                color="primary"
                variant="subtle"
                icon="i-lucide-info"
                :ui="{ description: 'text-sm' }"
            >
                <template #description>
                    Los {{ formatearQuetzales(totalRetenido) }} no son una pérdida: quedan como <strong>{{ cuentaRetenida }}</strong> y la factura queda pagada completa. Falta la <strong>constancia</strong> del cliente; se anota en «Constancias por recibir».
                </template>
            </UAlert>
            <p class="text-xs text-muted">
                No cuenta contra tu tope de diferencias.
            </p>

            <ProblemaAlerta
                v-if="problema"
                :problema="problema"
                :reintentar="registrar"
                :reintentando="enviando"
            />
        </div>
        <div class="flex flex-wrap items-center justify-end gap-2 border-t border-(--ax-borde) px-4 py-3">
            <UButton
                label="No es esta"
                color="neutral"
                variant="outline"
                class="rounded-full"
                data-prueba="pareja-descartar"
                @click="emit('descartar')"
            />
            <UButton
                v-if="puede('bancos.conciliar_con_retencion')"
                label="Registrar el pago y conciliar"
                icon="i-lucide-check"
                color="primary"
                class="rounded-full"
                :loading="enviando"
                data-prueba="pareja-registrar"
                @click="registrar"
            />
        </div>
    </div>
</template>
