<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type { TableColumn } from '@nuxt/ui'

/**
 * «2 · Conexión» de «Otro sistema · Excel o CSV» (tablero `Pend1210ImportarCsvConexion`, aprobado por
 * el PM el 10 dic 2026; `contratos/importar-otros.md` §7.2):
 *
 * - de qué sistema salen los archivos (Mikrowisp, SmartISP, WispHub u «Otro» con su nombre), con el
 *   aviso «Ya importaste de…» (`GET /importacion/sistemas`);
 * - «Descargar plantillas (.zip)» (`GET /importacion/plantillas`);
 * - una fila por entidad (obligatoria u opcional) que sube su .csv o .xlsx (`POST /importacion/archivos
 *   ?tipo=csv&entidad=`, hasta 50 MB), dice su estado y su decimal; el general y el de cada archivo se
 *   revisan con `GET /importacion/archivos/:id/revision?decimal=`. Soltar varios a la vez los reconoce
 *   por su nombre.
 *
 * El estado (sistema, archivos y decimales) vive en la página, que arma la corrida; aquí se sube y se
 * revisa. Un error de la API queda en su fila con «Reintentar»; el 422 `importacion_incompleta` de la
 * corrida llega en `errores`, también por fila.
 */
const props = defineProps<{
    /** `archivos.<entidad>` del 422 `importacion_incompleta` o de `validacion` de la corrida. */
    errores: Partial<Record<EntidadCsv, string>>
}>()

const sistema = defineModel<SistemaElegido>('sistema', { required: true })
const nombreOtro = defineModel<string>('nombre', { required: true })
const filas = defineModel<Partial<Record<EntidadCsv, ArchivoFila>>>('filas', { required: true })
const general = defineModel<DecimalCsv>('decimal', { required: true })
const propios = defineModel<Partial<Record<EntidadCsv, DecimalCsv>>>('propios', { required: true })

const { puede } = usePermisos()
const toast = useToast()
const puedeSubir = computed(() => puede('importacion.subir_archivo'))

/* Sistemas ya usados: «Ya importaste de “Gestión Pro” el 2 dic (corrida #5)». */
const sistemas = shallowRef<SistemaImportacion[]>([])
const problemaSistemas = ref<Problem | null>(null)
const leyendoSistemas = ref(false)
async function cargarSistemas() {
    if (!puede('importacion.ver_corridas')) {
        return
    }
    leyendoSistemas.value = true
    const r = await useImportacion().sistemas()
    leyendoSistemas.value = false
    problemaSistemas.value = r.ok ? null : r.problema
    sistemas.value = r.ok ? r.data.data : []
}
onMounted(cargarSistemas)

const clave = computed(() => sistemaDe(sistema.value, nombreOtro.value))
const aviso = computed(() => avisoSistemaUsado(sistemas.value, clave.value, sistema.value === 'otro' ? nombreOtro.value.trim() || null : null))
/** Nombres de «Otro» ya usados, para elegirlos con un toque. */
const otrosUsados = computed(() => sistemas.value.filter(s => !SISTEMAS_CSV.some(c => c.value === s.sistema)))

/* Plantillas (.zip). */
const descargando = ref(false)
const problemaPlantillas = ref<Problem | null>(null)
async function descargarPlantillas() {
    descargando.value = true
    const r = await useImportacion().plantillas()
    descargando.value = false
    problemaPlantillas.value = r.ok ? null : r.problema
    if (r.ok) {
        guardarBlob(r.data, 'plantillas-importacion.zip')
    }
}

/* Subir y revisar. */
function poner(entidad: EntidadCsv, cambios: Partial<ArchivoFila>) {
    const previa: ArchivoFila = filas.value[entidad] ?? { archivo: null, local: null, subiendo: false, problema: null }
    filas.value = { ...filas.value, [entidad]: { ...previa, ...cambios } }
}

async function subir(entidad: EntidadCsv, archivo: File) {
    if (!puedeSubir.value) {
        return
    }
    poner(entidad, { local: archivo, subiendo: true, problema: null })
    const r = await useImportacion().subirArchivoCsv(entidad, archivo, decimalDe(entidad, general.value, propios.value))
    if (!r.ok) {
        poner(entidad, { archivo: null, subiendo: false, problema: r.problema })
        return
    }
    poner(entidad, { archivo: r.data, subiendo: false, problema: null })
}

async function revisar(entidad: EntidadCsv) {
    const actual = filas.value[entidad]?.archivo
    if (!actual) {
        return
    }
    poner(entidad, { subiendo: false, problema: null })
    const r = await useImportacion().revisarArchivo(actual.id, decimalDe(entidad, general.value, propios.value))
    poner(entidad, r.ok ? { archivo: r.data, problema: null } : { problema: r.problema })
}

function reintentar(entidad: EntidadCsv) {
    const fila = filas.value[entidad]
    if (fila?.archivo) {
        void revisar(entidad)
    }
    else if (fila?.local) {
        void subir(entidad, fila.local)
    }
}

function cambiarDecimal(entidad: EntidadCsv, valor: DecimalCsv) {
    const nuevos: Partial<Record<EntidadCsv, DecimalCsv>> = {}
    for (const e of ENTIDADES_CSV) {
        const propio = e.entidad === entidad ? (valor === general.value ? undefined : valor) : propios.value[e.entidad]
        if (propio) {
            nuevos[e.entidad] = propio
        }
    }
    propios.value = nuevos
    void revisar(entidad)
}

/** El general revisa otra vez los archivos que no tienen el suyo. */
watch(general, () => {
    for (const e of ENTIDADES_CSV) {
        if (!propios.value[e.entidad] && filas.value[e.entidad]?.archivo) {
            void revisar(e.entidad)
        }
    }
})

/** Varios archivos soltados a la vez: cada uno a su fila por su nombre. */
const soltados = ref<File[]>([])
const zona = useTemplateRef<{ inputRef: HTMLInputElement | null }>('zona')
watch(soltados, (archivos) => {
    if (!archivos.length) {
        return
    }
    const sinReconocer: string[] = []
    for (const archivo of archivos) {
        const entidad = entidadPorNombre(archivo.name)
        if (entidad) {
            void subir(entidad, archivo)
        }
        else {
            sinReconocer.push(archivo.name)
        }
    }
    if (sinReconocer.length) {
        toast.add({
            title: `No se reconoce ${sinReconocer.map(n => `«${n}»`).join(', ')}`,
            description: 'Llámalo como su plantilla (clientes.csv, facturas.xlsx…) o súbelo en su fila.',
            color: 'warning',
            icon: 'i-lucide-triangle-alert',
        })
    }
    soltados.value = []
})

/** «Subir» de la cápsula del teléfono: el mismo elegir varios. */
function elegirArchivos() {
    zona.value?.inputRef?.click()
}
defineExpose({ elegirArchivos })

/* Ver los problemas de un archivo. */
const verEntidad = ref<EntidadCsv | null>(null)
const verAbierto = computed({
    get: () => verEntidad.value !== null,
    set: (v: boolean) => {
        if (!v) {
            verEntidad.value = null
        }
    },
})
const verArchivo = computed(() => (verEntidad.value ? filas.value[verEntidad.value]?.archivo ?? null : null))

type Fila = { e: EntidadArchivo, estado: ReturnType<typeof estadoArchivoCsv>, detalle: string }
const tabla = computed<Fila[]>(() => ENTIDADES_CSV.map(e => ({ e, estado: estadoArchivoCsv(e, filas.value[e.entidad]), detalle: detalleArchivoCsv(e, filas.value[e.entidad]) })))
const columnas: TableColumn<Fila>[] = [
    { id: 'que', header: 'Qué' },
    { id: 'archivo', header: 'Archivo subido' },
    { id: 'estado', header: 'Estado' },
    { id: 'decimal', header: 'Decimales' },
    { id: 'accion', header: '', meta: { class: { td: 'text-end' } } },
]

const ACEPTA = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
</script>

<template>
    <div class="@container flex flex-col gap-5">
        <!-- Sistema de origen y plantillas. -->
        <div class="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div class="flex flex-col gap-2">
                <UFormField
                    label="De qué sistema salen los archivos"
                    required
                    :error="sistema === 'otro' && nombreOtro.trim() && !clave ? 'Escribe letras o números' : undefined"
                >
                    <div class="flex flex-col gap-2 @md:flex-row">
                        <USelect
                            v-model="sistema"
                            :items="SISTEMAS_CSV"
                            :icon="SISTEMAS_CSV.find(s => s.value === sistema)?.icon"
                            class="w-full @md:w-52 @md:shrink-0"
                            aria-label="Sistema de origen"
                            data-prueba="csv-sistema"
                        />
                        <UInput
                            v-if="sistema === 'otro'"
                            v-model="nombreOtro"
                            placeholder="Nombre del sistema"
                            maxlength="80"
                            class="w-full min-w-0 flex-1"
                            aria-label="Nombre del sistema"
                            :ui="{ trailing: 'pe-3' }"
                            data-prueba="csv-sistema-nombre"
                        >
                            <template
                                v-if="clave"
                                #trailing
                            >
                                <span class="font-mono text-xs text-muted">{{ clave }}</span>
                            </template>
                        </UInput>
                    </div>
                    <template #help>
                        Sirve para no duplicar: si importas otra vez con el mismo nombre, lo que ya entró no se repite. Si estos archivos salieron de un <b>Mikrowisp</b> que ya importaste, elige «Mikrowisp».
                    </template>
                </UFormField>
                <div
                    v-if="sistema === 'otro' && otrosUsados.length && !nombreOtro"
                    class="flex flex-wrap items-center gap-1.5 text-sm text-muted"
                >
                    Ya usados:
                    <UButton
                        v-for="s in otrosUsados"
                        :key="s.sistema"
                        :label="s.nombre ?? s.sistema"
                        size="xs"
                        color="neutral"
                        variant="soft"
                        @click="nombreOtro = s.nombre ?? s.sistema"
                    />
                </div>
                <UAlert
                    v-if="aviso"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-history"
                    :title="aviso"
                    description="Lo que ya entró se reconoce por su id y no se duplica; solo entra lo nuevo."
                    data-prueba="csv-ya-importado"
                />
                <ProblemaAlerta
                    v-if="problemaSistemas"
                    :problema="problemaSistemas"
                    :reintentar="cargarSistemas"
                    :reintentando="leyendoSistemas"
                    data-prueba="csv-sistemas-error"
                />
            </div>

            <div
                class="flex flex-col gap-2 rounded-xl bg-(--ax-panel) p-3"
                data-prueba="csv-plantillas"
            >
                <span class="hidden text-xs font-semibold tracking-[0.06em] text-muted uppercase lg:block">Plantillas</span>
                <p class="hidden text-sm lg:block">
                    Un archivo por cosa: routers, redes, planes, clientes, servicios, facturas, saldos, pagos y promesas, con un <b>LEEME</b> que explica cada columna y una fila de ejemplo.
                </p>
                <UButton
                    v-if="puedeSubir"
                    label="Descargar plantillas (.zip)"
                    icon="i-lucide-file-archive"
                    color="neutral"
                    variant="outline"
                    class="self-start"
                    :loading="descargando"
                    data-prueba="csv-descargar-plantillas"
                    @click="descargarPlantillas"
                />
                <p class="text-xs text-muted">
                    Llénalas desde tu sistema y guárdalas como «CSV UTF-8» o como Excel (.xlsx).
                </p>
                <ProblemaAlerta
                    v-if="problemaPlantillas"
                    :problema="problemaPlantillas"
                    :reintentar="descargarPlantillas"
                    :reintentando="descargando"
                    data-prueba="csv-plantillas-error"
                />
            </div>
        </div>

        <!-- Archivos. -->
        <section
            class="flex flex-col gap-3"
            aria-labelledby="csv-archivos-titulo"
            data-prueba="csv-archivos"
        >
            <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h4
                    id="csv-archivos-titulo"
                    class="font-semibold text-highlighted"
                >
                    Archivos
                </h4>
                <span class="hidden text-sm text-muted sm:inline">4 obligatorios · CSV o Excel (.xlsx)</span>
                <span class="ms-auto flex items-center gap-2 text-sm text-muted">
                    Decimales
                    <ImportarDecimal
                        v-model="general"
                        nombre="Decimales de todos los archivos"
                        :ejemplo="esEscritorio()"
                        data-prueba="csv-decimal-general"
                    />
                </span>
            </div>

            <UFileUpload
                ref="zona"
                v-model="soltados"
                multiple
                reset
                :accept="ACEPTA"
                :preview="false"
                :interactive="false"
                :disabled="!puedeSubir"
                class="hidden w-full lg:flex"
                :ui="{ base: 'flex-row items-center justify-start gap-3 rounded-xl border border-dashed border-(--ax-borde) bg-(--ax-panel)/40 px-4 py-3 text-start', wrapper: 'flex-row items-center gap-3 text-start w-full', label: 'mt-0' }"
                data-prueba="csv-soltar"
            >
                <template #leading>
                    <span class="pastilla-icono size-9 shrink-0 rounded-lg bg-(--ax-tarjeta) text-muted shadow-xs">
                        <UIcon
                            name="i-lucide-upload"
                            class="size-4"
                        />
                    </span>
                </template>
                <template #label>
                    <span class="flex min-w-0 flex-1 flex-col">
                        <span class="font-semibold text-highlighted">Suelta aquí los archivos, todos a la vez si quieres</span>
                        <span class="text-xs font-normal text-muted">Se reconocen por su nombre (clientes.csv, facturas.xlsx…). Cada uno hasta {{ MAXIMO_MB_CSV }} MB; se guardan en el almacenamiento compartido.</span>
                    </span>
                </template>
                <template #actions="{ open }">
                    <UButton
                        label="Elegir archivos"
                        color="neutral"
                        variant="outline"
                        :disabled="!puedeSubir"
                        data-prueba="csv-elegir"
                        @click="open()"
                    />
                </template>
            </UFileUpload>

            <!-- Ancho (como el tablero): una fila por entidad en tabla. -->
            <UTable
                :data="tabla"
                :columns="columnas"
                class="hidden rounded-xl border border-(--ax-borde) @4xl:block"
                :ui="{ th: 'px-4 py-2', td: 'px-4 py-2.5 align-middle whitespace-normal' }"
                data-prueba="csv-tabla"
            >
                <template #que-cell="{ row }">
                    <span
                        class="flex flex-col"
                        :data-entidad="row.original.e.entidad"
                    >
                        <span class="flex items-center gap-1.5 font-semibold text-highlighted">
                            {{ row.original.e.titulo }}
                            <UBadge
                                :label="row.original.e.obligatorio ? 'Obligatorio' : 'Opcional'"
                                :color="row.original.e.obligatorio ? 'primary' : 'neutral'"
                                variant="soft"
                                size="sm"
                            />
                        </span>
                        <span class="font-mono text-xs text-muted">{{ row.original.e.archivo }}</span>
                    </span>
                </template>
                <template #archivo-cell="{ row }">
                    <span class="flex max-w-72 flex-col">
                        <span
                            v-if="filas[row.original.e.entidad]?.archivo"
                            class="font-mono text-sm font-semibold text-highlighted"
                        >{{ filas[row.original.e.entidad]?.archivo?.nombre }}</span>
                        <span
                            class="text-sm"
                            :class="row.original.estado.clave === 'error' ? 'text-error' : 'text-muted'"
                            :data-prueba="`csv-detalle-${row.original.e.entidad}`"
                        >{{ row.original.detalle }}</span>
                        <span
                            v-if="props.errores[row.original.e.entidad]"
                            class="text-sm text-error"
                        >{{ props.errores[row.original.e.entidad] }}</span>
                    </span>
                </template>
                <template #estado-cell="{ row }">
                    <UBadge
                        :label="row.original.estado.label"
                        :icon="row.original.estado.icon"
                        :color="row.original.estado.color"
                        variant="soft"
                        :data-estado="row.original.estado.clave"
                        :data-prueba="`csv-estado-${row.original.e.entidad}`"
                    />
                </template>
                <template #decimal-cell="{ row }">
                    <ImportarDecimal
                        v-if="filas[row.original.e.entidad]?.archivo"
                        :model-value="decimalDe(row.original.e.entidad, general, propios)"
                        :nombre="`Decimales de ${row.original.e.archivo}`"
                        :data-prueba="`csv-decimal-${row.original.e.entidad}`"
                        @update:model-value="v => cambiarDecimal(row.original.e.entidad, v)"
                    />
                    <span
                        v-else
                        class="text-muted"
                    >—</span>
                </template>
                <template #accion-cell="{ row }">
                    <ImportarCsvAccion
                        :entidad="row.original.e"
                        :estado="row.original.estado.clave"
                        :disabled="!puedeSubir"
                        @subir="f => subir(row.original.e.entidad, f)"
                        @reintentar="reintentar(row.original.e.entidad)"
                        @ver="verEntidad = row.original.e.entidad"
                    />
                </template>
            </UTable>

            <!--
                Teléfono, y escritorio cuando la tarjeta es angosta (junto a la navegación de Ajustes): un
                renglón por entidad (tablero `Pend1210ImportarCsvMovil`, paso 2) con su decimal y su acción.
            -->
            <div
                class="flex flex-col rounded-xl border border-(--ax-borde) @4xl:hidden"
                data-prueba="csv-lista-movil"
            >
                <div
                    v-for="f in tabla"
                    :key="f.e.entidad"
                    class="flex flex-col gap-1 border-b border-(--ax-borde) px-3.5 py-3 last:border-b-0"
                    :data-entidad="f.e.entidad"
                >
                    <span class="flex items-center gap-2">
                        <b class="text-highlighted">{{ f.e.titulo }}</b>
                        <UBadge
                            :label="f.e.obligatorio ? 'Obligatorio' : 'Opcional'"
                            :color="f.e.obligatorio ? 'primary' : 'neutral'"
                            variant="soft"
                            size="sm"
                        />
                        <UBadge
                            :label="f.estado.labelCorto"
                            :icon="f.estado.icon"
                            :color="f.estado.color"
                            variant="soft"
                            size="sm"
                            class="ms-auto"
                            :data-estado="f.estado.clave"
                            :data-prueba="`csv-estado-${f.e.entidad}`"
                        />
                    </span>
                    <span
                        class="text-sm"
                        :class="f.estado.clave === 'error' ? 'text-error' : 'text-muted'"
                    >{{ filas[f.e.entidad]?.archivo ? `${filas[f.e.entidad]?.archivo?.nombre} · ` : '' }}{{ f.detalle }}</span>
                    <span
                        v-if="props.errores[f.e.entidad]"
                        class="text-sm text-error"
                    >{{ props.errores[f.e.entidad] }}</span>
                    <span
                        v-if="['error', 'faltan_columnas', 'filas_problemas'].includes(f.estado.clave) || propios[f.e.entidad]"
                        class="flex items-center gap-2"
                    >
                        <ImportarDecimal
                            v-if="filas[f.e.entidad]?.archivo"
                            :model-value="decimalDe(f.e.entidad, general, propios)"
                            :nombre="`Decimales de ${f.e.archivo}`"
                            :data-prueba="`csv-decimal-${f.e.entidad}`"
                            @update:model-value="v => cambiarDecimal(f.e.entidad, v)"
                        />
                        <ImportarCsvAccion
                            class="ms-auto"
                            :entidad="f.e"
                            :estado="f.estado.clave"
                            :disabled="!puedeSubir"
                            @subir="archivo => subir(f.e.entidad, archivo)"
                            @reintentar="reintentar(f.e.entidad)"
                            @ver="verEntidad = f.e.entidad"
                        />
                    </span>
                </div>
            </div>
        </section>

        <UModal
            v-model:open="verAbierto"
            :title="verArchivo ? `${verArchivo.nombre} · filas con problemas` : 'Filas con problemas'"
            description="No entran; el resto del archivo sí. Corrígelas y vuelve a subirlo, o cambia el decimal si los montos vienen con coma."
        >
            <template #body>
                <div
                    v-if="verArchivo?.revision"
                    class="flex flex-col"
                    data-prueba="csv-ver-problemas"
                >
                    <div
                        v-for="(p, i) in verArchivo.revision.problemas"
                        :key="i"
                        class="flex flex-col gap-0.5 border-b border-(--ax-borde) py-2 last:border-b-0"
                    >
                        <span class="flex items-center gap-2 text-sm">
                            <b class="text-highlighted">{{ textoFila(p) }}</b>
                            <span
                                v-if="p.columna"
                                class="font-mono text-xs"
                            >{{ p.columna }}</span>
                            <UBadge
                                v-if="p.valor !== null"
                                :label="p.valor === '' ? 'vacío' : `«${p.valor}»`"
                                color="error"
                                variant="soft"
                                size="sm"
                                class="font-mono"
                            />
                            <UBadge
                                :label="quePasaProblema(p).label"
                                :icon="quePasaProblema(p).icon"
                                :color="quePasaProblema(p).color"
                                variant="soft"
                                size="sm"
                                class="ms-auto"
                            />
                        </span>
                        <span class="text-sm text-muted">{{ p.motivo }}</span>
                    </div>
                    <p
                        v-if="verArchivo.revision.problemas_cuantos > verArchivo.revision.problemas.length"
                        class="pt-2 text-sm text-muted"
                    >
                        … y {{ formatearEntero(verArchivo.revision.problemas_cuantos - verArchivo.revision.problemas.length) }} más en la vista previa.
                    </p>
                </div>
            </template>
        </UModal>
    </div>
</template>
