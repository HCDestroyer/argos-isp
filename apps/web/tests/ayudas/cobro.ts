import type { VueWrapper } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { expect } from 'vitest'
import { esperar } from './esperar'

/**
 * `UTooltip` sin `TooltipProvider`: la página de cobro se monta sola (sin `UApp`), así que el globo
 * del indicador de caja se reemplaza por su contenido.
 */
export const sinGlobos = {
    global: {
        stubs: {
            UTooltip: defineComponent({ setup: (_props, { slots }) => () => slots.default?.() }),
        },
    },
}

/**
 * Envía el formulario de cobro y confirma en la ventana (teleportada al `body`). Con efectivo,
 * `recibido` es obligatorio: se escribe antes de enviar.
 */
export async function cobrarYConfirmar(vista: VueWrapper, recibido?: string): Promise<void> {
    if (recibido !== undefined) {
        const estado = (vista.vm as unknown as { $: { setupState: { recibido: string } } }).$.setupState
        estado.recibido = recibido
    }
    await vista.get('form').trigger('submit')
    await esperar(() => expect(document.body.querySelector('[data-prueba="confirmar-cobro"]')).not.toBeNull())
    ;(document.body.querySelector('[data-prueba="confirmar-cobro"]') as HTMLElement).click()
}
