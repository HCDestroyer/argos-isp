import { mountSuspended } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reiniciarFixtures, sesionFixture } from '~~/fixtures'
import { meAdmin } from '~~/fixtures/auth/sesiones'
import { bd } from '~~/fixtures/bd'
import RedIpv4Panel from '~/components/RedIpv4Panel.vue'
import { esperar } from '../ayudas/esperar'

/**
 * «Agregar red» en panel lateral (tablero `Redes1216AgregarRed`, aprobado el 17 dic): avisa si la red
 * ya está agregada o se cruza con otra (con el router y lo que comparten), la calculadora rellena
 * gateway y rango sin pisar lo escrito, «Dejar IPs al inicio» corre la primera IP, y el 409 al guardar
 * dice el motivo arriba y en el campo.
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
        await mountSuspended(RedIpv4Panel, { props: { routerId: 1, routerNombre: 'RB-Centro', red: null, open: true } })
        await esperar(() => expect(document.body.querySelector('[data-prueba="form-red"]')).not.toBeNull())
    }

    it('la misma red de este router: avisa en el campo, no rellena y apaga «Agregar red»', async () => {
        await abrir()
        escribir('red-cidr', '100.64.11.0/24')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-traslape"]')).not.toBeNull())
        expect(document.body.querySelector('[data-prueba="red-cidr-traslape"]')!.textContent).toContain('Esta red ya está agregada en este router.')
        expect(document.body.querySelector('[data-prueba="red-dup-abrir"]')?.textContent).toContain('Abrir 100.64.11.0/24')
        expect(document.body.querySelector('[data-prueba="red-dup-editar"]')?.textContent).toContain('Editarla en su lugar')
        expect(document.body.querySelector('[data-prueba="red-sin-rellenar"]')?.textContent).toContain('No se rellena nada mientras la red esté repetida')
        expect(campo('red-gateway').value).toBe('')
        expect(document.body.querySelector('[data-prueba="red-calculadora"]')).toBeNull()
        expect(document.body.querySelector<HTMLButtonElement>('[data-prueba="red-guardar"]')!.disabled).toBe(true)
        expect(document.body.querySelector('[data-prueba="red-pie"]')?.textContent).toContain('Corrige la red para seguir')
        expect(document.body.querySelector('[data-prueba="panel-red-subtitulo"]')?.textContent).toContain('RB-Centro · la red ya existe')
    })

    it('«Editarla en su lugar» pasa a editar la red que ya existe', async () => {
        await abrir()
        escribir('red-cidr', '100.64.11.0/24')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-dup-editar"]')).not.toBeNull())
        document.body.querySelector<HTMLButtonElement>('[data-prueba="red-dup-editar"]')!.click()
        await esperar(() => expect(document.body.textContent).toContain('Editar 100.64.11.0/24'))
        expect(document.body.querySelector('[data-prueba="red-cidr-traslape"]')).toBeNull()
    })

    it('una red que se cruza con la de otro router: dice cuál y lo que comparten', async () => {
        await abrir()
        escribir('red-cidr', '100.64.20.128/25')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-traslape"]')?.textContent)
            .toContain('Está dentro de 100.64.20.0/23 de CCR-Mixco: comparten 100.64.20.128 – 100.64.20.255.'))
        expect(document.body.querySelector('[data-prueba="red-sin-rellenar"]')?.textContent).toContain('No se rellena nada mientras la red se cruce con otra.')
        // La siguiente red libre del mismo tamaño (`siguiente_libre`) y «Usar …» la escribe.
        expect(document.body.querySelector('[data-prueba="red-siguiente-libre"]')?.textContent).toContain('La siguiente red libre del mismo tamaño es 100.64.22.0/25.')
        document.body.querySelector<HTMLButtonElement>('[data-prueba="red-usar-siguiente"]')!.click()
        await esperar(() => expect(campo('red-cidr').value).toBe('100.64.22.0/25'))
        await esperar(() => expect(campo('red-gateway').value).toBe('100.64.22.1'))
    })

    it('una red de gestión se guarda con `uso: gestion`', async () => {
        await abrir()
        escribir('red-cidr', '172.16.40.0/24')
        escribir('red-nombre', 'Radios y antenas')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-libre"]')).not.toBeNull())
        const gestion = document.body.querySelector<HTMLElement>('[data-prueba="red-tipo"] [role="radio"][value="gestion"], [data-prueba="red-tipo"] button[value="gestion"]')
        expect(gestion).not.toBeNull()
        gestion!.click()
        await nextTick()
        document.body.querySelector<HTMLButtonElement>('[data-prueba="red-guardar"]')!.click()
        await esperar(() => expect(bd.redesIpv4.find(r => r.cidr === '172.16.40.0/24')).toBeDefined())
        expect(bd.redesIpv4.find(r => r.cidr === '172.16.40.0/24')).toMatchObject({ uso: 'gestion', tipo: 'estatico', nombre: 'Radios y antenas' })
    })

    it('un CIDR libre rellena gateway, primera y última IP con la marca «Rellenado», sin pisar lo escrito', async () => {
        await abrir()
        escribir('red-cidr', '192.168.50.0/24')
        await esperar(() => expect(campo('red-gateway').value).toBe('192.168.50.1'))
        expect(campo('red-rango-inicio').value).toBe('192.168.50.2')
        expect(campo('red-rango-fin').value).toBe('192.168.50.254')
        expect(document.body.querySelector('[data-prueba="rellenado-gateway"]')?.textContent).toContain('Rellenado')
        expect(document.body.querySelector('[data-prueba="red-calculadora"]')?.textContent).toContain('255.255.255.0')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-libre"]')?.textContent).toContain('Libre: no se cruza con ninguna red de tus routers.'))
        expect(document.body.querySelector('[data-prueba="red-pie"]')?.textContent).toContain('Se entregan 253 IP a los clientes')

        escribir('red-gateway', '192.168.50.254')
        escribir('red-cidr', '192.168.50.0/23')
        await esperar(() => expect(campo('red-rango-fin').value).toBe('192.168.51.254'))
        expect(campo('red-gateway').value).toBe('192.168.50.254')
        expect(document.body.querySelector('[data-prueba="red-aviso-mano"]')?.textContent).toContain('Cambiaste el tamaño de /24 a /23: solo se recalculó lo que no tocaste.')
    })

    it('«Dejar IPs al inicio para equipos» corre la primera IP', async () => {
        await abrir()
        escribir('red-cidr', '192.168.60.0/24')
        await esperar(() => expect(campo('red-rango-inicio').value).toBe('192.168.60.2'))
        const opcion = [...document.body.querySelectorAll<HTMLButtonElement>('[data-prueba="red-reserva"] button')].find(b => b.textContent?.includes('Primeras 10'))
        expect(opcion).toBeDefined()
        opcion!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
        opcion!.click()
        await esperar(() => expect(campo('red-rango-inicio').value).toBe('192.168.60.12'))
        expect(document.body.querySelector('[data-prueba="red-pie"]')?.textContent).toContain('Se entregan 243 IP a los clientes')
    })

    it('con bits de host: «¿Quisiste decir …?» y un botón que la corrige', async () => {
        await abrir()
        escribir('red-cidr', '192.168.50.5/24')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-sugerencia"]')?.textContent).toContain('¿Quisiste decir 192.168.50.0/24?'))
        document.body.querySelector<HTMLButtonElement>('[data-prueba="red-cidr-sugerencia"] button')!.click()
        await esperar(() => expect(campo('red-cidr').value).toBe('192.168.50.0/24'))
        await esperar(() => expect(campo('red-gateway').value).toBe('192.168.50.1'))
    })

    it('guardar una red que otro agregó al mismo tiempo: el motivo arriba y en el campo, nunca el aviso de versión', async () => {
        await abrir()
        escribir('red-cidr', '100.64.30.0/24')
        // Sin esperar la revisión (llega a los 350 ms): responde la API (409 `red_traslapada`).
        await nextTick()
        document.body.querySelector<HTMLButtonElement>('[data-prueba="red-guardar"]')!.click()
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-rechazo"]')).not.toBeNull())
        expect(document.body.textContent).not.toContain('Alguien más cambió esta red')
        const rechazo = document.body.querySelector('[data-prueba="red-rechazo"]')
        expect(rechazo?.getAttribute('role')).toBe('alert')
        expect(rechazo?.textContent).toContain('No se guardó: la red se cruza con otra.')
        expect(rechazo?.textContent).toContain('100.64.30.0/24 ya está en RB-Bodega (respaldo). Nada se guardó.')
        expect(rechazo?.textContent).toContain('Abrir esa red')
        expect(document.body.querySelector('[data-prueba="red-cidr-traslape"]')?.textContent).toContain('Se cruza con 100.64.30.0/24 de')
        expect(document.body.querySelector('[data-prueba="red-pie"]')?.textContent).toContain('Nada se guardó')
        expect(bd.redesIpv4.filter(r => r.cidr === '100.64.30.0/24')).toHaveLength(1)

        // Al cambiar la red, la alerta se va.
        escribir('red-cidr', '192.168.77.0/24')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-rechazo"]')).toBeNull())
    })

    it('agregar una red libre la guarda en el router de la ficha', async () => {
        await abrir()
        escribir('red-cidr', '192.168.90.0/24')
        escribir('red-nombre', 'Clientes Tecpán')
        await esperar(() => expect(document.body.querySelector('[data-prueba="red-cidr-libre"]')).not.toBeNull())
        document.body.querySelector<HTMLButtonElement>('[data-prueba="red-guardar"]')!.click()
        await esperar(() => expect(bd.redesIpv4.find(r => r.cidr === '192.168.90.0/24')).toBeDefined())
        const red = bd.redesIpv4.find(r => r.cidr === '192.168.90.0/24')!
        expect(red).toMatchObject({ router_id: 1, nombre: 'Clientes Tecpán', gateway: '192.168.90.1', rango_inicio: '192.168.90.2', rango_fin: '192.168.90.254', tipo: 'pool', uso: 'clientes' })
    })
})
