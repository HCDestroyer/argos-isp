<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Salud del sistema (`GET /sistema/salud`, `sistema.ver_salud`). `compacto` (inicio): estado
 * general, un renglón por grupo con su peor estado y las barras de procesador, memoria y disco (el
 * disco lleva a Almacenamiento). Completo (`/sistema/salud`): cada componente con su detalle.
 * Se refresca a pedido y cada 45 s mientras la pestaña está visible (la API no cachea: nunca más
 * seguido). Con error, «Reintentar» y ninguna cifra.
 *
 * En Inicio (tablero `Dashboard1216Final`, 16 dic 2026) va junto a «Salud de los routers» y del
 * mismo alto: los routers salen del renglón de red (tienen su tarjeta), que pasa a «RADIUS, CoA y
 * cortes» con el corte automático; el pie va abajo. En el teléfono solo el disco de los recursos.
 * Emite `salud` con cada lectura (o `null` con error) para que «Para hoy» diga qué falló.
 */
const props = withDefaults(defineProps<{
    compacto?: boolean
}>(), {
    compacto: false,
})

const emit = defineEmits<{ salud: [salud: SaludSistema | null] }>()

const { puede, enlace } = usePermisos()
const salud = shallowRef<SaludSistema | null>(null)
const problema = ref<Problem | null>(null)
const cargando = ref(false)

async function cargar() {
    if (!puede('sistema.ver_salud') || cargando.value) {
        return
    }
    cargando.value = true
    const resultado = await useSistema().salud()
    cargando.value = false
    salud.value = resultado.ok ? resultado.data : null
    problema.value = resultado.ok ? null : resultado.problema
    emit('salud', salud.value)
}

const REFRESCO_MS = 45_000
let temporizador: ReturnType<typeof setInterval> | undefined
function alCambiarVisibilidad() {
    if (document.visibilityState === 'visible') {
        void cargar()
    }
}
onMounted(() => {
    void cargar()
    temporizador = setInterval(() => {
        if (document.visibilityState === 'visible') {
            void cargar()
        }
    }, REFRESCO_MS)
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
})
onBeforeUnmount(() => {
    clearInterval(temporizador)
    document.removeEventListener('visibilitychange', alCambiarVisibilidad)
})

const ORDEN: ComponenteSalud['estado'][] = ['caido', 'degradado', 'desconocido', 'ok']
const peor = (estados: ComponenteSalud['estado'][]) => ORDEN.find(estado => estados.includes(estado)) ?? 'desconocido'

/** Inicio: los routers tienen su tarjeta y el corte automático va con RADIUS y CoA. */
const enInicio = (componente: ComponenteSalud) => !props.compacto || componente.id !== 'routers'
function grupoDe(componente: ComponenteSalud): ComponenteSalud['grupo'] {
    return props.compacto && componente.id === 'cron.corte' ? 'red' : componente.grupo
}
const NOMBRES_INICIO: Partial<Record<ComponenteSalud['grupo'], string>> = { red: 'RADIUS, CoA y cortes' }

/** Un renglón por grupo (sin recursos del host, que van en barras). */
const grupos = computed(() => {
    const lista = (salud.value?.componentes ?? []).filter(enInicio)
    return (Object.keys(GRUPOS_SALUD) as ComponenteSalud['grupo'][])
        .filter(grupo => grupo !== 'host' || !props.compacto)
        .map((grupo) => {
            const componentes = lista.filter(componente => grupoDe(componente) === grupo)
            const conProblema = componentes.filter(componente => componente.estado !== 'ok')
            return { grupo, nombre: (props.compacto ? NOMBRES_INICIO[grupo] : undefined) ?? GRUPOS_SALUD[grupo], componentes, estado: peor(componentes.map(c => c.estado)), resumen: conProblema[0]?.detalle ?? null }
        })
        .filter(grupo => grupo.componentes.length > 0)
})

const recursos = computed(() => (salud.value?.componentes ?? [])
    .filter(componente => componente.grupo === 'host')
    .map(componente => ({ componente, porcentaje: porcentajeRecurso(componente) })))

const avisos = computed(() => (salud.value?.componentes ?? []).filter(enInicio).filter(componente => componente.estado === 'degradado' || componente.estado === 'caido').length)

/** Inicio: «Algo que revisar · 1 aviso» (más corto que en la pantalla de salud). */
const etiquetaGeneral = computed(() => {
    if (!salud.value) {
        return ''
    }
    const base = props.compacto && salud.value.estado_general === 'degradado' ? 'Algo que revisar' : ESTADO_GENERAL[salud.value.estado_general].etiqueta
    return avisos.value ? `${base} · ${avisos.value} ${avisos.value === 1 ? 'aviso' : 'avisos'}` : base
})

/** «Medido hoy a las 11:30» o «Medido el 15/12/2026, 11:30». */
const medido = computed(() => {
    const generado = salud.value?.generado_en
    if (!generado) {
        return ''
    }
    return fechaGuatemala(generado) === hoyGuatemala() ? `Medido hoy a las ${formatearHora(generado)}` : `Medido el ${formatearFechaHora(generado)}`
})

function colorBarra(estado: ComponenteSalud['estado']): 'primary' | 'warning' | 'error' | 'neutral' {
    return estado === 'ok' ? 'primary' : estado === 'degradado' ? 'warning' : estado === 'caido' ? 'error' : 'neutral'
}

/** Clase de texto fija por estado (Tailwind no ve clases armadas con plantillas). */
const TEXTO_ESTADO: Record<ComponenteSalud['estado'], string> = {
    ok: 'text-success',
    degradado: 'text-warning',
    caido: 'text-error',
    desconocido: 'text-muted',
}
</script>

<template>
    <section
        class="flex min-w-0 flex-col surface-card"
        :class="compacto ? 'h-full gap-2 px-3.5 py-3 lg:px-4 lg:py-3.5' : 'gap-4 p-4 sm:p-5'"
        aria-labelledby="titulo-salud"
        data-prueba="salud-sistema"
    >
        <header
            class="flex flex-wrap items-center"
            :class="compacto ? 'gap-2.5' : 'gap-3'"
        >
            <span
                class="pastilla-icono tono-marca pastilla-tono"
                :class="compacto ? 'size-7.5! rounded-[0.625rem]!' : ''"
            >
                <UIcon
                    :name="compacto ? 'i-lucide-activity' : 'i-lucide-heart-pulse'"
                    :class="compacto ? 'size-4' : 'size-5'"
                />
            </span>
            <h3
                id="titulo-salud"
                class="text-sm font-semibold text-highlighted"
            >
                Salud del sistema
            </h3>
            <UBadge
                v-if="salud"
                :label="etiquetaGeneral"
                :color="ESTADO_GENERAL[salud.estado_general].color"
                :icon="ESTADO_GENERAL[salud.estado_general].icono"
                variant="subtle"
                :size="compacto ? 'md' : 'sm'"
                :class="compacto ? 'rounded-full max-lg:hidden' : ''"
                data-prueba="salud-estado-general"
            />
            <div class="ms-auto flex items-center gap-1">
                <UButton
                    v-if="!compacto"
                    icon="i-lucide-refresh-cw"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    title="Actualizar ahora"
                    aria-label="Actualizar la salud del sistema"
                    :loading="cargando"
                    @click="cargar"
                />
                <UButton
                    v-if="compacto && enlace('/sistema/salud')"
                    :to="enlace('/sistema/salud')"
                    trailing-icon="i-lucide-chevron-right"
                    variant="link"
                    size="sm"
                    class="px-0"
                    aria-label="Ver el detalle de la salud del sistema"
                >
                    <span class="max-lg:hidden">Ver detalle</span>
                </UButton>
            </div>
        </header>

        <ProblemaAlerta
            v-if="problema"
            :problema="problema"
            :reintentar="cargar"
            :reintentando="cargando"
        />
        <div
            v-else-if="!salud"
            class="grid gap-3 sm:grid-cols-2"
        >
            <USkeleton class="h-32 w-full" />
            <USkeleton class="h-32 w-full" />
        </div>
        <div
            v-else
            class="grid"
            :class="compacto ? 'gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-4.5' : 'gap-5'"
        >
            <ul class="flex flex-col divide-y divide-(--ax-borde)">
                <li
                    v-for="grupo in grupos"
                    :key="grupo.grupo"
                    class="flex flex-col"
                    :class="compacto ? 'gap-0.5 py-1.5' : 'gap-1.5 py-2'"
                    :data-grupo="grupo.grupo"
                >
                    <div class="flex items-center gap-2 text-sm">
                        <UIcon
                            :name="ESTADOS_SALUD[grupo.estado].icono"
                            class="size-4 shrink-0"
                            :class="TEXTO_ESTADO[grupo.estado]"
                        />
                        <span class="flex-1 text-default">{{ grupo.nombre }}</span>
                        <span
                            class="text-xs font-semibold"
                            :class="TEXTO_ESTADO[grupo.estado]"
                        >{{ ESTADOS_SALUD[grupo.estado].etiqueta }}</span>
                    </div>
                    <p
                        v-if="compacto && grupo.resumen"
                        class="ps-6 text-xs text-muted"
                    >
                        {{ grupo.resumen }}
                    </p>
                    <ul
                        v-if="!compacto"
                        class="flex flex-col gap-1 ps-6"
                    >
                        <li
                            v-for="componente in grupo.componentes"
                            :key="componente.id"
                            class="flex flex-wrap items-baseline gap-x-2 text-xs"
                            :data-componente="componente.id"
                        >
                            <span class="font-medium text-highlighted">{{ componente.nombre }}</span>
                            <UBadge
                                :label="ESTADOS_SALUD[componente.estado].etiqueta"
                                :color="ESTADOS_SALUD[componente.estado].color"
                                :icon="ESTADOS_SALUD[componente.estado].icono"
                                variant="subtle"
                                size="sm"
                            />
                            <span class="text-muted">{{ componente.detalle }}<template v-if="componente.desde"> · desde {{ formatearFechaHora(componente.desde) }}</template></span>
                            <!-- Ajustes agrupados (PM, 13 dic 2026): la lista de respaldos vive en Respaldos e importación. -->
                            <ULink
                                v-if="componente.id === 'respaldos' && enlace(RUTA_RESPALDOS)"
                                :to="enlace(RUTA_RESPALDOS)"
                                class="font-semibold text-primary underline-offset-2 hover:underline"
                                data-prueba="ver-respaldos"
                            >
                                Ver respaldos
                            </ULink>
                        </li>
                    </ul>
                </li>
            </ul>

            <div
                v-if="compacto && recursos.length"
                class="flex flex-col gap-3"
                data-prueba="salud-recursos"
            >
                <div
                    v-for="{ componente, porcentaje } in recursos"
                    :key="componente.id"
                    class="flex flex-col gap-1"
                    :class="componente.id === 'host.disco' ? '' : 'max-lg:hidden'"
                    :data-recurso="componente.id"
                >
                    <div class="flex items-center justify-between gap-2 text-sm">
                        <ULink
                            v-if="componente.id === 'host.disco' && enlace('/sistema/almacenamiento')"
                            :to="enlace('/sistema/almacenamiento')"
                            class="text-default underline-offset-2 hover:underline"
                            title="Ver almacenamiento"
                        >
                            {{ componente.nombre }}
                        </ULink>
                        <span
                            v-else
                            class="text-default"
                        >{{ componente.nombre }}</span>
                        <span class="text-xs font-semibold tabular-nums text-highlighted">{{ porcentaje === null ? 'Sin datos' : `${porcentaje} %` }}</span>
                    </div>
                    <UProgress
                        v-if="porcentaje !== null"
                        :model-value="porcentaje"
                        size="sm"
                        :color="colorBarra(componente.estado)"
                        :aria-label="`${componente.nombre}: ${porcentaje} %`"
                    />
                    <p class="text-xs text-muted">
                        {{ componente.detalle }}
                    </p>
                </div>
            </div>
        </div>
        <p
            v-if="salud && compacto"
            class="mt-auto pt-1 text-xs text-dimmed max-lg:hidden"
        >
            {{ medido }} · se actualiza cada 45 s mientras miras la pantalla
        </p>
        <p
            v-else-if="salud"
            class="text-xs text-dimmed"
        >
            Medido {{ formatearFechaHora(salud.generado_en) }} · se actualiza solo cada 45 s mientras miras esta pantalla.
        </p>
    </section>
</template>
