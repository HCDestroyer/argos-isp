import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/** = `COOKIE_SESION_PANEL` de `#shared/rutas` (aquí sin importar: corre en todas las peticiones). */
const COOKIE_SESION_PANEL = 'argos_sesion'

/**
 * Cabeceras de seguridad de todas las respuestas de la API (auditoría de seguridad 2026-12,
 * NUC-4). Corre en `server.use` (también en 404 y errores), antes del handler:
 *
 * - `X-Content-Type-Options: nosniff`: el navegador no adivina el tipo (un JSON o un archivo subido
 *   nunca se interpreta como HTML o script).
 * - `Referrer-Policy: no-referrer`: una página servida por la API (pasarela de prueba, archivos) no
 *   filtra su URL a otros sitios.
 * - `Cache-Control: no-store` en peticiones con credenciales (`Authorization` o la cookie del
 *   panel): datos personales y de cobro no quedan en cachés del navegador ni de proxies. El handler
 *   que pone su propio `Cache-Control` (logos con `ETag`, reportes) lo reemplaza.
 * - `X-Frame-Options: DENY` y `Content-Security-Policy: frame-ancestors 'none'` en toda respuesta
 *   (auditoría de seguridad 2026-12, índice: páginas HTML de la API): ninguna página, PDF ni archivo
 *   de la API se mete en un iframe ajeno (clickjacking sobre «Pagar» de la pasarela de prueba). El
 *   panel muestra los PDF desde una URL `blob:`, así que no le afecta. El handler que pone su propia
 *   CSP (logos SVG, adjuntos con `sandbox`) la reemplaza.
 * - Una respuesta HTML (hoy la página de la pasarela falsa, `GET /pasarela/falsa/:cobro`; mañana la que
 *   haya) sale con `CSP_HTML`: nada se carga ni se ejecuta, estilos en línea sí, sin iframes. Se decide
 *   al terminar el handler, por su `Content-Type`.
 *
 * No cambia ningún cuerpo ni estado; solo agrega cabeceras que el handler no puso.
 */
export function aplicarCabecerasSeguridad(ctx: HttpContext): void {
    const r = ctx.response
    r.safeHeader('X-Content-Type-Options', 'nosniff')
    r.safeHeader('Referrer-Policy', 'no-referrer')
    r.safeHeader('X-Frame-Options', 'DENY')
    r.safeHeader('Content-Security-Policy', CSP_BASE)
    if (conCredenciales(ctx)) r.safeHeader('Cache-Control', 'no-store')
}

/** CSP de toda respuesta de la API (JSON, PDF, archivos): solo prohíbe los iframes. */
export const CSP_BASE = "frame-ancestors 'none'"

/**
 * CSP de una página HTML servida por la API: sin scripts ni recursos (`default-src 'none'`), estilos
 * en línea (la pasarela de prueba usa `style=""`), sin `<base>` ni iframes. Sin `form-action`: el
 * formulario de la pasarela de prueba termina en un 303 al portal (otro origen), y Chrome aplica
 * `form-action` también a esa redirección.
 */
export const CSP_HTML = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    "base-uri 'none'",
    "frame-ancestors 'none'",
].join('; ')

/** Tras el handler: si respondió HTML con la CSP de base, la cambia por `CSP_HTML`. */
export function ajustarCspHtml(ctx: HttpContext): void {
    const r = ctx.response
    const tipo = String(r.getHeader('content-type') ?? '')
    if (!/^\s*text\/html\b/i.test(tipo)) return
    if (r.getHeader('content-security-policy') === CSP_BASE) r.header('Content-Security-Policy', CSP_HTML)
}

function conCredenciales(ctx: HttpContext): boolean {
    if (ctx.request.header('authorization')) return true
    const cookies = ctx.request.header('cookie') ?? ''
    return cookies.split(';').some((c) => c.trim().startsWith(`${COOKIE_SESION_PANEL}=`))
}

export default class CabecerasSeguridadMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        aplicarCabecerasSeguridad(ctx)
        await next()
        ajustarCspHtml(ctx)
    }
}
