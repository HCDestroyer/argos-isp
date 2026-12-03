<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Paso 5 · Resultado (tableros PlanSmartoltImportarResultado y PlanSmartoltImportarMovil `p=5`):
 * en curso (sigue en segundo plano, con su avance), con fallos (Hecho, Falló, Omitido; cada fallo con
 * su causa y su arreglo: «Reintentar» o «Cambiar nombre»; «Reintentar lo que falló») y todo bien.
 * «Deshacer lo creado en esta traída» con la simulación de la API en dos paneles (Se deshace / No se
 * deshace) y la confirmación de nivel 1 con resumen («Deshacer 18 cambios», botón rojo). Al final la
 * etapa 2 (ONU y servicios) como «Próximamente».
 */
const props = defineProps<{
    traidaId: number
    instanciaId: number
    empresa: string
    /** ONU de la lectura (etapa 2); `null` si se llegó sin leer SmartOLT. */
    onus: number | null
}>()

const emit = defineEmits<{ otraVez: [] }>()

const { puede, enlace } = usePermisos()
const toast = useToast()
const api = useSmartoltTraida()

const traida = shallowRef<TraidaSmartOlt | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
let temporizador: ReturnType<typeof setTimeout> | null = null

async function cargar() {
    cargando.value = true
    const r = await api.verTraida(props.traidaId)
    cargando.value = false
    if (!r.ok) {
        problema.value = r.problema
        return
    }
    problema.value = null
    traida.value = r.data
    if (r.data.estado === 'en_proceso') {
        temporizador = setTimeout(() => void cargar(), 1500)
    }
    else {
        void cargarDeshacer()
    }
}

onMounted(cargar)
onBeforeUnmount(() => {
    if (temporizador) {
        clearTimeout(temporizador)
    }
})

const avance = computed(() => (traida.value ? avanceTraida(traida.value) : null))
const subtitulo = computed(() => {
    const t = traida.value
    if (!t) {
        return undefined
    }
    return `${conMayuscula(cuandoFue(t.creada_en))}${t.creada_por?.nombre ? ` · ${t.creada_por.nombre}` : ''} · queda en la auditoría`
})

/* Reintentar lo que falló (y «Cambiar nombre»: el mismo reintento con otro nombre). */
const reintentando = ref(false)
let claveReintento = nuevaClaveIdempotencia()

/** Sin `elementos`, todo lo fallido; con ellos, solo esas filas (con otro nombre en `cambios`). */
async function reintentar(opciones: { elementos?: number[], cambios?: CambioReintento } = {}) {
    reintentando.value = true
    const r = await api.reintentar(props.traidaId, opciones, claveReintento)
    reintentando.value = false
    claveReintento = nuevaClaveIdempotencia()
    if (!r.ok) {
        toast.add({ title: r.problema.title, description: r.problema.detail, icon: 'i-lucide-circle-alert', color: 'error' })
        return false
    }
    toast.add({ title: `Reintentando ${r.data.elementos} ${r.data.elementos === 1 ? 'elemento' : 'elementos'}`, icon: 'i-lucide-refresh-cw', color: 'info' })
    simDeshacer.value = null
    historial.value = null
    if (temporizador) {
        clearTimeout(temporizador)
    }
    await cargar()
    return true
}

const renombrar = ref<TraidaSmartOlt['fallido'][number] | null>(null)
const nuevoNombre = ref('')
const renombrarAbierto = computed({
    get: () => renombrar.value !== null,
    set: (v) => {
        if (!v) {
            renombrar.value = null
        }
    },
})

function abrirRenombrar(f: TraidaSmartOlt['fallido'][number]) {
    renombrar.value = f
    nuevoNombre.value = f.nombre ?? ''
}

async function guardarNombre() {
    const f = renombrar.value
    if (!f || !nuevoNombre.value.trim()) {
        return
    }
    if (await reintentar({ elementos: [f.elemento_id], cambios: [{ elemento_id: f.elemento_id, nombre: nuevoNombre.value.trim() }] })) {
        renombrar.value = null
    }
}

/* Deshacer: la simulación de la API dice qué se quita, qué se suelta y qué se queda. */
const historial = shallowRef<ResumenTraida | null>(null)
const simDeshacer = shallowRef<(DeshacerTraida & { boton?: string }) | null>(null)
const deshacerAbierto = ref(false)
const deshecha = shallowRef<DeshacerTraida | null>(null)

async function cargarDeshacer() {
    if (!puede('smartolt.deshacer_traida')) {
        return
    }
    const lista = await api.listarTraidas(props.instanciaId)
    historial.value = lista.ok ? lista.data.find(t => t.id === props.traidaId) ?? null : null
    if (historial.value?.deshacer.posible) {
        const r = await api.simularDeshacer(props.traidaId)
        simDeshacer.value = r.ok ? r.data : null
    }
    else {
        simDeshacer.value = null
    }
}

const quitados = computed(() => simDeshacer.value?.deshechos.filter(d => d.accion === 'eliminar') ?? [])
const soltados = computed(() => simDeshacer.value?.deshechos.filter(d => d.accion === 'soltar') ?? [])
const vlansRouter = computed(() => quitados.value.filter(d => d.tipo === 'vlan'))

const resumenDeshacer = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Se quitan', valor: `${quitados.value.length} ${quitados.value.length === 1 ? 'creado' : 'creados'}` },
    { etiqueta: 'Se sueltan', valor: `${soltados.value.length} ${soltados.value.length === 1 ? 'ligadura' : 'ligaduras'}` },
    { etiqueta: 'En routers', valor: vlansRouter.value.length ? `${vlansRouter.value.length} VLAN se quitan del MikroTik` : 'nada que quitar' },
    { etiqueta: 'Empresa', valor: props.empresa },
])

let claveDeshacer = nuevaClaveIdempotencia()
async function ejecutarDeshacer() {
    const r = await api.deshacer(props.traidaId, claveDeshacer)
    if (r.ok) {
        claveDeshacer = nuevaClaveIdempotencia()
    }
    return r
}

function alDeshacer(r: DeshacerTraida) {
    deshecha.value = r
    toast.add({ title: 'Traída deshecha', description: `${r.deshechos.length} cambios deshechos${r.conservados.length ? `; ${r.conservados.length} se quedaron porque ya se usan` : ''}.`, icon: 'i-lucide-undo-2', color: 'success' })
}

const textoDeshecha = computed(() => {
    const d = deshecha.value
    if (!d) {
        return ''
    }
    const q = d.deshechos.filter(x => x.accion === 'eliminar').length
    const s = d.deshechos.filter(x => x.accion === 'soltar').length
    return `Se quitaron ${q} ${q === 1 ? 'elemento creado' : 'elementos creados'} y se soltaron ${s} ${s === 1 ? 'ligadura' : 'ligaduras'}. Argos quedó como antes de traer; la auditoría guarda las dos cosas. Puedes volver a traer cuando quieras.`
})

function nombreLinea(d: DeshacerTraida['deshechos'][number]): string {
    return `${d.nombre ?? d.smartolt_id}`
}
</script>

<template>
    <SmartoltTraerTarjeta
        titulo="5 · Resultado"
        :subtitulo="subtitulo"
    >
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <USkeleton
            v-else-if="!traida"
            class="h-64 w-full"
        />

        <!-- Deshecha. -->
        <div
            v-else-if="deshecha"
            class="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center"
            data-prueba="traer-deshecha"
        >
            <span class="pastilla-icono size-16 rounded-2xl bg-(--ax-panel) text-muted">
                <UIcon
                    name="i-lucide-undo-2"
                    class="size-7"
                />
            </span>
            <p class="text-lg font-bold text-highlighted">
                Traída deshecha
            </p>
            <p class="max-w-md text-sm text-muted">
                {{ textoDeshecha }}
            </p>
            <ul
                v-if="deshecha.conservados.length"
                class="max-w-md list-disc ps-5 text-start text-sm text-muted"
            >
                <li
                    v-for="c in deshecha.conservados"
                    :key="c.elemento_id"
                >
                    Se quedó {{ nombreLinea(c) }}: {{ c.motivo }}
                </li>
            </ul>
            <div class="flex flex-wrap justify-center gap-2">
                <UButton
                    label="Volver a la cuenta"
                    color="neutral"
                    variant="outline"
                    :to="enlace(`/configuracion/integraciones/smartolt/${props.instanciaId}`)"
                />
                <UButton
                    label="Traer otra vez"
                    icon="i-lucide-download"
                    class="glow-brand"
                    @click="emit('otraVez')"
                />
            </div>
        </div>

        <!-- En curso: sigue en segundo plano. -->
        <div
            v-else-if="traida.estado === 'en_proceso' && avance"
            class="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center"
            data-prueba="traer-en-curso"
            role="status"
        >
            <span class="pastilla-icono size-16 rounded-2xl bg-(--ax-panel) text-muted">
                <UIcon
                    name="i-lucide-download"
                    class="size-7"
                />
            </span>
            <p class="text-lg font-bold text-highlighted">
                Trayendo la configuración…
            </p>
            <UProgress
                :model-value="avance.pct"
                color="success"
                class="w-full max-w-md"
                :aria-label="`${avance.hechos} de ${avance.total}`"
            />
            <p class="text-xs text-muted">
                {{ avance.hechos }} de {{ avance.total }} · {{ textoAvance(traida) }}
            </p>
            <p class="max-w-md text-sm text-muted">
                Puedes cerrar esta pantalla: sigue en segundo plano y te avisamos al terminar.
            </p>
        </div>

        <template v-else>
            <div
                class="grid gap-3 sm:grid-cols-3"
                data-prueba="traer-totales"
            >
                <div class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) p-3">
                    <UBadge
                        label="Hecho"
                        icon="i-lucide-check"
                        color="success"
                        variant="subtle"
                        class="self-start"
                    />
                    <span class="text-2xl font-bold text-highlighted tabular-nums">{{ traida.totales.hecho }}</span>
                    <span class="text-xs text-muted">creados y ligados</span>
                </div>
                <div class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) p-3">
                    <UBadge
                        label="Falló"
                        icon="i-lucide-triangle-alert"
                        :color="traida.totales.fallido ? 'error' : 'neutral'"
                        variant="subtle"
                        class="self-start"
                    />
                    <span class="text-2xl font-bold text-highlighted tabular-nums">{{ traida.totales.fallido }}</span>
                    <span class="text-xs text-muted">{{ traida.fallido.some(f => f.reintentable) ? 'se pueden reintentar' : 'nada que reintentar' }}</span>
                </div>
                <div class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) p-3">
                    <UBadge
                        label="Omitido"
                        icon="i-lucide-circle-x"
                        color="neutral"
                        variant="subtle"
                        class="self-start"
                    />
                    <span class="text-2xl font-bold text-highlighted tabular-nums">{{ traida.totales.omitido }}</span>
                    <span class="text-xs text-muted">como elegiste</span>
                </div>
            </div>

            <!-- Lo que falló, con su causa y su arreglo. -->
            <section
                v-if="traida.fallido.length"
                class="flex flex-col"
                data-prueba="traer-fallidos"
            >
                <div class="flex items-center justify-between gap-2 pb-1">
                    <span class="text-xs font-semibold tracking-wide text-muted uppercase">Falló · lo demás sí quedó</span>
                    <UButton
                        v-if="traida.fallido.some(f => f.reintentable)"
                        label="Reintentar lo que falló"
                        icon="i-lucide-refresh-cw"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :loading="reintentando"
                        data-prueba="traer-reintentar-todo"
                        @click="reintentar()"
                    />
                </div>
                <div
                    v-for="f in traida.fallido"
                    :key="f.elemento_id"
                    class="flex flex-wrap items-center gap-3 border-b border-(--ax-borde) py-3 last:border-b-0"
                    :data-fallido="f.elemento_id"
                >
                    <span class="pastilla-icono size-9 rounded-xl bg-(--ax-error-fondo) text-error">
                        <UIcon
                            :name="ICONO_TIPO[f.tipo]"
                            class="size-4"
                        />
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col">
                        <span class="font-semibold text-highlighted">{{ f.nombre ?? f.smartolt_id }}</span>
                        <span class="text-xs text-muted">{{ f.problema?.detail ?? f.problema?.title ?? f.causa ?? 'No se pudo traer' }}<template v-if="f.problema?.status"> ({{ f.problema.status }})</template>. Lo demás sí quedó.</span>
                    </span>
                    <UButton
                        v-if="fallaPorNombre(f)"
                        label="Cambiar nombre"
                        icon="i-lucide-pencil"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        data-prueba="traer-cambiar-nombre"
                        @click="abrirRenombrar(f)"
                    />
                    <UButton
                        v-else-if="f.reintentable"
                        label="Reintentar"
                        icon="i-lucide-refresh-cw"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :loading="reintentando"
                        @click="reintentar({ elementos: [f.elemento_id] })"
                    />
                </div>
            </section>
            <UAlert
                v-else
                color="success"
                variant="subtle"
                icon="i-lucide-circle-check"
                data-prueba="traer-todo-bien"
            >
                <template #description>
                    <b>Todo se trajo.</b> Lo ya traído sale como «Ya en Argos» la próxima vez y no se duplica.
                </template>
            </UAlert>

            <!-- Deshacer lo creado en esta traída. -->
            <section
                v-if="puede('smartolt.deshacer_traida') && historial"
                class="flex flex-col gap-3 border-t border-(--ax-borde) pt-4"
                data-prueba="traer-deshacer"
            >
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="text-xs font-semibold tracking-wide text-muted uppercase">Deshacer lo creado en esta traída</span>
                    <div class="flex flex-wrap items-center gap-2">
                        <UBadge
                            v-if="historial.deshacer.posible && simDeshacer"
                            :label="simDeshacer.conservados.length ? `Se puede: ${simDeshacer.conservados.length} ya se usan y se quedan` : 'Se puede: nada se usó todavía'"
                            :icon="simDeshacer.conservados.length ? 'i-lucide-info' : 'i-lucide-check'"
                            :color="simDeshacer.conservados.length ? 'info' : 'success'"
                            variant="subtle"
                        />
                        <span
                            v-else
                            class="flex items-center gap-1 text-xs text-muted"
                        >
                            <UIcon
                                name="i-lucide-lock"
                                class="size-3.5"
                            />Ya no: {{ historial.deshacer.motivo }}
                        </span>
                        <UButton
                            v-if="historial.deshacer.posible && simDeshacer"
                            label="Deshacer…"
                            icon="i-lucide-undo-2"
                            color="error"
                            variant="outline"
                            size="sm"
                            data-prueba="traer-deshacer-abrir"
                            @click="deshacerAbierto = true"
                        />
                    </div>
                </div>
                <div
                    v-if="historial.deshacer.posible && simDeshacer"
                    class="grid gap-3 lg:grid-cols-2"
                >
                    <div class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) p-3 text-sm">
                        <span class="text-xs font-semibold tracking-wide text-muted uppercase">Se deshace</span>
                        <ul class="list-disc ps-5">
                            <li
                                v-for="d in quitados"
                                :key="d.elemento_id"
                            >
                                {{ nombreLinea(d) }}<template v-if="d.tipo === 'vlan'">
                                    (se quita del router si ningún PPPoE la usa)
                                </template>
                            </li>
                            <li v-if="soltados.length">
                                Las ligaduras ({{ soltados.map(nombreLinea).join(', ') }}): se sueltan
                            </li>
                        </ul>
                    </div>
                    <div class="flex flex-col gap-1 rounded-xl bg-(--ax-panel) p-3 text-sm">
                        <span class="text-xs font-semibold tracking-wide text-muted uppercase">No se deshace</span>
                        <ul class="list-disc ps-5">
                            <li
                                v-for="c in simDeshacer.conservados"
                                :key="c.elemento_id"
                            >
                                {{ nombreLinea(c) }}: {{ c.motivo }}
                            </li>
                            <li>Lo que ya se usó: un plan, puerto u OLT con un servicio, una zona con un cliente</li>
                            <li>Lo que ya estaba en Argos antes de traer</li>
                            <li>El registro en la auditoría: queda que se trajo y que se deshizo</li>
                            <li>Nada en SmartOLT: no se escribió nada allí</li>
                        </ul>
                    </div>
                </div>
            </section>

            <!-- Etapa 2 (sin construir). -->
            <section class="flex flex-wrap items-center gap-3 border-t border-(--ax-borde) pt-4">
                <span class="pastilla-icono size-10 rounded-xl bg-(--ax-panel) text-muted">
                    <UIcon
                        name="i-lucide-git-fork"
                        class="size-5"
                    />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                    <span class="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wide text-muted uppercase">Siguiente paso · opcional
                        <UBadge
                            label="Próximamente"
                            icon="i-lucide-clock"
                            color="neutral"
                            variant="subtle"
                            size="sm"
                        />
                    </span>
                    <span class="font-bold text-highlighted">Etapa 2: ONU y servicios</span>
                    <span class="text-xs text-muted">Emparejar {{ props.onus !== null ? `las ${formatearEntero(props.onus)} ONU` : 'las ONU' }} de SmartOLT con los servicios de Argos por serie. Es aparte y no cambia lo de hoy.</span>
                </span>
                <UButton
                    label="Aún no disponible"
                    color="neutral"
                    variant="outline"
                    disabled
                />
            </section>
        </template>

        <template
            v-if="traida && !deshecha"
            #pie
        >
            <p class="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-muted max-lg:hidden">
                <UIcon
                    name="i-lucide-info"
                    class="size-4 shrink-0"
                />Puedes repetirlo cuando quieras desde la cuenta: lo ya traído no se duplica.
            </p>
            <UButton
                v-if="traida.estado !== 'en_proceso'"
                label="Listo"
                size="lg"
                class="glow-brand max-lg:justify-center"
                :to="enlace(`/configuracion/integraciones/smartolt/${props.instanciaId}`)"
                data-prueba="traer-listo"
            />
        </template>
    </SmartoltTraerTarjeta>

    <ConfirmacionModal
        v-if="simDeshacer"
        v-model:open="deshacerAbierto"
        titulo="¿Deshacer lo creado en esta traída?"
        :descripcion="subtitulo?.replace(' · queda en la auditoría', '')"
        efecto="Argos vuelve a como estaba antes de traer. Si algo se empieza a usar mientras tanto, se queda y te lo decimos."
        :confirmar="simDeshacer.boton ?? `Deshacer ${simDeshacer.deshechos.length} cambios`"
        icono="i-lucide-undo-2"
        color="error"
        :resumen="resumenDeshacer"
        :ejecutar="ejecutarDeshacer"
        @hecho="alDeshacer"
    />

    <UModal
        v-model:open="renombrarAbierto"
        title="Cambiar nombre"
        :description="renombrar ? `«${renombrar.nombre}» ya existe. Ponle otro nombre y se vuelve a intentar.` : undefined"
    >
        <template #body>
            <UFormField
                label="Nombre nuevo"
                required
            >
                <UInput
                    v-model="nuevoNombre"
                    class="w-full"
                    autofocus
                    data-prueba="traer-nombre-nuevo"
                    @keydown.enter="guardarNombre"
                />
            </UFormField>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    label="Volver"
                    color="neutral"
                    variant="ghost"
                    @click="renombrar = null"
                />
                <UButton
                    label="Guardar y reintentar"
                    icon="i-lucide-refresh-cw"
                    :loading="reintentando"
                    :disabled="!nuevoNombre.trim()"
                    data-prueba="traer-guardar-nombre"
                    @click="guardarNombre"
                />
            </div>
        </template>
    </UModal>
</template>
