import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import db from '@adonisjs/lucid/services/db'
import { Conflicto, Problema } from '#shared/errores'
import { TEXTOS_IDEMPOTENCIA, type ReservaIdempotencia, type TextosIdempotencia } from '#shared/idempotencia'
import { COOKIE_PORTAL } from '#shared/rutas'
import { ipOrigenDelCliente } from '#portal/ip_origen'
import { CABECERA_IRIS_ACTOR, esTokenIris } from '#integraciones/iris/atencion'

interface RespuestaGuardada {
    status: number
    body: unknown
}

interface FilaIdempotencia {
    id: number
    metodo: string
    ruta: string
    huella: string
    respuesta: RespuestaGuardada | null
    efecto_confirmado_en: Date | null
    /** segundos que faltan para que venza la reserva (≤ 0: vencida) */
    resta_s: number
}

const CLAVE_VALIDA = /^[\x21-\x7E]{1,255}$/

/**
 * Segundos que dura una reserva sin renovar. La instancia dueña la renueva cada `LATIDO_MS`; si
 * el proceso muere (reinicio, caída) deja de renovarla y, vencida, otra petición con la misma
 * clave puede retomarla.
 */
export const VIGENCIA_RESERVA_S = 60
/** cada cuánto la instancia dueña renueva su reserva (4 latidos por vigencia) */
export const LATIDO_MS = 15_000

/** proceso que tiene la reserva (solo diagnóstico; no decide nada) */
const INSTANCIA = `${hostname()}:${process.pid}`.slice(0, 200)

/**
 * Header `Idempotency-Key` en operaciones que mueven dinero o estado.
 *
 * - Sin header: la petición sigue normal.
 * - Primera vez: reserva `(clave, actor)` en `core.idempotency_keys` con una ficha (`token`) y un
 *   vencimiento (`vigente_hasta`) que la instancia renueva mientras la petición vive; ejecuta y
 *   guarda la respuesta 2xx. Si la operación falla sin efecto, libera la reserva para reintentar.
 * - Repetición con la misma ruta y cuerpo: devuelve la respuesta guardada con
 *   `Idempotent-Replayed: true` sin ejecutar nada.
 * - Misma clave con otra ruta u otro cuerpo: 422. Mientras la primera sigue en curso: 409
 *   `idempotencia_en_curso` con `Retry-After`.
 * - Reserva colgada (la petición murió antes de responder): vencida y sin efecto confirmado, la
 *   retoma UNA petición (UPDATE atómico que cambia la ficha). Con efecto confirmado (la acción hizo
 *   COMMIT) y sin respuesta: 409 `idempotencia_sin_respuesta`, nunca se re-ejecuta. Razonamiento
 *   completo en `app/middleware/README.md`.
 * - En multipart, el cuerpo incluye los archivos: campo, nombre, tamaño y sha256 del contenido
 *   (`huellaArchivos`), así que otro archivo con la misma clave también es 422.
 *
 * Rutas de atención de Iris (`cabecerasIris` o `actuarComoVinculado`, Iris 0.7.0 A23): la huella
 * incluye `X-Iris-Actor` (`huellaActorIris`). El replay corre antes de validar las cabeceras, así
 * que la misma clave con otro actor de Iris (otro operador, o el asistente de IA) es 422 y nunca
 * recibe la respuesta guardada del primero.
 *
 * Espacio de claves (semana 3): con usuario autenticado, por `actor_id`. Sin usuario (rutas
 * públicas del portal) se acota por `alcance` (`alcanceAnonimo`): la sesión del portal si trae la
 * cookie, si no la IP de origen; así dos clientes con la misma clave nunca reciben la respuesta
 * guardada del otro.
 */
export default class IdempotenciaMiddleware {
    async handle(
        ctx: HttpContext,
        next: NextFn,
        opciones: {
            actorIris?: boolean
            /** la ruta puede actualizar la respuesta guardada al repetir (`releerRepeticion` de la ruta) */
            releerRepeticion?: (g: RespuestaGuardada) => Promise<RespuestaGuardada | null>
            /** textos de los 409 (`cobro` en `POST /pagos`) */
            textos?: TextosIdempotencia
            /**
             * Rutas `/iptv/*` de Nodo (`contratos/nodo-iptv.md` §4.2, como el contrato Iris §3.1): la misma
             * clave con otro cuerpo responde 409 `clave_reutilizada` en vez de 422
             */
            reutilizada409?: boolean | ((cuerpo: unknown) => boolean)
        } = {},
    ) {
        const clave = ctx.request.header('idempotency-key')
        if (clave === undefined) return next()
        if (!CLAVE_VALIDA.test(clave)) {
            throw new Problema(
                400,
                'idempotency_key_invalida',
                'Idempotency-Key inválida',
                'Debe tener 1 a 255 caracteres ASCII visibles',
            )
        }
        const textos = TEXTOS_IDEMPOTENCIA[opciones.textos ?? 'general']

        const actorId = 'auth' in ctx ? (ctx.auth.user?.id ?? null) : null
        const alcance = actorId === null ? await alcanceAnonimo(ctx) : null
        const metodo = ctx.request.method()
        const ruta = ctx.request.url(true)
        const huella = createHash('sha256')
            .update(`${metodo} ${ruta}\n${JSON.stringify(ctx.request.body() ?? {})}`)
            .update(await huellaArchivos(ctx))
            .update(opciones.actorIris ? huellaActorIris(ctx) : '')
            .digest('hex')

        let reserva: ReservaIdempotencia | null = null
        // la fila puede desaparecer entre el INSERT y la lectura (su dueño la liberó): se reintenta
        for (let intento = 0; intento < 3 && reserva === null; intento++) {
            reserva = await reservar({ clave, actorId, alcance, metodo, ruta, huella })
            if (reserva) break

            const previa = await leerPrevia(clave, actorId, alcance)
            if (!previa) continue
            const con409 =
                typeof opciones.reutilizada409 === 'function'
                    ? opciones.reutilizada409(ctx.request.body() ?? {})
                    : opciones.reutilizada409 === true
            if (previa.huella !== huella && con409) {
                throw new Problema(
                    409,
                    'clave_reutilizada',
                    'Idempotency-Key reutilizada',
                    'La clave ya se usó con otro cuerpo: para otro pedido, usa una clave nueva',
                )
            }
            if (previa.huella !== huella) {
                throw new Problema(
                    422,
                    'idempotency_key_reutilizada',
                    'Idempotency-Key reutilizada',
                    'La clave ya se usó con otra ruta o con otro cuerpo',
                )
            }
            if (previa.respuesta) {
                ctx.response.header('Idempotent-Replayed', 'true')
                const respuesta =
                    (opciones.releerRepeticion && (await opciones.releerRepeticion(previa.respuesta))) ||
                    previa.respuesta
                ctx.response.status(respuesta.status)
                if (respuesta.body === null || respuesta.body === undefined) {
                    return ctx.response.send('')
                }
                return ctx.response.send(respuesta.body)
            }
            if (previa.efecto_confirmado_en !== null) {
                // la acción hizo COMMIT y la respuesta no se guardó: nunca se repite
                throw new Conflicto(
                    textos.sinRespuesta.detalle,
                    'idempotencia_sin_respuesta',
                    textos.sinRespuesta.titulo,
                )
            }
            reserva = await retomar(previa.id, huella)
            if (!reserva) {
                ctx.response.header('Retry-After', String(Math.max(1, Math.ceil(previa.resta_s))))
                throw new Conflicto(textos.enCurso.detalle, 'idempotencia_en_curso', textos.enCurso.titulo)
            }
        }
        if (reserva === null) {
            ctx.response.header('Retry-After', '1')
            throw new Conflicto(textos.enCurso.detalle, 'idempotencia_en_curso', textos.enCurso.titulo)
        }

        ctx.reservaIdempotencia = reserva
        const latido = iniciarLatido(ctx, reserva)
        try {
            await next()
        } catch (error) {
            latido.detener()
            await liberar(reserva).catch((e: unknown) => registrarFallo(ctx, e, 'liberar'))
            throw error
        }
        latido.detener()

        const status = ctx.response.getStatus()
        const respuesta: RespuestaGuardada = { status, body: ctx.response.getBody() ?? null }
        if (status >= 200 && status < 300) {
            const guardadas = await guardar(reserva, respuesta)
            if (guardadas === 0) {
                ctx.logger.warn(
                    { idempotencia_id: reserva.id },
                    'La reserva de Idempotency-Key se retomó antes de guardar la respuesta',
                )
            }
        } else if (!(await liberar(reserva))) {
            // hubo efecto confirmado (otra acción de la petición hizo COMMIT): se guarda tal cual
            await guardar(reserva, respuesta)
        }
    }
}

type DatosReserva = {
    clave: string
    actorId: number | null
    alcance: string | null
    metodo: string
    ruta: string
    huella: string
}

async function reservar(datos: DatosReserva): Promise<ReservaIdempotencia | null> {
    const insertadas = (await db
        .knexQuery()
        .table('core.idempotency_keys')
        .insert({
            clave: datos.clave,
            actor_id: datos.actorId,
            alcance: datos.alcance,
            metodo: datos.metodo,
            ruta: datos.ruta,
            huella: datos.huella,
            instancia: INSTANCIA,
            vigente_hasta: db.knexRawQuery(`now() + make_interval(secs => ?)`, [VIGENCIA_RESERVA_S]),
        })
        .onConflict()
        .ignore()
        .returning(['id', 'token'])) as Array<{ id: number; token: string }>
    const fila = insertadas[0]
    return fila ? { id: Number(fila.id), token: fila.token } : null
}

async function leerPrevia(
    clave: string,
    actorId: number | null,
    alcance: string | null,
): Promise<FilaIdempotencia | null> {
    const fila = (await db
        .from('core.idempotency_keys')
        .where('clave', clave)
        .if(
            actorId === null,
            (q) => q.whereNull('actor_id'),
            (q) => q.where('actor_id', actorId!),
        )
        .if(
            alcance === null,
            (q) => q.whereNull('alcance'),
            (q) => q.where('alcance', alcance!),
        )
        .select(
            'id',
            'metodo',
            'ruta',
            'huella',
            'respuesta',
            'efecto_confirmado_en',
            db.raw('extract(epoch from vigente_hasta - now())::float8 as resta_s'),
        )
        .first()) as FilaIdempotencia | null
    return fila ? { ...fila, resta_s: Number(fila.resta_s) } : null
}

/**
 * Retoma una reserva colgada: un solo UPDATE condicionado, así que de dos peticiones simultáneas
 * solo una cambia la ficha (la otra espera el bloqueo de la fila, vuelve a evaluar el WHERE con
 * la vigencia nueva y no toma nada). Nunca con respuesta guardada ni con efecto confirmado.
 */
async function retomar(id: number, huella: string): Promise<ReservaIdempotencia | null> {
    const filas = (await db
        .knexQuery()
        .table('core.idempotency_keys')
        .where('id', id)
        .where('huella', huella)
        .whereNull('respuesta')
        .whereNull('efecto_confirmado_en')
        .where('vigente_hasta', '<', db.knexRawQuery('now()'))
        .update({
            token: db.knexRawQuery('gen_random_uuid()'),
            reservada_en: db.knexRawQuery('now()'),
            vigente_hasta: db.knexRawQuery(`now() + make_interval(secs => ?)`, [VIGENCIA_RESERVA_S]),
            instancia: INSTANCIA,
            retomas: db.knexRawQuery('retomas + 1'),
        })
        .returning(['id', 'token'])) as Array<{ id: number; token: string }>
    const fila = filas[0]
    return fila ? { id: Number(fila.id), token: fila.token } : null
}

/** Libera la reserva si sigue siendo nuestra y no hubo efecto confirmado. true si la borró. */
async function liberar(reserva: ReservaIdempotencia): Promise<boolean> {
    const borradas = (await db
        .knexQuery()
        .table('core.idempotency_keys')
        .where('id', reserva.id)
        .where('token', reserva.token)
        .whereNull('respuesta')
        .whereNull('efecto_confirmado_en')
        .delete()) as number
    return borradas > 0
}

async function guardar(reserva: ReservaIdempotencia, respuesta: RespuestaGuardada): Promise<number> {
    return (await db
        .knexQuery()
        .table('core.idempotency_keys')
        .where('id', reserva.id)
        .where('token', reserva.token)
        .whereNull('respuesta')
        .update({ respuesta: JSON.stringify(respuesta), completada_en: db.knexRawQuery('now()') })) as number
}

/** Renueva la reserva cada `LATIDO_MS` mientras la petición vive (no bloquea la salida del proceso). */
function iniciarLatido(ctx: HttpContext, reserva: ReservaIdempotencia) {
    let enVuelo = false
    const timer = setInterval(() => {
        if (enVuelo) return
        enVuelo = true
        db.knexQuery()
            .table('core.idempotency_keys')
            .where('id', reserva.id)
            .where('token', reserva.token)
            .whereNull('respuesta')
            .update({
                vigente_hasta: db.knexRawQuery(`now() + make_interval(secs => ?)`, [VIGENCIA_RESERVA_S]),
            })
            .catch((e: unknown) => registrarFallo(ctx, e, 'renovar'))
            .finally(() => {
                enVuelo = false
            })
    }, LATIDO_MS)
    timer.unref()
    return { detener: () => clearInterval(timer) }
}

/** Solo el código del error en el log (nunca el mensaje crudo: puede traer SQL o valores). */
function registrarFallo(ctx: HttpContext, error: unknown, operacion: string) {
    const codigo =
        typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string'
            ? (error as { code: string }).code
            : 'desconocido'
    ctx.logger.error({ operacion, codigo }, 'Falló la reserva de Idempotency-Key')
}

declare module '@adonisjs/core/http' {
    interface HttpContext {
        /** reserva de `Idempotency-Key` de esta petición (middleware `idempotencia`) */
        reservaIdempotencia?: ReservaIdempotencia
    }
}

/**
 * `X-Iris-Actor` en la huella (solo con el token del usuario técnico Iris). Sin la cabecera no
 * agrega nada, así que la huella de las demás peticiones no cambia.
 */
export function huellaActorIris(ctx: HttpContext): string {
    if (!esTokenIris(ctx)) return ''
    const actor = ctx.request.header(CABECERA_IRIS_ACTOR)
    if (actor === undefined) return ''
    return `\niris-actor\n${actor.trim()}`
}

const hash = (texto: string) => createHash('sha256').update(texto).digest('hex').slice(0, 40)

/**
 * Alcance de una petición sin usuario: `sesion:<hash>` de la cookie del portal (`argos_portal`) o
 * `ip:<hash>` de la IP del cliente (`ipOrigenDelCliente` de A5: valida el token del nodo portal si
 * la petición trae uno y entonces cuenta la IP que manda el nodo, no la del nodo; sin token respeta
 * `PORTAL_PROXIES_CONFIABLES`). Este middleware corre antes que el handler, así que es aquí donde
 * se valida el token (401 `nodo_portal_invalido` si no sirve). Solo hashes: ni el token ni la IP
 * quedan en la tabla.
 */
export async function alcanceAnonimo(ctx: HttpContext): Promise<string> {
    const sesion = ctx.request.plainCookie(COOKIE_PORTAL, { encoded: false })
    if (typeof sesion === 'string' && sesion !== '') return `sesion:${hash(sesion)}`
    const ip = (await ipOrigenDelCliente(ctx)) ?? ctx.request.ip()
    return `ip:${hash(ip)}`
}

/**
 * Archivos de un cuerpo multipart en la huella (semana 3, `a5.md:26`): por campo (ordenados), el
 * nombre del cliente, el tamaño y el sha256 del contenido. Vacío si la petición no trae archivos,
 * así la huella de un JSON no cambia.
 */
export async function huellaArchivos(ctx: HttpContext): Promise<string> {
    const porCampo = ctx.request.allFiles()
    const campos = Object.keys(porCampo).sort()
    if (campos.length === 0) return ''
    const partes: string[] = []
    for (const campo of campos) {
        const valor = porCampo[campo]
        const archivos = Array.isArray(valor) ? valor : valor ? [valor] : []
        for (const archivo of archivos) {
            let contenido = 'sin-contenido'
            if (archivo.tmpPath) {
                contenido = createHash('sha256')
                    .update(await readFile(archivo.tmpPath))
                    .digest('hex')
            }
            partes.push(`${campo}\t${archivo.clientName}\t${archivo.size}\t${contenido}`)
        }
    }
    return `\narchivos\n${partes.join('\n')}`
}
