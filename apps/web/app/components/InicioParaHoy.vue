<script setup lang="ts">
/**
 * «Para hoy» de Inicio (tablero `Dashboard1216Final`): lo pendiente del día, rojo primero, cada
 * renglón con su botón (sin permiso para actuar, solo la flecha para ver). Hasta `maximo` y
 * «Ver N más», que despliega el resto en la misma tarjeta. Sin pendientes: «Todo al día».
 * Un renglón con `error` dice qué no se pudo leer y ofrece «Reintentar».
 */
const props = withDefaults(defineProps<{
    pendientes: PendienteHoy[]
    cargando?: boolean
    /** 5 en escritorio, 3 en el teléfono. */
    maximo?: number
    maximoMovil?: number
}>(), {
    cargando: false,
    maximo: 5,
    maximoMovil: 3,
})

const emit = defineEmits<{ reintentar: [clave: string] }>()

const { puede } = usePermisos()
const desplegado = ref(false)
const ordenados = computed(() => ordenarPendientes(props.pendientes))
const sinError = computed(() => ordenados.value.filter(p => !p.error).length)

/** Clase de visibilidad de cada renglón: los que pasan del máximo se ven solo desplegados. */
function visibilidad(indice: number): string {
    if (desplegado.value) {
        return ''
    }
    if (indice >= props.maximo) {
        return 'hidden'
    }
    return indice >= props.maximoMovil ? 'max-lg:hidden' : ''
}

const restanEscritorio = computed(() => Math.max(0, ordenados.value.length - props.maximo))
const restanMovil = computed(() => Math.max(0, ordenados.value.length - props.maximoMovil))

const TONOS: Record<TonoPendiente, string> = { error: 'tono-error', aviso: 'tono-aviso', info: 'tono-marca' }
</script>

<template>
    <section
        class="flex min-w-0 flex-col surface-card lg:h-full px-3.5 py-3 lg:px-4"
        aria-labelledby="titulo-para-hoy"
        data-prueba="para-hoy"
    >
        <header class="flex items-center justify-between gap-2 pb-1.5">
            <h2
                id="titulo-para-hoy"
                class="text-sm font-semibold text-highlighted"
            >
                Para hoy
            </h2>
            <span
                v-if="!cargando && sinError"
                class="text-xs text-muted"
                data-prueba="para-hoy-cuantos"
            >{{ cantidad(sinError, 'pendiente', 'pendientes') }}</span>
        </header>

        <div
            v-if="cargando"
            class="flex flex-col"
        >
            <div
                v-for="i in maximo"
                :key="i"
                class="flex items-center gap-3 border-t border-(--ax-borde) py-2.5 first:border-t-0"
                :class="i > maximoMovil ? 'max-lg:hidden' : ''"
            >
                <USkeleton class="size-8 rounded-[0.625rem]" />
                <div class="flex flex-1 flex-col gap-1.5">
                    <USkeleton class="h-3 w-1/2" />
                    <USkeleton class="h-2.5 w-3/4" />
                </div>
            </div>
        </div>

        <div
            v-else-if="!ordenados.length"
            class="flex flex-1 flex-col items-center justify-center gap-1.5 py-6 text-center"
            data-prueba="para-hoy-vacio"
        >
            <span class="pastilla-icono pastilla-tono tono-exito size-8.5! rounded-full!">
                <UIcon
                    name="i-lucide-check"
                    class="size-4"
                />
            </span>
            <p class="text-sm font-semibold text-highlighted">
                Todo al día
            </p>
            <p class="text-xs text-muted">
                Nada pendiente por ahora.
            </p>
        </div>

        <ul
            v-else
            class="flex flex-col"
        >
            <li
                v-for="(pendiente, indice) in ordenados"
                :key="pendiente.clave"
                class="flex items-center gap-3 border-t border-(--ax-borde) py-2 first:border-t-0"
                :class="visibilidad(indice)"
                :data-prueba="`pendiente-${pendiente.clave}`"
                :data-tono="pendiente.tono"
            >
                <span
                    class="pastilla-icono pastilla-tono size-8! rounded-[0.625rem]!"
                    :class="TONOS[pendiente.tono]"
                >
                    <UIcon
                        :name="pendiente.icono"
                        class="size-4"
                    />
                </span>
                <div class="min-w-0 flex-1">
                    <p class="truncate text-[0.8125rem] font-semibold text-highlighted">
                        {{ pendiente.titulo }}
                    </p>
                    <p class="truncate text-xs text-muted">
                        {{ pendiente.detalle }}
                    </p>
                </div>
                <UButton
                    v-if="pendiente.error"
                    label="Reintentar"
                    icon="i-lucide-refresh-cw"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    class="shrink-0 rounded-full"
                    @click="emit('reintentar', pendiente.clave)"
                />
                <UButton
                    v-else-if="puede(pendiente.permiso)"
                    :to="pendiente.to"
                    :label="pendiente.accion"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    class="shrink-0 rounded-full"
                />
                <UButton
                    v-else
                    :to="pendiente.to"
                    icon="i-lucide-chevron-right"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    class="shrink-0"
                    :aria-label="`Ver: ${pendiente.titulo}`"
                />
            </li>
        </ul>

        <div
            v-if="!cargando && !desplegado && (restanEscritorio || restanMovil)"
            class="mt-auto pt-1.5"
            :class="restanEscritorio ? '' : 'lg:hidden'"
        >
            <UButton
                trailing-icon="i-lucide-chevron-right"
                variant="link"
                size="sm"
                class="px-0"
                data-prueba="para-hoy-mas"
                @click="desplegado = true"
            >
                <span class="lg:hidden">Ver {{ restanMovil }} más</span>
                <span class="max-lg:hidden">Ver {{ restanEscritorio }} más</span>
            </UButton>
        </div>
    </section>
</template>
