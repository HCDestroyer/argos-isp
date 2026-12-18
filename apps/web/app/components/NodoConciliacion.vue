<script setup lang="ts">
/**
 * Pestaña «Conciliación» de Nodo (tablero `TvNodo`, `{"t":"conciliacion"}`): las corridas con su
 * resultado, los contadores y los ejemplos de la elegida y «Conciliar ahora» sin confirmación (solo
 * vuelve a mandar lo que no coincide; pregunta 2 del PM). El avance va en la isla (◆5: `total` o
 * `lotes_total`); 409 `conciliacion_en_curso` si ya corre una. Apagada si Nodo está apagado. Los
 * abonados que solo están en Nodo se muestran sin botón (pregunta 5).
 */
const props = defineProps<{
    /** Nodo apagado o sin configurar: no se puede conciliar. */
    apagado: boolean
}>()

const { puede } = usePermisos()
const toast = useToast()
/** Teléfono (`TvNodoMovil`, `{"p":"conciliacion|corrida"}`): la lista y, al tocar una, su pantalla. */
const telefono = useTelefono()
const enDetalle = ref(false)
function elegir(id: number) {
    elegidaId.value = id
    enDetalle.value = true
}

/** La lista pide `nodo.ver` o `nodo.conciliar` (soporte concilia sin ver la conexión). */
const puedeVerCorridas = computed(() => puede('nodo.ver') || puede('nodo.conciliar'))
const corridas = usePaginacionCursor<ConciliacionNodo>(cursor => useNodo().conciliaciones(cursor, 20))
const elegidaId = ref<number | null>(null)
const elegida = computed(() => corridas.filas.value.find(c => c.id === elegidaId.value) ?? corridas.filas.value[0] ?? null)

async function cargar() {
    if (!puedeVerCorridas.value) {
        return
    }
    await corridas.recargar()
    const enCurso = corridas.filas.value.find(c => c.estado === 'en_curso')
    if (enCurso) {
        seguir(enCurso.id)
    }
}
onMounted(cargar)

/** Lee la corrida en la lista (no hay lectura de una sola) hasta que termina. */
function seguir(id: number) {
    seguirProcesoIsla<ConciliacionNodo | null>({
        texto: 'Conciliando con Nodo ·',
        unidad: 'servicios',
        leer: async () => {
            const r = await useNodo().conciliaciones(undefined, 20)
            return r.ok ? { ok: true, data: r.data.data.find(c => c.id === id) ?? null } : r
        },
        // Con `total` cuenta servicios; si no, lotes; sin ninguno (corrida vieja), solo el punto.
        avance: c => ({ hechos: c?.total ? c.revisados : (c?.lotes ?? 0), total: c?.total ?? c?.lotes_total ?? 0, terminado: !c || c.estado !== 'en_curso' }),
        resultado: c => (c ? `${ESTADOS_CONCILIACION_NODO[c.estado].etiqueta} · ${resumenConciliacionNodo(c)}` : 'Listo'),
        alTerminar: () => void corridas.recargar(),
    })
}

const conciliando = ref(false)
async function conciliar() {
    conciliando.value = true
    const resultado = await useNodo().conciliar(nuevaClaveIdempotencia())
    conciliando.value = false
    if (!resultado.ok) {
        const enCurso = resultado.problema.type.endsWith(':conciliacion_en_curso')
        toast.add({
            title: enCurso ? 'Ya hay una conciliación corriendo' : 'No se pudo conciliar',
            description: enCurso ? 'Espera a que termine; su avance está abajo.' : (resultado.problema.detail ?? resultado.problema.title),
            color: enCurso ? 'warning' : 'error',
            icon: enCurso ? 'i-lucide-loader' : 'i-lucide-circle-x',
        })
        if (enCurso) {
            await cargar()
        }
        return
    }
    elegidaId.value = resultado.data.id
    await corridas.recargar()
    if (resultado.data.estado === 'en_curso') {
        seguir(resultado.data.id)
    }
    else {
        toast.add({ title: 'Conciliación lista', description: resumenConciliacionNodo(resultado.data), color: 'success', icon: 'i-lucide-check' })
    }
}

function cuando(c: ConciliacionNodo): string {
    return formatearFechaHora(c.iniciada_en)
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-3"
        data-prueba="nodo-conciliacion"
    >
        <div class="flex flex-wrap items-start gap-3">
            <p class="min-w-60 flex-1 text-sm text-muted">
                Argos compara lo que tiene cada servicio con TV contra lo que tiene Nodo y manda otra vez lo que no coincide. Corre <b class="text-highlighted">cada noche a las 02:50</b>. Los abonados propios de Nodo no entran.
            </p>
            <UTooltip
                v-if="!telefono"
                :text="props.apagado ? 'Nodo está apagado o sin configurar' : ''"
                :disabled="!props.apagado"
            >
                <UButton
                    v-if="puede('nodo.conciliar')"
                    label="Conciliar ahora"
                    icon="i-lucide-scale"
                    class="glow-brand"
                    :disabled="props.apagado"
                    :loading="conciliando"
                    data-prueba="nodo-conciliar"
                    @click="conciliar"
                />
            </UTooltip>
        </div>

        <PanelBarraAccion
            v-if="telefono && !enDetalle && puede('nodo.conciliar')"
            estirar
        >
            <UButton
                label="Conciliar ahora"
                icon="i-lucide-scale"
                size="lg"
                class="glow-brand justify-center rounded-full"
                :disabled="props.apagado"
                :loading="conciliando"
                data-prueba="nodo-conciliar"
                @click="conciliar"
            />
        </PanelBarraAccion>
        <ProblemaAlerta
            v-if="corridas.problema.value"
            :problema="corridas.problema.value"
            :reintentar="cargar"
            :reintentando="corridas.cargando.value"
        />
        <div
            v-else-if="corridas.cargando.value && !corridas.filas.value.length"
            class="flex flex-col gap-2"
        >
            <USkeleton class="h-16 w-full" />
            <USkeleton class="h-40 w-full" />
        </div>
        <p
            v-else-if="!corridas.filas.value.length"
            class="py-6 text-center text-sm text-muted"
            data-prueba="nodo-conciliacion-vacia"
        >
            Todavía no se ha conciliado. La primera corre esta noche a las 02:50.
        </p>
        <div
            v-else
            class="grid min-w-0 gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]"
        >
            <div
                v-if="!telefono || !enDetalle"
                class="flex min-w-0 flex-col"
                data-prueba="nodo-corridas"
            >
                <ULink
                    v-for="c in corridas.filas.value"
                    :key="c.id"
                    as="button"
                    class="flex w-full items-center gap-2 border-b border-default px-2 py-2.5 text-start"
                    :class="elegida?.id === c.id ? 'bg-(--ui-primary)/5 shadow-[inset_3px_0_0_var(--ui-primary)]' : ''"
                    :data-corrida="c.id"
                    @click="elegir(c.id)"
                >
                    <span class="min-w-0 flex-1">
                        <b class="block text-sm text-highlighted">{{ cuando(c) }}</b>
                        <span class="block truncate text-xs text-muted">{{ origenConciliacionNodo(c) }}</span>
                    </span>
                    <span class="flex min-w-0 flex-col items-end gap-0.5">
                        <UBadge
                            :label="ESTADOS_CONCILIACION_NODO[c.estado].etiqueta"
                            :icon="ESTADOS_CONCILIACION_NODO[c.estado].icono"
                            :color="ESTADOS_CONCILIACION_NODO[c.estado].color"
                            variant="subtle"
                            size="sm"
                        />
                        <span class="max-w-40 truncate text-xs text-muted">{{ resumenConciliacionNodo(c) }}</span>
                    </span>
                </ULink>
                <PaginacionCursor
                    class="pt-2"
                    :pagina="corridas.pagina.value"
                    :hay-anterior="corridas.hayAnterior.value"
                    :hay-siguiente="corridas.haySiguiente.value"
                    :cargando="corridas.cargando.value"
                    :filas="corridas.filas.value.length"
                    @anterior="corridas.anterior"
                    @siguiente="corridas.siguiente"
                />
            </div>

            <section
                v-if="elegida && (!telefono || enDetalle)"
                class="flex min-w-0 flex-col gap-3"
                data-prueba="nodo-corrida-detalle"
            >
                <UButton
                    v-if="telefono"
                    label="Corridas"
                    icon="i-lucide-chevron-left"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="self-start"
                    data-prueba="nodo-corrida-volver"
                    @click="enDetalle = false"
                />
                <div class="flex flex-wrap items-center gap-2">
                    <h3 class="flex-1 text-xs font-semibold uppercase tracking-wide text-muted">
                        {{ cuando(elegida) }} · {{ origenConciliacionNodo(elegida) }}
                    </h3>
                    <UBadge
                        :label="ESTADOS_CONCILIACION_NODO[elegida.estado].etiqueta"
                        :icon="ESTADOS_CONCILIACION_NODO[elegida.estado].icono"
                        :color="ESTADOS_CONCILIACION_NODO[elegida.estado].color"
                        variant="subtle"
                    />
                </div>
                <UAlert
                    v-if="elegida.error"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-circle-x"
                    :title="elegida.estado === 'interrumpida' ? 'Se cortó a la mitad' : 'Hubo un error'"
                    :description="elegida.error"
                />
                <div
                    v-if="elegida.estado === 'en_curso' && avanceConciliacionNodo(elegida)"
                    class="flex flex-col gap-1"
                >
                    <UProgress :model-value="avanceConciliacionNodo(elegida)!.porcentaje" />
                    <span class="text-xs text-muted">{{ avanceConciliacionNodo(elegida)!.texto }}</span>
                </div>
                <div
                    class="grid grid-cols-2 gap-2 sm:grid-cols-4"
                    data-prueba="nodo-contadores"
                >
                    <div
                        v-for="k in contadoresConciliacionNodo(elegida)"
                        :key="k.clave"
                        class="rounded-xl bg-(--ax-panel) p-3"
                        :data-contador="k.clave"
                    >
                        <span class="block text-xs text-muted">{{ k.etiqueta }}</span>
                        <b class="block text-xl text-highlighted">{{ formatearEntero(k.valor) }}</b>
                        <span class="block text-xs text-muted">{{ k.ayuda }}</span>
                    </div>
                </div>
                <h3 class="flex items-center gap-2 pt-2 text-xs font-semibold uppercase tracking-wide text-muted">
                    Ejemplos <span class="font-normal normal-case">hasta 20 por corrida</span>
                </h3>
                <p
                    v-if="!elegida.ejemplos.length"
                    class="text-sm text-muted"
                >
                    Sin diferencias que mostrar.
                </p>
                <div
                    v-for="(e, i) in elegida.ejemplos"
                    :key="`${e.servicio_id}-${i}`"
                    class="grid gap-2 border-b border-default py-2.5 sm:grid-cols-[minmax(0,1fr)_9rem_minmax(0,1.3fr)]"
                    data-prueba="nodo-ejemplo"
                >
                    <div class="min-w-0">
                        <ULink
                            v-if="e.resultado !== 'solo_en_nodo' && e.servicio_codigo && puede('servicios.ver')"
                            :to="`/servicios/${e.servicio_id}`"
                            class="block truncate text-sm font-semibold text-highlighted"
                        >
                            {{ [e.servicio_codigo, e.servicio_nombre].filter(Boolean).join(' · ') }}
                        </ULink>
                        <b
                            v-else
                            class="block truncate text-sm text-highlighted"
                        >{{ e.servicio_codigo ?? `Servicio #${e.servicio_id}` }}</b>
                        <span class="block truncate text-xs text-muted">{{ e.cliente_nombre ?? (e.resultado === 'solo_en_nodo' ? 'Borrado en Argos' : '') }}</span>
                    </div>
                    <div>
                        <UBadge
                            :label="RESULTADOS_EJEMPLO_NODO[e.resultado].etiqueta"
                            :icon="RESULTADOS_EJEMPLO_NODO[e.resultado].icono"
                            :color="RESULTADOS_EJEMPLO_NODO[e.resultado].color"
                            variant="subtle"
                            size="sm"
                        />
                    </div>
                    <div class="min-w-0">
                        <div
                            v-if="e.diferencias.length"
                            class="flex flex-wrap gap-1 pb-1"
                        >
                            <UBadge
                                v-for="d in e.diferencias"
                                :key="d"
                                :label="d"
                                color="neutral"
                                variant="soft"
                                size="sm"
                            />
                        </div>
                        <span class="text-sm text-muted">{{ e.detalle ?? '—' }}</span>
                    </div>
                </div>
            </section>
        </div>
    </div>
</template>
