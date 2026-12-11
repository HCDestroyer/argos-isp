<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Ajustes › Importar desde otro sistema (tableros `Pend1203ImportarConexion`, `ImportarRevisar`,
 * `ImportarProgreso`, `ImportarResultado` y `ImportarMovil`, aprobados por el PM el 3 dic 2026;
 * `contratos/importar-otros.md`). Cinco pasos (respuesta 1): Origen y Conexión en una sola tarjeta,
 * Vista previa en seco, Importar (avance en la isla) y Resultado.
 *
 * API de A6: conexión de WispHub (guardar y «Probar»), subir el volcado o el CSV de saldos, correr la
 * vista previa en seco y la importación (202; la corrida avanza en el servidor y la isla lleva su
 * fase y su avance a cualquier pantalla) y las corridas con su resultado. Un error de la API se ve
 * con «Reintentar», nunca cifras inventadas. Todos sus permisos son solo del admin: la pantalla sigue
 * siendo del rol `admin` (`soloRol` en el menú).
 */
definePageMeta({
    middleware: [
        () => {
            const usuario = useUsuarioActual()
            if (!usuario.value?.roles?.includes('admin')) {
                return navigateTo({ path: '/sin-permiso', query: { permiso: 'rol admin', ruta: '/configuracion/importar' } }, { replace: true })
            }
        },
    ],
})

useHead({ title: 'Importar desde otro sistema · ArgosIsp' })

const { puede } = usePermisos()
const { empresas, empresaId } = useEmpresaActiva()
const nombreEmpresa = computed(() => empresas.value.find(e => e.id === empresaId.value)?.nombre_comercial ?? 'la empresa activa')

type Origen = 'mikrowisp' | 'smartisp' | 'wisphub'
const ORIGENES: { value: Origen, label: string, description: string, icon: string }[] = [
    { value: 'mikrowisp', label: 'Mikrowisp', description: 'Volcado de la base (.sql). Trae claves PPPoE, pagos y promesas.', icon: 'i-lucide-database' },
    { value: 'smartisp', label: 'SmartISP', description: 'Volcado de la base (.sql). Las claves PPPoE vienen cifradas: se toman del router.', icon: 'i-lucide-database' },
    { value: 'wisphub', label: 'WispHub', description: 'Por su API, con una clave. Sin pagos sueltos, promesas ni redes.', icon: 'i-lucide-cloud' },
]
const PASOS = [
    { paso: 1, titulo: 'Origen', detalle: 'De qué sistema vienes' },
    { paso: 2, titulo: 'Conexión', detalle: 'Archivo o clave de API' },
    { paso: 3, titulo: 'Vista previa', detalle: 'En seco: no se guarda nada' },
    { paso: 4, titulo: 'Importar', detalle: 'Todo o nada' },
    { paso: 5, titulo: 'Resultado', detalle: 'Claves PPPoE y lo que falta' },
] as const

const AYUDA_WISPHUB = 'Cree en WispHub un usuario de personal solo para Argos con los permisos «Lista de Clientes», «Lista de Facturas», «Formas de Pagos Facturas», «Planes de Internet» y «Agregar Registros» (WispHub lo exige para leer el detalle de los planes), y genere con él la clave de API («Generar Mi APIKey» en la Lista de Personal). WispHub permite una sola clave por empresa y la muestra una sola vez. Argos solo lee: nunca escribe en WispHub.'

const origen = ref<Origen>('wisphub')
/** Paso que se ve: 1 y 2 juntos en escritorio; en el teléfono, un paso por pantalla. */
const paso = ref<1 | 2 | 3>(1)
const pasoVisible = computed<number>(() => pasoCorrida.value ?? (esEscritorio() ? 2 : paso.value))

/* WispHub: la conexión guardada (la clave nunca vuelve). */
const conexion = shallowRef<ConexionOrigen | null>(null)
const problemaConexion = ref<Problem | null>(null)
const cargandoConexion = ref(false)
const url = ref('https://api.wisphub.net')
const clave = ref('')
const cambiarClave = ref(false)
const probando = ref(false)
const prueba = shallowRef<PruebaConexionOrigen | null>(null)
const problemaPrueba = ref<Problem | null>(null)

async function cargarConexion() {
    if (!puede('importacion.ver_conexiones')) {
        return
    }
    cargandoConexion.value = true
    const r = await useImportacion().conexiones()
    cargandoConexion.value = false
    problemaConexion.value = r.ok ? null : r.problema
    conexion.value = r.ok ? r.data.data.find(c => c.sistema === 'wisphub') ?? null : null
    if (conexion.value) {
        url.value = conexion.value.url
    }
}
onMounted(cargarConexion)

const claveGuardada = computed(() => Boolean(conexion.value?.tiene_clave) && !cambiarClave.value)

/** «Probar»: guarda antes la URL o la clave nuevas (la prueba usa la conexión guardada). */
async function probar() {
    probando.value = true
    problemaPrueba.value = null
    prueba.value = null
    if (!conexion.value || url.value.trim() !== conexion.value.url || clave.value) {
        if (!puede('importacion.guardar_conexion')) {
            probando.value = false
            return
        }
        const g = await useImportacion().guardarConexion('wisphub', {
            url: url.value.trim() || null,
            ...(clave.value ? { api_key: clave.value } : {}),
            ...(conexion.value ? { version: conexion.value.version } : {}),
        })
        if (!g.ok) {
            probando.value = false
            problemaPrueba.value = g.problema
            return
        }
        conexion.value = g.data
        clave.value = ''
        cambiarClave.value = false
    }
    const r = await useImportacion().probarConexion('wisphub')
    probando.value = false
    if (!r.ok) {
        problemaPrueba.value = r.problema
        return
    }
    prueba.value = r.data
    conexion.value = r.data.conexion
}

/** El resultado que se ve: el de esta prueba o el último guardado en la conexión. */
const resultado = computed<{ ok: boolean, codigo: string | null, error: string | null, servicios: number | null, latencia: number | null, en: string | null } | null>(() => {
    if (prueba.value) {
        return { ok: prueba.value.ok, codigo: prueba.value.codigo, error: prueba.value.error, servicios: prueba.value.servicios, latencia: prueba.value.latencia_ms, en: prueba.value.conexion.probado_en }
    }
    const c = conexion.value
    if (!c || c.prueba_ok === null) {
        return null
    }
    return { ok: c.prueba_ok, codigo: null, error: c.prueba_error, servicios: c.prueba_servicios, latencia: c.prueba_latencia_ms, en: c.probado_en }
})
const chipPrueba = computed(() => {
    const r = resultado.value
    if (!r) {
        return null
    }
    if (r.ok) {
        return { label: 'Conectado', color: 'success' as const, icon: 'i-lucide-check' }
    }
    if (r.codigo === 'wisphub_clave_invalida') {
        return { label: 'Clave no válida', color: 'error' as const, icon: 'i-lucide-x' }
    }
    if (r.codigo === 'wisphub_permiso') {
        return { label: 'Falta un permiso', color: 'warning' as const, icon: 'i-lucide-lock' }
    }
    return { label: 'No conectó', color: 'error' as const, icon: 'i-lucide-x' }
})
const textoPrueba = computed(() => {
    const r = resultado.value
    if (!r) {
        return 'Prueba la conexión antes de seguir: lee 1 servicio de WispHub.'
    }
    if (r.ok) {
        const tiempo = r.latencia !== null ? ` en ${(r.latencia / 1000).toLocaleString('es-GT', { maximumFractionDigits: 1 })} s` : ''
        return `Conectado: ${r.servicios !== null ? `${formatearEntero(r.servicios)} servicios` : 'WispHub respondió'}${tiempo}${r.en ? ` · ${formatearFechaHora(r.en)}` : ''}`
    }
    return r.error ?? 'WispHub no respondió.'
})

/* Qué traer. */
const desde = ref('')
const redes = ref<'argos' | 'inferir'>('argos')
const archivoVolcado = ref<File | null>(null)
const archivoSaldos = ref<File | null>(null)
const volcado = shallowRef<ArchivoImportacion | null>(null)
const saldos = shallowRef<ArchivoImportacion | null>(null)
const problemaArchivo = ref<Problem | null>(null)
const subiendo = ref(false)

/** Sube el archivo elegido al almacenamiento compartido (`importacion.subir_archivo`). */
async function subir(tipo: ArchivoImportacion['tipo']) {
    const archivo = tipo === 'volcado' ? archivoVolcado.value : archivoSaldos.value
    problemaArchivo.value = null
    if (tipo === 'volcado') {
        volcado.value = null
    }
    else {
        saldos.value = null
    }
    if (!archivo || !puede('importacion.subir_archivo')) {
        return
    }
    subiendo.value = true
    const r = await useImportacion().subirArchivo(tipo, archivo)
    subiendo.value = false
    if (!r.ok) {
        problemaArchivo.value = r.problema
        return
    }
    if (tipo === 'volcado') {
        volcado.value = r.data
    }
    else {
        saldos.value = r.data
    }
}
watch(archivoVolcado, () => void subir('volcado'))
watch(archivoSaldos, () => void subir('saldos_a_favor'))

function descargarPlantillaSaldos() {
    descargarCsv('saldos-a-favor.csv', [['id_servicio', 'saldo_a_favor'], ['1234', '50.00']])
}

const listoParaVista = computed(() => (origen.value === 'wisphub' ? resultado.value?.ok === true && !subiendo.value : volcado.value !== null))

/* Corridas: vista previa en seco (3), importar (4) y resultado (5). */
const corrida = shallowRef<CorridaImportacion | null>(null)
const problemaCorrida = ref<Problem | null>(null)
const corriendo = ref(false)
const aceptarClaves = ref(false)
let temporizador: ReturnType<typeof setTimeout> | null = null

function pedido(enSeco: boolean): PedidoCorrida {
    return {
        origen: origen.value,
        en_seco: enSeco,
        desde: origen.value === 'wisphub' && desde.value ? desde.value : null,
        inferir_redes: origen.value === 'wisphub' && redes.value === 'inferir' ? 24 : null,
        aceptar_claves_nuevas: !enSeco && aceptarClaves.value,
        volcado_id: origen.value === 'wisphub' ? null : volcado.value?.id ?? null,
        saldos_a_favor_id: origen.value === 'wisphub' ? saldos.value?.id ?? null : null,
    }
}

/** Lee la corrida hasta que termina (la de la isla sigue aparte, en cualquier pantalla). */
function seguir(id: number) {
    if (temporizador) {
        clearTimeout(temporizador)
    }
    temporizador = setTimeout(async () => {
        const r = await useImportacion().corrida(id)
        if (r.ok) {
            corrida.value = r.data
            problemaCorrida.value = null
            if (enCurso(r.data)) {
                seguir(id)
            }
        }
        else {
            problemaCorrida.value = r.problema
        }
    }, 2000)
}
onBeforeUnmount(() => {
    if (temporizador) {
        clearTimeout(temporizador)
    }
})

async function correr(enSeco: boolean) {
    if (!puede('importacion.correr') || !puede('importacion.ver_corridas')) {
        return
    }
    corriendo.value = true
    problemaCorrida.value = null
    const r = await useImportacion().correr(pedido(enSeco), nuevaClaveIdempotencia())
    corriendo.value = false
    if (!r.ok) {
        problemaCorrida.value = r.problema
        if (enSeco) {
            paso.value = 3
            corrida.value = null
        }
        return
    }
    const leida = await useImportacion().corrida(r.data.id)
    if (!leida.ok) {
        problemaCorrida.value = leida.problema
        return
    }
    corrida.value = leida.data
    void navigateTo({ query: { corrida: String(r.data.id) } }, { replace: true })
    if (!enSeco) {
        seguirImportacionIsla(leida.data)
    }
    if (enCurso(leida.data)) {
        seguir(r.data.id)
    }
}

async function verVistaPrevia() {
    paso.value = 3
    await correr(true)
}

/** La isla sigue la importación real en cualquier pantalla («Servicios 412 de 1,318»). */
function seguirImportacionIsla(inicial: CorridaImportacion) {
    seguirProcesoIsla<CorridaImportacion>({
        texto: `${textoIslaImportar(inicial)} ·`,
        leer: () => useImportacion().corrida(inicial.id),
        avance: c => ({ hechos: c.fase_hechos ?? 0, total: c.fase_total ?? 0, terminado: !enCurso(c) }),
        resultado: c => (c.estado === 'terminada'
            ? `Listo · ${formatearEntero(c.resultado ? serviciosQueEntran(c.resultado) : 0)} servicios importados · ${formatearEntero(c.resultado?.claves_nuevas.length ?? 0)} claves nuevas`
            : `Se detuvo: ${c.error?.mensaje ?? 'no se pudo terminar'} · nada se guardó`),
        ver: { etiqueta: 'Ver resultado', to: `/configuracion/importar?corrida=${inicial.id}` },
        alTerminar: (c) => {
            if (corrida.value?.id === c.id) {
                corrida.value = c
            }
        },
    })
}

/* Confirmación de nivel 1 antes de importar. */
const confirmarAbierto = ref(false)
const resumenConfirmar = computed<ResumenConfirmacion[]>(() => {
    const r = corrida.value?.resultado
    if (!r) {
        return []
    }
    return [
        { etiqueta: 'Clientes', valor: formatearEntero(r.resumen.clientes.creados + r.resumen.clientes.existentes) },
        { etiqueta: 'Pendiente de cobro', valor: formatearQuetzales(r.dinero.argosisp.pendiente) },
        { etiqueta: 'Saldos a favor', valor: `${formatearEntero(r.resumen.saldos.creados)} · ${formatearQuetzales(r.dinero.argosisp.saldos_iniciales)}` },
        ...(r.sin_clave ? [{ etiqueta: 'Claves PPPoE nuevas', valor: `${formatearEntero(r.sin_clave)} (lo aceptaste)` }] : []),
        { etiqueta: 'Empresa', valor: nombreEmpresa.value },
    ]
})
async function importar(): Promise<Resultado<null>> {
    await correr(false)
    return problemaCorrida.value ? { ok: false, problema: problemaCorrida.value } : { ok: true, data: null }
}

/* Llegar con `?corrida=` (desde la isla o «Corridas anteriores»). */
const route = useRoute()
async function abrirCorrida(id: number) {
    if (!puede('importacion.ver_corridas')) {
        return
    }
    corriendo.value = true
    const r = await useImportacion().corrida(id)
    corriendo.value = false
    if (!r.ok) {
        problemaCorrida.value = r.problema
        paso.value = 3
        return
    }
    corrida.value = r.data
    if (r.data.origen !== 'csv') {
        origen.value = r.data.origen
    }
    if (enCurso(r.data)) {
        seguir(id)
    }
}
watch(() => route.query.corrida, (valor) => {
    const id = Number(valor)
    if (id && corrida.value?.id !== id) {
        void abrirCorrida(id)
    }
}, { immediate: true })

/* Paso que se ve según la corrida. */
const pasoCorrida = computed<3 | 4 | 5 | null>(() => {
    const c = corrida.value
    if (!c) {
        return paso.value === 3 ? 3 : null
    }
    if (c.en_seco) {
        return 3
    }
    return c.estado === 'terminada' ? 5 : 4
})

function volverAConexion() {
    corrida.value = null
    problemaCorrida.value = null
    aceptarClaves.value = false
    paso.value = 2
    void navigateTo({ query: {} }, { replace: true })
}

/* Corridas anteriores. */
const corridasAbierto = ref(false)
const lista = shallowRef<CorridaImportacion[]>([])
const problemaCorridas = ref<Problem | null>(null)
const leyendoCorridas = ref(false)
async function cargarCorridas() {
    leyendoCorridas.value = true
    const r = await useImportacion().corridas()
    leyendoCorridas.value = false
    lista.value = r.ok ? r.data.data : []
    problemaCorridas.value = r.ok ? null : r.problema
}
watch(corridasAbierto, (v) => {
    if (v) {
        void cargarCorridas()
    }
})

function estadoPaso(n: number): 'hecho' | 'actual' | 'pendiente' {
    const actual = pasoVisible.value
    if (n === actual || (actual === 2 && n === 1)) {
        return 'actual'
    }
    return n < actual ? 'hecho' : 'pendiente'
}
</script>

<template>
    <ConfiguracionMarco
        id="configuracion-importar"
        titulo="Importar desde otro sistema"
        :descripcion="`Trae clientes, servicios, planes, facturas y pagos a ${nombreEmpresa}. Antes de guardar ves la vista previa.`"
        sin-tarjeta
    >
        <template #acciones>
            <UButton
                v-if="puede('importacion.ver_corridas')"
                label="Corridas anteriores"
                icon="i-lucide-history"
                color="neutral"
                variant="ghost"
                data-prueba="corridas-importacion"
                @click="corridasAbierto = true"
            />
        </template>

        <!-- Teléfono: barra de avance de los 5 pasos (tablero ImportarMovil). -->
        <div
            class="flex gap-1 lg:hidden"
            aria-hidden="true"
        >
            <span
                v-for="p in PASOS"
                :key="p.paso"
                class="h-1.5 flex-1 rounded-full"
                :class="p.paso < pasoVisible ? 'bg-success' : p.paso === pasoVisible ? 'bg-primary' : 'bg-(--ax-panel)'"
            />
        </div>

        <div class="grid min-w-0 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[17rem_minmax(0,1fr)]">
            <!-- Pasos y «Antes de importar». -->
            <aside
                class="surface-card hidden min-h-0 flex-col gap-3 rounded-isla p-3 lg:flex"
                aria-label="Pasos de la importación"
                data-prueba="pasos-importacion"
            >
                <ol class="flex flex-col gap-1">
                    <li
                        v-for="p in PASOS"
                        :key="p.paso"
                        class="flex items-center gap-3 rounded-xl px-2.5 py-2"
                        :class="estadoPaso(p.paso) === 'actual' ? 'bg-primary/8' : ''"
                        :aria-current="estadoPaso(p.paso) === 'actual' ? 'step' : undefined"
                        :data-estado="estadoPaso(p.paso)"
                    >
                        <span
                            class="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                            :class="{
                                'bg-primary text-inverted': estadoPaso(p.paso) === 'actual',
                                'bg-(--ax-success-fondo) text-success': estadoPaso(p.paso) === 'hecho',
                                'bg-(--ax-panel) text-muted': estadoPaso(p.paso) === 'pendiente',
                            }"
                        >
                            <UIcon
                                v-if="estadoPaso(p.paso) === 'hecho'"
                                name="i-lucide-check"
                                class="size-3.5"
                            />
                            <template v-else>{{ p.paso }}</template>
                        </span>
                        <span class="flex min-w-0 flex-col">
                            <span class="font-semibold text-highlighted">{{ p.titulo }}</span>
                            <span class="truncate text-xs text-muted">{{ p.detalle }}</span>
                        </span>
                    </li>
                </ol>
                <div class="flex flex-col gap-1.5 rounded-xl bg-(--ax-panel) p-3">
                    <span class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">Antes de importar</span>
                    <p class="text-sm">
                        Agrega tus <b>routers</b> a Argos (túnel WireGuard y API REST con permiso <span class="font-mono text-xs">sensitive</span>): así cada clave PPPoE se toma del router y nadie se desconecta.
                    </p>
                    <UButton
                        v-if="puede('routers.ver')"
                        label="Ir a Routers"
                        variant="link"
                        size="sm"
                        class="self-start p-0"
                        to="/routers"
                    />
                </div>
                <p class="mt-auto flex gap-1.5 px-1.5 text-xs text-muted">
                    <UIcon
                        name="i-lucide-shield-check"
                        class="size-4 shrink-0"
                    />
                    Argos solo lee el sistema anterior y los routers. Nunca escribe en ellos.
                </p>
            </aside>

            <!-- 1 · Origen y 2 · Conexión. -->
            <section
                v-if="pasoVisible <= 2"
                class="surface-card flex min-w-0 flex-col overflow-hidden rounded-isla lg:min-h-0"
                data-prueba="importar-conexion"
            >
                <header class="flex items-start gap-3 border-b border-(--ax-borde) p-4">
                    <div class="flex min-w-0 flex-1 flex-col">
                        <h2 class="text-base font-bold text-highlighted">
                            {{ pasoVisible === 1 ? 'Origen' : 'Origen y conexión' }}
                        </h2>
                        <p class="text-meta text-muted">
                            Todavía no se guarda nada en {{ nombreEmpresa }}
                        </p>
                    </div>
                </header>

                <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-5">
                    <section
                        class="flex flex-col gap-3"
                        :class="pasoVisible === 2 ? 'hidden lg:flex' : ''"
                    >
                        <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                            1 · Origen
                        </h3>
                        <URadioGroup
                            v-model="origen"
                            :items="ORIGENES"
                            variant="card"
                            :ui="{ fieldset: 'grid grid-cols-1 gap-2.5 sm:grid-cols-3', label: 'font-semibold' }"
                            data-prueba="importar-origen"
                        />
                        <p class="text-sm text-muted lg:hidden">
                            Antes de importar, agrega tus routers a Argos: así cada clave PPPoE se toma del router.
                        </p>
                    </section>

                    <section
                        v-if="pasoVisible === 2"
                        class="flex flex-col gap-4 border-(--ax-borde) lg:border-t lg:pt-5"
                    >
                        <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                            2 · Conexión
                        </h3>

                        <!-- WispHub: URL, clave guardada y «Probar». -->
                        <template v-if="origen === 'wisphub'">
                            <ProblemaAlerta
                                v-if="problemaConexion"
                                :problema="problemaConexion"
                                :reintentar="cargarConexion"
                                :reintentando="cargandoConexion"
                            />
                            <div class="grid gap-4 sm:grid-cols-2">
                                <UFormField
                                    label="URL de la API"
                                    required
                                    help="Cambia solo si WispHub te dio otra."
                                >
                                    <UInput
                                        v-model="url"
                                        icon="i-lucide-cloud"
                                        class="w-full"
                                        :disabled="!puede('importacion.guardar_conexion')"
                                        data-prueba="wisphub-url"
                                    />
                                </UFormField>
                                <UFormField
                                    label="Clave de API"
                                    required
                                >
                                    <UInput
                                        v-if="claveGuardada"
                                        model-value="Guardada · no se vuelve a mostrar"
                                        icon="i-lucide-lock"
                                        disabled
                                        class="w-full"
                                        :ui="{ trailing: 'pe-1' }"
                                    >
                                        <template #trailing>
                                            <UButton
                                                v-if="puede('importacion.guardar_conexion')"
                                                label="Cambiar"
                                                variant="link"
                                                size="sm"
                                                @click="cambiarClave = true"
                                            />
                                        </template>
                                    </UInput>
                                    <UInput
                                        v-else
                                        v-model="clave"
                                        type="password"
                                        icon="i-lucide-lock"
                                        placeholder="Pega la clave de WispHub"
                                        autocomplete="off"
                                        class="w-full"
                                        :disabled="!puede('importacion.guardar_conexion')"
                                        data-prueba="wisphub-clave"
                                    />
                                </UFormField>
                            </div>
                            <UAlert
                                color="info"
                                variant="subtle"
                                icon="i-lucide-info"
                                title="Cómo sacar la clave."
                                :description="AYUDA_WISPHUB"
                            />
                            <div class="flex flex-wrap items-center gap-3">
                                <UButton
                                    v-if="puede('importacion.probar_conexion')"
                                    label="Probar"
                                    icon="i-lucide-zap"
                                    color="neutral"
                                    variant="outline"
                                    :loading="probando"
                                    :disabled="!claveGuardada && !clave && !conexion?.tiene_clave"
                                    data-prueba="wisphub-probar"
                                    @click="probar"
                                />
                                <UBadge
                                    v-if="chipPrueba"
                                    :label="chipPrueba.label"
                                    :icon="chipPrueba.icon"
                                    :color="chipPrueba.color"
                                    variant="soft"
                                    data-prueba="wisphub-prueba"
                                />
                                <span class="text-sm text-muted">{{ textoPrueba }}</span>
                            </div>
                            <ProblemaAlerta
                                v-if="problemaPrueba"
                                :problema="problemaPrueba"
                                :reintentar="probar"
                                :reintentando="probando"
                            />

                            <div class="grid gap-4 border-t border-(--ax-borde) pt-4 sm:grid-cols-2">
                                <UFormField
                                    label="Traer facturas desde"
                                    help="De fábrica (vacío): la instalación más antigua. Se leen por meses."
                                >
                                    <UInput
                                        v-model="desde"
                                        type="date"
                                        icon="i-lucide-calendar"
                                        class="w-full"
                                        data-prueba="wisphub-desde"
                                    />
                                </UFormField>
                                <UFormField>
                                    <template #label>
                                        Saldos a favor <span class="font-normal text-muted">· opcional</span>
                                    </template>
                                    <UFileUpload
                                        v-model="archivoSaldos"
                                        accept=".csv"
                                        icon="i-lucide-file-spreadsheet"
                                        label="Sube el CSV de saldos a favor"
                                        description="id_servicio y saldo_a_favor"
                                        layout="list"
                                        class="w-full"
                                        data-prueba="wisphub-saldos"
                                    />
                                    <template #help>
                                        WispHub no los distingue: súbelos tú. Nunca se adivinan.
                                        <UButton
                                            label="Descargar plantilla"
                                            variant="link"
                                            size="xs"
                                            class="p-0"
                                            @click="descargarPlantillaSaldos"
                                        />
                                    </template>
                                </UFormField>
                            </div>

                            <div class="flex flex-col gap-2 border-t border-(--ax-borde) pt-4">
                                <span class="text-sm font-semibold text-highlighted">Redes IPv4 de los routers</span>
                                <URadioGroup
                                    v-model="redes"
                                    variant="card"
                                    :items="[
                                        { value: 'argos', label: 'Usar las redes que ya tiene cada router en Argos', description: 'Recomendado. WispHub no publica las redes.' },
                                        { value: 'inferir', label: 'Inferir redes /24 de las IP de los servicios', description: 'Cada red inferida sale como aviso en la vista previa.' },
                                    ]"
                                    :ui="{ fieldset: 'grid grid-cols-1 gap-2.5 sm:grid-cols-2', label: 'font-semibold' }"
                                    data-prueba="wisphub-redes"
                                />
                                <p class="flex items-center gap-1.5 text-sm text-muted">
                                    <UIcon
                                        name="i-lucide-info"
                                        class="size-4 shrink-0"
                                    />
                                    No disponible en WispHub: pagos sueltos (entra uno por factura cobrada), promesas y redes.
                                </p>
                            </div>
                        </template>

                        <!-- Mikrowisp y SmartISP: el volcado de la base. -->
                        <template v-else>
                            <UFileUpload
                                v-model="archivoVolcado"
                                accept=".sql,.gz"
                                icon="i-lucide-upload"
                                :label="`Sube el volcado de ${origen === 'mikrowisp' ? 'Mikrowisp' : 'SmartISP'} (.sql o .sql.gz)`"
                                description="Hasta 2 GB. Se guarda en el almacenamiento compartido, nunca en un servidor."
                                layout="list"
                                class="w-full"
                                data-prueba="importar-volcado"
                            />
                            <UAlert
                                v-if="origen === 'mikrowisp'"
                                color="success"
                                variant="subtle"
                                icon="i-lucide-key-round"
                                title="Las claves PPPoE vienen en el volcado."
                                description="Igual se comparan con el router si ya está agregado."
                            />
                            <UAlert
                                v-else
                                color="info"
                                variant="subtle"
                                icon="i-lucide-key-round"
                                title="Las claves PPPoE de SmartISP vienen cifradas."
                                description="Se toman del /ppp secret de cada router ya agregado. La API de SmartISP no lista clientes: por eso se usa el volcado."
                            />
                        </template>

                        <ProblemaAlerta
                            v-if="problemaArchivo"
                            :problema="problemaArchivo"
                            :reintentar="() => void subir(origen === 'wisphub' ? 'saldos_a_favor' : 'volcado')"
                            :reintentando="subiendo"
                            data-prueba="importar-archivo-error"
                        />
                    </section>
                </div>

                <footer class="flex flex-wrap items-center gap-3 border-t border-(--ax-borde) p-4">
                    <span class="hidden flex-1 text-sm text-muted sm:block">La vista previa corre la importación completa y la deshace al final: ves todo y no queda nada.</span>
                    <UButton
                        v-if="pasoVisible === 2"
                        icon="i-lucide-chevron-left"
                        color="neutral"
                        variant="outline"
                        class="lg:hidden"
                        aria-label="Atrás"
                        @click="paso = 1"
                    />
                    <UButton
                        v-if="pasoVisible === 1"
                        label="Seguir"
                        trailing-icon="i-lucide-chevron-right"
                        class="glow-brand flex-1 sm:flex-none"
                        @click="paso = 2"
                    />
                    <UButton
                        v-else-if="puede('importacion.correr')"
                        label="Ver la vista previa"
                        icon="i-lucide-eye"
                        class="glow-brand flex-1 sm:flex-none"
                        :disabled="!listoParaVista"
                        :title="listoParaVista ? undefined : (origen === 'wisphub' ? 'Prueba la conexión con WispHub primero' : 'Sube el volcado primero')"
                        data-prueba="importar-vista-previa"
                        @click="verVistaPrevia"
                    />
                </footer>
            </section>

            <!-- 3 · Vista previa en seco, 4 · Importando y 5 · Resultado. -->
            <template v-else>
                <ImportarVistaPrevia
                    v-if="pasoVisible === 3 && corrida?.estado === 'terminada' && corrida.resultado"
                    v-model:aceptar="aceptarClaves"
                    :corrida="corrida"
                    :resultado="corrida.resultado"
                    :corriendo="corriendo"
                    @atras="volverAConexion"
                    @otra-vez="verVistaPrevia"
                    @importar="confirmarAbierto = true"
                />
                <ImportarAvance
                    v-else-if="pasoVisible === 4 && corrida"
                    :corrida="corrida"
                    :reintentando="corriendo"
                    @reintentar="correr(false)"
                />
                <ImportarResultado
                    v-else-if="pasoVisible === 5 && corrida?.resultado"
                    :corrida="corrida"
                    :resultado="corrida.resultado"
                />
                <section
                    v-else
                    class="surface-card flex min-w-0 flex-col overflow-hidden rounded-isla lg:min-h-0"
                    data-prueba="importar-revisar-cargando"
                >
                    <header class="flex items-start gap-3 border-b border-(--ax-borde) p-4">
                        <div class="flex min-w-0 flex-1 flex-col">
                            <h2 class="text-base font-bold text-highlighted">
                                3 · Vista previa
                            </h2>
                            <p class="text-meta text-muted">
                                En seco: se corre todo y se deshace. Nada se guarda.
                            </p>
                        </div>
                    </header>
                    <div class="flex flex-1 flex-col gap-4 p-4 sm:p-5">
                        <ProblemaAlerta
                            v-if="problemaCorrida"
                            :problema="problemaCorrida"
                            :reintentar="verVistaPrevia"
                            :reintentando="corriendo"
                            data-prueba="importar-vista-error"
                        />
                        <UAlert
                            v-else-if="corrida?.estado === 'fallida'"
                            color="error"
                            variant="subtle"
                            icon="i-lucide-circle-alert"
                            :title="`La vista previa se detuvo: ${corrida.error?.mensaje ?? 'no se pudo terminar'}`"
                            description="No se guardó nada."
                            :actions="[{ label: 'Reintentar', icon: 'i-lucide-refresh-cw', color: 'error', variant: 'outline', loading: corriendo, onClick: () => void verVistaPrevia() }]"
                            data-prueba="importar-vista-fallida"
                        />
                        <template v-else>
                            <p class="text-sm text-muted">
                                {{ corrida ? `${tituloFase(corrida.fase)}${corrida.fase_total !== null && corrida.fase_hechos !== null ? ` · ${formatearEntero(corrida.fase_hechos)} de ${formatearEntero(corrida.fase_total)}` : ''}${corrida.fase_detalle ? ` · ${corrida.fase_detalle}` : ''}` : 'Empezando la vista previa…' }}
                            </p>
                            <UProgress
                                :model-value="corrida?.fase_total ? Math.round(((corrida.fase_hechos ?? 0) / corrida.fase_total) * 100) : null"
                                size="sm"
                            />
                        </template>
                    </div>
                    <footer class="flex items-center gap-2 border-t border-(--ax-borde) p-4">
                        <UButton
                            label="Atrás"
                            icon="i-lucide-chevron-left"
                            color="neutral"
                            variant="ghost"
                            @click="volverAConexion"
                        />
                    </footer>
                </section>
            </template>
        </div>

        <ConfirmacionModal
            v-if="puede('importacion.correr')"
            v-model:open="confirmarAbierto"
            :titulo="`¿Importar ${formatearEntero(corrida?.resultado ? serviciosQueEntran(corrida.resultado) : 0)} servicios de ${NOMBRE_ORIGEN[origen]} a ${nombreEmpresa}?`"
            :resumen="resumenConfirmar"
            efecto="Es todo o nada: si algo falla, no queda nada guardado. No avisa a clientes ni corta a nadie; correrla otra vez no duplica."
            :confirmar="`Importar ${formatearEntero(corrida?.resultado ? serviciosQueEntran(corrida.resultado) : 0)} servicios`"
            icono="i-lucide-upload"
            color="primary"
            :ejecutar="importar"
        />

        <USlideover
            v-model:open="corridasAbierto"
            title="Corridas anteriores"
            description="Cada importación y cada vista previa, con su resultado"
            :ui="{ content: 'sm:max-w-[30rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]' }"
        >
            <template #body>
                <USkeleton
                    v-if="leyendoCorridas"
                    class="h-24 w-full"
                />
                <ProblemaAlerta
                    v-else-if="problemaCorridas"
                    :problema="problemaCorridas"
                    :reintentar="cargarCorridas"
                    :reintentando="leyendoCorridas"
                    data-prueba="corridas-error"
                />
                <div
                    v-else
                    class="flex flex-col"
                    data-prueba="corridas-lista"
                >
                    <ULink
                        v-for="c in lista"
                        :key="c.id"
                        :to="`/configuracion/importar?corrida=${c.id}`"
                        class="flex items-start gap-3 border-b border-(--ax-borde) py-3 last:border-b-0"
                        @click="corridasAbierto = false"
                    >
                        <div class="flex min-w-0 flex-1 flex-col">
                            <span class="font-semibold text-highlighted">#{{ c.id }} · {{ NOMBRE_ORIGEN[c.origen] }}{{ c.en_seco ? ' · vista previa' : '' }}</span>
                            <span class="text-xs text-muted">{{ formatearFechaHora(c.creada_en) }}{{ c.resultado ? ` · ${formatearEntero(serviciosQueEntran(c.resultado))} servicios` : '' }}{{ c.error ? ` · ${c.error.mensaje}` : '' }}</span>
                        </div>
                        <UBadge
                            :label="estadoCorrida(c).label"
                            :icon="estadoCorrida(c).icon"
                            :color="estadoCorrida(c).color"
                            variant="soft"
                            size="sm"
                        />
                    </ULink>
                    <p
                        v-if="!lista.length"
                        class="text-sm text-muted"
                    >
                        Todavía no se ha corrido ninguna importación.
                    </p>
                </div>
            </template>
        </USlideover>
    </ConfiguracionMarco>
</template>
