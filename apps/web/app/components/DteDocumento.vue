<script setup lang="ts">
import type { Problem, Schema } from '@argosisp/contracts'

/**
 * Certificación FEL de un documento (factura, mora o nota de crédito): lee su DTE vigente
 * (`GET /dte/:id` con `dte_id`, o `GET /dte?documento_tipo&documento_id`) y lo muestra con
 * `DteFicha`. Sin DTE ofrece "Certificar" (`fel.certificar`) en una factura. Mientras el DTE está
 * en cola o con la anulación pendiente se relee cada pocos segundos; cuando cambia de estado
 * avisa (`cambiado`) para que la ficha relea el documento.
 */
const props = withDefaults(defineProps<{
    tipo: 'factura' | 'nota_credito'
    documentoId: number
    /** `dte_id` de la factura o la nota: el DTE vigente (o el último rechazado); `null` = sin DTE; sin él se busca por documento. */
    dteId?: number | null
    /** La factura admite pedir su certificación (no anulada ni acreditada). */
    certificable?: boolean
    /** Sin DTE, por qué no se certifica (acreditada, H16): reemplaza el "Sin DTE" y oculta Certificar. */
    sinCertificar?: string | null
    /** Cambia cuando el documento cambió (versión, estado FEL): se relee el DTE. */
    refrescar?: string | number | null
    /**
     * `fel_accion` de la factura (la decide la API, `#fiscal/fel/accion`): primero se cobra y después
     * se certifica. Sin ella, el comportamiento anterior (botón si es certificable).
     */
    accion?: Schema<'Factura'>['fel_accion'] | null
    modo?: Schema<'Factura'>['fel_modo'] | null
    /** Número, cliente y total de la factura: el resumen de la confirmación de «Certificar». */
    resumen?: ResumenConfirmacion[]
}>(), {
    resumen: () => [],
    dteId: undefined,
    certificable: false,
    sinCertificar: null,
    refrescar: null,
    accion: null,
    modo: null,
})

/** Texto sin DTE según lo que le toca a la factura (`TEXTOS_ACCION_FEL`). */
const textoSinDte = computed(() => {
    if (props.sinCertificar) {
        return props.sinCertificar
    }
    if (props.tipo === 'factura' && props.accion) {
        return textoAccionFel(props.accion, props.modo ?? null)
    }
    return props.tipo === 'factura' ? 'Sin DTE: esta factura no se ha certificado.' : 'Nota interna: sin NCRE (el documento no tenía DTE certificado).'
})

/** El botón: con `accion`, solo en `certificar_opcional` (pagada o cubierta y sin DTE). */
const mostrarCertificar = computed(() => props.tipo === 'factura' && !props.sinCertificar && puede('fel.certificar')
    && (props.accion ? props.accion === 'certificar_opcional' : props.certificable))

const emit = defineEmits<{
    /** El DTE cambió de estado (certificado, reintentado, anulado…). */
    cambiado: [dte: Dte | null]
    /** Cada lectura correcta, con el DTE vigente o `null`. */
    cargado: [dte: Dte | null]
}>()

const RELECTURA_MS = 3000
const EN_COLA: readonly EstadoDte[] = ['pendiente', 'enviando', 'anulacion_pendiente']

const { puede } = usePermisos()
const toast = useToast()

/** Quien la abre ya comprueba `fel.ver`; sin él no se pide nada. */
const visible = computed(() => puede('fel.ver'))
const dte = shallowRef<Dte | null>(null)
const cargando = ref(false)
const problema = ref<Problem | null>(null)
let temporizador: ReturnType<typeof setTimeout> | null = null

function detener() {
    if (temporizador) {
        clearTimeout(temporizador)
        temporizador = null
    }
}

async function leer(): Promise<Resultado<Dte | null>> {
    if (props.dteId) {
        return useDte().ver(props.dteId)
    }
    if (props.dteId === null) {
        return { ok: true, data: null }
    }
    return useDte().deDocumento(props.tipo, props.documentoId)
}

async function cargar(silencioso = false) {
    detener()
    if (!visible.value) {
        return
    }
    if (!silencioso) {
        cargando.value = true
    }
    const antes = dte.value?.estado ?? null
    const resultado = await leer()
    cargando.value = false
    if (!resultado.ok) {
        problema.value = resultado.problema
        if (!silencioso) {
            dte.value = null
        }
        return
    }
    problema.value = null
    dte.value = resultado.data
    emit('cargado', resultado.data)
    if (silencioso && resultado.data && resultado.data.estado !== antes) {
        emit('cambiado', resultado.data)
    }
    if (resultado.data && EN_COLA.includes(resultado.data.estado)) {
        temporizador = setTimeout(() => void cargar(true), RELECTURA_MS)
    }
}

/*
 * Certificar a mano (opcional, o un aviso que se quiere certificar antes del pago). Manda la factura
 * a la SAT y después solo se anula: confirma antes con número, cliente y total (nivel 1, auditoría
 * visual del 30 nov 2026, C2). El error de la API se muestra en la confirmación.
 */
const confirmarCertificar = ref(false)
let claveCertificar = nuevaClaveIdempotencia()

async function certificar(): Promise<Resultado<SolicitudCertificacion>> {
    const resultado = await useDte().certificarFactura(props.documentoId, claveCertificar)
    return resultado.ok ? resultado : { ok: false, problema: problemaFelLegible(resultado.problema) }
}

function alCertificar(solicitud: SolicitudCertificacion) {
    claveCertificar = nuevaClaveIdempotencia()
    toast.add({
        title: solicitud.creado ? 'Certificación pedida' : 'La factura ya tenía DTE',
        description: solicitud.motivo ?? (solicitud.dte?.estado === 'contingencia' ? 'En contingencia: se transmite al levantarla.' : 'El worker la enviará al certificador.'),
        icon: 'i-lucide-badge-check',
        color: 'success',
    })
    dte.value = solicitud.dte
    emit('cargado', solicitud.dte)
    emit('cambiado', solicitud.dte)
    if (solicitud.dte && EN_COLA.includes(solicitud.dte.estado)) {
        temporizador = setTimeout(() => void cargar(true), RELECTURA_MS)
    }
}

function alActualizar(nuevo: Dte) {
    dte.value = nuevo
    emit('cargado', nuevo)
    emit('cambiado', nuevo)
    if (EN_COLA.includes(nuevo.estado)) {
        detener()
        temporizador = setTimeout(() => void cargar(true), RELECTURA_MS)
    }
}

watch(() => [props.dteId, props.documentoId, props.refrescar], () => void cargar())
onMounted(() => void cargar())
onBeforeUnmount(detener)
</script>

<template>
    <div
        v-if="visible"
        class="flex flex-col gap-3"
        data-prueba="dte-documento"
    >
        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="() => void cargar()"
            :reintentando="cargando"
            data-prueba="dte-documento-error"
        />
        <USkeleton
            v-else-if="cargando && !dte"
            class="h-28 w-full"
        />
        <DteFicha
            v-else-if="dte"
            :dte="dte"
            @actualizado="alActualizar"
        />
        <div
            v-else
            class="flex flex-wrap items-center justify-between gap-3"
        >
            <p
                class="text-sm text-muted"
                data-prueba="dte-sin"
            >
                <UBadge
                    v-if="accion === 'certificar_opcional' || accion === 'al_cobrar'"
                    :label="accion === 'al_cobrar' ? 'Aviso de cobro (sin certificar)' : 'Sin certificar'"
                    color="neutral"
                    variant="subtle"
                    class="me-2"
                    data-prueba="dte-sin-certificar"
                />
                {{ textoSinDte }}
            </p>
            <UButton
                v-if="mostrarCertificar"
                :label="accion === 'certificar_opcional' ? 'Certificar (opcional)' : 'Certificar'"
                :color="accion === 'certificar_opcional' ? 'primary' : 'neutral'"
                icon="i-lucide-badge-check"
                variant="outline"
                data-prueba="dte-certificar"
                @click="confirmarCertificar = true"
            />
        </div>
        <ConfirmacionModal
            v-if="mostrarCertificar"
            v-model:open="confirmarCertificar"
            titulo="¿Certificar la factura en la SAT?"
            :resumen="resumen"
            efecto="Sale del sistema: una vez certificada solo se anula ante la SAT."
            confirmar="Certificar"
            icono="i-lucide-badge-check"
            color="primary"
            :ejecutar="certificar"
            @hecho="alCertificar"
        />
    </div>
</template>
