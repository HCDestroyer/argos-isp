<script setup lang="ts">
/**
 * 4 · Importando (tablero `Pend1203ImportarProgreso`): las fases con su avance; la isla dinámica
 * lleva el mismo avance a cualquier pantalla. Si se detuvo: el motivo, «nada se guardó» y
 * «Reintentar». `total` null = barra indeterminada.
 */
const props = defineProps<{
    corrida: CorridaImportacion
    reintentando: boolean
}>()

const emit = defineEmits<{ reintentar: [] }>()

const fallida = computed(() => props.corrida.estado === 'fallida')
const porcentaje = computed(() => (props.corrida.fase_total ? Math.round(((props.corrida.fase_hechos ?? 0) / props.corrida.fase_total) * 100) : null))
</script>

<template>
    <section
        class="surface-card flex min-w-0 flex-col overflow-hidden rounded-isla lg:min-h-0"
        data-prueba="importar-avance"
        :data-estado="corrida.estado"
    >
        <header class="flex flex-wrap items-start gap-3 border-b border-(--ax-borde) p-4">
            <div class="flex min-w-0 flex-1 flex-col">
                <h2 class="text-base font-bold text-highlighted">
                    4 · {{ fallida ? 'Se detuvo' : 'Importando' }}
                </h2>
                <p class="text-meta text-muted">
                    Empezó {{ formatearFechaHora(corrida.iniciada_en ?? corrida.creada_en) }} · corrida #{{ corrida.id }}
                </p>
            </div>
            <UBadge
                :label="estadoCorrida(corrida).label"
                :icon="estadoCorrida(corrida).icon"
                :color="estadoCorrida(corrida).color"
                variant="soft"
            />
        </header>
        <div class="grid min-h-0 flex-1 gap-5 overflow-y-auto p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <ol class="flex flex-col gap-1">
                <li
                    v-for="(f, i) in FASES_IMPORTAR"
                    :key="f.fase"
                    class="flex items-center gap-3 rounded-xl px-3 py-2.5"
                    :class="estadoFase(corrida, f.fase) === 'actual' ? 'bg-primary/8' : ''"
                    :data-fase="f.fase"
                    :data-estado="estadoFase(corrida, f.fase)"
                >
                    <span
                        class="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                        :class="{
                            'bg-(--ax-success-fondo) text-success': estadoFase(corrida, f.fase) === 'hecha',
                            'bg-primary text-inverted': estadoFase(corrida, f.fase) === 'actual' && !fallida,
                            'bg-(--ax-error-fondo) text-error': estadoFase(corrida, f.fase) === 'actual' && fallida,
                            'bg-(--ax-panel) text-muted': estadoFase(corrida, f.fase) === 'espera',
                        }"
                    >
                        <UIcon
                            v-if="estadoFase(corrida, f.fase) === 'hecha'"
                            name="i-lucide-check"
                            class="size-3.5"
                        />
                        <UIcon
                            v-else-if="estadoFase(corrida, f.fase) === 'actual'"
                            :name="fallida ? 'i-lucide-x' : 'i-lucide-refresh-cw'"
                            class="size-3.5"
                        />
                        <template v-else>{{ i + 1 }}</template>
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col">
                        <span class="font-semibold text-highlighted">{{ f.titulo }}</span>
                        <span class="truncate text-xs text-muted">
                            <template v-if="estadoFase(corrida, f.fase) === 'actual'">
                                {{ corrida.fase_total !== null && corrida.fase_hechos !== null ? `${formatearEntero(corrida.fase_hechos)} de ${formatearEntero(corrida.fase_total)}` : (corrida.fase_detalle ?? 'En curso') }}{{ corrida.fase_detalle && corrida.fase_total !== null ? ` · ${corrida.fase_detalle}` : '' }}
                            </template>
                            <template v-else>{{ estadoFase(corrida, f.fase) === 'hecha' ? 'Hecha' : 'En espera' }}</template>
                        </span>
                        <UProgress
                            v-if="estadoFase(corrida, f.fase) === 'actual' && !fallida"
                            :model-value="porcentaje"
                            size="xs"
                            class="mt-1.5"
                        />
                    </span>
                </li>
            </ol>
            <div class="flex flex-col gap-3">
                <UAlert
                    v-if="fallida"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-circle-alert"
                    :title="`Se detuvo: ${corrida.error?.mensaje ?? 'no se pudo terminar'}`"
                    description="Nada se guardó. Puedes correrla otra vez."
                    :actions="[{ label: 'Reintentar', icon: 'i-lucide-refresh-cw', color: 'error', variant: 'outline', loading: reintentando, onClick: () => emit('reintentar') }]"
                    data-prueba="importar-detenida"
                />
                <UAlert
                    v-else
                    color="info"
                    variant="subtle"
                    icon="i-lucide-info"
                    title="Puedes seguir trabajando."
                    description="El avance va en la isla de abajo y te sigue a cualquier pantalla. Si cierras el navegador, la importación sigue en el servidor."
                />
                <UAlert
                    color="success"
                    variant="subtle"
                    icon="i-lucide-shield-check"
                    title="Todo o nada."
                    description="Hasta que termine no se ve nada nuevo en Argos. Si falla, no queda nada a medias y puedes correrla otra vez."
                />
            </div>
        </div>
    </section>
</template>
