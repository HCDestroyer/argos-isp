<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { SelectItem } from '@nuxt/ui'

/**
 * Avisos › Avisos y textos (tablero `Avisos`, estado `t: tex`): por tipo de aviso su interruptor «Se
 * envía» (apagado, no sale por ningún canal y queda como omitido) y, debajo, cada aviso con su
 * estado por canal y «Editar», que abre el texto de cada canal en un panel lateral. Filtros por grupo
 * (al cliente, recordatorios, alertas), canal y buscador.
 */
const props = withDefaults(defineProps<{
    plantillas: PlantillaNotificacion[]
    eventos: EventoNotificacion[] | null
    cargando: boolean
    problema: Problem | null
    /** Lectura de Iris para la columna de WhatsApp (`null` si no se leyó). */
    iris: PlantillasWhatsappIris | null
    /** Se pueden mover los «Se envía» (`notificaciones.configurar` y la configuración sin heredar). */
    editableTipos?: boolean
}>(), {
    editableTipos: false,
})

const { puede } = usePermisos()
/** Sin `notificaciones.editar`, «Ver» abre el texto en solo lectura. */
const editableTextos = computed(() => puede('notificaciones.editar'))

/** Interruptores de `avisos` de la configuración (con cambios sin guardar); `null` si no se leyó. */
const avisos = defineModel<Record<string, boolean> | null>('avisos', { default: null })

const emit = defineEmits<{
    reintentar: []
    guardado: [plantillas: PlantillaNotificacion[]]
    whatsapp: []
}>()

const grupo = ref<EventoNotificacion['grupo']>('cliente')
const canal = ref<CanalFiltro>('todos')
const buscar = ref('')

const conteo = computed(() => contarTextosPorGrupo(props.plantillas, props.eventos))
const pastillas = computed(() => (Object.keys(GRUPOS_EVENTO) as EventoNotificacion['grupo'][]).map(g => ({ valor: g, etiqueta: GRUPOS_EVENTO[g], contador: conteo.value[g] })))
const itemsCanal: SelectItem[] = [
    { label: 'Todos los canales', value: 'todos', icon: 'i-lucide-filter' },
    ...(Object.keys(CANALES_AVISO) as CanalAviso[]).map(c => ({ label: c === 'whatsapp' ? 'WhatsApp (Iris)' : CANALES_AVISO[c].etiqueta, value: c, icon: CANALES_AVISO[c].icono })),
]

const grupos = computed(() => gruposTextos(props.plantillas, props.eventos, props.iris, { grupo: grupo.value, canal: canal.value, buscar: buscar.value }))

function seEnvia(id: string): boolean {
    return avisos.value?.[id] !== false
}

function cambiarTipo(id: string, valor: boolean) {
    if (avisos.value) {
        avisos.value = { ...avisos.value, [id]: valor }
    }
}

const editando = shallowRef<FilaTexto | null>(null)
const editorAbierto = ref(false)

function editar(fila: FilaTexto) {
    editando.value = fila
    editorAbierto.value = true
}

const plantillasEditando = computed(() => {
    const fila = editando.value
    return fila ? props.plantillas.filter(p => p.evento === fila.evento) : []
})
</script>

<template>
    <div
        class="flex min-w-0 flex-col"
        data-prueba="avisos-textos"
    >
        <div class="flex flex-col gap-3 px-4 py-3 sm:px-5">
            <p class="text-sm text-muted">
                Qué avisos se envían y qué dice cada uno en cada canal. Un tipo apagado no se envía por ningún canal y queda registrado como omitido.
            </p>
            <div class="flex flex-col gap-2 lg:flex-row lg:items-center">
                <FiltroPastillas
                    v-model="grupo"
                    :items="pastillas"
                    etiqueta="Filtrar por tipo de aviso"
                    data-prueba="filtro-grupo-evento"
                />
                <span class="flex-1" />
                <USelect
                    v-model="canal"
                    :items="itemsCanal"
                    aria-label="Filtrar por canal"
                    class="w-full lg:w-48"
                    data-prueba="filtro-canal-aviso"
                />
            </div>
            <UInput
                v-model="buscar"
                icon="i-lucide-search"
                placeholder="Buscar un aviso…"
                aria-label="Buscar un aviso"
                class="w-full sm:w-52"
                data-prueba="buscar-aviso"
            />
        </div>

        <div
            v-if="problema"
            class="px-4 pb-4 sm:px-5"
        >
            <ProblemaAlerta
                :problema="problema"
                :reintentar="() => emit('reintentar')"
                :reintentando="cargando"
            />
        </div>
        <div
            v-else-if="cargando && !plantillas.length"
            class="flex flex-col gap-2 px-4 pb-4 sm:px-5"
        >
            <USkeleton
                v-for="n in 5"
                :key="n"
                class="h-12 w-full"
            />
        </div>
        <div
            v-else
            class="flex min-w-0 flex-col"
            data-prueba="tabla-plantillas-aviso"
        >
            <div
                class="hidden grid-cols-[minmax(0,1.7fr)_7rem_7rem_8.5rem_5.5rem] gap-3 border-y border-default bg-elevated/50 px-4 py-2.5 text-xs font-semibold tracking-wide text-muted uppercase sm:grid sm:px-5"
                aria-hidden="true"
            >
                <span>Aviso</span>
                <span>Correo</span>
                <span>Telegram</span>
                <span>WhatsApp (Iris)</span>
                <span />
            </div>
            <template
                v-for="g in grupos"
                :key="g.id"
            >
                <div
                    class="flex items-center gap-3 border-b border-default bg-elevated/50 px-4 py-2.5 sm:px-5"
                    :data-tipo-aviso="g.id"
                >
                    <div class="flex min-w-0 flex-1 flex-col">
                        <span class="text-sm font-semibold text-highlighted">{{ g.titulo }}</span>
                        <span class="text-xs text-muted">{{ g.descripcion }}<template v-if="g.interruptor && !seEnvia(g.id)"> · <span class="font-semibold">apagado: no se envía por ningún canal</span></template></span>
                    </div>
                    <template v-if="g.interruptor && avisos && Object.hasOwn(avisos, g.id)">
                        <span class="hidden text-sm text-muted sm:inline">{{ seEnvia(g.id) ? 'Se envía' : 'No se envía' }}</span>
                        <USwitch
                            color="success"
                            :model-value="seEnvia(g.id)"
                            :disabled="!editableTipos"
                            :aria-label="`Se envía: ${g.titulo}`"
                            :data-prueba="`aviso-${g.id}`"
                            @update:model-value="cambiarTipo(g.id, $event)"
                        />
                    </template>
                </div>
                <div
                    v-for="fila in g.filas"
                    :key="fila.evento"
                    class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-default px-4 py-2.5 sm:grid-cols-[minmax(0,1.7fr)_7rem_7rem_8.5rem_5.5rem] sm:px-5"
                    :class="g.interruptor && !seEnvia(g.id) ? 'opacity-60' : ''"
                    :data-aviso="fila.evento"
                >
                    <div class="flex min-w-0 flex-col">
                        <span class="truncate text-sm font-semibold text-highlighted">{{ fila.nombre }}</span>
                        <span class="truncate font-mono text-xs text-muted">{{ fila.evento }}</span>
                    </div>
                    <div
                        v-for="c in (['correo', 'telegram', 'whatsapp'] as const)"
                        :key="c"
                        class="col-start-1 row-start-auto flex min-w-0 items-center gap-1.5 sm:col-start-auto"
                        :class="fila[c] ? '' : 'max-sm:hidden'"
                    >
                        <span class="text-xs text-muted sm:hidden">{{ c === 'whatsapp' ? 'WhatsApp' : CANALES_AVISO[c].etiqueta }}:</span>
                        <UBadge
                            v-if="fila[c] && (c !== 'whatsapp' || !/^Sin /.test(fila[c]!.etiqueta))"
                            :label="fila[c]!.etiqueta"
                            :icon="fila[c]!.icono"
                            :color="fila[c]!.color"
                            variant="subtle"
                            :data-canal="c"
                        />
                        <span
                            v-else
                            class="text-xs text-muted"
                            :data-canal="c"
                        >{{ fila[c]?.etiqueta ?? (c === 'whatsapp' ? 'Sin plantilla en Iris' : '—') }}</span>
                    </div>
                    <UButton
                        :label="editableTextos ? 'Editar' : 'Ver'"
                        :icon="editableTextos ? 'i-lucide-pencil' : 'i-lucide-eye'"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="col-start-2 row-start-1 justify-self-end sm:col-start-auto sm:row-start-auto"
                        :aria-label="`${editableTextos ? 'Editar' : 'Ver'} ${fila.nombre}`"
                        :data-prueba="`editar-aviso-${fila.evento}`"
                        @click="editar(fila)"
                    />
                </div>
            </template>
            <UEmpty
                v-if="!grupos.length"
                icon="i-lucide-message-square-text"
                title="No hay avisos con estos filtros"
                variant="naked"
                class="py-8"
            />
        </div>

        <AvisoTextoPanel
            v-if="editando && puede('notificaciones.ver')"
            v-model:open="editorAbierto"
            :plantillas="plantillasEditando"
            :evento="eventos?.find(e => e.evento === editando?.evento) ?? null"
            :solo-lectura="!editableTextos"
            @guardado="emit('guardado', $event)"
            @whatsapp="emit('whatsapp')"
        />
    </div>
</template>
