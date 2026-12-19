<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Sección «Televisión» del formulario del plan con IPTV (tablero `TvNodoPlan`, aprobado el 18 dic
 * 2026): pantallas a la vez, equipos máximos («Lo de Nodo (pantallas + 2)» de fábrica u «Otro número»,
 * pregunta 6 del PM) y los grupos de canales del catálogo de Nodo (`GET /integraciones/nodo/grupos-canales`,
 * con `canales` si Nodo los da), con cargando, error con «Reintentar», vacío y el grupo que ya no existe
 * en Nodo. Los errores 422 de la API llegan por `errores`.
 */
const modelo = defineModel<DatosTelevisionPlan>({ required: true })
defineProps<{
    /** Mensajes por campo (`pantallas`, `equipos_max`, `grupos`) del 422 de la API o de la revisión local. */
    errores: Partial<Record<keyof DatosTelevisionPlan, string>>
}>()

const { puede } = usePermisos()

const catalogo = shallowRef<GrupoCanalesNodo[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const busqueda = ref('')

async function cargar() {
    if (!puede('nodo.ver')) {
        return
    }
    cargando.value = true
    problema.value = null
    const r = await useNodo().gruposCanales()
    cargando.value = false
    catalogo.value = r.ok ? r.data.data : null
    problema.value = r.ok ? null : r.problema
}
onMounted(cargar)

const modoEquipos = computed({
    get: () => (modelo.value.equipos_max === null ? 'nodo' : 'otro'),
    set: (v: string) => {
        modelo.value = { ...modelo.value, equipos_max: v === 'nodo' ? null : (modelo.value.equipos_max ?? modelo.value.pantallas + 2) }
    },
})

function clave(id: string | number): string {
    return String(id)
}
const elegidos = computed(() => new Set(modelo.value.grupos.map(clave)))
const filtrados = computed(() => {
    const texto = normalizarBusqueda(busqueda.value.trim())
    return (catalogo.value ?? []).filter(g => !texto || normalizarBusqueda(g.nombre).includes(texto))
})
/** Grupos del plan que ya no están en el catálogo de Nodo (`{"g":"borrado"}`). */
const borrados = computed(() => (catalogo.value ? modelo.value.grupos.filter(id => !catalogo.value!.some(g => clave(g.id) === clave(id))) : []))
const totalCanales = computed(() => {
    const lista = (catalogo.value ?? []).filter(g => elegidos.value.has(clave(g.id)))
    return lista.every(g => typeof g.canales === 'number') ? lista.reduce((suma, g) => suma + (g.canales ?? 0), 0) : null
})

function alternar(id: string | number, marcado: boolean | 'indeterminate') {
    const resto = modelo.value.grupos.filter(g => clave(g) !== clave(id))
    modelo.value = { ...modelo.value, grupos: marcado === true ? [...resto, id] : resto }
}
function quitar(id: string | number) {
    alternar(id, false)
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-4"
        data-prueba="plan-television"
    >
        <div class="grid gap-4 sm:grid-cols-2">
            <UFormField
                label="Pantallas a la vez"
                required
                help="Cuántas TVs o apps pueden ver al mismo tiempo. Una de más ve un aviso en la TV."
                :error="errores.pantallas"
            >
                <UInputNumber
                    :model-value="modelo.pantallas"
                    :min="1"
                    :max="100"
                    data-prueba="plan-pantallas"
                    @update:model-value="v => modelo = { ...modelo, pantallas: v ?? 1 }"
                />
            </UFormField>
            <UFormField
                label="Equipos máximos"
                help="Decodificadores y apps activados a la vez. Nodo usa pantallas + 2."
                :error="errores.equipos_max"
            >
                <UTabs
                    v-model="modoEquipos"
                    :items="[{ label: `Lo de Nodo (${modelo.pantallas + 2})`, value: 'nodo' }, { label: 'Otro número', value: 'otro' }]"
                    :content="false"
                    size="sm"
                    data-prueba="plan-equipos-modo"
                />
                <UInputNumber
                    v-if="modelo.equipos_max !== null"
                    class="mt-2"
                    :model-value="modelo.equipos_max"
                    :min="1"
                    :max="200"
                    data-prueba="plan-equipos-max"
                    @update:model-value="v => modelo = { ...modelo, equipos_max: v ?? modelo.pantallas }"
                />
            </UFormField>
        </div>

        <UFormField
            label="Grupos de canales"
            required
            :error="errores.grupos"
        >
            <template #hint>
                <span class="text-xs text-muted">del catálogo de Nodo</span>
            </template>
            <UAlert
                v-if="!puede('nodo.ver')"
                color="neutral"
                variant="subtle"
                icon="i-lucide-lock"
                :title="`${modelo.grupos.length} ${modelo.grupos.length === 1 ? 'grupo elegido' : 'grupos elegidos'}`"
                description="Para ver o cambiar los grupos hace falta el permiso nodo.ver."
            />
            <ProblemaAlerta
                v-else-if="problema"
                :problema="problema"
                :reintentar="cargar"
                :reintentando="cargando"
            />
            <USkeleton
                v-else-if="!catalogo"
                class="h-40 w-full"
            />
            <p
                v-else-if="!catalogo.length"
                class="rounded-xl border border-default p-4 text-sm text-muted"
                data-prueba="plan-grupos-vacio"
            >
                Nodo no tiene grupos de canales todavía. Pídele al equipo de Nodo que los arme y vuelve a cargar.
            </p>
            <div
                v-else
                class="flex flex-col overflow-hidden rounded-xl border border-default"
            >
                <div class="flex items-center gap-2 border-b border-default bg-(--ax-panel) px-3 py-2">
                    <UInput
                        v-model="busqueda"
                        icon="i-lucide-search"
                        variant="none"
                        placeholder="Buscar grupo…"
                        class="flex-1"
                    />
                    <span class="text-xs text-muted">{{ elegidos.size }} de {{ catalogo.length }}{{ totalCanales !== null ? ` · ${formatearEntero(totalCanales)} canales` : '' }}</span>
                </div>
                <div class="max-h-72 overflow-y-auto">
                    <div
                        v-for="b in borrados"
                        :key="`borrado-${b}`"
                        class="flex items-center gap-3 border-b border-default bg-warning/5 px-3 py-2.5"
                        data-prueba="plan-grupo-borrado"
                    >
                        <UIcon
                            name="i-lucide-triangle-alert"
                            class="size-4 text-warning"
                        />
                        <span class="flex-1 text-sm text-highlighted">Grupo {{ b }} · ya no existe en Nodo</span>
                        <UButton
                            label="Quitar"
                            color="warning"
                            variant="link"
                            size="xs"
                            @click="quitar(b)"
                        />
                    </div>
                    <div
                        v-for="g in filtrados"
                        :key="clave(g.id)"
                        class="flex items-center gap-3 border-b border-default px-3 py-2.5 last:border-b-0"
                    >
                        <UCheckbox
                            :model-value="elegidos.has(clave(g.id))"
                            :label="g.nombre"
                            class="flex-1"
                            :ui="{ label: 'font-semibold text-highlighted' }"
                            :data-grupo="clave(g.id)"
                            @update:model-value="v => alternar(g.id, v)"
                        />
                        <span
                            v-if="typeof g.canales === 'number'"
                            class="text-xs text-muted"
                        >{{ formatearEntero(g.canales) }} canales</span>
                    </div>
                </div>
            </div>
        </UFormField>
    </div>
</template>
