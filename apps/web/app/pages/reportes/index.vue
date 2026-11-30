<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

definePageMeta({ permiso: 'reportes.ver' })

useHead({ title: 'Reportes · ArgosIsp' })

/**
 * Catálogo de reportes (tablero ContaReportes): categorías a la izquierda, la lista con su buscador
 * en medio y, a la derecha, los envíos programados y las descargas recientes. Cada reporte respeta
 * la empresa activa y se descarga con los mismos filtros.
 * - «Rentabilidad» (ganancia por zona, plan y router) no se muestra: decisión 5 del PM, más adelante.
 * - Los envíos programados (decisión 6) viven en Reportes › Envíos programados (`/reportes/envios`).
 * - Favoritos (`GET /reportes/catalogo`, `PUT/DELETE /reportes/favoritos/:reporte`): la estrella de
 *   cada reporte del catálogo de la API; se guardan en el usuario. Si el catálogo no se puede leer
 *   se dice con «Reintentar», sin lista inventada. Las descargas recientes están en la bitácora.
 */
const { puede } = usePermisos()

type Categoria = 'cobranza' | 'ingresos' | 'caja' | 'contabilidad' | 'fiscal'

interface EntradaCatalogo {
    clave: string
    titulo: string
    descripcion: string
    icono: string
    to: string
    categoria: Categoria
}

const CATEGORIAS: { id: Categoria | 'todos' | 'favoritos', etiqueta: string, icono: string }[] = [
    { id: 'favoritos', etiqueta: 'Favoritos', icono: 'i-lucide-star' },
    { id: 'todos', etiqueta: 'Todos', icono: 'i-lucide-layout-grid' },
    { id: 'cobranza', etiqueta: 'Cobranza y cartera', icono: 'i-lucide-hand-coins' },
    { id: 'ingresos', etiqueta: 'Ingresos y clientes', icono: 'i-lucide-trending-up' },
    { id: 'caja', etiqueta: 'Caja y bancos', icono: 'i-lucide-landmark' },
    { id: 'contabilidad', etiqueta: 'Contabilidad', icono: 'i-lucide-book-open' },
    { id: 'fiscal', etiqueta: 'Fiscal', icono: 'i-lucide-receipt' },
]

const ETIQUETA_CATEGORIA = Object.fromEntries(CATEGORIAS.map(c => [c.id, c.etiqueta])) as Record<Categoria, string>

const CATEGORIA_REPORTE: Record<ClaveReporte, Categoria> = {
    'cartera-vencida': 'cobranza',
    'facturado-vs-cobrado': 'cobranza',
    'cobranza-diaria': 'cobranza',
    'promesas': 'cobranza',
    'ingresos': 'ingresos',
    'altas-bajas': 'ingresos',
    'bonificaciones': 'ingresos',
    'cierres-caja': 'caja',
    'egresos': 'contabilidad',
    'cuentas-por-pagar': 'contabilidad',
    'iva': 'fiscal',
}

const entradas = computed<EntradaCatalogo[]>(() => [
    ...CLAVES_REPORTE.map(clave => ({ clave, ...REPORTES[clave], to: `/reportes/${clave}`, categoria: CATEGORIA_REPORTE[clave] ?? 'contabilidad' })),
    // B11 (decisión del PM del 30 nov 2026): solo con el permiso de ver las cuentas internas.
    ...(puede('contabilidad.ver_cuentas_internas') ? [{ clave: 'recibos', titulo: 'Cobros en cajas sin factura', descripcion: 'Recibos de pago: lo cobrado en cajas sin factura y los cargos que no se facturan.', icono: 'i-lucide-receipt-text', to: '/reportes/recibos', categoria: 'ingresos' as const }] : []),
    { clave: 'lealtad', titulo: 'Lealtad', descripcion: 'Puntos emitidos, canjeados y vencidos, y lo que se debe en puntos contra 2.1.10.', icono: 'i-lucide-gem', to: '/reportes/lealtad', categoria: 'ingresos' as const },
    ...(puede('libro.ver')
        ? [
                { clave: 'balance', titulo: 'Balance general', descripcion: 'Lo que tiene, lo que debe y el capital de cada empresa a una fecha.', icono: 'i-lucide-scale', to: '/reportes/balance', categoria: 'contabilidad' as const },
                { clave: 'resultados', titulo: 'Estado de resultados', descripcion: 'Ingresos, gastos y la ganancia o pérdida de un periodo.', icono: 'i-lucide-trending-up', to: '/reportes/resultados', categoria: 'contabilidad' as const },
            ]
        : []),
    ...(puede('libros.ver') ? [{ clave: 'libros-legales', titulo: 'Libros de ventas y compras', descripcion: 'Vista previa de los libros que pide la SAT, con folio cuando el mes está cerrado.', icono: 'i-lucide-book-marked', to: '/libros', categoria: 'fiscal' as const }] : []),
    ...(puede('fiscal.ver') ? [{ clave: 'comparador', titulo: 'Comparador de regímenes', descripcion: 'Cuánto ISR pagarías en cada régimen con los datos del libro.', icono: 'i-lucide-git-compare', to: '/fiscal/comparador', categoria: 'fiscal' as const }] : []),
])

/* Favoritos: el catálogo de la API dice cuáles reportes se pueden marcar y cuáles están marcados. */
const toast = useToast()
const catalogo = shallowRef<ReporteCatalogo[] | null>(null)
const problemaCatalogo = ref<Problem | null>(null)
const cambiando = ref<string | null>(null)

async function cargarCatalogo() {
    problemaCatalogo.value = null
    const r = await useReportesCatalogo().listar()
    catalogo.value = r.ok ? r.data : null
    problemaCatalogo.value = r.ok ? null : r.problema
}

function esFavorito(clave: string): boolean {
    return catalogo.value?.find(r => r.codigo === clave)?.favorito ?? false
}

/** Solo los reportes del catálogo de la API se pueden marcar (balance, lealtad y libros legales no). */
function esMarcable(clave: string): boolean {
    return catalogo.value?.some(r => r.codigo === clave) ?? false
}

async function alternarFavorito(entrada: EntradaCatalogo) {
    if (cambiando.value) {
        return
    }
    const activo = !esFavorito(entrada.clave)
    cambiando.value = entrada.clave
    const r = await useReportesCatalogo().favorito(entrada.clave, activo)
    cambiando.value = null
    if (!r.ok) {
        toast.add({ title: 'No se pudo cambiar el favorito', description: r.problema.detail ?? r.problema.title, icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    catalogo.value = (catalogo.value ?? []).map(e => (e.codigo === entrada.clave ? { ...e, favorito: r.data.favorito } : e))
    toast.add({ title: r.data.favorito ? `«${entrada.titulo}» es favorito` : `«${entrada.titulo}» ya no es favorito`, icon: 'i-lucide-star', color: 'success' })
}

onMounted(cargarCatalogo)

const categoria = ref<Categoria | 'todos' | 'favoritos'>('todos')
const busqueda = ref('')

function sinAcentos(texto: string): string {
    return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

const visibles = computed(() => {
    const q = sinAcentos(busqueda.value.trim())
    return entradas.value.filter(e => (categoria.value === 'todos' || (categoria.value === 'favoritos' ? esFavorito(e.clave) : e.categoria === categoria.value))
        && (!q || sinAcentos(`${e.titulo} ${e.descripcion}`).includes(q)))
})

function cuenta(id: Categoria | 'todos' | 'favoritos'): number | null {
    if (id === 'favoritos') {
        return catalogo.value ? entradas.value.filter(e => esFavorito(e.clave)).length : null
    }
    return id === 'todos' ? entradas.value.length : entradas.value.filter(e => e.categoria === id).length
}

const vistaMovil = ref<'lista' | 'categorias'>('lista')
</script>

<template>
    <PanelPagina
        id="reportes"
        titulo="Reportes"
        icono="i-lucide-file-chart-column"
        :descripcion="`${entradas.length} reportes · se descargan en Excel y respetan la empresa activa`"
    >
        <template #acciones>
            <ContaSelectorEmpresa />
        </template>

        <ContaCuerpo>
            <div class="grid min-h-0 flex-1 gap-4 lg:grid-cols-[14.5rem_minmax(0,1fr)_20rem]">
                <!-- Categorías. -->
                <nav
                    class="surface-card flex min-h-0 flex-col gap-1 overflow-auto rounded-[1.375rem] p-3"
                    :class="vistaMovil === 'categorias' ? '' : 'max-lg:hidden'"
                    aria-label="Categorías de reportes"
                    data-prueba="categorias-reportes"
                >
                    <UButton
                        v-for="cat in CATEGORIAS"
                        :key="cat.id"
                        :icon="cat.icono"
                        color="neutral"
                        :variant="categoria === cat.id ? 'soft' : 'ghost'"
                        :aria-pressed="categoria === cat.id"
                        class="justify-start rounded-xl px-3 py-2.5"
                        :class="categoria === cat.id ? 'text-primary' : ''"
                        :data-categoria="cat.id"
                        @click="categoria = cat.id; vistaMovil = 'lista'"
                    >
                        <span class="flex-1 text-start">{{ cat.etiqueta }}</span>
                        <span
                            v-if="cuenta(cat.id) !== null"
                            class="text-xs text-muted tabular-nums"
                        >{{ cuenta(cat.id) }}</span>
                    </UButton>
                    <p class="mt-auto flex gap-2 rounded-xl bg-(--ax-panel) p-3 text-xs text-muted">
                        <UIcon
                            name="i-lucide-info"
                            class="mt-px size-3.5 shrink-0"
                        />
                        Cada número de un reporte abre su detalle: de un total llegas a la factura y a su asiento.
                    </p>
                </nav>

                <!-- Lista con buscador. -->
                <ContaIsla
                    llenar
                    :class="vistaMovil === 'lista' ? '' : 'max-lg:hidden'"
                >
                    <template #cabecera>
                        <div class="flex items-center gap-2">
                            <UButton
                                icon="i-lucide-list-filter"
                                color="neutral"
                                variant="outline"
                                class="rounded-full lg:hidden"
                                aria-label="Elegir categoría"
                                @click="vistaMovil = 'categorias'"
                            />
                            <UInput
                                v-model="busqueda"
                                icon="i-lucide-search"
                                placeholder="Buscar un reporte: «morosos», «IVA», «caja»…"
                                aria-label="Buscar un reporte"
                                class="w-full xl:w-[30rem]"
                                :ui="{ base: 'rounded-full' }"
                                data-prueba="buscar-reporte"
                            />
                        </div>
                    </template>
                    <template #herramientas>
                        <span class="text-xs text-muted tabular-nums">{{ visibles.length }} de {{ entradas.length }}</span>
                    </template>

                    <div
                        v-if="problemaCatalogo && categoria === 'favoritos'"
                        class="p-4"
                    >
                        <ProblemaAlerta
                            :problema="problemaCatalogo"
                            :reintentar="cargarCatalogo"
                        />
                    </div>
                    <UEmpty
                        v-else-if="categoria === 'favoritos' && !visibles.length"
                        icon="i-lucide-star"
                        title="Aún no tienes favoritos"
                        description="Toca la estrella de un reporte para tenerlo aquí, a un toque."
                        variant="naked"
                    />
                    <UEmpty
                        v-else-if="!visibles.length"
                        icon="i-lucide-search-x"
                        title="Ningún reporte coincide"
                        description="Prueba con otra palabra o elige «Todos»."
                        variant="naked"
                    />
                    <ul
                        v-else
                        class="divide-y divide-(--ax-borde)"
                        data-prueba="lista-reportes"
                    >
                        <li
                            v-for="entrada in visibles"
                            :key="entrada.clave"
                            class="flex items-center hover:bg-(--ax-fila-hover)"
                        >
                            <ULink
                                :to="entrada.to"
                                class="flex min-w-0 flex-1 items-center gap-3 py-3 ps-4"
                                :data-prueba="`reporte-${entrada.clave}`"
                            >
                                <span class="pastilla-icono pastilla-tono tono-marca size-10 shrink-0 rounded-xl">
                                    <UIcon
                                        :name="entrada.icono"
                                        class="size-5"
                                    />
                                </span>
                                <span class="flex min-w-0 flex-1 flex-col">
                                    <span class="truncate text-sm font-semibold text-highlighted">{{ entrada.titulo }}</span>
                                    <span class="truncate text-xs text-muted sm:text-sm">{{ entrada.descripcion }}</span>
                                </span>
                                <UBadge
                                    :label="ETIQUETA_CATEGORIA[entrada.categoria]"
                                    color="neutral"
                                    variant="soft"
                                    class="hidden shrink-0 md:inline-flex"
                                />
                                <UIcon
                                    name="i-lucide-chevron-right"
                                    class="size-4 shrink-0 text-muted"
                                />
                            </ULink>
                            <UButton
                                v-if="esMarcable(entrada.clave)"
                                icon="i-lucide-star"
                                color="neutral"
                                variant="ghost"
                                class="mx-2 shrink-0"
                                :class="esFavorito(entrada.clave) ? 'text-warning' : ''"
                                :aria-label="`${esFavorito(entrada.clave) ? 'Quitar de favoritos' : 'Marcar como favorito'}: ${entrada.titulo}`"
                                :aria-pressed="esFavorito(entrada.clave)"
                                :loading="cambiando === entrada.clave"
                                :data-favorito="entrada.clave"
                                @click="alternarFavorito(entrada)"
                            />
                            <span
                                v-else
                                class="w-14 shrink-0"
                            />
                        </li>
                    </ul>
                </ContaIsla>

                <!-- Envíos programados y descargas recientes. -->
                <div class="flex min-h-0 flex-col gap-4 max-lg:hidden">
                    <section
                        class="surface-card flex flex-col gap-2 rounded-[1.375rem] p-4"
                        aria-labelledby="titulo-envios"
                        data-prueba="envios-programados"
                    >
                        <div class="flex items-center justify-between gap-2">
                            <h2
                                id="titulo-envios"
                                class="text-base font-semibold text-highlighted"
                            >
                                Envíos programados
                            </h2>
                            <UBadge
                                label="Nuevo"
                                color="secondary"
                                variant="soft"
                                size="sm"
                            />
                        </div>
                        <p class="text-xs text-muted">
                            Llegan por correo como archivo, solo a personas con permiso o a correos de la lista aprobada; nunca con datos de otra empresa.
                        </p>
                        <UButton
                            v-if="puede('reportes.programar_envio')"
                            label="Ver envíos programados"
                            icon="i-lucide-send"
                            to="/reportes/envios"
                            color="neutral"
                            variant="outline"
                            class="self-start rounded-full"
                            data-prueba="ver-envios"
                        />
                    </section>
                    <section
                        class="surface-card flex min-h-0 flex-1 flex-col gap-2 rounded-[1.375rem] p-4"
                        aria-labelledby="titulo-descargas"
                    >
                        <h2
                            id="titulo-descargas"
                            class="text-base font-semibold text-highlighted"
                        >
                            Descargas recientes
                        </h2>
                        <p class="text-xs text-muted">
                            Quedan en la bitácora: quién exportó qué
                        </p>
                        <UButton
                            v-if="puede('bitacora.ver')"
                            label="Ver en la bitácora"
                            icon="i-lucide-scroll-text"
                            to="/bitacora"
                            color="neutral"
                            variant="outline"
                            class="self-start rounded-full"
                        />
                    </section>
                </div>
            </div>
        </ContaCuerpo>
    </PanelPagina>
</template>
