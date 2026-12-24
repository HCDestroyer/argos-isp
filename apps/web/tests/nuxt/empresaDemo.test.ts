import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import UApp from '@nuxt/ui/components/App.vue'
import { agregarEmpresaDemoFixture, reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin, meCajero } from '~~/fixtures/auth/sesiones'
import { empresaDemo, resumenEmpresa } from '~~/fixtures/empresas/datos'
import CuentaDrawer from '~/components/CuentaDrawer.vue'
import PaginaEmpresas from '~/pages/configuracion/empresas/index.vue'
import PaginaResumen from '~/pages/configuracion/empresas/resumen.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Etiqueta «Demo» de la empresa de demostración (`EmpresaGrupo.es_demo`, PR #493 de A6): en la
 * lista de empresas (pastillas y selector del resumen), en su ficha y en el selector de la empresa
 * activa. La marca es de solo lectura y sale de `GET /me` (`EmpresaResumen.es_demo`); las pantallas
 * de Empresas suman la de `GET /empresas`.
 */
const meConDemo = { ...meAdmin, empresas: [...meAdmin.empresas, resumenEmpresa(empresaDemo)] }
const montadas: { unmount: () => void }[] = []

function etiquetas(raiz: ParentNode = document.body): HTMLElement[] {
    return [...raiz.querySelectorAll<HTMLElement>('[data-prueba="empresa-demo"]')]
}

beforeEach(() => {
    reiniciarFixtures()
    agregarEmpresaDemoFixture()
    sesionFixture('fixture-admin')
    useUsuarioActual().value = meConDemo
    useEmpresaActiva().inicializar()
    useEmpresasDemo().ids.value = []
})

afterEach(() => {
    useMenuCuenta().abierto.value = false
    sesionFixture(null)
    useUsuarioActual().value = null
    useEmpresasDemo().ids.value = []
    localStorage.clear()
    for (const vista of montadas.splice(0)) {
        vista.unmount()
    }
    document.body.innerHTML = ''
})

describe('empresa demo', () => {
    it('la marca sale de GET /me, solo para las que la API marca, también sin empresas.ver', async () => {
        const { esDemo, registrar } = useEmpresasDemo()
        expect(esDemo(empresaDemo.id)).toBe(true)
        expect(esDemo(1)).toBe(false)
        expect(esDemo(2)).toBe(false)
        expect(esDemo(null)).toBe(false)

        // Lo de /me manda: una lista de Empresas no le cambia la marca a una empresa de /me.
        registrar([{ id: empresaDemo.id, es_demo: false }])
        expect(esDemo(empresaDemo.id)).toBe(true)

        // Una empresa fuera de /me (inactiva, solo en GET /empresas) toma la marca de la lista.
        registrar([{ id: 99, es_demo: true }])
        expect(esDemo(99)).toBe(true)
        registrar([{ id: 99, es_demo: false }])
        expect(esDemo(99)).toBe(false)

        // El cajero no tiene `empresas.ver` y sin embargo ve la marca: viene en su /me.
        sesionFixture('fixture-cajero')
        useUsuarioActual().value = { ...meCajero, empresas: [...meCajero.empresas, resumenEmpresa(empresaDemo)] }
        expect(esDemo(empresaDemo.id)).toBe(true)
        expect(esDemo(1)).toBe(false)
    })

    it('el fixture de /me trae la demo a quien tiene alcance global, como la API', async () => {
        const me = await useApi().GET('/api/v1/me')
        expect(me.data?.empresas.map(e => e.id)).toEqual([1, 2, empresaDemo.id])
        expect(me.data?.empresas.map(e => e.es_demo)).toEqual([false, false, true])
        const lista = await useEmpresas().listar()
        expect(lista.ok && lista.data.find(e => e.id === empresaDemo.id)?.es_demo).toBe(true)
        expect(lista.ok && lista.data.filter(e => e.es_demo)).toHaveLength(1)
    })

    it('ficha y pastillas: «Demo» solo en la empresa demo', async () => {
        useEmpresaActiva().elegir(empresaDemo.id)
        const vista = await mountSuspended(PaginaEmpresas, { route: '/configuracion/empresas' })
        montadas.push(vista)
        await esperar(() => expect(vista.find('[data-prueba="empresa-datos"]').exists()).toBe(true))
        const pastillas = vista.find('[data-prueba="pastillas-empresa"]')
        await esperar(() => expect(etiquetas(pastillas.element)).toHaveLength(1))
        expect(pastillas.find(`[data-empresa="${empresaDemo.id}"] [data-prueba="empresa-demo"]`).exists()).toBe(true)
        expect(pastillas.find('[data-empresa="1"] [data-prueba="empresa-demo"]').exists()).toBe(false)
        const ficha = vista.find('[data-prueba="empresa-datos"]')
        expect(ficha.find('[data-prueba="empresa-demo"]').text()).toBe('Demo')
        expect(ficha.find('[data-prueba="empresa-demo"]').attributes('title')).toContain('nada de ella sale')

        // Otra empresa: la ficha no lleva la etiqueta (la pastilla de la demo, sí).
        useEmpresaActiva().elegir(1)
        await flushPromises()
        await esperar(() => expect(vista.find('[data-prueba="empresa-datos"] [data-prueba="empresa-demo"]').exists()).toBe(false))
        expect(etiquetas(vista.find('[data-prueba="pastillas-empresa"]').element)).toHaveLength(1)
    })

    it('resumen de la empresa: «Demo» junto al nombre', async () => {
        const vista = await mountSuspended(PaginaResumen, { route: `/configuracion/empresas/resumen?empresa=${empresaDemo.id}` })
        montadas.push(vista)
        await esperar(() => expect(vista.find('[data-prueba="empresa-resumen"]').text()).toContain('Conecta Altiplano · Demo'))
        await esperar(() => expect(vista.find('[data-prueba="empresa-resumen"] [data-prueba="empresa-demo"]').exists()).toBe(true))
    })

    it('selector de la empresa activa (teléfono): «Demo» en la opción de la demo', async () => {
        const App = defineComponent({ render: () => h(UApp, null, { default: () => h(CuentaDrawer) }) })
        const vista = await mountSuspended(App, { route: '/', attachTo: document.body })
        montadas.push(vista)
        useMenuCuenta().abierto.value = true
        await flushPromises()
        await esperar(() => expect(document.body.querySelector('[data-prueba="cuenta-empresas"]')).not.toBeNull())
        const opciones = [...document.body.querySelectorAll<HTMLElement>('[data-prueba="cuenta-empresas"] [data-slot="item"]')]
        const conEtiqueta = opciones.filter(opcion => opcion.querySelector('[data-prueba="empresa-demo"]'))
        expect(conEtiqueta).toHaveLength(1)
        expect(conEtiqueta[0]?.textContent).toContain('Conecta Altiplano · Demo')
    })
})
