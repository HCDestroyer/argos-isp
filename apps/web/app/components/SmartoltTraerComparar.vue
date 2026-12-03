<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * Paso 1 · Comparar (tableros PlanSmartoltImportarVer y PlanSmartoltImportarMovil `p=1`): una fila
 * por categoría con su barra de colores (ya en Argos, nuevo, distinto, no aplica), la frase simple y
 * lo que hará lo recomendado; abajo lo que solo está en Argos, los ocultos por «Omitir siempre» y las
 * ONU (etapa 2). Termina con «Usar lo recomendado» o «Revisar uno por uno». Solo lectura. Los errores
 * de SmartOLT (403, 429 con su hora, red) se muestran sin números.
 */
const props = defineProps<{
    config: ConfiguracionSmartOlt | null
    problema: Problem | null
    cargando: boolean
    /** Al retomar un borrador: cuándo se guardó y qué cambió desde entonces. */
    retomado: { guardadoEn: string, frase: string | null } | null
    empresas: Array<{ label: string, value: number | null }>
    instanciaId: number
}>()

const empresaDestino = defineModel<number | null>('empresa', { required: true })

const emit = defineEmits<{
    recomendado: []
    unoPorUno: []
    reintentar: []
    detalle: [tipo: TipoLectura]
    ocultos: []
}>()

const { puede, enlace } = usePermisos()

const error = computed(() => (props.problema ? problemaLectura(props.problema) : null))

const COLOR_SEGMENTO: Record<SegmentoBarra['clave'], string> = {
    ya: 'bg-(--ax-success-punto)',
    nuevas: 'bg-(--ax-info-punto)',
    distintas: 'bg-(--ax-warning-punto)',
    no_aplica: 'bg-(--ax-neutral-punto)',
}

const LEYENDA: Array<{ clave: SegmentoBarra['clave'], etiqueta: string }> = [
    { clave: 'ya', etiqueta: 'Ya en Argos' },
    { clave: 'nuevas', etiqueta: 'Nuevo en SmartOLT' },
    { clave: 'distintas', etiqueta: 'Distinto' },
    { clave: 'no_aplica', etiqueta: 'No aplica' },
]

const soloArgos = computed(() => {
    const c = props.config
    if (!c) {
        return null
    }
    const partes = [
        c.solo_argos.olts.length ? `OLT ${c.solo_argos.olts.map(o => o.nombre).join(', ')}` : null,
        c.solo_argos.puertos_pon.length ? `${c.solo_argos.puertos_pon.length} puertos` : null,
        c.solo_argos.planes.length ? `planes ${c.solo_argos.planes.map(p => p.nombre).join(', ')}` : null,
    ].filter(Boolean)
    return partes.length ? `Solo en Argos: ${partes.join(' y ')}. No se tocan.` : null
})
</script>

<template>
    <SmartoltTraerTarjeta
        titulo="1 · Comparar"
        subtitulo="Solo lectura: todavía no se cambia nada"
        sin-relleno
    >
        <template #derecha>
            <USelect
                v-if="props.empresas.length > 1"
                v-model="empresaDestino"
                :items="props.empresas"
                icon="i-lucide-building"
                aria-label="Empresa donde se crea lo nuevo"
                class="min-w-44"
                data-prueba="traer-empresa"
            />
            <UBadge
                v-else-if="props.empresas.length === 1"
                :label="props.empresas[0]?.label"
                icon="i-lucide-building"
                color="neutral"
                variant="outline"
                size="lg"
            />
        </template>

        <div
            v-if="props.cargando && !props.config"
            class="flex flex-col gap-3 p-4 sm:px-5"
            data-prueba="traer-leyendo"
        >
            <p class="text-sm text-muted">
                Leyendo SmartOLT… (3 llamadas más 3 por cada OLT)
            </p>
            <USkeleton
                v-for="n in 5"
                :key="n"
                class="h-14 w-full"
            />
        </div>

        <!-- Error al leer: sin números ni comparaciones (403, 429 con su hora, red). -->
        <div
            v-else-if="error"
            class="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center"
            :data-prueba="`traer-error-${error.clase}`"
            role="alert"
        >
            <span
                class="pastilla-icono size-16 rounded-2xl"
                :class="error.clase === 'limite' ? 'bg-(--ax-warning-fondo) text-warning' : 'bg-(--ax-error-fondo) text-error'"
            >
                <UIcon
                    :name="error.clase === 'limite' ? 'i-lucide-clock' : error.clase === 'red' ? 'i-lucide-wifi-off' : 'i-lucide-triangle-alert'"
                    class="size-7"
                />
            </span>
            <p class="text-lg font-bold text-highlighted">
                {{ error.titulo }}
            </p>
            <p class="max-w-md text-sm text-muted">
                {{ error.texto }}
            </p>
            <div class="flex flex-wrap justify-center gap-2">
                <UButton
                    v-if="error.clase === 'acceso' && puede('smartolt.editar_instancia')"
                    label="Revisar la cuenta"
                    color="neutral"
                    variant="outline"
                    :to="enlace(`/configuracion/integraciones/smartolt/${props.instanciaId}/editar`)"
                />
                <UButton
                    :label="error.clase === 'limite' && error.hora ? `Reintentar a las ${error.hora}` : 'Reintentar'"
                    :icon="error.clase === 'limite' ? 'i-lucide-clock' : 'i-lucide-refresh-cw'"
                    :loading="props.cargando"
                    class="glow-brand"
                    data-prueba="traer-reintentar-lectura"
                    @click="emit('reintentar')"
                />
            </div>
        </div>

        <template v-else-if="props.config">
            <div
                v-if="props.retomado || props.config.token_restringido"
                class="flex flex-col gap-3 px-4 pt-4 sm:px-5"
            >
                <UAlert
                    v-if="props.retomado"
                    color="info"
                    variant="subtle"
                    icon="i-lucide-refresh-cw"
                    data-prueba="traer-retomado"
                >
                    <template #description>
                        <b>Retomas la traída guardada {{ cuandoFue(props.retomado.guardadoEn) }}.</b>
                        {{ props.retomado.frase ? `Desde entonces ${props.retomado.frase}.` : 'Desde entonces SmartOLT no cambió.' }}
                        Tus elecciones se conservan; lo nuevo sale marcado como «Nuevo».
                    </template>
                </UAlert>
                <UAlert
                    v-if="props.config.token_restringido"
                    color="warning"
                    variant="subtle"
                    icon="i-lucide-filter"
                    data-prueba="traer-token-restringido"
                >
                    <template #description>
                        <b>El token de esta cuenta está restringido por zona o VLAN.</b> SmartOLT no muestra lo que queda fuera: puede faltar algo en esta comparación.
                    </template>
                </UAlert>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-(--ax-borde) px-4 py-3 sm:px-5">
                <span class="text-xs font-semibold tracking-wide text-muted uppercase max-lg:hidden">Lo que hay en SmartOLT frente a Argos</span>
                <span class="text-xs text-muted lg:hidden">Leído {{ cuandoFue(props.config.leido_en) }}</span>
                <ul
                    class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted"
                    aria-label="Colores"
                >
                    <li
                        v-for="l in LEYENDA"
                        :key="l.clave"
                        class="flex items-center gap-1.5"
                    >
                        <span
                            class="size-2 rounded-full"
                            :class="COLOR_SEGMENTO[l.clave]"
                        />{{ l.etiqueta }}
                    </li>
                </ul>
            </div>

            <ul
                class="flex flex-col"
                data-prueba="traer-categorias"
            >
                <li
                    v-for="cat in CATEGORIAS"
                    :key="cat.tipo"
                    class="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-b border-(--ax-borde) px-4 py-3 sm:px-5 lg:grid-cols-[2.5rem_minmax(0,13rem)_minmax(0,12rem)_minmax(0,1fr)_auto]"
                    :data-categoria="cat.tipo"
                >
                    <span class="pastilla-icono size-10 rounded-xl bg-(--ax-panel) text-muted">
                        <UIcon
                            :name="cat.icono"
                            class="size-5"
                        />
                    </span>
                    <div class="min-w-0">
                        <p class="font-bold text-highlighted">
                            {{ cat.titulo }} <span class="font-normal text-muted">· {{ props.config.categorias[cat.tipo].total }}</span>
                        </p>
                        <p class="text-sm text-muted">
                            {{ props.config.categorias[cat.tipo].frase }}
                        </p>
                    </div>
                    <div
                        class="col-span-2 flex h-2.5 min-w-0 gap-0.5 overflow-hidden rounded-full bg-(--ax-panel) lg:col-span-1"
                        role="img"
                        :aria-label="segmentosBarra(props.config.categorias[cat.tipo]).map(s => s.etiqueta).join(', ') || 'Nada en SmartOLT'"
                    >
                        <span
                            v-for="s in segmentosBarra(props.config.categorias[cat.tipo])"
                            :key="s.clave"
                            class="h-full"
                            :class="COLOR_SEGMENTO[s.clave]"
                            :style="{ width: `${s.pct}%` }"
                        />
                    </div>
                    <p class="text-sm text-toned max-lg:hidden">
                        {{ props.config.categorias[cat.tipo].recomendado }}
                    </p>
                    <UButton
                        label="Ver detalle"
                        variant="link"
                        trailing-icon="i-lucide-chevron-right"
                        class="col-span-2 justify-self-end p-0 lg:col-span-1"
                        :data-prueba="`traer-detalle-${cat.tipo}`"
                        @click="emit('detalle', cat.tipo)"
                    />
                </li>
            </ul>

            <div class="flex flex-col gap-2 px-4 py-3 text-sm text-muted sm:px-5">
                <p
                    v-if="soloArgos || props.config.ocultos.length"
                    class="flex flex-wrap items-center gap-x-5 gap-y-1"
                >
                    <span
                        v-if="soloArgos"
                        class="flex items-center gap-1.5"
                    >
                        <UIcon
                            name="i-lucide-server"
                            class="size-4 shrink-0"
                        />{{ soloArgos }}
                    </span>
                    <span
                        v-if="props.config.ocultos.length"
                        class="flex items-center gap-1.5"
                        data-prueba="traer-ocultos"
                    >
                        <UIcon
                            name="i-lucide-eye-off"
                            class="size-4 shrink-0"
                        />{{ props.config.ocultos.length }} {{ props.config.ocultos.length === 1 ? 'oculto' : 'ocultos' }} porque los omitiste siempre ·
                        <UButton
                            label="Ver"
                            variant="link"
                            class="p-0"
                            @click="emit('ocultos')"
                        />
                    </span>
                </p>
                <p
                    v-if="props.config.onus.total > 0"
                    class="flex items-center gap-1.5"
                >
                    <UIcon
                        name="i-lucide-info"
                        class="size-4 shrink-0"
                    />{{ formatearEntero(props.config.onus.total) }} ONU en estos puertos: son la etapa 2, no se traen aquí.
                </p>
            </div>
        </template>

        <template
            v-if="props.config && !error"
            #pie
        >
            <div class="flex min-w-0 flex-1 flex-col max-lg:hidden">
                <span class="font-bold text-highlighted">¿Cómo sigues?</span>
                <span class="text-xs text-muted">Con lo recomendado vas directo al resumen; ahí puedes cambiar lo que quieras antes de traer. Nada se guarda hasta ese momento.</span>
            </div>
            <UButton
                label="Revisar uno por uno"
                icon="i-lucide-list"
                color="neutral"
                variant="outline"
                size="lg"
                class="max-lg:order-2 max-lg:w-full max-lg:justify-center"
                data-prueba="traer-uno-por-uno"
                @click="emit('unoPorUno')"
            />
            <UButton
                label="Usar lo recomendado"
                icon="i-lucide-zap"
                size="lg"
                class="glow-brand max-lg:order-1 max-lg:w-full max-lg:justify-center"
                data-prueba="traer-usar-recomendado"
                @click="emit('recomendado')"
            />
        </template>
    </SmartoltTraerTarjeta>
</template>
