<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Resumen de «Red e IPs» del router (tablero `Redes1216RouterRed`): cuatro cifras arriba. IPv4 usadas
 * de las que se pueden entregar con su barra; redes llenas (agotadas y casi llenas); IPv6 listo o qué
 * falta; y la red de acceso (VLAN y servidores PPPoE, enlazados o no). Solo se pinta con datos
 * leídos: quien lo monta no lo muestra si el direccionamiento falló. La red de acceso se lee aparte:
 * si falla, su cifra dice «No se pudo leer» con «Reintentar».
 */
const props = defineProps<{
    datos: DireccionamientoRouter
    /** null: sin permiso o aún sin leer. */
    acceso: RedAccesoRouter | null
    accesoProblema: Problem | null
    accesoCargando: boolean
    /** «No usar IPv6 en este router»: la cifra dice «No se usa». */
    ipv6Apagado?: boolean
}>()

const emit = defineEmits<{
    reintentarAcceso: []
}>()

const { puede } = usePermisos()

const ipv4 = computed(() => resumenIpv4(redesDeClientes(props.datos.redes_ipv4)))
const aviso = computed(() => agruparAvisoIpv6(props.datos.planes))
const planesIpv6 = computed(() => props.datos.planes.filter(p => p.ipv6 !== null).length)

const ipv6 = computed(() => {
    if (props.ipv6Apagado) {
        return { titulo: 'No se usa', chip: null, detalle: null }
    }
    if (!planesIpv6.value) {
        return { titulo: 'Ningún plan la pide', chip: null, detalle: null }
    }
    if (!aviso.value) {
        return { titulo: 'Listo', chip: { etiqueta: `Listo para ${planesIpv6.value} ${planesIpv6.value === 1 ? 'plan' : 'planes'}`, color: 'success' as const, icono: 'i-lucide-check' }, detalle: null }
    }
    const sinBloque = !props.datos.bloques_ipv6.length
    return {
        titulo: aviso.value.principal.llenos ? 'Pools llenos' : 'Falta configurar',
        chip: { etiqueta: sinBloque ? 'Sin bloque' : (aviso.value.principal.llenos ? 'Llenos' : 'Faltan pools'), color: 'warning' as const, icono: 'i-lucide-triangle-alert' },
        detalle: `${aviso.value.planes} de ${planesIpv6.value} planes sin IPv6`,
    }
})

const acceso = computed(() => {
    const red = props.acceso
    if (!red) {
        return null
    }
    const sinRed = red.servidores_pppoe.filter(s => s.red_ipv4_id === null).length
    const enlazado = sinRed === 0 && red.servicios_sin_servidor === 0
    return {
        vlans: red.vlans.length,
        servidores: red.servidores_pppoe.length,
        chip: !red.servidores_pppoe.length
            ? null
            : enlazado
                ? { etiqueta: 'Todo enlazado', color: 'success' as const, icono: 'i-lucide-check' }
                : { etiqueta: sinRed ? `${sinRed} sin red` : `${formatearEntero(red.servicios_sin_servidor)} servicios sin servidor`, color: 'warning' as const, icono: 'i-lucide-triangle-alert' },
    }
})
</script>

<template>
    <div
        class="grid grid-cols-2 gap-2.5 lg:grid-cols-4"
        data-prueba="resumen-red"
    >
        <div class="flex min-w-0 flex-col gap-1.5 rounded-2xl bg-(--ax-panel) px-3.5 py-2.5">
            <span class="flex items-center gap-1.5 text-xs font-semibold text-muted">
                <UIcon
                    name="i-lucide-network"
                    class="size-3.5"
                />IPv4
            </span>
            <span class="text-lg font-bold text-highlighted tabular-nums sm:text-xl">
                {{ formatearEntero(ipv4.usadas) }} <small class="text-xs font-medium text-muted">de {{ formatearEntero(ipv4.total) }}<span class="hidden sm:inline">{{ ' usadas' }}</span></small>
            </span>
            <UProgress
                :model-value="Math.min(100, ipv4.porcentaje)"
                size="sm"
                class="hidden sm:block"
                :aria-label="`IPv4: ${Math.round(ipv4.porcentaje)} % en uso`"
            />
        </div>

        <div class="flex min-w-0 flex-col gap-1.5 rounded-2xl bg-(--ax-panel) px-3.5 py-2.5">
            <span class="flex items-center gap-1.5 text-xs font-semibold text-muted">
                <UIcon
                    name="i-lucide-triangle-alert"
                    class="size-3.5"
                /><span class="sm:hidden">Llenas</span><span class="hidden sm:inline">Redes llenas</span>
            </span>
            <span class="text-lg font-bold text-highlighted tabular-nums sm:text-xl">
                {{ ipv4.agotadas + ipv4.casiLlenas }} <small class="text-xs font-medium text-muted">de {{ ipv4.redes }}<span class="hidden sm:inline">{{ ipv4.redes === 1 ? ' red' : ' redes' }}</span></small>
            </span>
            <span
                v-if="ipv4.agotadas || ipv4.casiLlenas"
                class="hidden flex-wrap gap-1.5 sm:flex"
            >
                <UBadge
                    v-if="ipv4.agotadas"
                    :label="`${ipv4.agotadas} ${ipv4.agotadas === 1 ? 'agotada' : 'agotadas'}`"
                    icon="i-lucide-circle-x"
                    color="error"
                    variant="subtle"
                    size="sm"
                    class="rounded-full"
                />
                <UBadge
                    v-if="ipv4.casiLlenas"
                    :label="`${ipv4.casiLlenas} casi ${ipv4.casiLlenas === 1 ? 'llena' : 'llenas'}`"
                    icon="i-lucide-triangle-alert"
                    color="warning"
                    variant="subtle"
                    size="sm"
                    class="rounded-full"
                />
            </span>
        </div>

        <div
            class="flex min-w-0 flex-col gap-1.5 rounded-2xl bg-(--ax-panel) px-3.5 py-2.5"
            data-prueba="resumen-ipv6"
        >
            <span class="flex items-center gap-1.5 text-xs font-semibold text-muted">
                <UIcon
                    name="i-lucide-globe"
                    class="size-3.5"
                />IPv6
            </span>
            <span
                class="text-sm font-bold sm:text-base"
                :class="ipv6.chip?.color === 'warning' ? 'text-warning sm:text-highlighted' : 'text-highlighted'"
            >{{ ipv6.titulo }}</span>
            <span
                v-if="ipv6.chip"
                class="hidden flex-wrap items-center gap-1.5 sm:flex"
            >
                <UBadge
                    :label="ipv6.chip.etiqueta"
                    :icon="ipv6.chip.icono"
                    :color="ipv6.chip.color"
                    variant="subtle"
                    size="sm"
                    class="rounded-full"
                />
                <span
                    v-if="ipv6.detalle"
                    class="text-xs text-muted"
                >{{ ipv6.detalle }}</span>
            </span>
        </div>

        <div
            class="flex min-w-0 flex-col gap-1.5 rounded-2xl bg-(--ax-panel) px-3.5 py-2.5"
            data-prueba="resumen-acceso"
        >
            <span class="flex items-center gap-1.5 text-xs font-semibold text-muted">
                <UIcon
                    name="i-lucide-sliders-horizontal"
                    class="size-3.5"
                /><span class="sm:hidden">Acceso</span><span class="hidden sm:inline">Red de acceso</span>
            </span>
            <template v-if="!puede('red_acceso.ver')">
                <span class="text-sm text-muted">Sin permiso para verla</span>
            </template>
            <template v-else-if="accesoProblema">
                <span class="text-sm text-muted">No se pudo leer</span>
                <UButton
                    label="Reintentar"
                    icon="i-lucide-refresh-cw"
                    variant="link"
                    size="xs"
                    class="self-start px-0"
                    :loading="accesoCargando"
                    @click="emit('reintentarAcceso')"
                />
            </template>
            <USkeleton
                v-else-if="!acceso"
                class="h-6 w-24"
            />
            <template v-else>
                <span class="text-lg font-bold text-highlighted tabular-nums sm:text-xl">
                    {{ acceso.vlans }} <small class="text-xs font-medium text-muted">VLAN<span class="hidden sm:inline">{{ ` · ${acceso.servidores} ${acceso.servidores === 1 ? 'servidor' : 'servidores'} PPPoE` }}</span></small>
                </span>
                <span
                    v-if="acceso.chip"
                    class="hidden sm:flex"
                >
                    <UBadge
                        :label="acceso.chip.etiqueta"
                        :icon="acceso.chip.icono"
                        :color="acceso.chip.color"
                        variant="subtle"
                        size="sm"
                        class="rounded-full"
                    />
                </span>
            </template>
        </div>
    </div>
</template>
