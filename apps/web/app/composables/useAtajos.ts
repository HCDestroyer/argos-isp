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

/** Teclas de la tecla física que mira `numeroAccesoNumpad` (`KeyboardEvent` o lo necesario de él). */
type TeclaPulsada = Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>

/**
 * Número del acceso rápido de Alt + teclado numérico (Numpad1…Numpad9), o `null` si la tecla no es
 * ese atajo (falla del 16 dic 2026: «los accesos rápidos solo reaccionan con los números del teclado
 * alfanumérico y no con el numérico»).
 *
 * `defineShortcuts` de Nuxt UI convierte `alt_1` en la tecla física `Digit1` y no acepta `Numpad1`;
 * por eso el teclado numérico se lee aparte. Va por `code`, no por `key`: con Bloq Num apagado la
 * tecla dice «End», «ArrowDown»… y el `code` sigue siendo `Numpad1`. Solo Alt (⌥ en Mac): con Ctrl,
 * ⌘ o Mayús es otra combinación.
 */
export function numeroAccesoNumpad(tecla: TeclaPulsada): number | null {
    if (!tecla.altKey || tecla.ctrlKey || tecla.metaKey || tecla.shiftKey) {
        return null
    }
    const coincidencia = /^Numpad([1-9])$/.exec(tecla.code)
    if (!coincidencia) {
        return null
    }
    const numero = Number(coincidencia[1])
    return numero <= ACCESOS_CON_ATAJO ? numero : null
}
