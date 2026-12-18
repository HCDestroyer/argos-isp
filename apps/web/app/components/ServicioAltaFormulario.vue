<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent, RadioGroupItem, SelectItem, StepperItem } from '@nuxt/ui'
import type { ModoIpAlta } from '~/components/ServicioIpAlta.vue'
import Decimal from 'decimal.js'

/**
 * Alta de un servicio (`POST /servicios`, `servicios.crear`) en pocos pasos y con valores por
 * defecto: un solo router o un solo plan quedan elegidos (el router con buscador y sugeridos,
 * `ServicioRouterSelector`), la IPv4 es automática salvo que se elija la red o se escriba
 * (`ServicioIpAlta`, debajo del router y el plan), la IPv6 sigue al plan («Avanzado: IPv6»), las credenciales PPP se
 * generan y la plantilla es la primera. El último paso es un resumen con «Cambiar» por grupo.
 *
 * Router sin RADIUS (`modo_seguridad = 'api'`, `utils/modoSeguridad.ts`, `contratos/pppoe-local.md`):
 * PPPoE se admite como secret local en el MikroTik, con su ayuda. Si el router no tiene credenciales
 * de la API, la API responde 422 `pppoe_local_requiere_api` en `router_id`: se avisa antes de enviar
 * y, si llega, se marca el router con el enlace a su ficha.
 *
 * Se usa en la página `/servicios/nuevo` y en un panel lateral de la ficha del cliente
 * (`cliente` dado: no se pide el cliente y no se sale de la ficha).
 */
const props = withDefaults(defineProps<{
    /** Cliente ya elegido (ficha del cliente): el paso «Cliente» no aparece. */
    cliente?: Cliente | null
    /** Id del cliente a cargar (página con `?cliente=`). */
    clienteId?: number
    /** Dentro de un panel lateral: sin la columna de resumen. */
    compacto?: boolean
    /** El progreso lo pinta quien lo contiene (alta de cliente en 3 pasos): sin el stepper propio; avisa con `paso`. */
    pasosExternos?: boolean
}>(), {
    cliente: null,
    clienteId: undefined,
    compacto: false,
    pasosExternos: false,
})

const emit = defineEmits<{
    creado: [servicio: Servicio]
    cancelar: []
    /** Paso actual (`conexion`, `red`, `instalacion`, `resumen`), para el progreso de quien lo contiene. */
    paso: [id: string]
    /** Lo elegido hasta ahora, para la línea de resumen de quien lo contiene (router, plan, precio e IP). */
    resumen: [resumen: ResumenAltaServicio]
}>()

const toast = useToast()
const { puede } = usePermisos()
const routersApi = useRouters()

const clienteFijo = computed(() => props.cliente !== null)
const clienteInicial = props.cliente?.id ?? props.clienteId

const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaServicio>(entradaServicioVacia(clienteInicial))
const claveIdempotencia = nuevaClaveIdempotencia()
const enviando = ref(false)
const problema = ref<Problem | null>(null)
/** El operador escribió su propio usuario PPP: ya no se regenera al cambiar de cliente. */
const usuarioEditado = ref(false)

const cliente = shallowRef<Cliente | null>(props.cliente)
const routers = shallowRef<RouterNas[]>([])
const cargandoRouters = ref(true)
const planes = shallowRef<Plan[]>([])
const redes = shallowRef<RedIpv4[]>([])
const bloques = shallowRef<Ipv6Bloque[]>([])
/** Servidores PPPoE activos del router (`red_acceso.ver`); vacío = router sin servidores (lo de antes). */
const servidores = shallowRef<ServidorPppoe[]>([])
const plantillas = shallowRef<PlantillaFacturacion[]>([])
const cargandoRouter = ref(false)
const problemaCatalogo = ref<Problem | null>(null)

/*
|--------------------------------------------------------------------------
| Pasos
|--------------------------------------------------------------------------
*/

type IdPaso = 'cliente' | 'conexion' | 'red' | 'instalacion' | 'resumen'

interface Paso extends StepperItem {
    id: IdPaso
    campos: (keyof EntradaServicio)[]
}

/** Cable no usa router, IP ni PPPoE: la señal va por la fibra y se corta desde la ONU. */
const esCable = computed(() => estado.tipo_servicio === 'cable')
const conPppoe = computed(() => !esCable.value && estado.tipo_conexion === 'pppoe')

const pasos = computed<Paso[]>(() => [
    ...(clienteFijo.value ? [] : [{ id: 'cliente' as const, title: 'Cliente', icon: 'i-lucide-user', campos: ['cliente_id'] as (keyof EntradaServicio)[] }]),
    { id: 'conexion', title: 'Servicio', description: 'Tipo, plan y conexión', icon: 'i-lucide-layers', campos: ['tipo_servicio', 'plan_id', 'iptv_usuario', 'iptv_contrasena', 'router_id', 'puntos', 'tipo_conexion', 'nombre', 'asignacion', 'red_id', 'ipv4', 'ipv6_modo', 'ipv6_duid', 'prefijo_delegado_v6'] },
    ...(esCable.value
        ? []
        : [{
            id: 'red',
            title: conPppoe.value ? 'Acceso PPPoE' : 'Equipo',
            description: conPppoe.value ? 'Servidor y credenciales' : 'MAC y amarre',
            icon: 'i-lucide-key-round',
            campos: ['servidor_pppoe_id', ...(conPppoe.value ? ['user_ppp', 'pass_ppp'] as const : ['mac', 'amarre_ip_mac'] as const)] as (keyof EntradaServicio)[],
        } satisfies Paso]),
    {
        id: 'instalacion',
        title: 'Instalación y cobro',
        description: 'Estado, lugar y plantilla',
        icon: 'i-lucide-receipt-text',
        campos: ['estado_inicial', 'fecha_instalacion', 'direccion', 'referencia', 'coordenadas', 'contacto_nombre', 'contacto_telefono', 'plantilla_facturacion_id', 'costo_override', 'excluir_firewall', ...(conPppoe.value ? ['mac'] as const : [])],
    },
    { id: 'resumen', title: 'Resumen', description: 'Revisa y crea', icon: 'i-lucide-list-checks', campos: [] },
])

const paso = ref(clienteInicial && !clienteFijo.value ? 1 : 0)
/** Paso más lejano alcanzado: los anteriores se pueden revisitar desde el stepper. */
const alcanzado = ref(paso.value)
const itemsStepper = computed(() => pasos.value.map((p, indice) => ({ ...p, value: indice, disabled: indice > alcanzado.value })))
const ultimo = computed(() => pasos.value.length - 1)
const pasoActual = computed(() => pasos.value[paso.value]?.id ?? 'resumen')
watch(pasoActual, id => emit('paso', id), { immediate: true })

function irA(id: IdPaso) {
    const indice = pasos.value.findIndex(p => p.id === id)
    if (indice !== -1) {
        paso.value = indice
    }
}

/*
|--------------------------------------------------------------------------
| Derivados
|--------------------------------------------------------------------------
*/

const router = computed(() => routers.value.find(r => r.id === estado.router_id) ?? null)
const planesActivos = computed(() => planes.value.filter(p => p.activo))
const plan = computed(() => planes.value.find(p => p.id === estado.plan_id) ?? null)
/** Routers donde el plan elegido está disponible: global, o con implementación propia en ese router. */
const routersDelPlan = computed(() => {
    const elegido = plan.value
    if (!elegido || elegido.global || !elegido.routers) {
        return routers.value
    }
    return routers.value.filter(r => elegido.routers?.includes(r.id))
})
const red = computed(() => redes.value.find(r => r.id === estado.red_id) ?? null)
const plantilla = computed(() => plantillas.value.find(p => p.id === estado.plantilla_facturacion_id) ?? null)
const soloIpv4 = computed(() => plan.value?.dual_stack === 'v4')
/*
 * Servidor PPPoE (`contratos/red-acceso.md` §3): con uno, la API lo toma solo; con varios se
 * elige (o la API lo deduce de la red; si no puede, 422 `servidor_pppoe_requerido`).
 */
const AUTOMATICO = 0
const servidorElegido = computed(() => (servidores.value.length === 1 ? servidores.value[0] : servidores.value.find(s => s.id === estado.servidor_pppoe_id)) ?? null)
const itemsServidor = computed<SelectItem[]>(() => [
    { label: 'Que lo elija Argos por la red', value: AUTOMATICO, description: 'Si la red no lo define, la API pide elegirlo.' },
    ...servidores.value.map(s => ({
        label: s.nombre,
        value: s.id,
        description: [s.vlan ? `VLAN ${s.vlan.vlan_id}` : s.interfaz, s.local_address ? `gateway ${s.local_address}${s.local_address_derivado ? ' (derivado)' : ''}` : 'sin red'].join(' · '),
    })),
])
const servidorSeleccion = computed({
    get: () => estado.servidor_pppoe_id ?? AUTOMATICO,
    set: (valor: number) => {
        estado.servidor_pppoe_id = valor === AUTOMATICO ? undefined : valor
    },
})
/** El gateway que llevará la sesión (local-address): el de la red de su IP fija o el de su servidor. */
const gatewayServicio = computed(() => (estado.asignacion === 'fija' && red.value ? (red.value.gateway_efectivo ?? red.value.gateway) : null) ?? servidorElegido.value?.local_address ?? null)
/** El gateway sale de la primera IP de la red (red sin gateway). */
const gatewayDerivado = computed(() => (estado.asignacion === 'fija' && red.value ? !red.value.gateway : Boolean(servidorElegido.value?.local_address_derivado)))

/** El router elegido no usa RADIUS: todo por su API REST (PPPoE como secrets locales). */
const routerSinRadius = computed(() => esSinRadius(router.value))
/** PPPoE en un router sin RADIUS y sin credenciales de la API: la API respondería 422. */
const faltanCredencialesApi = computed(() => conPppoe.value && pppoeSinCredencialesApi(router.value))
/** 422 `pppoe_local_requiere_api` de la API (puede llegar aunque el router leído tuviera credenciales). */
const credencialesRechazadas = computed(() => esPppoeLocalRequiereApi(problema.value))

/*
| Multiempresa: el servicio factura con una empresa (NIT). Sugerida como la API: la de la zona del
| cliente > la del router > la empresa activa. El operador puede elegir otra de las suyas. Con una
| sola empresa no se muestra ni se manda (la API usa la única).
*/
const { conSelector: variasEmpresas, empresas: empresasUsuario, empresaId: empresaActiva, nombre: nombreEmpresa } = useEmpresaActiva()
const zonas = shallowRef<Zona[]>([])
const empresaElegida = ref<string | null>(null)
const sugerencia = computed(() => sugerenciaEmpresa({
    zona: zonas.value.find(z => z.id === cliente.value?.zona_id) ?? null,
    router: router.value,
    activa: empresaActiva.value,
}))
const empresaServicio = computed<number | null>(() => (empresaElegida.value ? Number(empresaElegida.value) : sugerencia.value.empresaId))
const itemsEmpresa = computed(() => empresasUsuario.value.map(e => ({ label: e.nombre_comercial, value: String(e.id), description: e.nit ? `NIT ${e.nit}` : undefined })))

/** Nace «pendiente de instalación» (`estado_inicial`): no navega ni factura hasta activarlo. */
const nacePendiente = computed({
    get: () => estado.estado_inicial === 'pendiente_instalacion',
    set: (valor: boolean) => {
        estado.estado_inicial = valor ? 'pendiente_instalacion' : 'activo'
    },
})

/** El esquema base más la regla que necesita las redes cargadas: la IP fija cae en la red elegida. */
const esquema = computed(() => esquemaServicio.superRefine((datos, ctx) => {
    if (datos.tipo_servicio === null) {
        ctx.addIssue({ code: 'custom', path: ['tipo_servicio'], message: 'Elige el tipo de servicio' })
    }
    if (datos.tipo_servicio === 'cable') {
        return
    }
    const elegidoPlan = planes.value.find(p => p.id === datos.plan_id)
    if (elegidoPlan && conIptv(elegidoPlan)) {
        if (!PATRON_USUARIO_IPTV.test(datos.iptv_usuario)) {
            ctx.addIssue({ code: 'custom', path: ['iptv_usuario'], message: '4 a 32: minúsculas, números, punto, guion o guion bajo' })
        }
        if (!PATRON_CONTRASENA_IPTV.test(datos.iptv_contrasena)) {
            ctx.addIssue({ code: 'custom', path: ['iptv_contrasena'], message: '8 a 64 caracteres, sin espacios' })
        }
    }
    // El formato y la red ya los revisa `esquemaServicio`; aquí, que la IP caiga en la red elegida.
    if (datos.asignacion === 'fija' && PATRON_IPV4.test(datos.ipv4)) {
        for (const { campo, mensaje } of problemasIpv4Fija(datos, { exigirRed: false, redes: redes.value })) {
            ctx.addIssue({ code: 'custom', path: [campo], message: mensaje })
        }
    }
    // Escribir IP: la red sale de la IP; si no cae en ninguna red del router, se dice cuáles hay.
    if (modoIp.value === 'fija' && PATRON_IPV4.test(datos.ipv4) && redes.value.length && datos.red_id === undefined) {
        ctx.addIssue({ code: 'custom', path: ['ipv4'], message: `No es de ninguna red de ${router.value?.nombre ?? 'el router'}: ${redes.value.map(r => r.cidr).join(', ')}` })
    }
    if (modoIp.value === 'red' && datos.red_id === undefined) {
        ctx.addIssue({ code: 'custom', path: ['red_id'], message: redes.value.length ? 'Elige una red con IP libres' : 'El router no tiene redes IPv4: deja la IP en «Automática»' })
    }
    const elegido = planes.value.find(p => p.id === datos.plan_id)
    if (datos.tipo_conexion !== 'pppoe' && elegido?.dual_stack === 'v6') {
        ctx.addIssue({ code: 'custom', path: ['plan_id'], message: `El plan es solo IPv6 y ${TIPOS_CONEXION[datos.tipo_conexion].etiqueta} necesita IPv4: elige otro plan` })
    }
    // Espejo de `exigirPppoeAdmitido` (A2): 422 `pppoe_local_requiere_api` en `router_id`.
    const elegidoRouter = routers.value.find(r => r.id === datos.router_id)
    if (datos.tipo_conexion === 'pppoe' && pppoeSinCredencialesApi(elegidoRouter)) {
        ctx.addIssue({ code: 'custom', path: ['router_id'], message: MENSAJE_PPPOE_LOCAL_REQUIERE_API })
    }
}))

/** El tipo lo define el router (`contratos/tipo-conexion-router.md`): el servicio lo toma, no se elige. */
watch([() => estado.router_id, () => router.value?.tipo_conexion], () => {
    estado.tipo_conexion = router.value?.tipo_conexion ?? 'pppoe'
}, { immediate: true })

function textoPila(p: Plan): string {
    return p.dual_stack === 'ambos' ? 'IPv4 + IPv6' : p.dual_stack === 'v4' ? 'solo IPv4' : 'solo IPv6'
}

/*
| Tipo y plan (tablero ServAlta, 17 dic 2026): primero el tipo, luego solo los planes de ese tipo
| (`GET /planes?tipo_servicio=`), con su precio a la derecha; en mixto, lo que incluye y el precio
| de cada parte (`precio_cable`, `precio_iptv`; internet es el resto).
*/
const itemsTipo = computed<RadioGroupItem[]>(() => ORDEN_TIPOS_SERVICIO.map(tipo => ({
    label: TIPOS_SERVICIO[tipo].etiqueta,
    description: TIPOS_SERVICIO[tipo].descripcion,
    value: tipo,
})))

const cargandoPlanes = ref(false)

function detallePlan(p: Plan): string {
    const tipo = tipoServicioDe(p)
    if (tipo === 'cable') {
        return 'Por la fibra · sin velocidad'
    }
    if (tipo === 'mixto') {
        return textoComponentes(p)
    }
    if (tipo === 'iptv') {
        const grupos = p.grupos?.length ?? 0
        return [p.pantallas ? `${p.pantallas} ${p.pantallas === 1 ? 'pantalla' : 'pantallas'}` : null, grupos ? `${grupos} ${grupos === 1 ? 'grupo' : 'grupos'} de canales` : null].filter(Boolean).join(' · ') || 'TV por internet'
    }
    const velocidad = `${formatearVelocidad(p.bajada_kbps)} / ${formatearVelocidad(p.subida_kbps)}`
    return [tipoPlanVisual(p.tipo)?.etiqueta, velocidad, p.dual_stack === 'ambos' ? null : textoPila(p)].filter(Boolean).join(' · ')
}

/** Mixto: «Internet Q 225.00 · Cable Q 80.00 · IPTV Q 75.00» (internet es lo que queda del precio). */
function partesPrecio(p: Plan): string | null {
    if (tipoServicioDe(p) !== 'mixto') {
        return null
    }
    const componentes = p.componentes ?? []
    let resto = new Decimal(p.precio)
    const partes: string[] = []
    if (componentes.includes('cable') && p.precio_cable) {
        resto = resto.minus(p.precio_cable)
        partes.push(`Cable ${formatearQuetzales(p.precio_cable)}`)
    }
    if (componentes.includes('iptv') && p.precio_iptv) {
        resto = resto.minus(p.precio_iptv)
        partes.push(`IPTV ${formatearQuetzales(p.precio_iptv)}`)
    }
    if (componentes.includes('internet')) {
        partes.unshift(`Internet ${formatearQuetzales(resto.toFixed(2))}`)
    }
    return partes.length > 1 ? partes.join(' · ') : null
}

/**
 * Un plan con IPTV que Nodo todavía no tiene sale apagado con su motivo (decisión 6 del PM): la API
 * respondería 422 `iptv_plan_sin_sincronizar`. Sin conector (`nodo` null) se puede asignar: el
 * servicio se crea y se cobra, y la TV se activa cuando Nodo esté encendido.
 */
function sinSincronizar(p: Plan): boolean {
    return conIptv(p) && p.nodo?.sincronizado === false
}

const itemsPlan = computed<RadioGroupItem[]>(() => planesActivos.value.map(p => ({
    label: p.nombre,
    value: p.id,
    description: detallePlan(p),
    precio: formatearQuetzales(p.precio),
    partes: partesPrecio(p),
    disabled: sinSincronizar(p),
    sinNodo: sinSincronizar(p),
})))

/*
| Acceso a la TV (tablero ServAltaIptv): usuario y contraseña ya propuestos al elegir un plan con
| IPTV, editables a mano o con «Generar». El usuario se comprueba en Nodo (`GET /iptv/usuario-sugerido`
| con `usuario`): ocupado o mal escrito, en el mismo campo.
*/
const planConIptv = computed(() => plan.value !== null && conIptv(plan.value))
const generandoUsuario = ref(false)
const usuarioIptvProblema = ref<string | null>(null)

async function generarUsuarioIptv() {
    if (!cliente.value) {
        return
    }
    generandoUsuario.value = true
    const resultado = await useIptv().usuarioSugerido({ cliente_id: cliente.value.id, ...(empresaServicio.value ? { empresa_id: empresaServicio.value } : {}) })
    generandoUsuario.value = false
    if (resultado.ok) {
        estado.iptv_usuario = resultado.data.usuario
        usuarioIptvProblema.value = null
    }
}

function generarContrasenaIptv() {
    estado.iptv_contrasena = generarClavePpp()
}

/** Al salir del campo: ¿está libre en Nodo y bien escrito? */
async function comprobarUsuarioIptv() {
    const usuario = estado.iptv_usuario.trim()
    usuarioIptvProblema.value = null
    if (!cliente.value || !PATRON_USUARIO_IPTV.test(usuario)) {
        return
    }
    const resultado = await useIptv().usuarioSugerido({ cliente_id: cliente.value.id, usuario, ...(empresaServicio.value ? { empresa_id: empresaServicio.value } : {}) })
    if (resultado.ok && estado.iptv_usuario.trim() === usuario && !resultado.data.libre) {
        usuarioIptvProblema.value = `«${usuario}» ya lo usa otro servicio en este Nodo`
        formulario.value?.setErrors([{ name: 'iptv_usuario', message: usuarioIptvProblema.value }])
    }
}

watch(planConIptv, (valor) => {
    if (!valor) {
        return
    }
    if (!estado.iptv_usuario) {
        void generarUsuarioIptv()
    }
    if (!estado.iptv_contrasena) {
        generarContrasenaIptv()
    }
})

/** 422 `iptv_plan_sin_sincronizar` (el plan dejó de estar en Nodo entre la lectura y el alta). */
const planSinSincronizar = computed(() => problema.value?.type?.endsWith('iptv_plan_sin_sincronizar') ?? false)

async function alCambiarTipo(tipo: TipoServicio | null) {
    estado.plan_id = 0
    planes.value = []
    if (!tipo) {
        return
    }
    if (tipo === 'cable') {
        estado.router_id = 0
    }
    if (!puede('planes.ver')) {
        problemaCatalogo.value = problemaSinPermiso('planes.ver')
        return
    }
    cargandoPlanes.value = true
    const resultado = await usePlanes().listar({ tipo_servicio: tipo, activo: true })
    cargandoPlanes.value = false
    if (estado.tipo_servicio !== tipo) {
        return
    }
    if (resultado.ok) {
        planes.value = resultado.data.data.filter(p => tipoServicioDe(p) === tipo)
        // Un solo plan de ese tipo: queda elegido.
        if (planes.value.length === 1 && planes.value[0]) {
            estado.plan_id = planes.value[0].id
        }
    }
    else {
        problemaCatalogo.value = resultado.problema
    }
}

watch(() => estado.tipo_servicio, tipo => void alCambiarTipo(tipo))

/** Al elegir el plan: si el router ya no lo tiene, se quita; con un solo router posible, queda elegido. */
watch(plan, (elegido) => {
    if (!elegido || esCable.value) {
        return
    }
    if (estado.router_id && !routersDelPlan.value.some(r => r.id === estado.router_id)) {
        estado.router_id = 0
    }
    if (!estado.router_id && routersDelPlan.value.length === 1 && routersDelPlan.value[0]) {
        estado.router_id = routersDelPlan.value[0].id
    }
})

/** Mixto: lo que incluye el paquete, cada parte con lo que se configura y «Cambiar». */
const partesPaquete = computed(() => (plan.value?.componentes ?? []).map((componente) => {
    if (componente === 'internet') {
        return {
            componente,
            titulo: plan.value ? `Internet ${formatearVelocidad(plan.value.bajada_kbps)}` : 'Internet',
            detalle: [router.value ? `Router ${router.value.nombre}` : 'Elige el router', TIPOS_CONEXION[estado.tipo_conexion].corta, conPppoe.value && estado.user_ppp ? `usuario ${estado.user_ppp}` : null, 'IP automática'].filter(Boolean).join(' · '),
            paso: 'conexion' as const,
        }
    }
    if (componente === 'cable') {
        return { componente, titulo: 'Cable', detalle: `Por la misma ONU${estado.puntos ? ` · ${estado.puntos} ${estado.puntos === 1 ? 'televisor' : 'televisores'}` : ''}`, paso: 'conexion' as const }
    }
    return {
        componente,
        titulo: plan.value?.pantallas ? `IPTV · ${plan.value.pantallas} ${plan.value.pantallas === 1 ? 'pantalla' : 'pantallas'}` : 'IPTV',
        detalle: estado.iptv_usuario ? `Usuario de TV ${estado.iptv_usuario} · se envía a Nodo` : 'TV por internet con Nodo · el usuario de TV se envía a Nodo',
        paso: 'conexion' as const,
    }
}))

/** Línea de abajo del panel (tablero ServAlta): «Cable · Cable 90 canales · Q 120.00 al mes». */
const lineaResumen = computed(() => {
    if (!estado.tipo_servicio || !plan.value) {
        return 'Elige el tipo y el plan'
    }
    return `${TIPOS_SERVICIO[estado.tipo_servicio].etiqueta} · ${plan.value.nombre} · ${formatearQuetzales(precioEfectivo.value)} al mes`
})

/** IP del servicio (`ServicioIpAlta`): automática (de fábrica), de una red elegida o escrita a mano. */
const modoIp = ref<ModoIpAlta>('automatica')
/** «Avanzado: IPv6» plegado: de fábrica la IPv6 sigue al plan. */
const avanzadoIpv6 = ref(false)

const ETIQUETAS_IPV6: Record<ModoIpv6, string> = {
    radius_servicio: 'Automática por servicio',
    radius_pool: 'Pool del router',
    duid: 'DHCPv6-PD por DUID',
    estatico: 'Prefijo estático',
    ninguno: 'Sin IPv6',
}

const itemsIpv6 = computed<RadioGroupItem[]>(() => {
    const delegado = plan.value ? `/${plan.value.tamano_prefijo_delegado}` : ''
    return [
        { label: ETIQUETAS_IPV6.radius_servicio, value: 'radius_servicio', description: conPppoe.value ? `Recomendado. ArgosIsp le da un /64 para el enlace y un ${delegado || 'prefijo'} para su red, desde los pools del router.` : 'Solo con PPPoE.', disabled: soloIpv4.value || !conPppoe.value },
        { label: ETIQUETAS_IPV6.radius_pool, value: 'radius_pool', description: conPppoe.value ? 'El router reparte desde su propio pool.' : 'Solo con PPPoE.', disabled: soloIpv4.value || !conPppoe.value },
        { label: ETIQUETAS_IPV6.duid, value: 'duid', description: 'Prefijo fijo para un equipo identificado por su DUID.', disabled: soloIpv4.value },
        { label: ETIQUETAS_IPV6.estatico, value: 'estatico', description: 'Prefijo delegado fijo, escrito a mano.', disabled: soloIpv4.value },
        { label: ETIQUETAS_IPV6.ninguno, value: 'ninguno', description: 'Solo IPv4.' },
    ]
})

/** IPv6 abierta para cambiar el modo (por defecto se muestra solo el resumen). */
const cambiarIpv6 = ref(false)

const itemsPlantilla = computed<SelectItem[]>(() => [
    { label: 'Sin plantilla', value: null },
    ...plantillas.value.map(p => ({ label: p.nombre, value: p.id })),
])

/** Precio especial o excepción de firewall: el grupo de excepciones nace abierto si hay alguna. */
const conExcepciones = ref(false)

const precioEfectivo = computed(() => estado.costo_override?.trim() || plan.value?.precio || null)

const textoIpv4 = computed(() => {
    if (modoIp.value === 'fija') {
        return estado.ipv4 || '—'
    }
    if (modoIp.value === 'red' && red.value) {
        return `Siguiente libre de ${red.value.nombre ? `${red.value.nombre} (${red.value.cidr})` : red.value.cidr}`
    }
    return estado.estado_inicial === 'pendiente_instalacion' && conPppoe.value ? 'Automática, al activar' : 'Automática (siguiente libre)'
})

watch(() => ({
    tipo: estado.tipo_servicio,
    router: esCable.value ? null : router.value?.nombre ?? null,
    plan: plan.value?.nombre ?? null,
    precio: precioEfectivo.value,
    ip: textoIpv4.value,
}), valor => emit('resumen', valor), { immediate: true })

const textoIpv6 = computed(() => {
    if (estado.ipv6_modo === 'radius_servicio' && plan.value) {
        return `/64 de enlace + /${plan.value.tamano_prefijo_delegado} delegado`
    }
    return ETIQUETAS_IPV6[estado.ipv6_modo]
})

/*
|--------------------------------------------------------------------------
| Carga de catálogos
|--------------------------------------------------------------------------
*/

async function cargarCliente(id: number) {
    const resultado = puede('clientes.ver') ? await useClientes().ver(id) : { ok: false as const, problema: problemaSinPermiso('clientes.ver') }
    if (resultado.ok) {
        alElegirCliente(resultado.data)
    }
    else {
        problemaCatalogo.value = resultado.problema
        paso.value = 0
        alcanzado.value = 0
    }
}

function alElegirCliente(elegido: Cliente) {
    cliente.value = elegido
    estado.cliente_id = elegido.id
    if (!usuarioEditado.value) {
        estado.user_ppp = generarUsuarioPpp(elegido.nombre)
    }
    estado.direccion ||= elegido.direccion ?? ''
    estado.referencia ||= elegido.referencia ?? ''
    estado.coordenadas ||= elegido.coordenadas ?? ''
}

async function alCambiarRouter(id: number) {
    estado.red_id = undefined
    estado.servidor_pppoe_id = undefined
    redes.value = []
    bloques.value = []
    servidores.value = []
    if (!id) {
        return
    }
    cargandoRouter.value = true
    const [resultadoRedes, resultadoBloques, resultadoServidores] = await Promise.all([
        puede('redes.ver') ? routersApi.redesIpv4(id) : null,
        puede('ipv6.ver') ? routersApi.ipv6Bloques(id) : null,
        puede('red_acceso.ver') ? useRedAcceso().servidores(id) : null,
    ])
    cargandoRouter.value = false
    if (estado.router_id !== id) {
        return
    }
    redes.value = resultadoRedes?.ok ? resultadoRedes.data : []
    bloques.value = resultadoBloques?.ok ? resultadoBloques.data : []
    servidores.value = resultadoServidores?.ok ? resultadoServidores.data.filter(s => s.activo) : []
}

watch(() => estado.router_id, alCambiarRouter)

watch(soloIpv4, (valor) => {
    if (valor) {
        estado.ipv6_modo = 'ninguno'
    }
    else if (estado.ipv6_modo === 'ninguno' && conPppoe.value) {
        estado.ipv6_modo = 'radius_servicio'
    }
})

// Sin PPPoE no hay RADIUS: el modo IPv6 por RADIUS pasa a "Sin IPv6"; con PPPoE no hay amarre.
watch(() => estado.tipo_conexion, (tipo) => {
    if (tipo !== 'pppoe' && modoIpv6PorRadius(estado.ipv6_modo)) {
        estado.ipv6_modo = 'ninguno'
    }
    if (tipo === 'pppoe') {
        estado.amarre_ip_mac = false
        if (estado.ipv6_modo === 'ninguno' && !soloIpv4.value) {
            estado.ipv6_modo = 'radius_servicio'
        }
    }
})

onMounted(async () => {
    if (props.cliente) {
        alElegirCliente(props.cliente)
    }
    const [resultadoRouters, resultadoPlantillas, resultadoZonas] = await Promise.all([
        routersApi.listar({ activo: true }),
        puede('plantillas.ver') ? usePlantillas().listar() : null,
        puede('zonas.ver') ? useZonas().listar() : null,
        clienteInicial && !props.cliente ? cargarCliente(clienteInicial) : null,
    ])
    cargandoRouters.value = false
    if (resultadoZonas?.ok) {
        zonas.value = resultadoZonas.data
    }
    if (resultadoRouters.ok) {
        routers.value = resultadoRouters.data.data
        // Un solo router: queda elegido (y con él sus planes).
        if (routers.value.length === 1 && routers.value[0] && !estado.router_id) {
            estado.router_id = routers.value[0].id
        }
    }
    else {
        problemaCatalogo.value = resultadoRouters.problema
    }
    if (resultadoPlantillas?.ok) {
        plantillas.value = resultadoPlantillas.data
        estado.plantilla_facturacion_id ??= resultadoPlantillas.data[0]?.id ?? null
    }
})

/*
|--------------------------------------------------------------------------
| Navegación y envío
|--------------------------------------------------------------------------
*/

async function siguiente() {
    const campos = pasos.value[paso.value]?.campos ?? []
    const valido = campos.length === 0 || await formulario.value?.validate({ name: campos, silent: true })
    if (valido === false) {
        return
    }
    paso.value = Math.min(paso.value + 1, ultimo.value)
    alcanzado.value = Math.max(alcanzado.value, paso.value)
}

function anterior() {
    paso.value = Math.max(paso.value - 1, 0)
}

function regenerarUsuario() {
    usuarioEditado.value = false
    estado.user_ppp = generarUsuarioPpp(cliente.value?.nombre ?? '')
}

function regenerarClave() {
    estado.pass_ppp = generarClavePpp()
}

async function copiar(texto: string, que: string) {
    try {
        await navigator.clipboard.writeText(texto)
        toast.add({ title: `${que} copiado`, color: 'neutral', icon: 'i-lucide-clipboard-check' })
    }
    catch {
        toast.add({ title: 'No se pudo copiar', color: 'warning' })
    }
}

/** Primer paso que contiene alguno de los campos con error (para un 422 de la API). */
function pasoDeCampo(campo: string): number {
    const indice = pasos.value.findIndex(p => p.campos.includes(campo as keyof EntradaServicio))
    return indice === -1 ? ultimo.value : indice
}

/** Lo que la isla dice de Nodo al crear un servicio con IPTV: el servicio nunca se pierde porque Nodo no conteste. */
function textoNodoCreado(servicio: Servicio): string | null {
    if (!conIptv(servicio) || !servicio.nodo) {
        return null
    }
    return servicio.nodo.estado === 'enviado' ? 'creado y enviado a Nodo' : servicio.nodo.estado === 'descartado' ? 'creado en Argos · Nodo apagado: se manda al encenderlo' : 'creado en Argos · Nodo no respondió: se reintenta solo'
}

async function alEnviar(evento: FormSubmitEvent<SalidaServicio>) {
    enviando.value = true
    problema.value = null
    const cuerpo = cuerpoServicio(evento.data, { omitirPlantilla: !puede('plantillas.ver'), conIptv: planConIptv.value })
    if (variasEmpresas.value && empresaServicio.value !== null) {
        cuerpo.empresa_id = empresaServicio.value
    }
    const resultado = await useServicios().crear(cuerpo, claveIdempotencia)
    enviando.value = false
    if (resultado.ok) {
        const nodoCreado = textoNodoCreado(resultado.data)
        toast.add({
            title: esPendienteInstalacion(resultado.data) ? 'Servicio creado, pendiente de instalación' : nodoCreado ? `Servicio ${nodoCreado}` : 'Servicio creado',
            description: esCable.value
                ? `${TIPOS_SERVICIO.cable.etiqueta} · ${resultado.data.codigo ?? etiquetaServicio(resultado.data)} · queda pendiente de instalar la ONU`
                : `${TIPOS_CONEXION[tipoConexionDe(resultado.data)].corta} · ${etiquetaServicio(resultado.data)}${resultado.data.user_ppp && resultado.data.ipv4 ? ` · ${resultado.data.ipv4}` : ''}`,
            color: 'success',
            icon: 'i-lucide-circle-check',
        })
        avisarAdvertencias(toast, resultado.data.warnings, 'Servicio creado con advertencias')
        emit('creado', resultado.data)
        return
    }
    // 409 de IP, prefijo o usuario PPPoE (de otro servicio o de una sesión abierta): en su campo.
    const enCampo = conflictoEnCampo(resultado.problema)
    if (enCampo) {
        problema.value = null
        formulario.value?.setErrors([enCampo])
        paso.value = pasoDeCampo(enCampo.name)
        return
    }
    problema.value = resultado.problema
    if (resultado.problema.status === 422) {
        // La API nombra `iptv.usuario` e `iptv.contrasena`; el formulario, `iptv_usuario` e `iptv_contrasena`.
        const errores = erroresDeFormulario(resultado.problema).map(error => ({ ...error, name: (error.name && CAMPOS_IPTV_API[error.name]) || error.name }))
        formulario.value?.setErrors(errores)
        const primero = errores.find(error => error.name)?.name
        if (primero) {
            paso.value = pasoDeCampo(primero)
        }
    }
}
</script>

<template>
    <UForm
        ref="formulario"
        :schema="esquema"
        :state="estado"
        :validate-on="['input']"
        class="flex w-full flex-col gap-6"
        data-prueba="alta-servicio"
        @submit="alEnviar"
    >
        <UStepper
            v-if="!pasosExternos"
            v-model="paso"
            :items="itemsStepper"
            size="sm"
            class="w-full"
            :ui="{
                title: 'hidden md:block',
                description: compacto ? 'hidden' : 'hidden lg:block',
            }"
        />

        <ProblemaAlerta
            v-if="problemaCatalogo"
            :problema="problemaCatalogo"
        />
        <ProblemaAlerta
            v-if="problema && problema.status !== 422"
            :problema="problema"
        />
        <PppoeLocalSinApiAlerta
            v-else-if="credencialesRechazadas"
            :router-id="estado.router_id || null"
            :detalle="problema?.detail ?? null"
        />
        <UAlert
            v-else-if="problema"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            title="Hay datos por corregir"
            description="Corrige los campos marcados en rojo y vuelve a crear el servicio."
        />

        <div
            class="grid gap-6"
            :class="compacto ? '' : 'lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start'"
        >
            <UPageCard
                :title="pasos[paso]?.title"
                :icon="pasos[paso]?.icon"
                variant="subtle"
            >
                <!-- Cliente -->
                <div
                    v-show="pasoActual === 'cliente'"
                    class="flex flex-col gap-4"
                >
                    <UFormField
                        name="cliente_id"
                        label="Cliente"
                        help="Busca por nombre, NIT, teléfono, usuario PPP o IP."
                        required
                    >
                        <ClienteSelector
                            v-model="estado.cliente_id"
                            :seleccionado="cliente"
                            @elegido="alElegirCliente"
                        />
                    </UFormField>
                    <p
                        v-if="cliente"
                        class="text-sm text-muted"
                    >
                        {{ cliente.direccion ?? 'Sin dirección' }} · {{ cliente.telefono ?? 'sin teléfono' }}
                    </p>
                </div>

                <!-- Conexión: router, plan, tipo y empresa -->
                <div
                    v-show="pasoActual === 'conexion'"
                    class="flex flex-col gap-6"
                >
                    <!-- 1 · ¿Qué servicio? (tablero ServAlta): sin elegirlo, el plan está apagado. -->
                    <UFormField
                        name="tipo_servicio"
                        label="¿Qué servicio?"
                        required
                    >
                        <URadioGroup
                            v-model="estado.tipo_servicio"
                            :items="itemsTipo"
                            variant="card"
                            orientation="horizontal"
                            indicator="hidden"
                            class="w-full"
                            :ui="{
                                fieldset: 'grid grid-cols-2 gap-2 sm:grid-cols-4',
                                item: 'items-start rounded-xl p-3 has-data-[state=checked]:bg-primary/5',
                                wrapper: 'w-full items-start text-start',
                                label: 'flex flex-col items-start gap-2',
                                description: 'text-xs',
                            }"
                            data-prueba="alta-tipo-servicio"
                        >
                            <template #label="{ item }">
                                <span
                                    class="flex size-8 items-center justify-center rounded-lg"
                                    :class="TIPOS_SERVICIO[item.value as TipoServicio].clasesIcono"
                                >
                                    <UIcon
                                        :name="TIPOS_SERVICIO[item.value as TipoServicio].icono"
                                        class="size-4"
                                    />
                                </span>
                                <span class="font-semibold text-highlighted">{{ item.label }}</span>
                            </template>
                        </URadioGroup>
                    </UFormField>

                    <!-- 2 · Plan: solo los de ese tipo, con su precio. -->
                    <div
                        v-if="!estado.tipo_servicio"
                        class="flex flex-col gap-1 rounded-xl border border-default p-3 opacity-60"
                        aria-disabled="true"
                        data-prueba="plan-sin-tipo"
                    >
                        <span class="text-sm font-medium text-highlighted">Plan</span>
                        <span class="text-sm text-muted">Elige primero el tipo: los planes se filtran por él.</span>
                    </div>
                    <UFormField
                        v-else
                        name="plan_id"
                        label="Plan"
                        :hint="cargandoPlanes ? undefined : estado.tipo_servicio === 'iptv' ? 'solo los que ya están en Nodo' : `${itemsPlan.length} ${itemsPlan.length === 1 ? 'plan' : 'planes'} de ${nombreTipoEnPlanes(estado.tipo_servicio)}`"
                        required
                    >
                        <div
                            v-if="cargandoPlanes"
                            class="flex flex-col gap-2"
                        >
                            <USkeleton
                                v-for="n in 3"
                                :key="n"
                                class="h-14 w-full"
                            />
                        </div>
                        <UEmpty
                            v-else-if="!itemsPlan.length"
                            icon="i-lucide-gauge"
                            :title="`No hay planes de ${nombreTipoEnPlanes(estado.tipo_servicio)}`"
                            description="Crea el plan en Red → Planes con este tipo de servicio, o elige otro tipo."
                            variant="naked"
                        />
                        <URadioGroup
                            v-else
                            v-model="estado.plan_id"
                            :items="itemsPlan"
                            variant="card"
                            class="w-full"
                            :ui="{ fieldset: 'grid gap-2', item: 'rounded-xl has-data-[state=checked]:bg-primary/5', wrapper: 'flex-1' }"
                            data-prueba="alta-planes"
                        >
                            <template #label="{ item }">
                                <span class="flex items-baseline justify-between gap-3">
                                    <span class="font-semibold text-highlighted">{{ item.label }}</span>
                                    <span class="font-semibold tabular-nums text-highlighted">{{ item.precio }}</span>
                                </span>
                            </template>
                            <template #description="{ item }">
                                <span class="flex flex-col">
                                    <span>{{ item.description }}</span>
                                    <span v-if="item.partes">{{ item.partes }}</span>
                                    <span
                                        v-if="item.sinNodo"
                                        class="flex items-center gap-1 text-warning"
                                        data-prueba="plan-sin-nodo"
                                    >
                                        <UIcon
                                            name="i-lucide-clock"
                                            class="size-3.5"
                                        />
                                        Aún no está en Nodo: no se puede asignar
                                    </span>
                                </span>
                            </template>
                        </URadioGroup>
                    </UFormField>

                    <UAlert
                        v-if="planSinSincronizar"
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-clock"
                        title="Ese plan aún no está en Nodo"
                        :description="problema?.detail ?? 'Sincroniza el plan con Nodo o elige otro.'"
                        :actions="plan && puede('planes.ver') ? [{ label: 'Ir al plan', to: `/planes/${plan.id}`, color: 'neutral', variant: 'outline', trailingIcon: 'i-lucide-arrow-right' }] : []"
                        data-prueba="plan-sin-sincronizar"
                    />

                    <!-- 3 · Acceso a la TV (IPTV y mixto con IPTV): propuestos, editables o «Generar». -->
                    <section
                        v-if="planConIptv"
                        class="flex flex-col gap-4"
                        data-prueba="alta-iptv"
                    >
                        <div class="flex items-center justify-between gap-2">
                            <h3 class="text-sm font-semibold text-highlighted">
                                Acceso a la TV
                            </h3>
                            <span class="text-xs text-muted">lo usa la TV y la app</span>
                        </div>
                        <UFormField
                            name="iptv_usuario"
                            label="Usuario de TV"
                            help="4 a 32: minúsculas, números, punto, guion o guion bajo. No se repite en Nodo."
                            required
                        >
                            <div class="flex gap-2">
                                <UInput
                                    v-model="estado.iptv_usuario"
                                    class="min-w-0 flex-1 font-mono"
                                    autocomplete="off"
                                    data-prueba="alta-iptv-usuario"
                                    @blur="comprobarUsuarioIptv"
                                />
                                <UButton
                                    label="Generar"
                                    icon="i-lucide-dices"
                                    color="neutral"
                                    variant="outline"
                                    :loading="generandoUsuario"
                                    data-prueba="alta-iptv-generar-usuario"
                                    @click="generarUsuarioIptv"
                                />
                            </div>
                        </UFormField>
                        <UFormField
                            name="iptv_contrasena"
                            label="Contraseña de TV"
                            help="8 a 64 caracteres, sin espacios. Se guarda cifrada y viaja solo a Nodo."
                            required
                        >
                            <div class="flex gap-2">
                                <UInput
                                    v-model="estado.iptv_contrasena"
                                    class="min-w-0 flex-1 font-mono"
                                    autocomplete="new-password"
                                    data-prueba="alta-iptv-contrasena"
                                />
                                <UButton
                                    label="Generar"
                                    icon="i-lucide-dices"
                                    color="neutral"
                                    variant="outline"
                                    data-prueba="alta-iptv-generar-contrasena"
                                    @click="generarContrasenaIptv"
                                />
                            </div>
                        </UFormField>
                        <p class="text-xs text-muted">
                            El decodificador no se escribe aquí: queda como equipo del cliente cuando Nodo avisa que se activó, o cuando el técnico lo registra en Iris.
                        </p>
                    </section>

                    <!-- 3 · Cable: sin router ni IP; los televisores son informativos. -->
                    <section
                        v-if="esCable && estado.plan_id"
                        class="flex flex-col gap-4"
                        data-prueba="alta-cable"
                    >
                        <div class="flex items-center justify-between gap-2">
                            <h3 class="text-sm font-semibold text-highlighted">
                                Instalación
                            </h3>
                            <UBadge
                                label="Sin router"
                                icon="i-lucide-tv"
                                color="neutral"
                                variant="soft"
                                :class="['rounded-full', TIPOS_SERVICIO.cable.clases]"
                            />
                        </div>
                        <UAlert
                            color="neutral"
                            variant="subtle"
                            icon="i-lucide-info"
                            description="Sin router ni IP: la señal de cable llega por la fibra. Se corta y se reconecta desde la ONU (SmartOLT); la ONU se asigna al instalar, en la tarjeta «Equipo»."
                        />
                    </section>

                    <!-- 3 · Mixto: lo que incluye el paquete. -->
                    <section
                        v-if="estado.tipo_servicio === 'mixto' && plan"
                        class="flex flex-col gap-2"
                        data-prueba="alta-paquete"
                    >
                        <h3 class="text-sm font-semibold text-highlighted">
                            Lo que incluye el paquete
                        </h3>
                        <ul class="flex flex-col divide-y divide-default">
                            <li
                                v-for="parte in partesPaquete"
                                :key="parte.componente"
                                class="flex items-center gap-3 py-2"
                            >
                                <TipoServicioBadge :tipo="parte.componente" />
                                <span class="flex min-w-0 flex-1 flex-col">
                                    <span class="text-sm font-semibold text-highlighted">{{ parte.titulo }}</span>
                                    <span class="text-xs text-muted">{{ parte.detalle }}</span>
                                </span>
                            </li>
                        </ul>
                        <p class="text-xs text-muted">
                            Un solo servicio y una sola factura. Si se atrasa, internet se limita y el cable y la TV se cortan juntos.
                        </p>
                    </section>

                    <UFormField
                        v-if="estado.plan_id && plan?.componentes?.includes('cable')"
                        name="puntos"
                        label="Televisores"
                        help="Informativo, para el técnico."
                    >
                        <UInputNumber
                            v-model="estado.puntos"
                            :min="0"
                            :max="999"
                            placeholder="3"
                            class="w-full sm:max-w-40"
                            data-prueba="alta-puntos"
                        />
                    </UFormField>

                    <!-- 3 · Conexión: el router donde está disponible el plan (no en cable). -->
                    <UFormField
                        v-if="estado.tipo_servicio && !esCable && estado.plan_id"
                        name="router_id"
                        label="Router"
                        help="El router donde se conecta el cliente: define las redes y el tipo de conexión. Solo salen los routers donde está el plan; uno sin IP libres no se puede elegir."
                        required
                    >
                        <div
                            v-if="cargandoRouters"
                            class="grid gap-2 sm:grid-cols-2"
                        >
                            <USkeleton
                                v-for="n in 2"
                                :key="n"
                                class="h-14 w-full"
                            />
                        </div>
                        <UEmpty
                            v-else-if="!routersDelPlan.length && !problemaCatalogo"
                            icon="i-lucide-router"
                            :title="routers.length ? 'El plan no está en ningún router activo' : 'No hay routers activos'"
                            :description="routers.length ? 'Agrega el plan a un router en Red → Planes, o elige otro plan.' : 'Registra un router en Red → Routers para poder dar de alta servicios.'"
                            variant="naked"
                        />
                        <ServicioRouterSelector
                            v-else
                            v-model="estado.router_id"
                            :routers="routersDelPlan"
                            :zonas="zonas"
                            :zona-cliente-id="cliente?.zona_id ?? null"
                        />
                    </UFormField>

                    <UFormField
                        name="nombre"
                        label="Nombre del servicio"
                        hint="Opcional"
                        help="Para distinguirlo: «Casa», «Negocio». El código (S-000412) lo pone el sistema al crearlo."
                    >
                        <UInput
                            v-model="estado.nombre"
                            placeholder="Casa, Negocio…"
                            maxlength="60"
                            class="w-full"
                        />
                    </UFormField>

                    <UAlert
                        v-if="routerSinRadius"
                        color="info"
                        variant="subtle"
                        icon="i-lucide-plug"
                        :title="`${router?.nombre ?? 'El router'} no usa RADIUS`"
                        description="Argos configura, limita y corta cada servicio por la API de RouterOS. PPPoE va como secret en el MikroTik: sin consumo de datos y los cambios rigen al reconectar."
                        data-prueba="router-sin-radius"
                    />
                    <PppoeLocalSinApiAlerta
                        v-if="faltanCredencialesApi && !credencialesRechazadas"
                        :router-id="estado.router_id || null"
                    />
                    <UFormField
                        v-if="router"
                        name="tipo_conexion"
                        label="Tipo de conexión"
                        :help="routerSinRadius && conPppoe ? AYUDA_PPPOE_SIN_RADIUS : 'Lo define el router: todos sus servicios lo usan. Se cambia en la ficha del router.'"
                    >
                        <div
                            class="flex items-start gap-3 rounded-md border border-default p-3"
                            data-prueba="tipo-conexion"
                        >
                            <UIcon
                                :name="TIPOS_CONEXION[estado.tipo_conexion].icono"
                                class="mt-0.5 size-5 shrink-0 text-primary"
                            />
                            <div class="flex min-w-0 flex-col gap-0.5">
                                <span class="text-sm font-medium text-highlighted">{{ TIPOS_CONEXION[estado.tipo_conexion].etiqueta }}</span>
                                <span class="text-xs text-muted">{{ TIPOS_CONEXION[estado.tipo_conexion].descripcion }}</span>
                            </div>
                        </div>
                    </UFormField>

                    <ServicioIpAlta
                        v-if="router"
                        v-model:modo="modoIp"
                        v-model:asignacion="estado.asignacion"
                        v-model:red-id="estado.red_id"
                        v-model:ipv4="estado.ipv4"
                        :redes="redes"
                        :router="router"
                        :tipo-conexion="estado.tipo_conexion"
                        :cargando="cargandoRouter"
                    >
                        <UCollapsible
                            v-model:open="avanzadoIpv6"
                            :unmount-on-hide="false"
                            class="flex flex-col gap-3"
                        >
                            <UButton
                                color="neutral"
                                variant="ghost"
                                size="sm"
                                icon="i-lucide-chevron-right"
                                class="self-start px-0"
                                :ui="{ leadingIcon: avanzadoIpv6 ? 'rotate-90 transition-transform motion-reduce:transition-none' : 'transition-transform motion-reduce:transition-none' }"
                                data-prueba="avanzado-ipv6"
                            >
                                Avanzado: IPv6
                                <span class="font-normal text-muted">· {{ textoIpv6 }}</span>
                            </UButton>
                            <template #content>
                                <section
                                    class="flex flex-col gap-4"
                                    data-prueba="alta-ipv6"
                                >
                                    <div class="flex flex-wrap items-center justify-between gap-2">
                                        <p class="text-xs text-muted">
                                            De fábrica la IPv6 sigue al plan.
                                        </p>
                                        <UButton
                                            v-if="!soloIpv4"
                                            :label="cambiarIpv6 ? 'Usar lo recomendado' : 'Cambiar'"
                                            :icon="cambiarIpv6 ? 'i-lucide-undo-2' : 'i-lucide-pencil'"
                                            color="neutral"
                                            variant="ghost"
                                            size="xs"
                                            data-prueba="cambiar-ipv6"
                                            @click="cambiarIpv6 = !cambiarIpv6; if (!cambiarIpv6) estado.ipv6_modo = conPppoe ? 'radius_servicio' : 'ninguno'"
                                        />
                                    </div>
                                    <p
                                        v-if="soloIpv4"
                                        class="text-sm text-muted"
                                    >
                                        {{ plan?.nombre ?? 'El plan' }} es solo IPv4: el servicio no recibe IPv6.
                                    </p>
                                    <template v-else-if="!cambiarIpv6">
                                        <p class="text-sm">
                                            <span class="font-medium text-highlighted">{{ ETIQUETAS_IPV6[estado.ipv6_modo] }}.</span>
                                            <span
                                                v-if="estado.ipv6_modo === 'radius_servicio'"
                                                class="text-muted"
                                            > Al conectarse recibe un /64 para el enlace con el router y un /{{ plan?.tamano_prefijo_delegado ?? 56 }} para su red, tomados de los pools IPv6 de {{ router?.nombre ?? 'el router' }}.</span>
                                            <span
                                                v-else-if="estado.ipv6_modo === 'ninguno'"
                                                class="text-muted"
                                            > Sin PPPoE la IPv6 automática no está disponible; usa «Cambiar» para un prefijo fijo.</span>
                                        </p>
                                        <UAlert
                                            v-if="estado.ipv6_modo === 'radius_servicio' && !bloques.length && puede('ipv6.ver') && estado.router_id"
                                            color="warning"
                                            variant="subtle"
                                            icon="i-lucide-triangle-alert"
                                            title="El router no tiene bloques IPv6"
                                            description="El servicio funcionará solo con IPv4 hasta que registres un bloque y sus pools en Red → Routers."
                                        />
                                    </template>
                                    <template v-else>
                                        <UFormField
                                            name="ipv6_modo"
                                            label="Modo IPv6"
                                        >
                                            <URadioGroup
                                                v-model="estado.ipv6_modo"
                                                :items="itemsIpv6"
                                                variant="card"
                                                class="w-full"
                                                :ui="{ fieldset: 'grid gap-2' }"
                                            />
                                        </UFormField>
                                        <UFormField
                                            v-if="estado.ipv6_modo === 'duid'"
                                            name="ipv6_duid"
                                            label="DUID del equipo"
                                            help="Identifica al router del cliente en DHCPv6; está en la configuración del equipo."
                                            required
                                        >
                                            <UInput
                                                v-model="estado.ipv6_duid"
                                                placeholder="00:03:00:01:4c:5e:0c:12:34:56"
                                                class="w-full font-mono"
                                            />
                                        </UFormField>
                                        <UFormField
                                            v-if="estado.ipv6_modo === 'estatico'"
                                            name="prefijo_delegado_v6"
                                            label="Prefijo delegado"
                                            help="El prefijo que usará la red del cliente."
                                            required
                                        >
                                            <UInput
                                                v-model="estado.prefijo_delegado_v6"
                                                placeholder="2001:db8:1000:100::/56"
                                                class="w-full font-mono"
                                            />
                                        </UFormField>
                                    </template>
                                </section>
                            </template>
                        </UCollapsible>
                    </ServicioIpAlta>

                    <UFormField
                        v-if="variasEmpresas"
                        name="empresa_id"
                        label="Empresa que factura"
                        :help="sugerencia.motivo && !empresaElegida ? `Sugerida ${sugerencia.motivo}.` : 'Las facturas de este servicio salen con el NIT de esta empresa.'"
                    >
                        <USelect
                            :model-value="empresaServicio === null ? undefined : String(empresaServicio)"
                            :items="itemsEmpresa"
                            placeholder="Elige la empresa"
                            class="w-full sm:max-w-sm"
                            data-prueba="empresa-servicio-nuevo"
                            @update:model-value="valor => empresaElegida = valor ? String(valor) : null"
                        />
                    </UFormField>
                </div>

                <!-- Red y acceso: IPv4, IPv6 y PPPoE o equipo -->
                <div
                    v-show="pasoActual === 'red'"
                    class="flex flex-col gap-6"
                >
                    <section
                        v-if="conPppoe && servidores.length"
                        class="flex flex-col gap-3"
                        data-prueba="alta-servidor-pppoe"
                    >
                        <h3 class="text-sm font-semibold text-highlighted">
                            Servidor PPPoE
                        </h3>
                        <p
                            v-if="servidores.length === 1"
                            class="text-sm text-muted"
                            data-prueba="servidor-unico"
                        >
                            <span class="font-medium text-highlighted">{{ servidores[0]?.nombre }}</span>: el único del router, queda elegido.
                        </p>
                        <UFormField
                            v-else
                            name="servidor_pppoe_id"
                            label="Servidor"
                            help="El router tiene varios: uno por VLAN. Elige por dónde entra el cliente."
                        >
                            <USelect
                                v-model="servidorSeleccion"
                                :items="itemsServidor"
                                class="w-full"
                                data-prueba="selector-servidor-pppoe"
                            />
                        </UFormField>
                        <p
                            class="flex items-center gap-1.5 text-xs text-muted"
                            data-prueba="gateway-servicio"
                        >
                            <UIcon
                                name="i-lucide-route"
                                class="size-3.5 shrink-0"
                            />
                            <span v-if="gatewayServicio">Gateway (local-address): <span class="font-mono text-default">{{ gatewayServicio }}</span>{{ gatewayDerivado ? `, ${MARCA_GATEWAY_DERIVADO}` : '' }}; sale de la red y no se escribe.</span>
                            <span v-else>Gateway (local-address): sale de la red del servidor al elegirlo.</span>
                        </p>
                    </section>

                    <section
                        v-if="conPppoe"
                        class="flex flex-col gap-4"
                    >
                        <h3 class="text-sm font-semibold text-highlighted">
                            Credenciales PPPoE
                        </h3>
                        <div class="grid gap-4 sm:grid-cols-2">
                            <UFormField
                                name="user_ppp"
                                label="Usuario PPP"
                                help="Generado a partir del nombre; puedes cambiarlo. Se configura en el equipo del cliente."
                                required
                            >
                                <UFieldGroup class="w-full">
                                    <UInput
                                        v-model="estado.user_ppp"
                                        autocomplete="off"
                                        class="w-full font-mono"
                                        @update:model-value="usuarioEditado = true"
                                    />
                                    <UButton
                                        icon="i-lucide-refresh-cw"
                                        color="neutral"
                                        variant="outline"
                                        aria-label="Generar otro usuario"
                                        @click="regenerarUsuario"
                                    />
                                </UFieldGroup>
                            </UFormField>

                            <UFormField
                                name="pass_ppp"
                                label="Contraseña PPP"
                                help="Visible para dictarla en la instalación."
                                required
                            >
                                <UFieldGroup class="w-full">
                                    <UInput
                                        v-model="estado.pass_ppp"
                                        autocomplete="off"
                                        class="w-full font-mono"
                                    />
                                    <UButton
                                        icon="i-lucide-refresh-cw"
                                        color="neutral"
                                        variant="outline"
                                        aria-label="Generar otra contraseña"
                                        @click="regenerarClave"
                                    />
                                    <UButton
                                        icon="i-lucide-copy"
                                        color="neutral"
                                        variant="outline"
                                        aria-label="Copiar contraseña"
                                        @click="copiar(estado.pass_ppp, 'Contraseña')"
                                    />
                                </UFieldGroup>
                            </UFormField>
                        </div>
                    </section>

                    <section
                        v-else
                        class="flex flex-col gap-4"
                        data-prueba="paso-equipo"
                    >
                        <h3 class="text-sm font-semibold text-highlighted">
                            Equipo del cliente
                        </h3>
                        <p class="text-sm text-muted">
                            Sin PPPoE no hay usuario ni contraseña: el router identifica al cliente por su IP{{ estado.tipo_conexion === 'dhcp_fija' ? ' y su MAC' : '' }}.
                        </p>
                        <div class="grid gap-4 sm:grid-cols-2">
                            <UFormField
                                name="mac"
                                label="MAC del equipo"
                                :required="estado.tipo_conexion === 'dhcp_fija' || estado.amarre_ip_mac"
                                :help="estado.tipo_conexion === 'dhcp_fija' ? 'El lease estático del router se crea con esta MAC.' : 'Obligatoria si amarras la IP a la MAC.'"
                            >
                                <UInput
                                    v-model="estado.mac"
                                    placeholder="4C:5E:0C:12:34:56"
                                    class="w-full font-mono"
                                    data-prueba="mac-wisp"
                                />
                            </UFormField>
                            <UFormField
                                name="amarre_ip_mac"
                                label="Amarre IP-MAC"
                                help="ARP estático en el router: solo esa MAC puede usar la IP."
                            >
                                <UCheckbox
                                    v-model="estado.amarre_ip_mac"
                                    label="Amarrar la IP a la MAC"
                                    data-prueba="amarre-ip-mac"
                                />
                            </UFormField>
                        </div>
                    </section>
                </div>

                <!-- Instalación y cobro -->
                <div
                    v-show="pasoActual === 'instalacion'"
                    class="flex flex-col gap-6"
                >
                    <UFormField
                        name="estado_inicial"
                        :help="nacePendiente
                            ? 'Queda con usuario PPPoE, IP y plan para configurar el equipo, sin navegar ni facturar. La facturación arranca al usar «Activar instalación» en la ficha del servicio.'
                            : 'El servicio nace activo: navega en cuanto el equipo se conecte y se factura desde hoy.'"
                    >
                        <USwitch
                            v-model="nacePendiente"
                            label="Pendiente de instalación"
                            description="Actívalo si el técnico todavía no ha instalado el equipo."
                            data-prueba="nace-pendiente"
                        />
                    </UFormField>

                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            name="fecha_instalacion"
                            label="Fecha de instalación"
                            hint="Opcional"
                            help="Con ciclo de aniversario, la facturación toma este día."
                        >
                            <CampoFecha
                                v-model="estado.fecha_instalacion"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            v-if="conPppoe"
                            name="mac"
                            label="MAC del equipo"
                            hint="Opcional"
                        >
                            <UInput
                                v-model="estado.mac"
                                placeholder="4C:5E:0C:12:34:56"
                                class="w-full font-mono"
                            />
                        </UFormField>
                    </div>

                    <section
                        class="flex flex-col gap-4"
                        data-prueba="alta-ubicacion-contacto"
                    >
                        <h3 class="text-sm font-semibold text-highlighted">
                            Ubicación y contacto en sitio
                        </h3>
                        <div class="grid gap-4 sm:grid-cols-2">
                            <UFormField
                                name="direccion"
                                label="Dirección de instalación"
                                help="Por defecto, la del cliente."
                                class="sm:col-span-2"
                            >
                                <UInput
                                    v-model="estado.direccion"
                                    class="w-full"
                                />
                            </UFormField>
                            <UFormField
                                name="referencia"
                                label="Referencia"
                                hint="Opcional"
                                help="Cómo llegar: lo lee el técnico en la orden. Por defecto, la del cliente."
                                class="sm:col-span-2"
                            >
                                <UTextarea
                                    v-model="estado.referencia"
                                    :rows="2"
                                    :maxlength="300"
                                    autoresize
                                    placeholder="Casa verde frente a la iglesia"
                                    class="w-full"
                                    data-prueba="alta-referencia"
                                />
                            </UFormField>
                            <UFormField
                                name="coordenadas"
                                label="Coordenadas"
                                hint="Opcional"
                                help="Para la visita del técnico."
                                class="sm:col-span-2"
                            >
                                <UInput
                                    v-model="estado.coordenadas"
                                    placeholder="14.6349,-90.5069"
                                    icon="i-lucide-locate"
                                    class="w-full"
                                />
                            </UFormField>
                            <UFormField
                                name="contacto_nombre"
                                label="Contacto en sitio"
                                hint="Opcional"
                                help="Quién recibe al técnico, si no es el cliente."
                            >
                                <UInput
                                    v-model="estado.contacto_nombre"
                                    :maxlength="200"
                                    icon="i-lucide-user-round"
                                    class="w-full"
                                    data-prueba="alta-contacto-nombre"
                                />
                            </UFormField>
                            <UFormField
                                name="contacto_telefono"
                                label="Teléfono del contacto"
                                hint="Opcional"
                            >
                                <UInput
                                    v-model="estado.contacto_telefono"
                                    type="tel"
                                    inputmode="tel"
                                    placeholder="5512 3344"
                                    icon="i-lucide-phone"
                                    class="w-full"
                                    data-prueba="alta-contacto-telefono"
                                />
                            </UFormField>
                        </div>
                    </section>

                    <USeparator />

                    <div class="flex flex-col gap-4">
                        <UFormField
                            v-if="puede('plantillas.ver')"
                            name="plantilla_facturacion_id"
                            label="Plantilla de facturación"
                            help="Define el día de cobro, los días de gracia, la mora y cuándo se limita o se corta."
                        >
                            <USelect
                                v-model="estado.plantilla_facturacion_id"
                                :items="itemsPlantilla"
                                class="w-full"
                            />
                        </UFormField>

                        <dl
                            v-if="plantilla"
                            class="grid grid-cols-2 gap-x-6 gap-y-3 rounded-md border border-default p-3"
                            :class="compacto ? '' : 'sm:grid-cols-4'"
                        >
                            <DatoFicha
                                etiqueta="Ciclo"
                                :valor="plantilla.ciclo === 'dia_fijo' ? `Día ${plantilla.dia} de cada mes` : 'Aniversario de instalación'"
                            />
                            <DatoFicha
                                etiqueta="Gracia"
                                :valor="`${plantilla.dias_gracia} días`"
                            />
                            <DatoFicha
                                etiqueta="Limita / corta con"
                                :valor="`${plantilla.facturas_para_limitar} / ${plantilla.facturas_para_cortar} avisos vencidos`"
                            />
                            <DatoFicha
                                etiqueta="Mora"
                                :valor="plantilla.mora_tipo === 'ninguna' ? 'Sin mora' : plantilla.mora_tipo === 'fija' ? formatearQuetzales(plantilla.mora_valor) : `${plantilla.mora_valor} %`"
                            />
                        </dl>
                    </div>

                    <UCollapsible
                        v-model:open="conExcepciones"
                        class="flex flex-col gap-4"
                    >
                        <UButton
                            label="Excepciones: precio especial y firewall"
                            :trailing-icon="conExcepciones ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                            color="neutral"
                            variant="ghost"
                            class="self-start"
                            data-prueba="abrir-excepciones"
                        />
                        <template #content>
                            <div class="grid gap-4 pt-2 sm:grid-cols-2">
                                <UFormField
                                    name="costo_override"
                                    label="Precio especial"
                                    hint="Opcional"
                                    :help="plan ? `Vacío = precio del plan (${formatearQuetzales(plan.precio)}).` : 'Vacío = precio del plan.'"
                                >
                                    <UInput
                                        v-model="estado.costo_override"
                                        inputmode="decimal"
                                        placeholder="Usar precio del plan"
                                        class="w-full"
                                    >
                                        <template #leading>
                                            <span class="text-sm text-muted">Q</span>
                                        </template>
                                    </UInput>
                                </UFormField>

                                <UFormField
                                    name="excluir_firewall"
                                    label="Firewall"
                                    help="No aplicar las reglas de corte del router a este servicio."
                                >
                                    <USwitch
                                        v-model="estado.excluir_firewall"
                                        label="Excluir del firewall"
                                    />
                                </UFormField>
                            </div>
                        </template>
                    </UCollapsible>
                </div>

                <!-- Resumen -->
                <div
                    v-show="pasoActual === 'resumen'"
                    class="flex flex-col gap-4"
                    data-prueba="resumen-alta"
                >
                    <UAlert
                        v-if="nacePendiente"
                        color="info"
                        variant="subtle"
                        icon="i-lucide-hard-hat"
                        title="Nace pendiente de instalación"
                        description="No navega ni se factura hasta que lo actives desde su ficha."
                    />
                    <section
                        v-for="grupo in [
                            { id: 'conexion' as const, titulo: 'Servicio' },
                            ...(esCable ? [] : [{ id: 'red' as const, titulo: conPppoe ? 'Red y PPPoE' : 'Red y equipo' }]),
                            { id: 'instalacion' as const, titulo: 'Instalación y cobro' },
                        ]"
                        :key="grupo.id"
                        class="flex flex-col gap-3 rounded-md border border-default p-3"
                    >
                        <div class="flex items-center justify-between gap-2">
                            <h3 class="text-sm font-semibold text-highlighted">
                                {{ grupo.titulo }}
                            </h3>
                            <UButton
                                label="Cambiar"
                                icon="i-lucide-pencil"
                                color="neutral"
                                variant="ghost"
                                size="xs"
                                :aria-label="`Cambiar ${grupo.titulo.toLowerCase()}`"
                                @click="irA(grupo.id)"
                            />
                        </div>
                        <dl
                            v-if="grupo.id === 'conexion'"
                            class="grid gap-x-6 gap-y-3 sm:grid-cols-2"
                        >
                            <DatoFicha
                                etiqueta="Cliente"
                                :valor="cliente?.nombre"
                            />
                            <DatoFicha
                                etiqueta="Tipo de servicio"
                                data-prueba="resumen-tipo"
                            >
                                <TipoServicioBadge
                                    v-if="estado.tipo_servicio"
                                    :tipo="estado.tipo_servicio"
                                />
                            </DatoFicha>
                            <DatoFicha
                                etiqueta="Plan"
                                :valor="plan ? `${plan.nombre} · ${detallePlan(plan)}` : null"
                            />
                            <DatoFicha
                                v-if="estado.puntos !== null"
                                etiqueta="Televisores"
                                :valor="String(estado.puntos)"
                            />
                            <template v-if="!esCable">
                                <DatoFicha
                                    etiqueta="Router"
                                    :valor="router?.nombre"
                                />
                                <DatoFicha
                                    etiqueta="Tipo de conexión"
                                    :valor="TIPOS_CONEXION[estado.tipo_conexion].etiqueta"
                                />
                                <DatoFicha
                                    etiqueta="IPv4"
                                    :valor="textoIpv4"
                                    :mono="modoIp === 'fija'"
                                    data-prueba="resumen-ipv4"
                                />
                                <DatoFicha
                                    etiqueta="IPv6"
                                    :valor="textoIpv6"
                                />
                            </template>
                            <DatoFicha
                                v-else
                                etiqueta="Router"
                                valor="Sin router: por la fibra (ONU)"
                            />
                            <DatoFicha
                                v-if="variasEmpresas"
                                etiqueta="Empresa que factura"
                                :valor="empresaServicio === null ? 'La sugerida por el sistema' : nombreEmpresa(empresaServicio)"
                            />
                        </dl>
                        <dl
                            v-else-if="grupo.id === 'red'"
                            class="grid gap-x-6 gap-y-3 sm:grid-cols-2"
                        >
                            <DatoFicha
                                v-if="conPppoe && servidores.length"
                                etiqueta="Servidor PPPoE"
                                :valor="servidorElegido ? `${servidorElegido.nombre}${gatewayServicio ? ` · gateway ${gatewayServicio}` : ''}` : 'Lo elige Argos por la red'"
                            />
                            <template v-if="conPppoe">
                                <DatoFicha
                                    etiqueta="Usuario PPP"
                                    :valor="estado.user_ppp"
                                    mono
                                />
                                <DatoFicha
                                    etiqueta="Contraseña PPP"
                                    :valor="estado.pass_ppp"
                                    mono
                                />
                            </template>
                            <template v-else>
                                <DatoFicha
                                    etiqueta="MAC"
                                    :valor="estado.mac || 'Sin MAC'"
                                    mono
                                />
                                <DatoFicha
                                    etiqueta="Amarre IP-MAC"
                                    :valor="estado.amarre_ip_mac ? 'Sí (ARP estático)' : 'No'"
                                />
                            </template>
                        </dl>
                        <dl
                            v-else
                            class="grid gap-x-6 gap-y-3 sm:grid-cols-2"
                        >
                            <DatoFicha
                                etiqueta="Estado inicial"
                                data-prueba="resumen-estado-inicial"
                            >
                                <EstadoServicioBadge
                                    :estado="estado.estado_inicial"
                                    size="sm"
                                />
                            </DatoFicha>
                            <DatoFicha
                                etiqueta="Precio mensual"
                                :valor="formatearQuetzales(precioEfectivo)"
                            />
                            <DatoFicha
                                etiqueta="Plantilla"
                                :valor="puede('plantillas.ver') ? (plantilla?.nombre ?? 'Sin plantilla') : 'La plantilla por defecto'"
                            />
                            <DatoFicha
                                etiqueta="Dirección"
                                :valor="estado.direccion"
                            />
                            <DatoFicha
                                v-if="estado.referencia.trim()"
                                etiqueta="Referencia"
                                :valor="estado.referencia"
                            />
                            <DatoFicha
                                v-if="estado.contacto_nombre.trim() || estado.contacto_telefono.trim()"
                                etiqueta="Contacto en sitio"
                                :valor="[estado.contacto_nombre.trim(), estado.contacto_telefono.trim()].filter(Boolean).join(' · ')"
                                data-prueba="resumen-contacto"
                            />
                            <DatoFicha
                                v-if="estado.excluir_firewall"
                                etiqueta="Firewall"
                                valor="Excluido"
                            />
                        </dl>
                    </section>
                </div>
            </UPageCard>

            <!-- Resumen en vivo (escritorio, página completa) -->
            <aside
                v-if="!compacto"
                class="hidden flex-col gap-3 surface-card p-4 lg:sticky lg:top-4 lg:flex"
                aria-label="Resumen del servicio"
                data-prueba="resumen-vivo"
            >
                <h3 class="text-sm font-semibold text-highlighted">
                    Resumen
                </h3>
                <dl class="flex flex-col gap-3">
                    <DatoFicha
                        etiqueta="Cliente"
                        :valor="cliente?.nombre"
                    />
                    <DatoFicha
                        etiqueta="Router y plan"
                        :valor="router ? `${router.nombre}${plan ? ` · ${plan.nombre}` : ''}` : null"
                    />
                    <DatoFicha
                        etiqueta="IPv4"
                        :valor="textoIpv4"
                        mono
                    />
                    <DatoFicha
                        etiqueta="IPv6"
                        :valor="textoIpv6"
                    />
                    <DatoFicha
                        v-if="conPppoe"
                        etiqueta="Usuario PPP"
                        :valor="estado.user_ppp"
                        mono
                    />
                    <DatoFicha
                        etiqueta="Precio mensual"
                        :valor="precioEfectivo ? formatearQuetzales(precioEfectivo) : null"
                    />
                    <DatoFicha etiqueta="Estado inicial">
                        <EstadoServicioBadge
                            :estado="estado.estado_inicial"
                            size="sm"
                        />
                    </DatoFicha>
                </dl>
            </aside>
        </div>

        <div class="flex items-center justify-between gap-2">
            <UButton
                v-if="paso > 0"
                label="Anterior"
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="anterior"
            />
            <UButton
                v-else
                label="Cancelar"
                :icon="ICONOS.cancelar"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="emit('cancelar')"
            />

            <span
                class="hidden min-w-0 flex-1 truncate text-sm text-muted sm:block"
                data-prueba="alta-linea-resumen"
            >{{ lineaResumen }}</span>

            <div class="flex items-center gap-2">
                <UButton
                    v-if="paso < ultimo && alcanzado >= ultimo"
                    label="Ir al resumen"
                    color="neutral"
                    variant="outline"
                    class="hidden sm:inline-flex"
                    @click="irA('resumen')"
                />
                <UButton
                    v-if="paso < ultimo"
                    label="Siguiente"
                    trailing-icon="i-lucide-chevron-right"
                    @click="siguiente"
                />
                <UButton
                    v-else
                    type="submit"
                    label="Crear servicio"
                    class="glow-brand"
                    icon="i-lucide-check"
                    :loading="enviando"
                />
            </div>
        </div>
    </UForm>
</template>
