<script setup lang="ts">
/**
 * Recibo de pago impreso (tableros B11Recibo y B11ReciboMovil, aprobados por el PM el 30 nov 2026):
 * ticket de 80 mm o carta, con «Recibo de pago N.º 128 · No es factura», la empresa, el cliente, la
 * caja, quién cobró, qué pagó, el total y la forma de pago, y al pie «no sirve para el IVA; si
 * necesita factura, pídala en una caja con factura antes de pagar» (decisión 9, la revisa el
 * contador). Un pago anulado deja su recibo con el sello «Anulado». Al imprimir (`window.print()`)
 * solo sale este bloque (`@media print`, abajo), en negro sobre blanco.
 */
const props = withDefaults(defineProps<{
    recibo: Recibo
    empresa: EmpresaDelRecibo | null
    formato: 'pos_80' | 'carta'
    clienteCodigo?: string | null
}>(), {
    clienteCodigo: null,
})

const lineas = computed(() => lineasRecibo(props.recibo))
/** El código del cliente: el que trae el recibo (A3) o, al cobrar, el de la ficha. */
const codigoCliente = computed(() => props.clienteCodigo ?? props.recibo.cliente_codigo ?? null)
const metodo = computed(() => metodoRecibo(props.recibo.metodo))
const nombreEmpresa = computed(() => props.empresa?.nombre_comercial ?? 'La empresa')
const contacto = computed(() => [props.empresa?.direccion_fiscal, props.empresa?.telefono ? `Tel. ${props.empresa.telefono}` : null].filter(Boolean).join(' · '))
</script>

<template>
    <article
        class="recibo-pago-nf relative overflow-hidden bg-default text-highlighted shadow-lg ring-1 ring-(--ax-borde)"
        :class="formato === 'pos_80' ? 'recibo-pago-nf--ticket w-[19rem] px-5 py-4 font-mono text-[11.5px] leading-snug' : 'recibo-pago-nf--carta w-full max-w-[27.5rem] px-7 py-6 text-[11.5px] leading-normal'"
        :aria-label="`Recibo de pago N.º ${recibo.numero}`"
        :data-formato="formato"
        data-prueba="recibo-no-fiscal"
    >
        <!-- Ticket de 80 mm -->
        <template v-if="formato === 'pos_80'">
            <header class="text-center">
                <p class="text-[13px] font-bold uppercase">
                    {{ nombreEmpresa }}
                </p>
                <p v-if="empresa?.razon_social">
                    {{ empresa.razon_social }}
                </p>
                <p v-if="empresa?.nit">
                    NIT {{ empresa.nit }}
                </p>
                <p v-if="empresa?.direccion_fiscal">
                    {{ empresa.direccion_fiscal }}
                </p>
                <p v-if="empresa?.telefono">
                    Tel. {{ empresa.telefono }}
                </p>
            </header>
            <hr class="my-2 border-dashed border-(--ax-borde)">
            <p class="text-center">
                <strong class="text-[13px]">RECIBO DE PAGO N.º {{ recibo.numero }}</strong><br>
                <strong>NO ES FACTURA</strong>
            </p>
            <hr class="my-2 border-dashed border-(--ax-borde)">
            <dl class="flex flex-col gap-0.5">
                <div class="flex justify-between gap-2">
                    <dt>Fecha</dt>
                    <dd>{{ formatearFechaHora(recibo.created_at) }}</dd>
                </div>
                <div class="flex justify-between gap-2">
                    <dt>Cliente</dt>
                    <dd class="text-end">
                        {{ recibo.cliente_nombre ?? `Cliente ${recibo.cliente_id}` }}
                    </dd>
                </div>
                <div
                    v-if="codigoCliente"
                    class="flex justify-between gap-2"
                >
                    <dt>Código</dt>
                    <dd>{{ codigoCliente }}</dd>
                </div>
                <div
                    v-if="recibo.caja_nombre"
                    class="flex justify-between gap-2"
                >
                    <dt>Caja</dt>
                    <dd>{{ recibo.caja_nombre }}</dd>
                </div>
                <div
                    v-if="recibo.emitido_por_nombre"
                    class="flex justify-between gap-2"
                >
                    <dt>Cobró</dt>
                    <dd>{{ recibo.emitido_por_nombre }}</dd>
                </div>
            </dl>
            <hr class="my-2 border-dashed border-(--ax-borde)">
            <ul class="flex flex-col gap-1">
                <li
                    v-for="linea in lineas"
                    :key="linea.facturaId"
                    class="flex justify-between gap-2"
                >
                    <span>{{ linea.descripcion }}<template v-if="linea.detalle"><br><span class="text-muted">{{ linea.detalle }}</span></template></span>
                    <span v-if="linea.monto">{{ montoSinMoneda(linea.monto) }}</span>
                </li>
            </ul>
            <hr class="my-2 border-dashed border-(--ax-borde)">
            <p class="flex justify-between gap-2 font-bold">
                <span>TOTAL PAGADO Q</span><span>{{ montoSinMoneda(recibo.monto) }}</span>
            </p>
            <p class="flex justify-between gap-2">
                <span>{{ metodo }}</span><span>{{ montoSinMoneda(recibo.monto) }}</span>
            </p>
            <hr class="my-2 border-dashed border-(--ax-borde)">
            <p class="text-center">
                Este recibo no es factura<br>y no sirve para el IVA.<br>Guárdelo: es su comprobante de pago.
            </p>
        </template>

        <!-- Hoja carta -->
        <template v-else>
            <header class="flex items-start gap-3">
                <span
                    class="size-11 shrink-0 rounded-[0.625rem] bg-linear-to-br from-primary to-info"
                    aria-hidden="true"
                />
                <div class="min-w-0 flex-1">
                    <p class="text-sm font-bold">
                        {{ empresa?.razon_social ?? nombreEmpresa }}
                    </p>
                    <p v-if="empresa?.nit">
                        NIT {{ empresa.nit }}<template v-if="contacto">
                            · {{ contacto }}
                        </template>
                    </p>
                    <p v-if="empresa?.correo">
                        {{ empresa.correo }}
                    </p>
                </div>
                <div class="text-end">
                    <p class="text-[15px] font-bold">
                        Recibo de pago
                    </p>
                    <p class="text-lg font-bold">
                        N.º {{ recibo.numero }}
                    </p>
                    <p>{{ formatearFechaHora(recibo.created_at) }}</p>
                </div>
            </header>
            <p class="mt-2.5">
                <span class="inline-block rounded-md border-[1.5px] border-(--ui-text-highlighted) px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase">No es factura</span>
                <span class="text-muted"> · no sirve para el IVA</span>
            </p>
            <div class="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1 border-y border-(--ax-borde) py-2">
                <p>
                    <span class="text-muted">Recibimos de</span><br>
                    <strong>{{ recibo.cliente_nombre ?? `Cliente ${recibo.cliente_id}` }}</strong><template v-if="codigoCliente">
                        · {{ codigoCliente }}
                    </template>
                </p>
                <p>
                    <span class="text-muted">Caja</span><br>
                    {{ recibo.caja_nombre ?? 'Sin caja' }}<template v-if="recibo.emitido_por_nombre">
                        · cobró {{ recibo.emitido_por_nombre }}
                    </template>
                </p>
            </div>
            <div
                class="mt-2.5"
                role="list"
                aria-label="Qué pagó"
            >
                <div class="flex justify-between border-b border-(--ax-borde) py-1 text-[10px] tracking-wide text-muted uppercase">
                    <span>Por</span><span>Monto</span>
                </div>
                <div
                    v-for="linea in lineas"
                    :key="linea.facturaId"
                    role="listitem"
                    class="flex justify-between gap-3 border-b border-(--ax-borde) py-1.5"
                >
                    <span>{{ linea.descripcion }}<span
                        v-if="linea.detalle"
                        class="text-muted"
                    > · {{ linea.detalle }}</span></span>
                    <span v-if="linea.monto">{{ formatearQuetzales(linea.monto) }}</span>
                </div>
            </div>
            <p class="mt-2.5 flex justify-between text-sm font-bold">
                <span>Total pagado</span><span>{{ formatearQuetzales(recibo.monto) }}</span>
            </p>
            <p class="text-muted">
                Forma de pago: {{ metodo.toLowerCase() }}.
            </p>
            <div class="mt-7 flex items-end justify-between gap-4">
                <p class="max-w-[14.5rem] text-muted">
                    Guárdelo: es su comprobante de pago. Si necesita factura, pídala en una caja con factura antes de pagar.
                </p>
                <p class="w-36 border-t border-(--ax-borde) pt-1 text-center">
                    Firma y sello
                </p>
            </div>
        </template>

        <p
            v-if="recibo.anulado"
            class="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-[14deg] rounded-lg border-[3px] border-error px-4 py-1 text-[28px] font-extrabold tracking-[0.12em] text-error opacity-80"
            data-prueba="sello-anulado"
        >
            ANULADO
        </p>
    </article>
</template>

<style>
/* Al imprimir solo sale el recibo de pago, en negro sobre blanco (ticket de 80 mm o carta). */
@media print {
    body:has(.recibo-pago-nf[data-imprimir]) * {
        visibility: hidden !important;
    }

    .recibo-pago-nf[data-imprimir],
    .recibo-pago-nf[data-imprimir] * {
        visibility: visible !important;
        color: var(--argos-tinta-papel) !important;
        background: var(--argos-papel) !important;
        border-color: var(--argos-tinta-papel) !important;
    }

    .recibo-pago-nf[data-imprimir] {
        position: absolute;
        inset: 0 auto auto 0;
        box-shadow: none !important;
    }

    .recibo-pago-nf--ticket[data-imprimir] {
        width: 72mm;
        padding: 0 !important;
    }
}
</style>
