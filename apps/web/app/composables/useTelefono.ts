/**
 * `true` bajo 1024 px (el panel en el teléfono): las pantallas de contabilidad B5–B10 muestran su
 * versión de teléfono (tableros `*Movil`). Escucha el cambio de ancho; sin `window` (pruebas), escritorio.
 */
export function useTelefono(): Ref<boolean> {
    const telefono = ref(false)
    let consulta: MediaQueryList | null = null
    const medir = () => {
        telefono.value = !(consulta?.matches ?? true)
    }
    onMounted(() => {
        if (typeof window === 'undefined' || !window.matchMedia) {
            return
        }
        consulta = window.matchMedia('(min-width: 1024px)')
        medir()
        consulta.addEventListener('change', medir)
    })
    onBeforeUnmount(() => consulta?.removeEventListener('change', medir))
    return telefono
}
