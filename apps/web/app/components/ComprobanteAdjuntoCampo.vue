<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Campo «Comprobante (foto o PDF)» del cobro y de «Agregar comprobante» (tableros `AdjCobro`,
 * `AdjCobroMovil` y `AdjPago`, aprobados por el PM el 16 dic 2026). Siempre opcional.
 *
 * El archivo se sube aparte (`POST /pagos/adjuntos`) al elegirlo: el cobro solo lleva el
 * `adjunto_id`. Mientras sube, `subiendo` queda en `true` (Cobrar espera); cancelar la subida deja
 * cobrar sin él. Una foto grande se achica en el navegador antes de subirla (decisión del PM).
 * Tipo no permitido y más de 5 MB se avisan sin subir; un corte de red ofrece «Reintentar».
 *
 * En el teléfono: «Tomar foto» abre la cámara trasera y «Elegir archivo», la galería o los archivos.
 *
 * `POST /pagos/adjuntos` acepta `pagos.registrar`, `pagos.adjuntar_comprobante` o
 * `pagos.reemplazar_comprobante`; el campo pide el de su uso (`modo`). Sin él no ofrece elegir
 * archivo: en el cobro lo dice aquí; en «Agregar» y «Reemplazar» ya lo dice la ventana del pago.
 */
const props = withDefaults(defineProps<{
    /** Uso del campo: alta del pago (`cobro`), agregar o reemplazar el comprobante de un pago ya registrado. */
    modo?: 'cobro' | 'agregar' | 'reemplazar'
    /** Ayuda bajo el campo vacío (depende del método). */
    ayuda?: string
    /** Texto bajo el archivo listo («Se guarda con el pago al cobrar.»). */
    ayudaListo?: string
    /** Texto bajo el error de red («Puedes cobrar sin él y agregarlo después desde el pago.»). */
    ayudaError?: string
    /** «Listo» o «Listo para agregar». */
    textoListo?: string
}>(), {
    modo: 'cobro',
    ayuda: undefined,
    ayudaListo: 'Se guarda con el pago al cobrar.',
    ayudaError: 'Puedes cobrar sin él y agregarlo después desde el pago.',
    textoListo: 'Listo',
})

/** El adjunto subido (su `adjunto_id` va en el cobro); `null` sin archivo listo. */
const adjunto = defineModel<AdjuntoPago | null>('adjunto', { default: null })
/** `true` mientras se sube: quien lo usa espera (Cobrar dice «Subiendo el comprobante…»). */
const subiendo = defineModel<boolean>('subiendo', { default: false })
/** URL de objeto de la miniatura (la confirmación del cobro la reusa). */
const vistaPrevia = defineModel<string | null>('vistaPrevia', { default: null })
/** `true` con el error de red (Cobrar avisa «Si cobras ahora, el pago queda sin comprobante.»). */
const conError = defineModel<boolean>('conError', { default: false })

const telefono = useTelefono()
const { puede } = usePermisos()
/** El permiso de la acción que lleva el archivo: registrar el pago, agregar o reemplazar su comprobante. */
const puedeSubir = computed(() => {
    if (props.modo === 'agregar') {
        return puede('pagos.adjuntar_comprobante')
    }
    if (props.modo === 'reemplazar') {
        return puede('pagos.reemplazar_comprobante')
    }
    return puede('pagos.registrar')
})

type Estado = 'vacio' | 'subiendo' | 'listo' | 'error_red' | 'error_tipo' | 'error_tamano'
const estado = ref<Estado>(adjunto.value ? 'listo' : 'vacio')
const archivo = shallowRef<File | null>(null)
/** El archivo que se eligió (antes de achicarlo): nombre y peso del aviso de tipo o tamaño. */
const rechazado = shallowRef<{ nombre: string, tamano: number } | null>(null)
const problemaRed = ref<Problem | null>(null)
const visorAbierto = ref(false)
let espera: AbortController | null = null

watch(estado, (valor) => {
    conError.value = valor === 'error_red'
})

/** Selección del `UFileUpload` (escritorio y teléfono). */
const elegido = shallowRef<File | null | undefined>(null)
const elegidoCamara = shallowRef<File | null | undefined>(null)

watch([elegido, elegidoCamara], ([uno, otro]) => {
    const nuevo = uno ?? otro
    if (nuevo) {
        elegido.value = null
        elegidoCamara.value = null
        void tomar(nuevo)
    }
})

/** Si quien lo usa limpia el adjunto (nuevo cobro, otro método), el campo vuelve a vacío. */
watch(adjunto, (valor) => {
    if (!valor && estado.value === 'listo') {
        limpiar()
    }
})

function liberarVista() {
    if (vistaPrevia.value) {
        URL.revokeObjectURL(vistaPrevia.value)
    }
    vistaPrevia.value = null
}

function limpiar() {
    espera?.abort()
    espera = null
    liberarVista()
    archivo.value = null
    rechazado.value = null
    problemaRed.value = null
    subiendo.value = false
    adjunto.value = null
    estado.value = 'vacio'
}

async function tomar(original: File) {
    limpiar()
    if (!puedeSubir.value) {
        return
    }
    const fallo = revisarArchivoComprobante({ type: original.type, size: 0 })
    if (fallo) {
        rechazado.value = { nombre: original.name, tamano: original.size }
        estado.value = 'error_tipo'
        return
    }
    const listo = await achicarFoto(original)
    if (revisarArchivoComprobante(listo) === 'tamano') {
        rechazado.value = { nombre: original.name, tamano: original.size }
        estado.value = 'error_tamano'
        return
    }
    archivo.value = listo
    vistaPrevia.value = URL.createObjectURL(listo)
    await subir()
}

async function subir() {
    const actual = archivo.value
    if (!actual) {
        return
    }
    espera = new AbortController()
    estado.value = 'subiendo'
    subiendo.value = true
    problemaRed.value = null
    const resultado = await usePagos().subirAdjunto(actual, { signal: espera.signal })
    if (espera?.signal.aborted || archivo.value !== actual) {
        return
    }
    espera = null
    subiendo.value = false
    if (resultado.ok) {
        adjunto.value = resultado.data
        estado.value = 'listo'
        return
    }
    const fallo = falloDeProblema(resultado.problema)
    if (fallo) {
        rechazado.value = { nombre: actual.name, tamano: actual.size }
        liberarVista()
        archivo.value = null
        estado.value = fallo === 'tipo' ? 'error_tipo' : 'error_tamano'
        return
    }
    problemaRed.value = resultado.problema
    estado.value = 'error_red'
}

const nombre = computed(() => adjunto.value?.nombre ?? archivo.value?.name ?? 'comprobante')
const tipo = computed(() => adjunto.value?.tipo ?? archivo.value?.type ?? '')
const tamano = computed(() => adjunto.value?.tamano ?? archivo.value?.size ?? 0)
const esPdf = computed(() => esPdfComprobante(tipo.value))
const textoError = computed(() => {
    const elegidoAntes = rechazado.value
    if (!elegidoAntes) {
        return ''
    }
    return estado.value === 'error_tipo'
        ? `«${elegidoAntes.nombre}» no es una foto JPG, PNG o WebP ni un PDF. Se revisa el contenido, no el nombre.`
        : `«${elegidoAntes.nombre}» pesa ${formatearTamano(elegidoAntes.tamano)} y el máximo es 5 MB. Toma solo la página del depósito.`
})
const textoRed = computed(() => (problemaRed.value && problemaRed.value.status > 0 ? `No se subió: ${problemaRed.value.detail ?? problemaRed.value.title}` : 'No se subió: se cortó la conexión.'))

onBeforeUnmount(() => {
    espera?.abort()
    liberarVista()
})

defineExpose({ limpiar })
</script>

<template>
    <div
        class="flex min-w-0 flex-col gap-1.5"
        data-prueba="campo-comprobante"
        :data-estado="estado"
    >
        <template v-if="!puedeSubir">
            <UAlert
                v-if="modo === 'cobro'"
                color="neutral"
                variant="subtle"
                icon="i-lucide-lock"
                description="Para subir el comprobante hace falta el permiso «Registrar pagos»."
                data-prueba="comprobante-sin-permiso"
            />
        </template>
        <!-- Vacío o con error de tipo/tamaño: arrastrar o elegir (teléfono: cámara o archivo). -->
        <template v-else-if="estado === 'vacio' || estado === 'error_tipo' || estado === 'error_tamano'">
            <div
                v-if="telefono"
                class="grid grid-cols-2 gap-2"
            >
                <UFileUpload
                    v-model="elegidoCamara"
                    :accept="ACEPTA_COMPROBANTE"
                    capture="environment"
                    :preview="false"
                    class="w-full"
                    data-prueba="tomar-foto"
                >
                    <template #default="{ open }">
                        <UButton
                            label="Tomar foto"
                            icon="i-lucide-camera"
                            color="primary"
                            variant="soft"
                            size="lg"
                            block
                            class="rounded-full"
                            @click="open()"
                        />
                    </template>
                </UFileUpload>
                <UFileUpload
                    v-model="elegido"
                    :accept="ACEPTA_COMPROBANTE"
                    :preview="false"
                    class="w-full"
                    data-prueba="elegir-archivo"
                >
                    <template #default="{ open }">
                        <UButton
                            label="Elegir archivo"
                            icon="i-lucide-paperclip"
                            color="neutral"
                            variant="outline"
                            size="lg"
                            block
                            class="rounded-full"
                            @click="open()"
                        />
                    </template>
                </UFileUpload>
            </div>
            <UFileUpload
                v-else
                v-model="elegido"
                :accept="ACEPTA_COMPROBANTE"
                :preview="false"
                icon="i-lucide-upload"
                class="w-full"
                :ui="{
                    base: 'min-h-16 flex-row justify-start gap-3 rounded-2xl border-dashed px-3 py-2.5 text-start data-[dragging=true]:border-primary data-[dragging=true]:bg-primary/5',
                    wrapper: 'flex-row items-center gap-3 text-start',
                    avatar: 'size-9 bg-(--ax-panel)',
                    label: 'mt-0 text-sm font-semibold text-primary',
                    description: 'mt-0.5 text-xs',
                }"
                :color="estado === 'vacio' ? 'neutral' : 'error'"
                :highlight="estado !== 'vacio'"
                data-prueba="soltar-comprobante"
            >
                <template #label>
                    Arrastra aquí la foto o el PDF
                </template>
                <template #description>
                    o <span class="font-semibold text-primary underline">{{ estado === 'vacio' ? 'elige un archivo' : 'elige otro archivo' }}</span> · {{ AYUDA_TIPOS_COMPROBANTE }}
                </template>
            </UFileUpload>
            <p
                v-if="estado !== 'vacio'"
                class="text-xs text-error"
                role="alert"
                data-prueba="error-comprobante"
            >
                {{ textoError }}
            </p>
            <p
                v-else-if="ayuda"
                class="text-xs text-muted"
            >
                {{ ayuda }}
            </p>
        </template>

        <!-- Con archivo: subiendo, listo o error de red. -->
        <template v-else>
            <div
                class="flex min-w-0 items-center gap-3 rounded-2xl border p-2.5"
                :class="estado === 'error_red' ? 'border-error/40 bg-(--ax-error-fondo)' : 'border-(--ax-borde) bg-(--ax-tarjeta)'"
            >
                <span
                    class="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-(--ax-panel)"
                    aria-hidden="true"
                >
                    <UIcon
                        v-if="estado === 'error_red'"
                        name="i-lucide-triangle-alert"
                        class="size-5 text-error"
                    />
                    <UIcon
                        v-else-if="esPdf || !vistaPrevia"
                        name="i-lucide-file-text"
                        class="size-5 text-muted"
                    />
                    <img
                        v-else
                        :src="vistaPrevia"
                        alt=""
                        class="size-full object-cover"
                    >
                </span>
                <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span
                        class="truncate text-sm font-semibold text-highlighted"
                        :title="nombre"
                    >{{ nombre }}</span>
                    <template v-if="estado === 'subiendo'">
                        <span class="text-xs text-muted">Subiendo… {{ formatearTamano(tamano) }}</span>
                        <UProgress
                            size="sm"
                            aria-label="Subiendo el comprobante"
                        />
                    </template>
                    <span
                        v-else-if="estado === 'listo'"
                        class="text-xs text-muted"
                    >{{ etiquetaTipoComprobante(tipo) }} · {{ formatearTamano(tamano) }} · <span class="inline-flex items-center gap-0.5 text-success"><UIcon
                        name="i-lucide-check"
                        class="size-3"
                    />{{ textoListo }}</span></span>
                    <span
                        v-else
                        class="text-xs font-semibold text-error"
                        role="alert"
                    >{{ textoRed }}</span>
                </div>
                <UButton
                    v-if="estado === 'subiendo'"
                    icon="i-lucide-circle-x"
                    color="neutral"
                    variant="ghost"
                    aria-label="Cancelar la subida"
                    data-prueba="cancelar-subida"
                    @click="limpiar"
                />
                <template v-else>
                    <UButton
                        v-if="estado === 'listo'"
                        label="Ver"
                        icon="i-lucide-eye"
                        color="neutral"
                        variant="ghost"
                        size="sm"
                        data-prueba="ver-comprobante"
                        @click="visorAbierto = true"
                    />
                    <UButton
                        v-else
                        label="Reintentar"
                        icon="i-lucide-refresh-cw"
                        color="neutral"
                        variant="outline"
                        size="sm"
                        class="rounded-full"
                        data-prueba="reintentar-comprobante"
                        @click="subir"
                    />
                    <UButton
                        label="Quitar"
                        icon="i-lucide-circle-x"
                        color="error"
                        variant="ghost"
                        size="sm"
                        data-prueba="quitar-comprobante"
                        @click="limpiar"
                    />
                </template>
            </div>
            <p class="text-xs text-muted">
                {{ estado === 'subiendo' ? 'Espera a que termine o cancélalo para cobrar sin comprobante.' : estado === 'listo' ? ayudaListo : ayudaError }}
            </p>
        </template>

        <ComprobanteVisor
            v-model:open="visorAbierto"
            :url="vistaPrevia"
            :nombre="nombre"
            :tipo="tipo"
            :detalle="`${etiquetaTipoComprobante(tipo)} · ${formatearTamano(tamano)}`"
            :descargable="false"
        />
    </div>
</template>
