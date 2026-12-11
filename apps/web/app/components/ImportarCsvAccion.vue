<script setup lang="ts">
/**
 * La acción de la fila de un archivo (tablero `Pend1210ImportarCsvConexion`): «Subir» (contorno si es
 * obligatorio y falta, enlace si es opcional), «Cambiar» si está listo, «Subir otra vez» si le faltan
 * columnas, «Ver» las filas con problemas y «Reintentar» si la API falló. Subir abre el diálogo de
 * archivos de `UFileUpload` (sin `<input>` propio).
 */
const props = defineProps<{
    entidad: EntidadArchivo
    estado: ClaveEstadoArchivo
    disabled?: boolean
}>()

const emit = defineEmits<{ subir: [archivo: File], reintentar: [], ver: [] }>()

const elegido = ref<File | null>(null)
watch(elegido, (archivo) => {
    if (archivo) {
        emit('subir', archivo)
        elegido.value = null
    }
})

const boton = computed<{ label: string, icon?: string, variant: 'outline' | 'link', accion: 'subir' | 'reintentar' | 'ver' } | null>(() => {
    switch (props.estado) {
        case 'subiendo':
            return null
        case 'error':
            return { label: 'Reintentar', icon: 'i-lucide-refresh-cw', variant: 'outline', accion: 'reintentar' }
        case 'falta':
            return { label: 'Subir', icon: 'i-lucide-upload', variant: 'outline', accion: 'subir' }
        case 'sin_subir':
            return { label: 'Subir', variant: 'link', accion: 'subir' }
        case 'faltan_columnas':
            return { label: 'Subir otra vez', icon: 'i-lucide-upload', variant: 'outline', accion: 'subir' }
        case 'filas_problemas':
            return { label: 'Ver', variant: 'link', accion: 'ver' }
        default:
            return { label: 'Cambiar', variant: 'link', accion: 'subir' }
    }
})
</script>

<template>
    <span
        class="inline-flex items-center justify-end gap-1"
        :data-prueba="`csv-accion-${props.entidad.entidad}`"
    >
        <UButton
            v-if="boton && boton.accion !== 'subir'"
            :label="boton.label"
            :icon="boton.icon"
            :color="boton.variant === 'outline' ? 'neutral' : 'primary'"
            :variant="boton.variant"
            size="sm"
            :disabled="props.disabled && boton.accion === 'reintentar'"
            :aria-label="`${boton.label} · ${props.entidad.archivo}`"
            @click="boton.accion === 'ver' ? emit('ver') : emit('reintentar')"
        />
        <UFileUpload
            v-if="boton && (boton.accion === 'subir' || props.estado === 'error')"
            v-slot="{ open }"
            v-model="elegido"
            reset
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            :preview="false"
            :disabled="props.disabled"
            class="inline-flex"
            :data-prueba="`csv-subir-${props.entidad.entidad}`"
        >
            <UButton
                :label="boton.accion === 'subir' ? boton.label : 'Cambiar'"
                :icon="boton.accion === 'subir' ? boton.icon : undefined"
                :color="boton.accion === 'subir' && boton.variant === 'outline' ? 'neutral' : 'primary'"
                :variant="boton.accion === 'subir' ? boton.variant : 'link'"
                size="sm"
                :disabled="props.disabled"
                :aria-label="`${boton.accion === 'subir' ? boton.label : 'Cambiar'} · ${props.entidad.archivo}`"
                @click="open()"
            />
        </UFileUpload>
    </span>
</template>
