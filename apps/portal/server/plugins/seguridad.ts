/**
 * CSP de cada página HTML con el nonce de su petición (PORTAL-5): `render:html` lo pone solo en
 * los scripts que emite Nuxt (`marcarScriptsDeNuxt`) y `render:response` manda la cabecera. Sin
 * `X-Powered-By`. En desarrollo no se pone CSP (Vite inyecta scripts y websockets).
 *
 * Orden: el módulo de modo de color agrega su script en su propio `render:html`; Nitro registra
 * los plugins de los módulos antes que los de `server/plugins`, así que este corre después y
 * también lo marca (lo comprueban `tests/servidor/portal.test.ts` y `tests/e2e/csp.spec.ts`).
 */
export default defineNitroPlugin((nitroApp) => {
    nitroApp.hooks.hook('render:html', (partes, { event }) => {
        if (import.meta.dev) {
            return
        }
        const nonce = crearNonce()
        event.context.cspNonce = nonce
        marcarScriptsDeNuxt(partes, nonce)
    })
    nitroApp.hooks.hook('render:response', (respuesta, { event }) => {
        if (import.meta.dev || typeof respuesta.body !== 'string') {
            return
        }
        const nonce = typeof event.context.cspNonce === 'string' ? event.context.cspNonce : crearNonce()
        respuesta.headers = { ...respuesta.headers, 'Content-Security-Policy': cspConNonce(nonce) }
    })
    // El renderer de Nuxt pone `X-Powered-By: Nuxt`: se quita justo antes de responder.
    nitroApp.hooks.hook('beforeResponse', (event) => {
        removeResponseHeader(event, 'x-powered-by')
    })
})
