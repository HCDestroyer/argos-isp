<script setup lang="ts">
/**
 * Alta de un servicio sin salir de la ficha del cliente (tablero ServAlta, 17 dic 2026): el mismo formulario de `/servicios/nuevo`
 * en un panel lateral. Al crear, se cierra y avisa al padre para recargar sus servicios.
 */
const props = defineProps<{
    cliente: Cliente
}>()

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    creado: [servicio: Servicio]
}>()

const { empresaId, nombre: nombreEmpresa } = useEmpresaActiva()

/** «Ana Lucía Morales · Redes del Valle» (tablero ServAlta). */
const descripcion = computed(() => [props.cliente.nombre, empresaId.value ? nombreEmpresa(empresaId.value) : null].filter(Boolean).join(' · '))

function alCrear(servicio: Servicio) {
    abierto.value = false
    emit('creado', servicio)
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        title="Nuevo servicio"
        :description="descripcion"
        :ui="{ content: 'w-full sm:max-w-2xl' }"
    >
        <template #body>
            <ServicioAltaFormulario
                v-if="abierto"
                :cliente="cliente"
                compacto
                @creado="alCrear"
                @cancelar="abierto = false"
            />
        </template>
    </USlideover>
</template>
