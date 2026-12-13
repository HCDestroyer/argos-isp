<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent, TableColumn } from '@nuxt/ui'
import * as z from 'zod'

/**
 * Ajustes › Portal del cliente › Nodos del portal (A5, `.claude/integration/a5.md`; tablero
 * PortalCliente, PM 13 dic 2026; antes `/configuracion/nodos-portal`): un portal del cliente
 * instalado en otro sitio que llama al central con su token (`NODO_PORTAL_TOKEN`, cabecera
 * `X-Argos-Nodo-Token`). Es de todo el sistema. Alta con el token una sola vez, último uso e IP, y
 * revocar con resumen (nivel 1; 401 desde su siguiente petición). Todo con
 * `nodos_portal.administrar`. «Agregar nodo» vive en la cabecera de la tarjeta: la página llama a
 * `nuevo()`.
 */

const toast = useToast()
const lista = usePaginacionCursor(cursor => useNodosPortal().listar(cursor))
onMounted(() => void lista.recargar())

const columnas: TableColumn<NodoPortal>[] = [
    { accessorKey: 'nombre', header: 'Nodo' },
    { id: 'uso', header: 'Último uso', meta: SOLO_ANCHO },
    { id: 'estado', header: 'Estado' },
    { id: 'acciones', header: '', meta: { class: { td: 'text-right w-0' } } },
]

/** Espejo del validador de A5: `^[a-z0-9][a-z0-9-]{0,62}$`. */
const esquema = z.object({
    nombre: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, 'Minúsculas, números y guiones; empieza con letra o número (ej. portal-mixco)'),
})
const formulario = useTemplateRef('formulario')
const estado = reactive<z.input<typeof esquema>>({ nombre: '' })
const altaAbierta = ref(false)
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const creado = shallowRef<NodoPortalCreado | null>(null)
const tokenAbierto = ref(false)

function abrirAlta() {
    estado.nombre = ''
    problema.value = null
    altaAbierta.value = true
}

async function crear(evento: FormSubmitEvent<z.output<typeof esquema>>) {
    enviando.value = true
    problema.value = null
    const resultado = await useNodosPortal().crear(evento.data.nombre)
    enviando.value = false
    if (!resultado.ok) {
        const errores = erroresDeFormulario(resultado.problema)
        if (errores.length) {
            formulario.value?.setErrors(errores)
        }
        problema.value = resultado.problema
        return
    }
    altaAbierta.value = false
    creado.value = resultado.data
    tokenAbierto.value = true
    void lista.recargar()
}

const aRevocar = shallowRef<NodoPortal | null>(null)
const revocarAbierto = ref(false)

function pedirRevocar(nodo: NodoPortal) {
    aRevocar.value = nodo
    revocarAbierto.value = true
}

function revocar(): Promise<Resultado<NodoPortal>> {
    const nodo = aRevocar.value
    return nodo ? useNodosPortal().revocar(nodo.id) : Promise.resolve({ ok: false, problema: { type: 'about:blank', title: 'Elige un nodo', status: 400 } })
}

/** Resumen de la confirmación de revocar (nivel 1): nodo, último uso e IP, alta. */
const resumenRevocar = computed<ResumenConfirmacion[]>(() => {
    const nodo = aRevocar.value
    if (!nodo) {
        return []
    }
    return [
        { etiqueta: 'Nodo', valor: nodo.nombre },
        { etiqueta: 'Último uso', valor: nodo.ultimo_uso ? `${formatearFechaHora(nodo.ultimo_uso)}${nodo.ultima_ip ? ` · ${nodo.ultima_ip}` : ''}` : 'Sin usar' },
        { etiqueta: 'Alta', valor: formatearFecha(nodo.created_at) },
    ]
})

function alRevocar(nodo: NodoPortal) {
    lista.filas.value = lista.filas.value.map(n => (n.id === nodo.id ? nodo : n))
    toast.add({ title: `Nodo ${nodo.nombre} revocado`, color: 'success', icon: 'i-lucide-circle-check' })
}
defineExpose({ nuevo: abrirAlta })
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-4"
        data-prueba="pestana-nodos"
    >
        <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center gap-2.5">
                <UBadge
                    label="De todo el sistema"
                    icon="i-lucide-globe"
                    color="neutral"
                    variant="soft"
                    class="rounded-full"
                />
                <p class="min-w-0 flex-1 text-sm text-muted sm:min-w-72">
                    Portales del cliente instalados en otro sitio (otra oficina o una nube) que hablan con este servidor. Cada uno usa su token; revócalo si el equipo se pierde o deja de usarse.
                </p>
            </div>
            <ProblemaAlerta
                v-if="lista.problema.value"
                :problema="lista.problema.value"
                :reintentar="lista.recargar"
                :reintentando="lista.cargando.value"
            />
            <template v-else>
                <UTable
                    :data="lista.filas.value"
                    :columns="columnas"
                    :loading="lista.cargando.value"
                    :ui="{ td: 'py-3' }"
                    class="-mx-4 lg:-mx-5"
                    data-prueba="tabla-nodos"
                >
                    <template #nombre-cell="{ row }">
                        <div
                            class="flex flex-col gap-0.5"
                            :data-nodo="row.original.nombre"
                        >
                            <span class="font-mono text-sm font-medium text-highlighted">{{ row.original.nombre }}</span>
                            <span class="text-xs text-muted">Alta {{ formatearFecha(row.original.created_at) }}</span>
                            <span class="text-xs text-muted sm:hidden">{{ row.original.ultimo_uso ? `Usado ${formatearFechaHora(row.original.ultimo_uso)}` : 'Sin usar' }}</span>
                        </div>
                    </template>
                    <template #uso-cell="{ row }">
                        <div class="flex flex-col text-sm">
                            <span>{{ row.original.ultimo_uso ? formatearFechaHora(row.original.ultimo_uso) : 'Sin usar' }}</span>
                            <span
                                v-if="row.original.ultima_ip"
                                class="font-mono text-xs text-muted"
                            >{{ row.original.ultima_ip }}</span>
                        </div>
                    </template>
                    <template #estado-cell="{ row }">
                        <UBadge
                            :label="row.original.revocado_en ? 'Revocado' : 'Activo'"
                            :icon="row.original.revocado_en ? 'i-lucide-ban' : 'i-lucide-check'"
                            :color="row.original.revocado_en ? 'neutral' : 'success'"
                            variant="subtle"
                            size="sm"
                        />
                    </template>
                    <template #acciones-cell="{ row }">
                        <UButton
                            v-if="!row.original.revocado_en"
                            label="Revocar"
                            icon="i-lucide-ban"
                            color="error"
                            variant="outline"
                            size="sm"
                            :aria-label="`Revocar el nodo ${row.original.nombre}`"
                            @click="pedirRevocar(row.original)"
                        />
                    </template>
                    <template #empty>
                        <UEmpty
                            icon="i-lucide-server"
                            title="Sin nodos remotos"
                            description="El portal del cliente de este servidor no necesita nodo."
                            variant="naked"
                        />
                    </template>
                </UTable>
                <PaginacionCursor
                    :pagina="lista.pagina.value"
                    :hay-anterior="lista.hayAnterior.value"
                    :hay-siguiente="lista.haySiguiente.value"
                    :cargando="lista.cargando.value"
                    :filas="lista.filas.value.length"
                    @anterior="lista.anterior"
                    @siguiente="lista.siguiente"
                />
            </template>
        </div>

        <UModal
            v-model:open="altaAbierta"
            title="Nuevo nodo del portal"
            :dismissible="!enviando"
        >
            <template #body>
                <UForm
                    id="form-nodo"
                    ref="formulario"
                    :schema="esquema"
                    :state="estado"
                    class="flex flex-col gap-4"
                    @submit="crear"
                >
                    <UFormField
                        label="Nombre"
                        name="nombre"
                        help="Identifica el nodo en los registros (ej. portal-mixco)."
                        required
                    >
                        <UInput
                            v-model="estado.nombre"
                            class="w-full font-mono"
                            data-prueba="nodo-nombre"
                        />
                    </UFormField>
                    <ProblemaAlerta
                        v-if="problema"
                        :problema="problema"
                    />
                </UForm>
            </template>
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        label="Cancelar"
                        :icon="ICONOS.cancelar"
                        color="neutral"
                        variant="ghost"
                        :disabled="enviando"
                        @click="altaAbierta = false"
                    />
                    <UButton
                        type="submit"
                        form="form-nodo"
                        label="Crear nodo"
                        icon="i-lucide-server"
                        :loading="enviando"
                        data-prueba="nodo-crear"
                    />
                </div>
            </template>
        </UModal>
        <ValorUnaVezModal
            v-if="creado"
            v-model:open="tokenAbierto"
            :titulo="`Token del nodo ${creado.datos.nombre}`"
            descripcion="Va en NODO_PORTAL_TOKEN del .env del nodo (cabecera X-Argos-Nodo-Token)."
            :valores="[{ etiqueta: 'Token', valor: creado.token, secreto: true }]"
            @cerrado="creado = null"
        />
        <ConfirmacionModal
            v-model:open="revocarAbierto"
            :titulo="`¿Revocar el nodo ${aRevocar?.nombre ?? ''}?`"
            :resumen="resumenRevocar"
            efecto="Ese portal deja de funcionar desde su siguiente petición (responde 401). No se puede deshacer: para volver a conectarlo, crea otro nodo y pon su token en el servidor."
            confirmar="Revocar nodo"
            :ejecutar="revocar"
            @hecho="alRevocar"
        />
    </div>
</template>
