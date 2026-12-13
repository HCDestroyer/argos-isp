<script setup lang="ts">
import { destinoAvisos } from '~/utils/redireccionAvisos'

/**
 * Ruta de la propuesta del 12 dic («Plantillas de WhatsApp de Iris», pantalla propia que el PM no
 * aprobó), por si quedó en algún enlace: lleva a Ajustes › Avisos › Canales › WhatsApp por Iris.
 */
definePageMeta({
    permiso: ['notificaciones.ver', 'notificaciones.ver_plantillas_iris'],
    redirect: to => destinoAvisos(to.path, to.query),
})
</script>

<template>
    <div />
</template>
