<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Historial de un punto de acceso (tablero `Pend1203AntenaMovimiento`, pestaña «Historial de la
 * antena»): un tramo por router, el más reciente primero, con quién lo movió, por qué y el enlace a
 * su movimiento (`GET /puntos-acceso/:id/historial`, `red_acceso.ver`). Debajo, los movimientos del
 * punto con su resultado, para llegar a uno viejo (`GET /puntos-acceso/:id/movimientos`).
 */
const props = defineProps<{
    puntoId: number
}>()

const { puede } = usePermisos()
const tramos = shallowRef<TramoRouterPunto[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

const movimientos = shallowRef<MovimientoPuntoAccesoResumen[] | null>(null)
const problemaMovimientos = ref<Problem | null>(null)

async function cargar() {
    cargando.value = true
    const [r, m] = await Promise.all([usePuntosAcceso().historial(props.puntoId), usePuntosAcceso().movimientos(props.puntoId)])
    cargando.value = false
    tramos.value = r.ok ? r.data : null
    problema.value = r.ok ? null : r.problema
    movimientos.value = m.ok ? m.data.data : null
    problemaMovimientos.value = m.ok ? null : m.problema
}

watch(() => props.puntoId, cargar, { immediate: true })

function periodo(tramo: TramoRouterPunto): string {
    return tramo.hasta ? `${formatearFechaHora(tramo.desde)} → ${formatearFechaHora(tramo.hasta)}` : `Desde ${formatearFechaHora(tramo.desde)}`
}
</script>

<template>
    <div
        class="flex flex-col"
        data-prueba="historial-punto"
    >
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <USkeleton
            v-else-if="!tramos"
            class="h-24 w-full"
        />
        <template v-else>
            <div
                v-for="tramo in tramos"
                :key="tramo.id"
                class="flex items-start gap-3 border-b border-(--ax-borde) py-3.5 last:border-b-0"
                data-prueba="tramo-punto"
            >
                <span class="pastilla-icono size-9 shrink-0 rounded-xl bg-(--ax-panel) text-muted">
                    <UIcon
                        name="i-lucide-server"
                        class="size-4"
                    />
                </span>
                <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="font-semibold text-highlighted">{{ tramo.router_nombre ?? 'Sin router' }}</span>
                        <UBadge
                            :label="tramo.hasta ? 'Anterior' : 'Actual'"
                            :icon="tramo.hasta ? 'i-lucide-radio-tower' : 'i-lucide-arrow-left-right'"
                            :color="tramo.hasta ? 'neutral' : 'info'"
                            variant="soft"
                            size="sm"
                        />
                    </div>
                    <span class="text-sm">{{ periodo(tramo) }}</span>
                    <span class="text-xs text-muted">
                        {{ [tramo.movido_por_nombre, tramo.motivo ? `«${tramo.motivo}»` : 'Sin motivo'].filter(Boolean).join(' · ') }}
                        <template v-if="tramo.movimiento_id && puede('red_acceso.ver')"> · <ULink
                            :to="`/red/acceso/movimientos/${tramo.movimiento_id}`"
                            class="text-primary"
                        >movimiento #{{ tramo.movimiento_id }}</ULink></template>
                    </span>
                </div>
            </div>
            <p class="pt-3 text-xs text-muted">
                Cada servicio guarda además su cambio de router e IP en su bitácora y en el historial de IP.
            </p>

            <h3 class="mt-5 mb-1 text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                Movimientos
            </h3>
            <ProblemaAlerta
                v-if="problemaMovimientos"
                :problema="problemaMovimientos"
                :reintentar="cargar"
                :reintentando="cargando"
            />
            <template v-else-if="movimientos">
                <ULink
                    v-for="m in movimientos"
                    :key="m.id"
                    :to="puede('red_acceso.ver') ? `/red/acceso/movimientos/${m.id}` : undefined"
                    class="flex items-start gap-3 border-b border-(--ax-borde) py-3 last:border-b-0"
                    data-prueba="movimiento-punto"
                >
                    <div class="flex min-w-0 flex-1 flex-col">
                        <span class="font-semibold text-highlighted">#{{ m.id }} · {{ m.de_router_nombre ?? 'Sin router' }} → {{ m.a_router_nombre ?? '—' }}</span>
                        <span class="text-xs text-muted">{{ formatearFechaHora(m.created_at) }}{{ m.iniciado_por_nombre ? ` · ${m.iniciado_por_nombre}` : '' }} · «{{ m.motivo }}» · {{ formatearEntero(m.movidos) }} de {{ formatearEntero(m.total) }} movidos</span>
                    </div>
                    <UBadge
                        :label="estadoMovimiento(m).label"
                        :icon="estadoMovimiento(m).icon"
                        :color="estadoMovimiento(m).color"
                        variant="soft"
                        size="sm"
                    />
                </ULink>
                <p
                    v-if="!movimientos.length"
                    class="text-sm text-muted"
                >
                    Nunca se movió de router.
                </p>
            </template>
        </template>
    </div>
</template>
