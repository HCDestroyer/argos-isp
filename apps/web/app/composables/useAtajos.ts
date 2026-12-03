/**
 * Atajos de teclado del panel: un solo lugar para saber en qué sistema estamos y cómo se escribe
 * cada atajo en pantalla (falla del 3 dic 2026, «las combinaciones de teclas no hacen nada»).
 *
 * Nuxt UI registra el buscador con `meta_k`, que en Mac es ⌘K y en Windows y Linux es Ctrl+K. El
 * panel escribía «Ctrl K» y «Alt» fijos: en una Mac, Ctrl+K no hacía nada. Ahora el layout acepta
 * las dos combinaciones en Mac (`useAtajosPanel`) y los textos salen de aquí, con la tecla del
 * sistema (⌘ y ⌥ en Mac).
 *
 * `esMac` se calcula al montar (en el servidor no hay `navigator`): el primer pintado dice «Ctrl» y
 * en una Mac cambia a «⌘» sin desajustar la hidratación.
 */
const PATRON_MAC = /Macintosh;|Mac OS X|iPhone|iPad/

export function useAtajos() {
    const esMac = useState('atajos-es-mac', () => false)

    onMounted(() => {
        esMac.value = PATRON_MAC.test(navigator.userAgent)
    })

    /** Tecla del buscador: «⌘» en Mac, «Ctrl» en Windows y Linux. */
    const teclaBuscar = computed(() => (esMac.value ? '⌘' : 'Ctrl'))
    /** Tecla de los accesos rápidos: «⌥» (Opción) en Mac, «Alt» en los demás. */
    const teclaAcceso = computed(() => (esMac.value ? '⌥' : 'Alt'))

    /** «Buscar sección (Ctrl+K)» o «(⌘K)», para `aria-label` y `title`. */
    const textoBuscar = computed(() => (esMac.value ? '⌘K' : 'Ctrl+K'))

    /** «Alt+2» o «⌥2»: el atajo del acceso rápido número `n` (1 a 9). */
    function textoAcceso(numero: number): string {
        return esMac.value ? `⌥${numero}` : `Alt+${numero}`
    }

    return { esMac, teclaBuscar, teclaAcceso, textoBuscar, textoAcceso }
}

/** Accesos rápidos con atajo: los 9 primeros (Alt+1 … Alt+9). */
export const ACCESOS_CON_ATAJO = 9
