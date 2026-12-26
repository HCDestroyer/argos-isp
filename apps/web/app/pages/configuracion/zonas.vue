<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { DropdownMenuItem, FormSubmitEvent } from '@nuxt/ui'
import * as z from 'zod'

/**
 * Ajustes › Clientes y portal › Zonas (tableros `DirZonas` y `DirZonasMovil`, aprobados por el PM el
 * 26 dic 2026; pantalla nueva): la lista de zonas con su municipio y su empresa sugerida, un aviso
 * de cuántas no tienen municipio (en el directorio de clientes sus clientes se ven solo con la zona),
 * y nueva o editar en un panel lateral. Municipio opcional y en texto libre (decisión del PM).
 */
definePageMeta({ permiso: 'zonas.ver' })
useHead({ title: 'Zonas · ArgosIsp' })

const toast = useToast()
const { puede } = usePermisos()
const { empresas } = useEmpresaActiva()
const servicio = useZonas()

const zonas = shallowRef<Zona[]>([])
const problema = ref<Problem | null>(null)
const cargando = ref(true)

async function cargar() {
    cargando.value = true
    problema.value = null
    const r = await servicio.listar()
    cargando.value = false
    if (!r.ok) {
        problema.value = r.problema
        return
    }
    zonas.value = [...r.data].sort((a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre, 'es'))
}
onMounted(() => void cargar())

const sinMunicipio = computed(() => zonas.value.filter(z => z.activo && !z.municipio).length)

function nombreEmpresa(id: number | null): string {
    return id === null ? '—' : empresas.value.find(e => e.id === id)?.nombre_comercial ?? `Empresa ${id}`
}

/* ---------------------------------------------------------------- nueva y editar */
/** Espejo del validador de A1: nombre de 2 a 100, municipio de 1 a 100 o vacío, empresa o ninguna. */
const esquema = z.object({
    nombre: z.string().trim().min(2, 'Escribe de 2 a 100 caracteres').max(100, 'Escribe de 2 a 100 caracteres'),
    municipio: z.string().trim().max(100, 'Hasta 100 caracteres'),
    empresa_sugerida_id: z.number().int().min(1).nullable(),
})
const formulario = reactive<z.input<typeof esquema>>({ nombre: '', municipio: '', empresa_sugerida_id: null })
const editando = shallowRef<Zona | null>(null)
const abierto = ref(false)
const guardando = ref(false)
const problemaForm = ref<Problem | null>(null)
const form = useTemplateRef('form')

const SIN_EMPRESA = 0
const opcionesEmpresa = computed(() => [
    { label: 'Sin sugerencia (empresa activa)', value: SIN_EMPRESA },
    ...empresas.value.map(e => ({ label: e.nombre_comercial, value: e.id })),
])
const empresaElegida = computed<number>({
    get: () => formulario.empresa_sugerida_id ?? SIN_EMPRESA,
    set: (v) => {
        formulario.empresa_sugerida_id = v === SIN_EMPRESA ? null : v
    },
})

function abrirNueva() {
    editando.value = null
    Object.assign(formulario, { nombre: '', municipio: '', empresa_sugerida_id: null })
    problemaForm.value = null
    abierto.value = true
}

function abrirEditar(zona: Zona) {
    editando.value = zona
    Object.assign(formulario, { nombre: zona.nombre, municipio: zona.municipio ?? '', empresa_sugerida_id: zona.empresa_sugerida_id })
    problemaForm.value = null
    abierto.value = true
}

async function guardar(evento: FormSubmitEvent<z.output<typeof esquema>>) {
    guardando.value = true
    problemaForm.value = null
    const datos = { nombre: evento.data.nombre, municipio: evento.data.municipio || null, empresa_sugerida_id: evento.data.empresa_sugerida_id }
    const zona = editando.value
    const r = zona ? await servicio.editar(zona.id, { ...datos, version: zona.version }) : await servicio.crear(datos)
    guardando.value = false
    if (!r.ok) {
        const errores = erroresDeFormulario(r.problema)
        if (errores.length) {
            form.value?.setErrors(errores)
        }
        problemaForm.value = r.problema
        return
    }
    abierto.value = false
    zonas.value = zona ? zonas.value.map(z => (z.id === r.data.id ? r.data : z)) : [...zonas.value, r.data]
    toast.add({ title: zona ? `Zona ${r.data.nombre} guardada` : `Zona ${r.data.nombre} creada`, color: 'success', icon: 'i-lucide-circle-check' })
}

async function recargarZona() {
    const zona = editando.value
    await cargar()
    const fresca = zonas.value.find(z => z.id === zona?.id)
    if (fresca) {
        editando.value = fresca
        problemaForm.value = null
        // Los cambios de la persona se conservan; solo toma la versión nueva.
    }
}

function menuDe(zona: Zona): DropdownMenuItem[] {
    return puede('zonas.editar') ? [{ label: 'Editar', icon: 'i-lucide-pencil', onSelect: () => abrirEditar(zona) }] : []
}
</script>

<template>
    <ConfiguracionMarco id="zonas">
        <template #accion-principal>
            <UButton
                v-if="puede('zonas.crear')"
                label="Nueva zona"
                icon="i-lucide-plus"
                class="glow-brand"
                data-prueba="nueva-zona"
                @click="abrirNueva"
            />
        </template>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <template v-else>
            <UAlert
                v-if="sinMunicipio > 0"
                color="warning"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                :title="`${sinMunicipio} ${sinMunicipio === 1 ? 'zona sin municipio' : 'zonas sin municipio'}.`"
                description="En el directorio de clientes, sus clientes se muestran solo con el nombre de la zona."
                data-prueba="zonas-sin-municipio"
            />
            <div
                class="-mx-4 flex flex-col border-y border-(--ax-borde) lg:-mx-5"
                data-prueba="lista-zonas"
            >
                <div class="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_2.5rem] gap-3.5 bg-elevated/50 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-muted sm:grid">
                    <span>Zona</span>
                    <span>Municipio</span>
                    <span>Empresa sugerida</span>
                    <span />
                </div>
                <template v-if="cargando">
                    <div
                        v-for="n in 4"
                        :key="n"
                        class="border-t border-(--ax-borde) px-5 py-4 first:border-t-0"
                    >
                        <USkeleton class="h-5 w-full" />
                    </div>
                </template>
                <div
                    v-for="zona in zonas"
                    v-else
                    :key="zona.id"
                    class="grid grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-x-3.5 gap-y-1 border-t border-(--ax-borde) px-4 py-3.5 first:border-t-0 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_2.5rem] lg:px-5"
                    :class="zona.activo ? '' : 'opacity-60'"
                    :data-zona="zona.nombre"
                >
                    <span class="flex min-w-0 items-center gap-2">
                        <span class="truncate font-semibold text-highlighted">{{ zona.nombre }}</span>
                        <UBadge
                            v-if="!zona.activo"
                            label="Desactivada"
                            color="neutral"
                            variant="subtle"
                            size="sm"
                        />
                    </span>
                    <span class="row-start-2 min-w-0 sm:row-start-auto">
                        <span
                            v-if="zona.municipio"
                            class="text-sm text-default"
                        >{{ zona.municipio }}</span>
                        <UBadge
                            v-else
                            label="Sin municipio"
                            icon="i-lucide-triangle-alert"
                            color="warning"
                            variant="subtle"
                            size="sm"
                            data-prueba="sin-municipio"
                        />
                    </span>
                    <span class="row-start-3 truncate text-[0.8125rem] text-muted sm:row-start-auto">
                        <span class="sm:hidden">Empresa sugerida: </span>{{ nombreEmpresa(zona.empresa_sugerida_id) }}
                    </span>
                    <span class="col-start-2 row-span-3 row-start-1 flex justify-end sm:col-start-auto sm:row-span-1 sm:row-start-auto">
                        <UDropdownMenu
                            v-if="menuDe(zona).length"
                            :items="menuDe(zona)"
                            :content="{ align: 'end' }"
                        >
                            <UButton
                                icon="i-lucide-ellipsis"
                                color="neutral"
                                variant="ghost"
                                size="sm"
                                :aria-label="`Acciones de la zona ${zona.nombre}`"
                                title="Más acciones"
                                data-prueba="menu-zona"
                            />
                        </UDropdownMenu>
                    </span>
                </div>
                <UEmpty
                    v-if="!cargando && !zonas.length"
                    icon="i-lucide-map"
                    title="Todavía no hay zonas"
                    description="Crea la primera para ordenar a tus clientes por sector."
                    variant="naked"
                    class="py-8"
                />
            </div>
        </template>

        <USlideover
            v-model:open="abierto"
            :title="editando ? `Editar «${editando.nombre}»` : 'Nueva zona'"
            :dismissible="!guardando"
        >
            <template #body>
                <UForm
                    id="form-zona"
                    ref="form"
                    :schema="esquema"
                    :state="formulario"
                    class="flex flex-col gap-4"
                    @submit="guardar"
                >
                    <ProblemaAlerta
                        v-if="problemaForm"
                        :problema="problemaForm.status === 409 ? { ...problemaForm, title: 'No se guardó: otra persona cambió esta zona hace un momento.', detail: 'Tus cambios siguen aquí. Vuelve a cargar para ver los de la otra persona.' } : problemaForm"
                        :reintentar="problemaForm.status === 409 ? recargarZona : undefined"
                        etiqueta-reintentar="Volver a cargar"
                    />
                    <UFormField
                        label="Nombre"
                        name="nombre"
                        help="Como la conocen tus técnicos y cobradores."
                        required
                    >
                        <UInput
                            v-model="formulario.nombre"
                            class="w-full"
                            data-prueba="zona-nombre"
                        />
                    </UFormField>
                    <UFormField
                        label="Municipio"
                        name="municipio"
                        hint="Opcional"
                        help="Sirve para distinguir a dos clientes con el mismo nombre en el directorio de clientes. Escríbelo como se llama oficialmente."
                    >
                        <UInput
                            v-model="formulario.municipio"
                            placeholder="Ej. Escuintla"
                            class="w-full"
                            data-prueba="zona-municipio"
                        />
                    </UFormField>
                    <UFormField
                        label="Empresa sugerida"
                        name="empresa_sugerida_id"
                        help="El servicio nuevo de un cliente de esta zona toma esta empresa."
                    >
                        <USelect
                            v-model="empresaElegida"
                            :items="opcionesEmpresa"
                            class="w-full"
                            data-prueba="zona-empresa"
                        />
                    </UFormField>
                </UForm>
            </template>
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        label="Cancelar"
                        color="neutral"
                        variant="ghost"
                        :disabled="guardando"
                        @click="abierto = false"
                    />
                    <UButton
                        type="submit"
                        form="form-zona"
                        label="Guardar"
                        icon="i-lucide-save"
                        :loading="guardando"
                        data-prueba="guardar-zona"
                    />
                </div>
            </template>
        </USlideover>
    </ConfiguracionMarco>
</template>
