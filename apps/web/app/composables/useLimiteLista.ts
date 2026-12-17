/**
 * Filas por página de una lista («Ver 25 / 50 / 100», decisión del PM del 16 dic, patrón
 * `Aud1216Listas`): 50 de fábrica, recordado por usuario y por lista en `localStorage`. Sin
 * almacenamiento (ventana privada, datos bloqueados) arranca en 50 y la elección dura la visita.
 */
export const LIMITES_LISTA = [25, 50, 100] as const

export type LimiteLista = typeof LIMITES_LISTA[number]

export const LIMITE_LISTA_DEFECTO: LimiteLista = 50

const PREFIJO = 'argos_lista_limite:'

export function claveLimiteLista(usuarioId: number | string, lista: string): string {
    return `${PREFIJO}${usuarioId}:${lista}`
}

export function esLimiteLista(valor: unknown): valor is LimiteLista {
    return LIMITES_LISTA.some(limite => limite === valor)
}

export function leerLimiteLista(usuarioId: number | string | null | undefined, lista: string): LimiteLista {
    if (usuarioId === null || usuarioId === undefined) {
        return LIMITE_LISTA_DEFECTO
    }
    try {
        const guardado = Number(window.localStorage.getItem(claveLimiteLista(usuarioId, lista)))
        return esLimiteLista(guardado) ? guardado : LIMITE_LISTA_DEFECTO
    }
    catch {
        return LIMITE_LISTA_DEFECTO
    }
}

export function guardarLimiteLista(usuarioId: number | string | null | undefined, lista: string, limite: LimiteLista): void {
    if (usuarioId === null || usuarioId === undefined) {
        return
    }
    try {
        window.localStorage.setItem(claveLimiteLista(usuarioId, lista), String(limite))
    }
    catch {
        // Sin almacenamiento: la elección vale solo para esta visita.
    }
}

/**
 * ```ts
 * const limite = useLimiteLista('clientes')
 * const lista = usePaginacionCursor(cursor => useClientes().listar({ limit: limite.value }, cursor))
 * watch(limite, () => lista.recargar())
 * ```
 */
export function useLimiteLista(lista: string) {
    const { usuario } = useAuth()
    const limite = ref<LimiteLista>(leerLimiteLista(usuario.value?.id, lista))

    // Otro usuario en el mismo navegador: su propia elección.
    watch(() => usuario.value?.id, (id) => {
        limite.value = leerLimiteLista(id, lista)
    })
    watch(limite, valor => guardarLimiteLista(usuario.value?.id, lista, valor))

    return limite
}
