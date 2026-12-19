<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { DropdownMenuItem, TableColumn } from '@nuxt/ui'

/**
 * Ajustes › Integraciones › ACS (GenieACS) › Cable por modelo (tableros `TvCatvModelos` y
 * `TvCatvModelosMovil`, aprobados el 18 dic 2026; preguntas 9 a 12 del PM): la ruta TR-069 del
 * interruptor del cable de cada modelo de ONU, con su última prueba y cuántos servicios de cable la
 * usan; agregar y editar en panel lateral, probar (lo que guarda el ACS o en vivo) y quitar con
 * confirmación roja. Arriba, «N modelos del ACS sin ruta» para cargarlos con un clic. Aviso si el
 * ACS no está operativo. Es de la empresa activa.
 */
definePageMeta({ permiso: 'acs.ver' })

useHead({ title: 'Cable por modelo · ArgosIsp' })

const { puede } = usePermisos()
const toast = useToast()
const { empresaId, empresa } = useEmpresaActiva()
/** Teléfono (`TvCatvModelosMovil`): ayuda corta, tarjetas y «Agregar modelo» fija abajo. */
const telefono = useTelefono()

const modelos = shallowRef<ModeloCatv[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const acs = shallowRef<ConfigAcs | null>(null)
const vistos = shallowRef<ModeloVistoAcs[] | null>(null)

async function cargar() {
    if (empresaId.value === null) {
        modelos.value = null
        return
    }
    cargando.value = true
    problema.value = null
    const [r, rAcs, rVistos] = await Promise.all([useModelosCatv().listar(), useAcs().ver(), useModelosCatv().vistos()])
    cargando.value = false
    modelos.value = r.ok ? r.data.data : null
    problema.value = r.ok ? null : r.problema
    acs.value = rAcs.ok ? rAcs.data : null
    // Sin ACS operativo la API responde 409: el aviso de arriba ya lo dice, no hace falta otro error.
    vistos.value = rVistos.ok ? rVistos.data.data : null
}
onMounted(cargar)
watch(empresaId, cargar)

const estadoDelAcs = computed(() => (acs.value ? estadoAcs(acs.value) : null))
const acsOperativo = computed(() => acs.value?.operativo === true)

const columnas: TableColumn<ModeloCatv>[] = [
    { id: 'modelo', header: 'Modelo de ONU y ruta TR-069' },
    { id: 'valores', header: 'Encendido / apagado' },
    { id: 'tipo', header: 'Tipo' },
    { id: 'prueba', header: 'Última prueba' },
    { id: 'acciones', header: '' },
]

const formularioAbierto = ref(false)
const editando = shallowRef<ModeloCatv | null>(null)
const sugerido = ref('')
function agregar(modelo = '') {
    editando.value = null
    sugerido.value = modelo
    formularioAbierto.value = true
}
function editar(m: ModeloCatv) {
    editando.value = m
    sugerido.value = ''
    formularioAbierto.value = true
}
function alGuardar(m: ModeloCatv) {
    const lista = modelos.value ?? []
    const nuevo = !lista.some(x => x.id === m.id)
    modelos.value = nuevo ? [...lista, m] : lista.map(x => (x.id === m.id ? m : x))
    vistos.value = vistos.value?.filter(v => v.modelo.toLowerCase() !== m.modelo.toLowerCase()) ?? null
    toast.add({ title: nuevo ? `${m.modelo} agregado` : `${m.modelo} guardado`, description: 'Prueba la ruta en una ONU real antes de confiar en ella.', color: 'success', icon: 'i-lucide-check' })
}

const probarAbierto = ref(false)
const probando = shallowRef<ModeloCatv | null>(null)
function probar(m: ModeloCatv) {
    probando.value = m
    probarAbierto.value = true
}
function alProbar(_p: PruebaRutaCatv, guardado: ModeloCatv | null) {
    if (guardado) {
        modelos.value = (modelos.value ?? []).map(x => (x.id === guardado.id ? { ...guardado, servicios_cable: x.servicios_cable } : x))
    }
}

const quitarAbierto = ref(false)
const quitando = shallowRef<ModeloCatv | null>(null)
function pedirQuitar(m: ModeloCatv) {
    quitando.value = m
    quitarAbierto.value = true
}
function quitar() {
    return useModelosCatv().eliminar(quitando.value?.id ?? 0)
}
function alQuitar() {
    const m = quitando.value
    modelos.value = (modelos.value ?? []).filter(x => x.id !== m?.id)
    toast.add({ title: `${m?.modelo ?? 'Modelo'} quitado`, description: 'Sus cortes de cable pasan a Iris como orden de campo.', color: 'success', icon: 'i-lucide-check' })
}
const efectoQuitar = computed(() => {
    const n = quitando.value?.servicios_cable ?? 0
    const quien = n ? `${formatearEntero(n)} ${n === 1 ? 'servicio de cable lo usa' : 'servicios de cable lo usan'}` : 'Ningún servicio de cable lo usa hoy'
    return `${quien}. Los cortes de cable de esas ONU dejan de hacerse solos y pasan a Iris como orden de campo.`
})

function acciones(m: ModeloCatv): DropdownMenuItem[][] {
    return [
        [
            ...(puede('acs.probar_modelo_catv') ? [{ label: 'Probar', icon: 'i-lucide-refresh-cw', onSelect: () => probar(m) }] : []),
            ...(puede('acs.guardar_modelo_catv') ? [{ label: 'Editar', icon: 'i-lucide-pencil', onSelect: () => editar(m) }] : []),
        ],
        ...(puede('acs.eliminar_modelo_catv') ? [[{ label: 'Quitar', icon: 'i-lucide-trash-2', color: 'error' as const, onSelect: () => pedirQuitar(m) }]] : []),
    ].filter(grupo => grupo.length)
}
</script>

<template>
    <ConfiguracionMarco
        id="acs-cable-por-modelo"
        titulo="Cable por modelo (CATV)"
        :descripcion="`ACS (GenieACS) · cómo apagar y encender el cable de cada modelo de ONU · ${empresa?.nombre_comercial ?? 'la empresa'}`"
        volver="/configuracion/integraciones?ver=acs"
        :migas-intermedias="[{ label: 'ACS (GenieACS)', to: '/configuracion/integraciones?ver=acs' }]"
        miga="Cable por modelo"
    >
        <UAlert
            v-if="empresaId === null"
            color="info"
            variant="subtle"
            icon="i-lucide-building-2"
            title="Elige una empresa"
            description="Las rutas del cable son de cada empresa: elige una arriba para verlas."
        />
        <div
            v-else
            class="flex min-w-0 flex-col gap-3"
            data-prueba="catv-modelos"
        >
            <div class="flex items-start gap-3 rounded-xl bg-(--ax-panel) p-3 text-sm">
                <UIcon
                    name="i-lucide-info"
                    class="mt-0.5 size-4 shrink-0 text-muted"
                />
                <p
                    v-if="telefono"
                    class="min-w-0 flex-1 text-muted"
                >
                    <b class="block text-highlighted">La ruta</b>
                    es el interruptor del cable dentro de la ONU. Cambia según el fabricante: se carga a mano y se prueba en un equipo real.
                </p>
                <p
                    v-else
                    class="min-w-0 flex-1 text-muted"
                >
                    <b class="text-highlighted">¿Qué es la ruta?</b> Es el «interruptor» del cable dentro de la ONU, con el nombre que le da el ACS (TR-069). <b class="text-highlighted">Cada fabricante y modelo usa uno distinto</b>, así que se carga a mano y se prueba en un equipo real. Argos nunca inventa una ruta: un modelo sin fila no se corta por el ACS y el corte va a Iris como orden de campo.
                </p>
            </div>

            <UAlert
                v-if="acs && !acsOperativo && estadoDelAcs"
                color="warning"
                variant="subtle"
                icon="i-lucide-triangle-alert"
                :title="`El ACS está «${estadoDelAcs.etiqueta.toLocaleLowerCase('es-GT')}»`"
                description="Mientras no esté operativo no se puede probar ni cortar el cable por el ACS: los cortes van a Iris como orden de campo."
                :actions="[{ label: 'Ir al ACS', to: '/configuracion/integraciones?ver=acs', color: 'warning', variant: 'outline' }]"
                data-prueba="catv-acs-no-operativo"
            />

            <UAlert
                v-if="vistos && vistos.length && puede('acs.guardar_modelo_catv')"
                color="info"
                variant="subtle"
                icon="i-lucide-cpu"
                :title="`${vistos.length} ${vistos.length === 1 ? 'modelo del ACS sin ruta' : 'modelos del ACS sin ruta'}`"
                data-prueba="catv-vistos"
            >
                <template #description>
                    <div class="flex flex-wrap gap-1.5 pt-1">
                        <UButton
                            v-for="v in vistos"
                            :key="v.modelo"
                            :label="`${v.modelo}${v.servicios_cable ? ` · ${formatearEntero(v.servicios_cable)} de cable` : ''}`"
                            icon="i-lucide-plus"
                            size="xs"
                            color="info"
                            variant="outline"
                            :data-visto="v.modelo"
                            @click="agregar(v.modelo)"
                        />
                    </div>
                </template>
            </UAlert>

            <ProblemaAlerta
                v-if="problema"
                :problema="problema"
                :reintentar="cargar"
                :reintentando="cargando"
            />
            <USkeleton
                v-else-if="!modelos"
                class="h-48 w-full"
            />
            <template v-else>
                <div class="flex flex-wrap items-center gap-3">
                    <span
                        class="flex-1 text-sm text-muted"
                        data-prueba="catv-resumen"
                    >{{ resumenModelosCatv(modelos) }}</span>
                    <UButton
                        v-if="puede('acs.guardar_modelo_catv') && !telefono"
                        label="Agregar modelo"
                        icon="i-lucide-plus"
                        class="glow-brand"
                        data-prueba="catv-agregar"
                        @click="agregar()"
                    />
                </div>
                <PanelBarraAccion
                    v-if="puede('acs.guardar_modelo_catv') && telefono"
                    estirar
                >
                    <UButton
                        label="Agregar modelo"
                        icon="i-lucide-plus"
                        size="lg"
                        class="glow-brand justify-center rounded-full"
                        data-prueba="catv-agregar"
                        @click="agregar()"
                    />
                </PanelBarraAccion>
                <p
                    v-if="!modelos.length"
                    class="py-8 text-center text-sm text-muted"
                    data-prueba="catv-vacio"
                >
                    Todavía no hay rutas. Sin ellas, el cable no se corta por el ACS: cada corte va a Iris como orden de campo.
                </p>
                <div
                    v-else-if="telefono"
                    class="flex flex-col rounded-2xl border border-default"
                    data-prueba="catv-lista"
                >
                    <div
                        v-for="m in modelos"
                        :key="m.id"
                        class="flex flex-col gap-1.5 border-b border-default px-3.5 py-3 last:border-b-0"
                    >
                        <div class="flex items-center gap-2">
                            <b class="min-w-0 flex-1 truncate text-highlighted">{{ m.modelo }}</b>
                            <UBadge
                                :label="estadoPruebaCatv(m).etiqueta"
                                :icon="estadoPruebaCatv(m).icono"
                                :color="estadoPruebaCatv(m).color"
                                variant="subtle"
                                size="sm"
                            />
                            <UDropdownMenu
                                v-if="acciones(m).length"
                                :items="acciones(m)"
                            >
                                <UButton
                                    icon="i-lucide-ellipsis"
                                    color="neutral"
                                    variant="ghost"
                                    size="sm"
                                    :aria-label="`Acciones de ${m.modelo}`"
                                    data-prueba="catv-acciones"
                                />
                            </UDropdownMenu>
                        </div>
                        <UBadge
                            :label="m.ruta"
                            color="neutral"
                            variant="soft"
                            class="self-start font-mono break-all whitespace-normal"
                        />
                        <span class="text-xs text-muted">Encendido <b class="font-mono text-default">{{ m.valor_encendido }}</b> · apagado <b class="font-mono text-default">{{ m.valor_apagado }}</b> · {{ TIPOS_VALOR_CATV[m.tipo_valor] }}</span>
                    </div>
                </div>
                <div
                    v-else
                    class="min-w-0 overflow-x-auto"
                >
                    <UTable
                        :data="modelos"
                        :columns="columnas"
                        :ui="{ td: 'py-3 align-top' }"
                        data-prueba="catv-tabla"
                    >
                        <template #modelo-cell="{ row }">
                            <b class="block text-sm text-highlighted">{{ row.original.modelo }}</b>
                            <UBadge
                                :label="row.original.ruta"
                                color="neutral"
                                variant="soft"
                                class="font-mono"
                            />
                            <span
                                v-if="row.original.nota"
                                class="block pt-1 text-xs text-muted italic"
                            >{{ row.original.nota }}</span>
                            <span
                                v-if="row.original.servicios_cable !== undefined"
                                class="block pt-1 text-xs text-muted"
                            >{{ formatearEntero(row.original.servicios_cable) }} {{ row.original.servicios_cable === 1 ? 'servicio de cable' : 'servicios de cable' }}</span>
                        </template>
                        <template #valores-cell="{ row }">
                            <span class="flex items-center gap-1.5 font-mono text-sm"><UIcon
                                name="i-lucide-power"
                                class="size-3.5 text-success"
                            />{{ row.original.valor_encendido }}</span>
                            <span class="flex items-center gap-1.5 font-mono text-sm"><UIcon
                                name="i-lucide-circle-off"
                                class="size-3.5 text-muted"
                            />{{ row.original.valor_apagado }}</span>
                        </template>
                        <template #tipo-cell="{ row }">
                            <span class="text-sm text-muted">{{ TIPOS_VALOR_CATV[row.original.tipo_valor] }}</span>
                        </template>
                        <template #prueba-cell="{ row }">
                            <UBadge
                                :label="estadoPruebaCatv(row.original).etiqueta"
                                :icon="estadoPruebaCatv(row.original).icono"
                                :color="estadoPruebaCatv(row.original).color"
                                variant="subtle"
                            />
                            <span class="block max-w-60 pt-1 text-xs whitespace-normal text-muted">{{ detallePruebaCatv(row.original) }}</span>
                        </template>
                        <template #acciones-cell="{ row }">
                            <UDropdownMenu
                                v-if="acciones(row.original).length"
                                :items="acciones(row.original)"
                            >
                                <UButton
                                    icon="i-lucide-ellipsis"
                                    color="neutral"
                                    variant="ghost"
                                    size="sm"
                                    :aria-label="`Acciones de ${row.original.modelo}`"
                                    data-prueba="catv-acciones"
                                />
                            </UDropdownMenu>
                        </template>
                    </UTable>
                </div>
            </template>
        </div>

        <ModeloCatvSlideover
            v-model:open="formularioAbierto"
            :modelo="editando"
            :sugerido="sugerido"
            @guardado="alGuardar"
        />
        <ModeloCatvProbarModal
            v-model:open="probarAbierto"
            :guardado="probando"
            :borrador="null"
            @probado="alProbar"
        />
        <ConfirmacionModal
            v-model:open="quitarAbierto"
            :titulo="`¿Quitar la ruta de ${quitando?.modelo ?? ''}?`"
            :efecto="efectoQuitar"
            confirmar="Quitar"
            icono="i-lucide-trash-2"
            :ejecutar="quitar"
            @hecho="alQuitar"
        />
    </ConfiguracionMarco>
</template>
