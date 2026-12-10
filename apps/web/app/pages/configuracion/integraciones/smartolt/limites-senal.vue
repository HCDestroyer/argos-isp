<script setup lang="ts">
import type { Form } from '@nuxt/ui'
import type { Problem, Schema } from '@argosisp/contracts'

/**
 * Límites de señal (tableros `Pend1203LimitesSenal` y `Pend1203LimitesSenalMovil`, pendientes de
 * aprobación, 4 dic 2026; `contratos/equipos-olt-acs.md` §10.14): cuándo un nivel está bien, en aviso
 * o mal, por tecnología. Fibra: «Estándar B+» (de fábrica), «Estándar C+» o «Personalizado», cada
 * valor con su fuente; con un perfil del estándar solo se editan la temperatura y el CATV. Antenas:
 * «Estándar» o «Personalizado» (todavía sin lectura). Los cambios van por la isla; «Restablecer al
 * estándar» con confirmación de nivel 1. 409 por versión con «Recargar»; 422 en el campo.
 */
definePageMeta({ permiso: 'servicios.ver_equipo' })
useHead({ title: 'Límites de señal · SmartOLT · ArgosIsp' })

type Valores = Schema<'ValoresLimitesSenal'>
type Limites = Schema<'LimitesSenal'>

const route = useRoute()
const router = useRouter()
const { puede } = usePermisos()
const { empresa } = useEmpresaActiva()

const tecnologia = ref<TecnologiaLimites>(route.query.tecnologia === 'inalambrico' ? 'inalambrico' : 'fibra')
const pestanas: PestanaItem[] = [
    { label: 'Fibra', value: 'fibra', icon: 'i-lucide-cable' },
    { label: 'Antenas', value: 'inalambrico', icon: 'i-lucide-radio-tower' },
]
watch(tecnologia, valor => void router.replace({ query: { ...route.query, tecnologia: valor } }))

const lista = shallowRef<Limites[] | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)
/** El último guardado respondió 409: otro usuario cambió los límites. */
const conflicto = ref(false)
const restablecerAbierto = ref(false)
const formulario = useTemplateRef<Form<{ valores: Valores }>>('formulario')

const guardados = computed(() => lista.value?.find(l => l.tecnologia === tecnologia.value) ?? null)
const perfil = ref<PerfilLimites>('clase_b_plus')
const estado = reactive<{ valores: Valores }>({ valores: {} })
const editable = computed(() => puede('limites_senal.cambiar'))

function reiniciarBorrador() {
    if (!guardados.value) {
        return
    }
    perfil.value = guardados.value.perfil
    estado.valores = structuredClone(toRaw(guardados.value.valores))
    formulario.value?.clear()
}

async function cargar() {
    cargando.value = true
    const r = await useLimitesSenal().listar()
    cargando.value = false
    lista.value = r.ok ? r.data.data : null
    problema.value = r.ok ? null : r.problema
    conflicto.value = false
    reiniciarBorrador()
}
onMounted(cargar)
watch(tecnologia, reiniciarBorrador)

/** Elegir otro perfil muestra sus valores (los del estándar o los actuales en «Personalizado»). */
function elegirPerfil(valor: PerfilLimites) {
    if (!guardados.value || !editable.value) {
        return
    }
    perfil.value = valor
    estado.valores = valoresDePerfil(valor, guardados.value)
    formulario.value?.clear()
}

/* Celdas: qué campos tiene cada nivel y cómo se leen o escriben. */
interface Campo {
    clave: string
    etiqueta: string
    /** En la celda, antes del valor («aviso 60 °C»). */
    prefijo?: string
}
function camposFibra(nivel: NivelFibraInfo): (Campo | null)[] {
    if (nivel.tipo === 'temperatura') {
        return [{ clave: 'aviso', etiqueta: 'Aviso desde', prefijo: 'aviso' }, { clave: 'critico', etiqueta: 'Crítica desde', prefijo: 'crítico' }, null]
    }
    const rango: (Campo | null)[] = [{ clave: 'min', etiqueta: 'Mal bajo' }, { clave: 'max', etiqueta: 'Saturada sobre' }]
    return nivel.tipo === 'tx' ? [...rango, null] : [...rango, { clave: 'aviso_margen', etiqueta: 'Aviso' }]
}
const CAMPOS_ANTENA: Campo[] = [{ clave: 'bien', etiqueta: 'Bien desde' }, { clave: 'mal', etiqueta: 'Mal bajo' }]

function leer(nivel: keyof Valores, campo: string): number | undefined {
    return (estado.valores[nivel] as Record<string, number> | undefined)?.[campo]
}
function escribir(nivel: keyof Valores, campo: string, valor: number | null | undefined) {
    const actual = (estado.valores[nivel] ?? {}) as Record<string, number>
    estado.valores = { ...estado.valores, [nivel]: { ...actual, [campo]: valor ?? Number.NaN } }
}
function unidadCampo(unidad: string, campo: string): string {
    return campo === 'aviso_margen' ? 'dB' : unidad
}

const origen = computed(() => (guardados.value ? origenLimites(guardados.value) : null))
const niveles = computed<(keyof Valores)[]>(() => (tecnologia.value === 'fibra' ? NIVELES_FIBRA.map(n => n.clave) : NIVELES_ANTENA.map(n => n.clave)))

/** Lo que se manda: con un perfil del estándar solo los niveles editables; con «Personalizado», todos. */
function valoresAEnviar(): Valores {
    const salida: Valores = {}
    for (const nivel of niveles.value) {
        if (nivelEditable(perfil.value, nivel as NivelFibra | NivelAntena) && estado.valores[nivel]) {
            Object.assign(salida, { [nivel]: estado.valores[nivel] })
        }
    }
    return salida
}

useCambiosIsla({
    cantidad: () => (editable.value ? cambiosLimites(perfil.value, estado.valores, guardados.value) : 0),
    async guardar() {
        const fila = guardados.value
        if (!fila) {
            return { ok: false, mensaje: null }
        }
        const datos = await formulario.value?.validate({ silent: true, nested: true })
        if (!datos) {
            return { ok: false, mensaje: 'No se guardó: revisa los campos marcados' }
        }
        const r = await useLimitesSenal().cambiar({ tecnologia: fila.tecnologia, version: fila.version, perfil: perfil.value, valores: valoresAEnviar() }, nuevaClaveIdempotencia())
        if (!r.ok) {
            if (r.problema.status === 409) {
                conflicto.value = true
                return { ok: false, mensaje: 'No se guardó: otro usuario cambió los límites' }
            }
            if (r.problema.status === 422) {
                formulario.value?.setErrors(erroresDeFormulario(r.problema))
                return { ok: false, mensaje: 'No se guardó: revisa los campos marcados' }
            }
            return { ok: false, mensaje: r.problema.detail ?? r.problema.title }
        }
        reemplazar(r.data)
        return { ok: true, texto: 'Límites guardados' }
    },
    descartar: reiniciarBorrador,
    vigilar: () => [perfil.value, estado.valores],
})

function reemplazar(fila: Limites) {
    lista.value = (lista.value ?? []).map(l => (l.tecnologia === fila.tecnologia ? fila : l))
    conflicto.value = false
    reiniciarBorrador()
}

function restablecer() {
    const fila = guardados.value
    if (!fila) {
        return Promise.resolve({ ok: false as const, problema: { type: 'about:blank', title: 'No se leyeron los límites', status: 0 } satisfies Problem })
    }
    return useLimitesSenal().restablecer(fila.tecnologia, fila.version, nuevaClaveIdempotencia())
}
function alRestablecer(fila: Limites) {
    reemplazar(fila)
    useToast().add({ title: 'Límites restablecidos al estándar', icon: 'i-lucide-check', color: 'success' })
}
const estandarTexto = computed(() => (tecnologia.value === 'fibra' ? 'Estándar B+ de ITU-T G.984.2, con la temperatura y el CATV de fábrica' : 'los de las guías de los fabricantes'))
</script>

<template>
    <ConfiguracionMarco
        id="limites-senal"
        titulo="Límites de señal"
        :descripcion="`Cuándo un nivel de la señal está bien, en aviso o mal, por tecnología. El estándar es la base; los cambios son de ${empresa?.nombre_comercial ?? 'la empresa'}.`"
        volver="/configuracion/integraciones?ver=smartolt"
        :migas-intermedias="[{ label: 'SmartOLT', to: puede('smartolt.ver') ? '/configuracion/integraciones?ver=smartolt' : undefined }]"
    >
        <USkeleton
            v-if="cargando && !lista"
            class="h-96"
        />
        <!-- Sin datos no se muestran valores inventados. -->
        <div
            v-else-if="problema"
            class="flex flex-col items-center gap-3 px-4 py-10 text-center"
            data-prueba="limites-error"
        >
            <span class="pastilla-icono pastilla-tono tono-error size-16 rounded-2xl">
                <UIcon
                    name="i-lucide-triangle-alert"
                    class="size-8"
                />
            </span>
            <p class="text-lg font-bold text-highlighted">
                No se pudieron leer los límites
            </p>
            <p class="max-w-md text-sm text-muted">
                {{ problema.detail ?? problema.title }}. No mostramos valores hasta poder leerlos.
            </p>
            <UButton
                label="Reintentar"
                icon="i-lucide-refresh-cw"
                :loading="cargando"
                class="glow-brand"
                @click="cargar()"
            />
        </div>
        <div
            v-else-if="guardados"
            class="-m-4 flex min-w-0 flex-col sm:-m-5"
            data-prueba="limites-senal"
            :data-tecnologia="tecnologia"
            :data-perfil="perfil"
        >
            <div class="flex flex-col gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
                <div class="flex flex-wrap items-center gap-3">
                    <Pestanas
                        v-model="tecnologia"
                        :items="pestanas"
                        etiqueta="Tecnología"
                        class="w-full sm:w-auto"
                        data-prueba="limites-pestanas"
                    />
                    <span class="flex-1" />
                    <span class="flex items-center gap-2 text-sm text-muted">
                        Origen:
                        <UBadge
                            v-if="origen"
                            :label="origen.label"
                            :icon="origen.icon"
                            :color="origen.color"
                            variant="soft"
                            data-prueba="limites-origen"
                        />
                    </span>
                </div>
                <UAlert
                    v-if="conflicto"
                    color="error"
                    variant="subtle"
                    icon="i-lucide-triangle-alert"
                    title="No se guardó: otro usuario cambió los límites (409)."
                    description="Vuelve a cargarlos y repite el cambio."
                    :actions="[{ label: 'Recargar', icon: 'i-lucide-refresh-cw', color: 'neutral', variant: 'outline', onClick: () => void cargar() }]"
                    data-prueba="limites-409"
                />
                <UAlert
                    v-if="tecnologia === 'inalambrico'"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-info"
                    title="Las antenas todavía no tienen lectura."
                    description="Estos límites quedan listos y se aplican en cuanto haya una fuente de lectura."
                />
                <span class="text-sm font-semibold text-highlighted">Perfil</span>
                <URadioGroup
                    :model-value="perfil"
                    :items="PERFILES_LIMITES[tecnologia].map(p => ({ value: p.valor, label: p.titulo, description: p.descripcion, recomendado: p.recomendado }))"
                    variant="card"
                    orientation="horizontal"
                    :disabled="!editable"
                    :ui="{ fieldset: 'flex-col sm:flex-row gap-2.5', item: 'flex-1' }"
                    data-prueba="limites-perfil"
                    @update:model-value="valor => elegirPerfil(valor as PerfilLimites)"
                >
                    <template #label="{ item }">
                        <span class="inline-flex items-center gap-1.5">
                            {{ item.label }}
                            <UBadge
                                v-if="item.recomendado"
                                label="Recomendado"
                                color="success"
                                variant="soft"
                                size="sm"
                            />
                        </span>
                    </template>
                </URadioGroup>
            </div>

            <UForm
                ref="formulario"
                :schema="esquemaLimitesSenal"
                :state="estado"
                :validate-on="['blur']"
                class="mt-4 flex flex-col"
                data-prueba="limites-form"
            >
                <!-- Fibra. -->
                <template v-if="tecnologia === 'fibra'">
                    <div class="hidden grid-cols-[minmax(0,1.3fr)_8rem_8rem_6rem_minmax(0,1.6fr)] gap-3 border-y border-(--ax-borde) bg-(--ax-panel) px-5 py-2 text-xs font-semibold tracking-[0.06em] text-muted uppercase lg:grid">
                        <span>Nivel</span><span>Mal bajo</span><span>Saturada sobre</span><span>Aviso</span><span>Fuente</span>
                    </div>
                    <div
                        v-for="nivel in NIVELES_FIBRA"
                        :key="nivel.clave"
                        class="grid grid-cols-3 items-start gap-x-3 gap-y-2 border-b border-(--ax-borde) px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,1.3fr)_8rem_8rem_6rem_minmax(0,1.6fr)]"
                        :data-nivel="nivel.clave"
                    >
                        <div class="col-span-3 min-w-0 lg:col-span-1">
                            <b class="text-sm text-highlighted">{{ nivel.nombre }}</b>
                            <div
                                v-if="nivel.onda"
                                class="text-xs text-muted"
                            >
                                {{ nivel.onda }}
                            </div>
                        </div>
                        <template
                            v-for="(campo, i) in camposFibra(nivel)"
                            :key="i"
                        >
                            <span
                                v-if="!campo"
                                class="flex flex-col text-sm text-muted"
                            >
                                <span class="text-xs lg:hidden">Aviso</span>—
                            </span>
                            <UFormField
                                v-else
                                :name="`valores.${nivel.clave}.${campo.clave}`"
                                :label="campo.etiqueta"
                                :ui="{ label: 'text-xs font-normal text-muted lg:sr-only', error: 'text-xs' }"
                            >
                                <span
                                    v-if="editable && nivelEditable(perfil, nivel.clave)"
                                    class="flex items-center gap-1.5"
                                >
                                    <UInputNumber
                                        :model-value="leer(nivel.clave, campo.clave)"
                                        :step="campo.clave === 'aviso_margen' ? 0.5 : 0.1"
                                        :step-snapping="false"
                                        :format-options="{ maximumFractionDigits: 1, useGrouping: false }"
                                        size="sm"
                                        class="w-full"
                                        :increment="false"
                                        :decrement="false"
                                        :aria-label="`${nivel.nombre}: ${campo.etiqueta}`"
                                        @update:model-value="v => escribir(nivel.clave, campo.clave, v)"
                                    />
                                    <span class="w-8 shrink-0 text-xs text-muted">{{ unidadCampo(nivel.unidad, campo.clave) }}</span>
                                </span>
                                <span
                                    v-else
                                    class="inline-flex items-center gap-1.5 py-1 text-sm"
                                >
                                    <UIcon
                                        name="i-lucide-lock"
                                        class="size-3 text-dimmed"
                                    />
                                    <b class="font-mono text-[0.8rem]">{{ campo.prefijo ? `${campo.prefijo} ` : '' }}{{ valorLimite(leer(nivel.clave, campo.clave), unidadCampo(nivel.unidad, campo.clave)) }}</b>
                                </span>
                            </UFormField>
                        </template>
                        <span class="col-span-3 text-xs/relaxed text-muted lg:col-span-1">{{ fuenteNivel(nivel, perfil) }}</span>
                    </div>
                    <p class="flex gap-1.5 px-4 py-3 text-xs/relaxed text-muted sm:px-5">
                        <UIcon
                            name="i-lucide-info"
                            class="mt-0.5 size-3.5 shrink-0"
                        />
                        <span>Recepción: bajo el mínimo es <b>mal</b>; entre el mínimo y el mínimo más el margen, <b>aviso</b>; sobre el máximo, <b>saturada</b>. Transmisión fuera de rango, aviso. El margen de aviso de 2 dB es de Argos, no del estándar. Con un perfil estándar solo se editan la temperatura y el CATV.</span>
                    </p>
                </template>

                <!-- Antenas. -->
                <template v-else>
                    <div class="hidden grid-cols-[minmax(0,1.3fr)_9rem_9rem_minmax(0,1.6fr)] gap-3 border-y border-(--ax-borde) bg-(--ax-panel) px-5 py-2 text-xs font-semibold tracking-[0.06em] text-muted uppercase lg:grid">
                        <span>Nivel</span><span>Bien</span><span>Mal</span><span>Fuente</span>
                    </div>
                    <div
                        v-for="nivel in NIVELES_ANTENA"
                        :key="nivel.clave"
                        class="grid grid-cols-2 items-start gap-x-3 gap-y-2 border-b border-(--ax-borde) px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,1.3fr)_9rem_9rem_minmax(0,1.6fr)]"
                        :data-nivel="nivel.clave"
                    >
                        <div class="col-span-2 min-w-0 lg:col-span-1">
                            <b class="text-sm text-highlighted">{{ nivel.nombre }}</b>
                            <div class="text-xs text-muted">
                                {{ nivel.detalle }}
                            </div>
                        </div>
                        <UFormField
                            v-for="campo in CAMPOS_ANTENA"
                            :key="campo.clave"
                            :name="`valores.${nivel.clave}.${campo.clave}`"
                            :label="campo.etiqueta"
                            :ui="{ label: 'text-xs font-normal text-muted lg:sr-only', error: 'text-xs' }"
                        >
                            <span
                                v-if="editable && nivelEditable(perfil, nivel.clave)"
                                class="flex items-center gap-1.5"
                            >
                                <UInputNumber
                                    :model-value="leer(nivel.clave, campo.clave)"
                                    :step="1"
                                    :format-options="{ maximumFractionDigits: 0, useGrouping: false }"
                                    size="sm"
                                    class="w-full"
                                    :increment="false"
                                    :decrement="false"
                                    :aria-label="`${nivel.nombre}: ${campo.etiqueta}`"
                                    @update:model-value="v => escribir(nivel.clave, campo.clave, v)"
                                />
                                <span class="w-8 shrink-0 text-xs text-muted">{{ nivel.unidad }}</span>
                            </span>
                            <span
                                v-else
                                class="inline-flex items-center gap-1.5 py-1 text-sm"
                            >
                                <UIcon
                                    name="i-lucide-lock"
                                    class="size-3 text-dimmed"
                                />
                                <b class="font-mono text-[0.8rem]">{{ campo.clave === 'bien' ? 'bien desde' : 'mal bajo' }} {{ valorLimite(leer(nivel.clave, campo.clave), nivel.unidad) }}</b>
                            </span>
                        </UFormField>
                        <span class="col-span-2 text-xs/relaxed text-muted lg:col-span-1">{{ perfil === 'personalizado' ? 'Personalizado (base: guías de los fabricantes)' : FUENTE_ANTENAS }}</span>
                    </div>
                    <p class="flex gap-1.5 px-4 py-3 text-xs/relaxed text-muted sm:px-5">
                        <UIcon
                            name="i-lucide-info"
                            class="mt-0.5 size-3.5 shrink-0"
                        />
                        <span>Más es mejor: desde «bien» está bien; entre «mal» y «bien», aviso; bajo «mal», mal. El piso de ruido es informativo, sin estado.</span>
                    </p>
                </template>
            </UForm>

            <div class="mt-auto flex flex-wrap items-center gap-3 border-t border-(--ax-borde) px-4 py-3 sm:px-5">
                <UButton
                    v-if="puede('limites_senal.restablecer')"
                    label="Restablecer al estándar"
                    icon="i-lucide-refresh-ccw"
                    color="neutral"
                    variant="outline"
                    data-prueba="limites-restablecer"
                    @click="restablecerAbierto = true"
                />
                <span class="flex-1" />
                <span class="text-xs text-muted">Los evalúa el servidor: diagnóstico, problemas y alertas usan estos mismos.</span>
            </div>
        </div>

        <ConfirmacionModal
            v-if="puede('limites_senal.restablecer')"
            v-model:open="restablecerAbierto"
            :titulo="`¿Restablecer los límites de ${tecnologia === 'fibra' ? 'fibra' : 'antenas'} al estándar?`"
            :efecto="`Vuelven los de fábrica: ${estandarTexto}. Los diagnósticos, problemas y alertas los usan desde ahora.`"
            confirmar="Restablecer"
            icono="i-lucide-refresh-ccw"
            color="primary"
            compacta
            :ejecutar="restablecer"
            @hecho="alRestablecer"
        />
    </ConfiguracionMarco>
</template>
