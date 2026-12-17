<script setup lang="ts">
/**
 * Contador de Inicio (tablero `Dashboard1216Final`, aprobado por el PM el 16 dic 2026): Cobro,
 * Cartera, Clientes y servicios, Red. Encabezado con icono y «Ver», número grande con su unidad y
 * tendencia, línea de 12 meses, una línea de contexto y dos filas de detalle abajo.
 *
 * Mismo alto en la fila: la tarjeta es una columna flexible que llena la celda de la rejilla y las
 * filas de detalle van empujadas al pie (`mt-auto`). Igual en cargando y con error.
 * En el teléfono (tablero `Dashboard1216FinalMovil`) lleva `detalleMovil` en lugar de las filas.
 */
const props = withDefaults(defineProps<{
    etiqueta: string
    icono: string
    /** Tono de la pastilla del icono (`tono-exito`, `tono-aviso`, `tono-2`…). */
    tono: string
    /** Tono de la línea de 12 meses. */
    tonoLinea?: string
    estado: 'datos' | 'cargando' | 'error'
    to?: string
    /** «Ver» sin enlace (Red baja a «Salud de los routers»). */
    alVer?: () => void
    valor?: string | null
    unidad?: string
    /** Unidad corta en el teléfono («dic.», «en línea»); sin ella, la misma `unidad`. */
    unidadMovil?: string
    /** El número abre esta lista (servicios activos). */
    valorTo?: string
    tendencias?: TendenciaContador[]
    serie?: readonly (number | string)[] | null
    detalle?: string | null
    detalleMovil?: string | null
    filas?: { etiqueta: string, valor: string, prueba?: string, titulo?: string }[]
    /** Barra de color a la izquierda cuando hay algo que atender. */
    acento?: 'aviso' | 'error' | null
    errorTitulo?: string
    errorTexto?: string
    reintentando?: boolean
}>(), {
    tonoLinea: 'tono-2',
    to: undefined,
    alVer: undefined,
    valor: null,
    unidad: undefined,
    unidadMovil: undefined,
    valorTo: undefined,
    tendencias: () => [],
    serie: null,
    detalle: null,
    detalleMovil: null,
    filas: () => [],
    acento: null,
    errorTitulo: 'No se pudo leer',
    errorTexto: 'Sin números hasta poder leerlos.',
    reintentando: false,
})

defineEmits<{ reintentar: [] }>()

const conVer = computed(() => Boolean(props.to || props.alVer))
</script>

<template>
    <section
        class="contador relative flex h-full min-w-0 flex-col gap-2 overflow-hidden surface-card px-3.5 py-3 lg:gap-2.5 lg:p-4"
        :class="acento ? `contador-acento tono-${acento}` : ''"
        :aria-label="etiqueta"
        :data-estado="estado"
    >
        <header class="flex items-center gap-2.5">
            <span
                class="pastilla-icono pastilla-tono size-7.5! rounded-[0.625rem]!"
                :class="tono"
            >
                <UIcon
                    :name="icono"
                    class="size-4"
                />
            </span>
            <h2 class="min-w-0 flex-1 truncate text-sm font-semibold text-highlighted">
                {{ etiqueta }}
            </h2>
            <UButton
                v-if="conVer"
                :to="to"
                trailing-icon="i-lucide-chevron-right"
                color="primary"
                variant="link"
                size="sm"
                class="-me-1.5 px-1.5"
                :aria-label="`Ver ${etiqueta}`"
                data-prueba="contador-ver"
                @click="alVer?.()"
            >
                <span class="max-lg:hidden">Ver</span>
            </UButton>
        </header>

        <template v-if="estado === 'cargando'">
            <USkeleton class="h-7 w-3/5" />
            <USkeleton class="h-4 w-2/5 rounded-full" />
            <USkeleton class="h-3 w-11/12" />
            <div class="mt-auto flex flex-col gap-2 border-t border-(--ax-borde) pt-2.5 max-lg:hidden">
                <USkeleton class="h-3 w-1/2" />
                <USkeleton class="h-3 w-3/5" />
            </div>
        </template>

        <div
            v-else-if="estado === 'error'"
            class="flex flex-1 flex-col items-center justify-center gap-1.5 py-3 text-center"
            role="alert"
            data-prueba="contador-error"
        >
            <span class="pastilla-icono pastilla-tono tono-error size-8.5! rounded-full!">
                <UIcon
                    name="i-lucide-triangle-alert"
                    class="size-4"
                />
            </span>
            <p class="text-sm font-semibold text-highlighted">
                {{ errorTitulo }}
            </p>
            <p class="text-xs text-muted">
                {{ errorTexto }}
            </p>
            <UButton
                label="Reintentar"
                icon="i-lucide-refresh-cw"
                color="neutral"
                variant="outline"
                size="sm"
                :loading="reintentando"
                @click="$emit('reintentar')"
            />
        </div>

        <template v-else>
            <div class="flex items-end justify-between gap-3">
                <div class="flex min-w-0 flex-col gap-1">
                    <p class="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                        <ULink
                            v-if="valorTo"
                            :to="valorTo"
                            class="text-[1.4375rem] leading-tight font-bold tracking-[-0.02em] whitespace-nowrap tabular-nums text-highlighted underline-offset-4 hover:underline lg:text-[1.625rem]"
                            data-prueba="contador-valor"
                        >
                            {{ valor ?? '—' }}
                        </ULink>
                        <span
                            v-else
                            class="text-[1.4375rem] leading-tight font-bold tracking-[-0.02em] whitespace-nowrap tabular-nums text-highlighted lg:text-[1.625rem]"
                            data-prueba="contador-valor"
                        >{{ valor ?? '—' }}</span>
                        <span
                            v-if="unidad"
                            class="text-sm font-medium text-muted"
                            :class="unidadMovil ? 'max-lg:hidden' : ''"
                        >{{ unidad }}</span>
                        <span
                            v-if="unidadMovil"
                            class="text-sm font-medium text-muted lg:hidden"
                        >{{ unidadMovil }}</span>
                    </p>
                    <div
                        v-if="tendencias.length"
                        class="flex flex-wrap gap-1"
                    >
                        <UBadge
                            v-for="tendencia in tendencias"
                            :key="tendencia.texto"
                            :color="tendencia.color"
                            :icon="tendencia.icono"
                            variant="subtle"
                            size="md"
                            class="rounded-full"
                            data-prueba="contador-tendencia"
                        >
                            <span :class="tendencia.textoMovil ? 'max-lg:hidden' : ''">{{ tendencia.texto }}</span>
                            <span
                                v-if="tendencia.textoMovil"
                                class="lg:hidden"
                            >{{ tendencia.textoMovil }}</span>
                        </UBadge>
                    </div>
                </div>
                <LineaTendencia
                    v-if="serie && serie.length > 1"
                    :valores="serie"
                    :class="tonoLinea"
                    class="h-7.5 w-24 shrink lg:h-9 lg:w-20 xl:w-24 2xl:w-28"
                />
            </div>
            <slot name="extra" />
            <p
                v-if="detalle"
                class="text-xs text-muted"
                :class="detalleMovil ? 'max-lg:hidden' : ''"
                data-prueba="contador-detalle"
            >
                {{ detalle }}
            </p>
            <p
                v-if="detalleMovil"
                class="text-xs text-muted lg:hidden"
            >
                {{ detalleMovil }}
            </p>
            <dl
                v-if="filas.length"
                class="mt-auto flex flex-col border-t border-(--ax-borde) pt-1.5 text-xs max-lg:hidden"
            >
                <div
                    v-for="fila in filas"
                    :key="fila.etiqueta"
                    class="flex items-center justify-between gap-2 py-0.5"
                    :data-prueba="fila.prueba"
                >
                    <dt class="text-muted">
                        {{ fila.etiqueta }}
                    </dt>
                    <dd
                        class="font-semibold tabular-nums text-highlighted"
                        :title="fila.titulo"
                    >
                        {{ fila.valor }}
                    </dd>
                </div>
            </dl>
        </template>
    </section>
</template>

<style scoped>
/* Barra de color a la izquierda (cartera vencida, router sin respuesta). */
.contador-acento::before {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    width: 4px;
    background-color: var(--tono);
    content: '';
}
</style>
