import type { Ref } from 'vue'

/**
 * Tema y medida de una gráfica en SVG propio: la paleta del tema activo (se re-tematiza al cambiar
 * claro/oscuro sin recargar datos) y el ancho del contenedor, que sigue al `ResizeObserver`.
 */
export function useGrafica(contenedor?: Readonly<Ref<HTMLElement | null>>) {
    const colorMode = useColorMode()
    const modo = computed<ChartMode>(() => (colorMode.value === 'dark' ? 'dark' : 'light'))
    const tinta = computed(() => CHART_INK[modo.value])
    const ancho = ref(0)
    let observador: ResizeObserver | undefined

    onMounted(() => {
        const elemento = contenedor?.value
        if (!elemento) {
            return
        }
        ancho.value = elemento.clientWidth
        observador = new ResizeObserver(([entrada]) => {
            ancho.value = entrada?.contentRect.width ?? 0
        })
        observador.observe(elemento)
    })
    onBeforeUnmount(() => observador?.disconnect())

    function color(tinte: TinteGrafica, indice: number, escala: EscalaColor = 'categorica'): string {
        return colorTinte(tinte, indice, modo.value, escala)
    }

    return { modo, tinta, ancho, color }
}
