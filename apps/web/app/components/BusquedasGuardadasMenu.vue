<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

/**
 * «Guardadas» (tablero `Busqueda1216Resultados`, `m: guardadas`): las mías y las del equipo, con
 * cuántos criterios tiene cada una; al elegir una se ponen sus criterios en la lista. Abajo,
 * «Guardar la búsqueda actual» y «Renombrar, compartir o borrar…».
 */
const props = withDefaults(defineProps<{
    busquedas: BusquedaGuardada[]
    cargando?: boolean
    error?: boolean
    puedeGuardar?: boolean
    hayCriterios?: boolean
    /** Teléfono: solo el ícono y la palabra, sin flecha. */
    compacto?: boolean
}>(), {
    cargando: false,
    error: false,
    puedeGuardar: false,
    hayCriterios: false,
    compacto: false,
})

const emit = defineEmits<{
    elegir: [busqueda: BusquedaGuardada]
    guardar: []
    gestionar: []
    reintentar: []
}>()

function detalle(b: BusquedaGuardada): string {
    const n = contarFiltrosClientes(filtrosDesdeCriterios(b.criterios)) + (typeof b.criterios.q === 'string' && b.criterios.q ? 1 : 0)
    const criterios = n === 1 ? '1 criterio' : `${n} criterios`
    return b.propia ? criterios : `${b.usuario_nombre ?? 'Alguien del equipo'} · ${criterios}`
}

const items = computed<DropdownMenuItem[][]>(() => {
    const grupos: DropdownMenuItem[][] = []
    if (props.error) {
        grupos.push([{ label: 'No se pudieron leer las búsquedas guardadas', icon: 'i-lucide-circle-alert', disabled: true }, { label: 'Reintentar', icon: 'i-lucide-rotate-cw', onSelect: () => emit('reintentar') }])
    }
    else if (props.cargando) {
        grupos.push([{ label: 'Cargando…', icon: 'i-lucide-loader-circle', disabled: true }])
    }
    else {
        const mias = props.busquedas.filter(b => b.propia)
        const equipo = props.busquedas.filter(b => !b.propia)
        const fila = (b: BusquedaGuardada): DropdownMenuItem => ({
            label: b.nombre,
            description: detalle(b),
            icon: b.propia ? 'i-lucide-bookmark' : 'i-lucide-users',
            suffix: b.propia && b.compartida ? 'Compartida' : undefined,
            onSelect: () => emit('elegir', b),
        })
        if (mias.length) {
            grupos.push([{ label: 'Mías', type: 'label' }, ...mias.map(fila)])
        }
        if (equipo.length) {
            grupos.push([{ label: 'Del equipo', type: 'label' }, ...equipo.map(fila)])
        }
        if (!mias.length && !equipo.length) {
            grupos.push([{ label: 'Todavía no hay búsquedas guardadas', disabled: true }])
        }
    }
    const acciones: DropdownMenuItem[] = []
    if (props.puedeGuardar) {
        acciones.push({ label: 'Guardar la búsqueda actual', icon: 'i-lucide-plus', color: 'primary', disabled: !props.hayCriterios, onSelect: () => emit('guardar') })
    }
    if (props.busquedas.some(b => b.propia)) {
        acciones.push({ label: 'Renombrar, compartir o borrar…', icon: 'i-lucide-pencil', onSelect: () => emit('gestionar') })
    }
    if (acciones.length) {
        grupos.push(acciones)
    }
    return grupos
})
</script>

<template>
    <UDropdownMenu
        :items="items"
        :content="{ align: 'end' }"
        :ui="{ content: 'min-w-80 max-w-[calc(100vw-2rem)]', itemDescription: 'text-xs' }"
    >
        <UButton
            label="Guardadas"
            icon="i-lucide-bookmark"
            :trailing-icon="compacto ? undefined : 'i-lucide-chevron-down'"
            color="neutral"
            variant="outline"
            :size="compacto ? 'sm' : 'md'"
            class="shrink-0 rounded-full"
            data-prueba="guardadas"
        />
    </UDropdownMenu>
</template>
