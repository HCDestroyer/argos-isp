<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

/**
 * Pestaña «Envíos» de Nodo (tablero `TvNodo`, `{"t":"envios"}`): la cola de llamadas a Nodo con
 * «Por revisar» (`estado=rechazado,fallido`), «En cola» y «Todos». «Reintentar» solo donde la API lo
 * permite (`reintentable`: rechazados y los que Nodo no respondió); los descartados no llevan botón
 * porque los corrige la conciliación.
 */
const emit = defineEmits<{ cambio: [] }>()

const { puede } = usePermisos()
const toast = useToast()
/** En el teléfono la cola va en tarjetas (`TvNodoMovil`); en la computadora, el cuadro del tablero. */
const esTelefono = useTelefono()

const filtro = ref<FiltroEnviosNodo>('revisar')
const filtros = computed(() => (Object.keys(FILTROS_ENVIOS_NODO) as FiltroEnviosNodo[]).map(clave => ({ label: FILTROS_ENVIOS_NODO[clave].etiqueta, value: clave })))

const envios = usePaginacionCursor<EnvioNodo>((cursor) => {
    if (!puede('nodo.ver')) {
        return Promise.resolve({ ok: false, problema: problemaSinPermiso('nodo.ver') })
    }
    const estados = FILTROS_ENVIOS_NODO[filtro.value].estados
    return useNodo().envios({ cursor, limit: 50, ...(estados.length ? { estado: [...estados] } : {}) })
})
onMounted(() => envios.recargar())
watch(filtro, () => envios.recargar())

const columnas: TableColumn<EnvioNodo>[] = [
    { id: 'estado', header: 'Estado' },
    { id: 'que', header: 'Qué se mandó' },
    { id: 'quien', header: 'A quién' },
    { id: 'paso', header: 'Qué pasó' },
    { id: 'acciones', header: '' },
]

const reintentando = ref<number | null>(null)
async function reintentar(envio: EnvioNodo) {
    reintentando.value = envio.id
    const resultado = await useNodo().reintentarEnvio(envio.id, nuevaClaveIdempotencia())
    reintentando.value = null
    if (!resultado.ok) {
        toast.add({ title: 'No se pudo reintentar', description: resultado.problema.detail ?? resultado.problema.title, color: 'error', icon: 'i-lucide-circle-x' })
        return
    }
    toast.add({ title: 'Se mandó otra vez a Nodo', description: aQuienNodo(envio).titulo, color: 'success', icon: 'i-lucide-check' })
    emit('cambio')
    await envios.recargar()
}

function cuandoEnvio(e: EnvioNodo): string {
    const intentos = `${formatearEntero(e.intentos)} ${e.intentos === 1 ? 'intento' : 'intentos'}`
    return `${intentos} · ${formatearFechaHora(e.enviado_en ?? e.created_at)}`
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-3"
        data-prueba="nodo-envios"
    >
        <UTabs
            v-model="filtro"
            :items="filtros"
            :content="false"
            size="sm"
            class="min-w-0 self-start"
            data-prueba="nodo-envios-filtro"
        />
        <ProblemaAlerta
            v-if="envios.problema.value"
            :problema="envios.problema.value"
            :reintentar="envios.recargar"
            :reintentando="envios.cargando.value"
        />
        <template v-else>
            <p
                v-if="!envios.cargando.value && !envios.filas.value.length"
                class="py-6 text-center text-sm text-muted"
                data-prueba="nodo-envios-vacio"
            >
                {{ filtro === 'revisar' ? 'Nada por revisar: todo lo que se mandó llegó a Nodo.' : filtro === 'cola' ? 'No hay nada en cola.' : 'Todavía no se ha mandado nada a Nodo.' }}
            </p>
            <!-- Teléfono (`TvNodoMovil`, `{"p":"envios"}`): una tarjeta por envío, sin cuadro. -->
            <div
                v-else-if="esTelefono"
                class="flex flex-col gap-2"
                data-prueba="nodo-lista-envios"
            >
                <div
                    v-for="e in envios.filas.value"
                    :key="e.id"
                    class="flex flex-col gap-1.5 rounded-xl border border-default p-3"
                >
                    <div class="flex items-center gap-2">
                        <UBadge
                            :label="ESTADOS_ENVIO_NODO[e.estado].etiqueta"
                            :icon="ESTADOS_ENVIO_NODO[e.estado].icono"
                            :color="ESTADOS_ENVIO_NODO[e.estado].color"
                            variant="subtle"
                        />
                        <span class="truncate text-xs text-muted">{{ cuandoEnvio(e) }}</span>
                    </div>
                    <b class="text-sm text-highlighted">{{ queSeMandoNodo(e) }} · {{ aQuienNodo(e).titulo }}</b>
                    <span
                        v-if="aQuienNodo(e).detalle"
                        class="text-xs text-muted"
                    >{{ aQuienNodo(e).detalle }}</span>
                    <span class="text-sm text-muted">{{ quePasoNodo(e) }}</span>
                    <UButton
                        v-if="e.reintentable && puede('nodo.reintentar_envio')"
                        label="Reintentar"
                        icon="i-lucide-refresh-cw"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="self-start"
                        :loading="reintentando === e.id"
                        data-prueba="nodo-reintentar-envio"
                        @click="reintentar(e)"
                    />
                </div>
            </div>
            <div
                v-else
                class="min-w-0 overflow-x-auto"
            >
                <UTable
                    :data="envios.filas.value"
                    :columns="columnas"
                    :loading="envios.cargando.value"
                    :ui="{ td: 'py-2.5 align-top' }"
                    data-prueba="nodo-tabla-envios"
                >
                    <template #estado-cell="{ row }">
                        <UBadge
                            :label="ESTADOS_ENVIO_NODO[row.original.estado].etiqueta"
                            :icon="ESTADOS_ENVIO_NODO[row.original.estado].icono"
                            :color="ESTADOS_ENVIO_NODO[row.original.estado].color"
                            variant="subtle"
                        />
                    </template>
                    <template #que-cell="{ row }">
                        <b class="block text-sm text-highlighted">{{ queSeMandoNodo(row.original) }}</b>
                        <span class="text-xs text-muted">{{ cuandoEnvio(row.original) }}</span>
                    </template>
                    <template #quien-cell="{ row }">
                        <ULink
                            v-if="row.original.servicio_id !== null && row.original.servicio_codigo && puede('servicios.ver')"
                            :to="`/servicios/${row.original.servicio_id}`"
                            class="block text-sm font-semibold text-highlighted"
                        >
                            {{ aQuienNodo(row.original).titulo }}
                        </ULink>
                        <b
                            v-else
                            class="block text-sm text-highlighted"
                        >{{ aQuienNodo(row.original).titulo }}</b>
                        <span class="text-xs text-muted">{{ aQuienNodo(row.original).detalle ?? '' }}</span>
                    </template>
                    <template #paso-cell="{ row }">
                        <span class="block max-w-80 text-sm whitespace-normal text-muted">{{ quePasoNodo(row.original) }}</span>
                    </template>
                    <template #acciones-cell="{ row }">
                        <UButton
                            v-if="row.original.reintentable && puede('nodo.reintentar_envio')"
                            label="Reintentar"
                            icon="i-lucide-refresh-cw"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            :loading="reintentando === row.original.id"
                            data-prueba="nodo-reintentar-envio"
                            @click="reintentar(row.original)"
                        />
                    </template>
                </UTable>
            </div>
            <div class="flex items-center gap-2">
                <span class="hidden flex-1 text-xs text-muted sm:block">Más recientes primero · hora de Guatemala</span>
                <PaginacionCursor
                    :pagina="envios.pagina.value"
                    :hay-anterior="envios.hayAnterior.value"
                    :hay-siguiente="envios.haySiguiente.value"
                    :cargando="envios.cargando.value"
                    :filas="envios.filas.value.length"
                    @anterior="envios.anterior"
                    @siguiente="envios.siguiente"
                />
            </div>
        </template>
    </div>
</template>
