<script setup lang="ts">
import Decimal from 'decimal.js'

/**
 * Detalle de un anticipo a proveedor (vista rápida de ContaB8Anticipos y su pantalla en el teléfono):
 * aplicado y por aplicar, a qué compras se aplicó y las aplicaciones deshechas con su motivo.
 * «Deshacer» emite la aplicación; quien lo usa pide el motivo.
 */
defineProps<{
    anticipo: AnticipoProveedor
    origen: string
    puedeDeshacer: boolean
}>()

const emit = defineEmits<{
    cerrar: []
    deshacer: [aplicacion: AplicacionAnticipo]
}>()
</script>

<template>
    <div
        class="flex min-h-0 flex-1 flex-col"
        data-prueba="anticipo-detalle"
    >
        <div class="flex items-center gap-3 border-b border-(--ax-borde) p-4">
            <span class="pastilla-icono pastilla-tono tono-marca size-9 shrink-0 rounded-lg">
                <UIcon
                    name="i-lucide-clock-arrow-up"
                    class="size-4"
                />
            </span>
            <div class="min-w-0 flex-1">
                <p class="truncate font-semibold text-highlighted">
                    Anticipo a {{ anticipo.proveedor_nombre }}
                </p>
                <p class="text-xs text-muted">
                    {{ formatearFechaCorta(anticipo.fecha) }}<template v-if="anticipo.referencia">
                        · {{ anticipo.referencia }}
                    </template> · {{ formatearQuetzales(anticipo.monto) }}
                </p>
            </div>
            <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                aria-label="Cerrar"
                @click="emit('cerrar')"
            />
        </div>
        <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm">
            <div class="grid grid-cols-2 rounded-2xl ring ring-(--ax-borde)">
                <div class="px-3.5 py-2.5">
                    <span class="text-xs text-muted">Aplicado</span>
                    <span class="block text-lg font-bold tabular-nums">{{ formatearQuetzales(anticipo.aplicado) }}</span>
                </div>
                <div class="border-l border-(--ax-borde) px-3.5 py-2.5">
                    <span class="text-xs text-muted">Por aplicar</span>
                    <span
                        class="block text-lg font-bold tabular-nums text-info"
                        data-prueba="anticipo-por-aplicar"
                    >{{ formatearQuetzales(anticipo.saldo) }}</span>
                </div>
            </div>
            <dl class="flex flex-col gap-1.5">
                <div class="flex justify-between gap-3">
                    <dt class="text-muted">
                        Salió de
                    </dt>
                    <dd class="text-end">
                        {{ origen }}
                    </dd>
                </div>
                <div
                    v-if="anticipo.descripcion"
                    class="flex justify-between gap-3"
                >
                    <dt class="text-muted">
                        Para qué
                    </dt>
                    <dd class="text-end">
                        {{ anticipo.descripcion }}
                    </dd>
                </div>
                <div
                    v-if="anticipo.estado === 'anulado'"
                    class="flex justify-between gap-3"
                >
                    <dt class="text-muted">
                        Anulado
                    </dt>
                    <dd class="text-end">
                        «{{ anticipo.motivo_anulacion }}»
                    </dd>
                </div>
            </dl>
            <p class="text-xs font-semibold tracking-wide text-muted uppercase">
                Aplicado a
            </p>
            <ul class="flex flex-col divide-y divide-(--ax-borde)">
                <li
                    v-for="aplicacion in anticipo.aplicaciones"
                    :key="aplicacion.id"
                    class="flex flex-col gap-0.5 py-2.5"
                    :data-aplicacion="aplicacion.id"
                >
                    <span class="flex gap-2">
                        <span
                            class="flex-1 font-mono font-semibold"
                            :class="aplicacion.estado === 'anulada' ? 'text-dimmed line-through' : ''"
                        >{{ aplicacion.documento }}</span>
                        <span
                            class="font-bold tabular-nums"
                            :class="aplicacion.estado === 'anulada' ? 'text-dimmed line-through' : ''"
                        >{{ formatearQuetzales(aplicacion.monto) }}</span>
                    </span>
                    <span class="flex items-center gap-2 text-xs text-muted">
                        <span class="flex-1">
                            <template v-if="aplicacion.estado === 'anulada'">Deshecha el {{ formatearFechaCorta(aplicacion.anulado_en) }} · «{{ aplicacion.motivo_anulacion }}»</template>
                            <template v-else>{{ formatearFechaCorta(aplicacion.fecha) }}</template>
                        </span>
                        <UButton
                            v-if="aplicacion.estado === 'vigente' && puedeDeshacer && anticipo.estado === 'vigente'"
                            label="Deshacer"
                            variant="link"
                            size="xs"
                            class="p-0"
                            data-prueba="deshacer-aplicacion"
                            @click="emit('deshacer', aplicacion)"
                        />
                    </span>
                </li>
                <li
                    v-if="!anticipo.aplicaciones.length"
                    class="py-2.5 text-muted"
                >
                    Todavía no se aplicó a ninguna compra.
                </li>
            </ul>
            <p
                v-if="anticipo.aplicaciones.some(a => a.estado === 'vigente') && new Decimal(anticipo.aplicado).gt(0)"
                class="text-xs text-muted"
            >
                Deshacer una aplicación devuelve la deuda a la compra y el saldo al anticipo.
            </p>
        </div>
    </div>
</template>
