import type { Problem } from '@argosisp/contracts'

/**
 * Lo que un tablero aprobado ya pide y la API todavía no da (marcas «◆» de los tableros): el
 * composable responde igual que la API con una ruta sin implementar (501 `no_implementado`), así la
 * pantalla muestra el error con «Reintentar» y nunca datos inventados (CLAUDE.md §12). El pedido a su
 * dueño está en `.claude/integration/a4.md`; cuando la ruta exista en `packages/contracts`, el
 * composable llama a la API y esta función deja de usarse ahí.
 */
export function problemaApiPendiente(que: string): Problem {
    return {
        type: 'urn:argosisp:problema:no_implementado',
        title: 'Todavía no disponible',
        status: 501,
        detail: `${que} todavía no está disponible en este servidor.`,
    }
}

export function apiPendiente<T>(que: string): Promise<Resultado<T>> {
    return Promise.resolve({ ok: false, problema: problemaApiPendiente(que) })
}
