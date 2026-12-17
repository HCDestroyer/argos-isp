import { describe, expect, it } from 'vitest'
import { calcularRedIpv4, rellenarDesdeRed, textoTraslape, valoresCalculados } from '~/utils/calculadoraIpv4'

/** Calculadora del formulario de redes (reporte del PM, 16 dic): mismas reglas que la API. */
describe('calculadora de redes IPv4', () => {
    it('/24: gateway la primera utilizable, clientes desde la siguiente hasta la última', () => {
        expect(calcularRedIpv4('192.168.10.0/24')).toEqual({
            estado: 'ok',
            cidr: '192.168.10.0/24',
            prefijo: 24,
            mascara: '255.255.255.0',
            total: 256,
            utilizables: 254,
            gateway: '192.168.10.1',
            primera: '192.168.10.2',
            ultima: '192.168.10.254',
        })
    })

    it('/30: dos utilizables, una para el gateway y otra para el cliente', () => {
        expect(calcularRedIpv4('10.0.0.4/30')).toMatchObject({
            estado: 'ok',
            mascara: '255.255.255.252',
            total: 4,
            utilizables: 2,
            gateway: '10.0.0.5',
            primera: '10.0.0.6',
            ultima: '10.0.0.6',
        })
    })

    it('/31: sin red ni broadcast (RFC 3021), el gateway es la primera', () => {
        expect(calcularRedIpv4('10.0.0.8/31')).toMatchObject({
            estado: 'ok',
            mascara: '255.255.255.254',
            total: 2,
            utilizables: 2,
            gateway: '10.0.0.8',
            primera: '10.0.0.9',
            ultima: '10.0.0.9',
        })
    })

    it('/32: una sola IP, queda como gateway y no deja IPs para clientes', () => {
        const calculo = calcularRedIpv4('203.0.113.7/32')
        expect(calculo).toMatchObject({ estado: 'ok', mascara: '255.255.255.255', total: 1, utilizables: 1, gateway: '203.0.113.7', primera: null, ultima: null })
        expect(valoresCalculados(calculo)).toEqual({ gateway: '203.0.113.7', rango_inicio: '', rango_fin: '' })
    })

    it('redes grandes: /22 y /8', () => {
        expect(calcularRedIpv4('100.64.0.0/22')).toMatchObject({ mascara: '255.255.252.0', total: 1024, gateway: '100.64.0.1', primera: '100.64.0.2', ultima: '100.64.3.254' })
        expect(calcularRedIpv4('10.0.0.0/8')).toMatchObject({ mascara: '255.0.0.0', ultima: '10.255.255.254' })
    })

    it('con bits de host sugiere la red: «¿Quisiste decir 192.168.10.0/24?»', () => {
        expect(calcularRedIpv4('192.168.10.5/24')).toEqual({ estado: 'bits_host', sugerida: '192.168.10.0/24' })
        expect(calcularRedIpv4('10.0.0.6/30')).toEqual({ estado: 'bits_host', sugerida: '10.0.0.4/30' })
        expect(calcularRedIpv4(' 172.16.5.9/16 ')).toEqual({ estado: 'bits_host', sugerida: '172.16.0.0/16' })
    })

    it('mal escrita: inválida, sin calcular nada', () => {
        for (const texto of ['', '192.168.10.0', '192.168.10.0/33', '999.1.1.0/24', '192.168.10/24', 'red']) {
            expect(calcularRedIpv4(texto), texto).toEqual({ estado: 'invalida' })
        }
    })

    it('rellena lo vacío y lo que ella misma puso; lo cambiado a mano no se toca', () => {
        const vacio = { gateway: '', rango_inicio: '', rango_fin: '' }
        const primera = rellenarDesdeRed(vacio, vacio, calcularRedIpv4('192.168.10.0/24'))
        expect(primera.cambios).toEqual({ gateway: '192.168.10.1', rango_inicio: '192.168.10.2', rango_fin: '192.168.10.254' })

        // La persona cambió el inicio del rango; luego corrige la red a /23.
        const actuales = { gateway: '192.168.10.1', rango_inicio: '192.168.10.50', rango_fin: '192.168.10.254' }
        const segunda = rellenarDesdeRed(actuales, primera.calculados, calcularRedIpv4('192.168.10.0/23'))
        expect(segunda.cambios).toEqual({ rango_fin: '192.168.11.254' })
        expect(segunda.calculados.rango_fin).toBe('192.168.11.254')
    })
})

describe('aviso de red repetida o traslapada', () => {
    it('la misma red: «Esta red ya está agregada en el router …»', () => {
        expect(textoTraslape({ cidr: '100.64.10.0/24', router_nombre: 'RB-Centro', relacion: 'igual' })).toBe('Esta red ya está agregada en el router «RB-Centro»')
    })

    it('se cruza: «Se traslapa con 10.0.0.0/22 del router …»', () => {
        expect(textoTraslape({ cidr: '10.0.0.0/22', router_nombre: 'RB-Norte', relacion: 'contiene' })).toBe('Se traslapa con 10.0.0.0/22 del router «RB-Norte»')
        expect(textoTraslape({ cidr: '10.0.1.0/24', router_nombre: 'RB-Norte', relacion: 'dentro' })).toBe('Se traslapa con 10.0.1.0/24 del router «RB-Norte»')
    })

    it('router fuera del alcance: dice que choca, sin nombrarlo', () => {
        expect(textoTraslape({ cidr: '10.0.0.0/22', router_nombre: null, relacion: 'igual' })).toBe('Esta red ya está agregada en otro router, fuera de tu alcance')
    })
})
