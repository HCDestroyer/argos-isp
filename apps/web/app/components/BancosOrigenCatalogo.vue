<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { DropdownMenuItem } from '@nuxt/ui'

/**
 * Ajustes › Bancos › Bancos de origen (tablero Bancos, PM 13 dic 2026; decisión 23 del PM): el
 * catálogo único de bancos de donde viene el dinero de una transferencia o ACH (`GET
 * /bancos-origen`, A3). Es para todas las empresas: el admin agrega y edita; cada empresa oculta
 * los que no usa (`ocultar`/`mostrar`, de la empresa activa). Al cobrar, el cajero solo ve los que
 * su empresa no ocultó. «Agregar banco» vive en la cabecera de la tarjeta: la página llama a `nuevo()`.
 */
const { puede } = usePermisos()
const toast = useToast()
const { empresaId, empresa } = useEmpresaActiva()

const bancos = shallowRef<BancoOrigen[]>([])
const cargando = ref(false)
const problema = ref<Problem | null>(null)
const busqueda = ref('')
const ocupado = ref<number | null>(null)

async function cargar() {
    cargando.value = true
    const resultado = await useBancosOrigen().listar()
    cargando.value = false
    bancos.value = resultado.ok ? resultado.data : []
    problema.value = resultado.ok ? null : resultado.problema
}

onMounted(cargar)
watch(empresaId, cargar)

const visibles = computed(() => {
    const termino = normalizarBusqueda(busqueda.value.trim())
    return bancos.value.filter(b => !termino || normalizarBusqueda(b.nombre).includes(termino))
})
const ocultos = computed(() => bancos.value.filter(b => b.oculto).length)

/* Agregar y editar */
const modalAbierto = ref(false)
const editando = shallowRef<BancoOrigen | null>(null)

function abrir(banco: BancoOrigen | null) {
    editando.value = banco
    modalAbierto.value = true
}

function nuevo() {
    abrir(null)
}

function alGuardar(banco: BancoOrigen, esNuevo: boolean) {
    toast.add({ title: esNuevo ? `${banco.nombre} agregado al catálogo` : `${banco.nombre} guardado`, description: 'Para todas las empresas.', icon: 'i-lucide-circle-check', color: 'success' })
    void cargar()
}

/* Ocultar y mostrar en la empresa activa */
async function cambiarOculto(banco: BancoOrigen) {
    ocupado.value = banco.id
    const r = banco.oculto ? await useBancosOrigen().mostrar(banco.id) : await useBancosOrigen().ocultar(banco.id)
    ocupado.value = null
    if (!r.ok) {
        toast.add({ title: r.problema.title, description: r.problema.detail, icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    bancos.value = bancos.value.map(b => (b.id === r.data.id ? r.data : b))
    toast.add({
        title: r.data.oculto ? `${r.data.nombre} oculto` : `${r.data.nombre} visible`,
        description: `${r.data.oculto ? 'Ya no sale' : 'Vuelve a salir'} al cobrar en ${empresa.value?.nombre_comercial ?? 'esta empresa'}.`,
        icon: 'i-lucide-circle-check',
        color: 'success',
    })
}

function menu(banco: BancoOrigen): DropdownMenuItem[] {
    const items: DropdownMenuItem[] = []
    if (puede('bancos_origen.editar')) {
        items.push({ label: 'Editar', icon: ICONOS.editar, onSelect: () => abrir(banco) })
    }
    if (banco.oculto ? puede('bancos_origen.mostrar') : puede('bancos_origen.ocultar')) {
        items.push(empresaId.value
            ? { label: banco.oculto ? 'Mostrar en esta empresa' : 'Ocultar en esta empresa', icon: banco.oculto ? 'i-lucide-eye' : 'i-lucide-eye-off', onSelect: () => void cambiarOculto(banco) }
            : { label: 'Elige una empresa para ocultarlo', icon: 'i-lucide-eye-off', disabled: true })
    }
    return items
}

defineExpose({ nuevo })
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-3"
        data-prueba="pestana-origen"
    >
        <div class="flex flex-wrap items-center gap-2.5">
            <UInput
                v-model="busqueda"
                icon="i-lucide-search"
                placeholder="Buscar banco…"
                aria-label="Buscar banco"
                class="min-w-0 flex-1 max-sm:basis-full sm:max-w-md"
                :ui="{ base: 'rounded-full' }"
                data-prueba="buscar-banco"
            />
            <UBadge
                label="Para todas las empresas"
                icon="i-lucide-globe"
                color="neutral"
                variant="soft"
                class="rounded-full"
            />
        </div>
        <p class="text-sm text-muted">
            Al cobrar una transferencia o un ACH, el cajero elige de aquí el banco de donde viene el dinero. También lo usan el portal y la conciliación.
            <template v-if="empresaId">
                Los ocultos no salen en <strong class="font-semibold text-highlighted">{{ empresa?.nombre_comercial ?? 'esta empresa' }}</strong><template v-if="ocultos">
                    ({{ ocultos }})
                </template>.
            </template>
        </p>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <div
            v-else-if="cargando && !bancos.length"
            class="flex flex-wrap gap-2"
        >
            <USkeleton
                v-for="n in 8"
                :key="n"
                class="h-10 w-32 rounded-full"
            />
        </div>
        <template v-else-if="visibles.length">
            <ul
                class="flex flex-wrap gap-2"
                aria-label="Bancos del catálogo"
                data-prueba="bancos-origen"
            >
                <li
                    v-for="banco in visibles"
                    :key="banco.id"
                    :data-banco="banco.nombre"
                    :data-oculto="banco.oculto"
                >
                    <UDropdownMenu
                        :items="menu(banco)"
                        :disabled="!menu(banco).length"
                        :content="{ align: 'start' }"
                    >
                        <UButton
                            :label="banco.nombre"
                            :icon="banco.oculto ? 'i-lucide-eye-off' : 'i-lucide-landmark'"
                            color="neutral"
                            variant="outline"
                            :loading="ocupado === banco.id"
                            :class="[
                                'rounded-full px-4 py-2',
                                banco.oculto ? 'border border-dashed text-muted ring-0' : 'font-semibold text-highlighted',
                                !banco.activo ? 'line-through opacity-70' : '',
                            ]"
                            :aria-label="`${banco.nombre}${banco.oculto ? ' (oculto en esta empresa)' : ''}${!banco.activo ? ' (fuera de las listas)' : ''}`"
                        />
                    </UDropdownMenu>
                </li>
            </ul>
            <!-- Leyenda: qué quiere decir cada borde (tablero Bancos). -->
            <div
                class="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted"
                data-prueba="leyenda-bancos"
            >
                <span class="inline-flex items-center gap-1.5">
                    <UBadge
                        label="Banco"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="rounded-full"
                    />visible
                </span>
                <span class="inline-flex items-center gap-1.5">
                    <UBadge
                        label="Banco"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="rounded-full border border-dashed font-normal text-muted ring-0"
                    />oculto en esta empresa
                </span>
                <span class="inline-flex items-center gap-1.5">
                    <UBadge
                        label="Banco"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="rounded-full line-through opacity-70"
                    />fuera de las listas
                </span>
                <span class="inline-flex items-center gap-1.5">
                    <UIcon
                        name="i-lucide-info"
                        class="size-3.5"
                    />Clic en un banco: Editar, Ocultar o Mostrar en esta empresa
                </span>
            </div>
        </template>
        <UEmpty
            v-else
            :icon="busqueda ? 'i-lucide-search-x' : 'i-lucide-list'"
            :title="busqueda ? 'Ningún banco coincide' : 'El catálogo está vacío'"
            :description="busqueda ? undefined : 'Agrega los bancos de donde te transfieren tus clientes.'"
            variant="naked"
        />

        <BancoOrigenModal
            v-if="puede('bancos_origen.crear') || puede('bancos_origen.editar')"
            v-model:open="modalAbierto"
            :banco="editando"
            @hecho="alGuardar"
            @recargar="cargar"
        />
    </div>
</template>
