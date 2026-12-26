<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { FormSubmitEvent } from '@nuxt/ui'
import * as z from 'zod'

/**
 * Directorio de clientes › Este servidor comparte (tablero `DirCompartir`, `directorio.exponer`):
 * compartir sí o no, generar el código de conexión de un solo uso (empresas, nivel máximo y tope por
 * minuto) que se ve una sola vez con su enlace y su vencimiento contando, y los directorios
 * conectados con «Revocar» (nivel 1, sin motivo: la API no lo recibe). Si el identificador de este
 * servidor está por confirmar, no comparte hasta que el técnico lo resuelva.
 */
const toast = useToast()
const { puede } = usePermisos()
const { empresas: misEmpresas } = useEmpresaActiva()
const { esDemo } = useEmpresasDemo()
const exposicion = useDirectorioExposicion()

const ajustes = shallowRef<AjustesDirectorio | null>(null)
const credenciales = shallowRef<CredencialDirectorio[]>([])
const problema = ref<Problem | null>(null)
const cargando = ref(true)

async function cargar() {
    cargando.value = true
    problema.value = null
    // `GET /directorio/ajustes` acepta `directorio.conexiones`, `directorio.exponer` o `directorio.alcance`
    // (permisos alternos de la API): con el `directorio.exponer` de esta pestaña basta.
    const puedeAjustes = puede('directorio.exponer') || puede('directorio.conexiones')
    const [a, c] = await Promise.all([
        puedeAjustes ? useDirectorioServidores().ajustes() : Promise.resolve(sinPermisoDirectorio('directorio.exponer')),
        exposicion.credenciales(),
    ])
    cargando.value = false
    if (!a.ok || !c.ok) {
        problema.value = [a, c].flatMap(x => (x.ok ? [] : [x.problema]))[0] ?? null
        return
    }
    ajustes.value = a.data
    credenciales.value = c.data
}
onMounted(() => void cargar())

const uidPorConfirmar = computed(() => ajustes.value?.uid_estado === 'por_confirmar')
const estadoFranja = computed<PresentacionDirectorio & { texto: string }>(() => {
    if (!ajustes.value?.expone) {
        return { etiqueta: 'No comparte', color: 'neutral', icono: 'i-lucide-pause', texto: 'Nadie de otro servidor busca aquí. Enciéndelo para generar códigos de conexión.' }
    }
    if (uidPorConfirmar.value) {
        return { etiqueta: 'Identificador por confirmar', color: 'error', icono: 'i-lucide-fingerprint', texto: 'Encendido, pero no responde a nadie hasta confirmar el identificador.' }
    }
    return { etiqueta: 'Comparte', color: 'success', icono: 'i-lucide-check', texto: 'Los directorios de la lista buscan aquí, solo en sus empresas y hasta su nivel.' }
})

const vigentes = computed(() => credenciales.value.filter(c => !c.revocada_en))
const conocidas = computed(() => misEmpresas.value.map(e => ({ id: e.id, nombre: e.nombre_comercial })))

/* ---------------------------------------------------------------- compartir sí o no */
const apagarAbierto = ref(false)
const cambiando = ref(false)

async function alCambiar(valor: boolean) {
    if (!ajustes.value) {
        return
    }
    if (!valor) {
        apagarAbierto.value = true
        return
    }
    cambiando.value = true
    const r = await exposicion.exponer(true, ajustes.value.version)
    cambiando.value = false
    alGuardar(r, 'Este servidor comparte sus clientes')
}

function apagar(): Promise<Resultado<AjustesDirectorio>> {
    return ajustes.value ? exposicion.exponer(false, ajustes.value.version) : Promise.resolve({ ok: false, problema: { type: 'about:blank', title: 'Sin ajustes', status: 400 } })
}

const resumenApagar = computed<ResumenConfirmacion[]>(() => [
    { etiqueta: 'Directorios conectados', valor: String(vigentes.value.length) },
    { etiqueta: 'Lo que pasa', valor: 'ven «Sin acceso»' },
    { etiqueta: 'Las conexiones', valor: 'se guardan' },
])

function alGuardar(r: Resultado<AjustesDirectorio>, titulo: string) {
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
    toast.add({ title: titulo, color: 'success', icon: 'i-lucide-circle-check' })
}

/* ---------------------------------------------------------------- generar el código */
const esquema = z.object({
    empresas: z.array(z.number().int().min(1)).min(1, 'Elige al menos una empresa').max(100),
    nivel_maximo: z.enum(['resultado', 'basica', 'servicios'], { error: 'Elige hasta qué nivel' }),
    limite_por_minuto: z.number({ error: 'Escribe un número' }).int('Sin decimales').min(1, 'Al menos 1').max(100000, 'Hasta 100,000'),
})
const formulario = reactive<z.input<typeof esquema>>({ empresas: [], nivel_maximo: 'servicios', limite_por_minuto: 600 })
const generarAbierto = ref(false)
const generando = ref(false)
const problemaGenerar = ref<Problem | null>(null)

const opcionesNivel = (['resultado', 'basica', 'servicios'] as const).map(nivel => ({
    value: nivel,
    label: NIVELES[nivel].etiqueta,
    description: { resultado: 'Nombre, zona, estado y cuántos servicios tiene.', basica: 'Además teléfono, correo y dirección.', servicios: 'Además sus servicios con plan y estado.' }[nivel],
}))

function abrirGenerar() {
    formulario.empresas = misEmpresas.value.filter(e => !esDemo(e.id)).map(e => e.id)
    formulario.nivel_maximo = 'servicios'
    formulario.limite_por_minuto = 600
    problemaGenerar.value = null
    generarAbierto.value = true
}

function marcar(id: number, valor: boolean | 'indeterminate') {
    formulario.empresas = valor === true ? [...new Set([...formulario.empresas, id])] : formulario.empresas.filter(e => e !== id)
}

const codigo = shallowRef<{ datos: CodigoDirectorio, empresas: number[], nivel: NivelDirectorio, tope: number } | null>(null)
const codigoAbierto = ref(false)

async function generar(evento: FormSubmitEvent<z.output<typeof esquema>>) {
    generando.value = true
    problemaGenerar.value = null
    const r = await exposicion.generarCodigo(evento.data)
    generando.value = false
    if (!r.ok) {
        problemaGenerar.value = r.problema
        return
    }
    generarAbierto.value = false
    codigo.value = { datos: r.data, empresas: evento.data.empresas, nivel: evento.data.nivel_maximo, tope: evento.data.limite_por_minuto }
    codigoAbierto.value = true
}

const ahora = ref(Date.now())
let reloj: ReturnType<typeof setInterval> | undefined
watch(codigoAbierto, (abierto) => {
    clearInterval(reloj)
    if (abierto) {
        ahora.value = Date.now()
        reloj = setInterval(() => {
            ahora.value = Date.now()
        }, 1000)
    }
    else {
        codigo.value = null
    }
})
onBeforeUnmount(() => clearInterval(reloj))
const restante = computed(() => (codigo.value ? tiempoRestante(codigo.value.datos.vence_en, ahora.value) : null))

const resumenCodigo = computed<ResumenConfirmacion[]>(() => (codigo.value
    ? [
            { etiqueta: 'Empresas', valor: nombresEmpresas(codigo.value.empresas, conocidas.value) },
            { etiqueta: 'Hasta', valor: NIVELES[codigo.value.nivel].etiqueta },
            { etiqueta: 'Tope', valor: `${codigo.value.tope} búsquedas por minuto` },
            { etiqueta: 'Sirve', valor: 'una sola vez' },
        ]
    : []))

async function copiarEnlace() {
    if (!codigo.value) {
        return
    }
    try {
        await navigator.clipboard.writeText(codigo.value.datos.enlace)
        toast.add({ title: 'Enlace copiado', color: 'neutral', icon: 'i-lucide-clipboard-check' })
    }
    catch {
        toast.add({ title: 'No se pudo copiar', description: 'Selecciona el texto y cópialo a mano.', color: 'warning', icon: 'i-lucide-clipboard-x' })
    }
}

/* ---------------------------------------------------------------- revocar */
const aRevocar = shallowRef<CredencialDirectorio | null>(null)
const revocarAbierto = ref(false)

function pedirRevocar(credencial: CredencialDirectorio) {
    aRevocar.value = credencial
    revocarAbierto.value = true
}

function revocar(): Promise<Resultado<null>> {
    return aRevocar.value ? exposicion.revocar(aRevocar.value.id) : Promise.resolve({ ok: false, problema: { type: 'about:blank', title: 'Elige un directorio', status: 400 } })
}

const resumenRevocar = computed<ResumenConfirmacion[]>(() => (aRevocar.value
    ? [
            { etiqueta: 'Empresas', valor: aRevocar.value.empresas.map(e => e.nombre).join(' · ') },
            { etiqueta: 'Hasta', valor: NIVELES[aRevocar.value.nivel_maximo].etiqueta },
            { etiqueta: 'Conectado', valor: `desde el ${formatearFecha(aRevocar.value.created_at)}` },
        ]
    : []))

function alRevocar() {
    const credencial = aRevocar.value
    if (!credencial) {
        return
    }
    credenciales.value = credenciales.value.map(c => (c.id === credencial.id ? { ...c, revocada_en: new Date().toISOString(), motivo_revocacion: 'dueno' } : c))
    toast.add({ title: `Revocado: «${credencial.directorio_nombre}» ya no busca aquí`, color: 'success', icon: 'i-lucide-circle-check' })
}
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-4"
        data-prueba="pestana-compartir"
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
        </div>

        <template v-else-if="ajustes">
            <div
                class="flex items-center gap-3 rounded-2xl border border-(--ax-borde) p-4"
                data-prueba="franja-compartir"
            >
                <span
                    class="flex size-11 shrink-0 items-center justify-center rounded-2xl"
                    :class="ajustes.expone ? 'bg-primary/10 text-primary' : 'bg-elevated text-muted'"
                >
                    <UIcon
                        name="i-lucide-send"
                        class="size-5"
                    />
                </span>
                <div class="flex min-w-0 flex-1 flex-col gap-1">
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="text-base font-semibold text-highlighted">Este servidor comparte sus clientes</span>
                        <UBadge
                            :label="estadoFranja.etiqueta"
                            :icon="estadoFranja.icono"
                            :color="estadoFranja.color"
                            variant="subtle"
                            size="sm"
                            data-prueba="estado-compartir"
                        />
                    </div>
                    <p class="text-sm text-muted">
                        {{ estadoFranja.texto }}
                    </p>
                </div>
                <USwitch
                    :model-value="ajustes.expone"
                    :loading="cambiando"
                    size="lg"
                    aria-label="Compartir este servidor"
                    data-prueba="interruptor-compartir"
                    @update:model-value="alCambiar"
                />
            </div>

            <UAlert
                v-if="uidPorConfirmar"
                color="error"
                variant="subtle"
                icon="i-lucide-fingerprint"
                title="Este servidor no comparte hasta confirmar su identificador."
                description="La base parece una copia restaurada en otra máquina. Lo resuelve el técnico con el comando de restaurar: decide si es el mismo servidor o una copia."
            />

            <div class="-mx-4 grid min-w-0 border-t border-(--ax-borde) lg:-mx-5 lg:grid-cols-[minmax(0,1fr)_20.5rem]">
                <div class="flex min-w-0 flex-col">
                    <div class="flex flex-wrap items-center gap-2 px-4 py-3 lg:px-5">
                        <span class="text-sm font-semibold text-highlighted">Directorios conectados</span>
                        <span class="text-sm text-muted">· los que pueden buscar aquí</span>
                        <span class="flex-1" />
                        <UButton
                            label="Generar código de conexión"
                            icon="i-lucide-key-round"
                            :disabled="!ajustes.expone || uidPorConfirmar"
                            class="max-lg:hidden"
                            data-prueba="generar-codigo"
                            @click="abrirGenerar"
                        />
                    </div>
                    <div
                        class="flex flex-col border-t border-(--ax-borde)"
                        data-prueba="lista-credenciales"
                    >
                        <div class="hidden grid-cols-[minmax(0,1.7fr)_minmax(0,.9fr)_minmax(0,1.1fr)_6rem] gap-3.5 bg-elevated/50 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-muted sm:grid">
                            <span>Directorio y empresas</span>
                            <span>Hasta</span>
                            <span>Estado</span>
                            <span />
                        </div>
                        <div
                            v-for="credencial in credenciales"
                            :key="credencial.id"
                            class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-1.5 border-t border-(--ax-borde) px-4 py-3 first:border-t-0 sm:grid-cols-[minmax(0,1.7fr)_minmax(0,.9fr)_minmax(0,1.1fr)_6rem] lg:px-5"
                            :class="credencial.revocada_en ? 'opacity-75' : ''"
                            :data-credencial="credencial.directorio_nombre"
                        >
                            <div class="flex min-w-0 flex-col">
                                <span class="truncate font-semibold text-highlighted">{{ credencial.directorio_nombre }}</span>
                                <span class="truncate font-mono text-xs text-muted">{{ credencial.directorio_url_base }}</span>
                                <span class="truncate text-xs text-muted">{{ credencial.empresas.map(e => e.nombre).join(' · ') }}</span>
                            </div>
                            <div class="row-start-2 flex flex-col text-xs sm:row-start-auto">
                                <span class="text-[0.8125rem] font-semibold text-default">{{ NIVELES[credencial.nivel_maximo].etiqueta }}</span>
                                <span class="text-muted">{{ credencial.limite_por_minuto }} por minuto</span>
                            </div>
                            <div class="row-start-3 flex min-w-0 flex-col items-start gap-1 sm:row-start-auto">
                                <UBadge
                                    :label="estadoCredencial(credencial).etiqueta"
                                    :icon="estadoCredencial(credencial).icono"
                                    :color="estadoCredencial(credencial).color"
                                    variant="subtle"
                                    size="sm"
                                />
                                <span class="text-xs text-muted">desde el {{ formatearFecha(credencial.revocada_en ?? credencial.created_at) }}</span>
                            </div>
                            <div class="col-start-2 row-start-1 flex justify-end sm:col-start-auto sm:row-start-auto">
                                <UButton
                                    v-if="!credencial.revocada_en"
                                    label="Revocar"
                                    icon="i-lucide-circle-x"
                                    color="error"
                                    variant="outline"
                                    size="sm"
                                    :aria-label="`Revocar a ${credencial.directorio_nombre}`"
                                    data-prueba="revocar-credencial"
                                    @click="pedirRevocar(credencial)"
                                />
                            </div>
                        </div>
                        <UEmpty
                            v-if="!credenciales.length"
                            icon="i-lucide-send"
                            title="Ningún directorio busca aquí"
                            description="Genera un código de conexión y pásale el enlace al otro servidor."
                            variant="naked"
                            class="py-8"
                        />
                    </div>
                </div>

                <aside class="flex flex-col border-t border-(--ax-borde) text-[0.8125rem] lg:border-t-0 lg:border-s">
                    <div class="flex flex-col gap-3 px-4 py-4 lg:px-5">
                        <span class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                            <UIcon
                                name="i-lucide-info"
                                class="size-3.5"
                            />
                            Cómo se conecta otro servidor
                        </span>
                        <ol class="flex flex-col gap-3">
                            <li
                                v-for="(paso, indice) in [
                                    'Aquí generas un código de conexión: eliges las empresas, hasta qué nivel y cuántas búsquedas por minuto.',
                                    'Copias el enlace y se lo pasas a quien administra el otro servidor. Dura 15 minutos y sirve una sola vez.',
                                    'Allá lo pegan en Directorio de clientes › Servidores › «Conectar un servidor».',
                                    'Desde ese momento aparece en la lista. Puedes revocarlo cuando quieras.',
                                ]"
                                :key="indice"
                                class="flex items-start gap-2.5 leading-relaxed"
                            >
                                <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{{ indice + 1 }}</span>
                                <span>{{ paso }}</span>
                            </li>
                        </ol>
                    </div>
                    <div class="flex flex-col gap-2 border-t border-(--ax-borde) px-4 py-4 lg:px-5">
                        <span class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                            <UIcon
                                name="i-lucide-shield"
                                class="size-3.5"
                            />
                            Nunca sale de aquí
                        </span>
                        <span class="leading-relaxed text-muted">Saldos, deuda, facturas, promesas, montos, NIT, DPI, contraseñas PPPoE o de TV, IPs y notas internas. Cada búsqueda queda en la bitácora con quién la hizo.</span>
                    </div>
                    <div class="flex flex-col gap-1.5 border-t border-(--ax-borde) px-4 py-4 lg:px-5">
                        <span class="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                            <UIcon
                                name="i-lucide-fingerprint"
                                class="size-3.5"
                            />
                            Identificador de este servidor
                        </span>
                        <span
                            class="break-all font-mono text-xs"
                            data-prueba="uid-servidor"
                        >{{ ajustes.servidor_uid ?? 'Sin identificador todavía' }}</span>
                        <span class="text-xs text-muted">Directorio versión {{ ajustes.contrato_directorio ?? '—' }} · {{ ajustes.uid_estado === 'confirmado' ? 'confirmado' : ajustes.uid_estado === 'por_confirmar' ? 'por confirmar' : 'sin marca' }}</span>
                    </div>
                </aside>
            </div>
        </template>

        <PanelBarraAccion
            v-if="ajustes"
            estirar
            class="lg:hidden"
        >
            <UButton
                label="Generar código de conexión"
                icon="i-lucide-key-round"
                :disabled="!ajustes.expone || uidPorConfirmar"
                data-prueba="generar-codigo-movil"
                @click="abrirGenerar"
            />
        </PanelBarraAccion>

        <USlideover
            v-model:open="generarAbierto"
            title="Generar código de conexión"
            :description="`Este servidor · ${ajustes?.nombre_servidor ?? ''}`"
            :dismissible="!generando"
        >
            <template #body>
                <UForm
                    id="form-codigo-directorio"
                    :schema="esquema"
                    :state="formulario"
                    class="flex flex-col gap-4"
                    @submit="generar"
                >
                    <ProblemaAlerta
                        v-if="problemaGenerar"
                        :problema="problemaGenerar"
                    />
                    <UFormField
                        label="Empresas que comparte"
                        name="empresas"
                        help="El otro servidor solo verá clientes con servicios en estas empresas."
                        required
                    >
                        <div class="flex flex-col divide-y divide-(--ax-borde) rounded-xl border border-(--ax-borde)">
                            <div
                                v-for="empresa in misEmpresas"
                                :key="empresa.id"
                                class="flex items-center gap-2.5 px-3 py-2.5"
                            >
                                <UCheckbox
                                    :model-value="formulario.empresas.includes(empresa.id)"
                                    :label="empresa.nombre_comercial"
                                    class="flex-1"
                                    :data-empresa="empresa.id"
                                    @update:model-value="(v: boolean | 'indeterminate') => marcar(empresa.id, v)"
                                />
                                <span
                                    v-if="esDemo(empresa.id)"
                                    class="text-xs text-muted"
                                >Empresa de prueba</span>
                            </div>
                        </div>
                    </UFormField>
                    <UFormField
                        label="Hasta qué nivel"
                        name="nivel_maximo"
                        required
                    >
                        <URadioGroup
                            v-model="formulario.nivel_maximo"
                            :items="opcionesNivel"
                            variant="card"
                            :ui="{ fieldset: 'gap-2' }"
                            data-prueba="nivel-codigo"
                        />
                    </UFormField>
                    <UFormField
                        label="Búsquedas por minuto"
                        name="limite_por_minuto"
                        help="Entre todas las personas del otro servidor. 600 si no lo cambias."
                        required
                    >
                        <UInputNumber
                            v-model="formulario.limite_por_minuto"
                            :min="1"
                            :max="100000"
                            class="w-full"
                        />
                    </UFormField>
                    <div class="flex items-center gap-2.5 rounded-xl bg-elevated/60 p-3 text-[0.8125rem]">
                        <UIcon
                            name="i-lucide-shield"
                            class="size-4 shrink-0 text-muted"
                        />
                        Ningún nivel lleva saldos ni documentos.
                    </div>
                </UForm>
            </template>
            <template #footer>
                <div class="flex w-full justify-end gap-2">
                    <UButton
                        label="Cancelar"
                        color="neutral"
                        variant="ghost"
                        :disabled="generando"
                        @click="generarAbierto = false"
                    />
                    <UButton
                        type="submit"
                        form="form-codigo-directorio"
                        label="Generar código"
                        icon="i-lucide-key-round"
                        :loading="generando"
                        data-prueba="confirmar-generar"
                    />
                </div>
            </template>
        </USlideover>

        <UModal
            v-model:open="codigoAbierto"
            title="Copia el enlace ahora"
            :dismissible="false"
        >
            <template #body>
                <div
                    v-if="codigo"
                    class="flex flex-col gap-4"
                    data-prueba="codigo-una-vez"
                >
                    <div class="flex flex-col gap-2.5 rounded-2xl bg-slate-900 p-4 text-slate-50">
                        <span class="text-xs text-slate-400">Enlace de conexión · {{ ajustes?.nombre_servidor }}</span>
                        <code
                            class="select-all break-all font-mono text-[0.8125rem] leading-relaxed text-cyan-200"
                            data-prueba="enlace-codigo"
                        >{{ codigo.datos.enlace }}</code>
                        <div class="flex flex-wrap items-center gap-2">
                            <UButton
                                label="Copiar"
                                icon="i-lucide-copy"
                                color="neutral"
                                variant="outline"
                                size="sm"
                                class="rounded-full text-slate-50 ring-slate-600 hover:bg-slate-800"
                                data-prueba="copiar-enlace"
                                @click="copiarEnlace"
                            />
                            <span
                                class="flex items-center gap-1.5 text-xs"
                                :class="restante ? 'text-amber-300' : 'text-red-300'"
                                role="timer"
                                data-prueba="vence-codigo"
                            >
                                <UIcon
                                    name="i-lucide-clock"
                                    class="size-3.5"
                                />
                                <template v-if="restante">Vence a las {{ formatearHora(codigo.datos.vence_en) }} · en {{ restante }}</template>
                                <template v-else>Venció a las {{ formatearHora(codigo.datos.vence_en) }}: genera otro</template>
                            </span>
                        </div>
                    </div>
                    <dl class="flex flex-col gap-1 rounded-xl bg-elevated/60 px-3 py-2.5 text-[0.8125rem]">
                        <div
                            v-for="fila in resumenCodigo"
                            :key="fila.etiqueta"
                            class="flex justify-between gap-3"
                        >
                            <dt class="text-muted">
                                {{ fila.etiqueta }}
                            </dt>
                            <dd class="text-end font-semibold text-highlighted">
                                {{ fila.valor }}
                            </dd>
                        </div>
                    </dl>
                    <p class="text-[0.8125rem] leading-relaxed text-muted">
                        Pásalo por un canal seguro. Al cerrar esta ventana no se puede volver a ver; si se pierde o vence, genera otro.
                    </p>
                </div>
            </template>
            <template #footer>
                <div class="flex w-full justify-end">
                    <UButton
                        label="Ya lo copié"
                        icon="i-lucide-check"
                        data-prueba="ya-lo-copie"
                        @click="codigoAbierto = false"
                    />
                </div>
            </template>
        </UModal>

        <ConfirmacionModal
            v-model:open="revocarAbierto"
            :titulo="`¿Revocar a «${aRevocar?.directorio_nombre ?? ''}»?`"
            :resumen="resumenRevocar"
            efecto="Deja de poder buscar aquí al momento. Allá verán este servidor como «Sin acceso». Para volver, hace falta un código nuevo."
            confirmar="Revocar"
            icono="i-lucide-circle-x"
            :ejecutar="revocar"
            @hecho="alRevocar"
        />

        <ConfirmacionModal
            v-model:open="apagarAbierto"
            titulo="¿Dejar de compartir este servidor?"
            :resumen="resumenApagar"
            efecto="Nadie de otro servidor podrá buscar aquí. Al encender otra vez, los mismos directorios vuelven sin código nuevo."
            confirmar="Dejar de compartir"
            icono="i-lucide-pause"
            :ejecutar="apagar"
            @hecho="(r) => alGuardar({ ok: true, data: r }, 'Este servidor dejó de compartir')"
        />
    </div>
</template>
