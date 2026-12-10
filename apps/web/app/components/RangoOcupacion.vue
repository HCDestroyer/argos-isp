<script setup lang="ts">
/**
 * Ocupación del rango de un punto de acceso (tablero `Pend1203PuntosAcceso`): barra delgada verde,
 * ámbar desde 80 % y roja desde 90 %, con «120 de 254 · 47 %» o «Casi lleno · 3 libres» debajo.
 * Sin rango (bridge), «Sin rango (bridge) · Usa las redes del router».
 */
const props = withDefaults(defineProps<{
    ocupacion: OcupacionPool | null
    cidr?: string | null
    /** Texto propio bajo la barra (el detalle agrega «· 134 libres»). */
    texto?: string
    compacta?: boolean
}>(), {
    cidr: null,
    texto: undefined,
    compacta: false,
})

const color = computed(() => colorOcupacionRango(props.ocupacion?.porcentaje ?? 0))
const leyenda = computed(() => props.texto ?? (props.ocupacion ? textoOcupacion(props.ocupacion) : ''))
</script>

<template>
    <div
        v-if="ocupacion"
        class="flex min-w-0 flex-col gap-1"
        data-prueba="rango-ocupacion"
        :data-color="color"
    >
        <span
            v-if="cidr"
            class="truncate font-mono text-[0.8rem] text-highlighted"
        >{{ cidr }}</span>
        <UProgress
            :model-value="Math.min(100, ocupacion.porcentaje)"
            :color="color"
            size="xs"
            :class="compacta ? 'max-w-28' : ''"
            :aria-label="`Ocupación del rango: ${leyenda}`"
        />
        <span
            class="truncate text-xs tabular-nums"
            :class="color === 'error' ? 'font-medium text-error' : 'text-muted'"
        >{{ leyenda }}</span>
    </div>
    <div
        v-else
        class="flex min-w-0 flex-col text-xs text-muted"
        data-prueba="rango-bridge"
    >
        <span class="text-[0.8rem]">Sin rango (bridge)</span>
        <span>Usa las redes del router</span>
    </div>
</template>
