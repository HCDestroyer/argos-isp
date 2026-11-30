<script setup lang="ts">
/**
 * Un recibo de pago del reporte «Cobros en cajas sin factura» (tablero B11ReporteRecibos, panel
 * «Un recibo»): monto y si está vigente o anulado, cliente, caja, quién cobró, cómo pagó, el pago y
 * las facturas que pagó; imprimirlo en carta o en 80 mm abre el recibo del pago.
 */
const props = defineProps<{
    recibo: Recibo
}>()

const abierto = defineModel<boolean>('open', { default: false })

const { puede } = usePermisos()
const { nombre: nombreEmpresa } = useEmpresaActiva()
const lineas = computed(() => lineasRecibo(props.recibo))
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :ui="{ content: 'sm:max-w-[28.75rem] sm:m-4 sm:rounded-[1.375rem] sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
    >
        <template #title>
            <ModalTitulo
                :texto="nombreRecibo(recibo.numero)"
                icono="i-lucide-receipt-text"
            />
        </template>
        <template #description>
            <span class="ps-13">{{ nombreEmpresa(recibo.empresa_id) }} · {{ formatearFechaHora(recibo.created_at) }}</span>
        </template>
        <template #body>
            <div
                class="flex flex-col gap-4"
                data-prueba="detalle-recibo"
            >
                <div class="flex items-center justify-between gap-3 rounded-2xl bg-(--ax-panel) px-4 py-3">
                    <span
                        class="text-2xl font-bold tabular-nums"
                        :class="recibo.anulado ? 'text-dimmed line-through' : 'text-highlighted'"
                    >{{ formatearQuetzales(recibo.monto) }}</span>
                    <UBadge
                        :label="recibo.anulado ? 'Anulado' : 'Vigente'"
                        :icon="recibo.anulado ? 'i-lucide-x' : 'i-lucide-check'"
                        :color="recibo.anulado ? 'error' : 'success'"
                        variant="subtle"
                    />
                </div>
                <dl class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde) px-4 text-sm">
                    <div class="flex justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Cliente
                        </dt>
                        <dd class="font-semibold text-highlighted">
                            {{ recibo.cliente_nombre ?? `Cliente ${recibo.cliente_id}` }}
                        </dd>
                    </div>
                    <div class="flex justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Caja
                        </dt>
                        <dd>{{ recibo.caja_nombre ?? 'Sin caja' }}</dd>
                    </div>
                    <div class="flex justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Cobró
                        </dt>
                        <dd>{{ recibo.emitido_por_nombre ?? '—' }}</dd>
                    </div>
                    <div class="flex justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Cómo pagó
                        </dt>
                        <dd>{{ metodoRecibo(recibo.metodo) }}</dd>
                    </div>
                    <div class="flex justify-between gap-3 py-2.5">
                        <dt class="text-muted">
                            Pago
                        </dt>
                        <dd>
                            <ULink
                                :to="`/pagos/${recibo.pago_id}`"
                                class="text-primary"
                            >
                                #{{ recibo.pago_id }}
                            </ULink>
                        </dd>
                    </div>
                </dl>
                <section>
                    <h3 class="mb-2 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        Facturas que pagó
                    </h3>
                    <dl class="flex flex-col divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde) px-4 text-sm">
                        <div
                            v-for="linea in lineas"
                            :key="linea.facturaId"
                            class="flex justify-between gap-3 py-2.5"
                        >
                            <dt>
                                <ULink
                                    v-if="puede('facturas.ver')"
                                    :to="`/facturas/${linea.facturaId}`"
                                    class="hover:text-primary"
                                >
                                    {{ linea.descripcion }}
                                </ULink>
                                <span v-else>{{ linea.descripcion }}</span>
                            </dt>
                            <dd
                                v-if="linea.monto"
                                class="tabular-nums"
                            >
                                {{ formatearQuetzales(linea.monto) }}
                            </dd>
                        </div>
                    </dl>
                </section>
                <UAlert
                    color="primary"
                    variant="subtle"
                    icon="i-lucide-info"
                    :description="recibo.anulado
                        ? 'Su pago se anuló: el recibo queda «Anulado» como historia y el número no se vuelve a usar.'
                        : 'Quedaron fuera de la SAT. Si se anula el pago, el recibo queda «Anulado» y lo que pagó vuelve a estar pendiente.'"
                />
            </div>
        </template>
        <template #footer>
            <div class="flex gap-2">
                <UButton
                    v-if="puede('pagos.ver')"
                    :to="`/recibos/pago/${recibo.pago_id}?formato=carta`"
                    label="Carta"
                    icon="i-lucide-file"
                    color="neutral"
                    variant="outline"
                />
                <UButton
                    v-if="puede('pagos.ver')"
                    :to="`/recibos/pago/${recibo.pago_id}?formato=pos_80`"
                    label="80 mm"
                    icon="i-lucide-receipt"
                    color="neutral"
                    variant="outline"
                />
            </div>
            <UButton
                label="Cerrar"
                color="neutral"
                variant="ghost"
                @click="abierto = false"
            />
        </template>
    </USlideover>
</template>
