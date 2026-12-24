<script setup lang="ts">
/**
 * Etiqueta «Demo» de una empresa de demostración (`EmpresaGrupo.es_demo`). No hay tablero propio:
 * sigue la regla de etiquetas de la auditoría del 30 nov (`outline` para la etiqueta de tipo, nunca
 * para un estado) con el color de advertencia, porque pide atención: nada de esta empresa sale a
 * clientes ni a equipos. Ícono + texto + color; el globo explica qué quiere decir. Decisión anotada
 * en `.claude/diseno/decisiones-pm.md` («Etiqueta Demo de la empresa»).
 */
const props = withDefaults(defineProps<{
    size?: 'xs' | 'sm' | 'md'
    /** Sobre un fondo de color (la pastilla elegida), `subtle` lleva su propio fondo y se lee. */
    variant?: 'outline' | 'subtle'
}>(), {
    size: 'sm',
    variant: 'outline',
})
</script>

<template>
    <UBadge
        label="Demo"
        icon="i-lucide-flask-conical"
        color="warning"
        :variant="props.variant"
        :size="props.size"
        class="shrink-0"
        title="Empresa de demostración: nada de ella sale a clientes ni a equipos reales"
        data-prueba="empresa-demo"
    />
</template>
