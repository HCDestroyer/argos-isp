<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

/**
 * 5 · Resultado (tablero `Pend1203ImportarResultado`): servicios importados, claves tomadas del
 * router, nuevas (`claves_nuevas`) y por fijar; la lista de claves nuevas con su CSV y «Ver servicio»
 * (respuesta 3: el envío en lote por el ACS, después), las claves por router y las diferencias.
 */
const props = defineProps<{
    corrida: CorridaImportacion
    resultado: ResultadoImportacion
}>()

const { puede } = usePermisos()

type Pestana = 'nuevas' | 'routers' | 'diferencias'
const pestana = ref<Pestana>('nuevas')
const pestanas = computed<PestanaItem[]>(() => [
    { label: 'Claves nuevas', value: 'nuevas', contador: props.resultado.claves_nuevas.length, tono: props.resultado.claves_nuevas.length ? 'error' : undefined },
    { label: 'Claves por router', value: 'routers' },
    { label: 'Diferencias', value: 'diferencias', contador: props.resultado.errores.length },
])

const importados = computed(() => serviciosQueEntran(props.resultado))
const delRouter = computed(() => props.resultado.claves_routers.reduce((t, r) => t + r.del_router, 0))
const duracion = computed(() => {
    const desde = props.corrida.iniciada_en ?? props.corrida.creada_en
    const hasta = props.corrida.terminada_en
    return hasta ? duracionCorta((new Date(hasta).getTime() - new Date(desde).getTime()) / 1000) : null
})

type FilaNueva = ResultadoImportacion['claves_nuevas'][number]
const columnas: TableColumn<FilaNueva>[] = [
    { accessorKey: 'servicio_origen', header: 'Servicio en el origen', meta: { class: { td: 'font-mono text-sm' } } },
    { accessorKey: 'user_ppp', header: 'Usuario PPPoE', meta: { class: { td: 'font-mono text-sm' } } },
    { accessorKey: 'router_origen', header: 'Router' },
    { accessorKey: 'motivo', header: 'Por qué', meta: { class: { td: 'text-sm text-muted whitespace-normal' } } },
    { id: 'entrega', header: 'Cómo llega al equipo' },
    { id: 'ver', header: '' },
]
</script>

<template>
    <section
        class="surface-card flex min-w-0 flex-col overflow-hidden rounded-isla lg:min-h-0"
        data-prueba="importar-resultado"
    >
        <header class="flex flex-wrap items-start gap-3 border-b border-(--ax-borde) p-4">
            <div class="flex min-w-0 flex-1 flex-col">
                <h2 class="text-base font-bold text-highlighted">
                    5 · Resultado
                </h2>
                <p class="text-meta text-muted">
                    Corrida #{{ corrida.id }} · terminó {{ formatearFechaHora(corrida.terminada_en) }}{{ duracion ? ` · ${duracion}` : '' }}
                </p>
            </div>
            <UBadge
                label="Terminada"
                icon="i-lucide-check"
                color="success"
                variant="soft"
            />
        </header>

        <div class="grid grid-cols-2 gap-2 px-4 pt-4 sm:grid-cols-4">
            <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                <span class="flex items-center gap-1 text-xs text-muted"><UIcon
                    name="i-lucide-check"
                    class="size-3.5 text-success"
                />Servicios importados</span>
                <span
                    class="text-xl font-bold text-highlighted tabular-nums"
                    data-prueba="kpi-importados"
                >{{ formatearEntero(importados) }}</span>
            </div>
            <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                <span class="flex items-center gap-1 text-xs text-muted"><UIcon
                    name="i-lucide-server"
                    class="size-3.5"
                />Clave tomada del router</span>
                <span class="text-xl font-bold text-highlighted tabular-nums">{{ formatearEntero(delRouter) }}</span>
            </div>
            <div class="flex flex-col rounded-xl bg-(--ax-warning-fondo) px-3 py-2 text-warning">
                <span class="flex items-center gap-1 text-xs"><UIcon
                    name="i-lucide-key-round"
                    class="size-3.5"
                />Claves nuevas</span>
                <span
                    class="text-xl font-bold tabular-nums"
                    data-prueba="kpi-claves-nuevas"
                >{{ formatearEntero(resultado.claves_nuevas.length) }}</span>
            </div>
            <div class="flex flex-col rounded-xl bg-(--ax-panel) px-3 py-2">
                <span class="flex items-center gap-1 text-xs text-muted"><UIcon
                    name="i-lucide-clock"
                    class="size-3.5"
                />Clave por fijar</span>
                <span class="text-xl font-bold text-highlighted tabular-nums">{{ formatearEntero(resultado.claves_por_fijar.length) }}</span>
            </div>
        </div>

        <div class="px-4 pt-4">
            <Pestanas
                v-model="pestana"
                :items="pestanas"
                etiqueta="Resultado"
            />
        </div>

        <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <template v-if="pestana === 'nuevas'">
                <UAlert
                    v-if="resultado.claves_nuevas.length"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-key-round"
                    class="mt-3 w-auto mx-4 max-w-[calc(100%-2rem)]"
                    :title="`${formatearEntero(resultado.claves_nuevas.length)} servicios tienen clave PPPoE nueva.`"
                    description="Su equipo aún tiene la vieja y no se conecta hasta recibir la nueva: primero por el ACS (si el equipo está en el ACS) y si no, en visita técnica."
                    :actions="[{ label: 'Descargar la lista (CSV)', icon: 'i-lucide-download', color: 'warning', variant: 'outline', onClick: () => descargarCsv(`claves-nuevas-${corrida.id}.csv`, filasClavesNuevas(resultado)) }]"
                />
                <UTable
                    :data="resultado.claves_nuevas"
                    :columns="columnas"
                    :ui="{ th: 'px-4 py-2', td: 'px-4 py-2.5' }"
                    data-prueba="claves-nuevas"
                >
                    <template #entrega-cell="{ row }">
                        <UBadge
                            :label="row.original.entrega === 'acs' ? 'Por el ACS' : 'Visita'"
                            :icon="row.original.entrega === 'acs' ? 'i-lucide-server' : 'i-lucide-user'"
                            :color="row.original.entrega === 'acs' ? 'info' : 'warning'"
                            variant="soft"
                        />
                    </template>
                    <template #ver-cell="{ row }">
                        <UButton
                            v-if="row.original.servicio_id && puede('servicios.ver')"
                            label="Ver servicio"
                            variant="link"
                            size="sm"
                            class="p-0"
                            :to="`/servicios/${row.original.servicio_id}`"
                        />
                    </template>
                    <template #empty>
                        <UEmpty
                            icon="i-lucide-check"
                            title="Ninguna clave nueva"
                            description="Todas las claves PPPoE salieron del origen o de los routers."
                            variant="naked"
                        />
                    </template>
                </UTable>
            </template>
            <div
                v-else-if="pestana === 'routers'"
                class="flex flex-col gap-2.5 p-4"
            >
                <div
                    v-for="r in resultado.claves_routers"
                    :key="r.router_origen"
                    class="flex items-start gap-2.5"
                >
                    <UIcon
                        :name="estadoClavesRouter(r).icon"
                        class="mt-0.5 size-4 shrink-0"
                        :class="{ success: 'text-success', error: 'text-error', warning: 'text-warning' }[String(estadoClavesRouter(r).color)] ?? 'text-muted'"
                    />
                    <span class="text-sm"><b>{{ r.nombre }} · {{ formatearEntero(r.del_router) }} de {{ formatearEntero(r.servicios) }}</b> <span class="text-muted">· {{ r.motivo ?? (r.sin_clave ? `${formatearEntero(r.sin_clave)} con clave nueva.` : 'Todas tomadas del /ppp secret.') }}</span></span>
                </div>
            </div>
            <div
                v-else
                class="flex flex-col gap-2.5 p-4"
            >
                <div
                    v-for="(e, i) in resultado.errores"
                    :key="i"
                    class="flex items-start gap-2.5"
                >
                    <UIcon
                        name="i-lucide-triangle-alert"
                        class="mt-0.5 size-4 shrink-0 text-warning"
                    />
                    <span class="text-sm"><b>{{ e.entidad }} {{ e.id_origen }}</b> <span class="text-muted">· {{ e.accion }} · {{ e.mensaje }}</span></span>
                </div>
                <p
                    v-if="!resultado.errores.length"
                    class="text-sm text-muted"
                >
                    Sin diferencias.
                </p>
            </div>
        </div>

        <footer class="flex flex-wrap items-center gap-2 border-t border-(--ax-borde) p-4">
            <span class="hidden flex-1 text-sm text-muted sm:block">Correrla otra vez no duplica: lo que ya entró se reconoce por su id del origen.</span>
            <UButton
                v-if="puede('clientes.ver')"
                label="Ir a Clientes"
                class="glow-brand"
                to="/clientes"
            />
        </footer>
    </section>
</template>
