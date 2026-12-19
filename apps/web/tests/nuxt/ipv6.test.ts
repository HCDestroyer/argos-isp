import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import RouterIpv6Seccion from '~/components/RouterIpv6Seccion.vue'
import RouterRedIps from '~/components/RouterRedIps.vue'
import { esperar } from '../ayudas/esperar'

/** Aritmética de prefijos del direccionamiento del router (`utils/ipv6.ts`). */
describe('prefijos IPv6', () => {
    it('lee y abrevia direcciones como RFC 5952', () => {
        expect(textoIpv6(numeroIpv6('2001:0db8:0000:0000:0000:0000:0000:0001')!)).toBe('2001:db8::1')
        expect(textoIpv6(numeroIpv6('2001:db8:100::')!)).toBe('2001:db8:100::')
        expect(textoIpv6(numeroIpv6('2001:db8:0:1:0:0:0:1')!)).toBe('2001:db8:0:1::1')
        expect(numeroIpv6('2001:db8:::1')).toBeNull()
        expect(numeroIpv6('nada')).toBeNull()
        expect(prefijoV6('2001:db8:100:8000::5/44')).toEqual({ red: numeroIpv6('2001:db8:100::'), largo: 44 })
    })

    it('cuenta cuántos clientes caben y qué recibe cada uno', () => {
        expect(cuantosCaben(44, 56)).toBe(4096n)
        expect(cuantosCaben(44, 64)).toBe(1_048_576n)
        expect(cuantosCaben(56, 48)).toBe(0n)
        const resumen = resumenIpv6([
            { prefijo: '2001:db8:100::/44', tipo: 'delegacion', tamano_entrega: 56 },
            { prefijo: '2001:db8:1f0::/44', tipo: 'enlace', tamano_entrega: 64 },
        ])
        expect(resumen.clientes).toBe(4096n)
        expect(resumen.tamanoDelegado).toBe(56)
        expect(resumen.ejemplos).toEqual([
            { enlace: '2001:db8:1f0::/64', delegado: '2001:db8:100::/56' },
            { enlace: '2001:db8:1f0:1::/64', delegado: '2001:db8:100:100::/56' },
        ])
        expect(cantidadPrefijos(resumen.enlaces)).toBe('1,048,576')
        // Sin pool de delegación nadie recibe IPv6 completa.
        expect(resumenIpv6([{ prefijo: '2001:db8:1f0::/44', tipo: 'enlace', tamano_entrega: 64 }])).toMatchObject({ clientes: 0n, faltaDelegacion: true })
    })

    it('sugiere un pool libre dentro del bloque sin pisar los que hay', () => {
        expect(sugerirPool('2001:db8:100::/40', [], 'delegacion', 56)).toBe('2001:db8:100::/41')
        expect(sugerirPool('2001:db8:100::/40', [], 'enlace', 64)).toBe('2001:db8:1f0::/44')
        expect(sugerirPool('2001:db8:100::/40', ['2001:db8:100::/41'], 'delegacion', 56)).toBe('2001:db8:180::/41')
        expect(sugerirPool('2001:db8:100::/56', ['2001:db8:100::/56'], 'delegacion', 56)).toBeNull()
        expect(seSolapan(prefijoV6('2001:db8:100::/40')!, prefijoV6('2001:db8:1f0::/44')!)).toBe(true)
        expect(contiene(prefijoV6('2001:db8:100::/40')!, prefijoV6('2001:db8:200::/44')!)).toBe(false)
    })

    it('IPv4 utilizables de una red', () => {
        expect(capacidadIpv4('100.64.10.0/24', true)).toBe(253)
        expect(capacidadIpv4('100.64.10.0/24', false)).toBe(254)
        expect(capacidadIpv4('203.0.113.8/30', true)).toBe(1)
        expect(capacidadIpv4('203.0.113.8/32', false)).toBe(1)
    })
})

describe('direccionamiento del router explicado', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
    })

    it('Red e IPs: resumen, lista con uso legible y el bloque IPv6 a escala con lo que entrega cada pool', async () => {
        const router = structuredClone(bd.routers.find(r => r.id === 1)!)
        const vista = await mountSuspended(RouterRedIps, { props: { router } })
        await esperar(() => expect(vista.find('[data-prueba="resumen-red"]').exists()).toBe(true))
        // Red 1: 254 hosts, el gateway reservado; los servicios del RB-Centro tienen IP en ella.
        const fila = vista.get('[data-red="1"]').element.closest('tr')!
        expect(fila.textContent).toContain('Con espacio')
        expect(fila.textContent).toMatch(/\d+ de 253 · \d+ libres/)
        expect(vista.get('[data-prueba="resumen-red"]').text()).toContain('Redes llenas')

        // Sección IPv6: el bloque de Tigo Business partido en enlace y delegación.
        const leido = await useRouters().direccionamiento(1)
        expect(leido.ok).toBe(true)
        const bloques = leido.ok ? leido.data.bloques_ipv6 : []
        const v6 = await mountSuspended(RouterIpv6Seccion, { props: { bloques, planesIpv6: 3, planesPendientes: 0 } })
        expect(v6.get('[data-prueba="clientes-bloque-1"]').text()).toContain('De Tigo Business')
        expect(v6.get('[data-prueba="clientes-bloque-1"]').text()).toContain('caben 32,768 clientes')
        expect(v6.get('[data-prueba="ocupacion-pool-1"]').text()).toContain('de 1,048,576')
        expect(v6.get('[data-prueba="entrega-pool-2"]').text()).toContain('un /56 por cliente · 256 redes en su casa')
        expect(v6.findAll('[data-prueba="barra-bloque-1"] span')).toHaveLength(2)
        expect(v6.text()).toContain('Listo para 3 planes')
    })

    it('«No usar IPv6 en este router» apaga el aviso agrupado y la cifra dice «No se usa»', async () => {
        const router = structuredClone(bd.routers.find(r => r.id === 2)!)
        const vista = await mountSuspended(RouterRedIps, { props: { router } })
        await esperar(() => expect(vista.find('[data-prueba="aviso-ipv6"]').exists()).toBe(true))
        expect(vista.get('[data-prueba="aviso-ipv6"]').text()).toContain('Faltan 2 pools IPv6 para 2 planes: enlace /64 y delegación /56.')
        await vista.get('[data-prueba="aviso-ver-planes"]').trigger('click')
        await vista.get('[data-prueba="aviso-no-usar-ipv6"]').trigger('click')
        await esperar(() => expect(vista.find('[data-prueba="aviso-ipv6"]').exists()).toBe(false))
        expect(vista.get('[data-prueba="resumen-ipv6"]').text()).toContain('No se usa')
        expect(bd.routers.find(r => r.id === 2)!.ipv6_desactivado).toBe(true)
        expect(vista.emitted('actualizado')).toHaveLength(1)
    })

    it('«Ver sus servicios» filtra por la red (`red_ipv4_id`)', async () => {
        const servicios = await useServicios().listar({ red_ipv4_id: 1 })
        expect(servicios.ok).toBe(true)
        const filas = servicios.ok ? servicios.data.data : []
        expect(filas.length).toBeGreaterThan(0)
        expect(filas.every(s => s.ipv4?.startsWith('100.64.10.'))).toBe(true)
    })

    it('sin bloques: el vacío explica IPv6 en corto, con «Leer más en el manual»', async () => {
        const vista = await mountSuspended(RouterIpv6Seccion, { props: { bloques: [], planesIpv6: 2, planesPendientes: 2 } })
        expect(vista.get('[data-prueba="ipv6-vacio"]').text()).toContain('Este router no entrega IPv6 todavía')
        expect(vista.text()).toContain('Cómo funciona, en corto.')
        expect(vista.text()).toContain('Leer más en el manual')
    })
})
