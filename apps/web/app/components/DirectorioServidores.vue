<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { DropdownMenuItem, FormSubmitEvent } from '@nuxt/ui'
import * as z from 'zod'

/**
 * Directorio de clientes › Servidores (tablero `DirServidores`, `directorio.conexiones`): encender el
 * directorio con su nombre y topes, conectar un servidor pegando su enlace (con cada error del canje
 * en palabras), la lista de servidores con su estado (ícono + texto + color y debajo qué pasó y qué
 * hacer), «Probar» y «Dar de baja» con resumen (nivel 1).
 *
 * El estado de cada servidor sale de lo último que se sabe: las marcas `sin_acceso` e
 * `incompatible_desde` guardadas en la conexión, el último estado de `GET /directorio/servidores` (si la persona puede buscar) y lo que
 * respondió «Probar» en esta pantalla. Sin nada de eso, «Sin probar»: nunca se inventa «Responde».
 */
const toast = useToast()
const { puede } = usePermisos()
const servicio = useDirectorioServidores()

const ajustes = shallowRef<AjustesDirectorio | null>(null)
const conexiones = shallowRef<ConexionDirectorio[]>([])
const problema = ref<Problem | null>(null)
const cargando = ref(true)
/** Último estado conocido de cada servidor (de `GET /directorio/servidores` y de «Probar»). */
const estados = ref<Record<number, { estado: EstadoServidorApi | null, motivo: MotivoServidorApi | null, cuando: string | null }>>({})
const probando = ref<number | null>(null)

async function cargar() {
    cargando.value = true
    problema.value = null
    const [a, c] = await Promise.all([servicio.ajustes(), servicio.conexiones()])
    cargando.value = false
    if (!a.ok || !c.ok) {
        problema.value = !a.ok ? a.problema : (c as { ok: false, problema: Problem }).problema
        return
    }
    ajustes.value = a.data
    conexiones.value = c.data
    // Último estado conocido, sin consultar a nadie (§16.5 bis); solo si la persona puede buscar.
    if (a.data.activo && puede('directorio.buscar')) {
        const s = await useDirectorio().servidores()
        if (s.ok) {
            for (const servidor of s.data) {
                estados.value[servidor.id] ??= { estado: servidor.estado, motivo: null, cuando: null }
            }
        }
    }
}
onMounted(() => void cargar())

const vivas = computed(() => conexiones.value.filter(c => !c.dado_de_baja_en))
const otras = computed(() => vivas.value.filter(c => !c.propio))

function estadoDe(conexion: ConexionDirectorio): EstadoServidor {
    if (conexion.propio) {
        return 'ok'
    }
    if (conexion.sin_acceso_motivo) {
        return estadoServidor('sin_acceso', conexion.sin_acceso_motivo)
    }
    const conocido = estados.value[conexion.id]
    if (conexion.incompatible_desde && !conocido) {
        return 'incompatible'
    }
    return estadoServidor(conocido?.estado ?? null, conocido?.motivo ?? null)
}

function explicacionDe(conexion: ConexionDirectorio): string {
    if (conexion.propio) {
        return 'Es donde estás. Sus clientes se buscan sin salir de aquí.'
    }
    const estado = estadoDe(conexion)
    const conocido = estados.value[conexion.id]
    if (estado === 'sin_acceso' && conexion.sin_acceso_desde) {
        return conexion.sin_acceso_motivo === 'no_expuesto'
            ? `${conexion.nombre} dejó de compartir el ${formatearFecha(conexion.sin_acceso_desde)}. Allá hay que volver a encenderlo.`
            : `${conexion.nombre} revocó la conexión el ${formatearFecha(conexion.sin_acceso_desde)}. Pide allá un enlace nuevo y conéctalo otra vez.`
    }
    if (estado === 'ok' && conocido?.cuando) {
        return `Respondió a las ${formatearHora(conocido.cuando)}.`
    }
    return explicacionServidor(estado, conexion.nombre, conexion.sin_acceso_motivo ?? conocido?.motivo ?? null)
}

function versionDe(conexion: ConexionDirectorio): string {
    return [conexion.version_argos ? `Argos ${conexion.version_argos}` : null, conexion.contrato_directorio ? `directorio ${conexion.contrato_directorio}` : null].filter(Boolean).join(' · ')
}

async function probar(conexion: ConexionDirectorio) {
    probando.value = conexion.id
    const r = await servicio.probar(conexion.id)
    probando.value = null
    if (!r.ok) {
        toast.add({ title: `No se pudo probar ${conexion.nombre}`, description: r.problema.detail ?? r.problema.title, color: 'error', icon: 'i-lucide-circle-x' })
        return
    }
    estados.value[conexion.id] = { estado: r.data.estado, motivo: r.data.motivo, cuando: new Date().toISOString() }
    conexiones.value = conexiones.value.map(c => (c.id === conexion.id ? r.data.servidor : c))
    const estado = estadoServidor(r.data.estado, r.data.motivo)
    if (estado === 'ok') {
        toast.add({ title: `${conexion.nombre} respondió`, description: versionDe(r.data.servidor), color: 'success', icon: 'i-lucide-circle-check' })
    }
    else if (estado === 'uid_cambiado') {
        toast.add({ title: `${conexion.nombre} sigue con otro identificador`, description: '«Probar» no lo arregla: hace falta un enlace nuevo.', color: 'error', icon: 'i-lucide-fingerprint' })
    }
    else {
        toast.add({ title: `${conexion.nombre}: ${ESTADOS_SERVIDOR[estado].etiqueta}`, description: explicacionServidor(estado, conexion.nombre, r.data.motivo), color: 'warning', icon: ESTADOS_SERVIDOR[estado].icono })
    }
}

async function copiarDireccion(conexion: ConexionDirectorio) {
    try {
        await navigator.clipboard.writeText(conexion.url_base ?? '')
        toast.add({ title: 'Dirección copiada', color: 'neutral', icon: 'i-lucide-clipboard-check' })
    }
    catch {
        toast.add({ title: 'No se pudo copiar', description: 'Selecciona el texto y cópialo a mano.', color: 'warning', icon: 'i-lucide-clipboard-x' })
    }
}

function menuDe(conexion: ConexionDirectorio): DropdownMenuItem[][] {
    return [
        [
            { label: 'Probar ahora', icon: 'i-lucide-refresh-cw', onSelect: () => void probar(conexion) },
            { label: 'Copiar dirección', icon: 'i-lucide-copy', onSelect: () => void copiarDireccion(conexion) },
        ],
        [{ label: 'Dar de baja', icon: 'i-lucide-arrow-down', color: 'error', onSelect: () => pedirBaja(conexion) }],
    ]
}

/* ---------------------------------------------------------------- conectar */
const esquemaConectar = z.object({
    enlace: z.string().trim().max(800, 'Hasta 800 caracteres').refine(enlaceConexionValido, 'Empieza con https:// y lleva /conectar#'),
    nombre: z.string().trim().max(80, 'Hasta 80 caracteres'),
})
const formConectar = reactive<z.input<typeof esquemaConectar>>({ enlace: '', nombre: '' })
const conectarAbierto = ref(false)
const conectando = ref(false)
const errorConectar = ref<{ titulo: string, detalle: string } | null>(null)

function abrirConectar() {
    formConectar.enlace = ''
    formConectar.nombre = ''
    errorConectar.value = null
    conectarAbierto.value = true
}

async function conectar(evento: FormSubmitEvent<z.output<typeof esquemaConectar>>) {
    conectando.value = true
    errorConectar.value = null
    const r = await servicio.conectar(evento.data.enlace, evento.data.nombre)
    conectando.value = false
    if (!r.ok) {
        errorConectar.value = errorConexion(r.problema)
        return
    }
    conectarAbierto.value = false
    conexiones.value = [...conexiones.value, r.data]
    estados.value[r.data.id] = { estado: 'ok', motivo: null, cuando: r.data.created_at }
    toast.add({
        title: `Conectado: ${r.data.nombre}`,
        description: `${r.data.empresas.map(e => e.nombre).join(' y ')} · hasta ${NIVELES[r.data.nivel_maximo].etiqueta}`,
        color: 'success',
        icon: 'i-lucide-circle-check',
        actions: puede('directorio.alcance') ? [{ label: 'Quién puede buscar', to: `${RUTA_DIRECTORIO_AJUSTES}?pestana=alcances` }] : [],
    })
}

/* ---------------------------------------------------------------- dar de baja */
const aBaja = shallowRef<ConexionDirectorio | null>(null)
const bajaAbierta = ref(false)

function pedirBaja(conexion: ConexionDirectorio) {
    aBaja.value = conexion
    bajaAbierta.value = true
}

function darDeBaja(): Promise<Resultado<ConexionDirectorio>> {
    const conexion = aBaja.value
    return conexion ? servicio.darDeBaja(conexion.id) : Promise.resolve({ ok: false, problema: { type: 'about:blank', title: 'Elige un servidor', status: 400 } })
}

/** Resumen de la baja. «Quién busca ahí» queda fuera hasta que la API lo dé (◆ 5 del diseño). */
const resumenBaja = computed<ResumenConfirmacion[]>(() => (aBaja.value
    ? [
            { etiqueta: 'Empresas', valor: aBaja.value.empresas.map(e => e.nombre).join(' · ') || '—' },
            { etiqueta: 'Para volver', valor: 'un enlace nuevo' },
        ]
    : []))

function alDarDeBaja(conexion: ConexionDirectorio) {
    conexiones.value = conexiones.value.map(c => (c.id === conexion.id ? conexion : c))
    toast.add({ title: `${conexion.nombre} dado de baja`, description: 'Ya no aparece en el buscador.', color: 'success', icon: 'i-lucide-circle-check' })
}

/* ---------------------------------------------------------------- encender y apagar */
const apagarAbierto = ref(false)
const cambiandoActivo = ref(false)

async function alCambiarActivo(valor: boolean) {
    if (!ajustes.value) {
        return
    }
    if (!valor) {
        apagarAbierto.value = true
        return
    }
    cambiandoActivo.value = true
    const r = await servicio.cambiarAjustes({ activo: true, version: ajustes.value.version })
    cambiandoActivo.value = false
    alGuardarAjustes(r, 'Directorio encendido')
}

function apagar(): Promise<Resultado<AjustesDirectorio>> {
    return ajustes.value ? servicio.cambiarAjustes({ activo: false, version: ajustes.value.version }) : Promise.resolve({ ok: false, problema: { type: 'about:blank', title: 'Sin ajustes', status: 400 } })
}

const resumenApagar = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Servidores', valor: `${otras.value.length} ${otras.value.length === 1 ? 'conectado' : 'conectados'}` },
    { etiqueta: 'Iris', valor: 'deja de ver el buscador' },
])

function alGuardarAjustes(r: Resultado<AjustesDirectorio>, titulo: string) {
    if (!r.ok) {
        toast.add({
            title: r.problema.status === 409 ? 'No se guardó: otra persona cambió los ajustes hace un momento' : 'No se guardó',
            description: r.problema.status === 409 ? undefined : r.problema.detail ?? r.problema.title,
            color: 'error',
            icon: 'i-lucide-triangle-alert',
            actions: r.problema.status === 409 ? [{ label: 'Volver a cargar', icon: 'i-lucide-refresh-cw', onClick: () => void cargar() }] : [],
        })
        return
    }
    ajustes.value = r.data
    const propio = conexiones.value.find(c => c.propio)
    if (propio && propio.nombre !== r.data.nombre_servidor) {
        conexiones.value = conexiones.value.map(c => (c.propio ? { ...c, nombre: r.data.nombre_servidor } : c))
    }
    toast.add({ title: titulo, color: 'success', icon: 'i-lucide-circle-check' })
}

/* ---------------------------------------------------------------- ajustes: nombre y topes */
const esquemaAjustes = z.object({
    nombre_servidor: z.string().trim().min(1, 'Escribe el nombre').max(80, 'Hasta 80 caracteres'),
    busquedas_persona_minuto: z.number({ error: 'Escribe un número' }).int('Sin decimales').min(1, 'Al menos 1').max(10000, 'Hasta 10,000'),
    busquedas_persona_dia: z.number({ error: 'Escribe un número' }).int('Sin decimales').min(1, 'Al menos 1').max(100000, 'Hasta 100,000'),
    lecturas_persona_minuto: z.number({ error: 'Escribe un número' }).int('Sin decimales').min(1, 'Al menos 1').max(10000, 'Hasta 10,000'),
    busquedas_conector_minuto: z.number({ error: 'Escribe un número' }).int('Sin decimales').min(1, 'Al menos 1').max(100000, 'Hasta 100,000'),
})
const formAjustes = reactive<z.input<typeof esquemaAjustes>>({ nombre_servidor: '', busquedas_persona_minuto: 30, busquedas_persona_dia: 300, lecturas_persona_minuto: 60, busquedas_conector_minuto: 300 })
const ajustesAbiertos = ref(false)
const guardandoAjustes = ref(false)
const problemaAjustes = ref<Problem | null>(null)

function abrirAjustes() {
    if (!ajustes.value) {
        return
    }
    Object.assign(formAjustes, {
        nombre_servidor: ajustes.value.nombre_servidor,
        busquedas_persona_minuto: ajustes.value.busquedas_persona_minuto,
        busquedas_persona_dia: ajustes.value.busquedas_persona_dia,
        lecturas_persona_minuto: ajustes.value.lecturas_persona_minuto,
        busquedas_conector_minuto: ajustes.value.busquedas_conector_minuto,
    })
    problemaAjustes.value = null
    ajustesAbiertos.value = true
}

async function guardarAjustes(evento: FormSubmitEvent<z.output<typeof esquemaAjustes>>) {
    if (!ajustes.value) {
        return
    }
    guardandoAjustes.value = true
    problemaAjustes.value = null
    const r = await servicio.cambiarAjustes({ ...evento.data, version: ajustes.value.version })
    guardandoAjustes.value = false
    if (!r.ok) {
        problemaAjustes.value = r.problema
        return
    }
    ajustesAbiertos.value = false
    alGuardarAjustes(r, 'Ajustes del directorio guardados')
}

async function recargarAjustes() {
    const r = await servicio.ajustes()
    if (r.ok) {
        ajustes.value = r.data
        problemaAjustes.value = null
        abrirAjustes()
    }
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-4"
        data-prueba="pestana-servidores"
    >
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />

        <div
            v-else-if="cargando && !ajustes"
            class="flex flex-col gap-3"
            aria-busy="true"
        >
            <USkeleton class="h-16 w-full" />
            <USkeleton class="h-12 w-full" />
            <USkeleton class="h-12 w-full" />
        </div>

        <template v-else-if="ajustes">
            <!-- Franja: encendido, nombre y topes. -->
            <div
                class="flex flex-col gap-3 rounded-2xl border border-(--ax-borde) p-4 lg:flex-row lg:items-center"
                data-prueba="franja-directorio"
            >
                <div class="flex min-w-0 flex-1 items-start gap-3">
                    <span class="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                        <UIcon
                            name="i-lucide-globe"
                            class="size-5"
                        />
                    </span>
                    <div class="flex min-w-0 flex-col gap-1">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="text-base font-semibold text-highlighted">Directorio {{ ajustes.activo ? 'encendido' : 'apagado' }}</span>
                            <UBadge
                                :label="ajustes.activo ? 'Disponible para Iris' : 'Nadie busca'"
                                :icon="ajustes.activo ? 'i-lucide-check' : 'i-lucide-pause'"
                                :color="ajustes.activo ? 'success' : 'neutral'"
                                variant="subtle"
                                size="sm"
                                data-prueba="estado-directorio"
                            />
                        </div>
                        <p class="text-sm text-muted">
                            {{ ajustes.activo ? 'Las personas con permiso buscan en los servidores de abajo, desde este panel y desde Iris.' : 'Enciéndelo para que las personas con permiso puedan buscar en otros servidores.' }}
                        </p>
                        <p
                            v-if="ajustes.activo"
                            class="text-xs text-muted"
                            data-prueba="aviso-iris"
                        >
                            Puede tardar hasta 6 horas en aparecer. Para verlo ya: en Iris, Integraciones › Argos › Revisar ahora.
                        </p>
                    </div>
                </div>
                <div class="flex flex-wrap items-center gap-3 lg:justify-end">
                    <div class="flex flex-col text-xs text-muted lg:items-end">
                        <span>Este servidor se llama <b class="text-default">{{ ajustes.nombre_servidor }}</b></span>
                        <span>Topes por persona: {{ ajustes.busquedas_persona_minuto }} búsquedas por minuto · {{ ajustes.busquedas_persona_dia }} por día</span>
                    </div>
                    <UButton
                        label="Ajustes"
                        icon="i-lucide-pencil"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        data-prueba="abrir-ajustes-directorio"
                        @click="abrirAjustes"
                    />
                    <USwitch
                        :model-value="ajustes.activo"
                        :loading="cambiandoActivo"
                        size="lg"
                        aria-label="Directorio encendido"
                        data-prueba="interruptor-directorio"
                        @update:model-value="alCambiarActivo"
                    />
                </div>
            </div>

            <UAlert
                v-if="!ajustes.activo"
                color="warning"
                variant="subtle"
                icon="i-lucide-pause"
                title="El directorio está apagado."
                description="Nadie puede buscar en otros servidores, tampoco desde Iris. Las conexiones y el alcance se guardan y vuelven al encenderlo."
                data-prueba="directorio-apagado"
            />

            <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-semibold text-highlighted">Servidores conectados</span>
                <span class="text-sm text-muted">· {{ vivas.length }} (este incluido)</span>
                <span class="flex-1" />
                <UButton
                    label="Conectar un servidor"
                    icon="i-lucide-link"
                    class="max-lg:hidden"
                    data-prueba="conectar-servidor"
                    @click="abrirConectar"
                />
            </div>

            <!-- Lista de servidores (escritorio: columnas; teléfono: tarjetas). -->
            <div
                class="-mx-4 flex flex-col border-y border-(--ax-borde) lg:-mx-5"
                data-prueba="lista-servidores"
            >
                <div class="hidden grid-cols-[2.5rem_minmax(0,1.5fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_8rem] gap-3.5 bg-elevated/50 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-muted lg:grid">
                    <span />
                    <span>Servidor</span>
                    <span>Estado</span>
                    <span>Qué comparte contigo</span>
                    <span />
                </div>
                <div
                    v-for="conexion in vivas"
                    :key="conexion.id"
                    class="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-start gap-3 border-t border-(--ax-borde) px-4 py-3 first:border-t-0 lg:grid-cols-[2.5rem_minmax(0,1.5fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_8rem] lg:items-center lg:gap-3.5 lg:px-5"
                    :data-servidor="conexion.nombre"
                >
                    <span
                        class="flex size-10 items-center justify-center rounded-xl"
                        :class="conexion.propio ? 'bg-primary/10 text-primary' : 'bg-elevated text-muted'"
                    >
                        <UIcon
                            name="i-lucide-server"
                            class="size-[1.125rem]"
                        />
                    </span>
                    <div class="flex min-w-0 flex-col">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="truncate font-semibold text-highlighted">{{ conexion.nombre }}</span>
                            <UBadge
                                v-if="conexion.propio"
                                label="Este servidor"
                                color="primary"
                                variant="soft"
                                size="sm"
                            />
                        </div>
                        <span class="truncate font-mono text-xs text-muted">{{ conexion.propio ? 'donde estás ahora' : conexion.url_base }}</span>
                    </div>
                    <div class="col-span-3 col-start-2 row-start-2 flex min-w-0 flex-col items-start gap-1 lg:col-span-1 lg:col-start-auto lg:row-start-auto">
                        <div class="flex flex-wrap items-center gap-1.5">
                            <UBadge
                                :label="ESTADOS_SERVIDOR[estadoDe(conexion)].etiqueta"
                                :icon="ESTADOS_SERVIDOR[estadoDe(conexion)].icono"
                                :color="ESTADOS_SERVIDOR[estadoDe(conexion)].color"
                                variant="subtle"
                                size="sm"
                                data-prueba="estado-servidor"
                            />
                            <UBadge
                                v-if="convieneActualizar(conexion.contrato_directorio)"
                                label="Conviene actualizar"
                                icon="i-lucide-arrow-up-circle"
                                color="warning"
                                variant="outline"
                                size="sm"
                                data-prueba="conviene-actualizar"
                            />
                        </div>
                        <span class="text-xs leading-snug text-default">{{ explicacionDe(conexion) }}</span>
                    </div>
                    <div class="col-span-3 col-start-2 row-start-3 flex min-w-0 flex-col text-xs lg:col-span-1 lg:col-start-auto lg:row-start-auto">
                        <span class="truncate text-[0.8125rem] text-default">{{ conexion.empresas.map(e => e.nombre).join(' · ') }}</span>
                        <span class="text-muted">Hasta <b class="text-default">{{ NIVELES[conexion.nivel_maximo].etiqueta }}</b><template v-if="versionDe(conexion)"> · {{ versionDe(conexion) }}</template></span>
                    </div>
                    <div class="col-start-3 row-start-1 flex items-center justify-end gap-1 lg:col-start-auto lg:row-start-auto">
                        <span
                            v-if="conexion.propio"
                            class="text-xs text-muted"
                        >—</span>
                        <template v-else>
                            <UButton
                                label="Probar"
                                icon="i-lucide-refresh-cw"
                                color="neutral"
                                variant="outline"
                                size="sm"
                                class="max-sm:hidden"
                                :loading="probando === conexion.id"
                                :aria-label="`Probar ${conexion.nombre}`"
                                data-prueba="probar-servidor"
                                @click="probar(conexion)"
                            />
                            <UDropdownMenu
                                :items="menuDe(conexion)"
                                :content="{ align: 'end' }"
                            >
                                <UButton
                                    icon="i-lucide-ellipsis"
                                    color="neutral"
                                    variant="ghost"
                                    size="sm"
                                    :aria-label="`Más acciones de ${conexion.nombre}`"
                                    title="Más acciones"
                                    data-prueba="menu-servidor"
                                />
                            </UDropdownMenu>
                        </template>
                    </div>
                </div>
                <UEmpty
                    v-if="!otras.length"
                    icon="i-lucide-server"
                    title="Todavía no hay otros servidores"
                    description="Pide en el otro servidor un código de conexión (Ajustes › Directorio de clientes › Este servidor comparte) y pega aquí el enlace."
                    variant="naked"
                    class="border-t border-(--ax-borde) py-8"
                />
            </div>
        </template>

        <!-- Teléfono: «Conectar un servidor» fijo abajo (tablero DirServidoresMovil). -->
        <PanelBarraAccion
            v-if="ajustes"
            estirar
            class="lg:hidden"
        >
            <UButton
                label="Conectar un servidor"
                icon="i-lucide-link"
                data-prueba="conectar-servidor-movil"
                @click="abrirConectar"
            />
        </PanelBarraAccion>

        <UModal
            v-model:open="conectarAbierto"
            title="Conectar un servidor"
            :dismissible="!conectando"
        >
            <template #body>
                <UForm
                    id="form-conectar-directorio"
                    :schema="esquemaConectar"
                    :state="formConectar"
                    class="flex flex-col gap-4"
                    @submit="conectar"
                >
                    <UAlert
                        v-if="errorConectar"
                        color="error"
                        variant="subtle"
                        icon="i-lucide-circle-x"
                        :title="errorConectar.titulo"
                        :description="errorConectar.detalle"
                        data-prueba="error-conectar"
                    />
                    <UFormField
                        label="Enlace de conexión"
                        name="enlace"
                        help="Lo genera el otro servidor en «Este servidor comparte». Empieza con https:// y lleva /conectar#."
                        required
                    >
                        <UInput
                            v-model="formConectar.enlace"
                            placeholder="https://sur.ejemplo.gt/conectar#…"
                            autocomplete="off"
                            class="w-full font-mono"
                            data-prueba="enlace-conexion"
                        />
                    </UFormField>
                    <UFormField
                        label="Cómo se llama aquí (opcional)"
                        name="nombre"
                    >
                        <UInput
                            v-model="formConectar.nombre"
                            placeholder="Si lo dejas vacío, usa el nombre que tiene allá"
                            class="w-full"
                            data-prueba="nombre-conexion"
                        />
                    </UFormField>
                    <div class="flex items-center gap-2.5 rounded-xl bg-elevated/60 p-3 text-[0.8125rem] leading-relaxed">
                        <UIcon
                            name="i-lucide-shield"
                            class="size-4 shrink-0 text-muted"
                        />
                        <span>Al conectar, el otro servidor decide <b>qué empresas</b> y <b>hasta qué nivel</b> te deja ver. Nunca saldos ni documentos.</span>
                    </div>
                </UForm>
            </template>
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        label="Cancelar"
                        color="neutral"
                        variant="ghost"
                        :disabled="conectando"
                        @click="conectarAbierto = false"
                    />
                    <UButton
                        type="submit"
                        form="form-conectar-directorio"
                        label="Conectar"
                        icon="i-lucide-link"
                        :loading="conectando"
                        data-prueba="confirmar-conectar"
                    />
                </div>
            </template>
        </UModal>

        <ConfirmacionModal
            v-model:open="bajaAbierta"
            :titulo="`¿Dar de baja ${aBaja?.nombre ?? ''}?`"
            :resumen="resumenBaja"
            :efecto="`${aBaja?.nombre ?? 'El servidor'} deja de aparecer en el buscador. Si lo vuelves a conectar y es el mismo servidor, el alcance de cada persona regresa solo.`"
            confirmar="Dar de baja"
            icono="i-lucide-arrow-down"
            :ejecutar="darDeBaja"
            @hecho="alDarDeBaja"
        />

        <ConfirmacionModal
            v-model:open="apagarAbierto"
            titulo="¿Apagar el directorio?"
            :resumen="resumenApagar"
            efecto="Nadie podrá buscar en otros servidores. Las conexiones y el alcance se guardan y vuelven al encender."
            confirmar="Apagar"
            icono="i-lucide-pause"
            :ejecutar="apagar"
            @hecho="(r) => alGuardarAjustes({ ok: true, data: r }, 'Directorio apagado')"
        />

        <USlideover
            v-model:open="ajustesAbiertos"
            title="Ajustes del directorio"
            :description="`versión ${ajustes?.version ?? ''}`"
            :dismissible="!guardandoAjustes"
        >
            <template #body>
                <UForm
                    id="form-ajustes-directorio"
                    :schema="esquemaAjustes"
                    :state="formAjustes"
                    class="flex flex-col gap-4"
                    @submit="guardarAjustes"
                >
                    <ProblemaAlerta
                        v-if="problemaAjustes"
                        :problema="problemaAjustes"
                        :reintentar="problemaAjustes.status === 409 ? recargarAjustes : undefined"
                        etiqueta-reintentar="Volver a cargar"
                    />
                    <UFormField
                        label="Nombre de este servidor"
                        name="nombre_servidor"
                        help="Así lo ven los otros servidores y las personas en el buscador."
                        required
                    >
                        <UInput
                            v-model="formAjustes.nombre_servidor"
                            class="w-full"
                            data-prueba="nombre-servidor"
                        />
                    </UFormField>
                    <div class="flex flex-col gap-0.5 pt-1">
                        <span class="text-sm font-semibold text-highlighted">Topes por persona</span>
                        <span class="text-[0.8125rem] text-muted">Para que el directorio no sirva para sacar la cartera completa.</span>
                    </div>
                    <div class="grid gap-4 sm:grid-cols-2">
                        <UFormField
                            label="Búsquedas por minuto"
                            name="busquedas_persona_minuto"
                            required
                        >
                            <UInputNumber
                                v-model="formAjustes.busquedas_persona_minuto"
                                :min="1"
                                :max="10000"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Búsquedas por día"
                            name="busquedas_persona_dia"
                            required
                        >
                            <UInputNumber
                                v-model="formAjustes.busquedas_persona_dia"
                                :min="1"
                                :max="100000"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Fichas abiertas por minuto"
                            name="lecturas_persona_minuto"
                            required
                        >
                            <UInputNumber
                                v-model="formAjustes.lecturas_persona_minuto"
                                :min="1"
                                :max="10000"
                                class="w-full"
                            />
                        </UFormField>
                        <UFormField
                            label="Búsquedas de Iris por minuto"
                            name="busquedas_conector_minuto"
                            help="Entre todos sus operadores."
                            required
                        >
                            <UInputNumber
                                v-model="formAjustes.busquedas_conector_minuto"
                                :min="1"
                                :max="100000"
                                class="w-full"
                            />
                        </UFormField>
                    </div>
                    <div class="flex items-center gap-2.5 rounded-xl bg-elevated/60 p-3 text-[0.8125rem] leading-relaxed">
                        <UIcon
                            name="i-lucide-info"
                            class="size-4 shrink-0 text-muted"
                        />
                        <span>Cada búsqueda trae como mucho 20 clientes por servidor y no tiene «ver más».</span>
                    </div>
                </UForm>
            </template>
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        label="Cancelar"
                        color="neutral"
                        variant="ghost"
                        :disabled="guardandoAjustes"
                        @click="ajustesAbiertos = false"
                    />
                    <UButton
                        type="submit"
                        form="form-ajustes-directorio"
                        label="Guardar"
                        icon="i-lucide-save"
                        :loading="guardandoAjustes"
                        data-prueba="guardar-ajustes-directorio"
                    />
                </div>
            </template>
        </USlideover>
    </div>
</template>
