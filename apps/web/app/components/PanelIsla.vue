<script setup lang="ts">
/**
 * Isla dinámica de abajo (aprobada por el PM el 3 dic 2026; antes `PanelIslaMovil`, tablero
 * `MarcoMovil`). Una cápsula flotante centrada, sin barra de fondo, que se compacta al bajar por el
 * contenido y vuelve a crecer al subir (`useIslaCompacta`); con el ratón encima o el foco del
 * teclado dentro se ve completa. Fuera del área segura del iPhone (`env(safe-area-inset-bottom)`).
 *
 * - Teléfono y tableta (< 1024 px): Inicio, los 2 primeros accesos rápidos del usuario (los mismos
 *   del encabezado de escritorio; Cobrar en verde), Avisos con su punto y «Más», que abre el menú
 *   completo a pantalla completa con el buscador. La acción principal de la pantalla va en otra
 *   cápsula justo encima (`PanelBarraAccion`).
 * - Escritorio (≥ 1024 px), junto al menú lateral: los accesos rápidos que no caben en el encabezado
 *   (del 3.º al 6.º, con su atajo Alt+N) y «Personalizar mis accesos». No repite nada del encabezado:
 *   ahí ya están Buscar, los 2 primeros accesos y «Más», y la acción principal de cada pantalla va
 *   junto a su título (decisión documentada en `.claude/diseno/README.md`, «Isla dinámica»). Sin
 *   accesos de más, en escritorio no aparece.
 *
 * Todo según permisos: sin el permiso el destino no aparece (nunca deshabilitado). El espacio que
 * ocupa lo reserva `--ax-isla-reserva` (`main.css`), que usan el contenido, la acción fija y los
 * avisos emergentes; no cambia al compactarse, así el contenido no salta mientras se desplaza.
 */
const props = defineProps<{
    /** Ruta de Inicio del usuario (`rutaInicio`: el cajero entra a su caja). */
    inicio: string
}>()

/** El menú completo (el lateral, a pantalla completa en el teléfono). */
const menuAbierto = defineModel<boolean>('menuAbierto', { default: false })

const route = useRoute()
const { puede } = usePermisos()
const { accesos } = useAccesosRapidos()
const comprobantes = useComprobantes()
const { compacta } = useIslaCompacta()
const { textoAcceso } = useAtajos()

/** Accesos que van en el encabezado de escritorio (`AccesosRapidosBarra`) y en la isla del teléfono. */
const EN_ENCABEZADO = 2
/** Accesos de más que caben en la isla de escritorio. */
const EN_ISLA_ESCRITORIO = 4

interface DestinoIsla {
    id: string
    etiqueta: string
    nombre: string
    icono: string
    ruta: string
    exito?: boolean
}

function enRuta(ruta: string): boolean {
    return route.path === ruta || route.path.startsWith(`${ruta}/`)
}

const avisos = computed(() => textoContador(comprobantes.contador.value))

const destinos = computed<DestinoIsla[]>(() => [
    { id: 'inicio', etiqueta: 'Inicio', nombre: 'Inicio', icono: 'i-lucide-house', ruta: props.inicio },
    ...accesos.value.slice(0, EN_ENCABEZADO).map(seccion => ({
        id: seccion.id,
        etiqueta: seccion.etiqueta,
        nombre: seccion.etiqueta,
        icono: seccion.icono,
        ruta: seccion.ruta,
        exito: seccion.id === 'cobro',
    })),
    ...(puede('comprobantes.ver')
        ? [{
                id: 'avisos',
                etiqueta: 'Avisos',
                nombre: avisos.value ? `Avisos: ${avisos.value} comprobantes por verificar` : 'Avisos: nada pendiente',
                icono: 'i-lucide-bell',
                ruta: '/comprobantes',
            }]
        : []),
])

/** Escritorio: los accesos del 3.º en adelante, con su número de atajo. */
const accesosEscritorio = computed(() => accesos.value
    .slice(EN_ENCABEZADO, EN_ENCABEZADO + EN_ISLA_ESCRITORIO)
    .map((seccion, indice) => ({ seccion, numero: EN_ENCABEZADO + indice + 1 })))

/** El destino activo: el de la ruta (Inicio solo exacto) y nunca dos a la vez; con el menú abierto, «Más». */
const activo = computed(() => {
    if (menuAbierto.value) {
        return 'mas'
    }
    if (route.path === props.inicio) {
        return 'inicio'
    }
    return destinos.value.find(destino => destino.id !== 'inicio' && enRuta(destino.ruta))?.id ?? null
})

function claseDestino(destino: { id: string, exito?: boolean }): string {
    const base = 'isla-destino flex-col justify-center gap-1 rounded-full px-1 text-mini leading-none font-semibold'
    if (destino.exito) {
        return `${base} isla-exito ${activo.value === destino.id ? 'isla-exito-activo' : ''}`
    }
    return `${base} ${activo.value === destino.id ? 'isla-activo' : 'text-muted hover:text-highlighted'}`
}

const personalizando = ref(false)

/**
 * Con el ratón encima, la isla se ve completa aunque esté compacta. Solo el ratón: en el teléfono el
 * toque deja un «hover» pegado y la isla nunca volvería a compactarse.
 */
const encima = ref(false)
function alEntrar(evento: PointerEvent) {
    encima.value = evento.pointerType === 'mouse'
}
const claseCompacta = computed(() => ({ 'isla-compacta': compacta.value && !encima.value }))
</script>

<template>
    <nav
        aria-label="Navegación inferior"
        class="isla-movil isla-dinamica lg:hidden"
        :class="claseCompacta"
        :data-compacta="compacta ? 'si' : 'no'"
        data-prueba="isla-movil"
        @pointerenter="alEntrar"
        @pointerleave="encima = false"
    >
        <ul class="flex items-center gap-0.5">
            <li
                v-for="destino in destinos"
                :key="destino.id"
                class="min-w-0"
            >
                <UChip
                    :show="destino.id === 'avisos' && Boolean(avisos)"
                    color="secondary"
                    size="md"
                    class="w-full"
                    :ui="{ base: 'top-2 right-[calc(50%-0.875rem)] ring-2 ring-(--ax-tarjeta)' }"
                >
                    <UButton
                        :to="destino.ruta"
                        color="neutral"
                        variant="ghost"
                        :aria-label="destino.nombre"
                        :aria-current="activo === destino.id ? 'page' : undefined"
                        :class="claseDestino(destino)"
                        :data-acceso="destino.id"
                    >
                        <UIcon
                            :name="destino.icono"
                            class="size-[1.375rem] shrink-0"
                        />
                        <span class="isla-etiqueta max-w-full truncate">{{ destino.etiqueta }}</span>
                    </UButton>
                </UChip>
            </li>
            <li class="min-w-0">
                <UButton
                    color="neutral"
                    variant="ghost"
                    aria-label="Más: menú completo y buscador"
                    :aria-expanded="menuAbierto"
                    aria-haspopup="dialog"
                    :class="claseDestino({ id: 'mas' })"
                    data-prueba="isla-mas"
                    @click="menuAbierto = true"
                >
                    <UIcon
                        name="i-lucide-layout-grid"
                        class="size-[1.375rem] shrink-0"
                    />
                    <span class="isla-etiqueta">Más</span>
                </UButton>
            </li>
        </ul>
    </nav>

    <nav
        v-if="accesosEscritorio.length"
        aria-label="Más accesos rápidos"
        class="isla-escritorio isla-dinamica max-lg:hidden"
        :class="claseCompacta"
        :data-compacta="compacta ? 'si' : 'no'"
        data-prueba="isla-escritorio"
        @pointerenter="alEntrar"
        @pointerleave="encima = false"
    >
        <ul class="flex items-center gap-1">
            <li
                v-for="{ seccion, numero } in accesosEscritorio"
                :key="seccion.id"
            >
                <UButton
                    :to="seccion.ruta"
                    :icon="seccion.icono"
                    color="neutral"
                    variant="ghost"
                    :title="`${seccion.etiqueta} (${textoAcceso(numero)})`"
                    :aria-label="seccion.etiqueta"
                    :aria-current="enRuta(seccion.ruta) ? 'page' : undefined"
                    class="isla-acceso rounded-full text-meta font-semibold"
                    :class="[
                        enRuta(seccion.ruta) ? (seccion.id === 'cobro' ? 'isla-exito isla-exito-activo' : 'isla-activo') : (seccion.id === 'cobro' ? 'isla-exito' : 'text-muted hover:text-highlighted'),
                    ]"
                    :data-acceso="seccion.id"
                >
                    <span class="isla-etiqueta">{{ seccion.etiqueta }}</span>
                </UButton>
            </li>
            <li
                class="ms-0.5 border-s border-(--ax-borde) ps-1.5"
            >
                <UButton
                    icon="i-lucide-sliders-horizontal"
                    color="neutral"
                    variant="ghost"
                    class="isla-acceso size-10 justify-center rounded-full p-0 text-muted hover:text-highlighted"
                    title="Personalizar mis accesos"
                    aria-label="Personalizar mis accesos"
                    data-prueba="isla-personalizar"
                    @click="personalizando = true"
                />
            </li>
        </ul>
        <AccesosRapidosEditor v-model:open="personalizando" />
    </nav>
</template>
