<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Recibo de pago de un cobro (tableros B11Recibo y B11ReciboMovil, aprobados por el PM el 30 nov
 * 2026): `GET /pagos/:id/recibo` (`pagos.ver`). A la izquierda, el cobro: cliente, cuánto y cómo
 * pagó, qué facturas cubrió («Pagada · Recibo #N», o «Pendiente otra vez» si el pago se anuló) y la
 * caja; que el número es de la empresa, sin saltos, y que no va a la SAT. A la derecha, el recibo en
 * ticket de 80 mm o en carta (cada caja recuerda su formato) para imprimir. Un pago anulado deja el
 * recibo con el sello «Anulado». Sin recibo (pago de una caja con factura), 404 con «Reintentar».
 */
definePageMeta({ permiso: 'pagos.ver' })

const route = useRoute()
const { puede } = usePermisos()
const { empresas } = useEmpresaActiva()
const pagoId = computed(() => Number(route.params.id) || 0)

const recibo = shallowRef<Recibo | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

useHead({ title: computed(() => (recibo.value ? `${nombreRecibo(recibo.value.numero)} · ArgosIsp` : 'Recibo de pago · ArgosIsp')) })

/* Datos de la empresa para el papel: completos con `empresas.ver`, si no los del selector. */
const empresaCompleta = shallowRef<EmpresaDelRecibo | null>(null)
const empresa = computed<EmpresaDelRecibo | null>(() => empresaCompleta.value ?? empresas.value.find(e => e.id === recibo.value?.empresa_id) ?? null)

/* El formato: el de la caja (decisión 20), y se puede cambiar aquí para esta impresión. */
const impresion = useImpresionCaja()
const formatoCaja = computed(() => impresion.formatoDe(recibo.value?.caja_id ?? undefined))
const formatoElegido = ref<'pos_80' | 'carta' | null>(route.query.formato === 'carta' || route.query.formato === 'pos_80' ? route.query.formato : null)
const formato = computed<'pos_80' | 'carta'>({
    get: () => formatoElegido.value ?? formatoCaja.value,
    set: (valor) => {
        formatoElegido.value = valor
    },
})

async function cargar() {
    cargando.value = true
    problema.value = null
    const resultado = await useRecibos().dePago(pagoId.value)
    cargando.value = false
    recibo.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
    if (!resultado.ok) {
        return
    }
    if (puede('empresas.ver')) {
        const datos = await useEmpresas().ver(resultado.data.empresa_id)
        empresaCompleta.value = datos.ok ? datos.data : null
    }
}

onMounted(cargar)

const lineas = computed(() => (recibo.value ? lineasRecibo(recibo.value) : []))
const motivo = computed(() => (recibo.value ? MOTIVOS_RECIBO[recibo.value.motivo] : null))
const nombreEmpresa = computed(() => empresa.value?.nombre_comercial ?? 'la empresa')
const titulo = computed(() => {
    if (!recibo.value) {
        return 'Recibo de pago'
    }
    return recibo.value.anulado ? `${nombreRecibo(recibo.value.numero)} · su pago se anuló` : `Cobro registrado · ${nombreRecibo(recibo.value.numero)}`
})

const imprimiendo = ref(false)
async function imprimir() {
    imprimiendo.value = true
    await nextTick()
    if (typeof window.print === 'function') {
        window.print()
    }
    imprimiendo.value = false
}
</script>

<template>
    <PanelPagina
        id="recibo-pago"
        :titulo="recibo ? nombreRecibo(recibo.numero) : 'Recibo de pago'"
        icono="i-lucide-receipt-text"
    >
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <div
            v-else-if="!recibo"
            class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_35rem]"
        >
            <USkeleton class="h-80" />
            <USkeleton class="h-80" />
        </div>
        <div
            v-else
            class="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:flex-row"
            data-prueba="recibo-pago"
        >
            <!-- El cobro -->
            <section class="surface-card flex flex-col gap-3 rounded-isla p-4 sm:p-5 lg:min-w-0 lg:flex-1">
                <div class="flex items-center gap-3">
                    <span
                        class="pastilla-icono size-11.5 shrink-0 rounded-2xl"
                        :class="recibo.anulado ? 'bg-(--ax-error-fondo) text-error' : 'bg-(--ax-success-fondo) text-success'"
                    >
                        <UIcon
                            :name="recibo.anulado ? 'i-lucide-x' : 'i-lucide-check'"
                            class="size-5.5"
                        />
                    </span>
                    <div class="min-w-0 flex-1">
                        <h2
                            class="text-lg font-bold text-highlighted"
                            data-prueba="recibo-titulo"
                        >
                            {{ titulo }}
                        </h2>
                        <p class="text-sm text-muted">
                            Pago #{{ recibo.pago_id }} · {{ formatearFechaHora(recibo.created_at) }}<template v-if="recibo.emitido_por_nombre">
                                · {{ recibo.emitido_por_nombre }}
                            </template>
                        </p>
                    </div>
                    <UBadge
                        v-if="recibo.anulado"
                        label="Pago anulado"
                        icon="i-lucide-x"
                        color="error"
                        variant="subtle"
                        data-prueba="recibo-anulado"
                    />
                </div>

                <dl class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde) px-4 text-sm">
                    <div class="flex items-center justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Cliente
                        </dt>
                        <dd class="text-end">
                            <strong class="text-highlighted">{{ recibo.cliente_nombre ?? `Cliente ${recibo.cliente_id}` }}</strong>
                        </dd>
                    </div>
                    <div class="flex items-center justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Pagó
                        </dt>
                        <dd class="text-end text-highlighted">
                            <strong class="tabular-nums">{{ formatearQuetzales(recibo.monto) }}</strong> en {{ metodoRecibo(recibo.metodo).toLowerCase() }}
                        </dd>
                    </div>
                    <div
                        v-for="linea in lineas"
                        :key="linea.facturaId"
                        class="flex items-center justify-between gap-3 py-2.5"
                        :data-factura="linea.facturaId"
                    >
                        <dt class="min-w-0 text-muted">
                            <ULink
                                v-if="puede('facturas.ver')"
                                :to="`/facturas/${linea.facturaId}`"
                                class="hover:text-primary"
                            >
                                {{ linea.descripcion }}
                            </ULink>
                            <span v-else>{{ linea.descripcion }}</span>
                        </dt>
                        <dd>
                            <UBadge
                                v-if="recibo.anulado"
                                label="Pendiente otra vez"
                                icon="i-lucide-clock"
                                color="warning"
                                variant="subtle"
                                size="sm"
                            />
                            <UBadge
                                v-else
                                :label="`Pagada · ${nombreRecibo(recibo.numero)}`"
                                icon="i-lucide-check"
                                color="success"
                                variant="subtle"
                                size="sm"
                            />
                        </dd>
                    </div>
                    <div class="flex items-center justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Caja
                        </dt>
                        <dd class="flex items-center gap-2 text-highlighted">
                            {{ recibo.caja_nombre ?? 'Sin caja' }}
                            <UBadge
                                v-if="motivo"
                                :label="recibo.motivo === 'caja_sin_factura' ? 'Sin factura' : motivo.corta"
                                :icon="motivo.icono"
                                :color="motivo.color"
                                variant="subtle"
                                size="sm"
                            />
                        </dd>
                    </div>
                </dl>

                <UAlert
                    color="primary"
                    variant="subtle"
                    icon="i-lucide-receipt-text"
                >
                    <template #description>
                        <strong>El número es de {{ nombreEmpresa }}, no de la caja.</strong> Sigue sin saltos en todas sus cajas sin factura y en los cargos que no se facturan. Un pago anulado deja su recibo marcado «Anulado» y el número no se vuelve a usar.
                    </template>
                </UAlert>
                <UAlert
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-receipt-text"
                    description="Este cobro no va a la SAT ni a la declaración de IVA. Si el cliente necesita factura, se cobra en una caja con factura."
                />

                <span class="flex-1" />
                <div class="flex flex-wrap gap-2 max-lg:hidden">
                    <UButton
                        v-if="puede('pagos.registrar')"
                        to="/cobro"
                        label="Nuevo cobro"
                        :icon="ICONOS.cobrar"
                        color="neutral"
                        variant="outline"
                    />
                    <UButton
                        v-if="puede('clientes.ver')"
                        :to="`/clientes/${recibo.cliente_id}`"
                        label="Ir al cliente"
                        icon="i-lucide-user"
                        color="neutral"
                        variant="outline"
                    />
                </div>
            </section>

            <!-- Imprimir -->
            <section class="surface-card flex flex-col overflow-hidden rounded-isla lg:w-[35rem] lg:shrink-0">
                <div class="flex flex-wrap items-center gap-3 border-b border-(--ax-borde) px-4 py-3">
                    <UIcon
                        :name="ICONOS.imprimir"
                        class="size-4.5"
                    />
                    <h2 class="flex-1 font-semibold text-highlighted">
                        Imprimir el recibo
                    </h2>
                    <UTabs
                        v-model="formato"
                        :items="[
                            { label: 'Carta', value: 'carta', icon: 'i-lucide-file' },
                            { label: 'Ticket 80 mm', value: 'pos_80', icon: 'i-lucide-receipt' },
                        ]"
                        :content="false"
                        size="sm"
                        aria-label="Formato del recibo"
                        data-prueba="recibo-formato"
                    />
                </div>
                <div class="flex flex-1 items-start justify-center overflow-auto bg-(--ax-panel) p-4 sm:p-5">
                    <ReciboNoFiscal
                        :recibo="recibo"
                        :empresa="empresa"
                        :formato="formato"
                        :data-imprimir="imprimiendo ? '' : undefined"
                    />
                </div>
                <div class="flex flex-wrap items-center gap-2 border-t border-(--ax-borde) px-4 py-3 max-lg:hidden">
                    <span class="flex-1 text-xs text-muted">
                        Plantilla «Recibo de pago» · la caja imprime en {{ formatoCaja === 'carta' ? 'carta' : 'ticket' }}
                    </span>
                    <UButton
                        label="Imprimir"
                        :icon="ICONOS.imprimir"
                        size="sm"
                        class="glow-brand"
                        data-prueba="recibo-imprimir"
                        @click="imprimir"
                    />
                </div>
            </section>
        </div>

        <div
            v-if="recibo"
            class="lg:hidden"
        >
            <PanelBarraAccion estirar>
                <UButton
                    v-if="puede('pagos.registrar')"
                    to="/cobro"
                    label="Nuevo cobro"
                    :icon="ICONOS.cobrar"
                    color="neutral"
                    variant="outline"
                    size="lg"
                    class="rounded-full"
                />
                <UButton
                    label="Imprimir"
                    :icon="ICONOS.imprimir"
                    size="lg"
                    class="glow-brand justify-center rounded-full"
                    @click="imprimir"
                />
            </PanelBarraAccion>
        </div>
    </PanelPagina>
</template>
