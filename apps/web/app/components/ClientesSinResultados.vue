<script setup lang="ts">
/**
 * Sin resultados con criterios (tablero `Busqueda1216Resultados`, `s: vacio`): «Ningún cliente
 * cumple los 7 criterios juntos», cuántos hay en la empresa y cuántos saldrían quitando cada
 * criterio (hasta 8, con `GET /clientes/contar`), con «Quitar». Un conteo que no se pudo leer no se
 * muestra: nunca un número inventado.
 */
const props = defineProps<{
    filtros: EstadoFiltrosClientes
    criterios: CriterioCliente[]
    empresa: string | null
}>()

const emit = defineEmits<{
    quitar: [criterio: CriterioCliente]
    quitarBusqueda: []
    limpiar: []
}>()

const clientesApi = useClientes()
const MAX_CONTEOS = 8

interface Alternativa {
    clave: string
    texto: string
    total: number
    criterio: CriterioCliente | null
}

const totalEmpresa = ref<number | null>(null)
const alternativas = ref<Alternativa[]>([])
const contando = ref(false)
let pedido = 0

const cuantos = computed(() => props.criterios.length + (props.filtros.q.trim() ? 1 : 0))
const titulo = computed(() => (cuantos.value === 1 ? 'Ningún cliente cumple el criterio' : `Ningún cliente cumple los ${cuantos.value} criterios juntos`))

async function calcular() {
    const actual = ++pedido
    contando.value = true
    const candidatos: { clave: string, texto: string, criterio: CriterioCliente | null, filtros: EstadoFiltrosClientes }[] = []
    const q = props.filtros.q.trim()
    if (q) {
        candidatos.push({ clave: 'q', texto: `Sin la búsqueda «${q}»`, criterio: null, filtros: { ...clonarFiltrosClientes(props.filtros), q: '' } })
    }
    for (const criterio of props.criterios) {
        const sin = clonarFiltrosClientes(props.filtros)
        criterio.quitar(sin)
        candidatos.push({ clave: criterio.clave, texto: `Sin «${criterio.etiqueta}: ${criterio.valor}»`, criterio, filtros: sin })
    }
    const lote = candidatos.slice(0, MAX_CONTEOS)
    const [base, ...conteos] = await Promise.all([
        clientesApi.contar(filtrosApiClientes({ ...filtrosClientesVacios(), empresas: [...props.filtros.empresas] })),
        ...lote.map(c => clientesApi.contar(filtrosApiClientes(c.filtros))),
    ])
    if (actual !== pedido) {
        return
    }
    contando.value = false
    totalEmpresa.value = base?.ok ? base.data : null
    alternativas.value = lote
        .map((c, i) => {
            const r = conteos[i]
            return r?.ok ? { clave: c.clave, texto: c.texto, total: r.data, criterio: c.criterio } : null
        })
        .filter((a): a is Alternativa => a !== null && a.total > 0)
        .sort((a, b) => b.total - a.total)
}

watch(() => JSON.stringify([props.filtros, props.criterios.map(c => c.clave)]), () => void calcular(), { immediate: true })

function quitar(alternativa: Alternativa) {
    if (alternativa.criterio) {
        emit('quitar', alternativa.criterio)
    }
    else {
        emit('quitarBusqueda')
    }
}
</script>

<template>
    <div
        class="mx-auto flex w-full max-w-md flex-col items-center gap-3 px-4 py-10 text-center"
        data-prueba="sin-resultados"
    >
        <span
            class="pastilla-icono size-10 rounded-xl bg-(--ax-panel) text-muted"
            aria-hidden="true"
        >
            <UIcon
                name="i-lucide-filter"
                class="size-5"
            />
        </span>
        <p class="font-semibold text-highlighted">
            {{ titulo }}
        </p>
        <p
            v-if="totalEmpresa !== null && alternativas.length"
            class="text-xs text-muted"
        >
            Hay {{ totalEmpresa.toLocaleString('en-US') }} clientes{{ empresa ? ` en ${empresa}` : '' }}. Quitando un criterio, saldrían:
        </p>
        <p
            v-else-if="contando"
            class="text-xs text-muted"
        >
            Buscando qué criterio quitar…
        </p>
        <p
            v-else
            class="text-xs text-muted"
        >
            Prueba quitando algún criterio.
        </p>
        <ul
            v-if="alternativas.length"
            class="flex w-full flex-col gap-2"
        >
            <li
                v-for="alternativa in alternativas"
                :key="alternativa.clave"
                class="flex items-center gap-3 rounded-xl px-3 py-2 text-start ring ring-(--ax-borde)"
                data-prueba="sin-resultados-opcion"
            >
                <span class="min-w-0 flex-1 truncate text-sm">{{ alternativa.texto }}</span>
                <strong class="shrink-0 tabular-nums">{{ alternativa.total.toLocaleString('en-US') }} {{ alternativa.total === 1 ? 'cliente' : 'clientes' }}</strong>
                <UButton
                    label="Quitar"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    class="shrink-0 rounded-full"
                    @click="quitar(alternativa)"
                />
            </li>
        </ul>
        <UButton
            label="Limpiar todo"
            icon="i-lucide-circle-x"
            color="neutral"
            variant="ghost"
            size="sm"
            data-prueba="sin-resultados-limpiar"
            @click="$emit('limpiar')"
        />
    </div>
</template>
