<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'
import { z } from 'zod'

/**
 * «Mover a otro router» (tablero `Pend1203AntenaMover`, aprobado por el PM el 3 dic 2026): router
 * nuevo, rango (Automático, Elegir una red o Llevar las redes del punto), aviso de IP pública que no
 * detiene nada y motivo. El panel con motivo es la confirmación de nivel 2 (respuesta 10 del PM). 422
 * «no caben» y «red en uso» dicen que no se cambió nada y marcan la opción. Al aceptar (202) el panel
 * se cierra y la isla sigue el movimiento («Moviendo Sector Norte 5G a MK Sur · 37 de 120 clientes»).
 * `POST /puntos-acceso/:id/mover-router` (`puntos_acceso.mover_router`).
 */
const props = defineProps<{
    punto: PuntoAcceso
    puntos: PuntoAcceso[]
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ movido: [movimiento: MovimientoPuntoAcceso, router: string | null] }>()

const { puede } = usePermisos()

const esquema = z.object({
    router_id: z.number({ message: 'Elige el router nuevo' }).int().positive('Elige el router nuevo'),
    rango: z.enum(['automatico', 'red', 'mover_red']),
    red_id: z.number().int().nullable(),
    motivo: z.string().trim().min(1, 'Escribe el motivo').max(500, 'Hasta 500 caracteres'),
}).superRefine((d, ctx) => {
    if (d.rango === 'red' && !d.red_id) {
        ctx.addIssue({ code: 'custom', path: ['red_id'], message: 'Elige la red' })
    }
})
type Entrada = z.input<typeof esquema>
type Salida = z.output<typeof esquema>

const formulario = useTemplateRef('formulario')
const estado = reactive<Entrada>({ router_id: 0, rango: 'automatico', red_id: null, motivo: '' })
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const error422 = computed(() => (problema.value ? errorMover(problema.value) : null))
let clave = nuevaClaveIdempotencia()

const conRango = computed(() => props.punto.redes_ipv4.length > 0)
const nombre = computed(() => props.punto.etiqueta)

/* Routers posibles (`GET /puntos-acceso/:id/destinos`): contacto, IP libres y si caben. */
const destinos = shallowRef<DestinosPuntoAcceso | null>(null)
const problemaDestinos = ref<Problem | null>(null)
const cargandoDestinos = ref(false)
const redesDestino = shallowRef<RedIpv4[] | null>(null)
const problemaDestino = ref<Problem | null>(null)
const cargandoDestino = ref(false)

async function cargar() {
    cargandoDestinos.value = true
    const r = await usePuntosAcceso().destinos(props.punto.id)
    cargandoDestinos.value = false
    destinos.value = r.ok ? r.data : null
    problemaDestinos.value = r.ok ? null : r.problema
}

async function cargarDestino() {
    redesDestino.value = null
    problemaDestino.value = null
    if (!estado.router_id || !puede('routers.ver')) {
        return
    }
    cargandoDestino.value = true
    const r = await useRouters().direccionamiento(estado.router_id)
    cargandoDestino.value = false
    redesDestino.value = r.ok ? r.data.redes_ipv4 : null
    problemaDestino.value = r.ok ? null : r.problema
}

watch(abierto, (valor) => {
    if (valor) {
        Object.assign(estado, { router_id: 0, rango: 'automatico', red_id: null, motivo: '' })
        problema.value = null
        clave = nuevaClaveIdempotencia()
        formulario.value?.clear()
        void cargar()
    }
}, { immediate: true })
watch(() => estado.router_id, () => {
    estado.red_id = null
    problema.value = null
    void cargarDestino()
})
watch(() => [estado.rango, estado.red_id], () => {
    if (error422.value) {
        problema.value = null
        clave = nuevaClaveIdempotencia()
    }
})

const routerNuevo = computed(() => destinos.value?.routers.find(r => r.router_id === estado.router_id) ?? null)
/** «MK Sur · en línea · 380 IP libres»; si no caben, deshabilitado con su motivo. */
const itemsRouter = computed(() => (destinos.value?.routers ?? []).map(r => ({
    label: `${r.nombre} · ${r.en_linea === true ? 'en línea' : r.en_linea === false ? 'sin respuesta' : 'sin dato'} · ${formatearEntero(r.ipv4_libres)} IP libres`,
    value: r.router_id,
    disabled: !r.cabe,
    description: r.cabe ? undefined : `No caben: ${formatearEntero(destinos.value?.necesitan ?? 0)} clientes y ${formatearEntero(conRango.value ? r.ipv4_libres_mejor_red : r.ipv4_libres)} libres`,
})))
const routerElegido = computed<number | undefined>({
    get: () => estado.router_id || undefined,
    set: (v) => { estado.router_id = v ?? 0 },
})

/** Servicios con IP privada (necesitan lugar) y con IP pública (siguen la regla de §4, nunca detienen nada). */
const privadas = computed(() => destinos.value?.necesitan ?? props.punto.servicios)
const publicas = computed<number | null>(() => props.punto.servicios_ip_publica)
const publicasLibresDestino = computed(() => routerNuevo.value?.ipv4_publicas_libres ?? 0)

const automatica = computed(() => (redesDestino.value ? redAutomatica(redesDestino.value, props.puntos, props.punto.id, privadas.value) : null))
const itemsRed = computed(() => (redesDestino.value ?? [])
    .filter(r => !r.publica && !motivoRedNoElegible(r, props.punto.id, props.puntos))
    .map(r => ({ label: `${r.cidr} · ${formatearEntero(r.ocupacion.libres)} libres`, value: r.id })))
const redElegida = computed<number | undefined>({
    get: () => estado.red_id ?? undefined,
    set: (v) => { estado.red_id = v ?? null },
})

const textoIpPublica = computed(() => {
    const n = publicas.value
    if (!n || !routerNuevo.value) {
        return null
    }
    const libres = publicasLibresDestino.value
    if (libres >= n) {
        return `${routerNuevo.value.nombre} tiene ${formatearEntero(libres)} libres: reciben IP pública nueva. No detiene nada.`
    }
    const reciben = libres
    const conservan = n - libres
    return `${routerNuevo.value.nombre} tiene ${formatearEntero(libres)} libres: ${formatearEntero(reciben)} reciben IP pública nueva y ${formatearEntero(conservan)} conservan la anterior, marcadas «IP pública pendiente» para que decidas después. No detiene nada.`
})

async function enviar(evento: FormSubmitEvent<Salida>) {
    enviando.value = true
    problema.value = null
    const datos = evento.data
    const r = await usePuntosAcceso().moverRouter(props.punto.id, {
        version: props.punto.version,
        router_id: datos.router_id,
        motivo: datos.motivo,
        ...(conRango.value ? { rango: datos.rango, ...(datos.rango === 'red' && datos.red_id ? { red_id: datos.red_id } : {}) } : {}),
    }, clave)
    enviando.value = false
    if (r.ok) {
        abierto.value = false
        emit('movido', r.data, routerNuevo.value?.nombre ?? null)
        return
    }
    problema.value = r.problema
    if (r.problema.status >= 400 && r.problema.status < 500) {
        clave = nuevaClaveIdempotencia()
    }
    if (r.problema.status === 422 && !errorMover(r.problema)) {
        formulario.value?.setErrors(erroresDeFormulario(r.problema))
    }
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[33.75rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
    >
        <template #title>
            <ModalTitulo
                :texto="`Mover ${nombre} a otro router`"
                icono="i-lucide-arrow-left-right"
            />
        </template>
        <template #description>
            <span class="ps-13">Con sus {{ formatearEntero(punto.servicios) }} clientes, su rango y su historial</span>
        </template>
        <template #body>
            <UForm
                id="form-mover-punto"
                ref="formulario"
                :schema="esquema"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-5"
                data-prueba="form-mover-punto"
                @submit="enviar"
            >
                <UAlert
                    v-if="error422"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-circle-alert"
                    :title="error422.titulo"
                    :description="error422.detalle"
                    data-prueba="mover-422"
                />

                <div class="flex items-center gap-3 rounded-xl bg-(--ax-panel) px-3 py-2.5">
                    <span class="pastilla-icono size-9 shrink-0 rounded-xl bg-(--ax-tarjeta) text-muted">
                        <UIcon
                            :name="iconoPunto(punto)"
                            class="size-4"
                        />
                    </span>
                    <div class="min-w-0 text-sm">
                        <p>
                            <b class="text-highlighted">Hoy en {{ punto.router_nombre }}</b><template v-if="textoRango(punto)">
                                · rango <span class="font-mono">{{ textoRango(punto) }}</span>
                            </template>
                        </p>
                        <p class="text-muted">
                            {{ formatearEntero(punto.servicios) }} servicios<template v-if="publicas !== null">
                                : {{ formatearEntero(privadas) }} con IP privada y {{ formatearEntero(publicas) }} con IP pública
                            </template>
                        </p>
                    </div>
                </div>

                <UFormField
                    label="Router nuevo"
                    name="router_id"
                    required
                >
                    <ProblemaAlerta
                        v-if="problemaDestinos"
                        :problema="problemaDestinos"
                        :reintentar="cargar"
                        :reintentando="cargandoDestinos"
                        class="mb-2"
                    />
                    <USelectMenu
                        v-model="routerElegido"
                        :items="itemsRouter"
                        value-key="value"
                        icon="i-lucide-server"
                        placeholder="Elige el router"
                        :loading="cargandoDestinos"
                        class="w-full"
                        data-prueba="mover-router"
                    />
                </UFormField>

                <UFormField
                    v-if="conRango"
                    :label="routerNuevo ? `Rango en ${routerNuevo.nombre}` : 'Rango en el router nuevo'"
                    name="rango"
                    required
                >
                    <ProblemaAlerta
                        v-if="problemaDestino"
                        :problema="problemaDestino"
                        :reintentar="cargarDestino"
                        :reintentando="cargandoDestino"
                        class="mb-2"
                    />
                    <URadioGroup
                        v-model="estado.rango"
                        variant="card"
                        :items="[
                            { value: 'automatico', label: 'Automático', description: 'automatico' },
                            { value: 'red', label: routerNuevo ? `Elegir una red de ${routerNuevo.nombre}` : 'Elegir una red', description: 'red' },
                            { value: 'mover_red', label: punto.tipo === 'antena' ? 'Llevar las redes de la antena' : 'Llevar las redes del puerto', description: 'mover_red' },
                        ]"
                        :ui="{ fieldset: 'flex flex-col gap-2', label: 'font-semibold', item: 'items-start' }"
                        data-prueba="mover-rango"
                    >
                        <template #label="{ item }">
                            <span class="flex flex-wrap items-center gap-1.5">
                                {{ typeof item === 'object' ? item.label : item }}
                                <UBadge
                                    v-if="typeof item === 'object' && item.value === 'automatico'"
                                    label="Recomendado"
                                    color="success"
                                    variant="soft"
                                    size="sm"
                                />
                            </span>
                        </template>
                        <template #description="{ item }">
                            <template v-if="typeof item === 'object' && item.value === 'automatico'">
                                <template v-if="automatica">
                                    La primera red privada libre de {{ routerNuevo?.nombre }} donde caben los {{ formatearEntero(privadas) }}: <span class="font-mono font-bold">{{ automatica.cidr }}</span> · {{ formatearEntero(automatica.ocupacion.libres) }} libres.
                                </template>
                                <template v-else>
                                    La primera red privada libre del router nuevo donde caben todos.
                                </template>
                            </template>
                            <template v-else-if="typeof item === 'object' && item.value === 'red'">
                                Solo redes sin otro punto y con lugar para todos.
                                <span
                                    v-if="estado.rango === 'red'"
                                    class="mt-2 flex flex-col gap-1"
                                >
                                    <UFormField
                                        name="red_id"
                                        :error="error422?.modo === 'red' ? `No caben: ${problema?.detail ?? ''}` : undefined"
                                    >
                                        <USelect
                                            v-model="redElegida"
                                            :items="itemsRed"
                                            placeholder="Elige la red"
                                            :disabled="!redesDestino"
                                            class="w-full font-mono"
                                            data-prueba="mover-red"
                                        />
                                    </UFormField>
                                </span>
                            </template>
                            <template v-else-if="typeof item === 'object'">
                                <span class="font-mono font-bold">{{ textoRango(punto) }}</span> pasa al router nuevo y las IP no cambian.
                                <span
                                    v-if="error422?.modo === 'mover_red'"
                                    class="mt-1 flex items-center gap-1 text-error"
                                ><UIcon
                                    name="i-lucide-circle-alert"
                                    class="size-3.5"
                                />{{ error422.detalle }}</span>
                            </template>
                        </template>
                    </URadioGroup>
                </UFormField>

                <UAlert
                    v-if="textoIpPublica"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-info"
                    :title="`${formatearEntero(publicas ?? 0)} con IP pública.`"
                    :description="textoIpPublica"
                    data-prueba="mover-ip-publica"
                />

                <UFormField
                    label="Motivo"
                    name="motivo"
                    required
                    help="Queda en el historial del punto y en la bitácora de cada servicio."
                >
                    <UTextarea
                        v-model="estado.motivo"
                        :rows="2"
                        autoresize
                        placeholder="Ej.: cambio de torre, la antena se reubicó en el cerro"
                        class="w-full"
                        data-prueba="mover-motivo"
                    />
                </UFormField>

                <p class="flex gap-1.5 text-sm text-muted">
                    <UIcon
                        name="i-lucide-info"
                        class="mt-0.5 size-4 shrink-0"
                    />
                    No hace falta que {{ punto.router_nombre ?? 'el router actual' }} responda. Cada cliente se desconecta unos segundos al pasar; Argos limpia {{ punto.router_nombre ?? 'el router anterior' }} cuando vuelva.
                </p>

                <ProblemaAlerta
                    v-if="problema && !error422 && (problema.status !== 422 || !problema.errors?.length)"
                    :problema="problema"
                />
            </UForm>
        </template>
        <template #footer>
            <span class="hidden flex-1 text-sm text-muted sm:block">Sigue en segundo plano; el avance va en la isla.</span>
            <UButton
                label="Volver"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="abierto = false"
            />
            <UButton
                type="submit"
                form="form-mover-punto"
                :label="`Mover ${formatearEntero(punto.servicios)} clientes`"
                icon="i-lucide-arrow-left-right"
                :loading="enviando"
                class="glow-brand"
                data-prueba="mover-confirmar"
            />
        </template>
    </USlideover>
</template>
