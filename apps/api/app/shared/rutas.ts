import type { HttpContext } from '@adonisjs/core/http'
import type { VineValidator } from '@vinejs/vine'
import type { Infer, SchemaTypes } from '@vinejs/vine/types'
import type { EsquemaJson } from '#shared/openapi/esquemas'
import type { TextosIdempotencia } from '#shared/idempotencia'
import { NoImplementado, Problema } from '#shared/errores'
import { limpiarErroresEnValor } from '#shared/error_seguro'
import type { Permiso } from '#core/permisos'
import { esPermisoActuacionVinculada, type PermisoActuacionVinculada } from '#core/actuacion_vinculada'
import {
    esRespuestaJson,
    esTokenIris,
    exigirActorSistemaIris,
    exigirCabecerasIris,
    ocultarDocumentoIris,
} from '#integraciones/iris/atencion'

/**
 * Registro de rutas de la API. Cada ruta se declara una sola vez con su validador VineJS, su
 * permiso y su schema de respuesta; de aquí salen tanto el router de AdonisJS
 * (`start/routes.ts`) como el OpenAPI (`node ace openapi:generate`).
 *
 * Si una ruta no tiene `handler`, responde 501 Problem (después de autenticar, autorizar y validar).
 */

export const PREFIJO_API = '/api/v1'

export type MetodoHttp = 'get' | 'post' | 'put' | 'delete'

/**
 * - `sesion`: Bearer de login, token de API o cookie `HttpOnly` del panel (con CSRF) + permiso del ACL.
 * - `interno`: Bearer con el token propio del servicio (aaa, coa, WireGuard; `#middleware/interno_middleware`) o `INTERNAL_TOKEN`.
 * - `portal`: cookie de sesión del portal del cliente (`argos_portal`). El router no monta
 *   middleware: el handler la exige con `exigirSesionPortal` (A5); el OpenAPI declara el esquema
 *   `portal` y su 401.
 * - `publico`: sin autenticación (login, portal por IP).
 */
export type Seguridad = 'sesion' | 'interno' | 'portal' | 'publico'

/** Nombre de la cookie de sesión del portal (esquema de seguridad `portal` del OpenAPI). */
export const COOKIE_PORTAL = 'argos_portal'

/** Cookie `HttpOnly` de la sesión del panel (esquema `panel`; `app/core/auth/sesion_panel.ts`). */
export const COOKIE_SESION_PANEL = 'argos_sesion'

type ValidadorVine = VineValidator<SchemaTypes, any>
type Salida<V> = V extends VineValidator<infer S, any> ? Infer<S> : undefined

export interface EntradaHandler<C, Q> {
    cuerpo: C
    query: Q
    params: Record<string, number | string>
}

export interface RespuestaRuta {
    /**
     * `303`: redirección (See Other). El handler devuelve `redirigir(url)`; `despachar` pone
     * `Location` y el status. Sin `esquema` ni `contenido`; el OpenAPI declara la cabecera `Location`.
     */
    status: 200 | 201 | 202 | 204 | 303
    descripcion: string
    /** schema JSON de la respuesta exitosa; omitir con 204, 303 o con `contenido` binario */
    esquema?: EsquemaJson
    /**
     * Tipo de contenido de la respuesta. Por defecto `application/json`. Un tipo binario
     * (`application/pdf`, `text/csv`, `image/png`…) se declara con `{ type: string, format: binary }`
     * y no lleva `esquema`.
     */
    contenido?: string
    /**
     * Respuesta con `ETag`: el handler puede devolver `sinCambios()` cuando `If-None-Match`
     * coincide y la ruta responde 304 sin cuerpo. El OpenAPI declara el 304.
     */
    etag?: boolean
}

/**
 * Cuerpo `multipart/form-data`: los campos de texto los valida el validador VineJS de `cuerpo`
 * (y salen en el OpenAPI); los archivos se leen en el handler con `ctx.request.file(nombre)`.
 */
export interface CuerpoMultipart {
    /** campo → descripción del archivo (se declara `format: binary`) */
    archivos: Record<string, string>
    /** archivos que pueden faltar (por defecto todos son obligatorios) */
    archivosOpcionales?: string[]
}

export interface DefinicionRuta<
    VC extends ValidadorVine | undefined = undefined,
    VQ extends ValidadorVine | undefined = undefined,
> {
    metodo: MetodoHttp
    /** relativa a `/api/v1`, con parámetros estilo AdonisJS: `/servicios/:id/suspender` */
    ruta: string
    /** operationId del OpenAPI (camelCase, único) */
    operacion: string
    resumen: string
    descripcion?: string
    /** tag del OpenAPI (agrupa en la documentación) */
    etiqueta: string
    /** por defecto `sesion` */
    seguridad?: Seguridad
    /** permiso del ACL; obligatorio con `seguridad: 'sesion'` salvo `null` explícito (p. ej. `/me`) */
    permiso: Permiso | null
    /**
     * Permisos que también abren la ruta si falta `permiso` (se prueba primero `permiso`). El handler
     * sabe cuál se concedió por `ctx.permisoConcedido` y puede acotar lo que deja hacer con él
     * (p. ej. «Certificar ahora» con `pagos.elegir_certificacion`, `contratos/certificacion-en-caja.md`).
     */
    permisosAlternos?: readonly Permiso[]
    cuerpo?: VC
    /** el cuerpo llega como `multipart/form-data` (con archivos) en vez de JSON */
    multipart?: CuerpoMultipart
    query?: VQ
    /** schemas de parámetros de ruta; por defecto `:id` y `:xxxId` son enteros positivos */
    parametros?: Record<string, EsquemaJson>
    respuesta: RespuestaRuta
    /**
     * acepta `Idempotency-Key`; `'obligatoria'`: sin el header responde 400
     * `idempotency_key_requerida` (operaciones que llaman otros sistemas, p. ej. Iris)
     */
    idempotente?: boolean | 'obligatoria'
    /**
     * Al repetir una `Idempotency-Key` ya completada, en vez de la respuesta guardada tal cual, la que
     * devuelva esta función a partir de ella (p. ej. un `202 en_proceso` que ya terminó → `200` con el
     * estado final, contrato Iris 0.9.0 §12.2). `null`: la guardada.
     */
    releerRepeticion?: (guardada: {
        status: number
        body: unknown
    }) => Promise<{ status: number; body: unknown } | null>
    /**
     * Textos de los 409 de `Idempotency-Key` (`#shared/idempotencia`): `cobro` en `POST /pagos`
     * («Este cobro todavía se está registrando…»). Por defecto los generales; el `type` no cambia.
     */
    textosIdempotencia?: TextosIdempotencia
    /**
     * La misma `Idempotency-Key` con otro cuerpo responde `409 clave_reutilizada` (y no `422
     * idempotency_key_reutilizada`) cuando esta función dice que sí para el cuerpo de la petición. Las
     * rutas firmadas de Nodo siempre; `aprovisionar` de Iris solo con `iptv` (0.17.0, `contratos/nodo-iptv.md` §7).
     */
    reutilizada409Si?: (cuerpo: unknown) => boolean
    /** la edición exige `version` y puede responder 409 */
    versionada?: boolean
    /**
     * Con `seguridad: 'sesion'` y `permiso: null`: también responde a un nodo portal remoto con su
     * `X-Argos-Nodo-Token` válido, sin sesión (contrato `nodo-portal.md`; hoy solo `GET /version`).
     */
    nodoPortal?: boolean
    /** tiene límite de peticiones y puede responder 429 con `Retry-After` */
    limitada?: boolean
    /**
     * Llamada de Nodo (IPTV) firmada (`contratos/nodo-iptv.md` §3): con sesión, exige `X-Empresa-Id` y la
     * firma v1 con el secreto de entrada del conector de esa empresa, antes de autorizar e idempotencia
     * (`#integraciones/nodo/firma_entrante`). Para las rutas `/iptv/*`.
     */
    firmaNodo?: boolean
    /**
     * Ruta de pagos y atención del contrato Iris 0.6.0 §7: con el token de Iris exige
     * `X-Iris-Actor` y `X-Iris-Conversacion` (`400 cabecera_iris_requerida`) y las lleva al contexto
     * y a la auditoría (`#integraciones/iris/atencion`). Una función decide por petición (p. ej. solo
     * con el filtro `telefono`). `'opcional'` (contrato Iris 0.8.0, lecturas que Iris también hace
     * sin conversación): si faltan las dos no hay 400; si viene alguna, se validan las dos y van al
     * contexto igual. Otros actores no las necesitan.
     */
    cabecerasIris?: boolean | 'opcional' | ((ctx: HttpContext) => boolean)
    /**
     * La huella de `Idempotency-Key` incluye `X-Iris-Actor` sin exigir las cabeceras de §7 (contrato Iris
     * 0.14.0 §3.10: `…/cambiar` y `…/no-recuperado`): la misma clave con otro actor es 422.
     */
    huellaActorIris?: boolean
    /**
     * Iris 0.7.0 (A23): con el token de Iris y `X-Iris-Actor: usuario:<id>`, la acción corre y se
     * audita como el usuario de Argos vinculado (`#core/actuacion_vinculada`). Debe ser igual a
     * `permiso` y estar en `PERMISOS_ACTUACION_VINCULADA`; implica `cabecerasIris: true`. Ninguna
     * otra ruta puede declararlo (el router falla al arrancar).
     */
    actuarComoVinculado?: PermisoActuacionVinculada
    /**
     * Contrato Iris 0.14.2 §7.1: la ruta acepta `X-Iris-Actor: sistema` (lectura sin persona, sin
     * `X-Iris-Conversacion` ni `X-Iris-Contacto`; canal de auditoría `sistema`). Solo las rutas de
     * `RUTAS_ACTOR_SISTEMA` (`#integraciones/iris/atencion`); en cualquier otra, `sistema` responde
     * `403 actor_no_permitido` (`422` en una escritura).
     */
    actorSistemaIris?: true
    /**
     * La ruta resuelve `X-Iris-Actor` ella misma, con su propio orden de errores (directorio de
     * clientes, contrato Iris 0.20.0 §16.3: `sistema` es `403 actor_no_permitido` también en un
     * `POST`). `despachar` no aplica entonces la regla general de `actorSistemaIris`; la acción la
     * aplica y audita el rechazo.
     */
    actorIrisPropio?: true
    /**
     * El cuerpo y la query no se validan antes del handler: el handler recibe el cuerpo crudo y la
     * acción lo valida (con el mismo validador u otras reglas) **dentro** de su ejecución, para que un
     * `422` quede auditado y salga en el orden de errores que fija el contrato (directorio de clientes,
     * §16.3 y §16.7). El validador declarado sigue documentando el OpenAPI.
     */
    validarEnHandler?: true
    /**
     * Gancho que corre después de autenticar, autorizar e idempotencia, pero **antes** de validar
     * cuerpo y query con VineJS. Para el límite de peticiones: un cuerpo inválido (422) también
     * consume el cupo. Si lanza, ni se valida ni corre el handler.
     */
    antes?: (ctx: HttpContext) => Promise<void>
    handler?: (ctx: HttpContext, entrada: EntradaHandler<Salida<VC>, Salida<VQ>>) => Promise<unknown>
}

/** Ruta ya normalizada (tipos borrados) para montar en el router y generar el OpenAPI. */
export type Ruta = DefinicionRuta<ValidadorVine | undefined, ValidadorVine | undefined>

/**
 * Revisa la declaración `actuarComoVinculado` de una ruta (la llama el router al montar y el
 * generador del OpenAPI): solo con un permiso de `PERMISOS_ACTUACION_VINCULADA`, igual al permiso
 * de la ruta, con sesión y con `cabecerasIris: true`.
 */
export function validarActuacionVinculada(ruta: Ruta): void {
    if (ruta.actuarComoVinculado === undefined) return
    const p = ruta.actuarComoVinculado
    if (!esPermisoActuacionVinculada(p)) {
        throw new Error(`${ruta.operacion}: actuarComoVinculado no admite ${String(p)}`)
    }
    if (ruta.permiso !== p) {
        throw new Error(`${ruta.operacion}: actuarComoVinculado (${p}) debe ser el permiso de la ruta`)
    }
    if ((ruta.seguridad ?? 'sesion') !== 'sesion' || ruta.cabecerasIris !== true) {
        throw new Error(`${ruta.operacion}: actuarComoVinculado exige seguridad sesion y cabecerasIris: true`)
    }
}

/** ¿La huella de `Idempotency-Key` incluye `X-Iris-Actor`? (rutas de atención de Iris). */
export function idempotenciaPorActorIris(ruta: Ruta): boolean {
    return (
        Boolean(ruta.cabecerasIris) || ruta.actuarComoVinculado !== undefined || ruta.huellaActorIris === true
    )
}

/** Ayuda de tipos: infiere cuerpo y query del handler a partir de los validadores. */
export function definirRuta<
    VC extends ValidadorVine | undefined = undefined,
    VQ extends ValidadorVine | undefined = undefined,
>(definicion: DefinicionRuta<VC, VQ>): Ruta {
    return definicion as unknown as Ruta
}

/** Parámetros enteros por convención: `id` o terminados en `Id`. */
export function esParametroEntero(nombre: string): boolean {
    return nombre === 'id' || nombre.endsWith('Id')
}

export function parametrosDeRuta(ruta: string): string[] {
    return [...ruta.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!)
}

const REDIRECCION = Symbol('redireccion')

/** Resultado de un handler con `respuesta.status: 303`. */
export interface Redireccion {
    readonly [REDIRECCION]: string
}

/** Lo devuelve el handler de una ruta 303: `return redirigir(urlDeRetorno)`. */
export function redirigir(url: string): Redireccion {
    return { [REDIRECCION]: url }
}

const SIN_CAMBIOS = Symbol('sin_cambios')

/** Lo devuelve el handler de una ruta con `respuesta.etag` cuando `If-None-Match` coincide (304). */
export function sinCambios(): { readonly [SIN_CAMBIOS]: true } {
    return { [SIN_CAMBIOS]: true }
}

/** ¿El `If-None-Match` de la petición incluye este ETag (sin comillas)? */
export function etagCoincide(ctx: HttpContext, etag: string): boolean {
    const cabecera = ctx.request.header('if-none-match')
    if (!cabecera) return false
    if (cabecera.trim() === '*') return true
    return cabecera
        .split(',')
        .map((valor) => valor.trim().replace(/^W\//, '').replace(/^"|"$/g, ''))
        .includes(etag)
}

function esRedireccion(valor: unknown): valor is Redireccion {
    return typeof valor === 'object' && valor !== null && REDIRECCION in valor
}

export function esStatusRedireccion(status: number): boolean {
    return status >= 300 && status < 400
}

/** Ejecuta el gancho `antes`, la validación y el handler (o 501) para una ruta montada. */
export async function despachar(ruta: Ruta, ctx: HttpContext) {
    if (ruta.idempotente === 'obligatoria' && !ctx.request.header('idempotency-key')) {
        throw new Problema(
            400,
            'idempotency_key_requerida',
            'Falta Idempotency-Key',
            'Esta operación exige el header Idempotency-Key',
        )
    }
    // Iris 0.14.2 §7.1: `X-Iris-Actor: sistema` solo en la lista cerrada (403/422/400 si no); las rutas
    // con `actorIrisPropio` lo resuelven ellas (directorio, 0.20.0 §16.3)
    if (!ruta.actorIrisPropio) exigirActorSistemaIris(ctx, ruta.actorSistemaIris === true)
    if (ruta.cabecerasIris === 'opcional') {
        exigirCabecerasIris(ctx, { opcional: true })
    } else if (typeof ruta.cabecerasIris === 'function' ? ruta.cabecerasIris(ctx) : ruta.cabecerasIris) {
        exigirCabecerasIris(ctx)
    }
    if (ruta.antes) await ruta.antes(ctx)
    // multipart: `request.body()` trae los campos de texto; los archivos van por `request.file()`
    const cuerpo = ruta.validarEnHandler
        ? ctx.request.body()
        : ruta.cuerpo
          ? await ruta.cuerpo.validate(ctx.request.body())
          : undefined
    const query = ruta.validarEnHandler
        ? ctx.request.qs()
        : ruta.query
          ? await ruta.query.validate(ctx.request.qs())
          : undefined
    if (!ruta.handler) throw new NoImplementado()

    const resultado = await ruta.handler(ctx, { cuerpo, query, params: ctx.params })
    const { status } = ruta.respuesta
    if (esStatusRedireccion(status)) {
        if (!esRedireccion(resultado)) {
            throw new Error(`${ruta.operacion}: una ruta ${status} debe devolver redirigir(url)`)
        }
        return ctx.response.redirect().status(status).toPath(resultado[REDIRECCION])
    }
    if (
        ruta.respuesta.etag &&
        typeof resultado === 'object' &&
        resultado !== null &&
        SIN_CAMBIOS in resultado
    ) {
        ctx.response.status(304)
        return ctx.response.send('')
    }
    // una descarga binaria por rango (206, `Range`) la decide el handler (`/respaldos/:id/descarga`)
    const parcial =
        status === 200 && ruta.respuesta.contenido !== undefined && ctx.response.getStatus() === 206
    if (!parcial) ctx.response.status(status)
    if (status === 204) return ctx.response.send('')
    if (!ruta.respuesta.contenido && esRespuestaJson(resultado)) {
        // ningún texto de error con SQL sale por la API, tampoco el de filas viejas guardadas antes
        // del filtro (`#shared/error_seguro`; las de `audit.*` no se pueden reescribir)
        const seguro = limpiarErroresEnValor(resultado)
        // contrato Iris 0.6.0 §1.1: el usuario técnico Iris nunca recibe el documento del cliente
        if (esTokenIris(ctx)) return ocultarDocumentoIris(seguro)
        return seguro
    }
    return resultado
}
