<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent, RadioGroupItem, SelectItem } from '@nuxt/ui'
import * as z from 'zod'

/**
 * «Agregar red» y «Editar red» en panel lateral (tablero `Redes1216AgregarRed`, aprobado por el PM el
 * 17 dic): `POST /routers/:id/redes-ipv4` (`redes.crear`) o `PUT /redes-ipv4/:id` (`redes.editar`,
 * con `version`).
 *
 * - Router: desde su ficha ya viene puesto; desde Direcciones IP es el primer campo.
 * - La calculadora rellena sola, al escribir la red, el gateway (primera utilizable), la primera IP
 *   (la siguiente) y la última, con la marca «Rellenado»; nunca pisa lo que la persona escribió, y al
 *   cambiar el tamaño solo recalcula lo que no tocó («Volver a rellenar todo»). «Dejar IPs al inicio
 *   para equipos» corre la primera IP.
 * - Red repetida o que se cruza: se avisa en el campo mientras se escribe (`GET /redes-ipv4/traslapes`)
 *   con el router y la otra red; no se rellena nada y «Agregar red» queda apagado.
 * - 409 `red_traslapada` al guardar (otra persona la agregó al mismo tiempo): el motivo arriba y en el
 *   campo, con «Abrir esa red».
 * - Editar con IPs que quedarían fuera (422 `ips_asignadas_fuera`): la lista de servicios y la marca
 *   en el campo del rango.
 */
const props = withDefaults(defineProps<{
    /** Router de la red: desde su ficha, fijo; desde Direcciones IP, el que viene elegido (o null). */
    routerId?: number | null
    routerNombre?: string | null
    /** Con routers (Direcciones IP), el router es el primer campo del panel y se puede cambiar. */
    routers?: Pick<RouterNas, 'id' | 'nombre'>[]
    /** Con red: edición. */
    red?: RedIpv4 | null
}>(), {
    routerId: null,
    routerNombre: null,
    routers: () => [],
    red: null,
})

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    guardado: [red: RedIpv4]
    /** «Abrir» una red del mismo router (la ficha la elige en su lista). */
    abrir: [redId: number]
}>()

const { puede } = usePermisos()
const isla = useIsla()

const IPV4 = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/
/** Como `cidrV4()` de la API: cada octeto de 0 a 255. */
const CIDR_V4 = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/([0-9]|[12][0-9]|3[0-2])$/
const ipOpcional = (ejemplo: string) => z.string().trim().refine(v => v === '' || IPV4.test(v), `Escribe una IPv4 como ${ejemplo}, o déjalo vacío`)

/** Espejo de `crearRedIpv4Validator` / `editarRedIpv4Validator` (más el router, que va en la ruta). */
const esquema = z.object({
    router: z.string().min(1, 'Elige el router de la red'),
    nombre: z.string().trim().max(100, 'Acorta el nombre: máximo 100 caracteres'),
    cidr: z.string().trim().regex(CIDR_V4, 'Escribe la red con su tamaño, como 10.20.12.0/24'),
    /** «Para qué es»: Clientes (pool), IP fija o pública (estático) o Gestión (`uso: gestion`). */
    tipo: z.enum(['estatico', 'pool', 'gestion']),
    gateway: ipOpcional('10.20.12.1'),
    rango_inicio: ipOpcional('10.20.12.2'),
    rango_fin: ipOpcional('10.20.12.254'),
    dns_primario: ipOpcional('1.1.1.1'),
    dns_secundario: ipOpcional('8.8.8.8'),
}).superRefine((datos, ctx) => {
    const calculo = calcularRedIpv4(datos.cidr)
    if (calculo.estado === 'bits_host') {
        ctx.addIssue({ code: 'custom', path: ['cidr'], message: `Escribe la red como ${calculo.sugerida} (sin bits de host)` })
    }
    if ((datos.rango_inicio === '') !== (datos.rango_fin === '')) {
        ctx.addIssue({ code: 'custom', path: [datos.rango_inicio ? 'rango_fin' : 'rango_inicio'], message: 'El rango lleva primera y última IP; déjalas vacías para usar toda la red' })
    }
})
type Entrada = z.input<typeof esquema>

type ParaQueEs = 'pool' | 'estatico' | 'gestion'

/** La opción de «Para qué es» de una red guardada. */
function paraQueEs(red: RedIpv4): ParaQueEs {
    if (tipoRed(red) === 'gestion') {
        return 'gestion'
    }
    return red.tipo === 'estatico' || tipoRed(red) === 'publica' ? 'estatico' : 'pool'
}

/**
 * `tipo` y `uso` de la API según «Para qué es»: Clientes = pool; IP fija o pública = estático (pública si
 * la dirección lo es); Gestión = estático de uso `gestion`. Sin cambiar la opción, la red conserva los suyos.
 */
function tipoYUso(para: ParaQueEs, cidr: string): { tipo: RedIpv4['tipo'], uso: TipoRed } {
    const red = actual.value
    if (red && paraQueEs(red) === para) {
        return { tipo: red.tipo, uso: tipoRed(red) }
    }
    if (para === 'gestion') {
        return { tipo: 'estatico', uso: 'gestion' }
    }
    if (para === 'estatico') {
        return { tipo: 'estatico', uso: esCidrPublico(cidr) ? 'publica' : 'clientes' }
    }
    return { tipo: 'pool', uso: 'clientes' }
}

function entradaDe(red: RedIpv4 | null): Entrada {
    return {
        router: red ? String(red.router_id) : (props.routerId ? String(props.routerId) : ''),
        nombre: red?.nombre ?? '',
        cidr: red?.cidr ?? '',
        tipo: red ? paraQueEs(red) : 'pool',
        gateway: red?.gateway ?? '',
        rango_inicio: red?.rango_inicio ?? '',
        rango_fin: red?.rango_fin ?? '',
        dns_primario: red?.dns_primario ?? '',
        dns_secundario: red?.dns_secundario ?? '',
    }
}

const formulario = useTemplateRef('formulario')
const estado = reactive<Entrada>(entradaDe(props.red))
const actual = shallowRef<RedIpv4 | null>(props.red)
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const editando = computed(() => actual.value !== null)
const masOpciones = ref(false)

const routerElegido = computed(() => Number(estado.router) || null)
const nombreRouter = computed(() => props.routers.find(r => r.id === routerElegido.value)?.nombre ?? props.routerNombre ?? (routerElegido.value ? `Router ${routerElegido.value}` : ''))
/** Desde la ficha del router: el panel vive en ella (sus «Abrir» y «Ver» eligen la red en su lista). */
const desdeFicha = computed(() => !props.routers.length)
/** El router viene puesto (desde su ficha o al editar): se muestra, no se elige. */
const routerFijo = computed(() => editando.value || desdeFicha.value)

/* Calculadora: lo último que puso en cada campo, para no pisar lo que la persona cambió a mano. */
const calculados = ref<Record<CampoCalculado, string>>({ gateway: '', rango_inicio: '', rango_fin: '' })
/** El CIDR con el que se abrió: abrir una red no rellena nada, solo cambiar su red. */
const cidrAbierto = ref('')
/** El tamaño de la red de antes, para «Cambiaste el tamaño de /24 a /23». */
const prefijoAnterior = ref<number | null>(null)
const calculo = computed(() => calcularRedIpv4(estado.cidr))

/* «Dejar IPs al inicio para equipos»: Ninguna, 10, 20 u Otra (con su número). */
const OTRA = -1
const reservaOpcion = ref<number>(0)
const reservaOtra = ref<number>(5)
const reserva = computed(() => (reservaOpcion.value === OTRA ? Math.max(0, Math.floor(reservaOtra.value || 0)) : reservaOpcion.value))
const itemsReserva = computed<PestanaItem[]>(() => [...RESERVAS_INICIO.map(r => ({ label: r.etiqueta, value: r.valor })), { label: 'Otra…', value: OTRA }])

/* Revisión de traslapes mientras se escribe (`GET /redes-ipv4/traslapes`). */
const traslapes = shallowRef<TraslapeRedIpv4[]>([])
const revisando = ref(false)
const revisado = ref(false)
const revisionFallida = ref(false)
/** La red con la que chocó el último guardado (extensión `traslape` del 409). */
const traslapeGuardado = shallowRef<TraslapeRedIpv4 | null>(null)
/** Motivo del último 409 `red_traslapada`, para la alerta de arriba (se va al cambiar la red). */
const rechazoGuardar = ref<string | null>(null)
let consultaTraslapes = 0
let esperaTraslapes: ReturnType<typeof setTimeout> | undefined

function reiniciar(red: RedIpv4 | null) {
    actual.value = red
    Object.assign(estado, entradaDe(red))
    problema.value = null
    cidrAbierto.value = estado.cidr.trim()
    const inicial = calcularRedIpv4(cidrAbierto.value)
    prefijoAnterior.value = inicial.estado === 'ok' ? inicial.prefijo : null
    calculados.value = valoresCalculados(inicial)
    traslapes.value = []
    revisado.value = false
    traslapeGuardado.value = null
    rechazoGuardar.value = null
    revisionFallida.value = false
    reservaOpcion.value = 0
    masOpciones.value = Boolean(red?.dns_primario || red?.dns_secundario)
}

watch(abierto, (valor) => {
    if (valor) {
        reiniciar(props.red)
    }
}, { immediate: true })

/** La red con la que choca lo escrito: lo de la API al guardar gana. */
const choque = computed(() => traslapeGuardado.value ?? traslapes.value[0] ?? null)
const cambioRed = computed(() => estado.cidr.trim() !== cidrAbierto.value)
/** ¿Repetida (igual) o se cruza? */
const tipoChoque = computed<'dup' | 'trasl' | null>(() => (choque.value && !traslapeGuardado.value ? (choque.value.relacion === 'igual' ? 'dup' : 'trasl') : null))

/** Rellena (o vacía, si la red choca) lo que la calculadora puso; lo escrito a mano no se toca. */
function recalcular() {
    if (!abierto.value || !cambioRed.value) {
        return
    }
    const actuales = { gateway: estado.gateway, rango_inicio: estado.rango_inicio, rango_fin: estado.rango_fin }
    if (tipoChoque.value || calculo.value.estado !== 'ok') {
        for (const campo of ['gateway', 'rango_inicio', 'rango_fin'] as const) {
            if (calculados.value[campo] !== '' && actuales[campo].trim() === calculados.value[campo]) {
                estado[campo] = ''
            }
        }
        calculados.value = { gateway: '', rango_inicio: '', rango_fin: '' }
        return
    }
    const { cambios, calculados: nuevos } = rellenarDesdeRed(actuales, calculados.value, calculo.value, reserva.value)
    Object.assign(estado, cambios)
    calculados.value = nuevos
}

watch(() => estado.cidr, () => {
    traslapeGuardado.value = null
    rechazoGuardar.value = null
    if (!abierto.value || !cambioRed.value) {
        traslapes.value = []
        revisado.value = false
        revisionFallida.value = false
        return
    }
    recalcular()
    void revisarTraslapes()
})
watch([tipoChoque, reserva], recalcular)

watch(calculo, (nuevo, anterior) => {
    if (anterior?.estado === 'ok') {
        prefijoAnterior.value = anterior.prefijo
    }
})

function revisarTraslapes() {
    clearTimeout(esperaTraslapes)
    const consulta = ++consultaTraslapes
    traslapes.value = []
    revisado.value = false
    revisionFallida.value = false
    const red = calculo.value
    if (red.estado !== 'ok' || !puede('redes.ver')) {
        revisando.value = false
        return
    }
    revisando.value = true
    esperaTraslapes = setTimeout(async () => {
        const resultado = await useRedesIpv4().traslapes(red.cidr, actual.value?.id)
        if (consulta !== consultaTraslapes) {
            return
        }
        revisando.value = false
        revisado.value = resultado.ok
        traslapes.value = resultado.ok ? resultado.data : []
        revisionFallida.value = !resultado.ok
    }, 350)
}
onBeforeUnmount(() => clearTimeout(esperaTraslapes))

/** El aviso del campo «Red». */
const avisoCidr = computed<string | undefined>(() => {
    if (traslapeGuardado.value) {
        const t = traslapeGuardado.value
        return t.router_nombre ? `Se cruza con ${t.cidr} de ${t.router_nombre}.` : `${textoTraslape(t)}.`
    }
    if (choque.value) {
        return avisoTraslape(choque.value, calculo.value.estado === 'ok' ? calculo.value.cidr : estado.cidr, routerElegido.value)
    }
    if (calculo.value.estado === 'bits_host') {
        return `¿Quisiste decir ${calculo.value.sugerida}?`
    }
    return undefined
})

/** «Libre: no se cruza con ninguna red de tus routers.» */
const libre = computed(() => cambioRed.value && calculo.value.estado === 'ok' && revisado.value && !traslapes.value.length && !traslapeGuardado.value)

function usarSugerida() {
    if (calculo.value.estado === 'bits_host') {
        estado.cidr = calculo.value.sugerida
    }
}

/** La otra red: en este router se elige en su lista; en otro, en Direcciones IP. */
function abrirRed(traslape: TraslapeRedIpv4) {
    if (traslape.red_id === null) {
        return
    }
    abierto.value = false
    if (traslape.router_id === routerElegido.value && desdeFicha.value) {
        emit('abrir', traslape.red_id)
        return
    }
    void navigateTo(enlaceTraslape(traslape) ?? '/red/ips')
}

/** «Editarla en su lugar»: el panel pasa a editar la red que ya existe. */
const cargandoOtra = ref(false)
async function editarEnSuLugar(traslape: TraslapeRedIpv4) {
    if (traslape.red_id === null) {
        return
    }
    cargandoOtra.value = true
    const resultado = await useRedesIpv4().ver(traslape.red_id)
    cargandoOtra.value = false
    if (resultado.ok) {
        reiniciar(resultado.data)
        return
    }
    problema.value = resultado.problema
}

/** Estado de cada campo que llena la calculadora: «Rellenado», escrito a mano o vacío. */
function origenCampo(campo: CampoCalculado): 'rellenado' | 'mano' | 'vacio' {
    const valor = estado[campo].trim()
    if (valor === '') {
        return 'vacio'
    }
    return cambioRed.value && valor === calculados.value[campo] ? 'rellenado' : (cambioRed.value ? 'mano' : 'vacio')
}

/** «Cambiaste el tamaño de /24 a /23: solo se recalculó lo que no tocaste.» */
const avisoMano = computed(() => {
    if (!cambioRed.value || calculo.value.estado !== 'ok' || tipoChoque.value) {
        return null
    }
    const aMano = (['gateway', 'rango_inicio', 'rango_fin'] as const).some(c => origenCampo(c) === 'mano')
    const algunoRellenado = (['gateway', 'rango_inicio', 'rango_fin'] as const).some(c => origenCampo(c) === 'rellenado')
    if (!aMano || !algunoRellenado) {
        return null
    }
    const antes = prefijoAnterior.value
    return antes !== null && antes !== calculo.value.prefijo
        ? `Cambiaste el tamaño de /${antes} a /${calculo.value.prefijo}: solo se recalculó lo que no tocaste.`
        : 'Cambiaste la red: solo se recalculó lo que no tocaste.'
})

function volverARellenar() {
    const todos = valoresCalculados(calculo.value, reserva.value)
    Object.assign(estado, todos)
    calculados.value = todos
}

const itemsTipo: RadioGroupItem[] = [
    { label: 'Clientes', value: 'pool', description: 'Se asigna sola al dar de alta' },
    { label: 'IP fija o pública', value: 'estatico', description: 'Se elige en el alta' },
    { label: 'Gestión', value: 'gestion', description: 'Antenas y equipos propios' },
]

const itemsRouter = computed<SelectItem[]>(() => props.routers.map(r => ({ label: r.nombre, value: String(r.id) })))

/** IPs que se entregan con el rango de ahora (sin el gateway si cae dentro). */
const entregadas = computed(() => {
    const red = calculo.value
    if (red.estado !== 'ok') {
        return null
    }
    const inicio = estado.rango_inicio.trim() || red.primera
    const fin = estado.rango_fin.trim() || red.ultima
    if (!inicio || !fin) {
        return null
    }
    const n = ipsEnRango(inicio, fin)
    if (n === null) {
        return null
    }
    const gw = ipv4ANumero(estado.gateway.trim() || red.gateway)
    const dentro = gw !== null && gw >= (ipv4ANumero(inicio) ?? 0) && gw <= (ipv4ANumero(fin) ?? 0)
    return Math.max(0, n - (dentro ? 1 : 0))
})

/** No se puede guardar: red vacía o inválida, con bits de host, repetida o que se cruza. */
const bloqueado = computed(() => calculo.value.estado !== 'ok' || tipoChoque.value !== null || Boolean(traslapeGuardado.value) || (!routerFijo.value && !estado.router))

const pie = computed(() => {
    if (rechazoGuardar.value || problema.value) {
        return 'Nada se guardó'
    }
    if (!estado.cidr.trim()) {
        return 'Escribe la red para seguir'
    }
    if (bloqueado.value) {
        return 'Corrige la red para seguir'
    }
    return entregadas.value === null ? '' : `Se entregan ${formatearEntero(entregadas.value)} IP a los clientes`
})

const cabecera = computed<{ titulo: string, descripcion: string, icono: string, tipo: 'info' | 'advertencia' | 'peligro' }>(() => {
    const router = nombreRouter.value
    if (editando.value) {
        return { titulo: `Editar ${actual.value?.cidr}`, descripcion: [router, actual.value?.nombre].filter(Boolean).join(' · '), icono: 'i-lucide-pencil', tipo: problema.value ? 'advertencia' : 'info' }
    }
    if (rechazoGuardar.value) {
        return { titulo: 'Agregar red IPv4', descripcion: `${router} · no se guardó`, icono: 'i-lucide-network', tipo: 'peligro' }
    }
    if (tipoChoque.value === 'dup') {
        return { titulo: 'Agregar red IPv4', descripcion: `${router} · la red ya existe`, icono: 'i-lucide-copy', tipo: 'advertencia' }
    }
    if (tipoChoque.value === 'trasl') {
        return { titulo: 'Agregar red IPv4', descripcion: `${router} · se cruza con otra`, icono: 'i-lucide-circles-overlap', tipo: 'advertencia' }
    }
    const resto = avisoMano.value ? 'respeta lo que escribes' : 'la calculadora rellena el resto'
    return { titulo: 'Agregar red IPv4', descripcion: router ? `${router} · ${resto}` : 'Elige el router y escribe la red', icono: 'i-lucide-network', tipo: 'info' }
})

/* 422 `ips_asignadas_fuera`: los servicios que quedarían fuera y, en cada campo, qué IPs deja fuera. */
const fuera = computed(() => (problema.value && codigoProblema(problema.value) === 'ips_asignadas_fuera' ? (problema.value.errors ?? []) : null))

function ipDe(mensaje: string): string {
    return mensaje.split(' ')[0] ?? mensaje
}

function marcarFuera(errores: NonNullable<Problem['errors']>) {
    const porCampo = new Map<string, string[]>()
    for (const e of errores) {
        const campo = e.field && e.field in estado ? e.field : 'rango_inicio'
        porCampo.set(campo, [...(porCampo.get(campo) ?? []), ipDe(e.message)])
    }
    formulario.value?.setErrors([...porCampo.entries()].map(([name, ips]) => ({
        name,
        message: `Deja fuera ${unirY(ips.slice(0, 5))}${ips.length > 5 ? ` y ${ips.length - 5} más` : ''}, que ${ips.length === 1 ? 'está' : 'están'} en uso.`,
    })))
}

async function recargar() {
    if (!actual.value) {
        return
    }
    const resultado = await useRedesIpv4().ver(actual.value.id)
    if (resultado.ok) {
        reiniciar(resultado.data)
        return
    }
    problema.value = resultado.problema
}

async function enviar(evento: FormSubmitEvent<z.output<typeof esquema>>) {
    if (bloqueado.value) {
        return
    }
    enviando.value = true
    problema.value = null
    rechazoGuardar.value = null
    const d = evento.data
    const datos = {
        nombre: d.nombre || null,
        cidr: d.cidr,
        ...tipoYUso(d.tipo, d.cidr),
        gateway: d.gateway || null,
        rango_inicio: d.rango_inicio || null,
        rango_fin: d.rango_fin || null,
        dns_primario: d.dns_primario || null,
        dns_secundario: d.dns_secundario || null,
    }
    const router = nombreRouter.value
    const resultado = actual.value
        ? await useRedesIpv4().editar(actual.value.id, { version: actual.value.version, ...datos })
        : await useRouters().agregarRed(Number(d.router), datos)
    enviando.value = false
    if (resultado.ok) {
        const red = resultado.data
        abierto.value = false
        emit('guardado', red)
        isla.avisarHecho(
            editando.value ? `Red ${red.cidr} guardada` : `Red ${red.cidr} agregada a ${router} · ${formatearEntero(red.ocupacion.libres)} IP libres`,
            desdeFicha.value ? { accion: { etiqueta: 'Ver', alElegir: () => emit('abrir', red.id), prueba: 'isla-ver-red' } } : {},
        )
        return
    }
    const codigo = codigoProblema(resultado.problema)
    if (codigo === 'red_traslapada') {
        traslapeGuardado.value = resultado.problema.traslape ?? null
        const t = traslapeGuardado.value
        rechazoGuardar.value = t?.router_nombre
            ? `${t.cidr} ya está en ${t.router_nombre}${t.nombre ? ` como «${t.nombre}»` : ''}. Nada se guardó.`
            : `${resultado.problema.errors?.[0]?.message ?? resultado.problema.detail ?? 'La red se cruza con otra red registrada'}. Nada se guardó.`
        if (!t) {
            formulario.value?.setErrors([{ name: 'cidr', message: resultado.problema.errors?.[0]?.message ?? resultado.problema.detail ?? 'La red se cruza con otra' }])
        }
        return
    }
    if (codigo === 'ips_asignadas_fuera') {
        marcarFuera(resultado.problema.errors ?? [])
        problema.value = resultado.problema
        return
    }
    if (codigo === 'red_gestion_con_servicios') {
        formulario.value?.setErrors([{ name: 'tipo', message: 'Tiene IPs en uso: una red de gestión no se entrega a clientes.' }])
        problema.value = resultado.problema
        return
    }
    const errores = codigo === 'validacion' || codigo === 'gateway_derivado_ocupado' || !codigo
        ? erroresDeFormulario(resultado.problema).map(e => (e.name === 'uso' ? { ...e, name: 'tipo' } : e))
        : []
    if (errores.length) {
        formulario.value?.setErrors(errores)
    }
    problema.value = resultado.problema
}

const FILAS_CALCULADORA = computed(() => {
    const red = calculo.value
    if (red.estado !== 'ok') {
        return []
    }
    const base = red.cidr.split('/')[0] ?? ''
    const broadcast = red.prefijo < 31 ? numeroAIpv4((ipv4ANumero(base) ?? 0) + red.total - 1) : '—'
    return [
        { etiqueta: 'Máscara', valor: red.mascara },
        { etiqueta: 'Primera utilizable', valor: red.gateway },
        { etiqueta: 'Última utilizable', valor: red.ultima ?? red.gateway },
        { etiqueta: 'Dirección de red', valor: red.prefijo < 31 ? base : '—' },
        { etiqueta: 'Broadcast', valor: broadcast },
        { etiqueta: 'Para clientes', valor: formatearEntero(Math.max(0, red.utilizables - 1)) },
    ]
})
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[33.75rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]', footer: 'flex-wrap items-center gap-2' }"
        data-prueba="panel-red"
    >
        <template #title>
            <ModalTitulo
                :texto="cabecera.titulo"
                :icono="cabecera.icono"
                :tipo="cabecera.tipo"
            />
        </template>
        <template #description>
            <span
                class="ps-13"
                data-prueba="panel-red-subtitulo"
            >{{ cabecera.descripcion }}</span>
        </template>

        <template #body>
            <UForm
                id="form-red-ipv4"
                ref="formulario"
                :schema="esquema"
                :state="estado"
                class="flex flex-col gap-4"
                data-prueba="form-red"
                @submit="enviar"
            >
                <UAlert
                    v-if="rechazoGuardar"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-octagon-x"
                    title="No se guardó: la red se cruza con otra."
                    :description="rechazoGuardar"
                    :actions="choque && choque.red_id !== null ? [{ label: 'Abrir esa red', icon: 'i-lucide-external-link', color: 'neutral', variant: 'outline', onClick: () => abrirRed(choque!) }] : undefined"
                    :ui="{ description: '[overflow-wrap:anywhere]' }"
                    role="alert"
                    data-prueba="red-rechazo"
                />
                <UAlert
                    v-else-if="problema && codigoProblema(problema) === 'conflicto_version'"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-git-compare"
                    title="Alguien más cambió esta red"
                    description="Tus cambios no se guardaron. Carga la versión actual y vuelve a aplicarlos."
                    :actions="[{ label: 'Recargar', icon: 'i-lucide-rotate-cw', color: 'warning', variant: 'outline', onClick: recargar }]"
                />
                <template v-else-if="fuera">
                    <UAlert
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-triangle-alert"
                        :title="`${fuera.length === 1 ? 'Hay 1 IP en uso que quedaría' : `Hay ${fuera.length} IPs en uso que quedarían`} fuera del rango.`"
                        description="No se guardó nada. Cambia la IP de estos servicios o deja el rango como estaba."
                        data-prueba="red-fuera"
                    />
                    <ul class="flex max-h-48 flex-col divide-y divide-(--ax-borde) overflow-y-auto rounded-2xl border border-(--ax-borde) text-xs">
                        <li
                            v-for="(e, i) in fuera.slice(0, 50)"
                            :key="i"
                            class="px-3.5 py-2"
                        >
                            <b class="font-mono text-highlighted">{{ ipDe(e.message) }}</b> · {{ e.message.slice(ipDe(e.message).length).trim() }}
                        </li>
                    </ul>
                </template>
                <ProblemaPools
                    v-else-if="problema"
                    :problema="problema"
                />

                <UFormField
                    label="Router"
                    name="router"
                    :required="!routerFijo"
                >
                    <div
                        v-if="routerFijo"
                        class="flex items-center gap-2 rounded-md bg-elevated/60 px-3 py-2 text-sm ring ring-(--ax-borde)"
                        data-prueba="red-router-fijo"
                    >
                        <UIcon
                            name="i-lucide-router"
                            class="size-4 text-muted"
                        />
                        <span class="flex-1 truncate text-highlighted">{{ nombreRouter }}</span>
                        <span class="text-xs text-muted">{{ desdeFicha && !editando ? 'desde su ficha' : 'su router' }}</span>
                    </div>
                    <USelect
                        v-else
                        v-model="estado.router"
                        :items="itemsRouter"
                        placeholder="Elige el router"
                        icon="i-lucide-router"
                        class="w-full"
                        data-prueba="red-router"
                    />
                </UFormField>

                <UFormField
                    label="Red"
                    name="cidr"
                    required
                    :error="avisoCidr"
                >
                    <UInput
                        v-model="estado.cidr"
                        placeholder="Escribe la red con su tamaño, como 10.20.12.0/24"
                        class="w-full font-mono"
                        :loading="revisando"
                        autocomplete="off"
                        data-prueba="red-cidr"
                    />
                    <template #help>
                        <span
                            v-if="libre"
                            class="flex items-center gap-1 text-success"
                            data-prueba="red-cidr-libre"
                        >
                            <UIcon
                                name="i-lucide-check"
                                class="size-3.5"
                            />Libre: no se cruza con ninguna red de tus routers.
                        </span>
                        <span v-else-if="!estado.cidr.trim()">Al escribirla, la calculadora rellena el gateway y el rango.</span>
                    </template>
                    <template
                        v-if="avisoCidr"
                        #error="{ error }"
                    >
                        <span
                            v-if="choque"
                            data-prueba="red-cidr-traslape"
                        >{{ error }}</span>
                        <span
                            v-else-if="calculo.estado === 'bits_host'"
                            data-prueba="red-cidr-sugerencia"
                        >
                            {{ error }}
                            <UButton
                                :label="`Usar ${calculo.sugerida}`"
                                size="xs"
                                variant="link"
                                class="p-0 align-baseline font-medium"
                                @click="usarSugerida"
                            />
                        </span>
                        <span v-else>{{ error }}</span>
                    </template>
                </UFormField>

                <div
                    v-if="tipoChoque === 'dup' && choque && choque.red_id !== null"
                    class="-mt-2 flex flex-wrap gap-2"
                    data-prueba="red-dup-acciones"
                >
                    <UButton
                        :label="`Abrir ${choque.cidr}`"
                        icon="i-lucide-external-link"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="rounded-full"
                        data-prueba="red-dup-abrir"
                        @click="abrirRed(choque)"
                    />
                    <UButton
                        v-if="puede('redes.editar')"
                        label="Editarla en su lugar"
                        :icon="ICONOS.editar"
                        color="neutral"
                        variant="ghost"
                        size="sm"
                        :loading="cargandoOtra"
                        data-prueba="red-dup-editar"
                        @click="editarEnSuLugar(choque)"
                    />
                </div>
                <div
                    v-if="tipoChoque === 'trasl' && choque?.siguiente_libre"
                    class="-mt-1 flex flex-wrap items-center gap-3 rounded-2xl bg-primary/5 px-3.5 py-2.5 ring ring-primary/20"
                    data-prueba="red-siguiente-libre"
                >
                    <UIcon
                        name="i-lucide-calculator"
                        class="size-4 shrink-0 text-primary"
                    />
                    <b class="min-w-0 flex-1 text-sm text-highlighted">La siguiente red libre del mismo tamaño es {{ choque.siguiente_libre }}.</b>
                    <UButton
                        :label="`Usar ${choque.siguiente_libre}`"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="rounded-full"
                        data-prueba="red-usar-siguiente"
                        @click="estado.cidr = choque.siguiente_libre!"
                    />
                </div>
                <p
                    v-if="tipoChoque"
                    class="flex items-start gap-1.5 rounded-xl border border-dashed border-(--ax-borde) px-3 py-2.5 text-xs text-default"
                    data-prueba="red-sin-rellenar"
                >
                    <UIcon
                        name="i-lucide-info"
                        class="mt-0.5 size-3.5 shrink-0"
                    />
                    {{ tipoChoque === 'dup' ? 'No se rellena nada mientras la red esté repetida: así no guardas otra vez lo mismo.' : 'No se rellena nada mientras la red se cruce con otra.' }}
                </p>
                <p
                    v-if="revisionFallida"
                    class="-mt-2 flex flex-wrap items-center gap-1 text-xs text-muted"
                    data-prueba="red-revision-fallida"
                >
                    <UIcon
                        name="i-lucide-circle-alert"
                        class="size-3.5"
                    />
                    No se pudo revisar si la red ya existe; al guardar se revisa otra vez.
                    <UButton
                        label="Reintentar"
                        size="xs"
                        variant="link"
                        class="p-0"
                        @click="revisarTraslapes"
                    />
                </p>

                <div
                    v-if="!tipoChoque && calculo.estado === 'ok' && (cambioRed || !editando)"
                    class="flex flex-col gap-2 rounded-2xl bg-primary/5 px-3.5 py-3 ring ring-primary/20"
                    data-prueba="red-calculadora"
                >
                    <div class="flex items-center gap-2 text-sm">
                        <UIcon
                            name="i-lucide-calculator"
                            class="size-4 text-primary"
                        />
                        <b class="flex-1 text-highlighted">Calculadora · <span class="font-mono">{{ calculo.cidr }}</span></b>
                        <span class="text-xs text-muted">{{ formatearEntero(calculo.utilizables) }} IP utilizables</span>
                    </div>
                    <dl class="grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-3">
                        <div
                            v-for="fila in FILAS_CALCULADORA"
                            :key="fila.etiqueta"
                            class="flex min-w-0 flex-col"
                        >
                            <dt class="text-xs text-muted">
                                {{ fila.etiqueta }}
                            </dt>
                            <dd class="truncate font-mono text-xs font-semibold text-highlighted">
                                {{ fila.valor }}
                            </dd>
                        </div>
                    </dl>
                </div>
                <p
                    v-else-if="!estado.cidr.trim() && !editando"
                    class="flex items-center gap-1.5 rounded-xl border border-dashed border-(--ax-borde) px-3 py-2.5 text-xs text-muted"
                >
                    <UIcon
                        name="i-lucide-calculator"
                        class="size-3.5"
                    />
                    La calculadora aparece aquí al escribir la red.
                </p>

                <UFormField
                    label="Para qué es"
                    name="tipo"
                    required
                >
                    <URadioGroup
                        v-model="estado.tipo"
                        :items="itemsTipo"
                        variant="card"
                        class="w-full"
                        :ui="{ fieldset: 'grid gap-2 sm:grid-cols-3', label: 'font-semibold', description: 'text-xs' }"
                        data-prueba="red-tipo"
                    />
                </UFormField>

                <UFormField
                    v-if="!tipoChoque"
                    label="Nombre"
                    name="nombre"
                >
                    <UInput
                        v-model="estado.nombre"
                        placeholder="Para reconocerla, como «Clientes Tecpán»"
                        class="w-full"
                        data-prueba="red-nombre"
                    />
                </UFormField>

                <UFormField
                    name="gateway"
                    :help="origenCampo('gateway') === 'mano' ? 'Lo escribiste tú: la calculadora no lo cambia.' : (estado.gateway ? 'La primera IP utilizable. Nunca se entrega a un servicio.' : 'Se rellena con la primera IP utilizable.')"
                >
                    <template #label>
                        <span class="flex items-center gap-1.5">Gateway
                            <UBadge
                                v-if="origenCampo('gateway') === 'rellenado'"
                                label="Rellenado"
                                icon="i-lucide-calculator"
                                color="info"
                                variant="subtle"
                                size="sm"
                                data-prueba="rellenado-gateway"
                            />
                        </span>
                    </template>
                    <UInput
                        v-model="estado.gateway"
                        placeholder="—"
                        class="w-full font-mono"
                        :disabled="Boolean(tipoChoque)"
                        autocomplete="off"
                        data-prueba="red-gateway"
                    />
                </UFormField>
                <div class="grid grid-cols-2 gap-3">
                    <UFormField
                        name="rango_inicio"
                        :help="origenCampo('rango_inicio') === 'mano' ? 'Lo escribiste tú.' : undefined"
                    >
                        <template #label>
                            <span class="flex items-center gap-1.5">Primera IP
                                <UBadge
                                    v-if="origenCampo('rango_inicio') === 'rellenado'"
                                    label="Rellenado"
                                    icon="i-lucide-calculator"
                                    color="info"
                                    variant="subtle"
                                    size="sm"
                                    data-prueba="rellenado-rango-inicio"
                                />
                            </span>
                        </template>
                        <UInput
                            v-model="estado.rango_inicio"
                            placeholder="—"
                            class="w-full font-mono"
                            :disabled="Boolean(tipoChoque)"
                            autocomplete="off"
                            data-prueba="red-rango-inicio"
                        />
                    </UFormField>
                    <UFormField
                        name="rango_fin"
                        :help="origenCampo('rango_fin') === 'mano' ? 'Lo escribiste tú.' : undefined"
                    >
                        <template #label>
                            <span class="flex items-center gap-1.5">Última IP
                                <UBadge
                                    v-if="origenCampo('rango_fin') === 'rellenado'"
                                    label="Rellenado"
                                    icon="i-lucide-calculator"
                                    color="info"
                                    variant="subtle"
                                    size="sm"
                                    data-prueba="rellenado-rango-fin"
                                />
                            </span>
                        </template>
                        <UInput
                            v-model="estado.rango_fin"
                            placeholder="—"
                            class="w-full font-mono"
                            :disabled="Boolean(tipoChoque)"
                            autocomplete="off"
                            data-prueba="red-rango-fin"
                        />
                    </UFormField>
                </div>

                <UAlert
                    v-if="avisoMano"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-info"
                    :description="avisoMano"
                    :actions="[{ label: 'Volver a rellenar todo', variant: 'link', color: 'info', onClick: volverARellenar }]"
                    data-prueba="red-aviso-mano"
                />

                <UFormField
                    v-if="!tipoChoque && !editando"
                    label="Dejar IPs al inicio para equipos"
                    help="Lo que queda fuera del rango no se entrega a clientes."
                >
                    <div class="flex flex-wrap items-center gap-2">
                        <Pestanas
                            v-model="reservaOpcion"
                            :items="itemsReserva"
                            etiqueta="IPs al inicio para equipos"
                            data-prueba="red-reserva"
                        />
                        <UInputNumber
                            v-if="reservaOpcion === OTRA"
                            v-model="reservaOtra"
                            :min="1"
                            :max="1000"
                            class="w-28"
                            aria-label="Cuántas IPs al inicio"
                            data-prueba="red-reserva-otra"
                        />
                    </div>
                </UFormField>

                <UCollapsible
                    v-if="!tipoChoque"
                    v-model:open="masOpciones"
                    class="flex flex-col gap-3"
                >
                    <UButton
                        :label="masOpciones ? 'Menos opciones' : 'Más opciones: DNS (de fábrica, los del router)'"
                        :icon="masOpciones ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                        variant="link"
                        size="sm"
                        class="self-start px-0"
                        data-prueba="red-mas-opciones"
                    />
                    <template #content>
                        <div class="grid grid-cols-2 gap-3 pt-3">
                            <UFormField
                                label="DNS primario"
                                name="dns_primario"
                            >
                                <UInput
                                    v-model="estado.dns_primario"
                                    placeholder="Los del router"
                                    class="w-full font-mono"
                                />
                            </UFormField>
                            <UFormField
                                label="DNS secundario"
                                name="dns_secundario"
                            >
                                <UInput
                                    v-model="estado.dns_secundario"
                                    placeholder="Los del router"
                                    class="w-full font-mono"
                                />
                            </UFormField>
                        </div>
                    </template>
                </UCollapsible>
            </UForm>
        </template>
        <template #footer>
            <span
                class="min-w-0 flex-1 text-xs text-muted"
                data-prueba="red-pie"
            >{{ pie }}</span>
            <UButton
                label="Cancelar"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="abierto = false"
            />
            <UButton
                type="submit"
                form="form-red-ipv4"
                :label="editando ? 'Guardar' : 'Agregar red'"
                :icon="editando ? 'i-lucide-save' : 'i-lucide-plus'"
                :loading="enviando"
                :disabled="bloqueado"
                class="rounded-full"
                data-prueba="red-guardar"
            />
        </template>
    </USlideover>
</template>
