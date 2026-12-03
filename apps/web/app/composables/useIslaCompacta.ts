/**
 * Isla dinámica (aprobada por el PM el 3 dic 2026): la isla de abajo se compacta al bajar por el
 * contenido y vuelve a crecer al subir, como la barra de Safari en el teléfono.
 *
 * El desplazamiento ocurre dentro del contenedor (`.panel-cuerpo`), nunca en la página, y el evento
 * `scroll` no burbujea: se escucha en fase de captura en el documento y se mide el elemento que se
 * desplazó. Se compacta después de bajar 48 px y vuelve al subir 12 px o al llegar arriba; al
 * cambiar de pantalla siempre empieza expandida. El layout la instala una vez (`instalar`).
 *
 * Con `prefers-reduced-motion` también se compacta, pero sin animación (la regla global de
 * `main.css` deja las transiciones en 0.01 ms).
 */
const BAJAR_PARA_COMPACTAR = 48
const SUBIR_PARA_EXPANDIR = 12
const CERCA_DE_ARRIBA = 24

export function useIslaCompacta() {
    const compacta = useState('isla-compacta', () => false)

    function instalar(): void {
        const ultimo = new WeakMap<HTMLElement, number>()
        const sentido = new WeakMap<HTMLElement, number>()
        const ancla = new WeakMap<HTMLElement, number>()

        function alDesplazar(evento: Event): void {
            const elemento = evento.target
            if (!(elemento instanceof HTMLElement) || !elemento.classList.contains('panel-cuerpo')) {
                return
            }
            const arriba = elemento.scrollTop
            const anterior = ultimo.get(elemento) ?? 0
            ultimo.set(elemento, arriba)
            if (arriba <= CERCA_DE_ARRIBA) {
                compacta.value = false
                return
            }
            const direccion = Math.sign(arriba - anterior)
            if (direccion === 0) {
                return
            }
            // Se cuenta desde donde cambió de sentido: 48 px bajando compactan, 12 px subiendo expanden.
            if (direccion !== sentido.get(elemento)) {
                sentido.set(elemento, direccion)
                ancla.set(elemento, anterior)
            }
            const recorrido = arriba - (ancla.get(elemento) ?? anterior)
            if (recorrido >= BAJAR_PARA_COMPACTAR) {
                compacta.value = true
            }
            else if (recorrido <= -SUBIR_PARA_EXPANDIR) {
                compacta.value = false
            }
        }

        onMounted(() => document.addEventListener('scroll', alDesplazar, { capture: true, passive: true }))
        onBeforeUnmount(() => document.removeEventListener('scroll', alDesplazar, { capture: true }))

        const route = useRoute()
        watch(() => route.path, () => {
            compacta.value = false
        })
    }

    return { compacta, instalar }
}
