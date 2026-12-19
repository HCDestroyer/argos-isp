<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Vista rápida de un servicio con IPTV desde la pestaña Servicios del cliente (tableros
 * `ServClienteIptv` y `ServClienteIptvMovil`, 17 dic 2026), sin salir de la lista:
 *
 * - **Conexión con Nodo**: el último envío de la cola de A6 (`Servicio.nodo`), con «Reintentar»
 *   (`nodo.reintentar_envio`) si Nodo lo rechazó o no respondió.
 * - **Acceso a la TV** (`GET /servicios/:id/iptv`): usuario y contraseña oculta. «Ver contraseña»
 *   (`iptv.ver_credenciales`) la muestra 30 s y queda en la bitácora; «Restablecer»
 *   (`iptv.restablecer_credenciales`) genera otra y la manda a Nodo. Ligado desde Nodo: «Contraseña
 *   puesta en Nodo» (Argos no la conoce). Sin el permiso, se dice cuál falta.
 * - **Decodificadores y apps** que reporta Nodo y cuántos de los permitidos usa.
 */
const props = defineProps<{
    servicio: Servicio
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ cambiado: [] }>()

const { puede, enlace } = usePermisos()
const isla = useIsla()

const iptv = shallowRef<IptvServicio | null>(null)
const cargando = ref(false)
const problema = ref<Problem | null>(null)

async function cargar() {
    if (!puede('servicios.ver')) {
        problema.value = problemaSinPermiso('servicios.ver')
        return
    }
    cargando.value = true
    problema.value = null
    const resultado = await useIptv().ver(props.servicio.id)
    cargando.value = false
    iptv.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
}

/*
| Conexión con Nodo
*/

const nodo = computed(() => (props.servicio.nodo ? presentacionNodo(props.servicio.nodo) : null))
const reintentando = ref(false)

async function reintentar() {
    const envio = props.servicio.nodo?.envio_id
    if (!envio) {
        return
    }
    reintentando.value = true
    const resultado = await useNodo().reintentarEnvio(envio, nuevaClaveIdempotencia())
    reintentando.value = false
    if (resultado.ok) {
        isla.avisarHecho(`${codigo.value}: la llamada a Nodo volvió a la cola`)
        emit('cambiado')
        return
    }
    isla.avisarHecho(mensajeIsla(resultado.problema), { error: true })
}

/*
| Acceso a la TV
*/

const SEGUNDOS_VISIBLE = 30
const contrasena = ref<string | null>(null)
let ocultar: ReturnType<typeof setTimeout> | undefined
const viendo = ref(false)

const codigo = computed(() => props.servicio.codigo ?? etiquetaServicio(props.servicio))
const ligadoDesdeNodo = computed(() => iptv.value?.origen_contrasena === 'nodo')

async function verContrasena() {
    viendo.value = true
    const resultado = await useIptv().verCredenciales(props.servicio.id)
    viendo.value = false
    if (!resultado.ok) {
        isla.avisarHecho(mensajeIsla(resultado.problema), { error: true })
        return
    }
    contrasena.value = resultado.data.contrasena
    clearTimeout(ocultar)
    ocultar = setTimeout(() => {
        contrasena.value = null
    }, SEGUNDOS_VISIBLE * 1000)
    isla.avisarHecho(`Viste la contraseña de TV de ${codigo.value}: quedó registrado en la bitácora. Se oculta en ${SEGUNDOS_VISIBLE} s.`)
}

onBeforeUnmount(() => clearTimeout(ocultar))

const restablecerAbierto = ref(false)
const restableciendo = ref(false)
let claveRestablecer = nuevaClaveIdempotencia()

async function restablecer() {
    restableciendo.value = true
    const resultado = await useIptv().restablecer(props.servicio.id, claveRestablecer)
    restableciendo.value = false
    if (!resultado.ok) {
        isla.avisarHecho(mensajeIsla(resultado.problema), { error: true })
        return
    }
    claveRestablecer = nuevaClaveIdempotencia()
    restablecerAbierto.value = false
    iptv.value = resultado.data
    contrasena.value = null
    isla.avisarHecho(`${codigo.value}: contraseña de TV restablecida y enviada a Nodo`)
    emit('cambiado')
}

/** Lo que falta para ver o restablecer, con el nombre del permiso. */
const permisosFaltantes = computed(() => [
    puede('iptv.ver_credenciales') ? null : '«Ver credenciales de IPTV»',
    puede('iptv.restablecer_credenciales') ? null : '«Restablecer credenciales de IPTV»',
].filter(Boolean))

/*
| Decodificadores
*/

const equipos = computed(() => (iptv.value?.equipos ?? []).filter(e => e.estado !== 'revocado'))
const permitidos = computed(() => iptv.value?.equipos_max ?? (iptv.value?.pantallas ? iptv.value.pantallas + 2 : null))

function tituloEquipo(equipo: DecodificadorIptv): string {
    return [equipo.modo === 'app' ? 'App' : 'Decodificador', equipo.tipo].filter(Boolean).join(' · ')
}

function detalleEquipo(equipo: DecodificadorIptv): string {
    return [equipo.mac ? `MAC ${equipo.mac}` : 'sin MAC', equipo.serie ? `serie ${equipo.serie}` : null].filter(Boolean).join(' · ')
}

/* Al abrirse: lee el bloque IPTV y oculta la contraseña que se hubiera visto antes. */
watch(abierto, (valor) => {
    if (valor) {
        contrasena.value = null
        void cargar()
    }
}, { immediate: true })

const subtitulo = computed(() => [TIPOS_SERVICIO[tipoServicioDe(props.servicio)].etiqueta, nombrePlan(props.servicio), `${formatearQuetzales(props.servicio.precio_mensual)} al mes`].join(' · '))
</script>

<template>
    <VistaRapida
        v-model:open="abierto"
        :titulo="[codigo, servicio.nombre].filter(Boolean).join(' · ')"
        :subtitulo="subtitulo"
        :icono="TIPOS_SERVICIO[tipoServicioDe(servicio)].icono"
    >
        <template #estado>
            <EstadoServicioBadge
                :estado="servicio.estado"
                size="sm"
            />
        </template>

        <!-- Conexión con Nodo -->
        <section
            class="flex flex-col gap-2 rounded-xl border border-default p-3"
            data-prueba="iptv-nodo"
        >
            <div class="flex items-center justify-between gap-2">
                <h3 class="flex items-center gap-2 text-sm font-semibold text-highlighted">
                    <UIcon
                        name="i-lucide-cloud"
                        class="size-4"
                    />
                    Conexión con Nodo
                </h3>
                <span class="text-xs text-muted">la plataforma de TV</span>
            </div>
            <template v-if="nodo">
                <UBadge
                    :label="nodo.etiqueta"
                    :icon="nodo.icono"
                    :color="nodo.color"
                    variant="subtle"
                    class="self-start rounded-full"
                />
                <p class="text-xs text-muted">
                    {{ nodo.detalle }}
                </p>
                <UButton
                    v-if="nodo.reintentable && puede('nodo.reintentar_envio')"
                    label="Reintentar"
                    icon="i-lucide-refresh-cw"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    class="self-start"
                    :loading="reintentando"
                    data-prueba="iptv-nodo-reintentar"
                    @click="reintentar"
                />
            </template>
            <p
                v-else
                class="text-xs text-muted"
            >
                {{ puede('nodo.ver') ? 'Sin envíos a Nodo todavía: el servicio se cobra igual y la TV se activa cuando Nodo lo reciba.' : 'Ver la conexión con Nodo necesita el permiso «Ver Nodo».' }}
            </p>
        </section>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />

        <div
            v-else-if="cargando || !iptv"
            class="flex flex-col gap-3"
        >
            <USkeleton class="h-28 w-full" />
            <USkeleton class="h-24 w-full" />
        </div>

        <template v-else>
            <!-- Acceso a la TV -->
            <section
                class="flex flex-col gap-2 rounded-xl border border-default p-3"
                data-prueba="iptv-acceso"
            >
                <h3 class="flex items-center gap-2 text-sm font-semibold text-highlighted">
                    <UIcon
                        name="i-lucide-key-round"
                        class="size-4"
                    />
                    Acceso a la TV
                </h3>
                <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-elevated/60 px-3 py-2 text-sm">
                    <dt class="text-muted">
                        Usuario
                    </dt>
                    <dd class="text-right font-mono font-semibold text-highlighted">
                        {{ iptv.usuario }}
                    </dd>
                    <dt class="text-muted">
                        Contraseña
                    </dt>
                    <dd
                        class="text-right font-mono font-semibold text-highlighted"
                        data-prueba="iptv-contrasena"
                    >
                        <template v-if="ligadoDesdeNodo">
                            <span class="font-sans font-normal text-muted">Contraseña puesta en Nodo</span>
                        </template>
                        <template v-else>
                            {{ contrasena ?? '••••••••••' }}
                        </template>
                    </dd>
                </dl>
                <div class="flex flex-wrap gap-2">
                    <UButton
                        v-if="!ligadoDesdeNodo && !contrasena && puede('iptv.ver_credenciales')"
                        label="Ver contraseña"
                        icon="i-lucide-eye"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :loading="viendo"
                        data-prueba="iptv-ver"
                        @click="verContrasena"
                    />
                    <UButton
                        v-if="puede('iptv.restablecer_credenciales')"
                        label="Restablecer"
                        icon="i-lucide-refresh-ccw"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        data-prueba="iptv-restablecer"
                        @click="restablecerAbierto = true"
                    />
                </div>
                <p
                    v-if="contrasena"
                    class="text-xs text-muted"
                >
                    Visible por {{ SEGUNDOS_VISIBLE }} s. La consulta queda en la bitácora con tu nombre.
                </p>
                <p
                    v-else-if="ligadoDesdeNodo"
                    class="text-xs text-muted"
                >
                    Ligado desde Nodo: Argos no conoce la contraseña. «Restablecer» pone una nueva.
                </p>
                <p
                    v-if="permisosFaltantes.length"
                    class="text-xs text-muted"
                    data-prueba="iptv-sin-permiso"
                >
                    Falta el permiso {{ permisosFaltantes.join(' y ') }}.
                </p>
            </section>

            <!-- Decodificadores y apps -->
            <section
                class="flex flex-col gap-2 rounded-xl border border-default p-3"
                data-prueba="iptv-equipos"
            >
                <div class="flex items-center justify-between gap-2">
                    <h3 class="flex items-center gap-2 text-sm font-semibold text-highlighted">
                        <UIcon
                            name="i-lucide-tv"
                            class="size-4"
                        />
                        Decodificadores y apps
                    </h3>
                    <span
                        v-if="permitidos"
                        class="text-xs text-muted"
                    >{{ equipos.length }} de {{ permitidos }} permitidos</span>
                </div>
                <p
                    v-if="!equipos.length"
                    class="text-xs text-muted"
                >
                    Ninguno todavía: aparece cuando Nodo avisa que se activó.
                </p>
                <ul
                    v-else
                    class="flex flex-col divide-y divide-default"
                >
                    <li
                        v-for="equipo in equipos"
                        :key="equipo.id"
                        class="flex items-start gap-3 py-2"
                    >
                        <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-cyan-50 text-cyan-600 dark:bg-cyan-500/15 dark:text-cyan-300">
                            <UIcon
                                :name="equipo.modo === 'app' ? 'i-lucide-smartphone' : 'i-lucide-tv'"
                                class="size-4"
                            />
                        </span>
                        <span class="flex min-w-0 flex-1 flex-col">
                            <span class="text-sm font-semibold text-highlighted">{{ tituloEquipo(equipo) }}</span>
                            <span class="font-mono text-xs text-muted">{{ detalleEquipo(equipo) }}</span>
                        </span>
                        <span class="shrink-0 text-right text-xs text-muted">
                            {{ equipo.ultima_conexion ? `última conexión ${formatearFechaHora(equipo.ultima_conexion)}` : equipo.habilitado_en ? `desde ${formatearFecha(equipo.habilitado_en)}` : 'sin conexión' }}
                        </span>
                    </li>
                </ul>
            </section>
        </template>

        <template #acciones>
            <ULink
                :to="enlace(`/servicios/${servicio.id}`)"
                class="flex items-center gap-1.5 text-sm font-medium text-primary"
            >
                <UIcon
                    name="i-lucide-external-link"
                    class="size-4"
                />
                Abrir el servicio
            </ULink>
        </template>

        <UModal
            v-model:open="restablecerAbierto"
            title="Restablecer la contraseña de TV"
            :description="`${codigo} · usuario ${iptv?.usuario ?? ''}`"
            :dismissible="!restableciendo"
        >
            <template #body>
                <p class="text-sm">
                    Argos genera una contraseña nueva y la manda a Nodo. La anterior deja de servir en la TV y en la app.
                </p>
            </template>
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        label="Cancelar"
                        color="neutral"
                        variant="ghost"
                        :disabled="restableciendo"
                        @click="restablecerAbierto = false"
                    />
                    <UButton
                        label="Restablecer"
                        icon="i-lucide-refresh-ccw"
                        :loading="restableciendo"
                        data-prueba="iptv-restablecer-confirmar"
                        @click="restablecer"
                    />
                </div>
            </template>
        </UModal>
    </VistaRapida>
</template>
