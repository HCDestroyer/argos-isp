<script setup lang="ts">
/**
 * Isla izquierda del asistente «Traer configuración de SmartOLT» (tableros PlanSmartoltImportar*,
 * escritorio): la cuenta, los 5 pasos (hecho con palomita, actual en índigo, «Lo recomendado ·
 * cambiar» con rayo cuando se llegó por lo recomendado), la lectura de SmartOLT con «Leer otra vez»
 * y «Nada se borra». En el teléfono no aparece: cada paso es una pantalla con su barra de avance.
 */
const props = defineProps<{
    cuenta: string
    host: string
    paso: PasoTraida
    /** Llegó por «Usar lo recomendado»: Red y Planes no se recorrieron. */
    recomendado: boolean
    /** Ya se trajo: solo queda el resultado. */
    traida: boolean
    leidoEn: string | null
    /** Quién pidió la lectura (`leido_por.nombre`); null si la leyó el sistema. */
    leidoPor: string | null
    llamadas: number | null
    leyendo: boolean
    /** Se puede ir a ese paso (no con la lectura fallida ni después de traer). */
    navegable: boolean
}>()

const emit = defineEmits<{ ir: [paso: PasoTraida], leer: [] }>()

function estado(paso: PasoTraida): 'hecho' | 'actual' | 'recomendado' | 'pendiente' {
    if (paso === props.paso) {
        return 'actual'
    }
    if (props.traida && paso < 5) {
        return 'hecho'
    }
    if (props.recomendado && (paso === 2 || paso === 3) && props.paso >= 4) {
        return 'recomendado'
    }
    return paso < props.paso ? 'hecho' : 'pendiente'
}

function puedeIr(paso: PasoTraida): boolean {
    return props.navegable && !props.traida && paso < 5 && paso !== props.paso
}
</script>

<template>
    <aside
        class="surface-card hidden min-h-0 flex-col gap-3 rounded-isla p-3 lg:flex"
        aria-label="Pasos de la traída"
        data-prueba="traer-pasos"
    >
        <div class="flex items-center gap-3 px-1.5 pt-1">
            <span class="pastilla-icono size-10 shrink-0 rounded-xl bg-(--ax-panel) text-muted">
                <UIcon
                    name="i-lucide-server"
                    class="size-5"
                />
            </span>
            <div class="flex min-w-0 flex-col">
                <span class="truncate font-bold text-highlighted">{{ props.cuenta }}</span>
                <span class="truncate font-mono text-xs text-muted">{{ props.host }}</span>
            </div>
        </div>

        <ol class="flex flex-col gap-1">
            <li
                v-for="p in PASOS_TRAIDA"
                :key="p.paso"
                :aria-current="p.paso === props.paso ? 'step' : undefined"
                :data-paso="p.paso"
                :data-estado="estado(p.paso)"
            >
                <UButton
                    color="neutral"
                    variant="ghost"
                    block
                    class="justify-start gap-3 rounded-xl px-2.5 py-2 text-start"
                    :class="p.paso === props.paso ? 'bg-primary/8' : ''"
                    :disabled="!puedeIr(p.paso) && p.paso !== props.paso"
                    @click="puedeIr(p.paso) && emit('ir', p.paso)"
                >
                    <span
                        class="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                        :class="{
                            'bg-primary text-inverted': estado(p.paso) === 'actual',
                            'bg-(--ax-success-fondo) text-success': estado(p.paso) === 'hecho',
                            'bg-(--ax-info-fondo) text-info': estado(p.paso) === 'recomendado',
                            'bg-(--ax-panel) text-muted': estado(p.paso) === 'pendiente',
                        }"
                    >
                        <UIcon
                            v-if="estado(p.paso) === 'hecho'"
                            name="i-lucide-check"
                            class="size-3.5"
                        />
                        <UIcon
                            v-else-if="estado(p.paso) === 'recomendado'"
                            name="i-lucide-zap"
                            class="size-3.5"
                        />
                        <template v-else>{{ p.paso }}</template>
                    </span>
                    <span class="flex min-w-0 flex-col">
                        <span class="font-semibold text-highlighted">{{ p.titulo }}</span>
                        <span class="truncate text-xs text-muted">{{ estado(p.paso) === 'recomendado' ? 'Lo recomendado · cambiar' : p.detalle }}</span>
                    </span>
                </UButton>
            </li>
        </ol>

        <div class="mt-auto flex flex-col gap-3">
            <div
                v-if="props.leidoEn && !props.traida"
                class="flex flex-col gap-1.5 rounded-xl bg-(--ax-panel) p-3"
                data-prueba="traer-lectura"
            >
                <span class="text-xs font-semibold tracking-wide text-muted uppercase">Lectura de SmartOLT</span>
                <span class="font-semibold text-highlighted">{{ conMayuscula(cuandoFue(props.leidoEn)) }}<span
                    v-if="props.leidoPor"
                    class="font-normal text-muted"
                    data-prueba="traer-leido-por"
                > · {{ props.leidoPor }}</span></span>
                <span
                    v-if="props.llamadas !== null"
                    class="text-xs text-muted"
                >{{ props.llamadas }} llamadas de las 1,000 por hora de la cuenta. No se lee sola.</span>
                <UButton
                    label="Leer otra vez"
                    icon="i-lucide-refresh-cw"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    class="mt-1 self-start"
                    :loading="props.leyendo"
                    data-prueba="traer-leer-otra-vez"
                    @click="emit('leer')"
                />
            </div>
            <p class="flex items-start gap-1.5 px-1.5 text-xs text-muted">
                <UIcon
                    name="i-lucide-shield-check"
                    class="mt-0.5 size-3.5 shrink-0"
                />
                Nada se borra. En SmartOLT no se escribe nada.
            </p>
        </div>
    </aside>
</template>
