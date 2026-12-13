<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { TableColumn } from '@nuxt/ui'

/**
 * Ajustes › Respaldos e importación › Importar (tablero Respaldos, pestaña Importar; PM 13 dic
 * 2026). La entrada a «Importar desde otro sistema»: los cuatro orígenes, «Antes de importar»
 * (también «haz un respaldo») y las corridas anteriores a la vista (antes en un panel lateral).
 * «Empezar importación» abre el asistente de 5 pasos aprobado, sin cambios, en
 * `/configuracion/respaldos/importar`. Solo el rol admin (decisión 24 del PM).
 */
const { puede } = usePermisos()
const { empresas, empresaId } = useEmpresaActiva()
const nombreEmpresa = computed(() => empresas.value.find(e => e.id === empresaId.value)?.nombre_comercial ?? 'la empresa activa')

const ORIGENES: { value: OrigenImportar, label: string, description: string, icon: string }[] = [
    { value: 'mikrowisp', label: 'Mikrowisp', description: 'Volcado de la base (.sql)', icon: 'i-lucide-database' },
    { value: 'smartisp', label: 'SmartISP', description: 'Volcado de la base (.sql)', icon: 'i-lucide-database' },
    { value: 'wisphub', label: 'WispHub', description: 'Por su API, con una clave', icon: 'i-lucide-cloud' },
    { value: 'csv', label: 'Otro sistema', description: 'Excel o CSV con nuestras plantillas', icon: 'i-lucide-file' },
]

const corridas = shallowRef<CorridaImportacion[]>([])
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const leidas = ref(false)

async function cargar() {
    if (!puede('importacion.ver_corridas')) {
        return
    }
    cargando.value = true
    const r = await useImportacion().corridas()
    cargando.value = false
    leidas.value = true
    corridas.value = r.ok ? r.data.data : []
    problema.value = r.ok ? null : r.problema
}
onMounted(cargar)

const columnas: TableColumn<CorridaImportacion>[] = [
    { id: 'id', header: '#', meta: SOLO_ANCHO },
    { id: 'fecha', header: 'Fecha' },
    { id: 'origen', header: 'Origen', meta: SOLO_ANCHO },
    { id: 'que', header: 'Qué fue', meta: SOLO_ESCRITORIO },
    { id: 'estado', header: 'Estado' },
    { id: 'resultado', header: 'Resultado', meta: SOLO_ESCRITORIO },
    { id: 'ver', header: '', meta: { class: { th: 'w-0', td: 'text-right' } } },
]

function estado(c: CorridaImportacion): { label: string, color: 'success' | 'error' | 'info' | 'neutral', icon: string } {
    if (c.estado === 'terminada') {
        return { label: 'Terminada', color: 'success', icon: 'i-lucide-check' }
    }
    if (c.estado === 'fallida') {
        return { label: 'Falló', color: 'error', icon: 'i-lucide-circle-x' }
    }
    const e = estadoCorrida(c)
    return { label: e.label, color: e.color === 'info' ? 'info' : 'neutral', icon: e.icon }
}

function resultado(c: CorridaImportacion): string {
    if (c.estado === 'fallida') {
        return `Nada se guardó${c.error ? ` · ${c.error.mensaje}` : ''}`
    }
    if (c.en_seco) {
        return c.estado === 'terminada' ? 'En seco: nada se guardó' : 'En seco'
    }
    return c.resultado ? `${formatearEntero(serviciosQueEntran(c.resultado))} servicios` : '—'
}

function rutaCorrida(c: CorridaImportacion): string {
    return `${RUTA_ASISTENTE_IMPORTAR}?corrida=${c.id}`
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-4"
        data-prueba="pestana-importar"
    >
        <div class="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
            <div class="flex min-w-0 flex-col gap-3">
                <div>
                    <h2 class="text-[0.9375rem] font-bold text-highlighted">
                        Importar desde otro sistema
                    </h2>
                    <p class="text-xs/5 text-muted">
                        Trae clientes, servicios, planes, facturas y pagos a <strong class="font-semibold text-highlighted">{{ nombreEmpresa }}</strong>. Antes de guardar ves la vista previa; es todo o nada.
                    </p>
                </div>
                <div class="grid gap-2 sm:grid-cols-2">
                    <ULink
                        v-for="o in ORIGENES"
                        :key="o.value"
                        :to="`${RUTA_ASISTENTE_IMPORTAR}?origen=${o.value}`"
                        class="flex items-center gap-2.5 rounded-xl border border-(--ax-borde) px-3 py-2.5 transition-colors hover:bg-(--ax-fila-hover)"
                        :data-origen="o.value"
                    >
                        <span class="pastilla-icono pastilla-tono tono-neutro">
                            <UIcon
                                :name="o.icon"
                                class="size-4"
                            />
                        </span>
                        <span class="flex min-w-0 flex-col">
                            <span class="text-sm font-semibold text-highlighted">{{ o.label }}</span>
                            <span class="text-xs text-muted">{{ o.description }}</span>
                        </span>
                    </ULink>
                </div>
                <div class="flex flex-wrap items-center gap-2.5">
                    <UButton
                        label="Empezar importación"
                        icon="i-lucide-list-ordered"
                        class="glow-brand"
                        :to="RUTA_ASISTENTE_IMPORTAR"
                        data-prueba="empezar-importacion"
                    />
                    <span class="text-xs text-muted">Abre el asistente de 5 pasos de siempre.</span>
                </div>
            </div>
            <div class="flex flex-col gap-1.5 rounded-2xl bg-(--ax-panel) p-3.5">
                <span class="text-mini font-bold tracking-[0.06em] text-muted uppercase">Antes de importar</span>
                <p class="text-sm/5">
                    Agrega tus <strong>routers</strong> a Argos: así cada clave PPPoE se toma del router y nadie se desconecta. <strong>Haz un respaldo</strong> en la pestaña Respaldos.
                </p>
                <ULink
                    v-if="puede('routers.ver')"
                    to="/routers"
                    class="self-start text-sm font-semibold text-primary hover:underline"
                >
                    Ir a Routers
                </ULink>
                <p class="flex gap-1.5 pt-1 text-xs text-muted">
                    <UIcon
                        name="i-lucide-shield-check"
                        class="size-3.5 shrink-0"
                    />
                    Argos solo lee el sistema anterior y los routers.
                </p>
            </div>
        </div>

        <section
            v-if="puede('importacion.ver_corridas')"
            class="flex flex-col gap-2 border-t border-(--ax-borde) pt-3"
            data-prueba="corridas-lista"
        >
            <h3 class="text-mini font-bold tracking-[0.06em] text-muted uppercase">
                Corridas anteriores
            </h3>
            <ProblemaAlerta
                v-if="problema"
                :problema="problema"
                :reintentar="cargar"
                :reintentando="cargando"
                data-prueba="corridas-error"
            />
            <UTable
                v-else
                :data="corridas"
                :columns="columnas"
                :loading="cargando"
                :empty="leidas ? 'Todavía no se ha corrido ninguna importación.' : ''"
                class="-mx-4 lg:-mx-5"
            >
                <template #id-cell="{ row }">
                    <span class="text-muted tabular-nums">#{{ row.original.id }}</span>
                </template>
                <template #fecha-cell="{ row }">
                    <div
                        class="flex flex-col"
                        :data-corrida="row.original.id"
                    >
                        <span class="tabular-nums">{{ formatearDiaMesAnio(row.original.creada_en) }} · {{ formatearHora(row.original.creada_en) }}</span>
                        <span class="text-xs text-muted sm:hidden">#{{ row.original.id }} · {{ nombreSistemaCorrida(row.original) }} · {{ row.original.en_seco ? 'Vista previa' : 'Importación' }}</span>
                    </div>
                </template>
                <template #origen-cell="{ row }">
                    {{ nombreSistemaCorrida(row.original) }}{{ row.original.origen === 'csv' ? ' (CSV)' : '' }}
                </template>
                <template #que-cell="{ row }">
                    {{ row.original.en_seco ? 'Vista previa' : 'Importación' }}
                </template>
                <template #estado-cell="{ row }">
                    <UBadge
                        :label="estado(row.original).label"
                        :icon="estado(row.original).icon"
                        :color="estado(row.original).color"
                        variant="subtle"
                        size="sm"
                    />
                </template>
                <template #resultado-cell="{ row }">
                    <span class="text-xs whitespace-normal text-muted">{{ resultado(row.original) }}</span>
                </template>
                <template #ver-cell="{ row }">
                    <ULink
                        :to="rutaCorrida(row.original)"
                        class="text-sm font-semibold text-primary hover:underline"
                        :aria-label="`Ver la corrida #${row.original.id}`"
                    >
                        Ver
                    </ULink>
                </template>
            </UTable>
        </section>
    </div>
</template>
