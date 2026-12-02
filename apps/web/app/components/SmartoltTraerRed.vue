<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { DropdownMenuItem } from '@nuxt/ui'

/**
 * Paso 2 · Red (tableros PlanSmartoltImportarElegir y PlanSmartoltImportarMovil `p=2`): pestañas
 * OLT, Puertos PON, VLAN y Zonas; casilla por elemento y por grupo (todas las OLT; los puertos y las
 * VLAN de cada OLT); en cada fila «Ligar / Crear / Omitir» y, al ligar, a qué registro de Argos
 * (el sugerido ya elegido). Lo que ya está ligado sale marcado y apagado («Nada que hacer»). Las VLAN
 * piden su router (viven en el router del PPPoE): crearla escribe en el MikroTik (aviso en ámbar);
 * ligarla a una que ya está en el router la adopta. El «⋯» de cada fila: «Omitir esta vez» u
 * «Omitir siempre».
 */
type TipoRed = 'olt' | 'puerto_pon' | 'vlan' | 'zona'

const props = defineProps<{
    config: ConfiguracionSmartOlt
    elecciones: Elecciones
    olts: Olt[]
    zonas: Zona[]
    routers: RouterNas[]
    empresa: string
    omitiendo: string | null
}>()

const pestana = defineModel<TipoRed>('pestana', { required: true })

const emit = defineEmits<{
    elegir: [clave: string, eleccion: ElementoTraer]
    omitirSiempre: [elemento: ElementoSmartOlt]
    recomendado: []
    atras: []
    siguiente: []
}>()

const listas = computed<Record<TipoRed, ElementoSmartOlt[]>>(() => ({
    olt: props.config.olts,
    puerto_pon: props.config.puertos_pon,
    vlan: props.config.vlans,
    zona: props.config.zonas,
}))

const eleccionDe = (e: ElementoSmartOlt) => props.elecciones[claveDe(e.tipo, e.smartolt_id)] ?? null
const marcado = (e: ElementoSmartOlt) => {
    const el = eleccionDe(e)
    return !esDecidible(e) ? !noAplica(e) : el !== null && el.accion !== 'omitir'
}

/** Pendientes de decidir en la pestaña: las VLAN nuevas sin router, por ejemplo (contador rojo). */
function porDecidir(tipo: TipoRed): number {
    return listas.value[tipo].filter(e => e.recomendado.requiere_dato !== null && (eleccionDe(e)?.accion ?? 'omitir') === 'omitir').length
}

const pestanas = computed<PestanaItem[]>(() => ([
    { value: 'olt', label: 'OLT', icon: 'i-lucide-server', contador: listas.value.olt.filter(esDecidible).length },
    { value: 'puerto_pon', label: 'Puertos PON', icon: 'i-lucide-git-fork', contador: listas.value.puerto_pon.filter(esDecidible).length },
    { value: 'vlan', label: 'VLAN', icon: 'i-lucide-sliders-horizontal', contador: porDecidir('vlan') || listas.value.vlan.filter(esDecidible).length, tono: porDecidir('vlan') ? 'error' : 'neutral' },
    { value: 'zona', label: 'Zonas', icon: 'i-lucide-map', contador: listas.value.zona.filter(esDecidible).length },
] satisfies PestanaItem[]))

const nombreOltSmartolt = (oltId: unknown) => props.config.olts.find(o => o.smartolt_id === String(oltId))?.nombre ?? `OLT ${String(oltId)}`

/** Los grupos de la pestaña: todas juntas (OLT, zonas) o por OLT (puertos, VLAN). */
const grupos = computed(() => {
    const lista = listas.value[pestana.value]
    if (pestana.value === 'olt' || pestana.value === 'zona') {
        return [{ clave: 'todas', titulo: pestana.value === 'olt' ? 'Todas las OLT' : 'Todas las zonas', elementos: lista }]
    }
    const porOlt = new Map<string, ElementoSmartOlt[]>()
    for (const e of lista) {
        const olt = String((e.smartolt as { olt_id?: unknown }).olt_id ?? '')
        porOlt.set(olt, [...(porOlt.get(olt) ?? []), e])
    }
    return [...porOlt.entries()].map(([olt, elementos]) => ({ clave: olt, titulo: nombreOltSmartolt(olt), elementos }))
})

function resumenGrupo(elementos: ElementoSmartOlt[]): string {
    const decidibles = elementos.filter(e => esDecidible(e) && !noAplica(e))
    const elegidos = decidibles.filter(marcado).length
    return `${elegidos} de ${decidibles.length}`
}

function estadoGrupo(elementos: ElementoSmartOlt[]): boolean | 'indeterminate' {
    const decidibles = elementos.filter(e => esDecidible(e) && !noAplica(e))
    const elegidos = decidibles.filter(marcado).length
    return elegidos === 0 ? false : elegidos === decidibles.length ? true : 'indeterminate'
}

/** Marcar = lo recomendado si no era omitir; si no, la primera acción que tenga sentido. */
function accionAlMarcar(e: ElementoSmartOlt): ElementoTraer {
    const recomendada = eleccionRecomendada(e)
    if (recomendada && recomendada.accion !== 'omitir') {
        return recomendada
    }
    if (e.argos.id) {
        return { tipo: e.tipo as TipoTraida, smartolt_id: e.smartolt_id, accion: 'ligar', destino_id: e.argos.id }
    }
    return { tipo: e.tipo as TipoTraida, smartolt_id: e.smartolt_id, accion: 'crear' }
}

function marcar(e: ElementoSmartOlt, valor: boolean | 'indeterminate') {
    if (!esDecidible(e) || noAplica(e)) {
        return
    }
    emit('elegir', claveDe(e.tipo, e.smartolt_id), valor === true ? accionAlMarcar(e) : { tipo: e.tipo as TipoTraida, smartolt_id: e.smartolt_id, accion: 'omitir' })
}

function marcarGrupo(elementos: ElementoSmartOlt[], valor: boolean | 'indeterminate') {
    for (const e of elementos) {
        marcar(e, valor === true)
    }
}

function opciones(e: ElementoSmartOlt): Array<{ valor: AccionTraida, etiqueta: string, icono: string }> {
    const ligar = { valor: 'ligar' as const, etiqueta: 'Ligar', icono: 'i-lucide-link' }
    const crear = { valor: 'crear' as const, etiqueta: 'Crear', icono: 'i-lucide-plus' }
    const omitir = { valor: 'omitir' as const, etiqueta: 'Omitir', icono: 'i-lucide-circle-x' }
    if (e.tipo === 'vlan') {
        return [ligar, crear, omitir]
    }
    const hayDestino = e.tipo === 'olt' ? props.olts.length > 0 : e.tipo === 'zona' ? props.zonas.length > 0 : opcionesPuerto(e).length > 0
    return hayDestino || e.argos.id ? [ligar, crear, omitir] : [crear, omitir]
}

/** «Ligar» a una VLAN ya en Argos; o «Ligar» a un router: se adopta la que ya está allí (lee el router). */
function accionVisible(e: ElementoSmartOlt): AccionTraida {
    const a = eleccionDe(e)?.accion ?? 'omitir'
    return a === 'adoptar' ? 'ligar' : a
}

function cambiarAccion(e: ElementoSmartOlt, accion: AccionTraida) {
    const clave = claveDe(e.tipo, e.smartolt_id)
    const actual = eleccionDe(e)
    const tipo = e.tipo as TipoTraida
    if (accion === 'ligar') {
        if (e.tipo === 'vlan' && !e.argos.id) {
            emit('elegir', clave, { tipo, smartolt_id: e.smartolt_id, accion: 'adoptar', router_id: actual?.router_id ?? null })
            return
        }
        const destino = actual?.accion === 'ligar' && actual.destino_id ? actual.destino_id : e.recomendado.destino_id ?? e.argos.id ?? null
        emit('elegir', clave, { tipo, smartolt_id: e.smartolt_id, accion: 'ligar', destino_id: destino })
        return
    }
    if (accion === 'crear') {
        emit('elegir', clave, { tipo, smartolt_id: e.smartolt_id, accion: 'crear', router_id: actual?.router_id ?? null, interfaz_padre: actual?.interfaz_padre ?? null })
        return
    }
    emit('elegir', clave, { tipo, smartolt_id: e.smartolt_id, accion: 'omitir' })
}

function cambiar(e: ElementoSmartOlt, cambios: Partial<ElementoTraer>) {
    const actual = eleccionDe(e)
    if (actual) {
        emit('elegir', claveDe(e.tipo, e.smartolt_id), { ...actual, ...cambios })
    }
}

/*
 * Interfaces de cada router para una VLAN nueva (`GET /routers/:id/interfaces`, `red_acceso.descubrir`): una
 * lectura por router mientras dure el paso; sin permiso o si el router no responde, se escribe a mano.
 */
const { puede } = usePermisos()
const interfaces = ref<Record<number, { cargando: boolean, lista: InterfacesRouter['interfaces'] | null, problema: Problem | null }>>({})
const interfacesDe = (routerId: number) => interfaces.value[routerId] ?? null

async function cargarInterfaces(routerId: number, otraVez = false) {
    if (!puede('red_acceso.descubrir')) {
        interfaces.value = { ...interfaces.value, [routerId]: { cargando: false, lista: null, problema: null } }
        return
    }
    if (interfaces.value[routerId] && !otraVez) {
        return
    }
    interfaces.value = { ...interfaces.value, [routerId]: { cargando: true, lista: null, problema: null } }
    const r = await useRouters().interfaces(routerId)
    interfaces.value = { ...interfaces.value, [routerId]: { cargando: false, lista: r.ok ? r.data.interfaces : null, problema: r.ok ? null : r.problema } }
}

watchEffect(() => {
    for (const eleccion of Object.values(props.elecciones)) {
        if (eleccion.tipo === 'vlan' && eleccion.accion === 'crear' && eleccion.router_id) {
            void cargarInterfaces(eleccion.router_id)
        }
    }
})

function itemsInterfaces(routerId: number) {
    return (interfacesDe(routerId)?.lista ?? []).map(i => ({
        label: i.nombre,
        value: i.nombre,
        icon: 'i-lucide-cable',
        description: [i.tipo, i.deshabilitada ? 'deshabilitada' : i.activa === false ? 'sin enlace' : null, i.comentario].filter(Boolean).join(' · '),
        disabled: i.deshabilitada,
    }))
}

/* Destinos para «Ligar». */
const itemsOlts = computed(() => props.olts.map(o => ({ label: [o.nombre, o.modelo].filter(Boolean).join(' · '), value: o.id, icon: 'i-lucide-server' })))
const itemsZonas = computed(() => props.zonas.map(z => ({ label: z.nombre, value: z.id, icon: 'i-lucide-map' })))
const itemsRouters = computed(() => props.routers.map(r => ({ label: r.nombre, value: r.id, icon: 'i-lucide-router' })))

/** Puertos de la OLT de Argos con la que va su OLT de SmartOLT (o todos, con el nombre de su OLT). */
function opcionesPuerto(e: ElementoSmartOlt) {
    const oltSmartolt = String((e.smartolt as { olt_id?: unknown }).olt_id ?? '')
    const padre = props.config.olts.find(o => o.smartolt_id === oltSmartolt)
    const eleccionPadre = padre ? eleccionDe(padre) : null
    const oltArgos = eleccionPadre?.accion === 'ligar' ? eleccionPadre.destino_id : padre?.argos.id ?? null
    const olts = oltArgos ? props.olts.filter(o => o.id === oltArgos) : props.olts
    return olts.flatMap(o => o.puertos.map(p => ({ label: oltArgos ? p.identificador : `${p.identificador} de ${o.nombre}`, value: p.id, icon: 'i-lucide-git-fork' })))
}

function opcionesVlan(e: ElementoSmartOlt) {
    const vlan = (e.smartolt as { vlan?: unknown }).vlan
    const enArgos = e.argos.id ? [{ label: `${e.argos.nombre ?? `VLAN ${String(vlan)}`} · ya en Argos`, value: `vlan:${e.argos.id}`, icon: 'i-lucide-sliders-horizontal' }] : []
    const enRouter = props.routers.map(r => ({ label: `VLAN ${String(vlan)} de ${r.nombre} · ya está en el router`, value: `router:${r.id}`, icon: 'i-lucide-router' }))
    return [...enArgos, ...enRouter]
}

function valorVlan(e: ElementoSmartOlt): string | undefined {
    const el = eleccionDe(e)
    if (el?.accion === 'ligar' && el.destino_id) {
        return `vlan:${el.destino_id}`
    }
    if (el?.accion === 'adoptar' && el.router_id) {
        return `router:${el.router_id}`
    }
    return undefined
}

function elegirVlan(e: ElementoSmartOlt, valor: unknown) {
    const [clase, id] = String(valor).split(':')
    const clave = claveDe(e.tipo, e.smartolt_id)
    if (clase === 'vlan') {
        emit('elegir', clave, { tipo: 'vlan', smartolt_id: e.smartolt_id, accion: 'ligar', destino_id: Number(id) })
    }
    else if (clase === 'router') {
        emit('elegir', clave, { tipo: 'vlan', smartolt_id: e.smartolt_id, accion: 'adoptar', router_id: Number(id) })
    }
}

function itemsLigar(e: ElementoSmartOlt) {
    return e.tipo === 'olt' ? itemsOlts.value : e.tipo === 'zona' ? itemsZonas.value : opcionesPuerto(e)
}

/** Lo que va debajo de las acciones: por qué, o qué pasa con lo elegido. */
function nota(e: ElementoSmartOlt): { texto: string, tono: 'muted' | 'warning' } {
    const el = eleccionDe(e)
    const falta = el ? faltaDato(el) : null
    if (e.tipo === 'vlan' && el?.accion === 'crear') {
        if (falta === 'router') {
            return { texto: 'Falta el router. Al crearla se escribe en el MikroTik; no corta sesiones.', tono: 'warning' }
        }
        if (falta === 'interfaz') {
            return { texto: 'Falta la interfaz. Al crearla se escribe en el MikroTik; no corta sesiones.', tono: 'warning' }
        }
        return { texto: 'Se crea en el router elegido: se escribe en el MikroTik; no corta sesiones.', tono: 'warning' }
    }
    if (e.tipo === 'vlan' && el?.accion === 'adoptar') {
        return el.router_id ? { texto: 'Se registra como «adoptada»: Argos la lee del router y no la cambia.', tono: 'muted' } : { texto: 'Elige el router donde ya está.', tono: 'warning' }
    }
    if (e.tipo === 'vlan' && (el?.accion ?? 'omitir') === 'omitir' && e.recomendado.requiere_dato === 'router') {
        return { texto: 'Apagada por defecto. Para crearla: elige «Crear», el router y la interfaz.', tono: 'muted' }
    }
    if (el?.accion === 'ligar' && !el.destino_id) {
        return { texto: 'Elige con qué registro de Argos se liga.', tono: 'warning' }
    }
    if (e.argos.estado === 'distinto' && e.argos.diferencias.length) {
        const dif = e.argos.diferencias.map(d => `${d.campo}: ${d.smartolt ?? '—'} en SmartOLT, ${d.argos ?? '—'} en Argos`).join('; ')
        return { texto: `Distinto: ${dif}. Argos conserva sus datos; solo se liga.`, tono: 'muted' }
    }
    if (el?.accion === 'crear' && e.tipo !== 'vlan') {
        return { texto: e.recomendado.accion === 'crear' ? e.recomendado.motivo : `Se crea «${e.nombre}» en Argos y se liga`, tono: 'muted' }
    }
    return { texto: e.recomendado.accion === (el?.accion ?? 'omitir') || e.recomendado.accion === 'nada' ? e.recomendado.motivo : el?.accion === 'omitir' ? 'Lo omites esta vez' : e.recomendado.motivo, tono: 'muted' }
}

function detalle(e: ElementoSmartOlt): string {
    const s = e.smartolt as Record<string, unknown>
    const partes: string[] = []
    if (e.tipo === 'olt') {
        partes.push(String(s.modelo ?? s.hardware ?? ''), String(s.ip ?? ''))
        if (s.subscription_expired) {
            partes.push('suscripción vencida en SmartOLT')
        }
        else if (e.argos.ligado && e.argos.nombre) {
            partes.push(`ligada a ${e.argos.nombre}`)
        }
    }
    else if (e.tipo === 'puerto_pon') {
        partes.push(`${String(s.onus ?? 0)} ONU`, `en Argos ${String(s.identificador_argos ?? '')}`)
    }
    else if (e.tipo === 'vlan') {
        partes.push(String(s.descripcion ?? s.scope ?? ''))
    }
    else if (e.argos.nombre && e.argos.nombre !== e.nombre) {
        partes.push(`en Argos «${e.argos.nombre}»`)
    }
    return partes.filter(Boolean).join(' · ')
}

function menu(e: ElementoSmartOlt): DropdownMenuItem[] {
    return [
        { label: 'Omitir esta vez', description: 'Se vuelve a sugerir la próxima vez que traigas.', icon: 'i-lucide-circle-x', onSelect: () => emit('elegir', claveDe(e.tipo, e.smartolt_id), { tipo: e.tipo as TipoTraida, smartolt_id: e.smartolt_id, accion: 'omitir' }) },
        { label: 'Omitir siempre', description: 'No se vuelve a sugerir. Se puede deshacer en la cuenta: «Omitidos siempre».', icon: 'i-lucide-eye-off', onSelect: () => emit('omitirSiempre', e) },
    ]
}

const elementos = computed(() => elementosParaTraer(props.config, props.elecciones))
const conteo = computed(() => conteoElecciones(elementos.value))
</script>

<template>
    <SmartoltTraerTarjeta
        titulo="2 · Red"
        subtitulo="Marca lo que quieres en Argos. Lo que dejes sin marcar se omite esta vez."
        sin-relleno
    >
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-(--ax-borde) px-4 py-3 sm:px-5">
            <Pestanas
                v-model="pestana"
                :items="pestanas"
                etiqueta="Qué revisar"
            />
            <UButton
                label="Volver a lo recomendado"
                icon="i-lucide-zap"
                color="neutral"
                variant="ghost"
                class="max-lg:hidden"
                data-prueba="traer-volver-recomendado"
                @click="emit('recomendado')"
            />
        </div>

        <div
            v-if="pestana === 'vlan'"
            class="px-4 pt-3 sm:px-5"
        >
            <UAlert
                color="info"
                variant="subtle"
                icon="i-lucide-info"
            >
                <template #description>
                    <b>Una VLAN vive en el router del PPPoE, no en la OLT.</b> Si ya existe en el router, se liga sin tocarlo. Crearla escribe en el MikroTik: por eso las nuevas vienen apagadas y tú eliges router e interfaz.
                </template>
            </UAlert>
        </div>

        <div
            role="table"
            :aria-label="pestanas.find(p => p.value === pestana)?.label"
            class="flex flex-col"
            data-prueba="traer-red-tabla"
        >
            <div
                role="row"
                class="hidden grid-cols-[2rem_minmax(0,1fr)_8.5rem_minmax(0,1.4fr)_2rem] gap-3 border-b border-(--ax-borde) bg-(--ax-cabecera-tabla) px-5 py-2 text-xs font-semibold tracking-wide text-muted uppercase lg:grid"
            >
                <span role="columnheader"><span class="sr-only">Elegido</span></span>
                <span role="columnheader">De SmartOLT</span>
                <span role="columnheader">Estado</span>
                <span role="columnheader">Qué hacer en Argos</span>
                <span role="columnheader"><span class="sr-only">Más</span></span>
            </div>
            <p
                v-if="!grupos.length || !grupos.some(g => g.elementos.length)"
                class="px-5 py-10 text-center text-sm text-muted"
            >
                SmartOLT no tiene nada de esto en esta cuenta.
            </p>
            <template
                v-for="g in grupos"
                :key="g.clave"
            >
                <div
                    v-if="g.elementos.length"
                    role="row"
                    class="flex items-center gap-3 border-b border-(--ax-borde) px-4 py-2.5 sm:px-5"
                    :data-grupo="g.clave"
                >
                    <UCheckbox
                        :model-value="estadoGrupo(g.elementos)"
                        :aria-label="`Elegir ${g.titulo}`"
                        :disabled="!g.elementos.some(e => esDecidible(e) && !noAplica(e))"
                        @update:model-value="v => marcarGrupo(g.elementos, v)"
                    />
                    <span class="font-semibold text-highlighted">{{ g.titulo }}</span>
                    <span class="text-xs text-muted">{{ resumenGrupo(g.elementos) }}<template v-if="g.clave === 'todas'"> elegidas · lo nuevo se crea en {{ props.empresa }}</template></span>
                </div>
                <div
                    v-for="e in g.elementos"
                    :key="e.smartolt_id"
                    role="row"
                    class="grid grid-cols-[2rem_minmax(0,1fr)_2rem] items-start gap-x-3 gap-y-2 border-b border-(--ax-borde) px-4 py-3 sm:px-5 lg:grid-cols-[2rem_minmax(0,1fr)_8.5rem_minmax(0,1.4fr)_2rem] lg:items-center"
                    :data-elemento="claveDe(e.tipo, e.smartolt_id)"
                >
                    <div role="cell">
                        <UCheckbox
                            :model-value="marcado(e)"
                            :disabled="!esDecidible(e) || noAplica(e)"
                            :aria-label="`Traer ${e.nombre}`"
                            @update:model-value="v => marcar(e, v)"
                        />
                    </div>
                    <div
                        role="cell"
                        class="min-w-0"
                    >
                        <p class="flex flex-wrap items-center gap-2 font-semibold text-highlighted">
                            <span class="truncate">{{ e.nombre }}</span>
                            <UBadge
                                :label="estadoElemento(e).etiqueta"
                                :icon="estadoElemento(e).icono"
                                :color="estadoElemento(e).color"
                                variant="subtle"
                                size="sm"
                                class="lg:hidden"
                            />
                        </p>
                        <p class="truncate text-xs text-muted">
                            {{ detalle(e) }}
                        </p>
                    </div>
                    <div
                        role="cell"
                        class="max-lg:hidden"
                    >
                        <UBadge
                            :label="estadoElemento(e).etiqueta"
                            :icon="estadoElemento(e).icono"
                            :color="estadoElemento(e).color"
                            variant="subtle"
                        />
                    </div>
                    <div
                        role="cell"
                        class="col-span-2 col-start-2 flex min-w-0 flex-col gap-2 lg:col-span-1 lg:col-start-auto"
                    >
                        <p
                            v-if="!esDecidible(e)"
                            class="flex items-center gap-1.5 text-sm text-muted"
                        >
                            <UIcon
                                name="i-lucide-check"
                                class="size-4"
                            />Nada que hacer
                        </p>
                        <p
                            v-else-if="noAplica(e)"
                            class="text-sm text-muted"
                        >
                            No aplica: {{ e.recomendado.motivo }}
                        </p>
                        <template v-else>
                            <SmartoltTraerAccion
                                :model-value="accionVisible(e)"
                                :opciones="opciones(e)"
                                :nombre="e.nombre"
                                @update:model-value="a => cambiarAccion(e, a)"
                            />
                            <!-- Ligar: a qué registro de Argos. -->
                            <USelectMenu
                                v-if="e.tipo === 'vlan' && accionVisible(e) === 'ligar'"
                                :model-value="valorVlan(e)"
                                :items="opcionesVlan(e)"
                                value-key="value"
                                placeholder="¿Dónde está esta VLAN?"
                                icon="i-lucide-router"
                                class="w-full max-w-80"
                                :color="valorVlan(e) ? 'neutral' : 'warning'"
                                :highlight="!valorVlan(e)"
                                :aria-label="`Ligar ${e.nombre}`"
                                @update:model-value="v => elegirVlan(e, v)"
                            />
                            <USelectMenu
                                v-else-if="accionVisible(e) === 'ligar'"
                                :model-value="eleccionDe(e)?.destino_id ?? undefined"
                                :items="itemsLigar(e)"
                                value-key="value"
                                placeholder="Elegir en Argos"
                                :icon="ICONO_TIPO[e.tipo]"
                                class="w-full max-w-72"
                                :color="eleccionDe(e)?.destino_id ? 'neutral' : 'warning'"
                                :highlight="!eleccionDe(e)?.destino_id"
                                :aria-label="`Ligar ${e.nombre} con`"
                                @update:model-value="v => cambiar(e, { destino_id: typeof v === 'number' ? v : null })"
                            />
                            <!-- Crear una VLAN: router e interfaz (se escribe en el MikroTik). -->
                            <div
                                v-if="e.tipo === 'vlan' && accionVisible(e) === 'crear'"
                                class="flex flex-wrap gap-2"
                            >
                                <USelectMenu
                                    :model-value="eleccionDe(e)?.router_id ?? undefined"
                                    :items="itemsRouters"
                                    value-key="value"
                                    placeholder="Elegir router"
                                    icon="i-lucide-router"
                                    class="min-w-44"
                                    :color="eleccionDe(e)?.router_id ? 'neutral' : 'warning'"
                                    :highlight="!eleccionDe(e)?.router_id"
                                    :aria-label="`Router de ${e.nombre}`"
                                    data-prueba="traer-vlan-router"
                                    @update:model-value="v => cambiar(e, { router_id: typeof v === 'number' ? v : null, interfaz_padre: null })"
                                />
                                <!-- Interfaz: el desplegable con lo que el router dice ahora (`GET /routers/:id/interfaces`). -->
                                <USelectMenu
                                    v-if="eleccionDe(e)?.router_id && interfacesDe(eleccionDe(e)!.router_id!)?.lista"
                                    :model-value="eleccionDe(e)?.interfaz_padre ?? undefined"
                                    :items="itemsInterfaces(eleccionDe(e)!.router_id!)"
                                    value-key="value"
                                    placeholder="Interfaz"
                                    icon="i-lucide-cable"
                                    class="min-w-40"
                                    :color="eleccionDe(e)?.interfaz_padre ? 'neutral' : 'warning'"
                                    :highlight="!eleccionDe(e)?.interfaz_padre"
                                    :aria-label="`Interfaz de ${e.nombre}`"
                                    data-prueba="traer-vlan-interfaz"
                                    @update:model-value="v => cambiar(e, { interfaz_padre: typeof v === 'string' ? v : null })"
                                />
                                <USelectMenu
                                    v-else-if="!eleccionDe(e)?.router_id || interfacesDe(eleccionDe(e)!.router_id!)?.cargando"
                                    :model-value="undefined"
                                    :items="[]"
                                    placeholder="Interfaz"
                                    icon="i-lucide-cable"
                                    class="min-w-40"
                                    disabled
                                    :loading="Boolean(eleccionDe(e)?.router_id)"
                                    :aria-label="`Interfaz de ${e.nombre}`"
                                />
                                <!-- Sin el permiso de leer el router, o si no respondió: se escribe a mano, con el error a la vista. -->
                                <UInput
                                    v-else
                                    :model-value="eleccionDe(e)?.interfaz_padre ?? ''"
                                    icon="i-lucide-cable"
                                    placeholder="Interfaz (sfp1, bridge…)"
                                    class="w-44"
                                    :aria-label="`Interfaz de ${e.nombre}`"
                                    data-prueba="traer-vlan-interfaz-manual"
                                    @update:model-value="v => cambiar(e, { interfaz_padre: String(v) })"
                                />
                                <p
                                    v-if="eleccionDe(e)?.router_id && interfacesDe(eleccionDe(e)!.router_id!)?.problema"
                                    class="flex basis-full flex-wrap items-center gap-1 text-xs text-error"
                                    role="alert"
                                    data-prueba="traer-interfaces-error"
                                >
                                    No se pudieron leer las interfaces: {{ interfacesDe(eleccionDe(e)!.router_id!)!.problema!.detail ?? interfacesDe(eleccionDe(e)!.router_id!)!.problema!.title }}. Escríbela a mano o
                                    <UButton
                                        label="Reintentar"
                                        variant="link"
                                        size="xs"
                                        class="p-0"
                                        @click="cargarInterfaces(eleccionDe(e)!.router_id!, true)"
                                    />
                                </p>
                            </div>
                            <p
                                class="text-xs"
                                :class="nota(e).tono === 'warning' ? 'text-warning' : 'text-muted'"
                            >
                                {{ nota(e).texto }}
                            </p>
                        </template>
                    </div>
                    <div
                        role="cell"
                        class="col-start-3 row-start-1 lg:col-start-auto lg:row-start-auto"
                    >
                        <UDropdownMenu
                            v-if="esDecidible(e) && !noAplica(e)"
                            :items="menu(e)"
                            :content="{ align: 'end' }"
                            :ui="{ content: 'w-72' }"
                        >
                            <UButton
                                icon="i-lucide-ellipsis"
                                color="neutral"
                                variant="ghost"
                                size="sm"
                                :loading="props.omitiendo === claveDe(e.tipo, e.smartolt_id)"
                                :aria-label="`Más de ${e.nombre}`"
                            />
                        </UDropdownMenu>
                    </div>
                </div>
            </template>
        </div>

        <template #pie>
            <p class="min-w-0 flex-1 text-sm text-muted max-lg:hidden">
                <b class="text-highlighted">Se crean {{ conteo.crear }} · se ligan {{ conteo.ligar }} · se omiten {{ conteo.omitir }}</b> · cambia lo que quieras: se guarda solo al traer
            </p>
            <UButton
                label="Atrás"
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="outline"
                size="lg"
                :ui="{ label: 'max-lg:sr-only' }"
                data-prueba="traer-atras"
                @click="emit('atras')"
            />
            <UButton
                label="Planes"
                trailing-icon="i-lucide-chevron-right"
                size="lg"
                class="glow-brand max-lg:justify-center"
                data-prueba="traer-siguiente"
                @click="emit('siguiente')"
            />
        </template>
    </SmartoltTraerTarjeta>
</template>
