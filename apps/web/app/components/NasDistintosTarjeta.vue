<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «Clientes que entran por otro router» (RADIUS-9, A2): `GET /red/nas-distintos?dias=7` con el modo
 * vigente (`RADIUS_NAS_MODO`), la lista por router del servicio con los NAS por los que entraron y el
 * enlace a sus servicios. Con `modo: registrar` y la lista vacía, el aviso de que ya se puede pasar a
 * `rechazar`. Sin tablero: patrón de `RoutersDuplicadosAviso` (decisiones-pm.md, 25 dic 2026).
 *
 * En la lista de routers va siempre (el modo es de toda la instalación). En la ficha (`routerId`) solo
 * aparece si ese router tiene clientes que entraron por otro, o si la lectura falló.
 */
const props = defineProps<{
    routerId?: number
}>()

const DIAS = 7

const { enlace, puede } = usePermisos()
const datos = shallowRef<NasDistintos | null>(null)
const cargando = ref(false)
const problema = ref<Problem | null>(null)

async function cargar() {
    // la página que la usa ya pide `routers.ver` (el permiso del endpoint)
    if (!puede('routers.ver')) {
        return
    }
    cargando.value = true
    problema.value = null
    const resultado = await useRed().nasDistintos(DIAS)
    cargando.value = false
    datos.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
}

onMounted(cargar)
defineExpose({ cargar })

const filas = computed(() => (datos.value?.data ?? []).filter(f => props.routerId === undefined || f.router_id === props.routerId))
const servicios = computed(() => filas.value.reduce((total, f) => total + f.servicios, 0))
const modo = computed(() => (datos.value ? MODOS_NAS[datos.value.modo] : null))
const listoParaRechazar = computed(() => datos.value?.modo === 'registrar' && props.routerId === undefined && datos.value.data.length === 0)
const visible = computed(() => puede('routers.ver') && (props.routerId === undefined || Boolean(problema.value) || filas.value.length > 0))

function nombresNas(fila: NasDistintos['data'][number]): string {
    return fila.nas.map(n => n.router_nombre ?? `Router ${n.router_id}`).join(', ')
}
</script>

<template>
    <section
        v-if="visible"
        class="surface-card flex min-w-0 flex-col gap-3 rounded-2xl p-4"
        data-prueba="nas-distintos"
    >
        <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="flex min-w-0 items-start gap-3">
                <UIcon
                    name="i-lucide-shuffle"
                    class="mt-0.5 size-5 shrink-0 text-muted"
                />
                <div class="flex min-w-0 flex-col gap-0.5">
                    <h2 class="text-sm font-semibold text-highlighted">
                        Clientes que entran por otro router
                    </h2>
                    <p
                        v-if="datos"
                        class="text-xs text-muted"
                        data-prueba="nas-distintos-resumen"
                    >
                        {{ tituloNasDistintos(servicios, datos.dias) }}<template v-if="servicios">
                            · últimos {{ datos.dias }} días
                        </template>
                    </p>
                </div>
            </div>
            <UBadge
                v-if="modo"
                :label="modo.etiqueta"
                :icon="modo.icono"
                :color="modo.color"
                :title="modo.descripcion"
                variant="subtle"
                class="rounded-full"
                data-prueba="nas-distintos-modo"
            />
        </div>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
            data-prueba="nas-distintos-error"
        />
        <USkeleton
            v-else-if="!datos"
            class="h-10 w-full"
        />
        <template v-else>
            <p
                v-if="modo && (filas.length || datos.modo === 'registrar')"
                class="text-xs text-muted"
            >
                {{ modo.descripcion }}
            </p>
            <ul
                v-if="filas.length"
                class="flex flex-col"
                data-prueba="nas-distintos-lista"
            >
                <li
                    v-for="fila in filas"
                    :key="fila.router_id"
                    class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-(--ax-borde) py-2.5 first:border-t-0"
                    :data-prueba="`nas-distinto-${fila.router_id}`"
                >
                    <div class="flex min-w-0 flex-col gap-0.5">
                        <span class="flex flex-wrap items-center gap-2 text-sm">
                            <ULink
                                v-if="routerId === undefined && enlace(`/routers/${fila.router_id}`)"
                                :to="enlace(`/routers/${fila.router_id}`)"
                                class="font-medium text-highlighted underline-offset-2 hover:underline"
                            >{{ fila.router_nombre }}</ULink>
                            <span
                                v-else
                                class="font-medium text-highlighted"
                            >{{ fila.router_nombre }}</span>
                            <UBadge
                                v-if="fila.permitir_otros_nas"
                                label="Otros NAS permitidos"
                                icon="i-lucide-check"
                                color="neutral"
                                variant="outline"
                                size="sm"
                            />
                        </span>
                        <span class="text-xs text-muted">
                            {{ enPlural(fila.servicios, 'servicio', 'servicios') }} · entraron por {{ nombresNas(fila) }} · último {{ haceCuanto(fila.ultimo) }}
                        </span>
                    </div>
                    <UButton
                        v-if="enlace(`/servicios?router=${fila.router_id}`)"
                        :to="enlace(`/servicios?router=${fila.router_id}`)"
                        label="Ver servicios"
                        icon="i-lucide-list"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="rounded-full"
                        :aria-label="`Ver los servicios de ${fila.router_nombre}`"
                    />
                </li>
            </ul>
            <p
                v-if="filas.length && datos.modo === 'registrar'"
                class="text-xs text-muted"
            >
                Antes de activar el bloqueo, corrige el router de esos servicios o enciende «Permitir clientes de otros NAS» en el router que los atiende.
            </p>
            <UAlert
                v-if="listoParaRechazar"
                color="success"
                variant="subtle"
                icon="i-lucide-shield-check"
                data-prueba="nas-distintos-listo"
            >
                <template #description>
                    Ya se puede activar el bloqueo: cambia
                    <code class="rounded bg-elevated px-1 py-0.5 font-mono text-xs text-highlighted">{{ PASO_A_RECHAZAR.variable }}</code>
                    y corre
                    <code class="rounded bg-elevated px-1 py-0.5 font-mono text-xs text-highlighted">{{ PASO_A_RECHAZAR.comando }}</code>.
                </template>
            </UAlert>
        </template>
    </section>
</template>
