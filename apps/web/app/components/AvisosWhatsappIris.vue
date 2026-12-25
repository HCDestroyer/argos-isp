<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Avisos › Canales › WhatsApp por Iris (tableros `Avisos` y `AvisosMovil`, aprobados por el PM el
 * 13 dic 2026): el interruptor del canal, la conexión con Iris, las plantillas de Iris (A52, solo
 * lectura, leídas en cada visita, sin caché) y un interruptor de WhatsApp por aviso.
 *
 * - Errores sin números ni lista: Iris apagado, 504, 502, contrato anterior y empresa fuera del
 *   conector, cada uno con «Reintentar» o el botón que lo resuelve y el código pequeño debajo.
 * - Solo lectura (rol con `notificaciones.ver_plantillas_iris` sin `notificaciones.ver`): sin
 *   interruptores; soporte (sin `notificaciones.configurar`) los ve deshabilitados.
 * - «Abrir en Iris» (contrato Iris 0.16.1, A58) abre la ficha de la plantilla en Iris con autologin
 *   (`POST /integraciones/iris/abrir`, destino `plantilla_whatsapp` con la `ruta` tal cual vino). Solo
 *   con `iris.ver` y `iris.abrir`, y solo si la plantilla trae `ruta` (un Iris < 0.16.1 no la da: sin
 *   botón). Si el ticket falla, aviso de error con el motivo de la API.
 */
const props = withDefaults(defineProps<{
    /** Lectura de Iris (`GET /integraciones/iris/plantillas-whatsapp`), la hace la página en cada visita. */
    datos: PlantillasWhatsappIris | null
    problema: Problem | null
    cargando: boolean
    /** Plantillas evento × canal de Argos (`GET /notificaciones/plantillas`); vacío sin `notificaciones.ver`. */
    plantillasArgos?: PlantillaNotificacion[]
    /** Se puede mover «Avisos a clientes por WhatsApp» (`notificaciones.configurar`, sin heredar la global). */
    editable?: boolean
    /** Se pueden mover los interruptores de cada aviso (`notificaciones.editar`). */
    editableAvisos?: boolean
    /** Solo las plantillas de Iris: sin interruptores ni configuración (rol de solo lectura). */
    soloLectura?: boolean
}>(), {
    plantillasArgos: () => [],
    editable: false,
    editableAvisos: false,
    soloLectura: false,
})

/** «Avisos a clientes por WhatsApp» (con cambios sin guardar); `null` si no se pudo leer la configuración. */
const activo = defineModel<boolean | null>('activo', { default: null })
/** `activa` de cada plantilla evento × WhatsApp con los cambios sin guardar. */
const activas = defineModel<Record<number, boolean>>('activas', { default: () => ({}) })
const emit = defineEmits<{ leer: [] }>()

const { puede } = usePermisos()
const { empresas, elegir } = useEmpresaActiva()

/** Contrato de Iris (`iris.ver`): «contrato 0.15.0». */
const conector = shallowRef<ConectorIris | null>(null)

function leer() {
    emit('leer')
}

async function leerConector() {
    if (!puede('iris.ver')) {
        return
    }
    const resultado = await useIris().conector()
    conector.value = resultado.ok ? resultado.data : null
}

onMounted(() => void leerConector())

const error = computed(() => (props.problema ? estadoErrorIris(props.problema) : null))
const irisApagado = computed(() => error.value === 'apagado')

/** Lo que dice el estado vacío del error: título, texto, ícono y el código pequeño. */
const vacio = computed(() => {
    const p = props.problema
    const e = error.value
    if (!p || !e) {
        return null
    }
    if (e === 'apagado') {
        return { icono: 'i-lucide-plug', titulo: 'Iris no está conectado', texto: 'WhatsApp por Iris necesita la conexión con Iris. Mientras tanto, todos los avisos salen por correo y Telegram con el texto de Argos, y el interruptor de WhatsApp no se puede encender.', codigo: 'iris_apagado · 422' }
    }
    if (e === 'otro') {
        return { icono: 'i-lucide-circle-x', titulo: p.title, texto: p.detail ?? '', codigo: String(p.status) }
    }
    return ERRORES_IRIS[e]
})
const contrato = computed(() => conector.value?.contrato ?? null)

/* «Abrir en Iris» una plantilla con autologin (A58) */
const toast = useToast()
const puedeAbrirIris = computed(() => puede('iris.ver') && puede('iris.abrir'))
/** `ruta` de la plantilla que se está abriendo (para el «cargando» de su botón). */
const abriendo = ref<string | null>(null)

async function abrirEnIris(ruta: string | null | undefined) {
    if (!ruta || !puedeAbrirIris.value || abriendo.value) {
        return
    }
    abriendo.value = ruta
    const r = await useIris().abrirPlantillaWhatsapp(ruta)
    abriendo.value = null
    if (!r.ok) {
        const { titulo, texto } = errorAbrirPlantillaIris(r.problema)
        toast.add({ title: titulo, description: texto, icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    const url = urlExternaSegura(r.data.url)
    if (!url) {
        toast.add({ title: 'No se pudo abrir Iris', description: 'Iris devolvió una dirección que no es http:// ni https://.', icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    window.open(url, '_blank', 'noopener')
}

const resumen = computed(() => (props.datos
    ? resumenAvisosWhatsapp(props.datos, props.plantillasArgos, activas.value, activo.value ?? true)
    : null))

const filtro = ref<FiltroAvisosWhatsapp>('todos')
const pastillas = computed(() => {
    const r = resumen.value
    return [
        { valor: 'todos' as const, etiqueta: 'Todos', contador: r?.total },
        { valor: 'whatsapp' as const, etiqueta: 'Por WhatsApp', contador: r?.salenWhatsapp },
        { valor: 'argos' as const, etiqueta: 'Con el texto de Argos', contador: r?.conTextoArgos },
        { valor: 'revisar' as const, etiqueta: 'Por revisar', contador: r?.avisosPorRevisar },
    ]
})

const grupos = computed(() => {
    const r = resumen.value
    if (!r) {
        return []
    }
    const visibles = filtrarAvisosWhatsapp(r.filas, filtro.value)
    return GRUPOS_AVISO_WHATSAPP
        .map((grupo) => {
            const todas = r.filas.filter(f => f.grupo === grupo.id)
            return {
                ...grupo,
                total: todas.length,
                porWhatsapp: todas.filter(f => f.comoSale === 'whatsapp').length,
                filas: visibles.filter(f => f.grupo === grupo.id),
            }
        })
        .filter(grupo => grupo.filas.length)
})

const conInterruptores = computed(() => !props.soloLectura)

/**
 * Acción de la alerta «por revisar»: con una sola plantilla por revisar (con `ruta`), «Abrir en Iris»
 * la abre; con varias, «Ver las por revisar» filtra la lista (cada fila tiene su «Abrir en Iris»).
 */
function verPorRevisar() {
    filtro.value = 'revisar'
}

interface AccionAlerta {
    label: string
    icon: string
    color: 'neutral'
    variant: 'outline'
    loading?: boolean
    onClick: () => void
}

const accionesPorRevisar = computed<AccionAlerta[] | undefined>(() => {
    const r = resumen.value
    if (!r?.plantillasPorRevisar) {
        return undefined
    }
    const rutas = [...new Set(r.filas.filter(f => f.revisar).map(f => f.plantilla?.ruta ?? null))]
    if (rutas.length === 1 && rutas[0] && puedeAbrirIris.value) {
        const ruta = rutas[0]
        return [{ label: 'Abrir en Iris', icon: 'i-lucide-external-link', color: 'neutral', variant: 'outline', loading: abriendo.value === ruta, onClick: () => void abrirEnIris(ruta) }]
    }
    if (r.plantillasPorRevisar > 1 && filtro.value !== 'revisar') {
        return [{ label: 'Ver las por revisar', icon: 'i-lucide-list-filter', color: 'neutral', variant: 'outline', onClick: verPorRevisar }]
    }
    return undefined
})

function cambiarAviso(fila: FilaAvisoWhatsapp, valor: boolean) {
    const siguiente = { ...activas.value }
    for (const id of fila.plantillasArgos) {
        siguiente[id] = valor
    }
    activas.value = siguiente
}

const COMO_SALE: Record<ComoSale, { etiqueta: string, color: 'success' | 'neutral', icono: string }> = {
    whatsapp: { etiqueta: 'Sale por WhatsApp', color: 'success', icono: 'i-lucide-message-circle' },
    apagado: { etiqueta: 'WhatsApp apagado', color: 'neutral', icono: 'i-lucide-ban' },
    argos: { etiqueta: 'Sale con el texto de Argos', color: 'neutral', icono: 'i-lucide-mail' },
}

/* Panel de un aviso y leyenda de estados */
const elegido = ref<string | null>(null)
const filaElegida = computed(() => resumen.value?.filas.find(f => f.codigo === elegido.value) ?? null)
const panelAbierto = computed({
    get: () => filaElegida.value !== null,
    set: (valor) => {
        if (!valor) {
            elegido.value = null
        }
    },
})
const leyendaAbierta = ref(false)

const itemsEmpresas = computed(() => [empresas.value.map(e => ({ label: e.nombre_comercial, icon: 'i-lucide-building-2', onSelect: () => elegir(e.id) }))])
</script>

<template>
    <div
        class="flex min-w-0 flex-col"
        data-prueba="canal-whatsapp-iris"
    >
        <div class="flex flex-col gap-3 px-4 pt-4 pb-3 sm:px-5">
            <div class="flex flex-wrap items-start gap-x-3 gap-y-2 sm:flex-nowrap">
                <USwitch
                    v-if="activo !== null"
                    v-model="activo"
                    color="success"
                    :disabled="!editable || soloLectura || (irisApagado && !activo)"
                    aria-label="Avisos a clientes por WhatsApp"
                    class="mt-0.5 shrink-0"
                    data-prueba="whatsapp-activo"
                />
                <div class="flex min-w-0 flex-1 basis-[calc(100%-3.5rem)] flex-col gap-0.5 sm:basis-0">
                    <span class="text-sm font-semibold text-highlighted">Avisos a clientes por WhatsApp</span>
                    <span class="text-sm text-muted"><span class="sm:hidden">Salen por la mensajería de Iris.</span><span class="hidden sm:inline">Salen por la mensajería de Iris: Iris tiene los textos aprobados por Meta, los permisos de contacto, el límite diario y el horario de silencio. Correo y Telegram siguen saliendo de Argos.</span></span>
                    <span
                        v-if="soloLectura"
                        class="mt-1 text-sm text-muted"
                        data-prueba="nota-solo-lectura"
                    ><span class="font-semibold text-default">Solo lectura.</span> Tu rol puede ver las plantillas de Iris (permiso <code class="text-xs">notificaciones.ver_plantillas_iris</code>), pero no cambiar los interruptores.</span>
                </div>
                <div
                    v-if="datos || problema"
                    class="flex w-full shrink-0 flex-row items-center gap-2 pl-14 sm:w-auto sm:flex-col sm:items-end sm:gap-1 sm:pl-0"
                    data-prueba="estado-iris"
                >
                    <UBadge
                        :label="irisApagado ? 'Iris no está conectado' : 'Iris conectado'"
                        :color="irisApagado ? 'neutral' : 'success'"
                        icon="i-lucide-plug"
                        variant="subtle"
                    />
                    <span
                        v-if="!irisApagado && contrato"
                        class="font-mono text-xs text-muted"
                    >contrato {{ contrato }}</span>
                </div>
            </div>

            <USeparator />

            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 class="text-[15px] font-semibold text-highlighted">
                    Plantillas de Iris
                </h3>
                <span class="text-xs text-muted sm:text-[13px]">Se aprueban en Iris; aquí solo se ven.</span>
                <span class="flex-1" />
                <span
                    v-if="datos"
                    class="inline-flex items-center gap-1.5 text-xs text-muted sm:text-[13px]"
                    data-prueba="leido-iris"
                >
                    <UIcon
                        name="i-lucide-clock"
                        class="size-3.5"
                    />
                    Leído de Iris {{ textoLeidoIris(datos.leido_en) }}
                </span>
                <UButton
                    v-if="datos"
                    label="Leer otra vez"
                    icon="i-lucide-refresh-cw"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    :loading="cargando"
                    data-prueba="leer-otra-vez"
                    @click="leer"
                />
                <UButton
                    label="¿Qué significa cada estado?"
                    color="primary"
                    variant="link"
                    size="xs"
                    class="px-0"
                    data-prueba="que-significa"
                    @click="leyendaAbierta = true"
                />
            </div>

            <!-- Cargando: la lista en gris, sin números -->
            <div
                v-if="cargando && !datos"
                class="flex flex-col gap-3"
                aria-busy="true"
                data-prueba="cargando-plantillas"
            >
                <span class="inline-flex items-center gap-2 text-sm text-muted">
                    <UIcon
                        name="i-lucide-refresh-cw"
                        class="size-4 animate-spin motion-reduce:animate-none"
                    />
                    Leyendo las plantillas de Iris…
                </span>
                <div class="grid grid-cols-3 divide-x divide-default rounded-xl border border-default">
                    <div
                        v-for="n in 3"
                        :key="n"
                        class="flex flex-col gap-2 p-3"
                    >
                        <USkeleton class="h-3 w-3/5" />
                        <USkeleton class="h-5 w-1/4" />
                        <USkeleton class="h-2.5 w-4/5" />
                    </div>
                </div>
            </div>

            <template v-else-if="resumen">
                <div
                    class="grid grid-cols-3 divide-x divide-default rounded-xl border border-default"
                    data-prueba="numeros-whatsapp"
                >
                    <div class="flex min-w-0 flex-col gap-0.5 px-3 py-2 sm:px-4">
                        <span class="inline-flex items-center gap-1.5 text-xs text-muted">
                            <UIcon
                                name="i-lucide-message-circle"
                                class="hidden size-3.5 sm:inline"
                            />
                            <span class="sm:hidden">Por WhatsApp</span><span class="hidden sm:inline">Salen por WhatsApp</span>
                        </span>
                        <span
                            class="text-2xl leading-tight font-bold tabular-nums text-highlighted"
                            data-numero="salen-whatsapp"
                        >{{ resumen.salenWhatsapp }}</span>
                        <span class="hidden text-xs text-muted sm:block">de {{ resumen.total }} avisos · Iris elige el canal</span>
                    </div>
                    <div class="flex min-w-0 flex-col gap-0.5 px-3 py-2 sm:px-4">
                        <span class="inline-flex items-center gap-1.5 text-xs text-muted">
                            <UIcon
                                name="i-lucide-mail"
                                class="hidden size-3.5 sm:inline"
                            />
                            <span class="sm:hidden">Texto de Argos</span><span class="hidden sm:inline">Con el texto de Argos</span>
                        </span>
                        <span
                            class="text-2xl leading-tight font-bold tabular-nums text-highlighted"
                            data-numero="texto-argos"
                        >{{ resumen.conTextoArgos }}</span>
                        <span class="hidden text-xs text-muted sm:block">Por correo y Telegram</span>
                    </div>
                    <div class="flex min-w-0 flex-col gap-0.5 px-3 py-2 sm:px-4">
                        <span class="inline-flex items-center gap-1.5 text-xs text-muted">
                            <UIcon
                                name="i-lucide-triangle-alert"
                                class="hidden size-3.5 sm:inline"
                            />
                            <span class="sm:hidden">Por revisar</span><span class="hidden sm:inline">Plantillas por revisar</span>
                        </span>
                        <span
                            class="text-2xl leading-tight font-bold tabular-nums"
                            :class="resumen.plantillasPorRevisar ? 'text-warning' : 'text-highlighted'"
                            data-numero="por-revisar"
                        >{{ resumen.plantillasPorRevisar }}</span>
                        <span class="hidden text-xs text-muted sm:block">{{ resumen.plantillasPorRevisar ? 'Rechazadas, pausadas, en revisión o vigiladas por Meta' : 'Todas las que usa Argos están aprobadas' }}</span>
                    </div>
                </div>

                <UAlert
                    v-if="resumen.plantillasPorRevisar"
                    class="hidden sm:flex"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-triangle-alert"
                    :title="textoPorRevisar(resumen)"
                    description="Mientras Meta no las apruebe, esos avisos llegan por correo y Telegram con el texto de Argos. Nadie se queda sin aviso. Se corrigen en Iris."
                    :actions="accionesPorRevisar"
                    orientation="horizontal"
                    data-prueba="alerta-por-revisar"
                />
                <UAlert
                    v-if="resumen.plantillasPorRevisar"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-triangle-alert"
                    :title="textoPorRevisar(resumen)"
                    description="Mientras Meta no las apruebe, esos avisos llegan por correo y Telegram con el texto de Argos. Nadie se queda sin aviso. Se corrigen en Iris."
                    :actions="accionesPorRevisar"
                    orientation="vertical"
                    class="sm:hidden"
                    data-prueba="alerta-por-revisar-movil"
                />

                <FiltroPastillas
                    v-model="filtro"
                    :items="pastillas"
                    etiqueta="Filtrar avisos de WhatsApp"
                    data-prueba="filtro-whatsapp"
                />
            </template>
        </div>

        <!-- Errores: sin números ni lista -->
        <UEmpty
            v-if="problema && !cargando"
            :icon="vacio?.icono"
            :title="vacio?.titulo"
            :description="vacio?.texto"
            variant="naked"
            class="py-10"
            :ui="{ description: 'max-w-lg' }"
            :data-error-iris="error"
            data-prueba="error-plantillas-iris"
        >
            <template #actions>
                <div class="flex flex-wrap justify-center gap-2">
                    <UButton
                        v-if="(irisApagado || error === 'version') && puede('iris.ver')"
                        :label="irisApagado ? 'Ir a la conexión con Iris' : 'Ver la conexión con Iris'"
                        icon="i-lucide-plug"
                        :variant="irisApagado ? 'solid' : 'outline'"
                        :color="irisApagado ? 'primary' : 'neutral'"
                        to="/configuracion/integraciones/iris"
                    />
                    <UDropdownMenu
                        v-if="(error === 'empresa' || error === 'sin_empresa') && empresas.length > 1"
                        :items="itemsEmpresas"
                    >
                        <UButton
                            :label="error === 'sin_empresa' ? 'Elegir empresa' : 'Cambiar de empresa'"
                            icon="i-lucide-building-2"
                            :color="error === 'sin_empresa' ? 'primary' : 'neutral'"
                            :variant="error === 'sin_empresa' ? 'solid' : 'outline'"
                            data-prueba="cambiar-empresa-iris"
                        />
                    </UDropdownMenu>
                    <UButton
                        v-if="!irisApagado && error !== 'sin_empresa'"
                        label="Reintentar"
                        icon="i-lucide-refresh-cw"
                        :variant="error === 'version' ? 'ghost' : 'solid'"
                        :color="error === 'version' ? 'neutral' : 'primary'"
                        :loading="cargando"
                        data-prueba="reintentar-plantillas"
                        @click="leer"
                    />
                    <UButton
                        v-if="error === 'error' && puede('sistema.ver_registro')"
                        label="Registro de fallos"
                        icon="i-lucide-history"
                        color="neutral"
                        variant="outline"
                        to="/sistema/registro"
                    />
                </div>
            </template>
            <template #footer>
                <span class="font-mono text-xs text-muted">Código: {{ vacio?.codigo }}</span>
            </template>
        </UEmpty>

        <!-- Cargando: filas en gris -->
        <div
            v-else-if="cargando && !datos"
            class="flex flex-col"
        >
            <div
                v-for="n in 6"
                :key="n"
                class="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1.25fr)_minmax(0,1.4fr)_3.5rem] items-center gap-3 border-t border-default px-4 py-3.5 sm:px-5"
            >
                <div class="flex flex-col gap-1.5">
                    <USkeleton class="h-3 w-3/4" />
                    <USkeleton class="h-2.5 w-1/2" />
                </div>
                <USkeleton class="h-5 w-3/5 rounded-full" />
                <div class="flex flex-col gap-1.5">
                    <USkeleton class="h-3 w-4/5" />
                    <USkeleton class="h-4 w-1/2 rounded-full" />
                </div>
                <USkeleton class="h-6 w-11 rounded-full" />
            </div>
        </div>

        <!-- Lista por aviso -->
        <div
            v-else-if="resumen"
            class="flex min-w-0 flex-col"
            data-prueba="lista-avisos-whatsapp"
        >
            <div
                class="hidden border-y border-default bg-elevated/50 px-4 py-2.5 text-xs font-semibold tracking-wide text-muted uppercase sm:grid sm:px-5"
                :class="conInterruptores ? 'grid-cols-[minmax(0,1.45fr)_minmax(0,1.25fr)_minmax(0,1.4fr)_3.5rem_1rem] gap-3' : 'grid-cols-[minmax(0,1.45fr)_minmax(0,1.25fr)_minmax(0,1.4fr)_1rem] gap-3'"
                aria-hidden="true"
            >
                <span>Aviso</span>
                <span>Cómo sale</span>
                <span>Plantilla en Iris</span>
                <span v-if="conInterruptores">WhatsApp</span>
                <span />
            </div>
            <template
                v-for="grupo in grupos"
                :key="grupo.id"
            >
                <div
                    class="flex items-center gap-2 border-b border-default bg-elevated/50 px-4 py-2 text-xs font-bold tracking-wide text-muted uppercase sm:px-5"
                    :data-grupo="grupo.id"
                >
                    {{ grupo.etiqueta }}
                    <span class="font-semibold tracking-normal normal-case">{{ grupo.porWhatsapp }} de {{ grupo.total }} por WhatsApp</span>
                </div>
                <div
                    v-for="fila in grupo.filas"
                    :key="fila.codigo"
                    class="grid cursor-pointer items-center gap-x-3 gap-y-1.5 border-b border-default px-4 py-3 hover:bg-elevated/40 sm:px-5"
                    :class="[
                        conInterruptores ? 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.45fr)_minmax(0,1.25fr)_minmax(0,1.4fr)_3.5rem_1rem]' : 'grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.45fr)_minmax(0,1.25fr)_minmax(0,1.4fr)_1rem]',
                        elegido === fila.codigo ? 'bg-primary/5' : '',
                    ]"
                    :data-aviso-whatsapp="fila.codigo"
                    :data-como-sale="fila.comoSale"
                    @click="elegido = fila.codigo"
                >
                    <div class="flex min-w-0 flex-col">
                        <span class="truncate text-sm font-semibold text-highlighted">{{ fila.nombre }}</span>
                        <span class="hidden truncate text-xs text-muted sm:block">{{ fila.cuando }}</span>
                    </div>
                    <div class="col-start-1 flex min-w-0 flex-col items-start gap-0.5 sm:col-start-auto">
                        <UBadge
                            :label="COMO_SALE[fila.comoSale].etiqueta"
                            :icon="COMO_SALE[fila.comoSale].icono"
                            :color="COMO_SALE[fila.comoSale].color"
                            variant="subtle"
                        />
                        <span class="hidden text-xs text-muted sm:block">{{ fila.detalle }}</span>
                    </div>
                    <div class="col-start-1 flex min-w-0 flex-col items-start gap-1 sm:col-start-auto">
                        <template v-if="fila.plantilla && fila.estado">
                            <span class="flex max-w-full min-w-0 items-center gap-1">
                                <span class="truncate font-mono text-xs text-default">{{ fila.plantilla.nombre }}</span>
                                <UTooltip
                                    v-if="puedeAbrirIris && fila.plantilla.ruta"
                                    text="Abrir en Iris"
                                >
                                    <UButton
                                        icon="i-lucide-external-link"
                                        color="neutral"
                                        variant="ghost"
                                        size="xs"
                                        class="-my-1 shrink-0"
                                        :loading="abriendo === fila.plantilla.ruta"
                                        :aria-label="`Abrir ${fila.plantilla.nombre} en Iris`"
                                        :data-prueba="`abrir-en-iris-${fila.codigo}`"
                                        @click.stop="abrirEnIris(fila.plantilla.ruta)"
                                    />
                                </UTooltip>
                            </span>
                            <UBadge
                                :label="fila.estado.etiqueta"
                                :icon="fila.estado.icono"
                                :color="fila.estado.color"
                                variant="subtle"
                                :class="fila.estado.codigo === 'APPROVED' ? 'max-sm:hidden' : ''"
                                :data-estado-meta="fila.estado.codigo"
                            />
                        </template>
                        <span
                            v-else
                            class="text-xs text-muted"
                        >No hay plantilla en Iris</span>
                    </div>
                    <div
                        v-if="conInterruptores"
                        class="col-start-2 row-start-1 flex justify-end sm:col-start-auto sm:row-start-auto sm:justify-start"
                        @click.stop
                    >
                        <UTooltip
                            :text="fila.whatsapp === null ? 'Este aviso no tiene interruptor propio en Argos: lo decide Iris con la plantilla' : undefined"
                            :disabled="fila.whatsapp !== null"
                        >
                            <USwitch
                                color="success"
                                :model-value="fila.whatsapp ?? (activo ?? true)"
                                :disabled="!editableAvisos || fila.whatsapp === null"
                                :aria-label="`WhatsApp: ${fila.nombre}`"
                                :data-prueba="`whatsapp-aviso-${fila.codigo}`"
                                @update:model-value="cambiarAviso(fila, $event)"
                            />
                        </UTooltip>
                    </div>
                    <UButton
                        icon="i-lucide-chevron-right"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        class="hidden justify-self-end sm:inline-flex"
                        :aria-label="`Ver ${fila.nombre}`"
                        @click.stop="elegido = fila.codigo"
                    />
                </div>
            </template>
            <UEmpty
                v-if="!grupos.length"
                icon="i-lucide-message-circle"
                title="No hay avisos con este filtro"
                variant="naked"
                class="py-8"
            />
        </div>

        <AvisoWhatsappPanel
            v-model:open="panelAbierto"
            :fila="filaElegida"
            :canal-activo="activo"
            :editable="editableAvisos && !soloLectura"
            :puede-abrir="puedeAbrirIris"
            :abriendo="abriendo !== null && abriendo === filaElegida?.plantilla?.ruta"
            @cambiar="cambiarAviso"
            @abrir="abrirEnIris"
        />
        <EstadosMetaModal v-model:open="leyendaAbierta" />
    </div>
</template>
