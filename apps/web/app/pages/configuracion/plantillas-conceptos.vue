<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { TableColumn } from '@nuxt/ui'

/**
 * Ajustes › Facturación y cobro › Conceptos y adicionales (tablero B11CargoNoFacturable y su
 * versión de teléfono, aprobados por el PM el 30 nov 2026). Pestañas en la misma tarjeta:
 * - Conceptos de cargo (`GET /conceptos-cargo`): concepto, tipo, cuenta de ingreso, si lleva IVA y
 *   «¿Se factura?». Un concepto que no se factura se cobra con un recibo: no va a la SAT y no lleva
 *   IVA. Tocar uno lo edita en un panel lateral (`facturas.configurar_conceptos`).
 * - Adicionales (`GET /adicionales`, decisión 30) con el tipo «IP pública».
 * Cada lista muestra su error con «Reintentar»; sin permiso, la pestaña no aparece.
 */
definePageMeta({ permiso: ['facturas.ver', 'adicionales.ver'] })

useHead({ title: 'Conceptos y adicionales · ArgosIsp' })

const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()
const { empresa, empresaId } = useEmpresaActiva()
const toast = useToast()

type Pestana = 'conceptos' | 'adicionales'
const pestana = computed<Pestana>({
    get: () => (route.query.tab === 'adicionales' || !puede('facturas.ver') ? 'adicionales' : 'conceptos'),
    set: (valor) => {
        void router.replace({ query: { ...route.query, tab: valor === 'conceptos' ? undefined : valor } })
    },
})

const conceptos = shallowRef<ConceptoCargo[] | null>(null)
const problemaConceptos = ref<Problem | null>(null)
const cargandoConceptos = ref(false)
const adicionales = shallowRef<Adicional[] | null>(null)
const problemaAdicionales = ref<Problem | null>(null)
const cargandoAdicionales = ref(false)

async function cargarConceptos() {
    cargandoConceptos.value = true
    const resultado = await useConceptosCargo().listar()
    cargandoConceptos.value = false
    conceptos.value = resultado.ok ? resultado.data : null
    problemaConceptos.value = resultado.ok ? null : resultado.problema
}

async function cargarAdicionales() {
    cargandoAdicionales.value = true
    const resultado = await useAdicionales().activos()
    cargandoAdicionales.value = false
    adicionales.value = resultado.ok ? resultado.data : null
    problemaAdicionales.value = resultado.ok ? null : resultado.problema
}

function cargar() {
    if (puede('facturas.ver')) {
        void cargarConceptos()
    }
    if (puede('adicionales.ver')) {
        void cargarAdicionales()
    }
}
onMounted(cargar)
watch(empresaId, cargar)

const pestanas = computed<PestanaItem[]>(() => [
    ...(puede('facturas.ver') ? [{ label: 'Conceptos de cargo', value: 'conceptos', icon: 'i-lucide-file-text', contador: conceptos.value?.length }] : []),
    ...(puede('adicionales.ver') ? [{ label: 'Adicionales', value: 'adicionales', icon: 'i-lucide-circle-plus', contador: adicionales.value?.length }] : []),
])

const columnas: TableColumn<ConceptoCargo>[] = [
    { accessorKey: 'nombre', header: 'Concepto' },
    { accessorKey: 'tipo', header: 'Tipo', meta: { class: { th: 'w-28 max-md:hidden', td: 'w-28 max-md:hidden' } } },
    { accessorKey: 'cuenta_codigo', header: 'Cuenta de ingreso', meta: { class: { th: 'max-lg:hidden', td: 'max-lg:hidden' } } },
    { accessorKey: 'gravable', header: 'Lleva IVA', meta: { class: { th: 'w-28 max-md:hidden', td: 'w-28 max-md:hidden' } } },
    { accessorKey: 'facturable', header: '¿Se factura?', meta: { class: { th: 'w-40', td: 'w-40' } } },
]

function seFactura(concepto: ConceptoCargo): boolean {
    return concepto.facturable ?? true
}

/* Panel lateral: nuevo o editar. */
const panelAbierto = ref(false)
const elegido = shallowRef<ConceptoCargo | null>(null)
function abrir(concepto: ConceptoCargo | null) {
    elegido.value = concepto
    panelAbierto.value = true
}
function alElegir(_evento: Event, fila: { original: ConceptoCargo }) {
    abrir(fila.original)
}
function alGuardar(concepto: ConceptoCargo) {
    toast.add({ title: `${concepto.nombre} guardado`, description: seFactura(concepto) ? undefined : 'No se factura: al cobrarlo se entrega un recibo.', icon: 'i-lucide-circle-check', color: 'success' })
    void cargarConceptos()
}
</script>

<template>
    <ConfiguracionMarco
        id="plantillas-conceptos"
        empresas
    >
        <template
            v-if="pestana === 'conceptos' && puede('facturas.configurar_conceptos')"
            #accion-principal
        >
            <UButton
                label="Nuevo concepto"
                icon="i-lucide-plus"
                class="glow-brand rounded-full"
                data-prueba="nuevo-concepto"
                @click="abrir(null)"
            />
        </template>

        <section class="surface-card flex flex-col rounded-2xl lg:min-h-0 lg:flex-1 lg:overflow-hidden">
            <div class="flex flex-wrap items-center gap-3 border-b border-(--ax-borde) p-3 sm:px-4">
                <Pestanas
                    v-model="pestana"
                    data-prueba="pestanas-conta"
                    :items="pestanas"
                    etiqueta="Conceptos y adicionales"
                    class="max-sm:w-full"
                />
            </div>

            <!-- Conceptos de cargo -->
            <div
                v-if="pestana === 'conceptos'"
                class="flex min-h-0 flex-1 flex-col"
                data-prueba="bloque-conceptos"
            >
                <ProblemaAlerta
                    v-if="problemaConceptos"
                    class="m-3"
                    :problema="problemaConceptos"
                    :reintentar="cargarConceptos"
                    :reintentando="cargandoConceptos"
                />
                <USkeleton
                    v-else-if="!conceptos"
                    class="m-4 h-32"
                />
                <div
                    v-else
                    class="min-h-0 flex-1 overflow-y-auto"
                >
                    <UTable
                        :data="conceptos"
                        :columns="columnas"
                        sticky
                        :ui="{ root: 'rounded-none bg-transparent ring-0 shadow-none dark:shadow-none', td: 'py-3', tr: 'cursor-pointer' }"
                        data-prueba="tabla-conceptos"
                        @select="alElegir"
                    >
                        <template #nombre-cell="{ row }">
                            <span
                                class="flex min-w-0 flex-wrap items-center gap-2"
                                :data-concepto="row.original.id"
                            >
                                <span
                                    class="font-semibold"
                                    :class="row.original.activo ? 'text-highlighted' : 'text-muted line-through'"
                                >{{ row.original.nombre }}</span>
                                <UBadge
                                    v-if="row.original.codigo_sistema"
                                    label="de sistema"
                                    color="neutral"
                                    variant="subtle"
                                    size="sm"
                                />
                            </span>
                        </template>
                        <template #tipo-cell="{ row }">
                            <span class="text-sm text-muted">{{ row.original.tipo === 'producto' ? 'Producto' : 'Servicio' }}</span>
                        </template>
                        <template #cuenta_codigo-cell="{ row }">
                            <span class="text-sm text-muted">
                                <template v-if="seFactura(row.original)">{{ row.original.cuenta_codigo }}<template v-if="row.original.cuenta_nombre"> {{ row.original.cuenta_nombre }}</template></template>
                                <template v-else>4.3.01 Ingresos sin factura</template>
                            </span>
                        </template>
                        <template #gravable-cell="{ row }">
                            <span
                                v-if="!seFactura(row.original)"
                                class="text-sm text-muted"
                            >No aplica</span>
                            <span
                                v-else
                                class="text-sm"
                            >{{ row.original.gravable ? 'Sí' : 'No' }}</span>
                        </template>
                        <template #facturable-cell="{ row }">
                            <UBadge
                                :label="seFactura(row.original) ? 'Se factura' : 'No se factura'"
                                :icon="seFactura(row.original) ? 'i-lucide-shield-check' : 'i-lucide-receipt-text'"
                                :color="seFactura(row.original) ? 'neutral' : 'info'"
                                variant="subtle"
                                size="sm"
                                :data-facturable="seFactura(row.original) ? 'si' : 'no'"
                            />
                        </template>
                        <template #empty>
                            <UEmpty
                                icon="i-lucide-file-text"
                                title="Sin conceptos"
                                variant="naked"
                            />
                        </template>
                    </UTable>
                </div>
                <p class="mt-auto flex items-start gap-2 border-t border-(--ax-borde) px-4 py-3 text-xs text-muted">
                    <UIcon
                        name="i-lucide-info"
                        class="mt-0.5 size-3.5 shrink-0"
                    />
                    Un concepto que no se factura se cobra con un recibo: no va a la SAT y no lleva IVA. Úsalo solo para cobros de control.
                </p>
            </div>

            <!-- Adicionales -->
            <div
                v-else
                class="flex min-h-0 flex-1 flex-col"
                data-prueba="bloque-adicionales"
            >
                <ProblemaAlerta
                    v-if="problemaAdicionales"
                    class="m-3"
                    :problema="problemaAdicionales"
                    :reintentar="cargarAdicionales"
                    :reintentando="cargandoAdicionales"
                />
                <USkeleton
                    v-else-if="!adicionales"
                    class="m-4 h-24"
                />
                <div
                    v-else
                    class="px-4"
                >
                    <ConfiguracionFila
                        v-for="adicional in adicionales"
                        :key="adicional.id"
                        :etiqueta="adicional.nombre"
                        :fuerte="adicional.tipo === 'ip_publica'"
                        :data-adicional="adicional.codigo"
                    >
                        <UBadge
                            v-if="adicional.tipo === 'ip_publica'"
                            label="tipo IP pública"
                            icon="i-lucide-globe"
                            color="secondary"
                            variant="subtle"
                            size="sm"
                        />
                        <span>{{ adicional.precio_sugerido ? `${formatearQuetzales(adicional.precio_sugerido)} /mes` : 'Sin precio sugerido' }}</span>
                    </ConfiguracionFila>
                    <p
                        v-if="!adicionales.length"
                        class="py-3 text-sm text-muted"
                    >
                        Sin adicionales activos.
                    </p>
                </div>
                <p class="mt-auto flex items-start gap-2 border-t border-(--ax-borde) px-4 py-3 text-xs text-muted">
                    <UIcon
                        name="i-lucide-info"
                        class="mt-0.5 size-3.5 shrink-0"
                    />
                    El tipo «IP pública» cambia la IP del servicio por una de la red pública de su router y la libera al quitarlo. Los planes empresariales pueden traerla incluida.
                    <ULink
                        to="/adicionales"
                        class="ms-auto shrink-0 text-primary"
                    >Abrir adicionales</ULink>
                </p>
            </div>
        </section>

        <ConceptoCargoSlideover
            v-model:open="panelAbierto"
            :concepto="elegido"
            :empresa="empresa?.nombre_comercial ?? 'La empresa activa'"
            @hecho="alGuardar"
        />
    </ConfiguracionMarco>
</template>
