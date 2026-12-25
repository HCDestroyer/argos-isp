import { describe, expect, it } from 'vitest'
import { CABECERAS_BASE, crearNonce, cspConNonce, marcarScriptsDeNuxt, politicaCsp, scriptsEnLinea, type PartesHtml } from '~~/server/utils/cabecerasSeguridad'
import { destinoReenvio, origenPermitido } from '~~/server/utils/reenvioApi'

const API = 'http://api:3333'

describe('proxy a la API: solo /api/v1/portal/**', () => {
    it('reenvía las rutas del portal con su query', () => {
        expect(destinoReenvio('/api/v1/portal/quien-soy', API)).toBe('http://api:3333/api/v1/portal/quien-soy')
        expect(destinoReenvio('/api/v1/portal/facturas?cursor=abc&limit=10', API))
            .toBe('http://api:3333/api/v1/portal/facturas?cursor=abc&limit=10')
    })

    it('nunca sale del prefijo: ../, %2e%2e, barras invertidas y otras rutas de la API', () => {
        for (const ruta of [
            '/api/v1/portal/../clientes',
            '/api/v1/portal/%2e%2e/clientes',
            '/api/v1/portal/%2E%2E/%2e%2e/v1/usuarios',
            '/api/v1/portal/.%2e/clientes',
            '/api/v1/portal/..\\clientes',
            '/api/v1/portal/../../../internal/aaa/authorize',
            '/api/v1/clientes',
            '/api/v1/portalx/clientes',
        ]) {
            expect(destinoReenvio(ruta, API), ruta).toBeNull()
        }
    })
})

describe('protección CSRF del proxy', () => {
    it('GET siempre; POST solo del mismo origen', () => {
        expect(origenPermitido('GET', 'portal.example', 'https://malo.example', 'cross-site')).toBe(true)
        expect(origenPermitido('POST', 'portal.example', 'http://portal.example', 'same-origin')).toBe(true)
        expect(origenPermitido('POST', 'portal.example:3001', 'http://portal.example:3001', undefined)).toBe(true)
        expect(origenPermitido('POST', 'portal.example', undefined, undefined)).toBe(true)
    })

    it('rechaza otro sitio, otro puerto, origen nulo o Sec-Fetch-Site ajeno', () => {
        expect(origenPermitido('POST', 'portal.example', 'http://malo.example', undefined)).toBe(false)
        expect(origenPermitido('PUT', 'portal.example', 'http://portal.example:8080', undefined)).toBe(false)
        expect(origenPermitido('POST', 'portal.example', 'null', undefined)).toBe(false)
        expect(origenPermitido('POST', 'portal.example', undefined, 'cross-site')).toBe(false)
        expect(origenPermitido('DELETE', 'portal.example', undefined, 'same-site')).toBe(false)
    })
})

describe('cabeceras de seguridad', () => {
    it('toda respuesta: sin iframes, sin sniffing, sin referer hacia afuera', () => {
        expect(CABECERAS_BASE['X-Frame-Options']).toBe('DENY')
        expect(CABECERAS_BASE['X-Content-Type-Options']).toBe('nosniff')
        expect(CABECERAS_BASE['Referrer-Policy']).toBe('same-origin')
    })

    it('scripts en línea: ejecutables sí (incluido importmap), datos JSON y externos no', () => {
        const html = [
            '<script type="importmap">{"imports":{}}</script>',
            '<script type="module" src="/_nuxt/a.js" crossorigin></script>',
            '<script nonce="abc=">window.__NUXT__={}</script>',
            '<script type="application/json" id="__NUXT_DATA__">[1]</script>',
            '<script type="text/javascript">uno()</script>',
        ].join('')
        expect(scriptsEnLinea(html)).toEqual([
            { nonce: null, contenido: '{"imports":{}}' },
            { nonce: 'abc=', contenido: 'window.__NUXT__={}' },
            { nonce: null, contenido: 'uno()' },
        ])
    })

    it('CSP: solo el mismo origen, el nonce en vez de unsafe-inline, sin iframes', () => {
        const csp = cspConNonce('abc=')
        expect(csp).toContain('script-src \'self\' \'nonce-abc=\';')
        expect(csp).toContain('frame-ancestors \'none\'')
        expect(csp).toContain('connect-src \'self\'')
        expect(csp).toContain('object-src \'none\'')
        expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/)
        expect(csp).not.toMatch(/script-src[^;]*sha256-/)
        expect(csp).not.toMatch(/https?:\/\//)
        expect(politicaCsp(['a', 'a'])).toContain('script-src \'self\' a;')
    })

    it('nonce: 128 bits en base64, distinto en cada petición', () => {
        const uno = crearNonce()
        expect(uno).toMatch(/^[\w+/]{22}==$/)
        expect(crearNonce()).not.toBe(uno)
    })

    // PORTAL-5: antes `cspDeHtml` hasheaba todo script en línea del HTML, también uno inyectado.
    it('PORTAL-5: un <script> ajeno en el HTML (componentes o teleports) no recibe el nonce', () => {
        const ajeno = '<script>fetch("/robar?"+document.cookie)</script>'
        const partes: PartesHtml = {
            head: ['<script type="importmap">{"imports":{"#entry":"/_nuxt/a.js"}}</script><script type="module" src="/_nuxt/a.js" crossorigin></script>', '<script>"use strict";/* modo de color */</script>'],
            bodyPrepend: [`<div class="teleport">${ajeno}</div>`],
            body: [`<div id="__nuxt"><p>Hola ${ajeno}</p></div>`, `<div id="teleports">${ajeno}</div>`],
            bodyAppend: ['<script type="application/json" id="__NUXT_DATA__">[1]</script><script>window.__NUXT__={};window.__NUXT__.config={}</script>'],
        }
        marcarScriptsDeNuxt(partes, 'abc=')
        const html = [...partes.head, ...partes.bodyPrepend, ...partes.body, ...partes.bodyAppend].join('')
        const scripts = scriptsEnLinea(html)
        const deNuxt = scripts.filter(s => s.nonce === 'abc=').map(s => s.contenido)
        const sinNonce = scripts.filter(s => s.nonce === null).map(s => s.contenido)
        expect(deNuxt).toEqual([
            '{"imports":{"#entry":"/_nuxt/a.js"}}',
            '"use strict";/* modo de color */',
            'window.__NUXT__={};window.__NUXT__.config={}',
        ])
        expect(sinNonce).toEqual(Array(3).fill('fetch("/robar?"+document.cookie)'))
        // La CSP no tiene nada que permita el ajeno: ni unsafe-inline ni su hash.
        const csp = cspConNonce('abc=')
        expect(csp).not.toContain('sha256-')
        expect(csp.split('; ').find(d => d.startsWith('script-src'))).toBe('script-src \'self\' \'nonce-abc=\'')
    })

    it('PORTAL-5: un script que ya trae nonce no se marca dos veces', () => {
        const partes: PartesHtml = { head: ['<script nonce="otro">x()</script>'], bodyPrepend: [], body: [], bodyAppend: [] }
        marcarScriptsDeNuxt(partes, 'abc=')
        expect(partes.head[0]).toBe('<script nonce="otro">x()</script>')
    })
})
