import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { defineComponent, h, type Component } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { meLectura } from '~~/fixtures/auth/roles'
import { bd } from '~~/fixtures/bd'
import ClienteServicios from '~/components/ClienteServicios.vue'
import ServicioAltaFormulario from '~/components/ServicioAltaFormulario.vue'
import { UApp } from '#components'
import { esperar } from '../ayudas/esperar'

/**
 * Servicios del cliente (tableros `ServCliente*` y `ServAlta*`, aprobados el 17 dic 2026): la
 * pestaña con «Agregar servicio» siempre visible, tipo, plan y precio, adicionales y sus estados;
 * y el alta que empieza por el tipo y filtra los planes.
 */
function enApp(componente: Component, props: Record<string, unknown> = {}) {
    return defineComponent({ setup: () => () => h(UApp, null, { default: () => h(componente, props) }) })
}

function elegir(raiz: ParentNode, contenedor: string, valor: string | number) {
    const opcion = raiz.querySelector<HTMLElement>(`${contenedor} [role="radio"][value="${valor}"], ${contenedor} button[value="${valor}"]`)
    expect(opcion, `${contenedor} = ${valor}`).not.toBeNull()
    opcion!.click()
}

async function como(usuario: typeof meAdmin) {
    sesionFixture('fixture-admin')
    useUsuarioActual().value = usuario
    await flushPromises()
}

describe('servicios del cliente (17 dic)', () => {
    beforeEach(async () => {
        reiniciarFixtures()
        await como(meAdmin)
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
        localStorage.clear()
    })

    it('resume los estados en el orden del ciclo y nombra el tipo de cada plan', () => {
        expect(resumenEstados([{ estado: 'activo' }, { estado: 'suspendido' }, { estado: 'activo' }, { estado: 'activo' }])).toBe('3 activos, 1 suspendido')
        expect(resumenEstados([{ estado: 'pendiente_instalacion' }])).toBe('1 pendiente de instalar')
        expect(textoComponentes({ tipo_servicio: 'mixto', componentes: ['internet', 'cable'] })).toBe('Internet + Cable')
        expect(textoComponentes({ tipo_servicio: 'internet', componentes: ['internet'] })).toBe('')
        expect(usaRouter('cable', ['cable'])).toBe(false)
        expect(usaRouter('mixto', ['internet', 'cable'])).toBe(true)
        expect(tipoServicioDe({})).toBe('internet')
    })

    it('la fila muestra tipo, plan con precio al mes, hasta 3 adicionales con «+ Adicional», estado y el menú', async () => {
        const servicio = bd.servicios[0]!
        const servicios = bd.servicios.filter(s => s.cliente_id === servicio.cliente_id)
        const wrapper = await mountSuspended(enApp(ClienteServicios, { servicios: structuredClone(servicios) }))
        const raiz = wrapper.element.parentElement ?? wrapper.element
        expect(raiz.querySelector('[data-prueba="agregar-servicio"]')?.textContent).toContain('Agregar servicio')
        expect(raiz.querySelector('[data-prueba="servicios-resumen"]')?.textContent).toContain(`${servicios.length} · ${resumenEstados(servicios)}`)
        expect(raiz.querySelector(`[data-prueba="servicio-fila-${servicio.id}"]`)).not.toBeNull()
        expect(raiz.querySelector('[data-tipo-servicio="internet"]')?.textContent).toContain('Internet')
        expect(raiz.textContent).toContain(`${formatearQuetzales(servicio.precio_mensual)} al mes`)
        // El servicio 1 tiene tres adicionales activos (incluido, cobrado y cortesía) y uno de baja.
        const adicionales = await esperar(() => {
            const celda = raiz.querySelector(`[data-prueba="adicionales-servicio-${servicio.id}"]`)
            expect(celda?.querySelectorAll('[data-prueba^="adicional-"]')).toHaveLength(3)
            return celda!
        })
        expect(adicionales.textContent).toContain('cobrado Q 35.00')
        expect(adicionales.textContent).toContain('incluido en el plan')
        expect(adicionales.textContent).toContain('cortesía')
        expect(adicionales.querySelector(`[data-prueba="agregar-adicional-${servicio.id}"]`)).not.toBeNull()
        expect(raiz.querySelector('[data-prueba="servicios-solo-lectura"]')).toBeNull()
        expect(raiz.querySelector(`[data-prueba="menu-servicio-${servicio.id}"]`)?.getAttribute('aria-label')).toBe('Más acciones del servicio')
    })

    it('sin servicios muestra el vacío con el botón, también con varias empresas', async () => {
        expect(useEmpresaActiva().conSelector.value).toBe(true)
        const wrapper = await mountSuspended(enApp(ClienteServicios, { servicios: [] }))
        const raiz = wrapper.element.parentElement ?? wrapper.element
        const vacio = raiz.querySelector('[data-prueba="servicios-vacio"]')
        expect(vacio?.textContent).toContain('Este cliente no tiene servicios')
        expect(vacio?.textContent).toContain('Agrega internet, cable, IPTV o un paquete mixto.')
        expect(vacio?.textContent).toContain('Agregar servicio')
        expect(raiz.querySelector('[data-prueba="agregar-servicio"]')).not.toBeNull()
    })

    it('con error dice que no se leyeron, ofrece Reintentar y no muestra ningún estado ni precio', async () => {
        const problema = { type: 'about:blank', title: 'Error', status: 500, detail: 'Falló' }
        const wrapper = await mountSuspended(enApp(ClienteServicios, { servicios: null, problema }))
        const raiz = wrapper.element.parentElement ?? wrapper.element
        const error = raiz.querySelector('[data-prueba="servicios-error"]')
        expect(error?.textContent).toContain('No se pudieron leer los servicios.')
        expect(error?.textContent).toContain('Reintentar')
        expect(raiz.querySelector('[data-prueba="servicios-resumen"]')).toBeNull()
        expect(raiz.textContent).not.toContain('Q ')
        expect(raiz.querySelector('[data-prueba="agregar-servicio"]')).not.toBeNull()
    })

    it('solo lectura: sin el botón ni «+ Adicional», con el permiso que falta', async () => {
        await como(meLectura)
        const servicio = bd.servicios[0]!
        const wrapper = await mountSuspended(enApp(ClienteServicios, { servicios: [structuredClone(servicio)] }))
        const raiz = wrapper.element.parentElement ?? wrapper.element
        expect(raiz.querySelector('[data-prueba="agregar-servicio"]')).toBeNull()
        expect(raiz.querySelector('[data-prueba="servicios-solo-lectura"]')?.textContent).toContain('«Crear servicios»')
        expect(raiz.querySelector(`[data-prueba="agregar-adicional-${servicio.id}"]`)).toBeNull()
    })
})

describe('alta de servicio por tipo (17 dic)', () => {
    beforeEach(async () => {
        reiniciarFixtures()
        await como(meAdmin)
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
        localStorage.clear()
    })

    async function montarAlta() {
        const wrapper = await mountSuspended(enApp(ServicioAltaFormulario, { cliente: structuredClone(bd.clientes[0]!), compacto: true }))
        return wrapper.element.parentElement ?? wrapper.element
    }

    it('sin tipo el plan está apagado; al elegirlo solo salen los planes de ese tipo', async () => {
        const raiz = await montarAlta()
        expect(raiz.querySelector('[data-prueba="plan-sin-tipo"]')?.textContent).toContain('Elige primero el tipo: los planes se filtran por él.')
        expect(raiz.querySelector('[data-prueba="selector-router-menu"]')).toBeNull()
        await esperar(() => elegir(raiz, '[data-prueba="alta-tipo-servicio"]', 'cable'))
        const planes = await esperar(() => {
            const lista = raiz.querySelector('[data-prueba="alta-planes"]')
            expect(lista?.querySelectorAll('[role="radio"]').length).toBe(2)
            return lista!
        })
        expect(planes.textContent).toContain('Cable 90 canales')
        expect(planes.textContent).not.toContain('Hogar 10 Mbps')
        expect(raiz.textContent).toContain('2 planes de Cable')
    })

    it('cable no pide router ni IP y avisa que la API aún pide el router', async () => {
        const raiz = await montarAlta()
        await esperar(() => elegir(raiz, '[data-prueba="alta-tipo-servicio"]', 'cable'))
        await esperar(() => elegir(raiz, '[data-prueba="alta-planes"]', 6))
        const cable = await esperar(() => {
            const seccion = raiz.querySelector('[data-prueba="alta-cable"]')
            expect(seccion).not.toBeNull()
            return seccion!
        })
        expect(cable.textContent).toContain('Sin router ni IP: la señal de cable llega por la fibra.')
        expect(cable.querySelector('[data-prueba="cable-sin-api"]')).not.toBeNull()
        expect(raiz.querySelector('[data-prueba="alta-puntos"]')).not.toBeNull()
        expect(raiz.querySelector('[data-prueba="selector-router-menu"]')).toBeNull()
        expect(raiz.querySelector('[data-prueba="alta-linea-resumen"]')?.textContent).toBe('Cable · Cable 90 canales · Q 120.00 al mes')
    })

    it('mixto muestra lo que incluye el paquete y el precio de cada parte', async () => {
        const raiz = await montarAlta()
        await esperar(() => elegir(raiz, '[data-prueba="alta-tipo-servicio"]', 'mixto'))
        const planes = await esperar(() => {
            const lista = raiz.querySelector('[data-prueba="alta-planes"]')
            expect(lista?.textContent).toContain('Triple 50')
            return lista!
        })
        expect(planes.textContent).toContain('Internet Q 225.00 · Cable Q 80.00 · IPTV Q 75.00')
        expect(raiz.textContent).toContain('2 planes de paquete')
        elegir(raiz, '[data-prueba="alta-planes"]', 9)
        const paquete = await esperar(() => {
            const seccion = raiz.querySelector('[data-prueba="alta-paquete"]')
            expect(seccion).not.toBeNull()
            return seccion!
        })
        expect(paquete.querySelectorAll('[data-tipo-servicio]')).toHaveLength(3)
        expect(paquete.textContent).toContain('Un solo servicio y una sola factura.')
        // Mixto con internet sí pide router; con cable, los televisores.
        await esperar(() => expect(raiz.querySelector('[data-prueba="selector-router-menu"]')).not.toBeNull())
        expect(raiz.querySelector('[data-prueba="alta-puntos"]')).not.toBeNull()
    })
})
