/**
 * Portal contra el servidor Nitro de producción (una sola compilación para todo el archivo).
 *
 * Sondas de portal cautivo (semana 3, tarea 1, pedido de A6):
 * Un cliente suspendido que hace la prueba de conectividad de su sistema operativo debe recibir
 * 302 a `/corte` (el aviso "Iniciar sesión en la red"), nunca el 204 ni el texto "de éxito" que
 * esperan Android, Apple, Windows o Firefox.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setup, url, useTestContext } from '@nuxt/test-utils/e2e'
import { SONDAS } from '../../server/utils/portalCautivo'
import { scriptsEnLinea } from '../../server/utils/cabecerasSeguridad'
import { BUILD_PRUEBAS, RAIZ_PORTAL, levantarApiFalsa, pedir, servidorCon, type Respuesta } from './ayudas'
import { EMPRESA_FIXTURE } from '../../fixtures/empresa'

const api = await levantarApiFalsa()
const URL_PUBLICA = 'http://portal.argosisp.example'
/** Apariencia pública del admin (A6): el servidor la lee al servir cada página. */
const APARIENCIA = '/api/v1/apariencia/publica'

/** Entornos del servidor de cada bloque (`servidorCon` lo reinicia sin recompilar al cambiar). */
const CON_URL_PUBLICA = {
    NUXT_API_BASE_INTERNAL: api.url,
    NUXT_PORTAL_URL_PUBLICA: URL_PUBLICA,
    NUXT_PORTAL_HOSTS: '192.0.2.20,2001:db8:ffff::20',
}

// `server: false`: `setup()` solo compila; cada bloque levanta el servidor con `servidorCon`, que
// reintenta con otro puerto si otro proceso lo tomó (`tests/servidor/ayudas.ts`).
await setup({
    rootDir: RAIZ_PORTAL,
    buildDir: BUILD_PRUEBAS,
    server: false,
    build: true,
    env: CON_URL_PUBLICA,
    // `setup()` registra su propio `beforeAll` con este límite (120 s por defecto), que pisa el
    // `hookTimeout` de vitest.servidor.config.ts: con la máquina cargada la compilación pasó de 120 s.
    setupTimeout: 240_000,
})

afterAll(() => api.cerrar())

function esperarRedireccionACorte(respuesta: Respuesta, destino: string): void {
    expect(respuesta.status).toBe(302)
    expect(respuesta.headers.location).toBe(destino)
    expect(respuesta.headers['cache-control']).toContain('no-store')
}

/** Lo que la sonda espera cuando hay Internet: el portal nunca lo responde. */
function esperarSinExito(respuesta: Respuesta, sonda: (typeof SONDAS)[number]): void {
    expect(respuesta.status).not.toBe(204)
    expect(respuesta.status).not.toBe(sonda.exito.status)
    if (sonda.exito.cuerpo) {
        expect(respuesta.cuerpo).not.toContain(sonda.exito.cuerpo.trim())
    }
}

describe('sondas de portal cautivo (con URL pública)', () => {
    beforeEach(() => servidorCon(CON_URL_PUBLICA))

    it.each(SONDAS.map(sonda => [sonda.sistema, sonda] as const))('%s: 302 a /corte, nunca su respuesta de éxito', async (_sistema, sonda) => {
        for (const metodo of ['GET', 'HEAD']) {
            const respuesta = await pedir(sonda.ruta, { host: sonda.host, metodo })
            esperarRedireccionACorte(respuesta, `${URL_PUBLICA}/corte`)
            esperarSinExito(respuesta, sonda)
        }
        // También si llega por la IP del portal (dst-nat de IPv4, o [portalV6]:80 por IPv6).
        for (const host of ['192.0.2.20', '[2001:db8:ffff::20]:80', 'portal.argosisp.example']) {
            esperarRedireccionACorte(await pedir(sonda.ruta, { host }), `${URL_PUBLICA}/corte`)
        }
        // Con query de caché (Android y Windows agregan parámetros a veces).
        esperarRedireccionACorte(await pedir(`${sonda.ruta}?t=1`, { host: sonda.host }), `${URL_PUBLICA}/corte`)
    })

    it('URL de corte del operador (empresas.url_corte): las sondas y el HTTP ajeno reciben 302 a ella', async () => {
        const URL_OPERADOR = 'https://pagos.isp.example/corte?origen=portal'
        api.respuestas.set('/api/v1/portal/destino-corte', JSON.stringify({ url: URL_OPERADOR }))
        try {
            api.rutas.length = 0
            api.cabeceras.length = 0
            for (const sonda of SONDAS) {
                const respuesta = await pedir(sonda.ruta, { host: sonda.host, headers: { 'x-forwarded-for': '10.10.0.5' } })
                esperarRedireccionACorte(respuesta, URL_OPERADOR)
                esperarSinExito(respuesta, sonda)
            }
            esperarRedireccionACorte(await pedir('/noticias', { host: 'example.com' }), URL_OPERADOR)
            // La API recibió la IP del cliente para saber de qué empresa es
            const i = api.rutas.indexOf('/api/v1/portal/destino-corte')
            expect(i).toBeGreaterThanOrEqual(0)
            expect(String(api.cabeceras[i]?.['x-forwarded-for'])).toContain('10.10.0.5')
            // El portal mismo sigue sirviendo /corte
            expect((await pedir('/corte', { host: 'portal.argosisp.example' })).status).toBe(200)
            // Una URL que no es http(s) se ignora: /corte del portal
            api.respuestas.set('/api/v1/portal/destino-corte', JSON.stringify({ url: 'javascript:alert(1)' }))
            esperarRedireccionACorte(await pedir('/generate_204', { host: 'connectivitycheck.gstatic.com' }), `${URL_PUBLICA}/corte`)
        }
        finally {
            api.respuestas.delete('/api/v1/portal/destino-corte')
        }
    })

    it('primer salto identificado por IP (túnel, LAN o IPv6): 302 a /corte?c=<código> (§5 ter.1)', async () => {
        const CODIGO = 'K7M2QX9TB4RZA'
        api.respuestas.set('/api/v1/portal/destino-corte', JSON.stringify({ url: null, codigo: CODIGO }))
        try {
            for (const sonda of SONDAS) {
                const respuesta = await pedir(sonda.ruta, { host: sonda.host })
                esperarRedireccionACorte(respuesta, `${URL_PUBLICA}/corte?c=${CODIGO}`)
                esperarSinExito(respuesta, sonda)
            }
            esperarRedireccionACorte(await pedir('/noticias', { host: 'example.com' }), `${URL_PUBLICA}/corte?c=${CODIGO}`)
            // Un código sin formato se ignora (nunca se copia a la URL lo que diga la API sin validar)
            api.respuestas.set('/api/v1/portal/destino-corte', JSON.stringify({ url: null, codigo: 'x"><script>' }))
            esperarRedireccionACorte(await pedir('/generate_204', { host: 'connectivitycheck.gstatic.com' }), `${URL_PUBLICA}/corte`)
            // Con la URL de corte de la empresa manda esa URL (P3), sin código
            api.respuestas.set('/api/v1/portal/destino-corte', JSON.stringify({ url: 'https://pagos.isp.example/corte', codigo: CODIGO }))
            esperarRedireccionACorte(await pedir('/generate_204', { host: 'connectivitycheck.gstatic.com' }), 'https://pagos.isp.example/corte')
        }
        finally {
            api.respuestas.delete('/api/v1/portal/destino-corte')
        }
    })

    it('las sondas que piden la raíz de su host también reciben 302 a /corte', async () => {
        for (const host of ['captive.apple.com', 'networkcheck.kde.org', 'connectivity-check.ubuntu.com', 'neverssl.com']) {
            esperarRedireccionACorte(await pedir('/', { host }), `${URL_PUBLICA}/corte`)
        }
    })

    it('/corte responde la página (200 HTML), sin el texto de éxito de ninguna sonda', async () => {
        const respuesta = await pedir('/corte', { host: 'portal.argosisp.example' })
        expect(respuesta.status).toBe(200)
        expect(respuesta.headers['content-type']).toContain('text/html')
        for (const texto of ['<TITLE>Success</TITLE>', 'Microsoft Connect Test', 'Microsoft NCSI', 'NetworkManager is online']) {
            expect(respuesta.cuerpo).not.toContain(texto)
        }
    })

    it('las sondas solo preguntan a la API a dónde redirigir (destino-corte), nada más', () => {
        expect(api.rutas.length).toBeGreaterThan(0)
        // (y la apariencia pública del admin cuando se sirve la página `/corte`)
        expect(api.rutas.every(ruta => ruta === '/api/v1/portal/destino-corte' || ruta === APARIENCIA)).toBe(true)
    })
})

describe('sondas de portal cautivo (sin URL pública: laboratorio sin DNS)', () => {
    // El contexto de `setup()` solo existe dentro de cada prueba (su beforeEach), no en beforeAll:
    // `servidorCon` reinicia el servidor (sin recompilar) solo antes de la primera prueba del bloque.
    beforeEach(() => servidorCon({
        NUXT_API_BASE_INTERNAL: api.url,
        NUXT_PORTAL_URL_PUBLICA: '',
        NUXT_PORTAL_HOSTS: '',
    }))

    it.each(SONDAS.map(sonda => [sonda.sistema, sonda] as const))('%s: 302 relativo a /corte', async (_sistema, sonda) => {
        const respuesta = await pedir(sonda.ruta, { host: sonda.host })
        esperarRedireccionACorte(respuesta, '/corte')
        esperarSinExito(respuesta, sonda)
    })

    it('/corte se sirve en el Host ajeno sin bucle de redirecciones', async () => {
        const respuesta = await pedir('/corte', { host: 'connectivitycheck.gstatic.com' })
        expect(respuesta.status).toBe(200)
        expect(respuesta.headers['content-type']).toContain('text/html')
    })

    it('el favicon (marca de ArgosIsp) se sirve en el Host ajeno', async () => {
        const respuesta = await pedir('/favicon.svg', { host: 'captive.apple.com' })
        expect(respuesta.status).toBe(200)
        expect(respuesta.headers['content-type']).toContain('image/svg+xml')
        expect(respuesta.cuerpo).toContain('#4f46e5')
    })

    it('el manifiesto PWA y sus íconos se sirven en el Host ajeno', async () => {
        const manifiesto = await pedir('/manifest.webmanifest', { host: 'captive.apple.com' })
        expect(manifiesto.status).toBe(200)
        expect(manifiesto.headers['content-type']).toContain('application/manifest+json')
        const datos = JSON.parse(manifiesto.cuerpo) as { display: string, theme_color: string, icons: { src: string }[] }
        expect(datos.display).toBe('standalone')
        expect(datos.theme_color).toBe('#4f46e5')
        for (const icono of datos.icons) {
            const respuesta = await pedir(icono.src, { host: 'captive.apple.com' })
            expect(respuesta.status, icono.src).toBe(200)
        }
    })

    it('/corte enlaza el manifiesto y la CSP lo permite', async () => {
        const respuesta = await pedir('/corte', { host: 'connectivitycheck.gstatic.com' })
        expect(respuesta.cuerpo).toContain('rel="manifest" href="/manifest.webmanifest"')
        expect(String(respuesta.headers['content-security-policy'])).toContain('manifest-src \'self\'')
    })
})

describe('seguridad (semana 3, tarea 3)', () => {
    let primera = true
    beforeEach(async () => {
        await servidorCon({ NUXT_API_BASE_INTERNAL: api.url, NUXT_PORTAL_URL_PUBLICA: URL_PUBLICA, NUXT_PORTAL_HOSTS: '' })
        if (primera) {
            api.rutas.length = 0
            primera = false
        }
    })

    const HOST = 'portal.argosisp.example'

    it.each(['/corte', '/entrar', '/cuenta', '/contacto'])('%s: CSP con el nonce de la petición en cada script de Nuxt, sin iframes ni X-Powered-By', async (ruta) => {
        const respuesta = await pedir(ruta, { host: HOST })
        expect(respuesta.status).toBe(200)
        const csp = String(respuesta.headers['content-security-policy'])
        expect(csp).toContain('frame-ancestors \'none\'')
        expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/)
        expect(csp).not.toMatch(/https?:\/\//)
        const nonce = /script-src 'self' 'nonce-([\w+/=]+)';/.exec(csp)?.[1]
        expect(nonce).toBeTruthy()
        // PORTAL-5: el importmap, el modo de color y `window.__NUXT__`, todos con el nonce.
        const scripts = scriptsEnLinea(respuesta.cuerpo)
        expect(scripts.length).toBeGreaterThanOrEqual(3)
        for (const script of scripts) {
            expect(script.nonce, script.contenido.slice(0, 60)).toBe(nonce)
        }
        // Uno nuevo en cada petición.
        const otra = await pedir(ruta, { host: HOST })
        expect(String(otra.headers['content-security-policy'])).not.toContain(`'nonce-${nonce}'`)
        expect(respuesta.headers['x-frame-options']).toBe('DENY')
        expect(respuesta.headers['x-content-type-options']).toBe('nosniff')
        expect(respuesta.headers['referrer-policy']).toBe('same-origin')
        expect(respuesta.headers['x-powered-by']).toBeUndefined()
    })

    it('redirecciones del portal cautivo y respuestas del proxy también llevan las cabeceras', async () => {
        for (const respuesta of [
            await pedir('/generate_204', { host: 'connectivitycheck.gstatic.com' }),
            await pedir('/api/v1/portal/quien-soy', { host: HOST }),
        ]) {
            expect(respuesta.headers['x-frame-options']).toBe('DENY')
            expect(respuesta.headers['x-content-type-options']).toBe('nosniff')
        }
    })

    it('el proxy nunca sale de /api/v1/portal/ (../, %2e%2e): 404 y la API no recibe nada', async () => {
        api.rutas.length = 0
        for (const ruta of ['/api/v1/portal/../clientes', '/api/v1/portal/%2e%2e/clientes', '/api/v1/portal/%2E%2E/%2e%2e/v1/usuarios']) {
            const respuesta = await pedir(ruta, { host: HOST })
            expect(respuesta.status, ruta).toBe(404)
        }
        expect(api.rutas).toEqual([])
    })

    it('POST desde otro sitio: 403 sin llegar a la API; desde el portal pasa', async () => {
        api.rutas.length = 0
        const cuerpo = { metodo: 'POST', headers: { 'content-type': 'application/json' } }
        const ajeno = await pedir('/api/v1/portal/promesas', { ...cuerpo, host: HOST, headers: { ...cuerpo.headers, origin: 'http://malo.example' } })
        expect(ajeno.status).toBe(403)
        expect(ajeno.headers['content-type']).toContain('application/problem+json')
        const formulario = await pedir('/api/v1/portal/comprobantes', { metodo: 'POST', host: HOST, headers: { 'sec-fetch-site': 'cross-site' } })
        expect(formulario.status).toBe(403)
        expect(api.rutas).toEqual([])

        const propio = await pedir('/api/v1/portal/salir', { metodo: 'POST', host: HOST, headers: { 'origin': URL_PUBLICA, 'sec-fetch-site': 'same-origin' } })
        expect(propio.status).toBe(200)
        expect(api.rutas).toEqual(['/api/v1/portal/salir'])
    })
})

describe('nodo portal remoto (contrato nodo-portal.md)', () => {
    const HOST = 'portal.argosisp.example'
    const TOKEN = `argn_${'x'.repeat(43)}`
    const FALSAS = {
        'x-argos-nodo-token': 'argn_robado',
        'x-argos-cliente-ip': '198.51.100.66',
        'x-argos-cliente-proto': 'https',
    }

    it('sin token: lo que el navegador mande como cabeceras del nodo nunca llega a la API', async () => {
        await servidorCon({ NUXT_API_BASE_INTERNAL: api.url, NUXT_PORTAL_URL_PUBLICA: URL_PUBLICA, NUXT_PORTAL_HOSTS: '' })
        api.cabeceras.length = 0
        const respuesta = await pedir('/api/v1/portal/quien-soy', { host: HOST, headers: FALSAS })
        expect(respuesta.status).toBe(200)
        const recibidas = api.cabeceras.at(-1)!
        expect(recibidas['x-argos-nodo-token']).toBeUndefined()
        expect(recibidas['x-argos-cliente-ip']).toBeUndefined()
        expect(recibidas['x-argos-cliente-proto']).toBeUndefined()
        // como siempre: la IP del socket al final de X-Forwarded-For
        expect(recibidas['x-forwarded-for']).toMatch(/(127\.0\.0\.1|::1)$/)
    })

    it('con token: token del nodo e IP del cliente resuelta por el proxy local; sin X-Forwarded-For', async () => {
        await servidorCon({
            NUXT_API_BASE_INTERNAL: api.url,
            NUXT_PORTAL_URL_PUBLICA: URL_PUBLICA,
            NUXT_PORTAL_HOSTS: '',
            NUXT_NODO_PORTAL_TOKEN: TOKEN,
            NUXT_PORTAL_PROXIES_CONFIABLES: '127.0.0.1/32, ::1',
        })
        api.cabeceras.length = 0
        const respuesta = await pedir('/api/v1/portal/quien-soy', {
            host: HOST,
            headers: { ...FALSAS, 'x-forwarded-for': '203.0.113.7, 198.51.100.9', 'x-forwarded-proto': 'https' },
        })
        expect(respuesta.status).toBe(200)
        const recibidas = api.cabeceras.at(-1)!
        expect(recibidas['x-argos-nodo-token']).toBe(TOKEN)
        // el proxy local (127.0.0.1) puso la última IP de la cadena: esa es la del cliente
        expect(recibidas['x-argos-cliente-ip']).toBe('198.51.100.9')
        expect(recibidas['x-argos-cliente-proto']).toBe('https')
        expect(recibidas['x-forwarded-for']).toBeUndefined()
        expect(recibidas['x-canal']).toBe('portal')
    })

    it('con token y sin proxy local de confianza: la IP del socket, no la cadena del navegador', async () => {
        await servidorCon({
            NUXT_API_BASE_INTERNAL: api.url,
            NUXT_PORTAL_URL_PUBLICA: URL_PUBLICA,
            NUXT_PORTAL_HOSTS: '',
            NUXT_NODO_PORTAL_TOKEN: TOKEN,
            NUXT_PORTAL_PROXIES_CONFIABLES: '',
        })
        api.cabeceras.length = 0
        await pedir('/api/v1/portal/quien-soy', { host: HOST, headers: { 'x-forwarded-for': '198.51.100.66', 'x-forwarded-proto': 'https' } })
        const recibidas = api.cabeceras.at(-1)!
        expect(recibidas['x-argos-cliente-ip']).toMatch(/^(127\.0\.0\.1|::1)$/)
        expect(recibidas['x-argos-cliente-proto']).toBe('http')
    })

    it('con token, una API por http:// a otro servidor no recibe nada: 502', async () => {
        await servidorCon({
            NUXT_API_BASE_INTERNAL: 'http://192.0.2.80:3333',
            NUXT_PORTAL_URL_PUBLICA: URL_PUBLICA,
            NUXT_PORTAL_HOSTS: '',
            NUXT_NODO_PORTAL_TOKEN: TOKEN,
        })
        const respuesta = await pedir('/api/v1/portal/quien-soy', { host: HOST })
        expect(respuesta.status).toBe(502)
        expect(respuesta.headers['content-type']).toContain('application/problem+json')
        expect(respuesta.cuerpo).not.toContain('192.0.2.80')
        expect(respuesta.cuerpo).not.toContain(TOKEN)
    })
})

describe('arranque con el puerto ocupado (carrera de puertos del CI)', () => {
    it('si otro proceso tomó el puerto y responde HTTP, arranca en otro y responde el portal', async () => {
        // Un intruso que responde 200 a todo en el puerto que se le dará al servidor: el caso en que
        // `startServer` lo daría por listo aunque el nuestro murió con EADDRINUSE.
        const intruso = createServer((_peticion, respuesta) => respuesta.end('intruso'))
        await new Promise<void>(resolver => intruso.listen(0, '127.0.0.1', resolver))
        const { port } = intruso.address() as AddressInfo
        try {
            useTestContext().options.port = port
            // Otra configuración para que `servidorCon` lo reinicie.
            await servidorCon({ ...CON_URL_PUBLICA, NUXT_PORTAL_HOSTS: '192.0.2.21' })
            expect(new URL(url('/')).port).not.toBe(String(port))
            const respuesta = await pedir('/generate_204', { host: 'connectivitycheck.gstatic.com' })
            expect(respuesta.status).toBe(302)
            expect(respuesta.cuerpo).not.toContain('intruso')
        }
        finally {
            useTestContext().options.port = undefined
            await new Promise<void>(resolver => intruso.close(() => resolver()))
        }
    })
})

describe('políticas públicas para Meta (/privacidad, /terminos, /eliminar-datos)', () => {
    const HOST = 'portal.argosisp.example'
    const POLITICAS = [
        ['/privacidad', 'Política de privacidad', 'Política de privacidad'],
        ['/terminos', 'Términos del servicio', 'Términos del servicio'],
        ['/eliminar-datos', 'Instrucciones para eliminar tus datos', 'Eliminar mis datos'],
    ] as const

    beforeEach(async () => {
        await servidorCon({ NUXT_API_BASE_INTERNAL: api.url, NUXT_PORTAL_URL_PUBLICA: URL_PUBLICA, NUXT_PORTAL_HOSTS: '' })
        api.respuestas.set('/api/v1/portal/empresa', JSON.stringify(EMPRESA_FIXTURE))
        api.rutas.length = 0
        api.cabeceras.length = 0
    })

    afterAll(() => {
        api.respuestas.delete('/api/v1/portal/empresa')
    })

    it.each(POLITICAS)('%s: 200 sin sesión, con el texto y la empresa en el HTML del servidor', async (ruta, titulo, pestana) => {
        const respuesta = await pedir(ruta, { host: HOST })
        expect(respuesta.status).toBe(200)
        expect(respuesta.headers['content-type']).toContain('text/html')
        const html = respuesta.cuerpo
        // Título y descripción propios (los lee el rastreador de Meta sin JavaScript).
        expect(html).toContain(`<title>${pestana} · Red Altiplano</title>`)
        expect(html).toMatch(/<meta name="description" content="[^"]*Red Altiplano, Sociedad Anónima[^"]*">/)
        expect(html).toContain(`>${titulo}</h1>`)
        expect(html).toContain('Versión 1.0 · Vigente desde el 17 de noviembre de 2026')
        // Responsable: nombre legal, comercial, NIT, dirección, correo y teléfono de la empresa.
        expect(html).toContain('Red Altiplano, Sociedad Anónima (Red Altiplano)')
        expect(html).toContain('1234567-8')
        expect(html).toContain('4a calle 12-30 zona 3, Quetzaltenango')
        expect(html).toContain('cobros@redaltiplano.example')
        expect(html).toContain('7765-4321')
        expect(html).not.toContain('No pudimos cargar los datos de la empresa')
        // Enlaces a las tres políticas en el pie.
        for (const [otra] of POLITICAS) {
            expect(html).toContain(`href="${otra}"`)
        }
        // El servidor pidió la empresa con la IP de origen (como el proxy del navegador), nunca sin ella;
        // aparte, la apariencia pública (tema del admin), que no lleva datos del visitante.
        expect(api.rutas.filter(r => r !== APARIENCIA)).toEqual(['/api/v1/portal/empresa'])
        expect(String(api.cabeceras[api.rutas.indexOf('/api/v1/portal/empresa')]?.['x-forwarded-for'])).toMatch(/127\.0\.0\.1$/)
    })

    it('texto de cada página: datos tratados, terceros, eliminación y baja de WhatsApp', async () => {
        const privacidad = (await pedir('/privacidad', { host: HOST })).cuerpo
        for (const texto of ['NIT o CUI', 'coordenadas', 'No guardamos el contenido de lo que navegas', 'factura electrónica (FEL)', 'WhatsApp Business de Meta', 'Telegram', 'No vendemos tus datos']) {
            expect(privacidad).toContain(texto)
        }
        const terminos = (await pedir('/terminos', { host: HOST })).cuerpo
        for (const texto of ['Promesas de pago', 'Corte y reactivación', 'pendiente de verificación', 'leyes de la República de Guatemala']) {
            expect(terminos).toContain(texto)
        }
        const eliminar = (await pedir('/eliminar-datos', { host: HOST })).cuerpo
        for (const texto of ['href="mailto:cobros@redaltiplano.example"', 'href="tel:77654321"', 'Qué conservamos y por qué', 'Acepto recibir avisos por WhatsApp', '30 días calendario']) {
            expect(eliminar).toContain(texto)
        }
    })

    it('?empresa=<id> pide esa empresa y reenvía la cookie de la sesión', async () => {
        const respuesta = await pedir('/privacidad?empresa=2', { host: HOST, headers: { cookie: 'argos_portal=abc' } })
        expect(respuesta.status).toBe(200)
        expect(api.rutas.filter(r => r !== APARIENCIA)).toEqual(['/api/v1/portal/empresa?empresa_id=2'])
        expect(api.cabeceras[api.rutas.indexOf('/api/v1/portal/empresa?empresa_id=2')]?.cookie).toBe('argos_portal=abc')
    })

    it('sin correo configurado no inventa uno: muestra lo disponible y remite al contacto', async () => {
        api.respuestas.set('/api/v1/portal/empresa', JSON.stringify({ ...EMPRESA_FIXTURE, correo: null, razon_social: null }))
        const html = (await pedir('/eliminar-datos', { host: HOST })).cuerpo
        expect(html).not.toContain('mailto:')
        expect(html).toContain('7765-4321')
        expect(html).toContain('página de contacto')
        expect(html).toMatch(/<title>Eliminar mis datos · Red Altiplano<\/title>/)
    })

    it('con otro Host (dst-nat del suspendido) va a /corte sin pedir la empresa', async () => {
        const respuesta = await pedir('/privacidad', { host: 'ejemplo.com' })
        expect(respuesta.status).toBe(302)
        expect(api.rutas).not.toContain('/api/v1/portal/empresa')
    })

    it('/corte también enlaza las políticas en el pie', async () => {
        const html = (await pedir('/corte', { host: HOST })).cuerpo
        expect(html).toContain('data-testid="pie-politicas"')
        expect(html).toContain('href="/eliminar-datos"')
    })
})

describe('apariencia del admin (tema) en el HTML del servidor', () => {
    beforeEach(() => servidorCon({ NUXT_API_BASE_INTERNAL: api.url, NUXT_PORTAL_URL_PUBLICA: URL_PUBLICA, NUXT_PORTAL_HOSTS: '' }))

    afterAll(() => {
        api.respuestas.delete(APARIENCIA)
    })

    it('el preset del admin llega en `<html>` (data-tema y el tono AA del primario), también en /corte', async () => {
        api.respuestas.set(APARIENCIA, JSON.stringify({
            tema: 'esmeralda',
            paleta: { color: 'emerald', claro: '#047857', oscuro: '#34D399' },
            modo_predeterminado: 'sistema',
            nombre_marca: 'ArgosIsp',
            eslogan: null,
            logo_login_url: null,
            fondo_login_url: null,
            version: 2,
        }))
        const html = (await pedir('/corte', { host: 'portal.argosisp.example' })).cuerpo
        expect(html).toMatch(/<html[^>]*data-tema="esmeralda"/)
        expect(html).toContain('--ax-primario-claro:#047857')
        expect(html).toContain('--ax-primario-oscuro:#34d399')
        expect(html).toContain('--color-emerald-500')
    })

    it('si la API no responde o manda algo raro: índigo, y la página sale igual', async () => {
        api.respuestas.set(APARIENCIA, JSON.stringify({ tema: 'fucsia', fondo_login_url: 'https://evil.example/x.jpg' }))
        const rara = await pedir('/corte', { host: 'portal.argosisp.example' })
        expect(rara.status).toBe(200)
        expect(rara.cuerpo).toMatch(/<html[^>]*data-tema="indigo"/)
        api.respuestas.set(APARIENCIA, 'no es json')
        const rota = await pedir('/entrar', { host: 'portal.argosisp.example' })
        expect(rota.status).toBe(200)
        expect(rota.cuerpo).toMatch(/<html[^>]*data-tema="indigo"/)
        expect(rota.cuerpo).not.toContain('evil.example')
    })

    it('los archivos de apariencia se sirven en el mismo origen (§7); otro nombre, 404 sin llegar a la API', async () => {
        api.rutas.length = 0
        const archivo = await pedir('/api/v1/apariencia/archivos/fondo-login-3f2a9c1d0b7e4a55.webp', { host: 'portal.argosisp.example' })
        expect(archivo.status).toBe(200)
        expect(api.rutas).toContain('/api/v1/apariencia/archivos/fondo-login-3f2a9c1d0b7e4a55.webp')
        api.rutas.length = 0
        for (const ruta of ['/api/v1/apariencia/archivos/otro.png', '/api/v1/apariencia/archivos/fondo-login-3f2a9c1d0b7e4a55.exe']) {
            expect((await pedir(ruta, { host: 'portal.argosisp.example' })).status, ruta).toBe(404)
        }
        expect(api.rutas).toEqual([])
    })
})

describe('proxy a la API caída (piloto, tarea 2)', () => {
    // Puerto 9 (discard) en 127.0.0.1: conexión rechazada, como una API caída.
    beforeEach(() => servidorCon({ NUXT_API_BASE_INTERNAL: 'http://127.0.0.1:9' }))

    it('responde 502 problem+json en español, sin URLs internas, y la página sigue cargando', async () => {
        const respuesta = await pedir('/api/v1/portal/quien-soy', { host: 'portal.argosisp.example' })
        expect(respuesta.status).toBe(502)
        expect(respuesta.headers['content-type']).toContain('application/problem+json')
        expect(respuesta.headers['cache-control']).toContain('no-store')
        const problema = JSON.parse(respuesta.cuerpo) as { status: number, title: string, detail: string }
        expect(problema).toMatchObject({ status: 502, title: 'Servicio no disponible' })
        expect(problema.detail).toContain('No pudimos contactar al sistema')
        expect(respuesta.cuerpo).not.toContain('127.0.0.1')

        // El HTML de /corte no depende de la API (se consulta en el navegador).
        expect((await pedir('/corte', { host: 'portal.argosisp.example' })).status).toBe(200)

        // Las políticas salen igual (200, con su texto) y avisan que no se pudo leer la empresa.
        const politica = await pedir('/privacidad', { host: 'portal.argosisp.example' })
        expect(politica.status).toBe(200)
        expect(politica.cuerpo).toContain('Qué datos guardamos')
        expect(politica.cuerpo).toContain('No pudimos cargar los datos de la empresa')
    })
})
