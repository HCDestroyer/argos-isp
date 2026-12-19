<script setup lang="ts">
/**
 * Por qué coincidió un cliente con la caja de búsqueda (tablero `Busqueda1216Simple`): la etiqueta
 * de la API («Dirección», «Servicio S-000530», «Factura», «Recibo»…) con su ícono y el texto con la
 * parte buscada resaltada. Lo sensible ya viene enmascarado (`***`).
 */
const props = defineProps<{
    coincidencia: CoincidenciaCliente
    busqueda: string
}>()

const ICONOS: Partial<Record<CoincidenciaCliente['campo'], string>> = {
    direccion: 'i-lucide-map-pin',
    referencia: 'i-lucide-map-pin',
    servicio_direccion: 'i-lucide-map-pin',
    servicio_referencia: 'i-lucide-map-pin',
    factura: 'i-lucide-receipt-text',
    recibo: 'i-lucide-banknote',
    telefono: 'i-lucide-phone',
    movil: 'i-lucide-smartphone',
    email: 'i-lucide-mail',
    nit_cui: 'i-lucide-id-card',
    user_ppp: 'i-lucide-key-round',
    ip: 'i-lucide-network',
}

const partes = computed(() => partesResaltadas(props.coincidencia.texto, props.busqueda))
</script>

<template>
    <span
        class="flex min-w-0 items-center gap-1.5"
        data-prueba="coincidencia"
    >
        <UBadge
            :label="coincidencia.etiqueta"
            :icon="ICONOS[coincidencia.campo] ?? 'i-lucide-search'"
            color="primary"
            variant="soft"
            size="sm"
            class="shrink-0"
        />
        <span
            class="truncate text-sm text-default"
            :title="coincidencia.texto"
        >
            <template
                v-for="(parte, indice) in partes"
                :key="indice"
            >
                <mark
                    v-if="parte.resaltado"
                    class="rounded-sm bg-(--ax-warning-fondo) px-0.5 font-semibold text-highlighted"
                >{{ parte.texto }}</mark>
                <template v-else>{{ parte.texto }}</template>
            </template>
        </span>
    </span>
</template>
