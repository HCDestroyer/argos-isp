<script setup lang="ts">
import { destinoAvisos } from '~/utils/redireccionAvisos'

/**
 * Ruta vieja de «Plantillas de avisos»: lleva a Ajustes › Avisos en la pestaña que corresponde
 * (`?tab=plantillas` → Avisos y textos; recordatorios; envíos con sus filtros), decisión del PM del
 * 13 dic 2026 (`redireccionAvisos.ts`).
 */
definePageMeta({
    permiso: ['notificaciones.ver', 'notificaciones.ver_plantillas_iris'],
    redirect: to => destinoAvisos(to.path, to.query),
})
</script>

<template>
    <div />
</template>
