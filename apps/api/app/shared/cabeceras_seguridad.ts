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
 *
 * No cambia ningún cuerpo ni estado; solo agrega cabeceras que el handler no puso.
 */
export function aplicarCabecerasSeguridad(ctx: HttpContext): void {
    const r = ctx.response
    r.safeHeader('X-Content-Type-Options', 'nosniff')
    r.safeHeader('Referrer-Policy', 'no-referrer')
    if (conCredenciales(ctx)) r.safeHeader('Cache-Control', 'no-store')
}

function conCredenciales(ctx: HttpContext): boolean {
    if (ctx.request.header('authorization')) return true
    const cookies = ctx.request.header('cookie') ?? ''
    return cookies.split(';').some((c) => c.trim().startsWith(`${COOKIE_SESION_PANEL}=`))
}

export default class CabecerasSeguridadMiddleware {
    handle(ctx: HttpContext, next: NextFn) {
        aplicarCabecerasSeguridad(ctx)
        return next()
    }
}
