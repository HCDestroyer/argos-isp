import { createHash, timingSafeEqual } from 'node:crypto'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import { NoAutenticado, Prohibido } from '#shared/errores'

function digest(valor: string): Buffer {
    return createHash('sha256').update(valor).digest()
}

function igual(a: string, b: string): boolean {
    return timingSafeEqual(digest(a), digest(b))
}

/**
 * Token propio de cada servicio (INF-11, auditoría de seguridad 2026-12): comprometer uno solo abre
 * sus rutas, no todo `/internal`. Cada uno se lee de su variable (`INTERNAL_TOKEN_<SERVICIO>`) en
 * cada petición; vacía = ese servicio todavía usa el compartido.
 */
export const SERVICIOS_INTERNOS = {
    aaa: {
        variable: 'INTERNAL_TOKEN_AAA',
        rutas: ['GET /api/v1/internal/aaa/servicio', 'POST /api/v1/internal/aaa/servicios'],
    },
    coa: {
        variable: 'INTERNAL_TOKEN_COA',
        rutas: ['GET /api/v1/internal/aaa/servicio', 'GET /api/v1/internal/corte/configuracion'],
    },
    wireguard: {
        variable: 'INTERNAL_TOKEN_WIREGUARD',
        rutas: ['GET /api/v1/internal/wireguard/peers', 'POST /api/v1/internal/wireguard/estado'],
    },
} as const

export type ServicioInterno = keyof typeof SERVICIOS_INTERNOS

/** Rutas que solo usa la consola (`argosisp nodo-portal`, dentro del contenedor de la API). */
const RUTAS_DE_SERVICIO = new Set<string>(Object.values(SERVICIOS_INTERNOS).flatMap((s) => s.rutas))

/** Avisos del token compartido ya dados en este proceso (uno por ruta, para no llenar el log). */
const avisados = new Set<string>()

export function reiniciarAvisosTokenCompartido() {
    avisados.clear()
}

/** Rutas de servicio a las que ya se entró con el token compartido en este proceso (pruebas). */
export function avisosTokenCompartido(): string[] {
    return [...avisados]
}

/**
 * Endpoints `/api/v1/internal/*`: `Authorization: Bearer <token>`.
 *
 * - El token de un servicio (`INTERNAL_TOKEN_AAA`, `_COA`, `_WIREGUARD`) solo abre las rutas de ese
 *   servicio; en otra ruta responde 403.
 * - `INTERNAL_TOKEN` (el compartido de antes) sigue abriendo todo hasta la próxima versión, para no
 *   cortar un `aaa` o `coa` en otro servidor que aún lo tenga. En una ruta de servicio deja un aviso en
 *   el log (una vez por ruta y proceso). La consola (`argosisp nodo-portal`) lo sigue usando: vive solo
 *   en el contenedor de la API.
 */
export default class InternoMiddleware {
    handle(ctx: HttpContext, next: NextFn) {
        const header = ctx.request.header('authorization') ?? ''
        const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : ''
        if (!token) throw new NoAutenticado('Se requiere el token interno')
        const ruta = `${ctx.request.method()} ${ctx.route?.pattern ?? ctx.request.url()}`
        const compartido = env.get('INTERNAL_TOKEN')

        for (const [nombre, servicio] of Object.entries(SERVICIOS_INTERNOS) as Array<
            [ServicioInterno, (typeof SERVICIOS_INTERNOS)[ServicioInterno]]
        >) {
            const propio = (process.env[servicio.variable] ?? '').trim()
            // igual al compartido no es un token propio: se trata como el compartido (no recorta la consola)
            if (!propio || propio === compartido || !igual(token, propio)) continue
            if (!(servicio.rutas as readonly string[]).includes(ruta)) {
                throw new Prohibido(`El token del servicio ${nombre} no abre esta ruta interna`)
            }
            ctx.autenticadoInterno = true
            ctx.servicioInterno = nombre
            return next()
        }

        if (!igual(token, compartido)) throw new NoAutenticado('Se requiere el token interno')
        if (RUTAS_DE_SERVICIO.has(ruta) && !avisados.has(ruta)) {
            avisados.add(ruta)
            logger.warn(
                { ruta },
                'Un servicio usa el token interno compartido (INTERNAL_TOKEN): deja de valer para aaa, coa y ' +
                    'WireGuard en la próxima versión. Dale su token propio (INTERNAL_TOKEN_AAA, _COA o _WIREGUARD; ' +
                    '`argosisp actualizar` los genera)',
            )
        }
        ctx.autenticadoInterno = true
        return next()
    }
}

declare module '@adonisjs/core/http' {
    interface HttpContext {
        /** servicio que entró con su token propio (INF-11); ausente con el compartido */
        servicioInterno?: ServicioInterno
    }
}
