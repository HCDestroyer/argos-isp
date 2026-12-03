<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Entrada al asistente desde la cuenta de SmartOLT (tablero PlanSmartoltImportarEntrada, «Hay algo
 * nuevo» y «A medias»). Sin traída a medias: aviso celeste con «Traer configuración» (sin leer
 * SmartOLT: el número sale de las OLT que ya trajo «Probar», decisión 6 del PM: nada de lecturas
 * automáticas). Con una a medias (una por cuenta): quién la guardó, cuándo y en qué paso iba, con
 * «Descartar…» y «Retomar».
 */
const props = defineProps<{ instancia: InstanciaSmartOlt }>()

const toast = useToast()
const { enlace } = usePermisos()
const api = useSmartoltTraida()
const borrador = shallowRef<BorradorSmartOlt | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
const descartarAbierto = ref(false)

async function cargar() {
    cargando.value = true
    const r = await api.verBorrador(props.instancia.id)
    cargando.value = false
    borrador.value = r.ok ? r.data : null
    problema.value = r.ok ? null : r.problema
}

onMounted(cargar)

const sinLigar = computed(() => props.instancia.olts.filter(o => o.presente && !o.olt).length)
const texto = computed(() => {
    const n = sinLigar.value
    if (n > 0) {
        return `${n} ${n === 1 ? 'OLT de esta cuenta no está ligada' : 'OLT de esta cuenta no están ligadas'} a Argos.`
    }
    return 'Trae a Argos lo que esta cuenta tiene en SmartOLT.'
})

const NOMBRE_PASO: Record<BorradorSmartOlt['paso'], string> = { comparar: 'Comparar', red: 'Red', planes: 'Planes', revisar: 'Revisar' }

const resumenDescartar = computed<ResumenConfirmacion[]>(() => (borrador.value
    ? [
            { etiqueta: 'Guardada', valor: `${cuandoFue(borrador.value.guardado_en)}${borrador.value.guardado_por?.nombre ? ` por ${borrador.value.guardado_por.nombre}` : ''}` },
            { etiqueta: 'Iba en', valor: NOMBRE_PASO[borrador.value.paso] },
            { etiqueta: 'Elecciones', valor: String(borrador.value.elecciones.length) },
        ]
    : []))

function descartar() {
    return api.descartarBorrador(props.instancia.id)
}

function alDescartar() {
    borrador.value = null
    toast.add({ title: 'Traída a medias descartada', icon: 'i-lucide-circle-check', color: 'success' })
}
</script>

<template>
    <ProblemaAlerta
        v-if="problema"
        :problema="problema"
        :reintentar="cargar"
        :reintentando="cargando"
    />
    <UAlert
        v-else-if="borrador"
        color="warning"
        variant="subtle"
        icon="i-lucide-save"
        :actions="[
            { label: 'Descartar…', color: 'neutral', variant: 'ghost', onClick: () => { descartarAbierto = true } },
            { label: 'Retomar', icon: 'i-lucide-refresh-cw', color: 'primary', variant: 'solid', to: enlace(`/configuracion/integraciones/smartolt/${props.instancia.id}/traer?retomar=1`) },
        ]"
        orientation="horizontal"
        data-prueba="traer-a-medias"
    >
        <template #description>
            <b>Tienes una traída a medias.</b> Guardada {{ cuandoFue(borrador.guardado_en) }}<template v-if="borrador.guardado_por?.nombre">
                por {{ borrador.guardado_por.nombre }}
            </template> · iba en «{{ NOMBRE_PASO[borrador.paso] }}». Al retomar se lee SmartOLT otra vez y tus elecciones se conservan.
        </template>
    </UAlert>
    <UAlert
        v-else-if="!cargando"
        color="info"
        variant="subtle"
        icon="i-lucide-download"
        :actions="[{ label: 'Traer configuración', icon: 'i-lucide-download', color: 'primary', variant: 'solid', to: enlace(`/configuracion/integraciones/smartolt/${props.instancia.id}/traer`) }]"
        orientation="horizontal"
        data-prueba="traer-entrada"
    >
        <template #description>
            <b>{{ texto }}</b> Trae sus OLT, puertos, VLAN, zonas y velocidades con lo recomendado en dos clics, o revisa uno por uno. Nada se borra.
        </template>
    </UAlert>

    <ConfirmacionModal
        v-model:open="descartarAbierto"
        titulo="¿Descartar la traída a medias?"
        :descripcion="props.instancia.nombre"
        efecto="Se pierden las elecciones guardadas. En Argos y en SmartOLT no cambia nada; puedes empezar otra cuando quieras."
        confirmar="Descartar"
        icono="i-lucide-trash-2"
        color="error"
        :resumen="resumenDescartar"
        :ejecutar="descartar"
        @hecho="alDescartar"
    />
</template>
