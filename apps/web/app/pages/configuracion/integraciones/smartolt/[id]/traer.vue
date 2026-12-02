<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { BreadcrumbItem } from '@nuxt/ui'

/**
 * «Traer configuración de SmartOLT» (v2 aprobada por el PM el 1 dic 2026; tableros
 * `PlanSmartoltImportar*`, `decisiones-pm.md`): asistente en página de 5 pasos (Comparar, Red,
 * Planes, Revisar y Resultado) que copia a Argos la configuración de una cuenta de SmartOLT (OLT,
 * puertos PON, VLAN, zonas y perfiles de velocidad ↔ planes). Escritorio: los pasos a la izquierda
 * con la lectura y «Nada se borra»; teléfono: un paso por pantalla con su barra de avance y la acción
 * fija abajo.
 *
 * - La lectura llama a SmartOLT solo a pedido (al entrar y con «Leer otra vez»).
 * - «Usar lo recomendado» va directo al resumen; lo que pide un dato tuyo (precio, router) se omite.
 * - «Guardar y salir»: un borrador por cuenta con `version` (409 si otra persona lo guardó).
 * - `?retomar=1` retoma el borrador; `?traida=<id>` abre el resultado de una traída.
 */
definePageMeta({ permiso: 'smartolt.traer_configuracion' })

const route = useRoute()
const router = useRouter()
const toast = useToast()
const { puede, enlace, destinoPermitido } = usePermisos()
const { empresas, empresaId, alcanceGlobal, nombre: nombreEmpresa } = useEmpresaActiva()
const api = useSmartoltTraida()

const instanciaId = computed(() => Number(route.params.id))
const instancia = shallowRef<InstanciaSmartOlt | null>(null)
const problemaInstancia = ref<Problem | null>(null)

useHead({ title: 'Traer configuración de SmartOLT · ArgosIsp' })

/* Lectura comparada. */
const config = shallowRef<ConfiguracionSmartOlt | null>(null)
const problemaLecturaActual = ref<Problem | null>(null)
const leyendo = ref(false)
const elecciones = ref<Elecciones>({})
const versionBorrador = ref(0)
const retomado = ref<{ guardadoEn: string, frase: string | null } | null>(null)

const paso = ref<PasoTraida>(1)
const recomendado = ref(false)
const pestanaRed = ref<'olt' | 'puerto_pon' | 'vlan' | 'zona'>('olt')
const traidaId = ref<number | null>(null)

/* Catálogos de Argos para «Ligar» y para el router de una VLAN. */
const oltsArgos = shallowRef<Olt[]>([])
const zonas = shallowRef<Zona[]>([])
const planes = shallowRef<Plan[]>([])
const routers = shallowRef<RouterNas[]>([])

async function cargarCatalogos() {
    const [o, z, p, r] = await Promise.all([
        puede('red_acceso.ver') ? leerTodas(cursor => useOlts().listar(cursor)) : null,
        puede('zonas.ver') ? useZonas().listar() : null,
        puede('planes.ver') ? leerTodas(cursor => usePlanes().listar({ limit: 200 }, cursor)) : null,
        puede('routers.ver') ? leerTodas(cursor => useRouters().listar({ activo: true, limit: 200 }, cursor)) : null,
    ])
    oltsArgos.value = o?.ok ? o.data.filas : []
    zonas.value = z?.ok ? z.data : []
    planes.value = p?.ok ? p.data.filas.filter(x => x.activo) : []
    routers.value = r?.ok ? r.data.filas : []
}

/**
 * Lee SmartOLT y arma las elecciones: con `retomar`, las del borrador donde sigan valiendo; si ya
 * había elecciones (leer otra vez), se conservan las mismas; si no, lo recomendado.
 */
async function leer(opciones: { retomar?: boolean } = {}) {
    leyendo.value = true
    const r = await api.leer(instanciaId.value)
    leyendo.value = false
    if (!r.ok) {
        problemaLecturaActual.value = r.problema
        if (!config.value) {
            paso.value = 1
        }
        else {
            toast.add({ title: problemaLectura(r.problema).titulo, description: problemaLectura(r.problema).texto, icon: 'i-lucide-circle-alert', color: 'error' })
        }
        return
    }
    problemaLecturaActual.value = null
    const anteriores = Object.values(elecciones.value) as unknown as Array<Record<string, unknown>>
    config.value = r.data
    versionBorrador.value = r.data.borrador?.version ?? 0
    if (opciones.retomar && r.data.borrador) {
        elecciones.value = combinarConBorrador(r.data, r.data.borrador.elecciones)
        retomado.value = { guardadoEn: r.data.borrador.guardado_en, frase: r.data.borrador.desde_lectura.frase }
        paso.value = 1
    }
    else if (anteriores.length) {
        elecciones.value = combinarConBorrador(r.data, anteriores)
    }
    else {
        elecciones.value = eleccionesRecomendadas(r.data)
    }
    simulacion.value = null
    problemaSimulacion.value = null
    if (paso.value === 4) {
        void simular()
    }
}

function elegir(clave: string, eleccion: ElementoTraer) {
    elecciones.value = { ...elecciones.value, [clave]: eleccion }
    simulacion.value = null
}

/* Empresa donde se crea lo nuevo (la activa por defecto; compartido solo con alcance global). */
const empresaDestino = ref<number | null>(empresaId.value)
const itemsEmpresas = computed(() => {
    const lista: Array<{ label: string, value: number | null }> = empresas.value.map(e => ({ label: e.nombre_comercial, value: e.id }))
    if (instancia.value?.compartida && alcanceGlobal.value) {
        lista.push({ label: 'Compartido (todas)', value: null })
    }
    return lista
})
const nombreDestino = computed(() => (empresaDestino.value === null ? 'todas las empresas' : nombreEmpresa(empresaDestino.value)))

function cuerpo(): CuerpoTraer | null {
    const c = config.value
    if (!c) {
        return null
    }
    const base: CuerpoTraer = { lectura_id: c.lectura_id, huella: c.huella, elementos: elementosParaTraer(c, elecciones.value) }
    if (empresaDestino.value !== empresaId.value) {
        base.empresa_id = empresaDestino.value
    }
    return base
}

/* Paso 4: la simulación de la API. */
const simulacion = shallowRef<SimulacionTraida | null>(null)
const problemaSimulacion = ref<Problem | null>(null)
const simulando = ref(false)

async function simular() {
    const datos = cuerpo()
    if (!datos) {
        return
    }
    simulando.value = true
    problemaSimulacion.value = null
    const r = await api.simular(instanciaId.value, datos)
    simulando.value = false
    if (r.ok) {
        simulacion.value = r.data
    }
    else {
        simulacion.value = null
        problemaSimulacion.value = r.problema
    }
}

function ir(destino: PasoTraida, pestana?: 'olt' | 'puerto_pon' | 'vlan' | 'zona') {
    if (pestana) {
        pestanaRed.value = pestana
    }
    paso.value = destino
    if (destino === 4) {
        void simular()
    }
    if (import.meta.client) {
        window.scrollTo({ top: 0 })
    }
}

function usarRecomendado() {
    if (config.value) {
        elecciones.value = eleccionesRecomendadas(config.value)
    }
    recomendado.value = true
    ir(4)
}

function unoPorUno() {
    recomendado.value = false
    ir(2)
}

function volverARecomendado() {
    if (!config.value) {
        return
    }
    const tipos = ['olt', 'puerto_pon', 'vlan', 'zona']
    const recomendadas = eleccionesRecomendadas(config.value)
    const siguen = Object.fromEntries(Object.entries(elecciones.value).filter(([clave]) => !tipos.includes(clave.split(':')[0]!)))
    const red = Object.fromEntries(Object.entries(recomendadas).filter(([clave]) => tipos.includes(clave.split(':')[0]!)))
    elecciones.value = { ...siguen, ...red }
    toast.add({ title: 'Red con lo recomendado', icon: 'i-lucide-zap', color: 'success' })
}

function dejarSinPlan(smartoltId: string) {
    elegir(claveDe('plan', smartoltId), { tipo: 'plan_nuevo', smartolt_id: smartoltId, accion: 'omitir' })
    void simular()
}

/* Traer (202) y resultado. */
const trayendo = ref(false)
let claveTraer = nuevaClaveIdempotencia()

async function traer() {
    const datos = cuerpo()
    if (!datos) {
        return
    }
    trayendo.value = true
    const r = await api.traer(instanciaId.value, datos, claveTraer)
    trayendo.value = false
    if (!r.ok) {
        problemaSimulacion.value = r.problema
        if (!esCambioDesdeLectura(r.problema)) {
            toast.add({ title: r.problema.title, description: r.problema.detail, icon: 'i-lucide-circle-alert', color: 'error' })
        }
        return
    }
    claveTraer = nuevaClaveIdempotencia()
    traidaId.value = r.data.traida_id
    paso.value = 5
    void router.replace({ query: { traida: String(r.data.traida_id) } })
}

function traerOtraVez() {
    traidaId.value = null
    recomendado.value = false
    elecciones.value = {}
    config.value = null
    paso.value = 1
    void router.replace({ query: {} })
    void leer()
}

/* Guardar y salir (borrador compartido de la cuenta, con `version`). */
const guardando = ref(false)
const conflictoBorrador = ref<Problem | null>(null)

async function guardarYSalir() {
    const c = config.value
    if (!c) {
        await navigateTo(destinoPermitido(`/configuracion/integraciones/smartolt/${instanciaId.value}`, '/configuracion'))
        return
    }
    guardando.value = true
    const r = await api.guardarBorrador(instanciaId.value, {
        version: versionBorrador.value,
        paso: borradorDePaso(paso.value),
        elecciones: Object.values(elecciones.value),
        lectura_id: c.lectura_id,
        huella: c.huella,
    })
    guardando.value = false
    if (!r.ok) {
        if (r.problema.status === 409) {
            conflictoBorrador.value = r.problema
            return
        }
        toast.add({ title: r.problema.title, description: r.problema.detail, icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    versionBorrador.value = r.data.version
    toast.add({ title: 'Traída guardada', description: 'La retomas desde la cuenta de SmartOLT.', icon: 'i-lucide-save', color: 'success' })
    await navigateTo(destinoPermitido(`/configuracion/integraciones/smartolt/${instanciaId.value}`, '/configuracion'))
}

async function abrirLaGuardada() {
    conflictoBorrador.value = null
    paso.value = 1
    await leer({ retomar: true })
}

/*
 * «Omitir siempre» (nivel 0 con «Deshacer»). La huella no cuenta los ocultos (A6, PR #370): la lectura y el
 * borrador siguen valiendo, así que el elemento pasa a «ocultos» aquí mismo, sin leer SmartOLT otra vez.
 */
const omitiendo = ref<string | null>(null)
/** Lo ocultado en esta lectura, para devolverlo sin leer otra vez si se arrepiente. */
const retirados = new Map<string, ElementoSmartOlt>()

async function omitirSiempre(e: ElementoSmartOlt) {
    const clave = claveDe(e.tipo, e.smartolt_id)
    omitiendo.value = clave
    const r = await api.omitirSiempre(instanciaId.value, e.tipo, e.smartolt_id, e.nombre)
    omitiendo.value = null
    if (!r.ok) {
        toast.add({ title: r.problema.title, description: r.problema.detail, icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    if (config.value) {
        retirados.set(clave, e)
        config.value = ocultarEnLectura(config.value, e, { tipo: e.tipo, smartolt_id: e.smartolt_id, nombre: e.nombre, omitido_por: null, omitido_en: new Date().toISOString() })
        const { [clave]: _quitada, ...resto } = elecciones.value
        elecciones.value = resto
        simulacion.value = null
    }
    toast.add({
        title: `${e.nombre}: omitido siempre`,
        description: 'No se vuelve a sugerir. Se puede deshacer en la cuenta: «Omitidos siempre».',
        icon: 'i-lucide-eye-off',
        color: 'success',
        actions: [{ label: 'Deshacer', color: 'neutral', variant: 'outline', onClick: () => void volverASugerir(e.tipo, e.smartolt_id) }],
    })
}

async function volverASugerir(tipo: OmitidoSmartOlt['tipo'], smartoltId: string) {
    const r = await api.volverASugerir(instanciaId.value, tipo, smartoltId)
    if (!r.ok) {
        toast.add({ title: r.problema.title, description: r.problema.detail, icon: 'i-lucide-circle-alert', color: 'error' })
        return
    }
    toast.add({ title: 'Vuelve a sugerirse', icon: 'i-lucide-eye', color: 'success' })
    devueltoALectura(tipo, smartoltId)
}

/**
 * Lo devuelto con «Volver a sugerir» (aviso o ventana de omitidos): si se ocultó en esta lectura, vuelve
 * aquí con su recomendado; uno omitido antes de leer no viene en la lectura (solo su nombre en
 * `ocultos`), así que para verlo hay que leer otra vez.
 */
function devueltoALectura(tipo: OmitidoSmartOlt['tipo'], smartoltId: string) {
    const clave = claveDe(tipo, smartoltId)
    const elemento = retirados.get(clave)
    if (!config.value) {
        return
    }
    if (!elemento) {
        void leer()
        return
    }
    retirados.delete(clave)
    config.value = devolverALectura(config.value, elemento)
    const eleccion = eleccionRecomendada(elemento)
    if (eleccion) {
        elecciones.value = { ...elecciones.value, [clave]: eleccion }
    }
    simulacion.value = null
}

const ocultosAbierto = ref(false)

/* Detalle de una categoría desde Comparar: su pestaña de Red o Planes. */
function detalle(tipo: TipoLectura) {
    recomendado.value = false
    if (tipo === 'plan') {
        ir(3)
    }
    else {
        ir(2, tipo)
    }
}

onMounted(async () => {
    const queryTraida = Number(route.query.traida)
    void cargarCatalogos()
    if (!puede('smartolt.ver')) {
        problemaInstancia.value = { type: 'about:blank', title: 'Sin permiso', status: 403, detail: 'Para traer la configuración también necesitas ver la cuenta de SmartOLT (permiso smartolt.ver).' }
        return
    }
    const r = await useSmartOlt().ver(instanciaId.value)
    instancia.value = r.ok ? r.data : null
    problemaInstancia.value = r.ok ? null : r.problema
    if (!r.ok) {
        return
    }
    if (Number.isInteger(queryTraida) && queryTraida > 0) {
        traidaId.value = queryTraida
        paso.value = 5
        return
    }
    await leer({ retomar: route.query.retomar === '1' })
})

const migas = computed<BreadcrumbItem[]>(() => [
    { label: 'Ajustes', to: RUTA_AJUSTES },
    { label: 'Integraciones', to: enlace('/configuracion/integraciones') },
    { label: 'SmartOLT', to: enlace(`/configuracion/integraciones/smartolt/${instanciaId.value}`) },
    { label: 'Traer configuración' },
])

const host = computed(() => (instancia.value ? hostDe(instancia.value.url) : ''))
const pasoActual = computed(() => PASOS_TRAIDA[paso.value - 1]!)

function atrasMovil() {
    if (paso.value > 1 && paso.value < 5) {
        ir((paso.value === 4 && recomendado.value ? 1 : paso.value - 1) as PasoTraida)
        return
    }
    void navigateTo(destinoPermitido(`/configuracion/integraciones/smartolt/${instanciaId.value}`, '/configuracion'))
}
</script>

<template>
    <PanelPagina
        id="smartolt-traer"
        titulo="Traer configuración de SmartOLT"
        encabezado-propio
        sin-migas
    >
        <!-- Escritorio: migas, título y «Guardar y salir». -->
        <UBreadcrumb
            :items="migas"
            class="hidden lg:flex"
            :ui="{ link: 'text-meta' }"
            data-prueba="migas"
        />
        <div class="hidden items-start justify-between gap-3 lg:flex">
            <div class="flex min-w-0 flex-col">
                <h1 class="text-2xl font-bold tracking-[-0.02em] text-highlighted">
                    Traer configuración de SmartOLT
                </h1>
                <p
                    v-if="instancia"
                    class="text-sm text-muted"
                >
                    Cuenta <b class="text-highlighted">{{ instancia.nombre }}</b> → empresa <b class="text-highlighted">{{ nombreDestino }}</b>
                </p>
            </div>
            <div class="flex items-center gap-2">
                <AyudaBoton
                    solo-icono
                    class="boton-flotante boton-circulo"
                />
                <UButton
                    v-if="paso < 5 && config"
                    label="Guardar y salir"
                    icon="i-lucide-save"
                    color="neutral"
                    variant="ghost"
                    :loading="guardando"
                    data-prueba="traer-guardar-salir"
                    @click="guardarYSalir"
                />
            </div>
        </div>

        <!-- Teléfono: un paso por pantalla, con su barra de avance. -->
        <div
            class="surface-card flex flex-col gap-2 rounded-isla p-3 lg:hidden"
            data-prueba="traer-movil-encabezado"
        >
            <div class="flex items-center gap-3">
                <UButton
                    icon="i-lucide-chevron-left"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    aria-label="Atrás"
                    @click="atrasMovil"
                />
                <div class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate text-lg font-bold text-highlighted">Traer de SmartOLT</span>
                    <span class="text-xs text-muted">Paso {{ paso }} de 5 · {{ pasoActual.titulo }}</span>
                </div>
                <UButton
                    v-if="paso < 4 && config"
                    icon="i-lucide-save"
                    color="neutral"
                    variant="ghost"
                    aria-label="Guardar y salir"
                    :loading="guardando"
                    @click="guardarYSalir"
                />
            </div>
            <div
                class="grid grid-cols-5 gap-1"
                role="progressbar"
                :aria-valuenow="paso"
                aria-valuemin="1"
                aria-valuemax="5"
                :aria-label="`Paso ${paso} de 5`"
            >
                <span
                    v-for="p in PASOS_TRAIDA"
                    :key="p.paso"
                    class="h-1 rounded-full"
                    :class="p.paso < paso ? 'bg-(--ax-success-punto)' : p.paso === paso ? 'bg-primary' : 'bg-(--ax-panel)'"
                />
            </div>
        </div>

        <ProblemaAlerta
            v-if="problemaInstancia"
            :problema="problemaInstancia"
            :reintentar="() => navigateTo(route.fullPath, { replace: true })"
        />

        <UAlert
            v-if="conflictoBorrador"
            color="warning"
            variant="subtle"
            icon="i-lucide-users"
            :title="conflictoBorrador.title"
            :description="`${conflictoBorrador.detail ?? 'Otra persona guardó esta traída mientras la tenías abierta.'} No se guardó lo tuyo.`"
            :actions="[{ label: 'Abrir la guardada', color: 'warning', variant: 'outline', onClick: () => void abrirLaGuardada() }]"
            close
            data-prueba="traer-conflicto-borrador"
            @update:open="conflictoBorrador = null"
        />

        <div
            v-if="instancia"
            class="grid min-w-0 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[17rem_minmax(0,1fr)]"
        >
            <SmartoltTraerPasos
                :cuenta="instancia.nombre"
                :host="host"
                :paso="paso"
                :recomendado="recomendado"
                :traida="paso === 5"
                :leido-en="config?.leido_en ?? null"
                :leido-por="config?.leido_por?.nombre ?? null"
                :llamadas="config?.llamadas ?? null"
                :leyendo="leyendo"
                :navegable="config !== null && problemaLecturaActual === null"
                @ir="p => (p === 2 || p === 3 ? (recomendado = false, ir(p)) : ir(p))"
                @leer="leer()"
            />

            <SmartoltTraerComparar
                v-if="paso === 1"
                v-model:empresa="empresaDestino"
                :config="config"
                :problema="problemaLecturaActual"
                :cargando="leyendo"
                :retomado="retomado"
                :empresas="itemsEmpresas"
                :instancia-id="instanciaId"
                @recomendado="usarRecomendado"
                @uno-por-uno="unoPorUno"
                @reintentar="leer({ retomar: route.query.retomar === '1' })"
                @detalle="detalle"
                @ocultos="ocultosAbierto = true"
            />
            <SmartoltTraerRed
                v-else-if="paso === 2 && config"
                v-model:pestana="pestanaRed"
                :config="config"
                :elecciones="elecciones"
                :olts="oltsArgos"
                :zonas="zonas"
                :routers="routers"
                :empresa="nombreDestino"
                :omitiendo="omitiendo"
                @elegir="elegir"
                @omitir-siempre="omitirSiempre"
                @recomendado="volverARecomendado"
                @atras="ir(1)"
                @siguiente="ir(3)"
            />
            <SmartoltTraerPlanes
                v-else-if="paso === 3 && config"
                :config="config"
                :elecciones="elecciones"
                :planes="planes"
                :omitiendo="omitiendo"
                @elegir="elegir"
                @omitir-siempre="omitirSiempre"
                @atras="ir(recomendado ? 4 : 2)"
                @siguiente="ir(4)"
            />
            <SmartoltTraerRevisar
                v-else-if="paso === 4 && config"
                :simulacion="simulacion"
                :problema="problemaSimulacion"
                :cargando="simulando"
                :trayendo="trayendo"
                :recomendado="recomendado"
                :leido-en="config.leido_en"
                :routers="routers"
                :puede-traer="puede('smartolt.traer_configuracion')"
                @traer="traer"
                @ir="ir"
                @leer="leer()"
                @simular="simular"
                @dejar-sin-plan="dejarSinPlan"
                @guardar="guardarYSalir"
            />
            <SmartoltTraerResultado
                v-else-if="paso === 5 && traidaId"
                :key="traidaId"
                :traida-id="traidaId"
                :instancia-id="instanciaId"
                :empresa="nombreDestino"
                :onus="config?.onus.total ?? null"
                @otra-vez="traerOtraVez"
            />
        </div>
        <USkeleton
            v-else-if="!problemaInstancia"
            class="h-96 w-full"
        />

        <SmartoltOmitidosModal
            v-if="instancia"
            v-model:open="ocultosAbierto"
            :instancia-id="instanciaId"
            @cambio="devueltoALectura"
        />
    </PanelPagina>
</template>
