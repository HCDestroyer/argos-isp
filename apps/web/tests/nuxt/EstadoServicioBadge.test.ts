import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import EstadoServicioBadge from '~/components/EstadoServicioBadge.vue'

describe('EstadoServicioBadge', () => {
    it.each([
        // Paleta viva (auditoría visual del 30 nov 2026): texto 700 del token de su estado.
        ['activo', 'Activo', 'success', 'text-(--ax-success-texto)'],
        ['limitado', 'Limitado', 'warning', 'text-(--ax-warning-texto)'],
        ['suspendido', 'Suspendido', 'error', 'text-(--ax-error-texto)'],
        ['retirado', 'Retirado', 'neutral', 'text-(--ax-neutral-texto)'],
    ] as const)('%s se muestra como %s en color %s', async (estado, etiqueta, color, clase) => {
        const wrapper = await mountSuspended(EstadoServicioBadge, { props: { estado } })
        expect(wrapper.text()).toContain(etiqueta)
        expect(ESTADOS_SERVICIO[estado].color).toBe(color)
        expect(wrapper.classes()).toContain(clase)
    })
})
