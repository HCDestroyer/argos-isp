<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Renombrar, compartir o borrar mis búsquedas guardadas. Cada cambio lleva la `version` leída (409
 * si otra sesión la cambió). Compartir pide `busquedas.compartir`; borrar pide confirmar.
 */
const props = defineProps<{
    busquedas: BusquedaGuardada[]
}>()

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    cambio: []
}>()

const { puede } = usePermisos()
const api = useBusquedasGuardadas()
const toast = useToast()

const mias = computed(() => props.busquedas.filter(b => b.propia))
const editando = ref<number | null>(null)
const nombre = ref('')
const borrando = ref<number | null>(null)
const ocupado = ref<number | null>(null)
const problema = ref<Problem | null>(null)

watch(abierto, (valor) => {
    if (valor) {
        editando.value = null
        borrando.value = null
        problema.value = null
    }
})

async function correr(id: number, accion: () => Promise<Resultado<unknown>>, aviso: string) {
    ocupado.value = id
    problema.value = null
    const resultado = await accion()
    ocupado.value = null
    if (!resultado.ok) {
        problema.value = resultado.problema
        return
    }
    editando.value = null
    borrando.value = null
    toast.add({ title: aviso, color: 'success', icon: 'i-lucide-check' })
    emit('cambio')
}

function empezarRenombrar(b: BusquedaGuardada) {
    editando.value = b.id
    nombre.value = b.nombre
}

function renombrar(b: BusquedaGuardada) {
    const limpio = nombre.value.trim()
    if (!limpio || limpio.length > 80) {
        return
    }
    void correr(b.id, () => api.renombrar(b, limpio), 'Búsqueda renombrada')
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        title="Mis búsquedas guardadas"
        :ui="{ content: 'sm:max-w-lg' }"
    >
        <template #title>
            <ModalTitulo
                texto="Mis búsquedas guardadas"
                icono="i-lucide-bookmark"
            />
        </template>
        <template #body>
            <div class="flex flex-col gap-3">
                <ul
                    class="flex flex-col divide-y divide-(--ax-borde)"
                    data-prueba="gestionar-busquedas"
                >
                    <li
                        v-for="b in mias"
                        :key="b.id"
                        class="flex flex-col gap-2 py-3"
                    >
                        <div
                            v-if="editando === b.id"
                            class="flex items-center gap-2"
                        >
                            <UInput
                                v-model="nombre"
                                maxlength="80"
                                aria-label="Nombre nuevo"
                                autofocus
                                class="min-w-0 flex-1"
                                @keydown.enter.prevent="renombrar(b)"
                            />
                            <UButton
                                label="Guardar"
                                size="sm"
                                :loading="ocupado === b.id"
                                :disabled="!nombre.trim()"
                                @click="renombrar(b)"
                            />
                            <UButton
                                label="Cancelar"
                                color="neutral"
                                variant="ghost"
                                size="sm"
                                @click="editando = null"
                            />
                        </div>
                        <div
                            v-else
                            class="flex flex-wrap items-center gap-2"
                        >
                            <span class="min-w-0 flex-1 truncate font-medium text-highlighted">{{ b.nombre }}</span>
                            <UBadge
                                v-if="b.compartida"
                                label="Compartida"
                                icon="i-lucide-users"
                                color="info"
                                variant="soft"
                                size="sm"
                            />
                            <UButton
                                v-if="puede('busquedas.renombrar')"
                                icon="i-lucide-pencil"
                                color="neutral"
                                variant="ghost"
                                size="sm"
                                :aria-label="`Renombrar ${b.nombre}`"
                                @click="empezarRenombrar(b)"
                            />
                            <UButton
                                v-if="puede('busquedas.compartir')"
                                :label="b.compartida ? 'Dejar de compartir' : 'Compartir'"
                                color="neutral"
                                variant="outline"
                                size="sm"
                                class="rounded-full"
                                :loading="ocupado === b.id && borrando !== b.id"
                                @click="correr(b.id, () => api.compartir(b, !b.compartida), b.compartida ? 'Ya no se comparte' : 'Compartida con el equipo')"
                            />
                            <UButton
                                v-if="puede('busquedas.eliminar')"
                                icon="i-lucide-trash-2"
                                color="error"
                                variant="ghost"
                                size="sm"
                                :aria-label="`Borrar ${b.nombre}`"
                                @click="borrando = b.id"
                            />
                        </div>
                        <div
                            v-if="borrando === b.id"
                            class="flex flex-wrap items-center gap-2 rounded-lg bg-(--ax-error-fondo) px-3 py-2 text-sm"
                            role="alert"
                        >
                            <span class="flex-1">¿Borrar «{{ b.nombre }}»? Los clientes no cambian.</span>
                            <UButton
                                label="Borrar"
                                color="error"
                                size="sm"
                                :loading="ocupado === b.id"
                                data-prueba="borrar-busqueda"
                                @click="correr(b.id, () => api.eliminar(b), 'Búsqueda borrada')"
                            />
                            <UButton
                                label="Volver"
                                color="neutral"
                                variant="ghost"
                                size="sm"
                                @click="borrando = null"
                            />
                        </div>
                    </li>
                </ul>
                <p
                    v-if="!mias.length"
                    class="text-sm text-muted"
                >
                    No tienes búsquedas guardadas.
                </p>
                <ProblemaAlerta
                    v-if="problema"
                    :problema="problema"
                />
            </div>
        </template>
    </UModal>
</template>
