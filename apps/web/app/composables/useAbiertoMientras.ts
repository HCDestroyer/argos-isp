import type { Ref, ShallowRef } from 'vue'

/**
 * `v-model:open` de una ventana que se abre mientras haya algo elegido (la fila a anular): abierta
 * con `fuente` no nula; al cerrarla, `fuente` vuelve a `null`.
 */
export function abiertoMientras<T>(fuente: Ref<T | null> | ShallowRef<T | null>) {
    return computed({
        get: () => fuente.value !== null,
        set: (valor: boolean) => {
            if (!valor) {
                fuente.value = null
            }
        },
    })
}
