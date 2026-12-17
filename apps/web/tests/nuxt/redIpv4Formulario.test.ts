import { mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import RedIpv4Modal from '~/components/RedIpv4Modal.vue'
import { esperar } from '../ayudas/esperar'

/**
 * Formulario de red IPv4 (reporte del PM, 16 dic): avisa si la red ya está agregada o se cruza con
 * otra, la calculadora rellena gateway y rango, y el 409 al guardar dice el motivo junto al campo.
 */
describe('agregar red IPv4: duplicados y calculadora', () => {
    beforeEach(() => {
        reiniciarFixtures()
        sesionFixture('fixture-admin')
        useUsuarioActual().value = meAdmin
    })

    afterEach(() => {
        sesionFixture(null)
        useUsuarioActual().value = null
    })

    function campo(prueba: string): HTMLInputElement {
        const input = document.body.querySelector<HTMLInputElement>(`input[data-prueba="${prueba}"], [data-prueba="${prueba}"] input`)
        expect(input, prueba).not.toBeNull()
        return input!
    }

    function escribir(prueba: string, valor: string) {
        const input = campo(prueba)
        input.value = valor
        input.dispatchEvent(new Event('input', { bubbles: true }))
    }

    async function abrir() {
        await mountSuspended(RedIpv4Modal, { props: { routerId: 4, red: null, open: true } })
        await esperar(() => expect(document.body.querySelector('[data-prueba="form-red"]')).not.toBeNull())
    }

    it('la misma red: avisa en el campo con el router y enlace a esa red', async () => {
        await abrir()
        escribir('red-cidr', '100.64.11.0/24')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-traslape"]')).not.toBeNull())
        const aviso = document.body.querySelector('[data-prueba="red-cidr-traslape"]')!
        expect(aviso.textContent).toContain('Esta red ya está agregada en el router «RB-Centro»')
        expect(aviso.querySelector('a')?.getAttribute('href')).toBe('/red/ips?red=2')
    })

    it('una red que se cruza: «Se traslapa con … del router …»', async () => {
        await abrir()
        escribir('red-cidr', '100.64.20.128/25')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-traslape"]')?.textContent).toContain('Se traslapa con 100.64.20.0/23 del router'))
    })

    it('un CIDR libre rellena gateway, primera y última IP sin pisar lo cambiado a mano', async () => {
        await abrir()
        escribir('red-cidr', '192.168.50.0/24')
        await esperar(() => expect(campo('red-gateway').value).toBe('192.168.50.1'))
        expect(campo('red-rango-inicio').value).toBe('192.168.50.2')
        expect(campo('red-rango-fin').value).toBe('192.168.50.254')
        expect(document.body.querySelector('[data-prueba="red-calculado"]')?.textContent).toContain('Calculado de la red; puedes cambiarlo')
        expect(document.body.textContent).toContain('Máscara 255.255.255.0')
        expect(document.body.querySelector('[data-prueba="red-cidr-traslape"]')).toBeNull()

        escribir('red-gateway', '192.168.50.254')
        escribir('red-cidr', '192.168.50.0/23')
        await esperar(() => expect(campo('red-rango-fin').value).toBe('192.168.51.254'))
        expect(campo('red-gateway').value).toBe('192.168.50.254')
    })

    it('con bits de host: «¿Quisiste decir …?» y un botón que la corrige', async () => {
        await abrir()
        escribir('red-cidr', '192.168.50.5/24')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-sugerencia"]')?.textContent).toContain('¿Quisiste decir 192.168.50.0/24?'))
        document.body.querySelector<HTMLButtonElement>('[data-prueba="red-cidr-sugerencia"] button')!.click()
        await esperar(() => expect(campo('red-cidr').value).toBe('192.168.50.0/24'))
        await esperar(() => expect(campo('red-gateway').value).toBe('192.168.50.1'))
    })

    it('guardar la misma red: el motivo de la API junto al campo, nunca el aviso de versión', async () => {
        await abrir()
        escribir('red-cidr', '100.64.30.0/24')
        // Sin esperar la revisión: responde la API (409 `red_traslapada`).
        document.body.querySelector<HTMLButtonElement>('[data-prueba="red-guardar"]')!.click()
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-traslape"]')?.textContent).toContain('Esta red ya está agregada en el router'))
        expect(document.body.textContent).not.toContain('Alguien más cambió esta red')
        // Estilo «Combinado»: además del campo, la alerta roja junto al botón porque bloquea el guardado.
        const rechazo = document.body.querySelector('[data-prueba="red-rechazo"]')
        expect(rechazo?.getAttribute('role')).toBe('alert')
        expect(rechazo?.textContent).toContain('No se guardó la red')
        expect(rechazo?.textContent).toContain('Esta red ya está agregada en el router')
        expect(bd.redesIpv4.filter(r => r.cidr === '100.64.30.0/24')).toHaveLength(1)

        // Al cambiar la red, la alerta se va.
        escribir('red-cidr', '192.168.77.0/24')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-rechazo"]')).toBeNull())
    })
})
