<script setup lang="ts">
/**
 * Barra de uso de una red (tablero `Redes1216RouterRed`): el porcentaje grande, «usadas de total ·
 * libres» y la barra; el estado va en su chapa con ícono y texto, el color de la barra solo acompaña.
 */
const props = withDefaults(defineProps<{
    ocupacion: OcupacionPool
    /** Solo la barra (cifra del resumen). */
    soloBarra?: boolean
}>(), {
    soloBarra: false,
})

const estado = computed(() => ESTADOS_RED[estadoRed(props.ocupacion)])
const texto = computed(() => textoUso(props.ocupacion))
const redondeado = computed(() => Math.round(props.ocupacion.porcentaje))
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-1"
        data-prueba="uso-red"
    >
        <div
            v-if="!soloBarra"
            class="flex items-baseline justify-between gap-2"
        >
            <span class="text-sm font-bold whitespace-nowrap text-highlighted tabular-nums">{{ redondeado }} %</span>
            <span class="truncate text-xs text-muted tabular-nums">{{ texto.usadas }} de {{ texto.total }} · <b class="text-highlighted">{{ texto.libres }}</b> libres</span>
        </div>
        <UProgress
            :model-value="Math.min(100, Math.max(ocupacion.asignadas ? 1 : 0, ocupacion.porcentaje))"
            :color="estado.barra"
            size="sm"
            :aria-label="`${redondeado} % en uso: ${texto.usadas} de ${texto.total}, ${texto.libres} libres`"
        />
    </div>
</template>
