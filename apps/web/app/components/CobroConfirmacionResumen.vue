<script setup lang="ts">
/**
 * Resumen de la confirmación del cobro (tablero `CertCajaCobrar`, estado `{"m":"conf"}`): cliente,
 * facturas, método (con la boleta o la referencia), recibido y vuelto en efectivo y el total al
 * final, grande. Los renglones se parten en palabras largas: nunca se salen de la ventana.
 */
defineProps<{
    cliente: string
    /** Una línea por factura marcada («Octubre 2026 · A-1882»); vacío = la API elige las más antiguas. */
    facturas: string[]
    total: string
    metodo: string
    recibido: string | null
    vuelto: string | null
    /** Otros pares (caja, cuenta). */
    otros: ResumenConfirmacion[]
}>()
</script>

<template>
    <dl
        class="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-xl bg-elevated/70 px-4 py-3 text-sm"
        data-prueba="confirmacion-cobro"
    >
        <dt class="text-muted">
            Cliente
        </dt>
        <dd
            class="break-words text-end font-semibold text-highlighted"
            data-prueba="confirmacion-cliente"
        >
            {{ cliente }}
        </dd>
        <dt class="text-muted">
            {{ facturas.length > 1 ? 'Facturas' : 'Factura' }}
        </dt>
        <dd
            class="max-h-32 overflow-y-auto text-end font-semibold text-highlighted"
            data-prueba="confirmacion-facturas"
        >
            <template v-if="facturas.length">
                <span
                    v-for="factura in facturas"
                    :key="factura"
                    class="block break-words"
                >{{ factura }}</span>
            </template>
            <span v-else>Las más antiguas</span>
        </dd>
        <dt class="text-muted">
            Método
        </dt>
        <dd
            class="break-words text-end font-semibold text-highlighted"
            data-prueba="confirmacion-metodo"
        >
            {{ metodo }}
        </dd>
        <template
            v-for="fila in otros"
            :key="fila.etiqueta"
        >
            <dt class="text-muted">
                {{ fila.etiqueta }}
            </dt>
            <dd class="break-words text-end font-semibold text-highlighted">
                {{ fila.valor }}
            </dd>
        </template>
        <template v-if="recibido !== null">
            <dt class="text-muted">
                Recibido
            </dt>
            <dd
                class="text-end font-semibold tabular-nums text-highlighted"
                data-prueba="confirmacion-recibido"
            >
                {{ recibido }}
            </dd>
        </template>
        <template v-if="vuelto !== null">
            <dt class="text-muted">
                Vuelto
            </dt>
            <dd
                class="text-end font-semibold tabular-nums text-success"
                data-prueba="confirmacion-vuelto"
            >
                {{ vuelto }}
            </dd>
        </template>
        <dt class="self-end font-semibold text-highlighted">
            Total
        </dt>
        <dd
            class="text-end text-lg font-bold tabular-nums text-highlighted"
            data-prueba="confirmacion-total"
        >
            {{ total }}
        </dd>
    </dl>
</template>
