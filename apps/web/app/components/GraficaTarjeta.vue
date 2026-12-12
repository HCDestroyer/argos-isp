<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Tarjeta de una gráfica (guía del 11 dic 2026, tableros `Graficas*`): arriba la frase con lo
 * importante y debajo qué se mide; a la derecha «Gráfica / Tabla» cuando hay tabla; la leyenda con
 * 2 o más series; y la gráfica. Nunca se dibuja una gráfica en cero cuando no se pudo leer: con
 * `problema` va el error con «Reintentar», con `cargando` el esqueleto y con `vacio` el aviso.
 *
 * `compacta` (Inicio, aprobado por el PM el 11 dic 2026): poco relleno, la frase, la leyenda y
 * «Gráfica / Tabla» (solo íconos) en una sola fila. La frase no se corta con «…»: si no cabe pasa a
 * una segunda línea y la gráfica no crece.
 */
const props = withDefaults(defineProps<{
    titulo: string
    subtitulo?: string
    compacta?: boolean
    leyenda?: ItemLeyenda[]
    escalaLeyenda?: EscalaColor
    tabla?: DatosTablaGrafica
    problema?: Problem | null
    reintentar?: () => void
    reintentando?: boolean
    cargando?: boolean
    /** Texto del vacío (sin datos en el periodo); `null` o ausente = hay datos. */
    vacio?: string | null
    vacioDetalle?: string
    /** Alto del esqueleto y de los avisos, para que la tarjeta no salte al cargar. */
    alto?: number
    /** Nivel del título (h2 en reportes; h3 donde ya hay un h2 arriba). */
    nivel?: 'h2' | 'h3'
    textoError?: string
}>(), {
    subtitulo: undefined,
    compacta: false,
    leyenda: undefined,
    escalaLeyenda: 'categorica',
    tabla: undefined,
    problema: null,
    reintentar: undefined,
    reintentando: false,
    cargando: false,
    vacio: null,
    vacioDetalle: undefined,
    alto: 160,
    nivel: 'h2',
    textoError: 'No se pudo leer el reporte',
})

const slots = defineSlots<{
    default?: () => unknown
    nota?: () => unknown
    acciones?: () => unknown
}>()

const vista = ref<'grafica' | 'tabla'>('grafica')
const idTitulo = useId()

const conDatos = computed(() => !props.problema && !props.cargando && !props.vacio)
const conLeyenda = computed(() => conDatos.value && (props.leyenda?.length ?? 0) > 1)
const conVista = computed(() => conDatos.value && props.tabla !== undefined)
</script>

<template>
    <section
        class="surface-card flex min-w-0 flex-col rounded-isla"
        :class="compacta ? 'gap-1.5 px-3.5 py-3' : 'gap-1.5 p-4 sm:px-[18px]'"
        :aria-labelledby="idTitulo"
    >
        <div
            class="flex min-w-0 gap-2.5"
            :class="compacta ? 'items-center' : 'items-start'"
        >
            <div class="min-w-0 flex-1">
                <component
                    :is="nivel"
                    :id="idTitulo"
                    class="m-0 font-bold leading-snug text-highlighted text-pretty"
                    :class="compacta ? 'text-sm' : 'text-[15px]'"
                    data-prueba="hallazgo"
                >
                    {{ titulo }}
                </component>
                <p
                    v-if="subtitulo && !compacta"
                    class="text-xs text-muted"
                >
                    {{ subtitulo }}
                </p>
            </div>
            <GraficaLeyenda
                v-if="compacta && conLeyenda && leyenda"
                :items="leyenda"
                :escala="escalaLeyenda"
                :etiqueta="`Leyenda: ${titulo}`"
                class="hidden shrink-0 flex-nowrap sm:flex"
            />
            <slot name="acciones" />
            <!-- En el teléfono no va (tablero GraficasMovil): la tabla del reporte queda debajo. -->
            <div
                v-if="conVista"
                class="inline-flex shrink-0 gap-0.5 rounded-lg bg-elevated p-0.5 max-sm:hidden"
                role="group"
                aria-label="Ver como"
            >
                <UButton
                    icon="i-lucide-chart-column"
                    :label="compacta ? undefined : 'Gráfica'"
                    :aria-label="compacta ? 'Gráfica' : undefined"
                    size="xs"
                    :color="vista === 'grafica' ? 'primary' : 'neutral'"
                    :variant="vista === 'grafica' ? 'outline' : 'ghost'"
                    :class="vista === 'grafica' ? 'bg-default' : ''"
                    :aria-pressed="vista === 'grafica'"
                    data-prueba="ver-grafica"
                    @click="vista = 'grafica'"
                />
                <UButton
                    icon="i-lucide-list"
                    :label="compacta ? undefined : 'Tabla'"
                    :aria-label="compacta ? 'Tabla' : undefined"
                    size="xs"
                    :color="vista === 'tabla' ? 'primary' : 'neutral'"
                    :variant="vista === 'tabla' ? 'outline' : 'ghost'"
                    :class="vista === 'tabla' ? 'bg-default' : ''"
                    :aria-pressed="vista === 'tabla'"
                    data-prueba="ver-tabla"
                    @click="vista = 'tabla'"
                />
            </div>
        </div>

        <div
            v-if="conLeyenda || (slots.nota && conDatos)"
            class="flex flex-wrap items-center gap-x-4 gap-y-1"
            :class="compacta ? 'sm:hidden' : ''"
        >
            <GraficaLeyenda
                v-if="conLeyenda && leyenda"
                :items="leyenda"
                :escala="escalaLeyenda"
                :etiqueta="`Leyenda: ${titulo}`"
            />
            <span
                v-if="slots.nota && conDatos"
                class="ms-auto text-xs text-muted"
            >
                <slot name="nota" />
            </span>
        </div>

        <!-- Error: nunca una gráfica en cero con datos que no se pudieron leer. -->
        <div
            v-if="problema"
            class="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-error/40 p-4 text-center text-xs text-error"
            :style="{ minHeight: `${alto}px` }"
            role="alert"
            data-prueba="grafica-error"
        >
            <UIcon
                name="i-lucide-x"
                class="size-5"
            />
            <p class="font-semibold">
                {{ textoError }}
            </p>
            <p class="max-w-md text-muted">
                {{ problema.detail ?? problema.title }}<template v-if="problema.status">
                    ({{ problema.status }})
                </template>
            </p>
            <UButton
                v-if="reintentar"
                label="Reintentar"
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="outline"
                size="xs"
                :loading="reintentando"
                @click="reintentar"
            />
        </div>
        <div
            v-else-if="cargando"
            class="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-default p-4 text-xs text-muted"
            :style="{ minHeight: `${alto}px` }"
            aria-busy="true"
            data-prueba="grafica-cargando"
        >
            <span
                class="flex h-14 items-end gap-1.5"
                aria-hidden="true"
            >
                <USkeleton
                    v-for="h in [30, 44, 38, 52, 47, 56]"
                    :key="h"
                    class="w-3.5 rounded-b-none"
                    :style="{ height: `${h}px` }"
                />
            </span>
            Cargando…
        </div>
        <div
            v-else-if="vacio"
            class="flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-default p-4 text-center text-xs text-muted"
            :style="{ minHeight: `${alto}px` }"
            data-prueba="grafica-vacia"
        >
            <UIcon
                name="i-lucide-chart-column"
                class="size-5"
            />
            <p class="font-medium">
                {{ vacio }}
            </p>
            <p v-if="vacioDetalle">
                {{ vacioDetalle }}
            </p>
        </div>
        <template v-else>
            <GraficaTabla
                v-if="vista === 'tabla' && tabla"
                :datos="tabla"
            />
            <div
                v-show="vista === 'grafica'"
                class="min-w-0"
            >
                <slot />
            </div>
        </template>
    </section>
</template>
