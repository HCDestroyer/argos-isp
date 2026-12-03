<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «Traídas» de una cuenta de SmartOLT (tablero PlanSmartoltImportarEntrada, «Con traídas»): cuándo y
 * quién, qué hizo, su estado y si aún se puede deshacer (solo la última, mientras nada de lo creado
 * se use) o por qué ya no. «Deshacer…» abre su resultado, donde está la simulación y la confirmación.
 * Arriba a la derecha, «Omitidos siempre (N) · volver a sugerir».
 */
const props = defineProps<{ instanciaId: number }>()

const api = useSmartoltTraida()
const traidas = shallowRef<ResumenTraida[] | null>(null)
const omitidos = ref<number | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const omitidosAbierto = ref(false)

async function cargar() {
    cargando.value = true
    const [t, o] = await Promise.all([api.listarTraidas(props.instanciaId), api.listarOmitidos(props.instanciaId)])
    cargando.value = false
    traidas.value = t.ok ? t.data : null
    problema.value = t.ok ? null : t.problema
    omitidos.value = o.ok ? o.data.length : null
}

onMounted(cargar)

function que(t: ResumenTraida): string {
    const partes = [
        t.totales.hecho ? `${t.totales.hecho} hechos` : null,
        t.totales.omitido ? `${t.totales.omitido} omitidos` : null,
        t.totales.deshecho ? `${t.totales.deshecho} deshechos` : null,
        t.totales.pendiente ? `${t.totales.pendiente} pendientes` : null,
    ].filter(Boolean)
    return partes.join(' · ') || 'Nada'
}

function estado(t: ResumenTraida): { etiqueta: string, icono: string, color: 'success' | 'warning' | 'info' | 'neutral' } {
    if (t.deshecha_en) {
        return { etiqueta: 'Deshecha', icono: 'i-lucide-undo-2', color: 'neutral' }
    }
    if (t.estado === 'en_proceso') {
        return { etiqueta: 'En curso', icono: 'i-lucide-loader', color: 'info' }
    }
    if (t.estado === 'con_fallos') {
        return { etiqueta: `${t.totales.fallido} ${t.totales.fallido === 1 ? 'falló' : 'fallaron'}`, icono: 'i-lucide-triangle-alert', color: 'warning' }
    }
    return { etiqueta: 'Completa', icono: 'i-lucide-check', color: 'success' }
}

const enlace = (t: ResumenTraida) => `/configuracion/integraciones/smartolt/${props.instanciaId}/traer?traida=${t.id}`
</script>

<template>
    <section
        v-if="problema || (traidas && traidas.length) || omitidos"
        class="flex min-w-0 flex-col rounded-2xl border border-(--ax-borde)"
        data-prueba="traidas-cuenta"
    >
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-(--ax-borde) px-4 py-3">
            <span class="text-xs font-semibold tracking-wide text-muted uppercase">Traídas</span>
            <UButton
                v-if="omitidos"
                :label="`Omitidos siempre (${omitidos}) · volver a sugerir`"
                icon="i-lucide-eye-off"
                variant="link"
                class="p-0"
                data-prueba="omitidos-abrir"
                @click="omitidosAbierto = true"
            />
        </div>
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
            class="m-4"
        />
        <p
            v-else-if="traidas && !traidas.length"
            class="px-4 py-4 text-sm text-muted"
        >
            Todavía no se ha traído nada de esta cuenta.
        </p>
        <div
            v-else-if="traidas"
            role="table"
            aria-label="Traídas de esta cuenta"
            class="contents"
        >
            <div
                role="row"
                class="hidden grid-cols-[10rem_minmax(0,1fr)_9rem_minmax(0,1.3fr)] gap-3 bg-(--ax-cabecera-tabla) px-4 py-2 text-xs font-semibold tracking-wide text-muted uppercase md:grid"
            >
                <span role="columnheader">Cuándo</span>
                <span role="columnheader">Qué</span>
                <span role="columnheader">Estado</span>
                <span role="columnheader">Deshacer</span>
            </div>
            <div
                v-for="t in traidas"
                :key="t.id"
                role="row"
                class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t border-(--ax-borde) px-4 py-3 md:grid-cols-[10rem_minmax(0,1fr)_9rem_minmax(0,1.3fr)]"
                :data-traida="t.id"
            >
                <div
                    role="cell"
                    class="min-w-0"
                >
                    <ULink
                        :to="enlace(t)"
                        class="font-semibold text-highlighted"
                    >
                        {{ conMayuscula(cuandoFue(t.creada_en)) }}
                    </ULink>
                    <p class="truncate text-xs text-muted">
                        {{ t.creada_por?.nombre ?? 'Sistema' }}
                    </p>
                </div>
                <div
                    role="cell"
                    class="text-sm max-md:order-3 max-md:col-span-2"
                >
                    {{ que(t) }}
                </div>
                <div role="cell">
                    <UBadge
                        :label="estado(t).etiqueta"
                        :icon="estado(t).icono"
                        :color="estado(t).color"
                        variant="subtle"
                    />
                </div>
                <div
                    role="cell"
                    class="flex flex-wrap items-center gap-2 max-md:order-4 max-md:col-span-2"
                >
                    <template v-if="t.deshacer.posible">
                        <UButton
                            label="Deshacer…"
                            icon="i-lucide-undo-2"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            :to="enlace(t)"
                            :data-prueba="`deshacer-${t.id}`"
                        />
                        <span class="text-xs text-muted">{{ t.deshacer.conservados ? `${t.deshacer.conservados} ya se usan y se quedan` : 'nada se usó todavía' }}</span>
                    </template>
                    <span
                        v-else
                        class="flex items-start gap-1 text-xs text-muted"
                    >
                        <UIcon
                            name="i-lucide-lock"
                            class="mt-0.5 size-3.5 shrink-0"
                        />Ya no: {{ t.deshacer.motivo }}
                    </span>
                </div>
            </div>
        </div>

        <SmartoltOmitidosModal
            v-model:open="omitidosAbierto"
            :instancia-id="props.instanciaId"
            @cambio="cargar"
        />
    </section>
</template>
