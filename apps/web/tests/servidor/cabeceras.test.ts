/**
 * PANEL-1 (auditoría de diciembre 2026): el servidor de producción del panel pone cabeceras de
 * seguridad en toda respuesta y una CSP con el hash de cada script en línea. Sin ellas, otro sitio
 * podía meter el panel en un iframe (clickjacking sobre «Suspender», «Anular» o «Aprobar» de Iris)
 * y un XSS podía cargar scripts de cualquier origen.
 */
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { hashScript, scriptsEnLinea } from '../../server/utils/cabecerasSeguridad'

await setup({
    rootDir: fileURLToPath(new URL('../..', import.meta.url)),
    buildDir: fileURLToPath(new URL('../../.nuxt/test/servidor', import.meta.url)),
    build: true,
    server: true,
    setupTimeout: 300_000,
})

function directiva(csp: string, nombre: string): string | undefined {
    return csp.split(';').map(d => d.trim()).find(d => d.startsWith(`${nombre} `))
}

describe('cabeceras de seguridad del panel (servidor de producción)', () => {
    it('la página lleva anti-iframe, nosniff, referer acotado y sin X-Powered-By', async () => {
        const respuesta = await fetch('/clientes')
        expect(respuesta.status).toBe(200)
        expect(respuesta.headers.get('x-frame-options')).toBe('DENY')
        expect(respuesta.headers.get('x-content-type-options')).toBe('nosniff')
        expect(respuesta.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
        expect(respuesta.headers.get('permissions-policy')).toContain('camera=()')
        expect(respuesta.headers.get('x-powered-by')).toBeNull()
    })

    it('CSP: frame-ancestors none y scripts solo del mismo origen o por su hash', async () => {
        const respuesta = await fetch('/')
        const csp = respuesta.headers.get('content-security-policy') ?? ''
        expect(directiva(csp, 'frame-ancestors')).toBe('frame-ancestors \'none\'')
        expect(directiva(csp, 'object-src')).toBe('object-src \'none\'')
        expect(directiva(csp, 'base-uri')).toBe('base-uri \'self\'')
        expect(directiva(csp, 'form-action')).toBe('form-action \'self\'')
        const scripts = directiva(csp, 'script-src') ?? ''
        expect(scripts.startsWith('script-src \'self\'')).toBe(true)
        expect(scripts).not.toMatch(/unsafe-(inline|eval)|https?:|\*/)
    })

    it('cada script en línea del HTML tiene su hash en la CSP (el panel arranca con la CSP puesta)', async () => {
        const respuesta = await fetch('/servicios')
        const csp = respuesta.headers.get('content-security-policy') ?? ''
        const html = await respuesta.text()
        const scripts = scriptsEnLinea(html)
        expect(scripts.length).toBeGreaterThan(0)
        for (const script of scripts) {
            expect(csp).toContain(hashScript(script))
        }
    })

    it('las rutas raras no se saltan las cabeceras (//, %2F, mayúsculas, /./) y los estáticos también las llevan', async () => {
        const html = await (await fetch('/')).text()
        const recurso = /\/_nuxt\/[\w.-]+\.js/.exec(html)?.[0]
        expect(recurso).toBeDefined()
        for (const ruta of ['//clientes', '/%2Fclientes', '/CLIENTES', '/./clientes', '/_nuxt/no-existe.js', '/favicon.svg', recurso ?? '']) {
            const respuesta = await fetch(ruta)
            expect(respuesta.headers.get('x-frame-options'), ruta).toBe('DENY')
            expect(respuesta.headers.get('x-content-type-options'), ruta).toBe('nosniff')
        }
    })
})
