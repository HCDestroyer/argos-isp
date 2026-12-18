<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'
import type Decimal from 'decimal.js'

/**
 * Tarjeta «Efectivo en caja» de abrir y cerrar caja (diseño «Abrir y cerrar caja», 16 dic, pieza
 * 3): de dónde sale lo que debe haber, «Debe haber», «Contado» y la diferencia con ícono, texto y
 * color (Cuadra verde · Falta rojo · Sobra ámbar). Sin lo que debe haber (cargando o error) no se
 * inventa ninguna cifra: solo «Contado» y «Reintentar». En el teléfono solo se ve hasta «Debe
 * haber»: lo contado y la diferencia van en la barra fija de abajo.
 */
const props = withDefaults(defineProps<{
    filas?: { etiqueta: string, detalle?: string | null, valor: string }[]
    esperado: Decimal | null
    contado: Decimal
    /** Texto bajo la diferencia (cuadra o no cuadra). */
    ayuda?: { cuadra: string, diferencia: string }
    cargando?: boolean
    problema?: Problem | null
    reintentar?: () => unknown
    /** `cierre-…` o `apertura-…` en los `data-prueba`. */
    prefijo: string
}>(), {
    filas: () => [],
    ayuda: () => ({ cuadra: 'Todo cuadra.', diferencia: 'Vuelve a contar.' }),
    cargando: false,
    problema: null,
    reintentar: undefined,
})

const diferencia = computed(() => (props.esperado ? props.contado.minus(props.esperado) : null))
const tono = computed(() => colorDiferencia(diferencia.value))
</script>

<template>
    <aside
        class="flex h-fit flex-col rounded-2xl bg-(--ax-panel) p-4"
        aria-label="Efectivo en caja"
        :aria-busy="cargando && !problema ? 'true' : undefined"
        :data-prueba="`${prefijo}-efectivo`"
    >
        <h3 class="mb-2 text-sm font-bold text-highlighted">
            Efectivo en caja
        </h3>
        <slot name="vacio">
            <ProblemaAlerta
                v-if="problema"
                :problema="problema"
                :reintentar="reintentar"
                :reintentando="cargando"
            />
            <div
                v-else-if="cargando && !esperado"
                class="flex flex-col gap-3 py-1.5"
            >
                <USkeleton class="h-4 w-11/12" />
                <USkeleton class="h-4 w-8/12" />
                <USkeleton class="h-5 w-9/12" />
            </div>
            <dl
                v-else-if="esperado"
                class="flex flex-col divide-y divide-(--ax-borde) text-sm"
            >
                <div
                    v-for="fila in filas"
                    :key="fila.etiqueta"
                    class="flex justify-between gap-3 py-2"
                >
                    <dt class="flex min-w-0 flex-col text-muted">
                        <span>{{ fila.etiqueta }}</span>
                        <span
                            v-if="fila.detalle"
                            class="text-xs text-dimmed"
                        >{{ fila.detalle }}</span>
                    </dt>
                    <dd class="shrink-0 font-semibold tabular-nums text-highlighted">
                        {{ fila.valor }}
                    </dd>
                </div>
                <div class="flex items-baseline justify-between gap-2 py-2.5">
                    <dt class="font-semibold text-highlighted">
                        Debe haber
                    </dt>
                    <dd
                        class="text-lg font-bold tabular-nums text-highlighted"
                        :data-prueba="`${prefijo}-esperado`"
                    >
                        {{ formatearQuetzales(esperado) }}
                    </dd>
                </div>
            </dl>
            <div
                class="flex items-baseline justify-between gap-2 border-t border-(--ax-borde) py-2.5 text-sm max-sm:hidden"
                :class="problema ? 'mt-2' : ''"
            >
                <span class="font-semibold text-highlighted">Contado</span>
                <span
                    class="text-lg font-bold tabular-nums text-highlighted"
                    :data-prueba="`${prefijo}-contado`"
                >{{ formatearQuetzales(contado) }}</span>
            </div>
            <template v-if="diferencia">
                <div
                    class="mt-1 flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 max-sm:hidden"
                    :class="tono === 'success' ? 'bg-(--ax-success-fondo) text-success' : tono === 'error' ? 'bg-(--ax-error-fondo) text-error' : 'bg-(--ax-warning-fondo) text-warning'"
                    :data-prueba="`${prefijo}-diferencia`"
                >
                    <span class="flex items-center gap-1.5 text-sm font-semibold">
                        <UIcon
                            :name="iconoDiferencia(diferencia)"
                            class="size-4"
                        />
                        {{ diferencia.isZero() ? 'Cuadra' : diferencia.isNegative() ? 'Falta' : 'Sobra' }}
                    </span>
                    <span class="text-xl font-bold tabular-nums">{{ diferenciaConSigno(diferencia) }}</span>
                </div>
                <p class="mt-2 text-xs text-muted max-sm:hidden">
                    {{ diferencia.isZero() ? ayuda.cuadra : ayuda.diferencia }}
                </p>
            </template>
            <p
                v-else-if="problema"
                class="mt-1 text-xs text-muted max-sm:hidden"
            >
                Sin esto no se muestra ningún «Debe haber» ni diferencia. Puedes contar igual; al confirmar, el sistema calcula la diferencia.
            </p>
        </slot>
    </aside>
</template>
