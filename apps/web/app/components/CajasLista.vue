<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { DropdownMenuItem, TableColumn } from '@nuxt/ui'

/**
 * Pestaña «Cajas» de Cajas y efectivo (tablero B11CajaSinFactura y B11NuevaCaja; decisión 1 del PM,
 * 30 nov 2026: reemplaza el panel «Cajas e impresión»). Cada caja con para qué es (cobros o caja
 * chica), si da factura, a cargo de quién, quiénes la usan, su fondo y cómo imprime. Tocar una caja
 * la configura (`cajas.editar`); el menú de la fila abre o cierra su turno.
 */
const props = defineProps<{
    cajas: Caja[] | null
    problema: Problem | null
    /** Estado corto de la caja: «Turno abierto desde 08:02», «Cuadra · Q 1,180.00»… */
    detalle: (caja: Caja) => string
}>()

const emit = defineEmits<{
    configurar: [caja: Caja]
    nueva: []
    abrir: [caja: Caja]
    cerrar: [caja: Caja]
    reintentar: []
}>()

const { puede } = usePermisos()

const activas = computed(() => (props.cajas ?? []).filter(c => c.activa))
const resumen = computed(() => {
    const total = activas.value.length
    const chicas = activas.value.filter(c => esCajaChica(c)).length
    const cobros = total - chicas
    return `${total} ${total === 1 ? 'caja' : 'cajas'} · ${cobros} de cobros y ${chicas} ${chicas === 1 ? 'caja chica' : 'cajas chicas'}`
})

function aCargoDe(caja: Caja): string {
    return caja.turno_abierto_por_nombre ?? caja.cajero_nombre ?? (esCajaChica(caja) ? 'Sin encargado' : 'Quien abre el turno')
}

function quienesUsan(caja: Caja): string {
    const n = caja.usuarios?.length ?? 0
    if (!n) {
        return 'Todos con permiso de caja'
    }
    return `Solo ${n} ${n === 1 ? 'persona' : 'personas'}`
}

function fondoDe(caja: Caja): { monto: string, origen: string } {
    return {
        monto: caja.fondo_fijo_efectivo ? formatearQuetzales(caja.fondo_fijo_efectivo) : '—',
        origen: caja.fondo_fijo ? 'propio' : 'de la empresa',
    }
}

function imprimeDe(caja: Caja): string {
    return (caja.formato_recibo ?? 'pos_80') === 'carta' ? 'Carta' : 'Ticket 80 mm'
}

function acciones(caja: Caja): DropdownMenuItem[][] {
    const items: DropdownMenuItem[] = []
    if (puede('cajas.editar')) {
        items.push({ label: 'Configurar', icon: 'i-lucide-settings-2', onSelect: () => emit('configurar', caja) })
    }
    if (!esCajaChica(caja) && caja.turno_abierto_id && puede('cajas.cerrar')) {
        items.push({ label: 'Cerrar turno', icon: 'i-lucide-lock', onSelect: () => emit('cerrar', caja) })
    }
    else if (!esCajaChica(caja) && !caja.turno_abierto_id && puede('cajas.abrir')) {
        items.push({ label: 'Abrir turno', icon: 'i-lucide-lock-open', onSelect: () => emit('abrir', caja) })
    }
    return items.length ? [items] : []
}

const columnas: TableColumn<Caja>[] = [
    { id: 'caja', header: 'Caja' },
    { id: 'tipo', header: 'Para qué', meta: { class: { th: 'w-32', td: 'w-32' } } },
    { id: 'factura', header: 'Factura', meta: { class: { th: 'w-36', td: 'w-36' } } },
    { id: 'cargo', header: 'A cargo de' },
    { id: 'usan', header: 'Quiénes la usan', meta: { class: { th: 'max-xl:hidden', td: 'max-xl:hidden' } } },
    { id: 'fondo', header: 'Fondo', meta: { class: { th: 'w-32', td: 'w-32' } } },
    { id: 'imprime', header: 'Imprime', meta: { class: { th: 'w-28 max-xl:hidden', td: 'w-28 max-xl:hidden' } } },
    { id: 'acciones', header: () => h('span', { class: 'sr-only' }, 'Acciones'), meta: { class: { th: 'w-0', td: 'w-0 text-end' } } },
]

function alElegir(_evento: Event, fila: { original: Caja }) {
    if (puede('cajas.editar')) {
        emit('configurar', fila.original)
    }
}
</script>

<template>
    <div
        class="flex min-h-0 flex-1 flex-col"
        data-prueba="vista-cajas"
    >
        <div class="flex flex-wrap items-center gap-3 px-3 pt-3 sm:px-4">
            <p
                class="text-sm text-muted"
                data-prueba="resumen-cajas"
            >
                {{ cajas ? resumen : '' }}
            </p>
            <span class="flex-1" />
            <UButton
                v-if="puede('cajas.crear')"
                label="Nueva caja"
                icon="i-lucide-plus"
                size="sm"
                class="glow-brand rounded-full max-lg:hidden"
                data-prueba="nueva-caja"
                @click="emit('nueva')"
            />
        </div>

        <ProblemaAlerta
            v-if="problema"
            class="m-3 sm:m-4"
            :problema="problema"
            :reintentar="() => emit('reintentar')"
        />
        <USkeleton
            v-else-if="!cajas"
            class="m-4 h-40"
        />
        <template v-else>
            <!-- Escritorio -->
            <div class="min-h-0 flex-1 overflow-y-auto max-lg:hidden">
                <UTable
                    :data="activas"
                    :columns="columnas"
                    sticky
                    :ui="{ root: 'rounded-none bg-transparent ring-0 shadow-none dark:shadow-none', td: 'py-3', tr: puede('cajas.editar') ? 'cursor-pointer' : '' }"
                    data-prueba="tabla-cajas"
                    @select="alElegir"
                >
                    <template #caja-cell="{ row }">
                        <div
                            class="flex min-w-0 items-center gap-2.5"
                            :data-caja="row.original.id"
                        >
                            <span
                                class="pastilla-icono pastilla-tono size-8.5 shrink-0 rounded-xl"
                                :class="esCajaChica(row.original) ? 'tono-1' : 'tono-exito'"
                            >
                                <UIcon
                                    :name="esCajaChica(row.original) ? 'i-lucide-wallet' : 'i-lucide-banknote'"
                                    class="size-4"
                                />
                            </span>
                            <span class="flex min-w-0 flex-col">
                                <span class="truncate font-semibold text-highlighted">{{ row.original.nombre }}</span>
                                <span class="truncate text-xs text-muted">{{ detalle(row.original) }}</span>
                            </span>
                        </div>
                    </template>
                    <template #tipo-cell="{ row }">
                        <UBadge
                            :label="esCajaChica(row.original) ? 'Caja chica' : 'Cobros'"
                            :icon="esCajaChica(row.original) ? 'i-lucide-wallet' : 'i-lucide-banknote'"
                            color="neutral"
                            variant="subtle"
                            size="sm"
                        />
                    </template>
                    <template #factura-cell="{ row }">
                        <UBadge
                            :label="chipFacturaCaja(row.original).etiqueta"
                            :icon="chipFacturaCaja(row.original).icono"
                            :color="chipFacturaCaja(row.original).color"
                            variant="subtle"
                            size="sm"
                            :data-factura="esCajaSinFactura(row.original) ? 'sin' : 'con'"
                        />
                    </template>
                    <template #cargo-cell="{ row }">
                        <span class="flex min-w-0 items-center gap-1.5 text-sm">
                            <UIcon
                                name="i-lucide-user"
                                class="size-3.5 shrink-0 text-muted"
                            />
                            <span class="truncate">{{ aCargoDe(row.original) }}</span>
                        </span>
                    </template>
                    <template #usan-cell="{ row }">
                        <span class="text-sm text-muted">{{ quienesUsan(row.original) }}</span>
                    </template>
                    <template #fondo-cell="{ row }">
                        <span class="flex flex-col">
                            <span class="font-semibold tabular-nums text-highlighted">{{ fondoDe(row.original).monto }}</span>
                            <span class="text-xs text-muted">{{ fondoDe(row.original).origen }}</span>
                        </span>
                    </template>
                    <template #imprime-cell="{ row }">
                        <span class="text-sm text-muted">{{ imprimeDe(row.original) }}</span>
                    </template>
                    <template #acciones-cell="{ row }">
                        <UDropdownMenu
                            v-if="acciones(row.original).length"
                            :items="acciones(row.original)"
                            :content="{ align: 'end' }"
                        >
                            <UButton
                                icon="i-lucide-ellipsis"
                                color="neutral"
                                variant="ghost"
                                size="sm"
                                :aria-label="`Más acciones: ${row.original.nombre}`"
                                @click.stop
                            />
                        </UDropdownMenu>
                    </template>
                    <template #empty>
                        <UEmpty
                            icon="i-lucide-wallet"
                            title="Esta empresa no tiene cajas"
                            variant="naked"
                        />
                    </template>
                </UTable>
            </div>

            <!-- Teléfono -->
            <ul
                class="mx-3 my-3 divide-y divide-(--ax-borde) rounded-2xl border border-(--ax-borde) lg:hidden"
                aria-label="Cajas"
            >
                <li
                    v-for="caja in activas"
                    :key="caja.id"
                    class="flex items-center gap-3 px-3 py-3"
                    :data-caja="caja.id"
                >
                    <span
                        class="pastilla-icono pastilla-tono size-8.5 shrink-0 rounded-xl"
                        :class="esCajaChica(caja) ? 'tono-1' : 'tono-exito'"
                    >
                        <UIcon
                            :name="esCajaChica(caja) ? 'i-lucide-wallet' : 'i-lucide-banknote'"
                            class="size-4"
                        />
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col gap-1">
                        <span class="truncate font-semibold text-highlighted">{{ caja.nombre }}</span>
                        <span class="truncate text-xs text-muted">{{ aCargoDe(caja) }} · {{ fondoDe(caja).monto }}</span>
                        <span class="flex flex-wrap gap-1">
                            <UBadge
                                :label="esCajaChica(caja) ? 'Caja chica' : 'Cobros'"
                                color="neutral"
                                variant="subtle"
                                size="sm"
                            />
                            <UBadge
                                :label="chipFacturaCaja(caja).etiqueta"
                                :icon="chipFacturaCaja(caja).icono"
                                :color="chipFacturaCaja(caja).color"
                                variant="subtle"
                                size="sm"
                            />
                        </span>
                    </span>
                    <UButton
                        v-if="puede('cajas.editar')"
                        icon="i-lucide-chevron-right"
                        color="neutral"
                        variant="ghost"
                        :aria-label="`Configurar ${caja.nombre}`"
                        @click="emit('configurar', caja)"
                    />
                </li>
            </ul>
        </template>

        <p class="mt-auto flex items-center gap-2 border-t border-(--ax-borde) px-4 py-3 text-xs text-muted">
            <UIcon
                name="i-lucide-info"
                class="size-4 shrink-0"
            />
            El efectivo de cada caja está siempre a nombre de una persona: el cajero del turno o el encargado de la caja chica.
        </p>
    </div>
</template>
