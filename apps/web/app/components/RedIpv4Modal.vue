<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent, SelectItem } from '@nuxt/ui'
import * as z from 'zod'

/**
 * Agregar (`POST /routers/:id/redes-ipv4`, `redes.crear`) o editar (`PUT /redes-ipv4/:id`,
 * `redes.editar`, con `version`) una red IPv4: nombre, red, tipo, gateway, rango que se entrega y
 * DNS. Al achicar, la API rechaza si una IP en uso queda fuera y trae la lista (`ProblemaPools`).
 *
 * Reporte del PM (16 dic):
 * - Mientras se escribe el CIDR se revisa si la red ya está agregada o se cruza con otra
 *   (`GET /redes-ipv4/traslapes`) y se avisa en el mismo campo, con enlace a esa red.
 * - La calculadora (`calcularRedIpv4`) rellena gateway, primera y última IP; lo que la persona
 *   cambió a mano no se toca. Con bits de host ofrece «¿Quisiste decir …?».
 * - Al guardar, 409 `red_traslapada` va junto al campo con su motivo (antes salía como «Alguien
 *   más cambió esta red», el aviso del conflicto de versión).
 */
const props = withDefaults(defineProps<{
    routerId: number
    /** Con red: edición. */
    red?: RedIpv4 | null
}>(), {
    red: null,
})

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    guardado: [red: RedIpv4]
}>()

const toast = useToast()
const { puede } = usePermisos()

const IPV4 = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/
/** Como `cidrV4()` de la API: cada octeto de 0 a 255. */
const CIDR_V4 = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\/([0-9]|[12][0-9]|3[0-2])$/
const ipOpcional = (ejemplo: string) => z.string().trim().refine(v => v === '' || IPV4.test(v), `Escribe una IPv4 como ${ejemplo}, o déjalo vacío`)

/** Espejo de `crearRedIpv4Validator` / `editarRedIpv4Validator`. */
const esquema = z.object({
    nombre: z.string().trim().max(100, 'Acorta el nombre: máximo 100 caracteres'),
    cidr: z.string().trim().regex(CIDR_V4, 'Escribe la red con su tamaño, como 100.64.10.0/24'),
    tipo: z.enum(['estatico', 'pool']),
    gateway: ipOpcional('100.64.10.1'),
    rango_inicio: ipOpcional('100.64.10.10'),
    rango_fin: ipOpcional('100.64.10.250'),
    dns_primario: ipOpcional('1.1.1.1'),
    dns_secundario: ipOpcional('8.8.8.8'),
}).superRefine((datos, ctx) => {
    const calculo = calcularRedIpv4(datos.cidr)
    if (calculo.estado === 'bits_host') {
        ctx.addIssue({ code: 'custom', path: ['cidr'], message: `Escribe la red como ${calculo.sugerida} (sin bits de host)` })
    }
    if ((datos.rango_inicio === '') !== (datos.rango_fin === '')) {
        ctx.addIssue({ code: 'custom', path: [datos.rango_inicio ? 'rango_fin' : 'rango_inicio'], message: 'El rango lleva inicio y fin; déjalos vacíos para usar toda la red' })
    }
})
type Entrada = z.input<typeof esquema>

function entradaDe(red: RedIpv4 | null): Entrada {
    return {
        nombre: red?.nombre ?? '',
        cidr: red?.cidr ?? '',
        tipo: red?.tipo ?? 'pool',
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

/* Calculadora: lo último que puso en cada campo, para no pisar lo que la persona cambió a mano. */
const calculados = ref<Record<CampoCalculado, string>>({ gateway: '', rango_inicio: '', rango_fin: '' })
/** El CIDR con el que se abrió: abrir una red no rellena nada, solo cambiar su red. */
const cidrAbierto = ref('')
const calculo = computed(() => calcularRedIpv4(estado.cidr))

/* Revisión de traslapes mientras se escribe (`GET /redes-ipv4/traslapes`). */
const traslapes = shallowRef<TraslapeRedIpv4[]>([])
const revisando = ref(false)
const revisionFallida = ref(false)
/** La red con la que chocó el último guardado (extensión `traslape` del 409). */
const traslapeGuardado = shallowRef<TraslapeRedIpv4 | null>(null)
/** Motivo del último 409 `red_traslapada`: la alerta roja junto al botón (se va al cambiar la red). */
const rechazoGuardar = ref<string | null>(null)
let consultaTraslapes = 0
let esperaTraslapes: ReturnType<typeof setTimeout> | undefined

watch(abierto, (valor) => {
    if (valor) {
        actual.value = props.red
        Object.assign(estado, entradaDe(props.red))
        problema.value = null
        cidrAbierto.value = estado.cidr.trim()
        calculados.value = valoresCalculados(calcularRedIpv4(cidrAbierto.value))
        traslapes.value = []
        traslapeGuardado.value = null
        rechazoGuardar.value = null
        revisionFallida.value = false
    }
}, { immediate: true })

watch(() => estado.cidr, (texto) => {
    traslapeGuardado.value = null
    rechazoGuardar.value = null
    const cidr = texto.trim()
    if (!abierto.value || cidr === cidrAbierto.value) {
        traslapes.value = []
        revisionFallida.value = false
        return
    }
    const { cambios, calculados: nuevos } = rellenarDesdeRed(
        { gateway: estado.gateway, rango_inicio: estado.rango_inicio, rango_fin: estado.rango_fin },
        calculados.value,
        calculo.value,
    )
    if (calculo.value.estado === 'ok') {
        Object.assign(estado, cambios)
        calculados.value = nuevos
    }
    void revisarTraslapes()
})

function revisarTraslapes() {
    clearTimeout(esperaTraslapes)
    const consulta = ++consultaTraslapes
    traslapes.value = []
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
        traslapes.value = resultado.ok ? resultado.data : []
        revisionFallida.value = !resultado.ok
    }, 350)
}
onBeforeUnmount(() => clearTimeout(esperaTraslapes))

/** El aviso del campo CIDR: la red con la que choca (lo de la API gana) o la red sin bits de host. */
const choque = computed(() => traslapeGuardado.value ?? traslapes.value[0] ?? null)
const avisoCidr = computed<string | undefined>(() => {
    if (choque.value) {
        return textoTraslape(choque.value)
    }
    if (calculo.value.estado === 'bits_host') {
        return `¿Quisiste decir ${calculo.value.sugerida}?`
    }
    return undefined
})

function cerrar() {
    abierto.value = false
}

function usarSugerida() {
    if (calculo.value.estado === 'bits_host') {
        estado.cidr = calculo.value.sugerida
    }
}

/** ¿Algún campo tiene todavía lo que puso la calculadora? */
const conCalculados = computed(() => (['gateway', 'rango_inicio', 'rango_fin'] as const)
    .some(campo => calculados.value[campo] !== '' && estado[campo].trim() === calculados.value[campo]))

const ayudaCidr = computed(() => {
    const red = calculo.value
    if (red.estado !== 'ok') {
        return 'La red con su tamaño, como 100.64.10.0/24.'
    }
    const resumen = `Máscara ${red.mascara} · ${red.total.toLocaleString('es-GT')} ${red.total === 1 ? 'IP' : 'IPs'} · ${red.utilizables.toLocaleString('es-GT')} ${red.utilizables === 1 ? 'utilizable' : 'utilizables'}.`
    return red.primera === null ? `${resumen} Una /32 es una sola IP: queda como gateway y no deja IPs para clientes.` : resumen
})

const itemsTipo: SelectItem[] = [
    { label: 'Pool (asignación automática)', value: 'pool', description: 'El sistema toma la siguiente IP libre al dar de alta un servicio.' },
    { label: 'Estático (IP fija por servicio)', value: 'estatico', description: 'Para IP públicas o reglas por IP: la IP se escribe en el alta.' },
]

async function recargar() {
    if (!actual.value) {
        return
    }
    const resultado = await useRedesIpv4().ver(actual.value.id)
    if (resultado.ok) {
        actual.value = resultado.data
        Object.assign(estado, entradaDe(resultado.data))
        problema.value = null
        return
    }
    problema.value = resultado.problema
}

async function enviar(evento: FormSubmitEvent<z.output<typeof esquema>>) {
    enviando.value = true
    problema.value = null
    rechazoGuardar.value = null
    const d = evento.data
    const datos = {
        nombre: d.nombre || null,
        cidr: d.cidr,
        tipo: d.tipo,
        gateway: d.gateway || null,
        rango_inicio: d.rango_inicio || null,
        rango_fin: d.rango_fin || null,
        dns_primario: d.dns_primario || null,
        dns_secundario: d.dns_secundario || null,
    }
    const resultado = actual.value
        ? await useRedesIpv4().editar(actual.value.id, { version: actual.value.version, ...datos })
        : await useRouters().agregarRed(props.routerId, datos)
    enviando.value = false
    if (resultado.ok) {
        abierto.value = false
        toast.add({ title: editando.value ? `Red ${resultado.data.cidr} guardada` : `Red ${resultado.data.cidr} agregada`, color: 'success', icon: 'i-lucide-circle-check' })
        emit('guardado', resultado.data)
        return
    }
    // Los rechazos con lista (IPs en uso fuera) van en el aviso, no junto a un campo.
    // 422 `gateway_derivado_ocupado` (quitar el gateway con un servicio en la primera IP) va junto al campo.
    // 409 `red_traslapada`: el motivo va solo junto al campo CIDR, con enlace a la red con la que choca.
    const codigo = codigoProblema(resultado.problema)
    if (codigo === 'red_traslapada') {
        traslapeGuardado.value = resultado.problema.traslape ?? null
        const motivo = traslapeGuardado.value
            ? textoTraslape(traslapeGuardado.value)
            : resultado.problema.errors?.[0]?.message ?? resultado.problema.detail ?? 'La red se traslapa con otra red registrada'
        if (!traslapeGuardado.value) {
            formulario.value?.setErrors([{ name: 'cidr', message: motivo }])
        }
        // Estilo «Combinado»: el motivo en el campo y, como bloquea el guardado, la alerta roja junto al botón.
        rechazoGuardar.value = motivo
        return
    }
    const errores = codigo === 'validacion' || codigo === 'gateway_derivado_ocupado' || !codigo ? erroresDeFormulario(resultado.problema) : []
    if (errores.length) {
        formulario.value?.setErrors(errores)
    }
    problema.value = resultado.problema
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        :title="editando ? `Editar red ${actual?.cidr}` : 'Agregar red IPv4'"
        description="Las IPs de los servicios salen de estas redes. Lo que quede fuera del rango se reserva para equipos propios."
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-xl' }"
    >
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
                    v-if="problema && codigoProblema(problema) === 'conflicto_version'"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-git-compare"
                    title="Alguien más cambió esta red"
                    description="Tus cambios no se guardaron. Carga la versión actual y vuelve a aplicarlos."
                    :actions="[{ label: 'Recargar', icon: 'i-lucide-rotate-cw', color: 'warning', variant: 'outline', onClick: recargar }]"
                />
                <ProblemaPools
                    v-else-if="problema"
                    :problema="problema"
                />

                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Red (CIDR)"
                        name="cidr"
                        required
                        :help="ayudaCidr"
                        :error="avisoCidr"
                    >
                        <UInput
                            v-model="estado.cidr"
                            placeholder="100.64.10.0/24"
                            class="w-full font-mono"
                            :loading="revisando"
                            data-prueba="red-cidr"
                        />
                        <template
                            v-if="avisoCidr"
                            #error="{ error }"
                        >
                            <span
                                v-if="choque"
                                data-prueba="red-cidr-traslape"
                            >
                                {{ error }}.
                                <ULink
                                    v-if="enlaceTraslape(choque)"
                                    :to="enlaceTraslape(choque)!"
                                    class="font-medium underline"
                                    @click="abierto = false"
                                >Ver {{ choque.cidr }}</ULink>
                            </span>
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
                        </template>
                    </UFormField>
                    <UFormField
                        label="Nombre"
                        name="nombre"
                        hint="Opcional"
                        help="Para reconocerla, como «Clientes zona norte»."
                    >
                        <UInput
                            v-model="estado.nombre"
                            class="w-full"
                        />
                    </UFormField>
                </div>
                <UFormField
                    label="Tipo"
                    name="tipo"
                    required
                >
                    <USelect
                        v-model="estado.tipo"
                        :items="itemsTipo"
                        class="w-full"
                    />
                </UFormField>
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
                <p
                    v-if="conCalculados"
                    class="-mb-2 flex items-center gap-1 text-xs text-muted"
                    data-prueba="red-calculado"
                >
                    <UIcon
                        name="i-lucide-calculator"
                        class="size-3.5"
                    />
                    Calculado de la red; puedes cambiarlo.
                </p>
                <UFormField
                    label="Gateway"
                    name="gateway"
                    hint="Opcional"
                    help="La puerta de enlace de los clientes: nunca se asigna a un servicio. Vacío: se usa la primera IP utilizable de la red."
                >
                    <UInput
                        v-model="estado.gateway"
                        placeholder="100.64.10.1"
                        class="w-full font-mono"
                        data-prueba="red-gateway"
                    />
                </UFormField>
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Rango: primera IP"
                        name="rango_inicio"
                        hint="Opcional"
                        help="Vacío = toda la red."
                    >
                        <UInput
                            v-model="estado.rango_inicio"
                            placeholder="100.64.10.10"
                            class="w-full font-mono"
                            data-prueba="red-rango-inicio"
                        />
                    </UFormField>
                    <UFormField
                        label="Rango: última IP"
                        name="rango_fin"
                        hint="Opcional"
                        help="Solo se entregan IPs dentro del rango."
                    >
                        <UInput
                            v-model="estado.rango_fin"
                            placeholder="100.64.10.250"
                            class="w-full font-mono"
                            data-prueba="red-rango-fin"
                        />
                    </UFormField>
                    <UFormField
                        label="DNS primario"
                        name="dns_primario"
                        hint="Opcional"
                    >
                        <UInput
                            v-model="estado.dns_primario"
                            placeholder="1.1.1.1"
                            class="w-full font-mono"
                        />
                    </UFormField>
                    <UFormField
                        label="DNS secundario"
                        name="dns_secundario"
                        hint="Opcional"
                    >
                        <UInput
                            v-model="estado.dns_secundario"
                            placeholder="8.8.8.8"
                            class="w-full font-mono"
                        />
                    </UFormField>
                </div>
                <UAlert
                    v-if="rechazoGuardar"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-octagon-x"
                    title="No se guardó la red"
                    :description="`${rechazoGuardar}. Escribe otra red o abre la que ya existe.`"
                    :actions="choque && enlaceTraslape(choque) ? [{ label: `Ver ${choque.cidr}`, icon: 'i-lucide-arrow-right', color: 'error', variant: 'outline', to: enlaceTraslape(choque)!, onClick: cerrar }] : undefined"
                    :ui="{ description: '[overflow-wrap:anywhere]' }"
                    role="alert"
                    data-prueba="red-rechazo"
                />
            </UForm>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    label="Cancelar"
                    :icon="ICONOS.cancelar"
                    color="neutral"
                    variant="ghost"
                    :disabled="enviando"
                    @click="abierto = false"
                />
                <UButton
                    type="submit"
                    form="form-red-ipv4"
                    :label="editando ? 'Guardar' : 'Agregar'"
                    :icon="editando ? 'i-lucide-save' : 'i-lucide-plus'"
                    :loading="enviando"
                    data-prueba="red-guardar"
                />
            </div>
        </template>
    </UModal>
</template>
