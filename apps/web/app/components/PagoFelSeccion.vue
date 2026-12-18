<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «Factura electrónica (FEL)» de un pago (tableros `CertCajaRecibo`, `CertCajaPago` y
 * `Pagos1216Ficha`): cada factura que cubre el pago con su estado en la SAT y «Certificar ahora»
 * mientras alguna no esté certificada (la acción `fel.certificar` de siempre; también con
 * `pagos.elegir_certificacion` para las que su cobro dejó sin certificar). Una rechazada ofrece
 * «Reintentar». Lo que la API no permite (`acciones[]` de `GET /pagos/:id`) no se ofrece.
 *
 * Sin facturas fiscales (caja sin factura o FEL apagada) no se muestra.
 */
const props = withDefaults(defineProps<{
    pago: PagoDetalle
    /** Etiqueta de cada factura («Octubre 2026 · A-1882»); sin ella, «Factura #id». */
    etiquetas?: Record<number, string>
    /** Sin tarjeta propia (va dentro de otra sección). */
    plana?: boolean
}>(), {
    etiquetas: () => ({}),
    plana: false,
})

const emit = defineEmits<{ recargar: [] }>()
const toast = useToast()
const { puede } = usePermisos()
/** `fel.certificar` o, para lo que su cobro dejó sin certificar, `pagos.elegir_certificacion` (la API decide cada factura). */
const puedeCertificar = computed(() => puede('fel.certificar') || puede('pagos.elegir_certificacion'))

const facturas = computed(() => (props.pago.fel_facturas ?? []).filter(f => !f.no_fiscal && f.fel_accion !== 'ninguna'))
const certificadas = computed(() => facturas.value.filter(f => f.fel_estado === 'certificado').length)
const porCertificar = computed(() => facturas.value.filter(f => f.fel_estado !== 'certificado' && !enCurso(f.fel_estado)))
const rechazadas = computed(() => facturas.value.filter(f => f.fel_estado === 'rechazado'))
const certificando = computed(() => facturas.value.some(f => enCurso(f.fel_estado)))
const accionCertificar = computed(() => (props.pago.acciones ?? []).find(a => a.accion === (rechazadas.value.length ? 'reintentar_sat' : 'certificar'))
    ?? (props.pago.acciones ?? []).find(a => a.accion === 'certificar' || a.accion === 'reintentar_sat'))

const enviando = ref(false)
const problema = ref<Problem | null>(null)
let clave = nuevaClaveIdempotencia()
let sondeos = 0
let temporizador: ReturnType<typeof setTimeout> | null = null

function enCurso(estado: string | null): boolean {
    return estado === 'pendiente' || estado === 'enviando' || estado === 'contingencia' || estado === 'error_temporal'
}

function estadoFactura(estado: string | null): { etiqueta: string, color: 'success' | 'warning' | 'error' | 'info', icono: string } {
    switch (estado) {
        case 'certificado':
            return { etiqueta: 'Certificada', color: 'success', icono: 'i-lucide-check' }
        case 'rechazado':
            return { etiqueta: 'Rechazada', color: 'error', icono: 'i-lucide-circle-x' }
        case 'pendiente':
        case 'enviando':
            return { etiqueta: 'Certificando…', color: 'info', icono: 'i-lucide-loader-circle' }
        case 'contingencia':
        case 'error_temporal':
            return { etiqueta: 'En cola', color: 'info', icono: 'i-lucide-clock' }
        default:
            return { etiqueta: 'Sin certificar', color: 'warning', icono: 'i-lucide-clock' }
    }
}

function etiqueta(facturaId: number): string {
    return props.etiquetas[facturaId] ?? `Factura #${facturaId}`
}

/** Mientras alguna está en la SAT, se vuelve a leer el pago unas veces (sin inventar el resultado). */
function sondear() {
    if (temporizador) {
        clearTimeout(temporizador)
    }
    if (sondeos >= 6) {
        return
    }
    sondeos += 1
    temporizador = setTimeout(() => emit('recargar'), 2500)
}

watch(certificando, (valor) => {
    if (valor) {
        sondear()
    }
}, { immediate: true })

async function certificar() {
    if (enviando.value || !porCertificar.value.length || !puedeCertificar.value) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultados = await Promise.all(porCertificar.value.map(f => useDte().certificarFactura(f.factura_id, `${clave}-${f.factura_id}`)))
    enviando.value = false
    const fallo = resultados.find(r => !r.ok)
    if (fallo && !fallo.ok) {
        problema.value = problemaFelLegible(fallo.problema)
    }
    else {
        clave = nuevaClaveIdempotencia()
        toast.add(avisoCombinado({ gravedad: 'info', titulo: 'Certificando en la SAT', descripcion: `${resultados.length} ${resultados.length === 1 ? 'factura' : 'facturas'} del pago`, icono: 'i-lucide-shield-check' }))
    }
    sondeos = 0
    emit('recargar')
}

onBeforeUnmount(() => {
    if (temporizador) {
        clearTimeout(temporizador)
    }
})
</script>

<template>
    <section
        v-if="facturas.length"
        :class="plana ? 'flex flex-col gap-3' : 'flex flex-col gap-3 rounded-2xl border border-(--ax-borde) p-4'"
        aria-labelledby="titulo-fel-pago"
        data-prueba="pago-fel"
    >
        <header class="flex items-center justify-between gap-2">
            <h3
                id="titulo-fel-pago"
                class="flex items-center gap-2 text-sm font-semibold text-highlighted"
            >
                <UIcon
                    name="i-lucide-shield-check"
                    class="size-4"
                />
                Factura electrónica (FEL)
            </h3>
            <span class="text-xs text-muted">{{ certificadas }} de {{ facturas.length }} {{ facturas.length === 1 ? 'certificada' : 'certificadas' }}</span>
        </header>
        <ul class="flex flex-col divide-y divide-(--ax-borde)">
            <li
                v-for="factura in facturas"
                :key="factura.factura_id"
                class="flex items-center justify-between gap-3 py-2 text-sm"
                :data-factura="factura.factura_id"
            >
                <span class="min-w-0 truncate">{{ etiqueta(factura.factura_id) }}</span>
                <UBadge
                    :label="estadoFactura(factura.fel_estado).etiqueta"
                    :color="estadoFactura(factura.fel_estado).color"
                    :icon="estadoFactura(factura.fel_estado).icono"
                    variant="subtle"
                    class="shrink-0 rounded-full"
                    :ui="{ leadingIcon: factura.fel_estado === 'pendiente' || factura.fel_estado === 'enviando' ? 'animate-spin motion-reduce:animate-none' : '' }"
                />
            </li>
        </ul>
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="certificar"
            :reintentando="enviando"
        />
        <div
            v-if="porCertificar.length && pago.estado !== 'anulado'"
            class="flex flex-wrap items-center justify-between gap-2"
        >
            <p class="text-xs text-muted">
                {{ rechazadas.length ? 'La SAT rechazó la certificación. Corrige el dato (NIT o CUI) y reintenta.' : 'Se cobró sin certificar: el cliente tiene su recibo; la factura se le entrega cuando se certifique.' }}
            </p>
            <UButton
                v-if="accionCertificar && puedeCertificar"
                :label="rechazadas.length ? 'Reintentar' : 'Certificar ahora'"
                :icon="rechazadas.length ? 'i-lucide-refresh-cw' : 'i-lucide-shield-check'"
                :loading="enviando"
                :disabled="!accionCertificar.permitida || enviando"
                :title="accionCertificar.motivo?.texto"
                class="rounded-full"
                data-prueba="certificar-ahora"
                @click="certificar"
            />
            <span
                v-else
                class="text-xs text-muted"
                data-prueba="certificar-sin-permiso"
            >Para certificar hace falta el permiso «Certificar facturas».</span>
        </div>
        <p
            v-else-if="certificando"
            class="flex items-center gap-1.5 text-xs text-muted"
        >
            <UIcon
                name="i-lucide-loader-circle"
                class="size-3.5 animate-spin motion-reduce:animate-none"
            />
            Certificando en la SAT…
        </p>
    </section>
</template>
