<script setup lang="ts">
import type { Problem } from '@argosisp/contracts'

/**
 * «Salud de los routers» de Inicio (tablero `Dashboard1216Final`, nueva el 16 dic 2026; con
 * `routers.ver`): primero los que no responden, con «Abrir»; luego los que nadie mide todavía y los
 * que están en línea con su último contacto. Hasta 5 (3 en el teléfono) y «Ver los N routers».
 * Sale de `GET /routers` (`en_linea`, `ultimo_contacto`), que lee la página.
 */
const props = withDefaults(defineProps<{
    routers: RouterNas[] | null
    /** `GET /routers` trajo más de una página: el total es «N+». */
    hayMas?: boolean
    problema?: Problem | null
    reintentando?: boolean
}>(), {
    hayMas: false,
    problema: null,
    reintentando: false,
})

defineEmits<{ reintentar: [] }>()

const { puede, enlace } = usePermisos()
const contacto = computed(() => (props.routers ? contactoRouters(props.routers) : null))
const totalTexto = computed(() => `${contacto.value?.total ?? 0}${props.hayMas ? '+' : ''}`)

const chip = computed(() => {
    const c = contacto.value
    if (!c || !c.total) {
        return null
    }
    if (c.caidos.length) {
        return { texto: `${c.caidos.length} de ${totalTexto.value} sin respuesta`, color: 'error' as const, icono: 'i-lucide-circle-x' }
    }
    if (c.sinMedir) {
        return { texto: `${c.sinMedir} sin medir`, color: 'neutral' as const, icono: 'i-lucide-circle-help' }
    }
    return { texto: 'Todos en línea', color: 'success' as const, icono: 'i-lucide-circle-check' }
})

const PRESENTACION = {
    caido: { texto: 'Sin respuesta', icono: 'i-lucide-circle-x', clase: 'text-error' },
    desconocido: { texto: 'Sin medir', icono: 'i-lucide-info', clase: 'text-muted' },
    en_linea: { texto: 'En línea', icono: 'i-lucide-check', clase: 'text-success' },
} as const

function presentacion(router: RouterNas) {
    return PRESENTACION[estadoContactoRouter(router)]
}
</script>

<template>
    <section
        id="salud-routers"
        class="flex h-full min-w-0 scroll-mt-4 flex-col gap-1 surface-card px-3.5 py-3 lg:px-4 lg:py-3.5"
        aria-labelledby="titulo-salud-routers"
        data-prueba="salud-routers"
    >
        <header class="flex flex-wrap items-center gap-2.5 pb-1">
            <span
                class="pastilla-icono pastilla-tono size-7.5! rounded-[0.625rem]!"
                :class="contacto?.caidos.length ? 'tono-error' : 'tono-marca'"
            >
                <UIcon
                    name="i-lucide-router"
                    class="size-4"
                />
            </span>
            <h2
                id="titulo-salud-routers"
                class="text-sm font-semibold text-highlighted"
            >
                Salud de los routers
            </h2>
            <UBadge
                v-if="chip"
                :label="chip.texto"
                :color="chip.color"
                :icon="chip.icono"
                variant="subtle"
                size="md"
                class="rounded-full max-lg:hidden"
                data-prueba="salud-routers-chip"
            />
            <UButton
                v-if="enlace('/routers')"
                :to="enlace('/routers')"
                trailing-icon="i-lucide-chevron-right"
                variant="link"
                size="sm"
                class="ms-auto px-0"
                aria-label="Ver routers"
            >
                <span class="max-lg:hidden">Ver routers</span>
            </UButton>
        </header>

        <div
            v-if="problema"
            class="flex flex-1 flex-col items-center justify-center gap-1.5 py-4 text-center"
            role="alert"
            data-prueba="salud-routers-error"
        >
            <span class="pastilla-icono pastilla-tono tono-error size-8.5! rounded-full!">
                <UIcon
                    name="i-lucide-triangle-alert"
                    class="size-4"
                />
            </span>
            <p class="text-sm font-semibold text-highlighted">
                No se pudo leer el estado de los routers
            </p>
            <p class="text-xs text-muted">
                Sin estados hasta poder leerlos.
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

        <div
            v-else-if="!contacto"
            class="flex flex-col"
        >
            <div
                v-for="i in 5"
                :key="i"
                class="flex items-center gap-2.5 py-2"
                :class="i > 3 ? 'max-lg:hidden' : ''"
            >
                <USkeleton class="size-4 rounded-full" />
                <div class="flex flex-1 flex-col gap-1.5">
                    <USkeleton class="h-3 w-1/3" />
                    <USkeleton class="h-2.5 w-2/3" />
                </div>
            </div>
        </div>

        <div
            v-else-if="!contacto.total"
            class="flex flex-1 flex-col items-center justify-center gap-1.5 py-4 text-center"
            data-prueba="salud-routers-vacio"
        >
            <p class="text-sm font-semibold text-highlighted">
                Todavía no hay routers
            </p>
            <p class="text-xs text-muted">
                Conecta el primero para ver aquí si responde.
            </p>
            <UButton
                v-if="puede('routers.crear')"
                to="/routers/nuevo"
                label="Conectar router"
                icon="i-lucide-plus"
                size="sm"
            />
        </div>

        <ul
            v-else
            class="flex flex-col divide-y divide-(--ax-borde)"
        >
            <li
                v-for="(router, indice) in contacto.ordenados.slice(0, 5)"
                :key="router.id"
                class="flex items-center gap-2.5 py-1.5"
                :class="indice >= 3 ? 'max-lg:hidden' : ''"
                :data-prueba="`salud-router-${router.id}`"
                :data-estado="estadoContactoRouter(router)"
            >
                <UIcon
                    :name="presentacion(router).icono"
                    class="size-4.5 shrink-0"
                    :class="presentacion(router).clase"
                />
                <div class="min-w-0 flex-1">
                    <p class="truncate text-[0.8125rem] font-semibold text-highlighted">
                        {{ router.nombre }}
                    </p>
                    <p class="truncate text-xs text-muted">
                        {{ detalleRouterInicio(router) }}
                    </p>
                </div>
                <span
                    class="shrink-0 text-xs font-semibold"
                    :class="presentacion(router).clase"
                >{{ presentacion(router).texto }}</span>
                <UButton
                    v-if="router.en_linea === false"
                    :to="enlace(`/routers/${router.id}`)"
                    label="Abrir"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    class="shrink-0 rounded-full max-lg:hidden"
                />
            </li>
        </ul>

        <div
            v-if="contacto?.total && !problema"
            class="mt-auto pt-1"
        >
            <UButton
                :to="enlace('/routers')"
                :label="`Ver ${contacto.total === 1 && !hayMas ? 'el router' : `los ${totalTexto} routers`}`"
                trailing-icon="i-lucide-chevron-right"
                variant="link"
                size="sm"
                class="px-0"
                data-prueba="salud-routers-todos"
            />
        </div>
    </section>
</template>
