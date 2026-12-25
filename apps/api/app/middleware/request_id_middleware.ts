import { randomUUID } from 'node:crypto'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import {
    CANALES_HTTP,
    contextoCliente,
    esCanal,
    type Canal,
    type ContextoAccion,
    type OrigenIris,
    type ViaActuacion,
} from '#shared/contexto'

const ID_VALIDO = /^[A-Za-z0-9._:-]{1,128}$/

/**
 * Toma `X-Request-Id` (o genera un UUID), lo devuelve en la respuesta y deja en el ctx
 * `requestId` y `contextoAccion()`, que arma el `ContextoAccion` para las acciones de dominio:
 * actor = usuario autenticado (`token` si entró con un token de API; sistema si es anónimo), canal = header `X-Canal` (por defecto `panel` con la cookie del panel y `api` en lo demás).
 *
 * `X-Canal` solo puede declarar un canal de HTTP (`CANALES_HTTP`: panel, portal, api, ia). Los
 * internos (`cron`, `worker`, `webhook`, `interno`, `consola`) los ponen los workers, crons y la
 * consola, que no pasan por aquí, o la ruta con `contextoAccion('<canal>')`; con el token interno
 * (`InternoMiddleware`) el header también los admite. Un valor no permitido se ignora y queda el
 * canal por defecto: un cliente no puede hacerse pasar por un proceso del sistema en la auditoría.
 *
 * Log de acceso (pedido de A6): al terminar cada petición, una línea `info` con `request_id`,
 * `metodo`, `ruta` (el patrón de la ruta, p. ej. `/api/v1/servicios/:id`, nunca la URL con datos;
 * null si no hubo ruta), `status` y `duracion_ms`. Sin cuerpo, query ni headers. El logger de la
 * petición lleva `request_id` (mismo nombre que en `audit.*` y en el stream de eventos).
 */
export default class RequestIdMiddleware {
    handle(ctx: HttpContext, next: NextFn) {
        const entrante = ctx.request.header('x-request-id')
        const requestId = entrante && ID_VALIDO.test(entrante) ? entrante : randomUUID()
        const canalHeader = ctx.request.header('x-canal')
        const canalDeclarado: Canal | null = esCanal(canalHeader) ? canalHeader : null

        ctx.requestId = requestId
        ctx.response.header('X-Request-Id', requestId)
        ctx.logger = ctx.logger.child({ request_id: requestId })
        registrarAcceso(ctx)
        ctx.contextoAccion = (canalForzado?: Canal): ContextoAccion => {
            const usuario = 'auth' in ctx ? ctx.auth.user : undefined
            const guard = usuario !== undefined ? ctx.auth.authenticatedViaGuard : undefined
            // Iris 0.6.0 §7.1: con `X-Iris-Actor` ya validado, el canal sale del actor de Iris
            // Iris 0.14.2: `sistema` (lecturas sin persona) audita con canal `sistema`
            const canalIris: Canal | null = ctx.iris
                ? ctx.iris.actor === 'asistente_ia'
                    ? 'ia'
                    : ctx.iris.actor === 'sistema'
                      ? 'sistema'
                      : 'api'
                : null
            // Iris 0.7.0 (A23): la ruta pidió actuar como el usuario vinculado y el middleware
            // `actuarComoVinculado` ya lo resolvió; canal `api`, la vía queda en la auditoría
            const canal = canalPermitido(canalDeclarado, ctx.autenticadoInterno === true)
            const vinculada = ctx.actuacionVinculada
            if (vinculada) {
                return {
                    actor: { tipo: 'usuario', id: vinculada.usuarioId },
                    canal: canalForzado ?? 'api',
                    requestId,
                    ...(ctx.empresa
                        ? { empresaId: ctx.empresa.activa, empresasPermitidas: ctx.empresa.permitidas }
                        : {}),
                    ...(ctx.iris ? { iris: ctx.iris } : {}),
                    via: vinculada.via,
                    ...(ctx.reservaIdempotencia ? { idempotencia: ctx.reservaIdempotencia } : {}),
                }
            }
            return {
                actor: usuario
                    ? { tipo: guard === 'tokens' ? 'token' : 'usuario', id: usuario.id }
                    : { tipo: 'sistema', id: null },
                // la cookie del panel implica canal `panel` si no llega `X-Canal`
                canal: canalForzado ?? canalIris ?? canal ?? (guard === 'panel' ? 'panel' : 'api'),
                requestId,
                ...(guard === 'tokens' && ctx.auth.use('tokens').token
                    ? { tokenApiId: Number(ctx.auth.use('tokens').token!.id) }
                    : {}),
                ...((guard === 'api' || guard === 'panel') && sesionDe(ctx, guard) !== null
                    ? { sesionId: sesionDe(ctx, guard) }
                    : {}),
                // multiempresa: empresa activa y alcance (middleware `empresa`, rutas con sesión)
                ...(ctx.empresa
                    ? { empresaId: ctx.empresa.activa, empresasPermitidas: ctx.empresa.permitidas }
                    : {}),
                ...(ctx.iris ? { iris: ctx.iris } : {}),
                ...(ctx.reservaIdempotencia ? { idempotencia: ctx.reservaIdempotencia } : {}),
            }
        }
        ctx.contextoCliente = (clienteId: number, canalForzado: Canal = 'portal'): ContextoAccion => ({
            ...contextoCliente(clienteId, requestId, canalForzado),
            ...(ctx.reservaIdempotencia ? { idempotencia: ctx.reservaIdempotencia } : {}),
        })

        return next()
    }
}

/** Id de la sesión de login (`core.auth_access_tokens.id`) del guard `api` o `panel`, o null. */
function sesionDe(ctx: HttpContext, guard: 'api' | 'panel'): number | null {
    const identificador = ctx.auth.use(guard).user?.currentAccessToken?.identifier
    const id = Number(identificador)
    return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** Canal de `X-Canal` que se respeta: uno de HTTP, o cualquiera con el token interno; si no, null. */
export function canalPermitido(declarado: Canal | null, interno: boolean): Canal | null {
    if (declarado === null) return null
    if (interno || (CANALES_HTTP as readonly string[]).includes(declarado)) return declarado
    return null
}

/** Escribe la línea de acceso cuando la respuesta termina de enviarse (o se corta la conexión). */
export function registrarAcceso(ctx: HttpContext) {
    const inicio = process.hrtime.bigint()
    const metodo = ctx.request.method()
    const respuesta = ctx.response.response
    let escrito = false
    const escribir = () => {
        if (escrito) return
        escrito = true
        const duracion = Number(process.hrtime.bigint() - inicio) / 1e6
        ctx.logger.info(
            {
                request_id: ctx.requestId,
                metodo,
                ruta: ctx.route?.pattern ?? null,
                status: respuesta.statusCode,
                duracion_ms: Math.round(duracion * 10) / 10,
            },
            'petición',
        )
    }
    respuesta.once('finish', escribir)
    respuesta.once('close', escribir)
}

declare module '@adonisjs/core/http' {
    interface HttpContext {
        requestId: string
        /** La petición trae el token interno válido (lo marca `InternoMiddleware`). */
        autenticadoInterno?: boolean
        /**
         * Cabeceras `X-Iris-Actor` y `X-Iris-Conversacion` ya validadas (solo con el token de Iris en
         * las rutas de §7; `exigirCabecerasIris`). `contextoAccion()` las lleva a `ctx.iris`.
         */
        iris?: OrigenIris
        /**
         * Actuación vinculada ya resuelta (middleware `actuarComoVinculado`, solo en las rutas que
         * la declaran): `contextoAccion()` audita al usuario vinculado con esta vía.
         */
        actuacionVinculada?: { usuarioId: number; via: ViaActuacion }
        /** Contexto para `DomainAction.execute`. `canalForzado` lo usan rutas de un canal fijo (portal, interno). */
        contextoAccion(canalForzado?: Canal): ContextoAccion
        /** actor `cliente` (portal autenticado; la sesión ya se verificó), canal `portal` por defecto */
        contextoCliente(clienteId: number, canalForzado?: Canal): ContextoAccion
    }
}
