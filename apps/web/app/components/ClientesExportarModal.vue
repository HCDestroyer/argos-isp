<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «¿Exportar los 37 clientes?» (tablero `Busqueda1216Resultados`, `m: exportar`; recomendación 3 del
 * PM: permiso propio `clientes.exportar`). Excel o CSV, columnas por grupos y el NIT o DPI apagado
 * de fábrica. Sale con los mismos criterios; nunca contraseñas PPPoE. Queda en la bitácora.
 */
const props = defineProps<{
    filtros: FiltrosClientes
    total: number | null
    criterios: number
}>()

const abierto = defineModel<boolean>('open', { default: false })

const { puede } = usePermisos()
const clientesApi = useClientes()
const toast = useToast()

interface Grupo {
    clave: string
    etiqueta: string
    columnas: ColumnaExportarClientes[]
    permiso?: string
}

const GRUPOS: Grupo[] = [
    { clave: 'cliente', etiqueta: 'Datos del cliente', columnas: ['codigo', 'nombre', 'tipo', 'nombre_fiscal', 'cliente_desde'] },
    { clave: 'contacto', etiqueta: 'Contacto', columnas: ['telefono', 'movil', 'email'] },
    { clave: 'direccion', etiqueta: 'Dirección', columnas: ['direccion', 'referencia', 'zona'] },
    { clave: 'servicios', etiqueta: 'Servicios y estado', columnas: ['servicios'] },
    { clave: 'saldo', etiqueta: 'Saldo y antigüedad', columnas: ['saldo', 'deuda_dias'], permiso: 'clientes.estado_cuenta' },
    { clave: 'nit', etiqueta: 'NIT o DPI', columnas: ['nit_cui'] },
]

const FORMATOS: { valor: FormatoExportarClientes, etiqueta: string }[] = [
    { valor: 'xlsx', etiqueta: 'Excel (XLSX)' },
    { valor: 'csv', etiqueta: 'CSV' },
]

const grupos = computed(() => GRUPOS.filter(g => !g.permiso || puede(g.permiso)))
const formato = ref<FormatoExportarClientes>('xlsx')
const elegidos = ref<string[]>([])
const enviando = ref(false)
const problema = ref<Problem | null>(null)

watch(abierto, (valor) => {
    if (valor) {
        elegidos.value = grupos.value.filter(g => g.clave !== 'nit').map(g => g.clave)
        problema.value = null
    }
})

const columnas = computed(() => grupos.value.filter(g => elegidos.value.includes(g.clave)).flatMap(g => g.columnas))
const titulo = computed(() => {
    if (props.total === null) {
        return '¿Exportar estos clientes?'
    }
    return props.total === 1 ? '¿Exportar el cliente?' : `¿Exportar los ${props.total.toLocaleString('en-US')} clientes?`
})

function alternar(clave: string) {
    elegidos.value = elegidos.value.includes(clave) ? elegidos.value.filter(c => c !== clave) : [...elegidos.value, clave]
}

async function exportar() {
    if (!columnas.value.length) {
        return
    }
    enviando.value = true
    problema.value = null
    const resultado = await clientesApi.exportar(props.filtros, formato.value, columnas.value)
    enviando.value = false
    if (!resultado.ok) {
        problema.value = resultado.problema
        return
    }
    const enlace = document.createElement('a')
    enlace.href = URL.createObjectURL(resultado.data)
    enlace.download = `clientes-${new Date().toISOString().slice(0, 10)}.${formato.value}`
    enlace.click()
    URL.revokeObjectURL(enlace.href)
    abierto.value = false
    toast.add({ title: 'Exportación lista', description: 'El archivo se descargó y quedó en la bitácora con tu nombre.', color: 'success', icon: 'i-lucide-download' })
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        :title="titulo"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-lg' }"
    >
        <template #title>
            <ModalTitulo
                :texto="titulo"
                icono="i-lucide-download"
            />
        </template>
        <template #body>
            <div
                class="flex flex-col gap-4"
                data-prueba="exportar-clientes"
            >
                <div class="flex flex-col gap-2">
                    <span class="text-sm font-semibold text-highlighted">Formato</span>
                    <BotonesOpcion
                        v-model="formato"
                        :opciones="FORMATOS"
                        etiqueta="Formato"
                    />
                </div>
                <div class="flex flex-col gap-2">
                    <span class="text-sm font-semibold text-highlighted">Qué columnas</span>
                    <div
                        class="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label="Qué columnas"
                    >
                        <UButton
                            v-for="grupo in grupos"
                            :key="grupo.clave"
                            :label="grupo.etiqueta"
                            :icon="elegidos.includes(grupo.clave) ? 'i-lucide-check' : undefined"
                            color="neutral"
                            :variant="elegidos.includes(grupo.clave) ? 'subtle' : 'outline'"
                            :aria-pressed="elegidos.includes(grupo.clave)"
                            size="sm"
                            class="rounded-full"
                            :class="elegidos.includes(grupo.clave) ? 'text-primary' : ''"
                            :data-grupo="grupo.clave"
                            @click="alternar(grupo.clave)"
                        />
                    </div>
                    <p
                        v-if="!columnas.length"
                        class="text-xs text-error"
                    >
                        Elige al menos un grupo de columnas.
                    </p>
                </div>
                <p class="text-xs text-muted">
                    Sale con {{ criterios === 1 ? 'el mismo criterio' : `los mismos ${criterios} criterios` }}. Nunca salen contraseñas PPPoE ni datos de tarjetas. La exportación queda en la bitácora con tu nombre.
                </p>
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                    :reintentar="exportar"
                    :reintentando="enviando"
                />
            </div>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    label="Cancelar"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="abierto = false"
                />
                <UButton
                    :label="total === null ? 'Exportar' : `Exportar ${total.toLocaleString('en-US')}`"
                    icon="i-lucide-download"
                    :loading="enviando"
                    :disabled="!columnas.length"
                    data-prueba="exportar-confirmar"
                    @click="exportar"
                />
            </div>
        </template>
    </UModal>
</template>
