<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Ficha del router › «Red e IPs» (tableros `Redes1216RouterRed` y `Redes1216RouterRedMovil`,
 * aprobados por el PM el 17 dic), sobre `GET /routers/:id/direccionamiento` y `GET /routers/:id/red-acceso`:
 *
 * 1. Resumen de cuatro cifras (IPv4, redes llenas, IPv6, red de acceso).
 * 2. La alerta roja de red agotada y un solo aviso de IPv6 agrupado por lo que falta.
 * 3. Secciones IPv4 · IPv6 · Red de acceso dentro de la misma tarjeta, cada una con su acción.
 * 4. IPv4: la lista con uso legible, estado con ícono y texto, menú ⋯ y filtros (Todas, Llenas,
 *    Públicas); al lado, la vista rápida de la red elegida con su mapa IP por IP. En el teléfono la
 *    vista rápida va a pantalla completa con «Editar» y «Mover» abajo.
 * 5. Estados: cargando, vacío, error con «Reintentar» (sin cifras ni avisos) y solo lectura.
 *
 * Quien lo monta ya comprobó `routers.ver`.
 */
const props = defineProps<{
    router: RouterNas
}>()

const emit = defineEmits<{
    /** El router cambió (por ejemplo «No usar IPv6 en este router»): la ficha guarda la versión nueva. */
    actualizado: [router: RouterNas]
}>()

const route = useRoute()
const { puede } = usePermisos()

/* Direccionamiento */
const datos = shallowRef<DireccionamientoRouter | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

async function cargar() {
    cargando.value = true
    const resultado = await useRouters().direccionamiento(props.router.id)
    cargando.value = false
    datos.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
}

/* Red de acceso: solo para su cifra del resumen (la sección la lee ella misma). */
const acceso = shallowRef<RedAccesoRouter | null>(null)
const accesoProblema = ref<Problem | null>(null)
const accesoCargando = ref(false)

async function cargarAcceso() {
    if (!puede('red_acceso.ver')) {
        return
    }
    accesoCargando.value = true
    const resultado = await useRedAcceso().ver(props.router.id)
    accesoCargando.value = false
    acceso.value = resultado.ok ? resultado.data : null
    accesoProblema.value = resultado.ok ? null : resultado.problema
}

function recargar() {
    void cargar()
    void cargarAcceso()
}

watch(() => props.router.id, recargar, { immediate: true })

const redes = computed(() => datos.value?.redes_ipv4 ?? [])
const bloques = computed(() => datos.value?.bloques_ipv6 ?? [])
const planes = computed(() => datos.value?.planes ?? [])
const aviso = computed(() => agruparAvisoIpv6(planes.value))
const agotada = computed(() => avisoAgotada(planes.value, redes.value))
const soloLectura = computed(() => !puede('redes.crear') && !puede('redes.editar'))

/* Secciones: IPv4 · IPv6 · Red de acceso (`?seccion=`). */
type Seccion = 'v4' | 'v6' | 'acc'
/**
 * La sección pedida: `?seccion=` o, desde los enlaces viejos, la sección que tiene lo que pedían:
 * `?pestana=pools` (bloques y pools IPv6) lleva a IPv6 y `?pestana=red-acceso` a la red de acceso.
 */
function seccionInicial(): Seccion {
    const pedida = String(route.query.seccion ?? '')
    if (pedida === 'v4' || pedida === 'v6' || pedida === 'acc') {
        return pedida
    }
    if (route.query.pestana === 'pools') {
        return 'v6'
    }
    return route.query.pestana === 'red-acceso' && puede('red_acceso.ver') ? 'acc' : 'v4'
}
const seccion = ref<Seccion>(seccionInicial())
watch(seccion, (valor) => {
    void navigateTo({ query: { ...route.query, seccion: valor === 'v4' ? undefined : valor } }, { replace: true })
})

const textoV6 = computed(() => {
    if (!datos.value) {
        return 'IPv6'
    }
    if (ipv6Apagado.value) {
        return 'IPv6 · no se usa'
    }
    if (!bloques.value.length) {
        return 'IPv6 · sin bloque'
    }
    return `IPv6 · ${bloques.value.length} ${bloques.value.length === 1 ? 'bloque' : 'bloques'}`
})

const secciones = computed<PestanaItem[]>(() => [
    { label: datos.value ? `IPv4 · ${redes.value.length}` : 'IPv4', value: 'v4', icon: 'i-lucide-network' },
    { label: textoV6.value, value: 'v6', icon: 'i-lucide-globe' },
    ...(puede('red_acceso.ver') ? [{ label: acceso.value ? `Red de acceso · ${acceso.value.vlans.length}` : 'Red de acceso', value: 'acc', icon: 'i-lucide-sliders-horizontal' }] : []),
])

/* Filtro de la lista IPv4: Todas · Llenas · Públicas. */
const filtro = ref<FiltroRedes>('todas')
const filtros = computed<PestanaItem[]>(() => {
    const llenas = redes.value.filter(r => pasaFiltro(r, 'llenas')).length
    const publicas = redes.value.filter(r => pasaFiltro(r, 'publicas')).length
    return [
        { label: 'Todas', value: 'todas' },
        { label: `Llenas · ${llenas}`, value: 'llenas' },
        { label: `Públicas · ${publicas}`, value: 'publicas' },
    ]
})
const visibles = computed(() => ordenarRedes(redes.value.filter(r => pasaFiltro(r, filtro.value))))

/** Planes que toman IPv4 de las redes del router (para «Planes que la usan»). */
const planesDeRedes = computed(() => planes.value.filter(p => p.ipv4.origen === 'redes').map(p => p.nombre))

/* Vista rápida: al lado en pantalla ancha; a pantalla completa en el teléfono. */
const elegidaId = ref<number | null>(null)
const elegida = computed(() => redes.value.find(r => r.id === elegidaId.value) ?? null)
const rapidaMovil = ref(false)

watch(visibles, (lista) => {
    if (elegidaId.value !== null && !redes.value.some(r => r.id === elegidaId.value)) {
        elegidaId.value = null
    }
    if (elegidaId.value === null && esPantallaAncha()) {
        elegidaId.value = lista[0]?.id ?? null
    }
})

function elegir(red: RedIpv4) {
    elegidaId.value = red.id
    rapidaMovil.value = !esPantallaAncha()
}

/** Desde «Abrir» (red repetida) o «Ver» (isla): la red en su lista. */
function abrirRed(id: number) {
    seccion.value = 'v4'
    filtro.value = 'todas'
    elegidaId.value = id
    rapidaMovil.value = !esPantallaAncha()
}

/* Agregar o editar red (panel lateral). */
const panelAbierto = ref(false)
const panelRed = shallowRef<RedIpv4 | null>(null)

function agregarRed() {
    panelRed.value = null
    panelAbierto.value = true
}

function editarRed(red: RedIpv4) {
    rapidaMovil.value = false
    panelRed.value = red
    panelAbierto.value = true
}

async function alGuardarRed(red: RedIpv4) {
    await cargar()
    elegidaId.value = red.id
}

/* IPv6: bloque y pools. */
const bloqueAbierto = ref(false)
const bloqueEditado = shallowRef<Ipv6Bloque | null>(null)
const poolAbierto = ref(false)
const poolBloque = shallowRef<Ipv6Bloque | null>(null)
const poolEditado = shallowRef<Ipv6Pool | null>(null)
const poolTipo = ref<Ipv6Pool['tipo'] | null>(null)
const poolTamano = ref<Ipv6Pool['tamano_entrega'] | null>(null)
const poolsDe = computed<Record<number, Ipv6Pool[]>>(() => Object.fromEntries(bloques.value.map(b => [b.id, b.pools])))

function abrirBloque(bloque: Ipv6Bloque | null) {
    bloqueEditado.value = bloque
    bloqueAbierto.value = true
}

function abrirPool(bloque: Ipv6Bloque, pool: Ipv6Pool | null, tipo: Ipv6Pool['tipo'] | null = null, tamano: Ipv6Pool['tamano_entrega'] | null = null) {
    poolBloque.value = bloque
    poolEditado.value = pool
    poolTipo.value = tipo
    poolTamano.value = tamano
    poolAbierto.value = true
}

function agregarPoolDesdeAviso(tipo: Ipv6Pool['tipo'], tamano: Ipv6Pool['tamano_entrega']) {
    const bloque = bloques.value[0]
    if (bloque) {
        abrirPool(bloque, null, tipo, tamano)
    }
}

/* «No usar IPv6 en este router» (pregunta 2 del PM, 17 dic): `PUT /routers/:id` con `ipv6_desactivado`. */
const ipv6Apagado = computed(() => Boolean(datos.value?.ipv6_desactivado ?? props.router.ipv6_desactivado))
const cambiandoIpv6 = ref(false)
const isla = useIsla()

async function usarIpv6(usar: boolean) {
    cambiandoIpv6.value = true
    const resultado = await useRouters().editar(props.router.id, { version: props.router.version, ipv6_desactivado: !usar })
    cambiandoIpv6.value = false
    if (!resultado.ok) {
        isla.avisarHecho(mensajeIsla(resultado.problema), { error: true })
        return
    }
    emit('actualizado', resultado.data)
    isla.avisarHecho(usar ? `${props.router.nombre} vuelve a avisar lo que falta de IPv6` : `${props.router.nombre} no usa IPv6: el aviso se apagó`)
    await cargar()
}

/* Mover una red o un bloque a otro router. */
const migrarAbierto = ref(false)
const migrar = shallowRef<{ tipo: 'red' | 'bloque', entidad: RedIpv4 | Ipv6Bloque } | null>(null)
const acompanantes = computed(() => (migrar.value?.tipo === 'red' ? (puede('ipv6.migrar') ? bloques.value : []) : (puede('redes.migrar') ? redes.value : [])))

function abrirMigrar(tipo: 'red' | 'bloque', entidad: RedIpv4 | Ipv6Bloque) {
    rapidaMovil.value = false
    migrar.value = { tipo, entidad }
    migrarAbierto.value = true
}

/* Red de acceso: sus acciones van en la barra de secciones. */
const accesoRef = useTemplateRef<{ abrirDescubrir: () => void, abrirVlan: (vlan: null) => void }>('seccionAcceso')

/** Error al leer: «El servidor no respondió (503). No se muestra ningún total ni aviso hasta leerlas.» */
const textoError = computed(() => {
    const p = problema.value
    if (!p) {
        return ''
    }
    const motivo = p.detail ?? (p.status >= 500 ? `El servidor no respondió (${p.status}).` : p.title)
    return `${motivo.endsWith('.') ? motivo : `${motivo}.`} No se muestra ningún total ni aviso hasta leerlas.`
})
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-3"
        data-prueba="router-red-ips"
    >
        <UAlert
            v-if="soloLectura"
            color="neutral"
            variant="subtle"
            icon="i-lucide-eye"
            title="Solo puedes ver."
            description="Agregar o cambiar redes necesita los permisos «redes.crear» y «redes.editar». Pídeselos a un administrador."
            :ui="{ root: 'border-s-4 border-s-(--ui-text-muted)' }"
            data-prueba="red-solo-lectura"
        />

        <template v-if="datos && !problema">
            <RedIpsResumen
                :datos="datos"
                :ipv6-apagado="ipv6Apagado"
                :acceso="acceso"
                :acceso-problema="accesoProblema"
                :acceso-cargando="accesoCargando"
                @reintentar-acceso="cargarAcceso"
            />
            <UAlert
                v-if="agotada"
                color="error"
                variant="subtle"
                icon="i-lucide-circle-x"
                :title="agotada.titulo"
                :description="agotada.detalle"
                :actions="puede('redes.crear') ? [{ label: 'Agregar red', icon: 'i-lucide-plus', color: 'neutral', variant: 'outline', onClick: agregarRed }] : undefined"
                :ui="{ root: 'border-s-4 border-s-error' }"
                data-prueba="red-agotada"
            />
            <RedAvisoIpv6
                v-if="aviso && !ipv6Apagado"
                :aviso="aviso"
                :tiene-bloque="bloques.length > 0"
                :apagando="cambiandoIpv6"
                @agregar-bloque="abrirBloque(null)"
                @agregar-pool="agregarPoolDesdeAviso"
                @no-usar-ipv6="usarIpv6(false)"
            />
        </template>

        <div class="flex flex-wrap items-center gap-2">
            <Pestanas
                v-model="seccion"
                :items="secciones"
                etiqueta="Secciones de la red"
                class="max-sm:w-full"
                data-prueba="secciones-red"
            />
            <span class="flex-1" />
            <template v-if="seccion === 'v4'">
                <Pestanas
                    v-if="datos && redes.length"
                    v-model="filtro"
                    :items="filtros"
                    etiqueta="Filtrar redes"
                    class="hidden sm:flex"
                    data-prueba="filtro-redes"
                />
                <!-- En el teléfono la barra fija de abajo ya es de la ficha (Probar conexión): aquí, a todo lo ancho. -->
                <UButton
                    v-if="puede('redes.crear')"
                    label="Agregar red"
                    icon="i-lucide-plus"
                    class="rounded-full max-sm:w-full max-sm:justify-center"
                    data-prueba="agregar-red"
                    @click="agregarRed"
                />
            </template>
            <UButton
                v-else-if="seccion === 'v6' && puede('ipv6.crear') && bloques.length"
                label="Agregar bloque IPv6"
                icon="i-lucide-plus"
                class="rounded-full"
                data-prueba="agregar-bloque"
                @click="abrirBloque(null)"
            />
            <template v-else-if="seccion === 'acc'">
                <UButton
                    v-if="puede('red_acceso.descubrir')"
                    label="Detectar en el router"
                    icon="i-lucide-refresh-cw"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    data-prueba="abrir-descubrir"
                    @click="accesoRef?.abrirDescubrir()"
                />
                <UButton
                    v-if="puede('vlans.crear')"
                    label="Nueva VLAN"
                    icon="i-lucide-plus"
                    class="rounded-full"
                    data-prueba="nueva-vlan"
                    @click="accesoRef?.abrirVlan(null)"
                />
            </template>
        </div>

        <UAlert
            v-if="problema"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-x"
            title="No se pudieron leer las redes de este router."
            :description="textoError"
            :actions="[{ label: 'Reintentar', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', loading: cargando, onClick: () => void cargar() }]"
            :ui="{ root: 'border-s-4 border-s-error' }"
            data-prueba="red-error"
        />

        <!-- IPv4 -->
        <div
            v-else-if="seccion === 'v4'"
            class="-mx-3 grid min-w-0 border-t border-(--ax-borde) sm:-mx-4"
            :class="elegida ? 'xl:grid-cols-[minmax(0,1fr)_23rem]' : ''"
        >
            <div class="min-w-0">
                <div
                    v-if="!datos"
                    class="flex flex-col gap-3 p-4"
                    aria-busy="true"
                    data-prueba="red-cargando"
                >
                    <USkeleton
                        v-for="n in 7"
                        :key="n"
                        class="h-6 w-full"
                    />
                </div>
                <UEmpty
                    v-else-if="!redes.length"
                    icon="i-lucide-network"
                    title="Este router todavía no tiene redes IPv4"
                    description="Sin una red, sus servicios no pueden recibir IP. Agrega la primera: escribe la red y la calculadora rellena el gateway y el rango."
                    variant="naked"
                    class="py-16"
                    :actions="puede('redes.crear') ? [{ label: 'Agregar red', icon: 'i-lucide-plus', class: 'rounded-full', onClick: agregarRed }] : undefined"
                    data-prueba="red-vacio"
                />
                <RedesIpv4Lista
                    v-else
                    :grupos="[{ id: router.id, nombre: router.nombre, redes: visibles }]"
                    :elegida-id="elegidaId"
                    @elegir="elegir"
                    @editar="editarRed"
                    @mover="red => abrirMigrar('red', red)"
                >
                    <template #vacio>
                        <UEmpty
                            icon="i-lucide-filter"
                            title="Ninguna red con ese filtro"
                            variant="naked"
                        />
                    </template>
                </RedesIpv4Lista>
            </div>
            <aside
                v-if="elegida"
                class="hidden min-h-0 min-w-0 border-s border-(--ax-borde) xl:flex"
                aria-label="Vista rápida de la red"
            >
                <RedIpv4Rapida
                    :red="elegida"
                    :router-nombre="router.nombre"
                    :planes="planesDeRedes"
                    @editar="editarRed(elegida)"
                    @mover="abrirMigrar('red', elegida)"
                    @cerrar="elegidaId = null"
                />
            </aside>
        </div>

        <!-- IPv6 -->
        <div
            v-else-if="seccion === 'v6'"
            class="-mx-3 border-t border-(--ax-borde) pt-4 sm:-mx-4"
        >
            <UAlert
                v-if="datos && ipv6Apagado"
                color="neutral"
                variant="subtle"
                icon="i-lucide-globe-lock"
                title="Este router no usa IPv6."
                description="No se avisa lo que falta de IPv6 para sus planes. Sus servicios solo reciben IPv4."
                :actions="puede('routers.editar') ? [{ label: 'Volver a usar IPv6', icon: 'i-lucide-globe', color: 'neutral', variant: 'outline', loading: cambiandoIpv6, onClick: () => void usarIpv6(true) }] : undefined"
                class="mx-3 mb-4 sm:mx-4"
                data-prueba="ipv6-apagado"
            />
            <div
                v-if="!datos"
                class="flex flex-col gap-3 p-4"
                aria-busy="true"
            >
                <USkeleton class="h-24 w-full" />
            </div>
            <RouterIpv6Seccion
                v-else
                :bloques="bloques"
                :planes-ipv6="aviso?.planesIpv6 ?? planes.filter(p => p.ipv6 !== null).length"
                :planes-pendientes="aviso?.planes ?? 0"
                @agregar-bloque="abrirBloque(null)"
                @editar-bloque="abrirBloque"
                @mover-bloque="b => abrirMigrar('bloque', b)"
                @agregar-pool="b => abrirPool(b, null)"
                @editar-pool="(b, p) => abrirPool(b, p)"
            />
        </div>

        <!-- Red de acceso -->
        <RouterRedAcceso
            v-else-if="seccion === 'acc' && puede('red_acceso.ver')"
            ref="seccionAcceso"
            :router="router"
            embebida
            @cambiado="cargarAcceso"
        />

        <USlideover
            v-if="elegida"
            v-model:open="rapidaMovil"
            :title="elegida.cidr"
            :description="[elegida.nombre, router.nombre].filter(Boolean).join(' · ')"
            class="xl:hidden"
            :ui="{ content: 'max-w-none sm:max-w-md', title: 'font-mono', footer: 'gap-2' }"
            data-prueba="rapida-movil"
        >
            <template #body>
                <RedIpv4Rapida
                    :red="elegida"
                    :router-nombre="router.nombre"
                    :planes="planesDeRedes"
                    sin-cabecera
                />
            </template>
            <template
                v-if="puede('redes.editar') || puede('redes.migrar')"
                #footer
            >
                <UButton
                    v-if="puede('redes.editar')"
                    label="Editar"
                    :icon="ICONOS.editar"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    @click="editarRed(elegida)"
                />
                <UButton
                    v-if="puede('redes.migrar')"
                    label="Mover"
                    icon="i-lucide-arrow-right-left"
                    color="neutral"
                    variant="outline"
                    class="rounded-full"
                    @click="abrirMigrar('red', elegida)"
                />
            </template>
        </USlideover>

        <RedIpv4Panel
            v-model:open="panelAbierto"
            :router-id="router.id"
            :router-nombre="router.nombre"
            :red="panelRed"
            @guardado="alGuardarRed"
            @abrir="abrirRed"
        />
        <Ipv6BloqueModal
            v-if="puede('ipv6.crear') || puede('ipv6.editar')"
            v-model:open="bloqueAbierto"
            :router-id="router.id"
            :bloque="bloqueEditado"
            @guardado="cargar"
        />
        <Ipv6PoolModal
            v-if="poolBloque && (puede('ipv6.crear') || puede('ipv6.editar'))"
            v-model:open="poolAbierto"
            :bloque="poolBloque"
            :pools="poolsDe[poolBloque.id] ?? []"
            :pool="poolEditado"
            :tipo-inicial="poolTipo"
            :tamano-inicial="poolTamano"
            @guardado="cargar"
        />
        <PoolMigrarModal
            v-if="migrar"
            v-model:open="migrarAbierto"
            :tipo="migrar.tipo"
            :entidad="migrar.entidad"
            :acompanantes="acompanantes"
            @migrado="cargar"
        />
    </div>
</template>
