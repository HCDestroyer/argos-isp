import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import UApp from '@nuxt/ui/components/App.vue'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import PaginaRouters from '~/pages/routers/index.vue'
import PaginaConectados from '~/pages/red/conectados.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Rendimiento de Red (A2, PR #536): la lista de routers lee conectados e IPs de todos en una sola
 * llamada (`GET /routers/estado-red`) y «Conectados» toma cliente, plan y estado de la sesión, sin un
 * `GET /servicios/:id` por fila.
 */
function enApp(componente: Component) {
    return defineComponent({ render: () => h(UApp, null, { default: () => h(componente) }) })
}

const montadas: { unmount: () => void }[] = []
const pedidas = () => registroFixtures.filter(r => r.startsWith('GET ')).map(r => r.slice(4))

beforeEach(async () => {
    reiniciarFixtures()
    sesionFixture('fixture-admin')
    useUsuarioActual().value = meAdmin
    await flushPromises()
    useEmpresaActiva().eleccion.value = 1
    registroFixtures.length = 0
})

afterEach(() => {
    sesionFixture(null)
    useUsuarioActual().value = null
    useEmpresaActiva().eleccion.value = null
    for (const vista of montadas.splice(0)) {
        vista.unmount()
    }
    document.body.innerHTML = ''
})

async function montar(componente: Component, route: string) {
    const vista = await mountSuspended(enApp(componente), { route, attachTo: document.body })
    montadas.push(vista)
    await flushPromises()
}

describe('rendimiento de Red', () => {
    it('routers: una sola lectura de estado-red, sin resumen-sesiones ni direccionamiento por router', async () => {
        await montar(PaginaRouters, '/routers')
        await esperar(() => expect(pedidas().filter(p => p === '/api/v1/routers/estado-red').length).toBeGreaterThan(0))
        await flushPromises()
        expect(pedidas().filter(p => p.endsWith('/resumen-sesiones'))).toEqual([])
        expect(pedidas().filter(p => p.endsWith('/direccionamiento'))).toEqual([])
    })

    it('conectados: el nombre del cliente viene en la sesión, sin GET /servicios/:id', async () => {
        await montar(PaginaConectados, '/red/conectados')
        await esperar(() => expect(pedidas()).toContain('/api/v1/sesiones'))
        await flushPromises()
        expect(pedidas().filter(p => /^\/api\/v1\/servicios\/\d+$/.test(p))).toEqual([])
        await esperar(() => expect(document.body.textContent).not.toMatch(/Servicio \d+/))
    })
})
