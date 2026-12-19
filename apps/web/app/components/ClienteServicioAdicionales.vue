<script setup lang="ts">
/**
 * Adicionales de un servicio en la pestaña Servicios del cliente (tablero `ServCliente`): hasta
 * `maximo` cápsulas («IP pública · cobrado Q 50.00»), «+N más» hacia la ficha del servicio y
 * «+ Adicional» al final. Si no se pudieron leer, lo dice con «Reintentar» (nunca «Sin adicionales»).
 */
const props = withDefaults(defineProps<{
    servicio: Servicio
    /** `undefined` antes de empezar a leer. */
    fila?: { cargando: boolean, lista: AdicionalServicioResumen[] | null }
    maximo?: number
    puedeAgregar?: boolean
    textoModalidad: (asignacion: AdicionalServicioResumen) => string
    /** En el teléfono, sin adicionales no se escribe «Sin adicionales» (solo «+ Adicional»). */
    ocultarVacio?: boolean
}>(), {
    fila: undefined,
    maximo: 3,
    puedeAgregar: false,
    ocultarVacio: false,
})

const emit = defineEmits<{
    agregar: []
    reintentar: []
}>()

const { enlace } = usePermisos()

const visibles = computed(() => props.fila?.lista?.slice(0, props.maximo) ?? [])
const restantes = computed(() => Math.max(0, (props.fila?.lista?.length ?? 0) - props.maximo))
</script>

<template>
    <div
        class="flex min-w-48 flex-wrap items-center gap-1.5"
        :data-prueba="`adicionales-servicio-${servicio.id}`"
    >
        <USkeleton
            v-if="!fila || (fila.cargando && !fila.lista)"
            class="h-6 w-36"
        />
        <template v-else-if="fila.lista === null">
            <span class="text-xs text-muted">No se pudieron leer los adicionales.</span>
            <UButton
                label="Reintentar"
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="link"
                size="xs"
                class="px-0"
                @click="emit('reintentar')"
            />
        </template>
        <template v-else>
            <span
                v-if="!fila.lista.length && !ocultarVacio"
                class="text-xs text-muted"
            >Sin adicionales</span>
            <UBadge
                v-for="asignacion in visibles"
                :key="asignacion.id"
                color="neutral"
                variant="outline"
                icon="i-lucide-tag"
                size="sm"
                class="max-w-full rounded-full"
                :data-prueba="`adicional-${asignacion.id}`"
            >
                <span class="truncate">{{ asignacion.nombre }}</span>
                <span class="shrink-0 text-[11px] font-normal text-muted">· {{ textoModalidad(asignacion) }}</span>
            </UBadge>
            <ULink
                v-if="restantes"
                :to="enlace(`/servicios/${servicio.id}`)"
                class="text-xs font-medium text-muted hover:text-primary"
            >
                +{{ restantes }} más
            </ULink>
        </template>
        <UButton
            v-if="puedeAgregar"
            label="Adicional"
            icon="i-lucide-plus"
            variant="link"
            size="xs"
            class="px-0"
            :data-prueba="`agregar-adicional-${servicio.id}`"
            @click="emit('agregar')"
        />
    </div>
</template>
