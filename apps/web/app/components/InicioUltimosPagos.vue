<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «Últimos pagos» de Inicio (`pagos.ver`): los últimos con el cliente, el método y la hora; 5 en
 * escritorio y 3 en el teléfono, con Todos/Registrados/Anulados. Con error lo dice y ofrece
 * «Reintentar»; nunca una lista vacía que parezca «sin pagos». «Ver todos los pagos» va al pie,
 * así la tarjeta mide lo mismo que «Para hoy».
 */
defineExpose({ cargar })

const { puede, enlace } = usePermisos()
const pagos = shallowRef<Pago[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const filtro = ref<'todos' | 'registrado' | 'anulado'>('todos')
const nombres = useNombresClientes()
const pestanas = [
    { label: 'Todos', value: 'todos' },
    { label: 'Registrados', value: 'registrado' },
    { label: 'Anulados', value: 'anulado' },
]
const visibles = computed(() => (pagos.value ?? []).filter(pago => filtro.value === 'todos' || pago.estado === filtro.value).slice(0, 5))

async function cargar() {
    cargando.value = true
    const resultado = await usePagos().listar({ limit: 12 })
    cargando.value = false
    pagos.value = resultado.ok ? resultado.data.data : null
    problema.value = resultado.ok ? null : resultado.problema
    if (resultado.ok && puede('clientes.ver')) {
        void nombres.cargar(resultado.data.data.map(pago => pago.cliente_id))
    }
}

function nombreCliente(id: number): string {
    return puede('clientes.ver') ? nombres.nombre(id) : `Cliente #${id}`
}

/** «Efectivo · 11:26» (hoy) o «Efectivo · 14 dic, 11:26». */
function subtitulo(pago: Pago): string {
    const cuando = fechaGuatemala(pago.created_at) === hoyGuatemala()
        ? formatearHora(pago.created_at)
        : `${formatearFechaCorta(pago.created_at)}, ${formatearHora(pago.created_at)}`
    return `${ETIQUETAS_METODO[pago.metodo]} · ${cuando}`
}

onMounted(cargar)
</script>

<template>
    <section
        class="flex min-w-0 flex-col surface-card lg:h-full px-3.5 py-3 lg:px-4"
        aria-labelledby="titulo-ultimos-pagos"
        data-prueba="ultimos-pagos"
    >
        <header class="flex flex-wrap items-center justify-between gap-2 pb-1.5">
            <h2
                id="titulo-ultimos-pagos"
                class="text-sm font-semibold text-highlighted"
            >
                Últimos pagos
            </h2>
            <UTabs
                v-model="filtro"
                :items="pestanas"
                :content="false"
                size="xs"
                aria-label="Filtrar los últimos pagos"
            />
        </header>
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <div
            v-else-if="pagos === null"
            class="flex flex-col gap-2"
        >
            <USkeleton
                v-for="i in 5"
                :key="i"
                class="h-11 w-full"
                :class="i > 3 ? 'max-lg:hidden' : ''"
            />
        </div>
        <ul
            v-else-if="visibles.length"
            class="-mx-2 flex flex-col"
        >
            <ListaItem
                v-for="(pago, indice) in visibles"
                :key="pago.id"
                :titulo="nombreCliente(pago.cliente_id)"
                :subtitulo="subtitulo(pago)"
                :valor="`${pago.estado === 'anulado' ? '' : '+'}${formatearQuetzales(pago.monto)}`"
                :to="enlace(`/pagos/${pago.id}`)"
                :class="indice >= 3 ? 'max-lg:hidden' : ''"
            >
                <template
                    v-if="pago.estado === 'anulado'"
                    #derecha
                >
                    <EstadoPagoBadge
                        :estado="pago.estado"
                        size="sm"
                    />
                </template>
            </ListaItem>
        </ul>
        <div
            v-else
            class="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center"
            data-prueba="ultimos-pagos-vacio"
        >
            <p class="text-xs text-muted">
                {{ filtro === 'todos' ? 'Los pagos que se registren aparecen aquí.' : 'Ninguno de los últimos pagos tiene ese estado.' }}
            </p>
        </div>
        <div class="mt-auto pt-1.5">
            <UButton
                :to="enlace('/pagos')"
                label="Ver todos los pagos"
                trailing-icon="i-lucide-chevron-right"
                variant="link"
                size="sm"
                class="px-0"
            />
        </div>
    </section>
</template>
