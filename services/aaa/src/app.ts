import Fastify, { LogController, type FastifyInstance, type FastifyReply } from 'fastify'
import { ErrorAccounting, normalizarAccounting, type ColaAccounting } from './accounting.ts'
import { credencialValida, identificadorValido } from './autenticacion.ts'
import { descifrar } from './cifrado.ts'
import { ErrorSinFuentes, type ResolutorServicios } from './fuentes.ts'
import { construirReply, type OpcionesPerfil } from './perfil.ts'
import { CABECERA_NAS, MOTIVO_NAS_DISTINTO, nasPermitido, routerDelNas, type ModoNas } from './nas.ts'
import { leerAtributos } from './radius.ts'
import { idDerivado, idEntrante, idNuevo } from './request_id.ts'
import { esLapida, ESTADOS_RECHAZADOS } from './servicio.ts'
import { MetricasAaa, scrapeAutorizado, type ResultadoAutorizacion } from './metricas.ts'
import type { UltimoConocido } from './ultimo_conocido.ts'

/**
 * Servicio aaa: endpoints que llama FreeRADIUS (`freeradius/mods-enabled/rest`, `body = 'json'`).
 *
 * Código HTTP → rcode de rlm_rest: 200 con JSON → updated; 204 → ok; 401 → reject; 404 → notfound;
 * 5xx → fail. `sites-enabled/default` rechaza en notfound/fail, así que:
 *   activo / limitado / suspendido → 200 con `control:Cleartext-Password` + atributos `reply:`
 *   retirado, pendiente_instalacion → 401 (el log dice el motivo; `contratos/instalacion.md` §3)
 *   otro NAS registrado             → 401 `nas_distinto` (RADIUS-9, `nas.ts`) con RADIUS_NAS_MODO=rechazar,
 *                                    salvo `permitir_otros_nas`; con `registrar` solo queda constancia
 *   inexistente (o lápida)         → 404
 *   error de Redis y del respaldo  → modo degradado: 200/401/404 con el último perfil conocido
 *                                    (`ultimo_conocido.ts`); sin él, o con AAA_DEGRADADO=rechazar → 503
 */

export interface DependenciasApp {
    resolutor: ResolutorServicios
    claveSecretos: Buffer
    perfil: OpcionesPerfil
    logLevel?: string
    /** Destino del log (pruebas); por defecto stdout. */
    logStream?: { write(linea: string): void }
    /** Estado de Redis para /health (no bloquea: sin Redis se autoriza por el respaldo). */
    redisListo?: () => boolean
    /** Cola de accounting (BullMQ `aaa-accounting`). Sin ella `/aaa/accounting` responde 503. */
    cola?: ColaAccounting
    /** Tiempo máximo para encolar (rlm_rest espera 2 s en accounting). */
    encolarTimeoutMs?: number
    /** Contadores de `/metrics` (uno por proceso) */
    metricas?: MetricasAaa
    /** `METRICS_TOKEN`: si está, `/metrics` exige `Authorization: Bearer <token>` */
    metricasToken?: string
    /** Último perfil conocido (el mismo que usa el resolutor): solo para `/metrics` y `/health`. */
    ultimoConocido?: UltimoConocido
    /**
     * `AAA_REST_TOKEN` (`autenticacion.ts`): si está, `/aaa/*` exige `Authorization: Bearer <token>`
     * (lo manda FreeRADIUS) y responde 401 sin ella. Sin él, `/aaa/*` queda abierto (se avisa al arrancar).
     */
    restToken?: string
    /**
     * `RADIUS_NAS_MODO` (RADIUS-9): `rechazar` responde Access-Reject a otro NAS; `registrar` (por defecto)
     * solo encola el job `nas_distinto` y sigue como siempre.
     */
    nasModo?: ModoNas
}

/** Cuerpo máximo: un paquete RADIUS cabe en 4096 bytes; en el JSON de rlm_rest, en pocos KiB. */
export const LIMITE_CUERPO = 64 * 1024

/** Código HTTP de `/aaa/authorize` → resultado de la métrica (mismo mapeo que hace rlm_rest). */
function resultadoAutorizacion(status: number): ResultadoAutorizacion {
    if (status === 200) return 'accept'
    if (status === 401) return 'reject'
    if (status === 404) return 'notfound'
    return 'error'
}

class TiempoAgotado extends Error {}

function conLimite<T>(promesa: Promise<T>, ms: number): Promise<T> {
    let temporizador: NodeJS.Timeout | undefined
    const limite = new Promise<never>((_, rechazar) => {
        temporizador = setTimeout(() => rechazar(new TiempoAgotado(`sin respuesta en ${ms} ms`)), ms)
    })
    return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador))
}

function problema(reply: FastifyReply, status: number, title: string, detail?: string): FastifyReply {
    return reply
        .code(status)
        .type('application/problem+json; charset=utf-8')
        .send({ type: 'about:blank', title, status, ...(detail ? { detail } : {}) })
}

export function crearApp(deps: DependenciasApp): FastifyInstance {
    const app = Fastify({
        logger: {
            level: deps.logLevel ?? 'info',
            base: { servicio: 'aaa' },
            ...(deps.logStream ? { stream: deps.logStream } : {}),
            // El cuerpo nunca se registra (trae User-Password en PAP); por si alguien lo agrega:
            redact: [
                'req.body',
                'body',
                'req.headers.authorization',
                '*.User-Password',
                '*.CHAP-Password',
                '*.Cleartext-Password',
            ],
        },
        bodyLimit: LIMITE_CUERPO,
        // Una línea propia por autorización en lugar de dos por petición. La etiqueta del id va aquí:
        // con `logController`, Fastify 5 ignora `requestIdLogLabel` de nivel superior (salía `reqId`).
        logController: new LogController({ disableRequestLogging: true, requestIdLogLabel: 'request_id' }),
        // `request_id` en cada línea (`request_id.ts`): el de `X-Request-Id` si es válido (FreeRADIUS lo
        // manda) o uno nuevo; en las rutas de RADIUS sin cabecera se cambia por el derivado del paquete.
        requestIdHeader: false,
        genReqId: (req) => idEntrante(req.headers['x-request-id']) ?? idNuevo(),
    })
    const metricas = deps.metricas ?? new MetricasAaa()

    app.decorateRequest('requestId', '')
    app.decorateRequest('sinCredencial', false)
    app.addHook('onRequest', async (req, reply) => {
        req.requestId = req.id
        reply.header('x-request-id', req.id)
        // Solo FreeRADIUS llama a /aaa/*: sin su credencial no se lee el cuerpo ni se toca Redis.
        if (req.url.startsWith('/aaa/') && !credencialValida(deps.restToken, req.headers.authorization)) {
            req.sinCredencial = true
            req.log.warn(
                { ip: req.ip, ruta: req.url.slice(0, 64) },
                'aaa: petición sin credencial de FreeRADIUS',
            )
            return problema(
                reply.header('www-authenticate', 'Bearer'),
                401,
                'Credencial de FreeRADIUS inválida',
            )
        }
    })

    // El cuerpo ya está leído: sin `X-Request-Id`, el id sale del paquete (estable por sesión).
    app.addHook('preHandler', async (req, reply) => {
        if (!req.routeOptions.url?.startsWith('/aaa/')) return
        if (idEntrante(req.headers['x-request-id'])) return
        const derivado = idDerivado(leerAtributos(req.body))
        if (!derivado) return
        req.requestId = derivado
        req.log = app.log.child({ request_id: derivado })
        reply.log = req.log
        reply.header('x-request-id', derivado)
    })

    app.addHook('onResponse', async (req, reply) => {
        // Una petición sin credencial no es una autorización (no cuenta como Reject).
        if (req.routeOptions.url === '/aaa/authorize' && !req.sinCredencial) {
            metricas.autorizacion(resultadoAutorizacion(reply.statusCode), reply.elapsedTime / 1000)
        }
    })

    app.get('/metrics', async (req, reply) => {
        if (!scrapeAutorizado(deps.metricasToken, req.headers.authorization)) {
            return problema(reply, 401, 'Token de métricas inválido')
        }
        return reply.type('text/plain; version=0.0.4; charset=utf-8').send(
            metricas.exponer({
                redisArriba: deps.redisListo ? deps.redisListo() : false,
                ...(deps.ultimoConocido
                    ? {
                          ultimoConocido: {
                              registros: deps.ultimoConocido.tamano,
                              espejoEn: deps.ultimoConocido.ultimoEspejo,
                          },
                      }
                    : {}),
            }),
        )
    })

    // 200 también en modo degradado: aaa sigue respondiendo a FreeRADIUS (el vigía no debe declararlo
    // caído). El modo se ve aquí y en `argosisp_aaa_degradado`.
    app.get('/health', async () => ({
        status: 'ok',
        servicio: 'aaa',
        redis: deps.redisListo ? (deps.redisListo() ? 'ok' : 'caido') : 'desconocido',
        modo: metricas.enDegradado ? 'degradado' : 'normal',
        ...(deps.ultimoConocido ? { ultimo_conocido: deps.ultimoConocido.tamano } : {}),
    }))

    app.post('/aaa/authorize', async (req, reply) => {
        const inicio = performance.now()
        const atributos = leerAtributos(req.body)
        const usuario = atributos.get('User-Name')
        const nas = atributos.get('NAS-IP-Address') ?? atributos.get('NAS-IPv6-Address')
        if (!usuario) {
            req.log.warn({ nas }, 'authorize sin User-Name')
            return reply.code(404).send()
        }
        if (!identificadorValido(usuario)) {
            // Más de 253 bytes o caracteres de control: no lo manda un NAS por FreeRADIUS. Ni Redis ni la API.
            req.log.warn(
                { nas, usuario: usuario.slice(0, 64), largo: usuario.length },
                'authorize: User-Name inválido',
            )
            return reply.code(404).send()
        }

        let resuelto
        try {
            resuelto = await deps.resolutor.resolver(usuario, { requestId: req.requestId })
        } catch (e) {
            const sinPerfil = e instanceof ErrorSinFuentes && e.motivo === 'sin_perfil'
            if (metricas.degradado(sinPerfil ? 'sin_perfil' : 'desactivado')) {
                req.log.error({ error: (e as Error).message }, 'modo degradado: inicio')
            }
            req.log.error(
                {
                    usuario,
                    nas,
                    modo: 'degradado',
                    resultado: sinPerfil ? 'sin_perfil' : 'desactivado',
                    error: (e as Error).message,
                },
                sinPerfil
                    ? 'authorize: sin Redis ni API y sin último perfil conocido; se rechaza'
                    : 'authorize: sin Redis ni respaldo',
            )
            return problema(reply, 503, 'Fuente de servicios no disponible')
        }
        const { registro, origen, errorRedis, degradado } = resuelto
        const ms = Math.round((performance.now() - inicio) * 10) / 10
        if (degradado) {
            if (metricas.degradado('perfil')) {
                req.log.error({ error: degradado.error }, 'modo degradado: inicio')
            }
            req.log.warn(
                {
                    usuario,
                    nas,
                    modo: 'degradado',
                    perfil_visto_en: new Date(degradado.vistoEn).toISOString(),
                    perfil_edad_s: Math.round((Date.now() - degradado.vistoEn) / 1000),
                    error: degradado.error,
                },
                'authorize: modo degradado, último perfil conocido',
            )
        } else {
            const periodo = metricas.normal()
            if (periodo) {
                req.log.warn(
                    {
                        desde: new Date(periodo.desde).toISOString(),
                        duracion_s: Math.round((Date.now() - periodo.desde) / 1000),
                        atendidas: periodo.atendidas,
                        origen,
                    },
                    'modo degradado: fin',
                )
            }
            if (errorRedis)
                req.log.warn({ usuario, error: errorRedis }, 'Redis no respondió; se usó el respaldo')
        }

        if (registro === null || esLapida(registro)) {
            req.log.info({ usuario, nas, origen, resultado: 'inexistente', ms }, 'authorize')
            return reply.code(404).send()
        }
        // RADIUS-9: el NAS que pregunta (cliente RADIUS de FreeRADIUS) debe ser el router del servicio. En
        // modo `registrar` solo se deja constancia y la autorización sigue como siempre.
        const nasRouterId = routerDelNas(req.headers[CABECERA_NAS])
        if (!nasPermitido(nasRouterId, registro)) {
            const modo = deps.nasModo ?? 'registrar'
            req.log.warn(
                {
                    usuario,
                    nas,
                    nas_router_id: nasRouterId,
                    origen,
                    servicio_id: registro.servicio_id,
                    router_id: registro.router_id,
                    resultado: modo === 'rechazar' ? 'rechazado' : 'registrado',
                    motivo: MOTIVO_NAS_DISTINTO,
                    modo,
                    ms,
                },
                'authorize: NAS distinto del router del servicio',
            )
            // A `audit.red` por la cola del worker; sin esperar (la respuesta no depende de que se registre).
            deps.cola
                ?.registrarNasDistinto?.({
                    tipo: MOTIVO_NAS_DISTINTO,
                    user_ppp: usuario,
                    nas_ip: nas ?? null,
                    nas_router_id: nasRouterId!,
                    servicio_id: registro.servicio_id,
                    router_id: registro.router_id,
                    evento_en: new Date().toISOString(),
                    request_id: req.requestId,
                    modo,
                })
                .catch((e: unknown) =>
                    req.log.warn({ error: (e as Error).message }, 'authorize: nas_distinto sin registrar'),
                )
            if (modo === 'rechazar') return reply.code(401).send()
        }
        if (ESTADOS_RECHAZADOS.includes(registro.estado)) {
            // Retirado, o pendiente de instalación: el CPE ya puede estar configurado, pero no navega
            // hasta que `servicios.activar_instalacion` reescribe el registro como activo.
            req.log.info(
                {
                    usuario,
                    nas,
                    origen,
                    servicio_id: registro.servicio_id,
                    resultado: registro.estado,
                    motivo:
                        registro.estado === 'pendiente_instalacion'
                            ? 'servicio pendiente de instalación'
                            : 'servicio retirado',
                    ms,
                },
                'authorize',
            )
            return reply.code(401).send()
        }

        let password: string
        try {
            password = descifrar(registro.pass_ppp, deps.claveSecretos)
        } catch (e) {
            req.log.error(
                { usuario, servicio_id: registro.servicio_id, error: (e as Error).message },
                'authorize: pass_ppp',
            )
            return problema(reply, 500, 'No se pudo descifrar pass_ppp')
        }

        const { reply: atributosReply, avisos } = construirReply(registro, deps.perfil)
        for (const aviso of avisos) req.log.warn({ usuario, servicio_id: registro.servicio_id }, aviso)

        const cuerpo: Record<string, string | number> = { 'control:Cleartext-Password': password }
        for (const [nombre, valor] of Object.entries(atributosReply)) cuerpo[`reply:${nombre}`] = valor

        req.log.info(
            {
                usuario,
                nas,
                origen,
                servicio_id: registro.servicio_id,
                estado: registro.estado,
                rate_limit: atributosReply['Mikrotik-Rate-Limit'],
                resultado: 'aceptado',
                ms,
            },
            'authorize',
        )
        return reply.code(200).type('application/json').send(cuerpo)
    })

    app.post('/aaa/post-auth', async (req, reply) => {
        // Solo en Access-Reject (sites-enabled/default), no bloqueante: registra el rechazo. Un Accept
        // no pasa por aquí (la línea `authorize` ya lo registra).
        const atributos = leerAtributos(req.body)
        req.log.info(
            {
                usuario: atributos.get('User-Name'),
                nas: atributos.get('NAS-IP-Address') ?? atributos.get('NAS-IPv6-Address'),
                resultado: 'rechazado',
                causa: atributos.get('Module-Failure-Message') ?? null,
            },
            'post-auth',
        )
        return reply.code(204).send()
    })

    app.post('/aaa/accounting', async (req, reply) => {
        // 204 → ok → FreeRADIUS contesta Accounting-Response. 503 → fail → sin respuesta y el NAS
        // reintenta: solo cuando no se pudo encolar (el paquete no se pierde).
        const inicio = performance.now()
        const atributos = leerAtributos(req.body)
        let registro
        try {
            registro = normalizarAccounting(atributos)
        } catch (e) {
            if (!(e instanceof ErrorAccounting)) throw e
            // Paquete inservible: se confirma igual para que el NAS no lo reintente sin fin.
            req.log.warn(
                {
                    usuario: atributos.get('User-Name'),
                    nas: atributos.get('NAS-IP-Address'),
                    error: e.message,
                },
                'accounting descartado',
            )
            metricas.accounting(atributos.get('Acct-Status-Type') ?? 'desconocido', 'descartado')
            return reply.code(204).send()
        }
        if (!deps.cola) return problema(reply, 503, 'Cola de accounting no configurada')
        // RADIUS-9: el worker compara este router con el del servicio y con el de `nas_ip` (`nas.ts`).
        const nasRouterId = routerDelNas(req.headers[CABECERA_NAS])
        try {
            // El worker de la API usa este `request_id` en `audit.*` y en los eventos de la sesión.
            await conLimite(
                deps.cola.encolar({
                    ...registro,
                    request_id: req.requestId,
                    ...(nasRouterId !== null ? { nas_router_id: nasRouterId } : {}),
                }),
                deps.encolarTimeoutMs ?? 1500,
            )
        } catch (e) {
            req.log.error(
                {
                    usuario: registro.user_ppp,
                    nas: registro.nas_ip,
                    tipo: registro.tipo,
                    error: (e as Error).message,
                },
                'accounting: no se pudo encolar',
            )
            metricas.accounting(registro.tipo, 'error')
            return problema(reply, 503, 'Cola de accounting no disponible')
        }
        req.log.info(
            {
                usuario: registro.user_ppp || undefined,
                nas: registro.nas_ip,
                tipo: registro.tipo,
                sesion: registro.acct_session_id || undefined,
                ms: Math.round((performance.now() - inicio) * 10) / 10,
            },
            'accounting',
        )
        metricas.accounting(registro.tipo, 'encolado')
        return reply.code(204).send()
    })

    app.setNotFoundHandler((_req, reply) => problema(reply, 404, 'No encontrado'))
    app.setErrorHandler((error: { statusCode?: number; message: string }, req, reply) => {
        const status = error.statusCode && error.statusCode < 500 ? error.statusCode : 500
        if (status >= 500) req.log.error({ error: error.message }, 'error no controlado')
        return problema(
            reply,
            status,
            status >= 500 ? 'Error interno' : 'Petición inválida',
            status < 500 ? error.message : undefined,
        )
    })

    return app
}

declare module 'fastify' {
    interface FastifyRequest {
        /** `request_id` de los logs y de las llamadas a la API (`request_id.ts`). */
        requestId: string
        /** `/aaa/*` rechazada por falta de `AAA_REST_TOKEN` (no cuenta en las métricas de autorización). */
        sinCredencial: boolean
    }
}
