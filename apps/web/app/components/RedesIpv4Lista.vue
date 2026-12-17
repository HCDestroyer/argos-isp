<script setup lang="ts">
import type { TableColumn, TableRow } from '@nuxt/ui'

/**
 * Lista de redes IPv4 (tableros `Redes1216RouterRed` y `Redes1216Direcciones`, aprobados el 17 dic):
 * red con su nombre y cómo se entrega, tipo (Clientes, Pública, Gestión), uso legible (porcentaje
 * grande, «usadas de total · libres» y la barra) y estado con ícono y texto, más el menú ⋯. Tocar
 * una fila la elige (la vista rápida la abre quien monta la lista). En Direcciones IP va agrupada por
 * router, con la cabecera de cada grupo y su uso. En el teléfono, cada fila es una tarjeta: red y
 * estado arriba, nombre y tipo, y la barra de uso.
 */
const props = withDefaults(defineProps<{
    grupos: GrupoRedes[]
    /** Con cabecera por grupo (Direcciones IP); en la ficha del router, una sola lista sin cabecera. */
    agrupada?: boolean
    elegidaId?: number | null
    cargando?: boolean
}>(), {
    agrupada: false,
    elegidaId: null,
    cargando: false,
})

const emit = defineEmits<{
    elegir: [red: RedIpv4]
    editar: [red: RedIpv4]
    mover: [red: RedIpv4]
}>()

const { puede } = usePermisos()

const columnas: TableColumn<RedIpv4>[] = [
    { accessorKey: 'cidr', header: 'Red', meta: { class: { td: 'w-[30%] min-w-0' } } },
    { id: 'tipo', header: 'Tipo', meta: { class: { th: 'hidden sm:table-cell w-32', td: 'hidden sm:table-cell' } } },
    { id: 'uso', header: 'Uso', meta: { class: { th: 'hidden sm:table-cell', td: 'hidden sm:table-cell min-w-44' } } },
    { id: 'estado', header: 'Estado', meta: { class: { th: 'hidden sm:table-cell w-36', td: 'hidden sm:table-cell' } } },
    { id: 'acciones', header: '', meta: { class: { th: 'hidden sm:table-cell w-12', td: 'hidden sm:table-cell text-end' } } },
]

const meta = computed(() => ({
    class: {
        tr: (fila: TableRow<RedIpv4>) => (fila.original.id === props.elegidaId ? 'cursor-pointer bg-primary/5 shadow-[inset_3px_0_0_var(--ui-primary)]' : 'cursor-pointer'),
    },
}))

function acciones(red: RedIpv4): AccionFila[] {
    const lista: AccionFila[] = []
    if (puede('redes.editar')) {
        lista.push({ etiqueta: 'Editar la red', icono: ICONOS.editar, descripcion: 'Nombre, gateway, rango y DNS', alElegir: () => emit('editar', red) })
    }
    if (puede('servicios.ver')) {
        lista.push({
            etiqueta: 'Ver sus servicios',
            icono: 'i-lucide-users',
            descripcion: `${formatearEntero(red.ocupacion.asignadas)} ${red.ocupacion.asignadas === 1 ? 'servicio' : 'servicios'} con IP de esta red`,
            to: `/servicios?red=${red.id}`,
        })
    }
    if (puede('redes.migrar')) {
        lista.push({ etiqueta: 'Mover a otro router', icono: 'i-lucide-arrow-right-left', descripcion: 'Con simulación antes de mover nada', alElegir: () => emit('mover', red) })
    }
    if (puede('redes.editar')) {
        lista.push({
            etiqueta: 'Eliminar la red',
            icono: 'i-lucide-trash-2',
            color: 'error',
            apagada: true,
            descripcion: red.ocupacion.asignadas > 0
                ? `Tiene ${formatearEntero(red.ocupacion.asignadas)} ${red.ocupacion.asignadas === 1 ? 'IP en uso' : 'IPs en uso'}: muévelas o retíralas antes`
                : 'Todavía no se pueden eliminar redes desde el panel',
        })
    }
    return lista
}

function elegir(_evento: Event, fila: TableRow<RedIpv4>) {
    emit('elegir', fila.original)
}

/** Uso del router en la cabecera del grupo: «1,403 de 2,551 usadas · 55 %». */
function usoGrupo(grupo: GrupoRedes) {
    return resumenIpv4(grupo.redes)
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col"
        data-prueba="lista-redes"
    >
        <template
            v-for="(grupo, indice) in grupos"
            :key="grupo.id"
        >
            <div
                v-if="agrupada"
                class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-(--ax-borde) bg-(--ax-panel) px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_15rem_auto]"
                :data-grupo-router="grupo.id"
            >
                <span class="flex min-w-0 items-center gap-2 text-sm font-semibold text-highlighted">
                    <UIcon
                        name="i-lucide-router"
                        class="size-4 shrink-0 text-muted"
                    />
                    <span class="truncate">{{ grupo.nombre }}</span>
                    <span class="shrink-0 text-xs font-medium text-muted">{{ grupo.redes.length }} {{ grupo.redes.length === 1 ? 'red' : 'redes' }}</span>
                </span>
                <div class="hidden min-w-0 flex-col gap-1 sm:flex">
                    <span class="flex items-baseline justify-between gap-2 text-xs text-muted">
                        <span class="truncate tabular-nums">{{ formatearEntero(usoGrupo(grupo).usadas) }} de {{ formatearEntero(usoGrupo(grupo).total) }} usadas</span>
                        <b class="text-highlighted tabular-nums">{{ Math.round(usoGrupo(grupo).porcentaje) }} %</b>
                    </span>
                    <UProgress
                        :model-value="Math.min(100, usoGrupo(grupo).porcentaje)"
                        size="xs"
                        :aria-label="`Uso del router ${grupo.nombre}: ${Math.round(usoGrupo(grupo).porcentaje)} %`"
                    />
                </div>
                <UButton
                    v-if="puede('routers.ver')"
                    :to="`/routers/${grupo.id}?pestana=red`"
                    icon="i-lucide-chevron-right"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    :aria-label="`Abrir el router ${grupo.nombre}`"
                    :title="`Abrir el router ${grupo.nombre}`"
                />
            </div>
            <UTable
                :data="grupo.redes"
                :columns="columnas"
                :loading="cargando"
                :meta="meta"
                :ui="{
                    thead: agrupada && indice > 0 ? 'hidden' : 'bg-(--ax-cabecera-tabla)',
                    th: 'text-xs',
                    td: 'py-2.5',
                }"
                :data-prueba="agrupada ? `tabla-redes-${grupo.id}` : 'tabla-redes'"
                @select="elegir"
            >
                <template #cidr-cell="{ row }">
                    <div
                        class="flex min-w-0 flex-col gap-1"
                        :data-red="row.original.id"
                    >
                        <span class="flex min-w-0 items-center gap-2">
                            <span class="font-mono text-sm font-semibold text-highlighted">{{ row.original.cidr }}</span>
                            <RedEstadoBadge
                                :ocupacion="row.original.ocupacion"
                                class="ms-auto sm:hidden"
                            />
                        </span>
                        <span class="truncate text-xs text-muted">
                            {{ row.original.nombre || 'Sin nombre' }} · {{ entregaRed(row.original) }}<span class="sm:hidden">{{ ` · ${TIPOS_RED[tipoRed(row.original)].etiqueta}` }}</span>
                        </span>
                        <RedUso
                            :ocupacion="row.original.ocupacion"
                            class="sm:hidden"
                        />
                    </div>
                </template>
                <template #tipo-cell="{ row }">
                    <RedTipoBadge :red="row.original" />
                </template>
                <template #uso-cell="{ row }">
                    <RedUso :ocupacion="row.original.ocupacion" />
                </template>
                <template #estado-cell="{ row }">
                    <RedEstadoBadge :ocupacion="row.original.ocupacion" />
                </template>
                <template #acciones-cell="{ row }">
                    <div @click.stop>
                        <ContaMenuFila
                            :acciones="acciones(row.original)"
                            :nombre="row.original.cidr"
                        />
                    </div>
                </template>
                <template #empty>
                    <slot name="vacio" />
                </template>
            </UTable>
        </template>
    </div>
</template>
