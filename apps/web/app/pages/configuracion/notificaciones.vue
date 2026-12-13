<script setup lang="ts">
import { destinoAvisos } from '~/utils/redireccionAvisos'

/**
 * Ruta vieja de «Canales de aviso»: lleva a Ajustes › Avisos › Canales (decisión del PM del 13 dic
 * 2026), con su canal y su empresa (`redireccionAvisos.ts`).
 */
definePageMeta({
    permiso: ['notificaciones.ver', 'notificaciones.ver_plantillas_iris'],
    redirect: to => destinoAvisos(to.path, to.query),
})
</script>

<template>
    <div />
</template>
