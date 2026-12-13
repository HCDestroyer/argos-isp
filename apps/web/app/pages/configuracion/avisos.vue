<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Ajustes › Comunicación e integraciones › Avisos (tableros `Avisos` y `AvisosMovil`, aprobados por
 * el PM el 13 dic 2026): una sola entrada en lugar de «Canales de aviso» y «Plantillas de avisos».
 * Una tarjeta con pestañas segmentadas (`?tab=`):
 *
 * - **Canales** (`&canal=whatsapp|correo|telegram|equipo`): WhatsApp por Iris (su interruptor, uno
 *   por aviso y las plantillas de Iris, A52), Correo (SMTP), Telegram y Alertas al equipo, con
 *   «Configuración de: Global / empresa» (A6, `contratos/multiempresa.md`).
 * - **Avisos y textos**: «Se envía» por tipo de aviso y el texto de cada aviso por canal.
 * - **Recordatorios** y **Envíos**.
 *
 * Los interruptores y formularios se guardan con la isla dinámica («N cambios sin guardar»). Quien
 * solo tiene `notificaciones.ver_plantillas_iris` ve únicamente WhatsApp por Iris, en solo lectura;
 * con `notificaciones.ver` sin `notificaciones.configurar` todo se ve con los controles deshabilitados.
 */
definePageMeta({ permiso: ['notificaciones.ver', 'notificaciones.ver_plantillas_iris'] })

useHead({ title: 'Avisos · ArgosIsp' })

const route = useRoute()
const router = useRouter()
const toast = useToast()
const { puede } = usePermisos()
const { empresas: empresasMe, empresaId: empresaActiva } = useEmpresaActiva()

const puedeVer = computed(() => puede('notificaciones.ver'))
const puedeIris = computed(() => puede('notificaciones.ver_plantillas_iris'))
const puedeConfigurar = computed(() => puede('notificaciones.configurar'))
const puedeEditar = computed(() => puede('notificaciones.editar'))
/** Solo las plantillas de Iris (rol de solo lectura sin `notificaciones.ver`). */
const soloIris = computed(() => !puedeVer.value)

/* Pestañas y canal, en la URL */
type Pestana = 'canales' | 'textos' | 'recordatorios' | 'envios'
const PESTANAS: Pestana[] = ['canales', 'textos', 'recordatorios', 'envios']
type Canal = 'whatsapp' | 'correo' | 'telegram' | 'equipo'
const CANALES: Canal[] = ['whatsapp', 'correo', 'telegram', 'equipo']

const pestana = computed<Pestana>({
    get: () => (soloIris.value ? 'canales' : PESTANAS.includes(route.query.tab as Pestana) ? route.query.tab as Pestana : 'canales'),
    set: valor => void router.replace({ query: { ...route.query, tab: valor } }),
})
/** El canal pedido en la URL; en el teléfono, sin él se ve la lista de canales. */
const canalEnUrl = computed<Canal | null>(() => (CANALES.includes(route.query.canal as Canal) ? route.query.canal as Canal : null))
const canal = computed<Canal>(() => (soloIris.value ? 'whatsapp' : canalEnUrl.value ?? 'whatsapp'))

function elegirCanal(valor: Canal | null) {
    void router.replace({ query: { ...route.query, tab: 'canales', canal: valor ?? undefined } })
}

const itemsPestanas: PestanaItem[] = [
    { label: 'Canales', value: 'canales', icon: 'i-lucide-bell' },
    { label: 'Avisos y textos', value: 'textos', icon: 'i-lucide-message-square-text' },
    { label: 'Recordatorios', value: 'recordatorios', icon: 'i-lucide-alarm-clock' },
    { label: 'Envíos', value: 'envios', icon: 'i-lucide-send' },
]

/* «Configuración de»: la global o la de una empresa */
const GLOBAL = 'global'
const empresas = shallowRef<{ id: number, nombre_comercial: string }[]>([])
const ambito = computed<string>({
    get: () => (typeof route.query.empresa === 'string' && /^\d+$/.test(route.query.empresa) ? route.query.empresa : GLOBAL),
    set: valor => void router.replace({ query: { ...route.query, empresa: valor === GLOBAL ? undefined : valor } }),
})
const empresaId = computed<number | null>(() => (ambito.value === GLOBAL ? null : Number(ambito.value)))
const itemsAmbito = computed(() => [
    { label: 'Global (todas las empresas)', value: GLOBAL, icon: 'i-lucide-globe' },
    ...empresas.value.map(e => ({ label: e.nombre_comercial, value: String(e.id), icon: 'i-lucide-building-2' })),
])
const conAmbito = computed(() => puedeVer.value && (pestana.value === 'canales' || pestana.value === 'textos'))

async function cargarEmpresas() {
    if (puede('empresas.ver')) {
        const resultado = await useEmpresas().listar(true)
        empresas.value = resultado.ok ? resultado.data : empresasMe.value
        return
    }
    empresas.value = empresasMe.value
}

/* Configuración de canales (A6) */
const config = shallowRef<ConfiguracionNotificaciones | null>(null)
const base = shallowRef<FormularioNotificaciones | null>(null)
const form = ref<FormularioNotificaciones | null>(null)
const cargandoConfig = ref(false)
const problemaConfig = ref<Problem | null>(null)
const conflicto = ref(false)

const origen = computed(() => (config.value ? etiquetaOrigen(config.value) : null))
/** Con «Usar la configuración global» la de la empresa no se toca (rige la global). */
const bloqueado = computed(() => !puedeConfigurar.value || (empresaId.value !== null && form.value?.hereda === true))

function aplicarConfig(datos: ConfiguracionNotificaciones) {
    config.value = datos
    base.value = formularioNotificaciones(datos)
    form.value = formularioNotificaciones(datos)
}

async function cargarConfig() {
    if (!puedeVer.value) {
        return
    }
    cargandoConfig.value = true
    problemaConfig.value = null
    conflicto.value = false
    const resultado = await useNotificaciones().ver(empresaId.value)
    cargandoConfig.value = false
    if (resultado.ok) {
        aplicarConfig(resultado.data)
        return
    }
    config.value = null
    base.value = null
    form.value = null
    problemaConfig.value = resultado.problema
}

/* Plantillas de Argos (evento × canal) y catálogo de eventos */
const plantillas = shallowRef<PlantillaNotificacion[]>([])
const cargandoPlantillas = ref(false)
const problemaPlantillas = ref<Problem | null>(null)
const eventos = shallowRef<EventoNotificacion[] | null>(null)

async function cargarPlantillas() {
    if (!puedeVer.value) {
        return
    }
    cargandoPlantillas.value = true
    const resultado = await usePlantillasNotificacion().listar()
    cargandoPlantillas.value = false
    plantillas.value = resultado.ok ? resultado.data : []
    problemaPlantillas.value = resultado.ok ? null : resultado.problema
}

async function cargarEventos() {
    if (!puedeVer.value) {
        return
    }
    const resultado = await useEventosNotificacion().listar()
    eventos.value = resultado.ok ? resultado.data : null
}

/** El `activa` de las plantillas de WhatsApp que cambió la persona (interruptor de cada aviso). */
const activas = ref<Record<number, boolean>>({})
const plantillasWhatsapp = computed(() => plantillas.value.filter(p => p.canal === 'whatsapp'))
const cambiosActivas = computed(() => plantillas.value.filter(p => p.id in activas.value && activas.value[p.id] !== p.activa))

/* Plantillas de Iris (A52): en cada visita, sin caché */
const iris = shallowRef<PlantillasWhatsappIris | null>(null)
const problemaIris = ref<Problem | null>(null)
const cargandoIris = ref(false)

async function leerIris() {
    if (!puedeIris.value) {
        return
    }
    cargandoIris.value = true
    problemaIris.value = null
    const resultado = await usePlantillasWhatsappIris().listar()
    cargandoIris.value = false
    iris.value = resultado.ok ? resultado.data : null
    problemaIris.value = resultado.ok ? null : resultado.problema
}

onMounted(() => {
    void cargarEmpresas()
    void cargarConfig()
    void cargarPlantillas()
    void cargarEventos()
    void leerIris()
})
watch(empresaId, () => void cargarConfig())
watch(empresaActiva, () => void leerIris())

/* Isla dinámica: cambios de la configuración y de los interruptores de WhatsApp por aviso */
async function guardar(): Promise<ResultadoGuardarIsla> {
    const actual = form.value
    const leida = config.value
    if (actual && errorListaCorreos(actual.correo.contabilidad)) {
        return { ok: false, mensaje: 'No se guardó: revisa el correo de contabilidad' }
    }
    if (actual && leida && contarCambiosNotificaciones(actual, base.value)) {
        conflicto.value = false
        const resultado = await useNotificaciones().guardar(empresaId.value, cuerpoNotificaciones(actual, leida.version, empresaId.value !== null))
        if (!resultado.ok) {
            conflicto.value = resultado.problema.status === 409
            return { ok: false, mensaje: mensajeIsla(resultado.problema) }
        }
        aplicarConfig(resultado.data)
    }
    for (const plantilla of cambiosActivas.value) {
        const resultado = await usePlantillasNotificacion().editar(plantilla.id, { version: plantilla.version, activa: activas.value[plantilla.id] })
        if (!resultado.ok) {
            return { ok: false, mensaje: mensajeIsla(resultado.problema) }
        }
        plantillas.value = plantillas.value.map(p => (p.id === resultado.data.id ? resultado.data : p))
        const { [plantilla.id]: _hecho, ...resto } = activas.value
        activas.value = resto
    }
    return { ok: true, texto: 'Guardado · el envío usa los cambios desde ya' }
}

function descartar() {
    form.value = base.value ? structuredClone(toRaw(base.value)) : null
    activas.value = {}
}

useCambiosIsla({
    cantidad: () => (form.value ? contarCambiosNotificaciones(form.value, base.value) : 0) + cambiosActivas.value.length,
    guardar,
    descartar,
    vigilar: () => [form.value, activas.value],
})

/** «Avisos a clientes por WhatsApp» y «Se envía» por tipo, sobre el formulario (`null` sin configuración). */
const whatsappActivo = computed<boolean | null>({
    get: () => form.value?.whatsapp.activo ?? null,
    set: (valor) => {
        if (form.value && valor !== null) {
            form.value.whatsapp.activo = valor
        }
    },
})
const avisosModelo = computed<Record<string, boolean> | null>({
    get: () => form.value?.avisos ?? null,
    set: (valor) => {
        if (form.value && valor) {
            form.value.avisos = { ...form.value.avisos, ...valor }
        }
    },
})

/* Canales */
interface EstadoCanal { etiqueta: string, color: 'success' | 'neutral' | 'warning', icono: string }

const canales = computed<{ id: Canal, titulo: string, detalle: string, icono: string, tono: string, estado: EstadoCanal | null }[]>(() => {
    const f = form.value
    const sinIris = problemaIris.value !== null && estadoErrorIris(problemaIris.value) === 'apagado'
    const encendido = (texto: string): EstadoCanal => ({ etiqueta: texto, color: 'success', icono: 'i-lucide-check' })
    const apagado = (texto: string, icono = 'i-lucide-ban'): EstadoCanal => ({ etiqueta: texto, color: 'neutral', icono })
    return [
        {
            id: 'whatsapp',
            titulo: 'WhatsApp por Iris',
            detalle: 'Plantillas aprobadas por Meta, en Iris',
            icono: 'i-lucide-message-circle',
            tono: 'tono-exito',
            estado: sinIris ? apagado('Sin Iris', 'i-lucide-plug') : f ? (f.whatsapp.activo ? encendido('Encendido') : apagado('Apagado')) : null,
        },
        {
            id: 'correo',
            titulo: 'Correo',
            detalle: f?.correo.remitente || 'Servidor SMTP',
            icono: 'i-lucide-mail',
            tono: 'tono-marca',
            estado: f ? (f.correo.activo && f.correo.host ? encendido('Encendido') : f.correo.host ? apagado('Apagado') : { etiqueta: 'Sin configurar', color: 'warning', icono: 'i-lucide-circle-dashed' }) : null,
        },
        {
            id: 'telegram',
            titulo: 'Telegram',
            detalle: f?.telegram.bot_nombre || 'Bot para avisos y alertas',
            icono: 'i-lucide-send',
            tono: 'tono-marca',
            estado: f ? (config.value?.telegram.token || f.secretos.token.accion === 'reemplazar' ? encendido('Configurado') : apagado('Sin configurar', 'i-lucide-circle-dashed')) : null,
        },
        {
            id: 'equipo',
            titulo: 'Alertas al equipo',
            detalle: 'RADIUS, routers y avisos fiscales',
            icono: 'i-lucide-triangle-alert',
            tono: 'tono-aviso',
            estado: f ? (f.telegram.alertas_activo || f.correo.contabilidad.trim() ? encendido('Encendidas') : apagado('Apagadas')) : null,
        },
    ]
})
const canalElegido = computed(() => canales.value.find(c => c.id === canal.value))

function alGuardarTextos(guardadas: PlantillaNotificacion[]) {
    plantillas.value = plantillas.value.map(p => guardadas.find(g => g.id === p.id) ?? p)
    const evento = eventos.value?.find(e => e.evento === guardadas[0]?.evento)?.nombre ?? guardadas[0]?.evento ?? ''
    toast.add({ title: 'Aviso guardado', description: `${evento} · ${guardadas.map(g => CANALES_AVISO[g.canal].etiqueta).join(', ')}`, color: 'success', icon: 'i-lucide-circle-check' })
}

function irATextos() {
    pestana.value = 'textos'
}
</script>

<template>
    <ConfiguracionMarco
        id="avisos"
        descripcion="Qué les avisa Argos a tus clientes y a tu equipo, por qué canal y con qué texto. WhatsApp sale por Iris."
        sin-tarjeta
    >
        <section
            class="surface-card flex min-w-0 flex-col overflow-hidden rounded-isla lg:min-h-0 lg:flex-1"
            data-prueba="tarjeta-avisos"
        >
            <!-- Cabecera: pestañas y «Configuración de»; solo lectura: el canal -->
            <div class="flex flex-wrap items-center gap-3 border-b border-default p-3 sm:px-4">
                <div
                    v-if="soloIris"
                    class="flex items-center gap-2"
                    data-prueba="cabecera-solo-lectura"
                >
                    <span class="pastilla-icono pastilla-tono tono-exito">
                        <UIcon
                            name="i-lucide-message-circle"
                            class="size-4"
                        />
                    </span>
                    <span class="text-base font-semibold text-highlighted">WhatsApp por Iris</span>
                    <UBadge
                        label="Solo lectura"
                        icon="i-lucide-eye"
                        color="neutral"
                        variant="subtle"
                    />
                </div>
                <template v-else>
                    <ULink
                        v-if="pestana === 'canales' && canalEnUrl"
                        class="inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-default lg:hidden"
                        data-prueba="volver-canales"
                        @click="elegirCanal(null)"
                    >
                        <UIcon
                            name="i-lucide-chevron-left"
                            class="size-4"
                        />
                        Canales · {{ canalElegido?.titulo }}
                    </ULink>
                    <div
                        class="min-w-0 max-w-full"
                        :class="pestana === 'canales' && canalEnUrl ? 'max-lg:hidden' : ''"
                    >
                        <Pestanas
                            v-model="pestana"
                            :items="itemsPestanas"
                            etiqueta="Avisos"
                            data-prueba="avisos-pestanas"
                        />
                    </div>
                    <span class="hidden flex-1 sm:block" />
                    <div
                        v-if="conAmbito"
                        class="flex w-full min-w-0 items-center gap-2 sm:w-auto"
                        :class="pestana === 'canales' && canalEnUrl ? 'max-lg:hidden' : ''"
                    >
                        <span class="shrink-0 text-sm text-muted lg:hidden 2xl:inline">Configuración de</span>
                        <USelect
                            v-model="ambito"
                            :items="itemsAmbito"
                            icon="i-lucide-globe"
                            aria-label="Configuración de"
                            class="w-full min-w-0 sm:w-60"
                            data-prueba="ambito-notificaciones"
                        />
                    </div>
                </template>
            </div>

            <!-- Configuración: origen, hereda, entorno, conflicto y error de lectura -->
            <div
                v-if="conAmbito && (problemaConfig || conflicto || config?.origen === 'entorno' || empresaId !== null)"
                class="flex flex-col gap-3 border-b border-default p-3 sm:px-4"
                :class="pestana === 'canales' && canalEnUrl && !problemaConfig && !conflicto ? 'max-lg:hidden' : ''"
            >
                <ProblemaAlerta
                    v-if="problemaConfig"
                    :problema="problemaConfig"
                    :reintentar="cargarConfig"
                    :reintentando="cargandoConfig"
                />
                <UAlert
                    v-if="conflicto"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-git-compare"
                    title="Alguien más cambió esta configuración"
                    description="Tus cambios no se guardaron. Recarga y vuelve a aplicarlos."
                    :actions="[{ label: 'Recargar', color: 'warning', variant: 'outline', onClick: cargarConfig }]"
                    data-prueba="conflicto-notificaciones"
                />
                <UAlert
                    v-if="config?.origen === 'entorno'"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-server"
                    title="Rigen las variables de entorno"
                    description="Nunca se guardó desde el panel: estos son los valores del servidor. Al guardar, el panel pasa a mandar."
                    orientation="horizontal"
                    :ui="{ root: 'py-2', description: 'text-xs' }"
                />
                <div
                    v-if="empresaId !== null && form && origen"
                    class="flex flex-wrap items-center justify-between gap-3"
                >
                    <USwitch
                        v-model="form.hereda"
                        color="success"
                        :disabled="!puedeConfigurar"
                        label="Usar la configuración global"
                        description="Apágalo para que esta empresa tenga su propio servidor de correo, su bot y sus avisos."
                        data-prueba="hereda"
                    />
                    <UBadge
                        :label="origen.etiqueta"
                        :icon="origen.icono"
                        :color="origen.color"
                        variant="subtle"
                        data-prueba="origen-notificaciones"
                    />
                </div>
            </div>

            <div class="flex min-w-0 flex-col lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                <!-- Canales -->
                <template v-if="pestana === 'canales'">
                    <template v-if="!soloIris">
                        <!-- Escritorio: los cuatro canales en fila -->
                        <div
                            class="hidden gap-2 border-b border-default p-3 sm:px-4 lg:grid lg:grid-cols-4"
                            role="radiogroup"
                            aria-label="Canal"
                            data-prueba="canales-notificaciones"
                        >
                            <UButton
                                v-for="item in canales"
                                :key="item.id"
                                color="neutral"
                                variant="outline"
                                role="radio"
                                :aria-checked="canal === item.id"
                                class="flex min-w-0 items-center gap-2.5 rounded-2xl p-2.5 text-start"
                                :class="canal === item.id ? 'bg-primary/5 ring-2 ring-primary' : ''"
                                :data-canal="item.id"
                                @click="elegirCanal(item.id)"
                            >
                                <span
                                    class="pastilla-icono pastilla-tono shrink-0"
                                    :class="item.tono"
                                >
                                    <UIcon
                                        :name="item.icono"
                                        class="size-4"
                                    />
                                </span>
                                <span class="flex min-w-0 flex-col items-start gap-1">
                                    <span class="truncate text-sm font-semibold text-highlighted">{{ item.titulo }}</span>
                                    <UBadge
                                        v-if="item.estado"
                                        :label="item.estado.etiqueta"
                                        :icon="item.estado.icono"
                                        :color="item.estado.color"
                                        variant="subtle"
                                        size="sm"
                                    />
                                    <USkeleton
                                        v-else-if="cargandoConfig"
                                        class="h-4 w-20"
                                    />
                                </span>
                            </UButton>
                        </div>
                        <!-- Teléfono: la lista de canales; tocar uno abre su pantalla -->
                        <div
                            v-if="!canalEnUrl"
                            class="flex flex-col gap-3 p-3 lg:hidden"
                            data-prueba="lista-canales"
                        >
                            <div class="flex flex-col divide-y divide-default overflow-hidden rounded-2xl border border-default">
                                <UButton
                                    v-for="item in canales"
                                    :key="item.id"
                                    color="neutral"
                                    variant="ghost"
                                    class="flex min-h-14 items-center gap-3 rounded-none p-3 text-start"
                                    :data-canal-movil="item.id"
                                    @click="elegirCanal(item.id)"
                                >
                                    <span
                                        class="pastilla-icono pastilla-tono shrink-0"
                                        :class="item.tono"
                                    >
                                        <UIcon
                                            :name="item.icono"
                                            class="size-5"
                                        />
                                    </span>
                                    <span class="flex min-w-0 flex-1 flex-col items-start gap-1">
                                        <span class="text-base font-semibold text-highlighted">{{ item.titulo }}</span>
                                        <UBadge
                                            v-if="item.estado"
                                            :label="item.estado.etiqueta"
                                            :icon="item.estado.icono"
                                            :color="item.estado.color"
                                            variant="subtle"
                                            size="sm"
                                        />
                                    </span>
                                    <UIcon
                                        name="i-lucide-chevron-right"
                                        class="size-5 text-dimmed"
                                    />
                                </UButton>
                            </div>
                        </div>
                    </template>

                    <div
                        class="flex min-w-0 flex-col"
                        :class="canalEnUrl || soloIris ? '' : 'max-lg:hidden'"
                        data-prueba="panel-canal"
                    >
                        <AvisosWhatsappIris
                            v-if="canal === 'whatsapp'"
                            v-model:activo="whatsappActivo"
                            v-model:activas="activas"
                            :datos="iris"
                            :problema="problemaIris"
                            :cargando="cargandoIris"
                            :plantillas-argos="plantillasWhatsapp"
                            :editable="!bloqueado"
                            :editable-avisos="puedeEditar"
                            :solo-lectura="soloIris"
                            @leer="leerIris"
                        />
                        <template v-else-if="form && config">
                            <AvisosCanalCorreo
                                v-if="canal === 'correo'"
                                v-model:form="form"
                                :config="config"
                                :empresa-id="empresaId"
                                :bloqueado="bloqueado"
                            />
                            <AvisosCanalTelegram
                                v-else-if="canal === 'telegram'"
                                v-model:form="form"
                                :config="config"
                                :empresa-id="empresaId"
                                :bloqueado="bloqueado"
                            />
                            <AvisosCanalEquipo
                                v-else
                                v-model:form="form"
                                :empresa-id="empresaId"
                                :bloqueado="bloqueado"
                                @textos="irATextos"
                            />
                        </template>
                        <div
                            v-else-if="cargandoConfig"
                            class="p-4"
                        >
                            <USkeleton class="h-48 w-full" />
                        </div>
                    </div>
                </template>

                <AvisosTextos
                    v-else-if="pestana === 'textos'"
                    v-model:avisos="avisosModelo"
                    :plantillas="plantillas"
                    :eventos="eventos"
                    :cargando="cargandoPlantillas"
                    :problema="problemaPlantillas"
                    :iris="iris"
                    :editable-tipos="!bloqueado"
                    @reintentar="cargarPlantillas"
                    @guardado="alGuardarTextos"
                    @whatsapp="elegirCanal('whatsapp')"
                />
                <AvisosRecordatorios
                    v-else-if="pestana === 'recordatorios'"
                    @textos="irATextos"
                />
                <AvisosEnvios
                    v-else
                    :eventos="eventos"
                />
            </div>

            <div
                v-if="pestana === 'canales'"
                class="flex items-center gap-2 border-t border-default px-4 py-3 text-xs text-muted"
            >
                <UIcon
                    name="i-lucide-info"
                    class="size-4 shrink-0"
                />
                Si el hecho nació en Iris (un pago por chat), Argos no avisa: lo hace Iris en la conversación.
            </div>
        </section>
    </ConfiguracionMarco>
</template>
