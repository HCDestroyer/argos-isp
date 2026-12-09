import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture, simularFalla } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import RedIpv4Mapa from '~/components/RedIpv4Mapa.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Mapa IP por IP de una red (`GET /redes-ipv4/:id/mapa`, tablero RedIps): el fixture usa las mismas
 * definiciones que la API (asignada, gateway, libre, reservada) y la pantalla dibuja una celda por
 * dirección, el detalle de la tocada y, si la lectura falla, el error con «Reintentar» sin celdas.
 */

describe('mapa de una red IPv4', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
    })

    it('el fixture pagina por cursor y cuadra con la ocupación de la red', async () => {
        const red = bd.redesIpv4[0]!
        const detalle = await useRedesIpv4().ver(red.id)
        const filas: CeldaMapaIpv4[] = []
        let cursor: string | undefined
        do {
            const pagina = await useRedesIpv4().mapa(red.id, { limit: 100, cursor })
            expect(pagina.ok).toBe(true)
            if (!pagina.ok) {
                return
            }
            filas.push(...pagina.data.data)
            cursor = pagina.data.nextCursor ?? undefined
        } while (cursor)
        expect(new Set(filas.map(f => f.ip)).size).toBe(filas.length)
        expect(detalle.ok && filas.filter(f => f.estado === 'asignada').length).toBe(detalle.ok ? detalle.data.ocupacion.asignadas : -1)
        expect(detalle.ok && filas.filter(f => f.estado === 'libre').length).toBe(detalle.ok ? detalle.data.ocupacion.libres : -1)
        expect(filas.filter(f => f.estado === 'gateway').map(f => f.ip)).toEqual([detalle.ok ? detalle.data.gateway_efectivo : ''])
    })

    it('dibuja una celda por dirección, con su estado, y el detalle de la asignada', async () => {
        const red = bd.redesIpv4[0]!
        const wrapper = await mountSuspended(RedIpv4Mapa, { props: { red } })
        const raiz = () => wrapper.element as HTMLElement
        await esperar(() => expect(raiz().querySelector('[data-prueba="mapa-celdas"]')).not.toBeNull())
        const celdas = [...raiz().querySelectorAll<HTMLElement>('[data-prueba="mapa-celdas"] [data-estado]')]
        expect(celdas.length).toBe(254)
        expect(celdas.filter(c => c.dataset.estado === 'gateway')).toHaveLength(1)
        const asignada = celdas.find(c => c.dataset.estado === 'asignada')
        expect(asignada).toBeDefined()
        asignada!.click()
        await esperar(() => expect(raiz().querySelector('[data-prueba="mapa-detalle"]')).not.toBeNull())
        expect(raiz().querySelector('[data-prueba="mapa-detalle"]')!.textContent).toContain('asignada desde')
    })

    it('si la lectura falla muestra el error con «Reintentar» y ninguna celda', async () => {
        simularFalla('GET /api/v1/redes-ipv4/:id/mapa', 500)
        const red = bd.redesIpv4[0]!
        const wrapper = await mountSuspended(RedIpv4Mapa, { props: { red } })
        await esperar(() => expect(wrapper.text()).toContain('Reintentar'))
        expect(wrapper.find('[data-prueba="mapa-celdas"]').exists()).toBe(false)
    })
})
