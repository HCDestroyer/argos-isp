<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'

/**
 * Formulario de la antena en panel lateral (tablero `Pend1203AntenaForm`, aprobado por el PM el 3 dic
 * 2026): datos, equipo (nunca credenciales), ubicación y rango propio o bridge con las redes del
 * router y su ocupación. Una red de otro punto o pública se ve deshabilitada con su motivo. Al editar,
 * el router no se cambia aquí («Mover a otro router») y la isla dice «N cambios sin guardar». 409
 * `punto_duplicado` en el nombre. `POST /antenas` (`antenas.crear`) y `PUT /antenas/:id`
 * (`antenas.editar`).
 */
const props = defineProps<{
    /** null = nueva antena. */
    punto: PuntoAcceso | null
    /** Todos los puntos: para saber qué redes ya son rango de otro. */
    puntos: PuntoAcceso[]
    routerInicial?: number | null
}>()

const abierto = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ guardado: [punto: PuntoAcceso] }>()

const { puede } = usePermisos()
const { empresas } = useEmpresaActiva()

const editando = computed(() => props.punto !== null)
const formulario = useTemplateRef('formulario')
const estado = reactive<EntradaAntena>(estadoAntena(null))
const base = ref<EntradaAntena | null>(null)
const enviando = ref(false)
const problema = ref<Problem | null>(null)
const claveAbierta = ref(false)

async function leerClave(): Promise<Resultado<string | null>> {
    if (!props.punto) {
        return { ok: true, data: null }
    }
    const r = await usePuntosAcceso().verClave(props.punto.id)
    return r.ok ? { ok: true, data: r.data.clave } : r
}
async function guardarClave(_usuario: string | null, clave: string) {
    if (!props.punto) {
        return { ok: true as const, data: null }
    }
    const r = await usePuntosAcceso().fijarClave(props.punto.id, props.punto.version, clave)
    if (r.ok) {
        emit('guardado', r.data)
    }
    return r
}

/* Catálogos: routers (para elegir al crear), redes del router y zonas. */
const routers = shallowRef<RouterNas[]>([])
const zonas = shallowRef<Zona[]>([])
const redes = shallowRef<RedIpv4[] | null>(null)
const problemaRedes = ref<Problem | null>(null)
const cargandoRedes = ref(false)

async function cargarCatalogos() {
    const [r, z] = await Promise.all([
        puede('routers.ver') && !editando.value ? leerTodas(cursor => useRouters().listar({ limit: 200 }, cursor)) : null,
        puede('zonas.ver') ? useZonas().listar() : null,
    ])
    routers.value = r?.ok ? r.data.filas : []
    zonas.value = z?.ok ? z.data : []
}

async function cargarRedes() {
    redes.value = null
    problemaRedes.value = null
    if (!estado.router_id || !puede('routers.ver')) {
        return
    }
    cargandoRedes.value = true
    const r = await useRouters().direccionamiento(estado.router_id)
    cargandoRedes.value = false
    redes.value = r.ok ? r.data.redes_ipv4 : null
    problemaRedes.value = r.ok ? null : r.problema
}

watch(abierto, (valor) => {
    if (!valor) {
        return
    }
    Object.assign(estado, estadoAntena(props.punto, props.routerInicial ?? null))
    base.value = structuredClone(toRaw(estado))
    problema.value = null
    formulario.value?.clear()
    void cargarCatalogos()
    void cargarRedes()
}, { immediate: true })
watch(() => estado.router_id, (nuevo, viejo) => {
    if (abierto.value && nuevo !== viejo) {
        if (!editando.value) {
            estado.redes_ipv4_ids = []
        }
        void cargarRedes()
    }
})

const itemsRouter = computed(() => routers.value.map(r => ({ label: r.nombre, value: r.id })))
const itemsZona = computed(() => [{ label: 'Sin zona', value: 0 }, ...zonas.value.filter(z => z.activo || z.id === estado.zona_id).map(z => ({ label: z.nombre, value: z.id }))])
const itemsEmpresa = computed(() => [{ label: 'Compartida con todas', value: 0 }, ...empresas.value.map(e => ({ label: e.nombre_comercial, value: e.id }))])
const zona = computed<number>({
    get: () => estado.zona_id ?? 0,
    set: (v) => { estado.zona_id = v || null },
})
const empresa = computed<number>({
    get: () => estado.empresa_id ?? 0,
    set: (v) => { estado.empresa_id = v || null },
})
const routerElegido = computed<number | undefined>({
    get: () => estado.router_id || undefined,
    set: (v) => { estado.router_id = v ?? 0 },
})
const rango = computed<'bridge' | 'propio'>({
    get: () => (estado.con_rango ? 'propio' : 'bridge'),
    set: (v) => { estado.con_rango = v === 'propio' },
})

interface FilaRed {
    red: RedIpv4
    motivo: string | null
}
const filasRedes = computed<FilaRed[]>(() => (redes.value ?? []).map(red => ({
    red,
    // Al editar, una red que ya es de este punto nunca se bloquea.
    motivo: estado.redes_ipv4_ids.includes(red.id) ? null : motivoRedNoElegible(red, props.punto?.id ?? null, props.puntos),
})))

function alternarRed(id: number, marcada: boolean | 'indeterminate') {
    estado.redes_ipv4_ids = marcada === true ? [...new Set([...estado.redes_ipv4_ids, id])] : estado.redes_ipv4_ids.filter(r => r !== id)
}

async function guardarDatos(datos: SalidaAntena): Promise<ResultadoGuardarIsla> {
    enviando.value = true
    problema.value = null
    const r = props.punto
        ? await usePuntosAcceso().editarAntena(props.punto.id, cuerpoEditarAntena(datos, props.punto.version))
        : await usePuntosAcceso().crearAntena(cuerpoNuevaAntena(datos))
    enviando.value = false
    if (r.ok) {
        abierto.value = false
        emit('guardado', r.data)
        return { ok: true }
    }
    const enCampo = erroresAntena(r.problema)
    if (enCampo.length) {
        formulario.value?.setErrors(enCampo)
        if (codigoProblema(r.problema) !== 'punto_duplicado') {
            problema.value = r.problema
        }
        return { ok: false, mensaje: 'No se guardó: revisa los campos marcados' }
    }
    problema.value = r.problema
    return { ok: false, mensaje: mensajeIsla(r.problema) }
}

/** Editar: la isla local guarda; crear: el botón del pie. */
const control = useCambiosIsla({
    cantidad: () => (abierto.value && editando.value ? contarCambios(estado, base.value) : 0),
    async guardar() {
        const datos = await formulario.value?.validate({ silent: true, transform: true, nested: true })
        if (!datos) {
            return { ok: false, mensaje: 'No se guardó: revisa los campos marcados' }
        }
        return guardarDatos(datos as SalidaAntena)
    },
    descartar() {
        if (base.value) {
            Object.assign(estado, structuredClone(toRaw(base.value)))
        }
        formulario.value?.clear()
    },
    vigilar: () => estado,
    local: true,
})

async function enviar(evento: FormSubmitEvent<SalidaAntena>) {
    if (editando.value) {
        void control.guardar()
        return
    }
    await guardarDatos(evento.data)
}
</script>

<template>
    <USlideover
        v-model:open="abierto"
        :dismissible="!enviando"
        :ui="{ content: 'sm:max-w-[37.5rem] sm:m-4 sm:rounded-isla sm:h-[calc(100dvh-2rem)]', footer: 'justify-between gap-2' }"
    >
        <template #title>
            <ModalTitulo
                :texto="punto ? `Editar ${punto.etiqueta}` : 'Nueva antena'"
                icono="i-lucide-radio-tower"
            />
        </template>
        <template #description>
            <span class="ps-13">{{ punto ? `${punto.router_nombre ?? ''} · versión ${punto.version}` : 'Cuelga de un router, como un puerto PON' }}</span>
        </template>
        <template #body>
            <UForm
                id="form-antena"
                ref="formulario"
                :schema="esquemaAntena"
                :state="estado"
                :disabled="enviando"
                class="flex flex-col gap-5"
                data-prueba="form-antena"
                @submit="enviar"
            >
                <UAlert
                    v-if="problema && codigoProblema(problema) === 'punto_duplicado'"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-circle-alert"
                    title="No se guardó."
                    description="Revisa el campo marcado."
                />

                <section class="flex flex-col gap-4 border-t border-(--ax-borde) pt-4 first-of-type:border-t-0 first-of-type:pt-0">
                    <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        Datos
                    </h3>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Router"
                            name="router_id"
                            required
                            :help="punto ? 'Se cambia con «Mover a otro router».' : undefined"
                        >
                            <UInput
                                v-if="punto"
                                :model-value="punto.router_nombre ?? ''"
                                icon="i-lucide-server"
                                disabled
                                class="w-full"
                            />
                            <USelectMenu
                                v-else
                                v-model="routerElegido"
                                :items="itemsRouter"
                                value-key="value"
                                icon="i-lucide-server"
                                placeholder="Elige el router"
                                :disabled="!puede('routers.ver')"
                                class="w-full"
                                data-prueba="antena-router"
                            />
                        </UFormField>
                        <UFormField
                            label="Nombre"
                            name="nombre"
                            required
                        >
                            <UInput
                                v-model="estado.nombre"
                                autocomplete="off"
                                class="w-full"
                                data-prueba="antena-nombre"
                            />
                        </UFormField>
                    </div>
                    <UFormField
                        label="Tipo de antena"
                        name="tipo_antena"
                        required
                    >
                        <URadioGroup
                            v-model="estado.tipo_antena"
                            :items="TIPOS_ANTENA"
                            orientation="horizontal"
                            variant="table"
                            :ui="{ fieldset: 'flex-wrap', item: 'py-2' }"
                            data-prueba="antena-tipo"
                        />
                    </UFormField>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Zona"
                            name="zona_id"
                            help="Solo un área geográfica: no lleva rango."
                        >
                            <USelect
                                v-model="zona"
                                :items="itemsZona"
                                icon="i-lucide-map"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Empresa"
                            name="empresa_id"
                        >
                            <USelect
                                v-model="empresa"
                                :items="itemsEmpresa"
                                icon="i-lucide-building"
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                </section>

                <section class="flex flex-col gap-4 border-t border-(--ax-borde) pt-4 first-of-type:border-t-0 first-of-type:pt-0">
                    <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        Equipo <span class="font-normal tracking-normal normal-case">· opcional, nunca credenciales</span>
                    </h3>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Marca"
                            name="marca"
                        >
                            <UInput
                                v-model="estado.marca"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Modelo"
                            name="modelo"
                        >
                            <UInput
                                v-model="estado.modelo"
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                    <div class="grid gap-4 sm:grid-cols-3">
                        <UFormField
                            label="IP de gestión"
                            name="ip_gestion"
                        >
                            <UInput
                                v-model="estado.ip_gestion"
                                inputmode="decimal"
                                class="w-full font-mono"
                            />
                        </UFormField>
                        <UFormField
                            label="Puerto de gestión"
                            name="puerto_gestion"
                        >
                            <UInput
                                v-model="estado.puerto_gestion"
                                inputmode="numeric"
                                class="w-full"
                                data-prueba="antena-puerto-gestion"
                            />
                        </UFormField>
                        <UFormField
                            label="Usuario de gestión"
                            name="usuario_gestion"
                        >
                            <UInput
                                v-model="estado.usuario_gestion"
                                autocomplete="off"
                                class="w-full"
                                data-prueba="antena-usuario-gestion"
                            />
                        </UFormField>
                    </div>
                    <!-- La clave de gestión: el mismo patrón que los equipos del cliente (PM, 4 dic 2026). -->
                    <div
                        v-if="punto?.antena"
                        class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--ax-panel) px-3 py-2"
                        data-prueba="antena-clave"
                    >
                        <span class="text-sm text-muted">Clave de gestión</span>
                        <ClaveGuardada
                            :tiene-clave="punto.antena.tiene_clave"
                            :puede-ver="puede('puntos_acceso.ver_clave')"
                            :puede-cambiar="puede('puntos_acceso.fijar_clave')"
                            :que="`la antena ${punto.etiqueta}`"
                            :leer="leerClave"
                            @cambiar="claveAbierta = true"
                        />
                    </div>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Frecuencia (MHz)"
                            name="frecuencia_mhz"
                        >
                            <UInput
                                v-model="estado.frecuencia_mhz"
                                inputmode="numeric"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Ancho (MHz)"
                            name="ancho_canal_mhz"
                        >
                            <UInput
                                v-model="estado.ancho_canal_mhz"
                                inputmode="numeric"
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                    <UFormField
                        label="SSID"
                        name="ssid"
                    >
                        <UInput
                            v-model="estado.ssid"
                            class="w-full"
                        />
                    </UFormField>
                </section>

                <section class="flex flex-col gap-4 border-t border-(--ax-borde) pt-4 first-of-type:border-t-0 first-of-type:pt-0">
                    <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        Ubicación
                    </h3>
                    <div class="grid gap-4 sm:grid-cols-3">
                        <UFormField
                            label="Coordenadas"
                            name="coordenadas"
                        >
                            <UInput
                                v-model="estado.coordenadas"
                                icon="i-lucide-map-pin"
                                placeholder="14.6612, -90.8198"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Azimut (°)"
                            name="azimut_grados"
                        >
                            <UInput
                                v-model="estado.azimut_grados"
                                inputmode="numeric"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Altura (m)"
                            name="altura_m"
                        >
                            <UInput
                                v-model="estado.altura_m"
                                inputmode="numeric"
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                </section>

                <section class="flex flex-col gap-4 border-t border-(--ax-borde) pt-4 first-of-type:border-t-0 first-of-type:pt-0">
                    <h3 class="text-xs font-semibold tracking-[0.06em] text-muted uppercase">
                        Rango de IP
                    </h3>
                    <URadioGroup
                        v-model="rango"
                        :items="[{ value: 'bridge', label: 'Sin rango (bridge)' }, { value: 'propio', label: 'Rango propio' }]"
                        orientation="horizontal"
                        variant="table"
                        data-prueba="antena-rango"
                    />
                    <p class="text-sm text-muted">
                        Las redes elegidas quedan reservadas para esta antena. Sin rango, sus clientes toman IP de las redes libres del router.
                    </p>
                    <UFormField
                        v-if="estado.con_rango"
                        name="redes_ipv4_ids"
                    >
                        <p
                            v-if="!estado.router_id"
                            class="text-sm text-muted"
                        >
                            Elige el router para ver sus redes.
                        </p>
                        <ProblemaAlerta
                            v-else-if="problemaRedes"
                            :problema="problemaRedes"
                            :reintentar="cargarRedes"
                            :reintentando="cargandoRedes"
                        />
                        <USkeleton
                            v-else-if="!redes"
                            class="h-20 w-full"
                        />
                        <div
                            v-else
                            class="flex flex-col"
                            data-prueba="antena-redes"
                        >
                            <div
                                v-for="fila in filasRedes"
                                :key="fila.red.id"
                                class="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1 border-b border-(--ax-borde) py-2.5 last:border-b-0 sm:grid-cols-[1.5rem_minmax(0,1fr)_9rem]"
                                :class="fila.motivo ? 'opacity-60' : ''"
                                :data-red="fila.red.cidr"
                            >
                                <UCheckbox
                                    :model-value="estado.redes_ipv4_ids.includes(fila.red.id)"
                                    :disabled="Boolean(fila.motivo)"
                                    :aria-label="`Usar ${fila.red.cidr}`"
                                    class="mt-0.5"
                                    @update:model-value="v => alternarRed(fila.red.id, v)"
                                />
                                <div class="min-w-0">
                                    <span class="font-mono text-sm font-bold text-highlighted">{{ fila.red.cidr }}</span>
                                    <span class="text-sm text-muted"> · {{ fila.red.publica ? 'pública' : 'privada' }}</span>
                                    <p
                                        v-if="fila.motivo"
                                        class="text-xs text-muted"
                                    >
                                        {{ fila.motivo }}
                                    </p>
                                </div>
                                <RangoOcupacion
                                    class="col-start-2 sm:col-start-3"
                                    :ocupacion="fila.red.ocupacion"
                                />
                            </div>
                            <p
                                v-if="!filasRedes.length"
                                class="text-sm text-muted"
                            >
                                Este router no tiene redes IPv4. Agrégalas en la ficha del router.
                            </p>
                        </div>
                    </UFormField>
                </section>

                <UFormField
                    label="Descripción"
                    name="descripcion"
                >
                    <UTextarea
                        v-model="estado.descripcion"
                        placeholder="Opcional"
                        :rows="2"
                        autoresize
                        class="w-full"
                    />
                </UFormField>

                <ProblemaAlerta
                    v-if="problema && codigoProblema(problema) !== 'punto_duplicado' && (problema.status !== 422 || !problema.errors?.length)"
                    :problema="problema"
                />
                <IslaDinamica
                    v-if="editando"
                    :control="control"
                />
            </UForm>
        </template>
        <template
            v-if="!editando"
            #footer
        >
            <span class="hidden flex-1 text-sm text-muted sm:block">Se puede editar y mover después.</span>
            <UButton
                label="Cancelar"
                color="neutral"
                variant="ghost"
                :disabled="enviando"
                @click="abierto = false"
            />
            <UButton
                type="submit"
                form="form-antena"
                label="Crear antena"
                icon="i-lucide-check"
                :loading="enviando"
                class="glow-brand"
                data-prueba="crear-antena"
            />
        </template>
    </USlideover>
    <EquipoClaveModal
        v-if="punto && puede('puntos_acceso.fijar_clave')"
        v-model:open="claveAbierta"
        :titulo="`Cambiar la clave de ${punto.etiqueta}`"
        :resumen="[{ etiqueta: 'Antena', valor: punto.etiqueta }, { etiqueta: 'Usuario', valor: punto.antena?.usuario_gestion ?? 'sin usuario' }]"
        :usuario-inicial="punto.antena?.usuario_gestion ?? null"
        :con-usuario="false"
        :guardar="guardarClave"
        @hecho="useToast().add({ title: 'Clave anotada', description: 'Quedó en la bitácora sin el valor.', icon: 'i-lucide-check', color: 'success' })"
    />
</template>
