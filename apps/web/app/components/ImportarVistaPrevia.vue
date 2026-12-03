<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'

/**
 * 3 · Vista previa en seco (tablero `Pend1203ImportarRevisar`): pestañas Resumen (por entidad y el
 * cuadre de saldos), Routers y claves PPPoE (un renglón por router con «N servicios quedarían sin clave»
 * y su acción), Mismo DPI o NIT, Saldos a favor (filas del CSV que no se usan) y Diferencias. Nunca
 * ofrece cambiar el modo del router. «Importar» está deshabilitado con routers sin clave, salvo la
 * casilla «Importar igual» (desmarcada de fábrica, solo con `importacion.correr`).
 */
const props = defineProps<{
    corrida: CorridaImportacion
    resultado: ResultadoImportacion
    corriendo: boolean
}>()

const aceptar = defineModel<boolean>('aceptar', { default: false })
const emit = defineEmits<{ importar: [], atras: [], otraVez: [] }>()

const { puede } = usePermisos()

type Pestana = 'resumen' | 'routers' | 'documento' | 'saldos' | 'diferencias'
const pestana = ref<Pestana>('resumen')
const routersConProblema = computed(() => props.resultado.claves_routers.filter(r => r.estado !== 'listo').length)
const csvSinUsar = computed(() => props.resultado.errores_csv.filter(e => !e.aviso))
const pestanas = computed<PestanaItem[]>(() => [
    { label: 'Resumen', value: 'resumen' },
    { label: 'Routers y claves PPPoE', value: 'routers', contador: routersConProblema.value || undefined, tono: routersConProblema.value ? 'error' : undefined },
    { label: 'Mismo DPI o NIT', value: 'documento', contador: props.resultado.mismo_documento.length },
    { label: 'Saldos a favor', value: 'saldos', contador: props.resultado.errores_csv.length || undefined, tono: csvSinUsar.value.length ? 'error' : undefined },
    { label: 'Diferencias', value: 'diferencias', contador: props.resultado.errores.length + props.resultado.dinero.explicacion.length },
])

const origen = computed(() => NOMBRE_ORIGEN[props.corrida.origen])
const entran = computed(() => serviciosQueEntran(props.resultado))
const bloqueado = computed(() => importarBloqueado(props.resultado, aceptar.value))

type FilaResumen = { clave: string, titulo: string, icono: string, origen: number, entran: number, existentes: number, omitidos: number }
const filasResumen = computed<FilaResumen[]>(() => ENTIDADES_RESUMEN.map(e => ({
    ...e,
    origen: props.resultado.resumen[e.clave].origen,
    entran: props.resultado.resumen[e.clave].creados + props.resultado.resumen[e.clave].existentes,
    existentes: props.resultado.resumen[e.clave].existentes,
    omitidos: props.resultado.resumen[e.clave].omitidos,
})))
const columnasResumen = computed<TableColumn<FilaResumen>[]>(() => [
    { id: 'que', header: 'Qué' },
    { accessorKey: 'origen', header: `En ${origen.value}`, meta: { class: { th: 'text-end', td: 'text-end tabular-nums' } } },
    { accessorKey: 'entran', header: 'Entran', meta: { class: { th: 'text-end', td: 'text-end font-semibold tabular-nums' } } },
    { id: 'nota', header: 'Nota' },
])

type FilaRouter = ResultadoImportacion['claves_routers'][number]
const columnasRouters: TableColumn<FilaRouter>[] = [
    { id: 'router', header: `Router del origen` },
    { id: 'estado', header: 'En Argos' },
    { accessorKey: 'servicios', header: 'PPPoE', meta: { class: { th: 'text-end', td: 'text-end tabular-nums' } } },
    { accessorKey: 'del_router', header: 'Del router', meta: { class: { th: 'text-end', td: 'text-end tabular-nums' } } },
    { id: 'sin_clave', header: 'Sin clave', meta: { class: { th: 'text-end', td: 'text-end' } } },
    { id: 'que', header: 'Qué pasa' },
    { id: 'accion', header: '' },
]

function descargarReporte() {
    descargarCsv(`vista-previa-importacion-${props.corrida.id}.csv`, [
        ['Qué', `En ${origen.value}`, 'Entran', 'Ya existían', 'Omitidos'],
        ...filasResumen.value.map(f => [f.titulo, String(f.origen), String(f.entran), String(f.existentes), String(f.omitidos)]),
        [],
        ...filasClavesNuevas(props.resultado),
    ])
}
</script>

<template>
    <section
        class="surface-card flex min-w-0 flex-col overflow-hidden rounded-isla lg:min-h-0"
        data-prueba="importar-revisar"
    >
        <header class="flex flex-wrap items-start gap-3 border-b border-(--ax-borde) p-4">
            <div class="flex min-w-0 flex-1 flex-col">
                <h2 class="text-base font-bold text-highlighted">
                    3 · Vista previa
                </h2>
                <p class="text-meta text-muted">
                    En seco: se corrió todo y se deshizo. Leído de {{ origen }} {{ formatearFechaHora(corrida.terminada_en ?? corrida.creada_en) }} · nada se guardó.
                </p>
            </div>
            <UButton
                label="Correr otra vez"
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="outline"
                size="sm"
                :loading="corriendo"
                @click="emit('otraVez')"
            />
        </header>

        <div class="px-4 pt-3">
            <Pestanas
                v-model="pestana"
                :items="pestanas"
                etiqueta="Vista previa"
            />
        </div>

        <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <template v-if="pestana === 'resumen'">
                <UTable
                    :data="filasResumen"
                    :columns="columnasResumen"
                    :ui="{ th: 'px-4 py-2', td: 'px-4 py-2.5' }"
                    data-prueba="vista-resumen"
                >
                    <template #que-cell="{ row }">
                        <span class="flex items-center gap-2.5 font-semibold text-highlighted">
                            <span class="pastilla-icono size-8 shrink-0 rounded-lg bg-(--ax-panel) text-muted">
                                <UIcon
                                    :name="row.original.icono"
                                    class="size-4"
                                />
                            </span>{{ row.original.titulo }}
                        </span>
                    </template>
                    <template #nota-cell="{ row }">
                        <span class="text-sm text-muted">{{ [row.original.existentes ? `${formatearEntero(row.original.existentes)} ya existían` : '', row.original.omitidos ? `${formatearEntero(row.original.omitidos)} se omiten` : ''].filter(Boolean).join(' · ') || '—' }}</span>
                    </template>
                </UTable>
                <div class="grid gap-3 p-4 sm:grid-cols-2">
                    <div
                        class="flex flex-col gap-1.5 rounded-xl bg-(--ax-panel) p-3"
                        data-prueba="vista-cuadre"
                    >
                        <span class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">Cuadre de saldos</span>
                        <DatoPar
                            :etiqueta="`Saldo en ${origen}`"
                            :valor="formatearQuetzales(resultado.saldos.suma_origen)"
                        />
                        <DatoPar
                            etiqueta="Saldo que queda en Argos"
                            :valor="formatearQuetzales(resultado.saldos.suma_importada)"
                        />
                        <DatoPar etiqueta="Diferencia">
                            <UBadge
                                :label="resultado.saldos.cuadra ? `${formatearQuetzales(resultado.saldos.diferencia)} · cuadra` : `${formatearQuetzales(resultado.saldos.diferencia)} · no cuadra`"
                                :icon="resultado.saldos.cuadra ? 'i-lucide-check' : 'i-lucide-triangle-alert'"
                                :color="resultado.saldos.cuadra ? 'success' : 'warning'"
                                variant="soft"
                            />
                        </DatoPar>
                    </div>
                    <div class="flex flex-col gap-1.5 rounded-xl bg-(--ax-panel) p-3">
                        <span class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">Dinero</span>
                        <DatoPar
                            etiqueta="Pendiente en el origen"
                            :valor="formatearQuetzales(resultado.dinero.origen.pendiente)"
                        />
                        <DatoPar
                            etiqueta="Pendiente en Argos"
                            :valor="formatearQuetzales(resultado.dinero.argosisp.pendiente)"
                        />
                        <DatoPar
                            etiqueta="Saldos iniciales"
                            :valor="formatearQuetzales(resultado.dinero.argosisp.saldos_iniciales)"
                        />
                    </div>
                </div>
            </template>

            <div
                v-else-if="pestana === 'routers'"
                class="flex flex-col gap-3"
                data-prueba="vista-routers"
            >
                <UAlert
                    v-if="resultado.sin_clave"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-key-round"
                    class="mt-3 w-auto mx-4 max-w-[calc(100%-2rem)]"
                    :title="`${formatearEntero(resultado.sin_clave)} servicios quedarían sin su clave PPPoE.`"
                    :description="`Agrega o revisa ${routersConProblema === 1 ? 'ese router' : `esos ${routersConProblema} routers`} y vuelve a correr la vista previa. Si importas así, Argos les pone clave nueva y el equipo del cliente deja de conectarse hasta que se la lleves por el ACS o en visita.`"
                />
                <!-- Teléfono: un renglón por router con su estado y lo que pasa (tablero ImportarMovil). -->
                <div class="flex flex-col px-4 lg:hidden">
                    <div
                        v-for="r in resultado.claves_routers"
                        :key="r.router_origen"
                        class="flex flex-col gap-1 border-b border-(--ax-borde) py-2.5 last:border-b-0"
                    >
                        <span class="flex items-center gap-2">
                            <b class="flex-1 text-highlighted">{{ r.nombre }}</b>
                            <UBadge
                                :label="estadoClavesRouter(r).label"
                                :icon="estadoClavesRouter(r).icon"
                                :color="estadoClavesRouter(r).color"
                                variant="soft"
                                size="sm"
                            />
                        </span>
                        <span class="text-sm text-muted">{{ r.sin_clave ? `${formatearEntero(r.sin_clave)} servicios quedarían sin clave PPPoE` : `${formatearEntero(r.del_router)} de ${formatearEntero(r.servicios)} claves del router` }}</span>
                    </div>
                </div>
                <UTable
                    :data="resultado.claves_routers"
                    :columns="columnasRouters"
                    class="hidden lg:block"
                    :ui="{ th: 'px-4 py-2', td: 'px-4 py-2.5 align-top' }"
                >
                    <template #router-cell="{ row }">
                        <span class="flex flex-col">
                            <span class="font-semibold text-highlighted">{{ row.original.nombre }}</span>
                            <span class="font-mono text-xs text-muted">{{ row.original.router_origen }}</span>
                        </span>
                    </template>
                    <template #estado-cell="{ row }">
                        <UBadge
                            :label="estadoClavesRouter(row.original).label"
                            :icon="estadoClavesRouter(row.original).icon"
                            :color="estadoClavesRouter(row.original).color"
                            variant="soft"
                        />
                    </template>
                    <template #sin_clave-cell="{ row }">
                        <b
                            class="tabular-nums"
                            :class="row.original.sin_clave ? 'text-error' : 'text-success'"
                        >{{ formatearEntero(row.original.sin_clave) }}</b>
                    </template>
                    <template #que-cell="{ row }">
                        <span class="text-sm whitespace-normal text-muted">{{ row.original.sin_clave ? `${row.original.motivo ?? estadoClavesRouter(row.original).label} · ${formatearEntero(row.original.sin_clave)} servicios quedarían sin clave PPPoE` : (row.original.motivo ?? '') }}</span>
                    </template>
                    <template #accion-cell="{ row }">
                        <UButton
                            v-if="estadoClavesRouter(row.original).accion === 'agregar' && puede('routers.crear')"
                            label="Agregar router"
                            icon="i-lucide-plus"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            to="/routers"
                        />
                        <UButton
                            v-else-if="estadoClavesRouter(row.original).accion === 'leer'"
                            label="Leer otra vez"
                            icon="i-lucide-refresh-cw"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            @click="emit('otraVez')"
                        />
                        <UButton
                            v-else-if="estadoClavesRouter(row.original).accion === 'revisar' && row.original.router_id && puede('routers.ver')"
                            label="Revisar conexión"
                            color="neutral"
                            variant="outline"
                            size="sm"
                            :to="`/routers/${row.original.router_id}`"
                        />
                    </template>
                </UTable>
                <p class="flex gap-1.5 px-4 pb-4 text-sm text-muted">
                    <UIcon
                        name="i-lucide-shield-check"
                        class="mt-0.5 size-4 shrink-0"
                    />
                    Argos solo lee el /ppp secret: nunca escribe en el router. La importación no cambia el modo de ningún router.
                </p>
            </div>

            <div
                v-else-if="pestana === 'documento'"
                class="flex flex-col gap-3 p-4"
                data-prueba="vista-documento"
            >
                <UAlert
                    color="info"
                    variant="subtle"
                    icon="i-lucide-users"
                    :title="`${formatearEntero(resultado.mismo_documento.length)} grupos de clientes comparten DPI o NIT.`"
                    :description="`Entran por separado, como en ${origen} (decisión del PM). Después de importar quedan en Clientes › «Posibles duplicados» para unirlos a mano.`"
                    :actions="resultado.mismo_documento.length ? [{ label: 'Descargar la lista (CSV)', color: 'info', variant: 'outline', onClick: () => descargarCsv(`mismo-documento-${corrida.id}.csv`, filasMismoDocumento(resultado)) }] : undefined"
                />
                <div
                    v-for="g in resultado.mismo_documento.slice(0, 50)"
                    :key="`${g.tipo}-${g.documento}`"
                    class="flex gap-3 border-b border-(--ax-borde) pb-3 last:border-b-0"
                >
                    <span class="pastilla-icono size-9 shrink-0 rounded-xl bg-(--ax-panel) text-muted">
                        <UIcon
                            name="i-lucide-users"
                            class="size-4"
                        />
                    </span>
                    <div class="flex min-w-0 flex-col">
                        <span class="font-semibold text-highlighted">{{ g.tipo.toUpperCase() }} <span class="font-mono text-sm">{{ g.documento }}</span> <span class="font-normal text-muted">· {{ g.clientes_origen.length }} clientes</span></span>
                        <span class="text-sm text-muted">{{ g.clientes_origen.join(' · ') }}</span>
                    </div>
                </div>
                <p
                    v-if="resultado.mismo_documento.length > 50"
                    class="text-sm text-muted"
                >
                    … y {{ formatearEntero(resultado.mismo_documento.length - 50) }} grupos más en el CSV.
                </p>
            </div>

            <div
                v-else-if="pestana === 'saldos'"
                class="flex flex-col gap-3 p-4"
                data-prueba="vista-saldos"
            >
                <div
                    v-if="corrida.saldos_a_favor"
                    class="flex items-center gap-3 rounded-xl bg-(--ax-panel) p-3"
                >
                    <UIcon
                        name="i-lucide-file-spreadsheet"
                        class="size-5 text-muted"
                    />
                    <div class="flex min-w-0 flex-col">
                        <span class="font-mono text-sm font-semibold text-highlighted">{{ corrida.saldos_a_favor.nombre }}</span>
                        <span class="text-xs text-muted">{{ formatearEntero(resultado.resumen.saldos.origen) }} filas · {{ formatearEntero(resultado.resumen.saldos.creados) }} aplican</span>
                    </div>
                </div>
                <p
                    v-else
                    class="text-sm text-muted"
                >
                    Sin CSV de saldos a favor.
                </p>
                <template v-if="resultado.errores_csv.length">
                    <span class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">{{ formatearEntero(csvSinUsar.length) }} filas no se usan</span>
                    <div
                        v-for="e in resultado.errores_csv"
                        :key="e.linea"
                        class="flex items-start gap-2.5"
                    >
                        <UIcon
                            :name="e.aviso ? 'i-lucide-info' : 'i-lucide-triangle-alert'"
                            class="mt-0.5 size-4 shrink-0"
                            :class="e.aviso ? 'text-info' : 'text-warning'"
                        />
                        <span class="text-sm"><b>Fila {{ e.linea }}{{ e.cliente_origen ? ` · ${e.cliente_origen}` : '' }}</b> <span class="text-muted">· {{ e.mensaje }}{{ e.aviso ? ' Se usó con aviso.' : ' Se omite.' }}</span></span>
                    </div>
                </template>
                <p class="text-sm text-muted">
                    Cada saldo entra como saldo inicial a favor en el libro (anticipo), con la fecha de la importación.
                </p>
            </div>

            <div
                v-else
                class="flex flex-col gap-2.5 p-4"
                data-prueba="vista-diferencias"
            >
                <div
                    v-for="(x, i) in resultado.dinero.explicacion"
                    :key="`x${i}`"
                    class="flex items-start gap-2.5"
                >
                    <UIcon
                        name="i-lucide-info"
                        class="mt-0.5 size-4 shrink-0 text-info"
                    />
                    <span class="text-sm">{{ x }}</span>
                </div>
                <div
                    v-for="(e, i) in resultado.errores"
                    :key="`e${i}`"
                    class="flex items-start gap-2.5"
                >
                    <UIcon
                        name="i-lucide-triangle-alert"
                        class="mt-0.5 size-4 shrink-0 text-warning"
                    />
                    <span class="text-sm"><b>{{ e.entidad }} {{ e.id_origen }}</b> <span class="text-muted">· {{ e.accion }} · {{ e.mensaje }}</span></span>
                </div>
                <p
                    v-if="!resultado.errores.length && !resultado.dinero.explicacion.length"
                    class="text-sm text-muted"
                >
                    Sin diferencias.
                </p>
            </div>
        </div>

        <footer class="flex flex-wrap items-center gap-2 border-t border-(--ax-borde) p-4">
            <UCheckbox
                v-if="resultado.sin_clave && puede('importacion.correr')"
                v-model="aceptar"
                class="min-w-0 flex-1"
                data-prueba="importar-igual"
            >
                <template #label>
                    Importar igual: <b>{{ formatearEntero(resultado.sin_clave) }} servicios con clave PPPoE nueva</b> (llevarla por el ACS o en visita)
                </template>
            </UCheckbox>
            <span
                v-else
                class="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-muted"
            >
                <UIcon
                    name="i-lucide-check"
                    class="size-4 text-success"
                />
                Todas las claves PPPoE salen de {{ origen }} o de los routers.
            </span>
            <UButton
                label="Atrás"
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="ghost"
                @click="emit('atras')"
            />
            <UButton
                label="Descargar el reporte"
                icon="i-lucide-download"
                color="neutral"
                variant="outline"
                class="hidden sm:inline-flex"
                @click="descargarReporte"
            />
            <UButton
                v-if="puede('importacion.correr')"
                :label="`Importar ${formatearEntero(entran)} servicios`"
                class="glow-brand"
                :disabled="bloqueado"
                :title="bloqueado ? 'Marca «Importar igual» o agrega los routers' : undefined"
                data-prueba="importar-confirmar-abrir"
                @click="emit('importar')"
            />
        </footer>
    </section>
</template>
