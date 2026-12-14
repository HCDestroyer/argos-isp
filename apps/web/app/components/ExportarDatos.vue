<script setup lang="ts">
import type { DropdownMenuItem, TableColumn } from '@nuxt/ui'

/**
 * Ajustes › Respaldos e importación › Exportar (tablero Respaldos, pestaña Exportar; API de A6, fase X
 * de `contratos/respaldos-y-migracion.md` §5.2). Arriba, qué es y qué lleva y qué no (los textos del
 * tablero); debajo, la lista de la empresa activa con el mismo patrón que Respaldos: estado con
 * ícono, fecha, filas y tamaño, «Descargar» (nivel 1) y el detalle en un panel lateral. Mientras una
 * se genera, la lista se relee sola. Sin empresa activa, «Elige una empresa» y nada pedido a la API.
 * Un error al leer muestra «Reintentar» y ninguna fila.
 */
const props = defineProps<{
    lista: ListaExportaciones
}>()

const { puede } = usePermisos()
const { empresa } = useEmpresaActiva()

const primeraCarga = computed(() => props.lista.cargando.value && !props.lista.leida.value && !props.lista.problema.value)
const vacio = computed(() => props.lista.leida.value && props.lista.filas.value.length === 0)

const columnas: TableColumn<Exportacion>[] = [
    { id: 'fecha', header: 'Fecha' },
    { id: 'estado', header: 'Estado' },
    { id: 'filas', header: 'Filas', meta: SOLO_ESCRITORIO },
    { id: 'tamano', header: 'Tamaño', meta: SOLO_ESCRITORIO },
    { id: 'acciones', header: '', meta: { class: { th: 'w-0 hidden sm:table-cell', td: 'text-right hidden sm:table-cell' } } },
]

/* Detalle (panel lateral) */
const elegida = shallowRef<Exportacion | null>(null)
const detalleAbierto = ref(false)
function verDetalle(e: Exportacion) {
    elegida.value = e
    detalleAbierto.value = true
}
/** El detalle abierto sigue a la fila cuando la lista se relee (de «Generando» a «Lista»). */
watch(() => props.lista.filas.value, (filas) => {
    const actual = elegida.value
    if (actual) {
        elegida.value = filas.find(f => f.id === actual.id) ?? actual
    }
})

/* Descargar (nivel 1) */
const aDescargar = shallowRef<Exportacion | null>(null)
const descargarAbierto = ref(false)
function pedirDescarga(e: Exportacion) {
    aDescargar.value = e
    detalleAbierto.value = false
    descargarAbierto.value = true
}
const resumenDescarga = computed<ResumenConfirmacion[]>(() => {
    const e = aDescargar.value
    if (!e) {
        return []
    }
    const filas = filasExportacion(e)
    return [
        { etiqueta: 'Archivo', valor: e.archivo ?? '—' },
        { etiqueta: 'Tamaño', valor: formatearTamanoExportacion(e.tamano_bytes) },
        { etiqueta: 'Filas', valor: filas === null ? '—' : `${formatearEntero(filas)}${resumenFilasExportacion(e) ? ` (${resumenFilasExportacion(e)})` : ''}` },
        { etiqueta: 'SHA-256', valor: shaCorto(e.sha256) },
    ]
})
const tituloDescarga = computed(() => {
    const e = aDescargar.value
    if (!e) {
        return 'Descargar'
    }
    const f = fechaExportacion(e)
    return `¿Descargar la exportación del ${f.dia} · ${f.hora}?`
})
const etiquetaDescarga = computed(() => {
    const bytes = aDescargar.value?.tamano_bytes
    return bytes ? `Descargar ${formatearTamanoExportacion(bytes)}` : 'Descargar'
})
/** Con la sesión y la empresa activa; el .zip se guarda con su nombre. */
async function descargar(): Promise<Resultado<Blob>> {
    const e = aDescargar.value
    if (!e) {
        return { ok: false, problema: { type: 'about:blank', title: 'Elige una exportación', status: 400 } }
    }
    const r = await useExportaciones().descargar(e.id)
    if (r.ok) {
        guardarBlob(r.data, e.archivo ?? `exportacion-${e.id}.zip`)
    }
    else if (codigoProblema(r.problema) === 'exportacion_no_disponible') {
        void props.lista.cargar(true)
    }
    return r
}

function menu(e: Exportacion): DropdownMenuItem[] {
    return [{ label: 'Ver detalle', icon: 'i-lucide-panel-right-open', onSelect: () => verDetalle(e) }]
}
</script>

<template>
    <div
        class="flex w-full min-w-0 flex-col gap-4"
        data-prueba="pestana-exportar"
    >
        <div class="flex items-start gap-3.5">
            <span class="pastilla-icono pastilla-tono tono-neutro size-11 shrink-0 rounded-2xl">
                <UIcon
                    name="i-lucide-upload"
                    class="size-5"
                />
            </span>
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <h2 class="text-base font-bold text-highlighted">
                    Exportar todo para llevártelo
                </h2>
                <p class="text-sm text-muted">
                    Tus datos en archivos que se abren en Excel, una empresa a la vez. Sirve para mudarte a otra instalación, entregar los datos a quien los pida o tener una copia legible fuera de Argos.
                </p>
            </div>
        </div>
        <!-- Teléfono: la lista primero; qué lleva y qué no, debajo. -->
        <div
            class="grid gap-4 border-t border-(--ax-borde) pt-3.5 max-sm:order-last sm:grid-cols-2"
            data-prueba="exportar-incluye"
        >
            <div>
                <h3 class="mb-1.5 text-mini font-bold tracking-[0.06em] text-muted uppercase">
                    Qué lleva
                </h3>
                <ul class="list-disc ps-4.5 text-sm/7">
                    <li
                        v-for="linea in EXPORTACION_INCLUYE"
                        :key="linea"
                    >
                        {{ linea }}
                    </li>
                </ul>
            </div>
            <div>
                <h3 class="mb-1.5 text-mini font-bold tracking-[0.06em] text-muted uppercase">
                    Qué no lleva
                </h3>
                <ul class="list-disc ps-4.5 text-sm/7">
                    <li
                        v-for="linea in EXPORTACION_NO_INCLUYE"
                        :key="linea"
                    >
                        {{ linea }}
                    </li>
                </ul>
            </div>
        </div>

        <div class="flex min-w-0 flex-col gap-3 border-t border-(--ax-borde) pt-3.5">
            <!-- Sin empresa activa («Todas»): la exportación es de una empresa; nada pedido a la API. -->
            <UEmpty
                v-if="lista.sinEmpresa.value"
                icon="i-lucide-building-2"
                title="Elige una empresa"
                description="La exportación es de una empresa a la vez: elige una en «Empresa», arriba, y aquí verás sus exportaciones."
                variant="naked"
                data-prueba="exportar-sin-empresa"
            />

            <!-- Error al leer: ninguna fila. -->
            <ProblemaAlerta
                v-else-if="lista.problema.value"
                :problema="lista.problema.value"
                :reintentar="() => lista.cargar()"
                :reintentando="lista.cargando.value"
                data-prueba="exportaciones-error"
            />

            <!-- Cargando: filas grises. -->
            <div
                v-else-if="primeraCarga"
                class="flex flex-col gap-3"
                data-prueba="exportaciones-cargando"
            >
                <USkeleton
                    v-for="n in 3"
                    :key="n"
                    class="h-12 w-full"
                />
            </div>

            <UEmpty
                v-else-if="vacio"
                icon="i-lucide-share"
                :title="`Aún no has exportado ${empresa?.nombre_comercial ?? 'esta empresa'}`"
                description="Tarda unos segundos. Se guardan las 5 más nuevas para descargarlas cuando quieras."
                :actions="puede('exportar.datos') ? [{ label: 'Exportar datos de esta empresa', icon: 'i-lucide-upload', loading: lista.pidiendo.value, disabled: !lista.puedeExportar.value, onClick: () => lista.exportar() }] : []"
                variant="naked"
                data-prueba="exportaciones-vacio"
            />

            <template v-else-if="lista.leida.value">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 class="text-sm font-semibold text-highlighted">
                        Exportaciones de {{ empresa?.nombre_comercial ?? 'la empresa' }}
                    </h3>
                    <span class="text-xs text-muted">Se guardan las 5 más nuevas</span>
                </div>
                <UTable
                    :data="lista.filas.value"
                    :columns="columnas"
                    :loading="lista.cargando.value"
                    class="-mx-4 lg:-mx-5"
                    :ui="{ td: 'py-3', tr: 'cursor-pointer' }"
                    data-prueba="tabla-exportaciones"
                    @select="(_evento, fila) => verDetalle(fila.original)"
                >
                    <template #fecha-cell="{ row }">
                        <div
                            class="flex min-w-0 flex-col"
                            :data-exportacion="row.original.id"
                            :data-estado="row.original.estado"
                        >
                            <span class="font-semibold text-highlighted tabular-nums">
                                {{ fechaExportacion(row.original).dia }}<span class="sm:hidden"> · {{ fechaExportacion(row.original).hora }}</span>
                            </span>
                            <span class="text-xs text-muted tabular-nums max-sm:hidden">
                                {{ fechaExportacion(row.original).hora }}<template v-if="row.original.solicitada_por"> · {{ row.original.solicitada_por.nombre }}</template>
                            </span>
                            <!-- Teléfono: quién, tamaño y la nota del estado. -->
                            <span class="text-xs text-muted sm:hidden">
                                {{ row.original.solicitada_por?.nombre ?? 'Consola' }}<template v-if="row.original.tamano_bytes"> · {{ formatearTamanoExportacion(row.original.tamano_bytes) }}</template>
                            </span>
                            <span class="text-xs whitespace-normal text-muted sm:hidden">{{ estadoExportacion(row.original).nota }}</span>
                        </div>
                    </template>
                    <template #estado-cell="{ row }">
                        <div class="flex max-w-64 flex-col items-end gap-1 sm:items-start">
                            <UBadge
                                :label="estadoExportacion(row.original).etiqueta"
                                :icon="estadoExportacion(row.original).icono"
                                :color="estadoExportacion(row.original).color"
                                variant="subtle"
                                :ui="{ leadingIcon: row.original.estado === 'generando' ? 'animate-spin' : '' }"
                            />
                            <UProgress
                                v-if="exportacionAvanza(row.original)"
                                size="xs"
                                class="w-28 max-sm:hidden"
                                aria-label="Generando la exportación"
                            />
                            <span class="text-xs whitespace-normal text-muted max-sm:hidden">{{ estadoExportacion(row.original).nota }}</span>
                        </div>
                    </template>
                    <template #filas-cell="{ row }">
                        <span class="font-semibold text-highlighted tabular-nums">{{ filasExportacion(row.original) === null ? '—' : formatearEntero(filasExportacion(row.original) ?? 0) }}</span>
                    </template>
                    <template #tamano-cell="{ row }">
                        <span class="font-bold text-highlighted tabular-nums">{{ formatearTamanoExportacion(row.original.tamano_bytes) }}</span>
                    </template>
                    <template #acciones-cell="{ row }">
                        <!-- Los clics de aquí no abren el detalle de la fila. -->
                        <div
                            class="flex items-center justify-end gap-1"
                            @click.stop
                        >
                            <UButton
                                v-if="row.original.descargable && puede('exportar.datos')"
                                label="Descargar"
                                icon="i-lucide-download"
                                color="neutral"
                                variant="outline"
                                size="sm"
                                data-prueba="descargar-exportacion"
                                @click="pedirDescarga(row.original)"
                            />
                            <UButton
                                v-else-if="row.original.estado === 'fallida' && puede('exportar.datos')"
                                label="Reintentar"
                                icon="i-lucide-refresh-cw"
                                color="neutral"
                                variant="outline"
                                size="sm"
                                :disabled="!lista.puedeExportar.value"
                                :loading="lista.pidiendo.value"
                                data-prueba="reintentar-exportacion"
                                @click="lista.exportar()"
                            />
                            <UDropdownMenu
                                :items="menu(row.original)"
                                :content="{ align: 'end' }"
                            >
                                <UButton
                                    icon="i-lucide-ellipsis"
                                    color="neutral"
                                    variant="ghost"
                                    size="sm"
                                    :aria-label="`Más acciones de la exportación del ${fechaExportacion(row.original).dia}`"
                                />
                            </UDropdownMenu>
                        </div>
                    </template>
                </UTable>
                <div
                    v-if="lista.siguiente.value"
                    class="flex justify-center"
                >
                    <UButton
                        label="Cargar más"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :loading="lista.cargandoMas.value"
                        @click="lista.cargarMas()"
                    />
                </div>
            </template>
        </div>

        <ExportacionDetalle
            v-model:open="detalleAbierto"
            :exportacion="elegida"
            @descargar="elegida && pedirDescarga(elegida)"
            @reintentar="detalleAbierto = false; lista.exportar()"
        />
        <ConfirmacionModal
            v-model:open="descargarAbierto"
            :titulo="tituloDescarga"
            :resumen="resumenDescarga"
            efecto="Queda registrado que la descargaste, desde qué IP y con qué navegador. Son datos de tus clientes en texto legible: guárdalo en un lugar seguro. No trae contraseñas ni credenciales."
            :confirmar="etiquetaDescarga"
            icono="i-lucide-download"
            color="primary"
            :ejecutar="descargar"
        />
    </div>
</template>
