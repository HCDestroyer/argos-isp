<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

/**
 * Paso 3 · Planes (tableros PlanSmartoltImportarPlanes y PlanSmartoltImportarMovil `p=3`): tabla de
 * emparejamiento. Cada par de perfiles de SmartOLT (bajada · subida, con el preset que los autoriza)
 * frente al plan de Argos, con la confianza a la vista (Exacto, Parecido hasta 5 %, Sin pareja). Para
 * una velocidad sin plan: «Crear plan» (nombre y precio obligatorio, con el botón «Usar Q …» del
 * precio sugerido: el campo empieza vacío, decisión del PM) o «Dejar sin plan».
 */
const props = defineProps<{
    config: ConfiguracionSmartOlt
    elecciones: Elecciones
    planes: Plan[]
    omitiendo: string | null
}>()

const emit = defineEmits<{
    elegir: [clave: string, eleccion: ElementoTraer]
    omitirSiempre: [elemento: ElementoSmartOlt]
    atras: []
    siguiente: []
}>()

const filas = computed(() => props.config.planes.filter(e => !noAplica(e)))
const eleccionDe = (e: ElementoSmartOlt) => props.elecciones[claveDe(e.tipo, e.smartolt_id)] ?? null

interface DatosPar {
    bajada: { nombre: string, kbps: number }
    subida: { nombre: string, kbps: number }
    presets: Array<{ preset_nombre: string }>
    olts_con_preset: number
    olts_total: number
}

function par(e: ElementoSmartOlt): DatosPar {
    return e.smartolt as unknown as DatosPar
}

function autoriza(e: ElementoSmartOlt): string {
    const p = par(e)
    const preset = p.presets[0]?.preset_nombre
    if (!preset) {
        return 'Sin preset de autorización'
    }
    const olts = p.olts_con_preset === p.olts_total ? `${p.olts_total} OLT` : `${p.olts_con_preset} de ${p.olts_total} OLT`
    return `Autoriza con «${preset}» · ${olts}`
}

const CONFIANZA = {
    exacto: { etiqueta: 'Exacto', icono: 'i-lucide-check', color: 'success' as const, texto: 'misma velocidad' },
    parecido: { etiqueta: 'Parecido', icono: 'i-lucide-refresh-ccw-dot', color: 'warning' as const, texto: 'hasta 5 % de diferencia: revísalo' },
    sin_pareja: { etiqueta: 'Sin pareja', icono: 'i-lucide-circle-x', color: 'neutral' as const, texto: 'tú decides' },
}

function confianza(e: ElementoSmartOlt) {
    return CONFIANZA[e.plan?.confianza ?? 'sin_pareja']
}

function textoConfianza(e: ElementoSmartOlt): string {
    if (e.plan?.confianza === 'exacto') {
        return 'Misma velocidad'
    }
    if (e.plan?.confianza === 'parecido') {
        const d = e.argos.diferencias[0]
        return d ? `${d.smartolt} en SmartOLT · ${d.argos} en Argos (${e.plan.diferencia_pct} %)` : `${e.plan.diferencia_pct} % de diferencia`
    }
    return `Ningún plan con ${mbps(par(e).bajada.kbps)} Mbps`
}

const itemsPlanes = computed(() => props.planes.map(p => ({
    label: p.bajada_kbps === null || p.subida_kbps === null ? `${p.nombre} · ${SIN_VELOCIDAD_CABLE}` : `${p.nombre} · ${mbps(p.bajada_kbps)}/${mbps(p.subida_kbps)} Mbps`,
    value: p.id,
    icon: 'i-lucide-gauge',
})))

const precioDe = (planId: number | null | undefined) => props.planes.find(p => p.id === planId)?.precio ?? null

/** Lo que hace la fila: ligar a un plan, crear uno nuevo o dejarla sin plan. */
function modo(e: ElementoSmartOlt): 'ya' | 'ligar' | 'crear' | 'sin_plan' {
    if (!esDecidible(e)) {
        return 'ya'
    }
    const el = eleccionDe(e)
    if (el?.tipo === 'plan_nuevo' && el.accion === 'crear') {
        return 'crear'
    }
    if (el?.accion === 'ligar') {
        return 'ligar'
    }
    return 'sin_plan'
}

function ligar(e: ElementoSmartOlt, planId: number | null) {
    emit('elegir', claveDe(e.tipo, e.smartolt_id), { tipo: 'plan_perfil', smartolt_id: e.smartolt_id, accion: planId ? 'ligar' : 'omitir', destino_id: planId })
}

function crearPlan(e: ElementoSmartOlt) {
    const sugerido = e.plan?.plan_sugerido
    const actual = eleccionDe(e)
    emit('elegir', claveDe(e.tipo, e.smartolt_id), {
        tipo: 'plan_nuevo',
        smartolt_id: e.smartolt_id,
        accion: 'crear',
        plan: {
            nombre: actual?.plan?.nombre || sugerido?.nombre || e.nombre,
            precio: actual?.plan?.precio ?? '',
            bajada_limitada_kbps: sugerido?.bajada_limitada_kbps ?? null,
            subida_limitada_kbps: sugerido?.subida_limitada_kbps ?? null,
        },
    })
}

function sinPlan(e: ElementoSmartOlt) {
    emit('elegir', claveDe(e.tipo, e.smartolt_id), { tipo: e.plan?.confianza === 'sin_pareja' ? 'plan_nuevo' : 'plan_perfil', smartolt_id: e.smartolt_id, accion: 'omitir' })
}

function cambiarPlan(e: ElementoSmartOlt, cambios: { nombre?: string, precio?: string }) {
    const actual = eleccionDe(e)
    if (!actual?.plan) {
        return
    }
    emit('elegir', claveDe(e.tipo, e.smartolt_id), { ...actual, plan: { ...actual.plan, ...cambios } })
}

function precioInvalido(e: ElementoSmartOlt): boolean {
    const precio = eleccionDe(e)?.plan?.precio ?? ''
    return precio !== '' && !PRECIO_VALIDO.test(precio)
}

function sugerencia(e: ElementoSmartOlt): string | null {
    const s = e.plan?.precio_sugerido
    if (!s) {
        return null
    }
    const desde = s.desde_planes.map(p => `${p.nombre} (${formatearQuetzales(p.precio)})`)
    const lista = desde.length > 1 ? `${desde.slice(0, -1).join(', ')} y ${desde.at(-1)}` : desde[0]
    return `Sugerido entre tus planes de velocidad parecida${lista ? `: ${lista}` : ''}. SmartOLT no tiene precios: confírmalo tú.`
}

function menu(e: ElementoSmartOlt): DropdownMenuItem[] {
    return [
        { label: 'Dejar sin plan esta vez', description: 'Se vuelve a sugerir la próxima vez que traigas.', icon: 'i-lucide-circle-x', onSelect: () => sinPlan(e) },
        { label: 'Omitir siempre', description: 'No se vuelve a sugerir. Se puede deshacer en la cuenta: «Omitidos siempre».', icon: 'i-lucide-eye-off', onSelect: () => emit('omitirSiempre', e) },
    ]
}

const resumen = computed(() => {
    const emparejados = filas.value.filter(e => modo(e) === 'ya' || modo(e) === 'ligar').length
    const nuevos = filas.value.filter(e => modo(e) === 'crear').length
    const porDecidir = filas.value.filter(e => e.plan?.confianza === 'sin_pareja' && esDecidible(e) && modo(e) === 'sin_plan').length
    const sinPerfil = props.config.solo_argos.planes.length
    return [
        `${emparejados} emparejado${emparejados === 1 ? '' : 's'}`,
        nuevos ? `${nuevos} plan${nuevos === 1 ? '' : 'es'} nuevo${nuevos === 1 ? '' : 's'}` : null,
        porDecidir ? `${porDecidir} por decidir` : null,
        sinPerfil ? `${sinPerfil} plan${sinPerfil === 1 ? '' : 'es'} sin perfil` : null,
    ].filter(Boolean).join(' · ')
})
</script>

<template>
    <SmartoltTraerTarjeta
        titulo="3 · Planes"
        subtitulo="Cada par de perfiles de SmartOLT con el plan de Argos de la misma velocidad"
        sin-relleno
    >
        <div class="flex flex-col gap-2 border-b border-(--ax-borde) px-4 py-3 max-lg:hidden sm:px-5">
            <span class="text-xs font-semibold tracking-wide text-muted uppercase">Cómo se empareja</span>
            <ul class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
                <li
                    v-for="(c, clave) in CONFIANZA"
                    :key="clave"
                    class="flex items-center gap-2"
                >
                    <UBadge
                        :label="c.etiqueta"
                        :icon="c.icono"
                        :color="c.color"
                        variant="subtle"
                    />{{ c.texto }}
                </li>
            </ul>
        </div>

        <div
            role="table"
            aria-label="Perfiles de SmartOLT y planes de Argos"
            class="flex flex-col"
            data-prueba="traer-planes-tabla"
        >
            <div
                role="row"
                class="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.3fr)_7rem_2rem] gap-3 border-b border-(--ax-borde) bg-(--ax-cabecera-tabla) px-5 py-2 text-xs font-semibold tracking-wide text-muted uppercase lg:grid"
            >
                <span role="columnheader">Perfiles de SmartOLT (bajada · subida)</span>
                <span role="columnheader">Confianza</span>
                <span role="columnheader">Plan de Argos</span>
                <span role="columnheader">Precio</span>
                <span role="columnheader"><span class="sr-only">Más</span></span>
            </div>
            <p
                v-if="!filas.length"
                class="px-5 py-10 text-center text-sm text-muted"
            >
                SmartOLT no tiene perfiles de velocidad de internet que se puedan emparejar (bajada y subida de la misma velocidad).
            </p>
            <template
                v-for="e in filas"
                :key="e.smartolt_id"
            >
                <div
                    role="row"
                    class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-(--ax-borde) px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.6fr)_6.5rem_2rem]"
                    :data-plan="e.smartolt_id"
                >
                    <div
                        role="cell"
                        class="min-w-0"
                    >
                        <p class="font-bold text-highlighted">
                            {{ e.nombre }}
                        </p>
                        <p class="text-xs text-muted max-lg:hidden">
                            {{ formatearEntero(par(e).bajada.kbps) }} / {{ formatearEntero(par(e).subida.kbps) }} kbps
                        </p>
                        <p class="text-xs text-muted max-lg:hidden">
                            {{ autoriza(e) }}
                        </p>
                    </div>
                    <div
                        role="cell"
                        class="flex flex-col items-end gap-1 lg:items-start"
                    >
                        <UBadge
                            :label="confianza(e).etiqueta"
                            :icon="confianza(e).icono"
                            :color="confianza(e).color"
                            variant="subtle"
                        />
                        <span class="text-xs text-muted max-lg:hidden">{{ textoConfianza(e) }}</span>
                    </div>
                    <p class="col-span-2 -mt-1 text-xs text-muted lg:hidden">
                        {{ textoConfianza(e) }}
                    </p>
                    <div
                        role="cell"
                        class="min-w-0 max-lg:col-span-1"
                    >
                        <span
                            v-if="modo(e) === 'ya'"
                            class="flex items-center gap-1.5 text-sm"
                        >
                            <UIcon
                                name="i-lucide-link"
                                class="size-4 text-muted"
                            />{{ e.argos.nombre }} · ya ligado
                        </span>
                        <SmartoltTraerAccion
                            v-else-if="e.plan?.confianza === 'sin_pareja' && modo(e) !== 'ligar'"
                            :model-value="modo(e) === 'crear' ? 'crear' : 'omitir'"
                            :opciones="[{ valor: 'crear', etiqueta: 'Crear plan', icono: 'i-lucide-plus' }, { valor: 'omitir', etiqueta: 'Dejar sin plan', icono: 'i-lucide-circle-x' }]"
                            :nombre="e.nombre"
                            @update:model-value="a => (a === 'crear' ? crearPlan(e) : sinPlan(e))"
                        />
                        <USelectMenu
                            v-else
                            :model-value="eleccionDe(e)?.accion === 'ligar' ? eleccionDe(e)?.destino_id ?? undefined : undefined"
                            :items="itemsPlanes"
                            value-key="value"
                            placeholder="Sin plan"
                            icon="i-lucide-gauge"
                            class="w-full max-w-64"
                            :aria-label="`Plan de Argos para ${e.nombre}`"
                            @update:model-value="v => ligar(e, typeof v === 'number' ? v : null)"
                        />
                    </div>
                    <div
                        role="cell"
                        class="text-end font-bold text-highlighted tabular-nums lg:text-start"
                    >
                        <template v-if="modo(e) === 'ligar' || modo(e) === 'ya'">
                            {{ precioDe(modo(e) === 'ya' ? e.argos.id : eleccionDe(e)?.destino_id) ? formatearQuetzales(precioDe(modo(e) === 'ya' ? e.argos.id : eleccionDe(e)?.destino_id)) : '—' }}
                        </template>
                        <span
                            v-else-if="modo(e) === 'crear'"
                            :class="faltaDato(eleccionDe(e)!) ? 'text-sm font-semibold text-warning' : ''"
                        >{{ faltaDato(eleccionDe(e)!) === 'precio' ? 'Falta precio' : formatearQuetzales(eleccionDe(e)?.plan?.precio ?? '0') }}</span>
                        <span
                            v-else
                            class="text-sm font-normal text-muted"
                        >—</span>
                    </div>
                    <div
                        role="cell"
                        class="max-lg:hidden"
                    >
                        <UDropdownMenu
                            v-if="esDecidible(e)"
                            :items="menu(e)"
                            :content="{ align: 'end' }"
                            :ui="{ content: 'w-72' }"
                        >
                            <UButton
                                icon="i-lucide-ellipsis"
                                color="neutral"
                                variant="ghost"
                                size="sm"
                                :loading="props.omitiendo === claveDe(e.tipo, e.smartolt_id)"
                                :aria-label="`Más de ${e.nombre}`"
                            />
                        </UDropdownMenu>
                    </div>
                </div>
                <!-- Crear plan: nombre y precio (obligatorio; el sugerido va en un botón). -->
                <div
                    v-if="modo(e) === 'crear'"
                    class="grid gap-3 border-b border-(--ax-borde) bg-(--ax-panel) px-4 py-4 sm:px-5 lg:grid-cols-2"
                    :data-crear-plan="e.smartolt_id"
                >
                    <UFormField
                        label="Nombre del plan"
                        required
                    >
                        <UInput
                            :model-value="eleccionDe(e)?.plan?.nombre ?? ''"
                            class="w-full"
                            data-prueba="traer-plan-nombre"
                            @update:model-value="v => cambiarPlan(e, { nombre: String(v) })"
                        />
                    </UFormField>
                    <UFormField
                        label="Precio mensual"
                        required
                        :error="precioInvalido(e) ? 'Hasta dos decimales, sin la Q' : undefined"
                        :help="precioInvalido(e) ? undefined : sugerencia(e) ?? 'SmartOLT no tiene precios: escríbelo tú.'"
                    >
                        <div class="flex flex-wrap items-center gap-2">
                            <UInput
                                :model-value="eleccionDe(e)?.plan?.precio ?? ''"
                                placeholder="Q 0.00"
                                inputmode="decimal"
                                class="w-36"
                                :color="eleccionDe(e)?.plan?.precio ? 'neutral' : 'warning'"
                                :highlight="!eleccionDe(e)?.plan?.precio"
                                data-prueba="traer-plan-precio"
                                @update:model-value="v => cambiarPlan(e, { precio: String(v).replace(/^Q\s*/i, '').trim() })"
                            />
                            <UButton
                                v-if="e.plan?.precio_sugerido"
                                :label="`Usar ${formatearQuetzales(e.plan.precio_sugerido.monto)}`"
                                icon="i-lucide-zap"
                                color="primary"
                                variant="soft"
                                size="sm"
                                data-prueba="traer-plan-usar-sugerido"
                                @click="cambiarPlan(e, { precio: e.plan.precio_sugerido.monto })"
                            />
                        </div>
                    </UFormField>
                </div>
            </template>
        </div>

        <template #pie>
            <p class="min-w-0 flex-1 text-sm text-muted max-lg:hidden">
                <b class="text-highlighted">{{ resumen }}</b>
            </p>
            <UButton
                label="Atrás"
                icon="i-lucide-chevron-left"
                color="neutral"
                variant="outline"
                size="lg"
                :ui="{ label: 'max-lg:sr-only' }"
                data-prueba="traer-atras"
                @click="emit('atras')"
            />
            <UButton
                label="Revisar"
                trailing-icon="i-lucide-chevron-right"
                size="lg"
                class="glow-brand max-lg:justify-center"
                data-prueba="traer-siguiente"
                @click="emit('siguiente')"
            />
        </template>
    </SmartoltTraerTarjeta>
</template>
