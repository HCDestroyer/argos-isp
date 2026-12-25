<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent, RadioGroupItem, SelectItem } from '@nuxt/ui'
import * as z from 'zod'

/**
 * Editar un router (`PUT /routers/:id`, `routers.editar`) con su `version`: nombre, host, IP del
 * NAS, seguridad, credenciales de la API y secreto RADIUS, zona, empresa sugerida, capacidad del
 * enlace y si está activo. Las credenciales nunca se muestran: vacías = no cambiar; para borrarlas a
 * propósito, `quitar_api_password` / `quitar_radius_secret`. Si el router está conectado por el
 * túnel, avisa antes de cambiar host o NAS. Un 409 ofrece cargar la
 * versión actual. La URL, el puerto y el TLS de la API se cambian en «Conexión de la API»; el modo
 * de colas, en «Control de velocidad».
 *
 * Modo de seguridad arriba (`utils/modoSeguridad.ts`): con «Sin RADIUS» (`api`) se ocultan la IP del
 * NAS y el secreto RADIUS. Al pasar un router de RADIUS a «Sin RADIUS», la IP del NAS se conserva
 * salvo que el operador marque «Quitar la IP del NAS» (entonces va `nas_ip: null`, como acepta A1).
 * Si el router tiene servicios PPPoE sin retirar, la API responde 422 `servicios_pppoe_en_router`
 * y aquí se listan con su enlace. Al volver de «Sin RADIUS» a RADIUS se avisa que el reconciliador
 * borra los secrets PPPoE de Argos (`contratos/pppoe-local.md` §9).
 *
 * Tipo de conexión (`contratos/tipo-conexion-router.md`): aquí solo cambia si ningún servicio del
 * router tendría que cambiar; si no, la API responde 422 `tipo_conexion_con_servicios` y se listan
 * con su enlace y la indicación de usar «Cambiar tipo de conexión» en la ficha (vista previa y
 * servicio por servicio).
 *
 * «Permitir clientes de otros NAS» (`permitir_otros_nas`, RADIUS-9 de A2): solo con RADIUS. Apagado (de
 * fábrica), otro router no puede autorizar ni reportar a los clientes de este.
 *
 * «Identificación del cliente cortado» (`corte_identificacion`, `contratos/corte-identificacion.md` §5
 * P1): obligatoria, muestra el valor actual. «Por código» necesita la API (usuario y una clave guardada o
 * escrita, sin «Borrar la clave»); si no, queda deshabilitado, y la API responde 422
 * `corte_codigo_sin_api` en el campo (también al borrar la clave de un router que ya está en código).
 */
const props = defineProps<{
    router: RouterNas
}>()

const abierto = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
    actualizado: [router: RouterNas]
}>()

const toast = useToast()
const { puede, enlace } = usePermisos()
const { conSelector: variasEmpresas, empresas } = useEmpresaActiva()

const KBPS = z.number().int('Escribe los kbps sin decimales').min(1, 'Escribe al menos 1 kbps, o déjalo vacío').max(100_000_000, 'Escribe como máximo 100 000 000 kbps').nullable()

/**
 * Espejo de `editarRouterValidator` en los campos de este formulario: la IP del NAS es obligatoria
 * solo si el router queda en `radius`.
 */
const esquema = z.object({
    modo_seguridad: z.enum(['radius', 'api']),
    tipo_conexion: z.enum(['pppoe', 'ip_estatica', 'dhcp_fija']),
    nombre: z.string().trim().min(2, 'Escribe un nombre de al menos 2 caracteres').max(100, 'Acorta el nombre: máximo 100 caracteres'),
    host: z.string().trim().min(1, 'Escribe el host o la IP con la que el panel llega a la API').max(255, 'Máximo 255 caracteres'),
    nas_ip: z.string().trim(),
    /** Solo con «Sin RADIUS» y una IP del NAS guardada: mandar `nas_ip: null`. */
    quitar_nas_ip: z.boolean(),
    api_usuario: z.string().trim().max(100, 'Máximo 100 caracteres'),
    api_password: z.string().max(200, 'Máximo 200 caracteres'),
    radius_secret: z.string().max(200, 'Máximo 200 caracteres'),
    empresa_sugerida_id: z.number().int().nullable(),
    zona_id: z.number().int().nullable(),
    quitar_api_password: z.boolean(),
    quitar_radius_secret: z.boolean(),
    capacidad_bajada_kbps: KBPS,
    capacidad_subida_kbps: KBPS,
    corte_identificacion: z.enum(['codigo', 'ip'], { error: MENSAJE_CORTE_OBLIGATORIO }),
    permitir_otros_nas: z.boolean(),
    activo: z.boolean(),
}).superRefine((datos, ctx) => {
    const error = errorNas(datos.modo_seguridad, datos.nas_ip)
    if (error) {
        ctx.addIssue({ code: 'custom', path: ['nas_ip'], message: error })
    }
})
type Entrada = z.input<typeof esquema>
type Salida = z.output<typeof esquema>

function entradaDe(router: RouterNas): Entrada {
    return {
        nombre: router.nombre,
        host: router.host,
        // null en un router sin RADIUS (modo api)
        nas_ip: router.nas_ip ?? '',
        quitar_nas_ip: false,
        modo_seguridad: router.modo_seguridad,
        tipo_conexion: router.tipo_conexion,
        api_usuario: router.api_usuario ?? '',
        api_password: '',
        radius_secret: '',
        empresa_sugerida_id: router.empresa_sugerida_id,
        zona_id: router.zona_id ?? null,
        quitar_api_password: false,
        quitar_radius_secret: false,
        capacidad_bajada_kbps: router.capacidad_bajada_kbps,
        capacidad_subida_kbps: router.capacidad_subida_kbps,
        corte_identificacion: router.corte_identificacion,
        permitir_otros_nas: router.permitir_otros_nas,
        activo: router.activo,
    }
}

const formulario = useTemplateRef('formulario')
const actual = shallowRef<RouterNas>(props.router)
const estado = reactive<Entrada>(entradaDe(props.router))
const guardando = ref(false)
const problema = ref<Problem | null>(null)
// 409 `router_duplicado` (A1) no es un conflicto de versión: el host, la API o la nas_ip ya son de otro router.
const duplicado = computed(() => esRouterDuplicado(problema.value))
const conflicto = computed(() => problema.value?.status === 409 && !duplicado.value)
// 422 `servicios_pppoe_en_router` (A1): no se puede pasar a «Sin RADIUS» con servicios PPPoE.
const pppoeEnRouter = computed(() => serviciosPppoeEnRouter(problema.value))
// 422 `tipo_conexion_con_servicios` (A1): con servicios de otro tipo, el tipo se cambia desde la ficha.
const conOtroTipo = computed(() => serviciosConOtroTipo(problema.value))
// 422 sin campos del formulario (p. ej. `router_unido` al reactivar un router unido, o
// `pppoe_local_requiere_api` en `router_id`) se explica arriba.
const sinCampos = computed(() => problema.value?.status === 422
    && !(problema.value.errors ?? []).some(e => Object.hasOwn(estado, e.field)))
const itemsTipo = computed<RadioGroupItem[]>(() => itemsTipoConexionRouter(estado.modo_seguridad === 'api'))
const cambiaTipo = computed(() => estado.tipo_conexion !== actual.value.tipo_conexion)

const conRadius = computed(() => estado.modo_seguridad === 'radius')
/** Pasa de RADIUS a «Sin RADIUS» en esta edición. */
const pasaASinRadius = computed(() => actual.value.modo_seguridad === 'radius' && estado.modo_seguridad === 'api')
/** Vuelve de «Sin RADIUS» a RADIUS: el reconciliador borra los secrets PPPoE de Argos (`pppoe-local.md` §9). */
const pasaARadius = computed(() => actual.value.modo_seguridad === 'api' && estado.modo_seguridad === 'radius')
/** Con «Sin RADIUS» y una IP del NAS guardada: se ofrece quitarla (por defecto se conserva). */
const ofreceQuitarNas = computed(() => !conRadius.value && Boolean(actual.value.nas_ip))

// Volver a RADIUS deshace «Quitar la IP del NAS».
watch(conRadius, (valor) => {
    if (valor) {
        estado.quitar_nas_ip = false
    }
})

function reiniciar(router: RouterNas) {
    actual.value = router
    Object.assign(estado, entradaDe(router))
    problema.value = null
}

/** IP del túnel WireGuard, si el router ya se conectó: `host` y `nas_ip` pasan a ser esa IP. */
const ipTunel = ref<string | null>(null)
const zonas = shallowRef<Zona[]>([])

async function cargarAuxiliares() {
    const [conexion, listaZonas] = await Promise.all([
        useRouters().conexion(props.router.id),
        puede('zonas.ver') ? useZonas().listar() : null,
    ])
    ipTunel.value = conexion.ok ? conexion.data.ip_tunel : null
    zonas.value = listaZonas?.ok ? listaZonas.data : []
}

watch(abierto, (valor) => {
    if (valor) {
        reiniciar(props.router)
        void cargarAuxiliares()
    }
}, { immediate: true })

const SIN_ZONA = 0
const itemsZona = computed<SelectItem[]>(() => [
    { label: 'Sin zona', value: SIN_ZONA },
    ...zonas.value.map(z => ({ label: z.nombre, value: z.id })),
])
const zona = computed({
    get: () => estado.zona_id ?? SIN_ZONA,
    set: (valor: number) => {
        estado.zona_id = valor === SIN_ZONA ? null : valor
    },
})
/** Cambiar host o NAS de un router conectado por túnel lo desconecta de Argos. */
const tocaTunel = computed(() => ipTunel.value !== null && (estado.host.trim() !== actual.value.host
    || (conRadius.value ? estado.nas_ip.trim() !== (actual.value.nas_ip ?? '') : estado.quitar_nas_ip)))

// Escribir una clave nueva y pedir borrarla a la vez no tiene sentido: se desmarca «quitar».
watch(() => estado.api_password, (valor) => {
    if (valor) {
        estado.quitar_api_password = false
    }
})
watch(() => estado.radius_secret, (valor) => {
    if (valor) {
        estado.quitar_radius_secret = false
    }
})

const itemsSeguridad: RadioGroupItem[] = (['radius', 'api'] as const).map(modo => ({
    label: MODOS_SEGURIDAD[modo].opcion,
    value: modo,
    description: MODOS_SEGURIDAD[modo].descripcion,
}))

/** La API queda con usuario y clave después de guardar (como `exigirApiSiCodigo` de A5). */
const conApi = computed(() => Boolean(estado.api_usuario.trim())
    && (Boolean(estado.api_password) || (actual.value.tiene_api_password && !estado.quitar_api_password)))
const itemsCorte = computed<RadioGroupItem[]>(() => itemsCorteIdentificacion(conApi.value, estado.corte_identificacion))
const ayudaCorte = computed(() => ayudaCorteIdentificacion(conApi.value, estado.corte_identificacion))
/** Pasa a código en esta edición: Argos reconcilia el router (`portal.config_cambiada` con `router_id`). */
const pasaACodigo = computed(() => actual.value.corte_identificacion !== 'codigo' && estado.corte_identificacion === 'codigo')
const sinApiParaCodigo = computed(() => estado.corte_identificacion === 'codigo' && !conApi.value)

const SIN_EMPRESA = 0
const itemsEmpresa = computed<SelectItem[]>(() => [
    { label: 'Sin empresa sugerida', value: SIN_EMPRESA },
    ...empresas.value.map(e => ({ label: e.nombre_comercial, value: e.id })),
])
const empresaSugerida = computed({
    get: () => estado.empresa_sugerida_id ?? SIN_EMPRESA,
    set: (valor: number) => {
        estado.empresa_sugerida_id = valor === SIN_EMPRESA ? null : valor
    },
})

/** Solo lo que cambió (más `version`); las credenciales solo si se escribió una nueva. */
function cambios(datos: Salida): CambiosRouter {
    const anterior = actual.value
    const salida: CambiosRouter = { version: anterior.version }
    if (datos.nombre !== anterior.nombre) salida.nombre = datos.nombre
    if (datos.host !== anterior.host) salida.host = datos.host
    // Con RADIUS, la IP escrita si cambió; sin RADIUS, null solo si el operador decidió quitarla.
    if (datos.modo_seguridad === 'radius' && datos.nas_ip !== (anterior.nas_ip ?? '')) salida.nas_ip = datos.nas_ip
    if (datos.modo_seguridad === 'api' && datos.quitar_nas_ip && anterior.nas_ip) salida.nas_ip = null
    if (datos.modo_seguridad !== anterior.modo_seguridad) salida.modo_seguridad = datos.modo_seguridad
    if (datos.tipo_conexion !== anterior.tipo_conexion) salida.tipo_conexion = datos.tipo_conexion
    if ((datos.api_usuario || null) !== anterior.api_usuario) salida.api_usuario = datos.api_usuario || null
    if (datos.api_password) salida.api_password = datos.api_password
    else if (datos.quitar_api_password) salida.quitar_api_password = true
    // El secreto solo se ve (y se cambia) con RADIUS.
    if (datos.modo_seguridad === 'radius' && datos.radius_secret) salida.radius_secret = datos.radius_secret
    else if (datos.modo_seguridad === 'radius' && datos.quitar_radius_secret) salida.quitar_radius_secret = true
    if ((datos.zona_id ?? null) !== (anterior.zona_id ?? null)) salida.zona_id = datos.zona_id
    if (variasEmpresas.value && datos.empresa_sugerida_id !== anterior.empresa_sugerida_id) salida.empresa_sugerida_id = datos.empresa_sugerida_id
    if (datos.capacidad_bajada_kbps !== anterior.capacidad_bajada_kbps) salida.capacidad_bajada_kbps = datos.capacidad_bajada_kbps
    if (datos.capacidad_subida_kbps !== anterior.capacidad_subida_kbps) salida.capacidad_subida_kbps = datos.capacidad_subida_kbps
    if (datos.corte_identificacion !== anterior.corte_identificacion) salida.corte_identificacion = datos.corte_identificacion
    // RADIUS-9 (A2): solo cuenta con RADIUS; sin RADIUS no hay NAS que pregunte
    if (datos.modo_seguridad === 'radius' && datos.permitir_otros_nas !== anterior.permitir_otros_nas) salida.permitir_otros_nas = datos.permitir_otros_nas
    if (datos.activo !== anterior.activo) salida.activo = datos.activo
    return salida
}

async function recargar() {
    const resultado = await useRouters().ver(actual.value.id)
    if (resultado.ok) {
        reiniciar(resultado.data)
        emit('actualizado', resultado.data)
        return
    }
    problema.value = resultado.problema
}

async function guardar(evento: FormSubmitEvent<Salida>) {
    guardando.value = true
    problema.value = null
    const resultado = await useRouters().editar(actual.value.id, cambios(evento.data))
    guardando.value = false
    if (!resultado.ok) {
        // Los `servicios.<id>` de `servicios_pppoe_en_router` no son campos: se listan arriba.
        const errores = serviciosPppoeEnRouter(resultado.problema) || serviciosConOtroTipo(resultado.problema) ? [] : erroresDeFormulario(resultado.problema)
        if (errores.length) {
            formulario.value?.setErrors(errores)
        }
        problema.value = resultado.problema
        return
    }
    reiniciar(resultado.data)
    emit('actualizado', resultado.data)
    abierto.value = false
    toast.add({ title: `${resultado.data.nombre} guardado`, icon: 'i-lucide-circle-check', color: 'success' })
}
</script>

<template>
    <UModal
        v-model:open="abierto"
        :title="`Editar ${actual.nombre}`"
        description="Las contraseñas y el secreto guardados no se muestran: déjalos vacíos para no cambiarlos."
        :dismissible="!guardando"
        :ui="{ content: 'sm:max-w-2xl' }"
    >
        <template #body>
            <UForm
                id="form-router-editar"
                ref="formulario"
                :schema="esquema"
                :state="estado"
                class="flex flex-col gap-4"
                data-prueba="router-editar"
                @submit="guardar"
            >
                <UAlert
                    v-if="conflicto"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-git-compare"
                    title="Alguien más cambió este router"
                    description="Tus cambios no se guardaron. Carga la versión actual y vuelve a aplicarlos."
                    :actions="[{ label: 'Recargar', icon: 'i-lucide-rotate-cw', color: 'warning', variant: 'outline', onClick: recargar }]"
                    data-prueba="router-conflicto"
                />
                <UAlert
                    v-else-if="problema && duplicado"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-copy"
                    title="Ese MikroTik ya está registrado"
                    data-prueba="router-editar-duplicado"
                >
                    <template #description>
                        <div class="flex flex-col gap-1.5">
                            <p>{{ problema.detail }}</p>
                            <ul class="list-disc pl-5">
                                <li
                                    v-for="(error, indice) in problema.errors ?? []"
                                    :key="indice"
                                >
                                    {{ error.message }}
                                </li>
                            </ul>
                            <p>Si es el mismo equipo, no lo cambies aquí: únelos desde Routers con «Unir».</p>
                        </div>
                    </template>
                </UAlert>
                <UAlert
                    v-else-if="problema && pppoeEnRouter"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-key-round"
                    :title="pppoeEnRouter.total === 1 ? 'Hay 1 servicio PPPoE en este router' : `Hay ${pppoeEnRouter.total} servicios PPPoE en este router`"
                    data-prueba="router-pppoe-en-router"
                >
                    <template #description>
                        <div class="flex flex-col gap-1.5">
                            <p>{{ problema.detail }}</p>
                            <ul class="list-disc pl-5">
                                <li
                                    v-for="servicio in pppoeEnRouter.servicios"
                                    :key="servicio.id"
                                >
                                    <ULink
                                        :to="enlace(`/servicios/${servicio.id}`)"
                                        class="underline hover:text-highlighted"
                                    >
                                        {{ servicio.texto }}
                                    </ULink>
                                </li>
                            </ul>
                            <p v-if="pppoeEnRouter.total > pppoeEnRouter.servicios.length">
                                Y {{ pppoeEnRouter.total - pppoeEnRouter.servicios.length }} más: búscalos en Servicios filtrando por este router y PPPoE.
                            </p>
                        </div>
                    </template>
                </UAlert>
                <UAlert
                    v-else-if="problema && conOtroTipo"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-cable"
                    :title="conOtroTipo.total === 1 ? 'Hay 1 servicio que cambiaría de tipo' : `Hay ${conOtroTipo.total} servicios que cambiarían de tipo`"
                    data-prueba="router-tipo-con-servicios"
                >
                    <template #description>
                        <div class="flex flex-col gap-1.5">
                            <p>Con servicios, el tipo del router se cambia con «Cambiar tipo de conexión» en su ficha: muestra qué cambia y qué le falta a cada servicio, y los pasa uno por uno.</p>
                            <ul class="list-disc pl-5">
                                <li
                                    v-for="servicio in conOtroTipo.servicios"
                                    :key="servicio.id"
                                >
                                    <ULink
                                        :to="enlace(`/servicios/${servicio.id}`)"
                                        class="underline hover:text-highlighted"
                                    >
                                        {{ servicio.texto }}
                                    </ULink>
                                </li>
                            </ul>
                            <p v-if="conOtroTipo.total > conOtroTipo.servicios.length">
                                Y {{ conOtroTipo.total - conOtroTipo.servicios.length }} más.
                            </p>
                        </div>
                    </template>
                </UAlert>
                <ProblemaAlerta
                    v-else-if="problema && (problema.status !== 422 || sinCampos)"
                    :problema="problema"
                />

                <UFormField
                    label="Modo de seguridad"
                    name="modo_seguridad"
                    required
                >
                    <URadioGroup
                        v-model="estado.modo_seguridad"
                        :items="itemsSeguridad"
                        variant="card"
                        class="w-full"
                        :ui="{ fieldset: 'grid gap-2 sm:grid-cols-2' }"
                        data-prueba="router-editar-modo"
                    />
                </UFormField>
                <UAlert
                    v-if="pasaASinRadius"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-triangle-alert"
                    title="El router deja de usar RADIUS"
                    description="Sale de FreeRADIUS y ya no recibe CoA: todo va por la API REST y PPPoE por secrets locales. Si tiene servicios PPPoE sin retirar que hoy autentican por RADIUS, no se puede cambiar: muévelos a un router sin RADIUS, pásalos a IP estática o DHCP fija, o retíralos."
                    data-prueba="aviso-sin-radius"
                />
                <UAlert
                    v-if="pasaARadius"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-triangle-alert"
                    title="Se borran los secrets PPPoE del router"
                    :description="AVISO_SIN_RADIUS_A_RADIUS"
                    data-prueba="aviso-a-radius"
                />
                <UFormField
                    label="Tipo de conexión"
                    name="tipo_conexion"
                    required
                    :help="cambiaTipo ? 'Solo se guarda si ningún servicio del router tiene otro tipo; si no, usa «Cambiar tipo de conexión» en la ficha.' : 'Uno por router: todos sus servicios lo usan.'"
                >
                    <URadioGroup
                        v-model="estado.tipo_conexion"
                        :items="itemsTipo"
                        variant="card"
                        class="w-full"
                        :ui="{ fieldset: 'grid gap-2 sm:grid-cols-3' }"
                        data-prueba="router-editar-tipo"
                    />
                </UFormField>
                <UFormField
                    v-if="ofreceQuitarNas"
                    name="quitar_nas_ip"
                    :help="estado.quitar_nas_ip ? `Se quitará la IP del NAS (${actual.nas_ip}) al guardar.` : `Se conserva la IP del NAS (${actual.nas_ip}): no se usa sin RADIUS, pero sigue contando para detectar routers duplicados.`"
                >
                    <UCheckbox
                        v-model="estado.quitar_nas_ip"
                        label="Quitar la IP del NAS"
                        data-prueba="quitar-nas-ip"
                    />
                </UFormField>

                <UFormField
                    label="Nombre"
                    name="nombre"
                    required
                    help="Así aparece en el alta de servicios, en la lista y en los reportes."
                >
                    <UInput
                        v-model="estado.nombre"
                        class="w-full"
                        data-prueba="router-editar-nombre"
                    />
                </UFormField>
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Host de la API"
                        name="host"
                        required
                        help="IP o nombre con el que el panel llega al router. El puerto se cambia en «Conexión de la API»."
                        :class="conRadius ? '' : 'sm:col-span-2'"
                    >
                        <UInput
                            v-model="estado.host"
                            class="w-full font-mono"
                        />
                    </UFormField>
                    <UFormField
                        v-if="conRadius"
                        label="IP del NAS"
                        name="nas_ip"
                        required
                        help="La IP con la que el router se presenta ante RADIUS; si no coincide, los clientes no se autentican."
                    >
                        <UInput
                            v-model="estado.nas_ip"
                            placeholder="10.0.0.1"
                            class="w-full font-mono"
                            data-prueba="router-editar-nas"
                        />
                    </UFormField>
                </div>
                <UAlert
                    v-if="ipTunel"
                    :color="tocaTunel ? 'warning' : 'neutral'"
                    variant="subtle"
                    :icon="tocaTunel ? 'i-lucide-triangle-alert' : 'i-lucide-info'"
                    :title="`El router está conectado por el túnel (${ipTunel})`"
                    :description="tocaTunel
                        ? 'Cambiar el host o la IP del NAS saca al router del túnel: Argos dejaría de llegar a su API y RADIUS lo rechazaría. Déjalos como están salvo que sepas por qué.'
                        : 'El host y la IP del NAS son la IP del túnel. No los cambies a mano.'"
                    data-prueba="aviso-tunel"
                />
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Usuario de la API"
                        name="api_usuario"
                        help="Usuario de RouterOS con permiso de lectura y escritura por la API REST."
                    >
                        <UInput
                            v-model="estado.api_usuario"
                            autocomplete="off"
                            class="w-full"
                            data-prueba="router-editar-usuario"
                        />
                    </UFormField>
                    <UFormField
                        label="Contraseña de la API"
                        name="api_password"
                        :hint="actual.tiene_api_password ? 'Guardada' : 'Sin guardar'"
                        help="Vacía = se mantiene la actual."
                    >
                        <UInput
                            v-model="estado.api_password"
                            type="password"
                            autocomplete="new-password"
                            :placeholder="actual.tiene_api_password ? 'Escribe una nueva para cambiarla' : ''"
                            :disabled="estado.quitar_api_password"
                            class="w-full"
                        />
                        <UCheckbox
                            v-if="actual.tiene_api_password"
                            v-model="estado.quitar_api_password"
                            label="Borrar la clave guardada"
                            class="mt-2"
                            data-prueba="quitar-api-password"
                        />
                    </UFormField>
                </div>
                <UFormField
                    v-if="conRadius"
                    label="Secreto RADIUS"
                    name="radius_secret"
                    :hint="actual.tiene_radius_secret ? 'Guardado' : 'Sin guardar'"
                    help="Debe ser el mismo que tiene el router en /radius. Vacío = se mantiene el actual."
                >
                    <UInput
                        v-model="estado.radius_secret"
                        type="password"
                        autocomplete="new-password"
                        :placeholder="actual.tiene_radius_secret ? 'Escribe uno nuevo para cambiarlo' : ''"
                        :disabled="estado.quitar_radius_secret"
                        class="w-full"
                    />
                    <UCheckbox
                        v-if="actual.tiene_radius_secret"
                        v-model="estado.quitar_radius_secret"
                        label="Borrar el secreto guardado"
                        description="Sin secreto no se puede generar el script de conexión."
                        class="mt-2"
                        data-prueba="quitar-radius-secret"
                    />
                </UFormField>
                <UFormField
                    v-if="conRadius"
                    name="permitir_otros_nas"
                    data-prueba="router-editar-otros-nas"
                >
                    <UCheckbox
                        v-model="estado.permitir_otros_nas"
                        label="Permitir clientes de otros NAS"
                        :description="AYUDA_PERMITIR_OTROS_NAS"
                        data-prueba="permitir-otros-nas"
                    />
                </UFormField>
                <UFormField
                    label="Identificación del cliente cortado"
                    name="corte_identificacion"
                    required
                    :help="ayudaCorte"
                    :error="sinApiParaCodigo ? MENSAJE_CORTE_CODIGO_SIN_API : undefined"
                    data-prueba="router-editar-corte-identificacion"
                >
                    <URadioGroup
                        v-model="estado.corte_identificacion"
                        :items="itemsCorte"
                        variant="card"
                        class="w-full"
                        :ui="{ fieldset: 'grid gap-2 sm:grid-cols-2' }"
                    />
                </UFormField>
                <UAlert
                    v-if="pasaACodigo && !sinApiParaCodigo"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-refresh-cw"
                    title="Al guardar, Argos reconcilia este router"
                    description="Activa el proxy de corte en el puerto 3346 y escribe la regla con el código de cada suspendido. Después revisa «Probar conexión» → corte."
                    data-prueba="aviso-corte-codigo"
                />
                <UFormField
                    v-if="puede('zonas.ver')"
                    label="Zona"
                    name="zona_id"
                    hint="Opcional"
                    help="Dónde está el router; sirve para filtrar y para los reportes por zona."
                >
                    <USelect
                        v-model="zona"
                        :items="itemsZona"
                        class="w-full"
                        data-prueba="router-zona"
                    />
                </UFormField>
                <UFormField
                    v-if="variasEmpresas"
                    label="Empresa sugerida"
                    name="empresa_sugerida_id"
                    help="Empresa que se propone al dar de alta servicios en este router (después de la de la zona del cliente)."
                >
                    <USelect
                        v-model="empresaSugerida"
                        :items="itemsEmpresa"
                        class="w-full"
                    />
                </UFormField>
                <div class="grid gap-4 sm:grid-cols-2">
                    <UFormField
                        label="Capacidad de bajada (kbps)"
                        name="capacidad_bajada_kbps"
                        :help="estado.capacidad_bajada_kbps ? formatearVelocidad(estado.capacidad_bajada_kbps) : 'Vacía: sin techo para el enlace.'"
                    >
                        <UInputNumber
                            v-model="estado.capacidad_bajada_kbps"
                            :min="1"
                            :step="1000"
                            class="w-full"
                        />
                    </UFormField>
                    <UFormField
                        label="Capacidad de subida (kbps)"
                        name="capacidad_subida_kbps"
                        :help="estado.capacidad_subida_kbps ? formatearVelocidad(estado.capacidad_subida_kbps) : 'Vacía: sin techo para el enlace.'"
                    >
                        <UInputNumber
                            v-model="estado.capacidad_subida_kbps"
                            :min="1"
                            :step="1000"
                            class="w-full"
                        />
                    </UFormField>
                </div>
                <UFormField
                    name="activo"
                    help="Un router inactivo no aparece al dar de alta servicios."
                >
                    <USwitch
                        v-model="estado.activo"
                        label="Activo"
                    />
                </UFormField>
            </UForm>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    label="Cancelar"
                    :icon="ICONOS.cancelar"
                    color="neutral"
                    variant="ghost"
                    :disabled="guardando"
                    @click="abierto = false"
                />
                <UButton
                    type="submit"
                    form="form-router-editar"
                    label="Guardar"
                    icon="i-lucide-save"
                    :loading="guardando"
                    data-prueba="router-editar-guardar"
                />
            </div>
        </template>
    </UModal>
</template>
