<script setup lang="ts">
/**
 * Franja en degradado de Inicio, compacta (pedido del PM, 16 dic 2026: «el degradado se ve bien,
 * sería de mantenerlo pero compactarlo»): 80 px con el saludo, la fecha, la empresa activa y «Datos
 * al … ⟳»; ayuda y tema a la derecha. En el teléfono, una línea de 52 px con el saludo, la fecha
 * corta y el tema. Sin botones de acción (Cobrar está en el encabezado).
 *
 * El texto va sobre el tramo índigo del degradado (blanco sobre #4f46e5, 6,3:1).
 */
const props = withDefaults(defineProps<{
    saludo: string
    fecha: string
    fechaCorta: string
    empresa?: string | null
    /** Hasta cuándo están al día los números (`null`: sin tablero o sin refresco todavía). */
    actualizado?: string | null
    /** Con el tablero: el botón ⟳ que vuelve a leer todo. */
    conActualizar?: boolean
    cargando?: boolean
}>(), {
    empresa: null,
    actualizado: null,
    conActualizar: false,
    cargando: false,
})

defineEmits<{ actualizar: [] }>()

const colorMode = useColorMode()
const oscuro = computed(() => colorMode.value === 'dark')
function cambiarTema() {
    colorMode.preference = oscuro.value ? 'light' : 'dark'
}

/** «16/12, 11:31». */
const datosAl = computed(() => (props.actualizado ? `${formatearFecha(props.actualizado).slice(0, 5)}, ${formatearHora(props.actualizado)}` : null))
const linea = computed(() => [props.fecha, props.empresa].filter(Boolean).join(' · '))
</script>

<template>
    <section
        class="bienvenida relative flex h-13 shrink-0 items-center gap-2 overflow-hidden rounded-[1.125rem] ps-3.5 pe-2 text-white lg:h-20 lg:rounded-(--ax-radio) lg:ps-5.5 lg:pe-4"
        aria-labelledby="titulo-bienvenida"
        data-prueba="bienvenida"
    >
        <svg
            class="pointer-events-none absolute top-1/2 right-14 h-16 -translate-y-1/2 opacity-30 lg:right-28 lg:h-24"
            viewBox="0 0 64 64"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            aria-hidden="true"
        >
            <path d="M5 42 C14.5 27 49.5 27 59 42 C49.5 57 14.5 57 5 42 Z" />
            <circle
                cx="32"
                cy="42"
                r="6.4"
            />
            <path d="M22.75 25.98 A18.5 18.5 0 0 1 41.25 25.98" />
            <path d="M19.12 20.57 A25 25 0 0 1 44.88 20.57" />
            <path d="M15.31 15.29 A31.5 31.5 0 0 1 48.69 15.29" />
        </svg>
        <div class="relative flex min-w-0 flex-1 flex-col gap-0.5">
            <h2
                id="titulo-bienvenida"
                class="truncate text-[1.0625rem] font-bold tracking-[-0.02em] lg:text-xl"
            >
                {{ saludo }}<span class="text-[0.8125rem] font-medium text-white/90 lg:hidden"> · {{ fechaCorta }}</span>
            </h2>
            <p
                class="flex min-w-0 flex-wrap items-center gap-x-1 text-[0.8125rem] text-white/90 max-lg:hidden"
                data-prueba="bienvenida-detalle"
            >
                <span>{{ linea }}</span>
                <span v-if="datosAl">· Datos al {{ datosAl }}</span>
                <UButton
                    v-if="conActualizar"
                    icon="i-lucide-refresh-cw"
                    size="xs"
                    variant="ghost"
                    class="text-white hover:bg-white/15 active:bg-white/15"
                    title="Actualizar el tablero"
                    aria-label="Actualizar el tablero"
                    :loading="cargando"
                    data-prueba="actualizar-tablero"
                    @click="$emit('actualizar')"
                />
            </p>
        </div>
        <AyudaBoton
            solo-icono
            class="relative text-white hover:bg-white/15 active:bg-white/15 max-lg:hidden"
        />
        <UButton
            :icon="oscuro ? 'i-lucide-sun' : 'i-lucide-moon'"
            variant="ghost"
            class="relative text-white hover:bg-white/15 active:bg-white/15"
            :aria-label="oscuro ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'"
            :title="oscuro ? 'Tema claro' : 'Tema oscuro'"
            data-prueba="bienvenida-tema"
            @click="cambiarTema"
        />
    </section>
</template>
