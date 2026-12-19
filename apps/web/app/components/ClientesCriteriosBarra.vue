<script setup lang="ts">
/**
 * Resultado de la búsqueda avanzada (tablero `Busqueda1216Resultados`): los criterios como chips
 * fijos sobre la lista (cada uno con «×», «+2 más» y «+ Criterio»), el contador, Limpiar, Guardar,
 * Compartir y Exportar. El contador sale de `GET /clientes/contar`; si no se pudo leer, no se
 * muestra ningún número. Con muchos resultados («unos 12,400») sugiere afinar.
 */
const props = withDefaults(defineProps<{
    criterios: CriterioCliente[]
    total: number | null
    contando?: boolean
    puedeGuardar?: boolean
    puedeExportar?: boolean
    /**
     * Solo los chips. En el teléfono las acciones no se muestran nunca (tablero `Busqueda1216Movil`):
     * el contador va junto a «Filtros (n)» y Guardar y Limpiar, en la hoja de filtros.
     */
    soloChips?: boolean
}>(), {
    contando: false,
    puedeGuardar: false,
    puedeExportar: false,
    soloChips: false,
})

defineEmits<{
    quitar: [criterio: CriterioCliente]
    criterio: []
    limpiar: []
    guardar: []
    compartir: []
    exportar: []
}>()

/** A partir de aquí el número se redondea («unos 12,400») y se sugiere afinar. */
const MUCHOS = 10_000
const VISIBLES = 5
const expandido = ref(false)
const visibles = computed(() => (expandido.value ? props.criterios : props.criterios.slice(0, VISIBLES)))
const ocultos = computed(() => props.criterios.length - visibles.value.length)

const textoTotal = computed(() => {
    if (props.total === null) {
        return null
    }
    if (props.total >= MUCHOS) {
        return `unos ${(Math.round(props.total / 100) * 100).toLocaleString('en-US')}`
    }
    return props.total.toLocaleString('en-US')
})
</script>

<template>
    <div
        class="flex flex-col gap-2 lg:flex-row lg:items-start lg:gap-4"
        data-prueba="criterios-barra"
    >
        <div
            class="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible"
            role="list"
            aria-label="Criterios puestos"
        >
            <span
                v-for="criterio in visibles"
                :key="criterio.clave"
                role="listitem"
                class="shrink-0"
            >
                <ChipCriterio
                    :criterio="criterio"
                    @quitar="$emit('quitar', criterio)"
                />
            </span>
            <UButton
                v-if="ocultos > 0"
                :label="`+${ocultos} más`"
                color="neutral"
                variant="outline"
                size="sm"
                class="shrink-0 rounded-full border-dashed"
                data-prueba="criterios-mas"
                @click="expandido = true"
            />
            <UButton
                label="Criterio"
                icon="i-lucide-plus"
                color="neutral"
                variant="outline"
                size="sm"
                class="shrink-0 rounded-full"
                data-prueba="criterios-agregar"
                @click="$emit('criterio')"
            />
        </div>

        <div
            v-if="!soloChips"
            class="hidden shrink-0 flex-wrap items-center gap-2 sm:flex"
        >
            <span
                class="text-sm text-muted"
                role="status"
                data-prueba="criterios-total"
            >
                <template v-if="contando">Contando…</template>
                <template v-else-if="textoTotal !== null">
                    <strong class="text-base text-highlighted tabular-nums">{{ textoTotal }}</strong>
                    {{ total === 1 ? 'cliente' : 'clientes' }}
                </template>
            </span>
            <UButton
                label="Limpiar"
                color="neutral"
                variant="ghost"
                size="sm"
                data-prueba="limpiar-filtros"
                @click="$emit('limpiar')"
            />
            <UButton
                v-if="puedeGuardar"
                label="Guardar"
                icon="i-lucide-bookmark"
                color="neutral"
                variant="outline"
                size="sm"
                class="rounded-full"
                data-prueba="criterios-guardar"
                @click="$emit('guardar')"
            />
            <UButton
                label="Compartir"
                icon="i-lucide-link"
                color="neutral"
                variant="outline"
                size="sm"
                class="rounded-full"
                data-prueba="criterios-compartir"
                @click="$emit('compartir')"
            />
            <UButton
                v-if="puedeExportar"
                label="Exportar"
                icon="i-lucide-download"
                color="neutral"
                variant="outline"
                size="sm"
                class="rounded-full"
                data-prueba="criterios-exportar"
                @click="$emit('exportar')"
            />
        </div>
        <p
            v-if="!soloChips && total !== null && total >= MUCHOS"
            class="text-xs text-muted"
            data-prueba="criterios-muchos"
        >
            Son muchos: agrega un criterio para afinar.
        </p>
    </div>
</template>
