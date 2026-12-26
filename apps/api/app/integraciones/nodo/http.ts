import { crearFetchSeguro } from '#integraciones/destino_seguro'
import { permiteHttpNodo } from '#integraciones/nodo/configuracion'
import { DETALLE_EMPRESA_DEMO, esEmpresaDemo } from '#shared/empresa_demo'
import { randomUUID } from 'node:crypto'
import { Problema } from '#shared/errores'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { cabecerasFirmadas } from '#integraciones/horus/firma'
import type { ConfigNodo } from '#integraciones/nodo/configuracion'

/**
 * HTTP Argos → Nodo (`contratos/nodo-iptv.md` §3): Bearer con el token de sistema, firma v1
 * (`X-Webhook-Id`, `X-Webhook-Timestamp`, `X-Webhook-Signature: v1=<hex HMAC-SHA256 de "timestamp.cuerpo">`)
 * con el secreto que generó Nodo y, en lo que cambia algo, `Idempotency-Key = X-Webhook-Id`. Sin
 * redirecciones. Nunca escribe en el log el cuerpo (puede llevar la contraseña de TV).
 */

export const TIMEOUT_NODO_MS = 10_000

/** `fetch` hacia Nodo (las pruebas lo reemplazan para contar o cortar llamadas). */
/** destino validado con DNS y conexión fijada (INF-16, `#integraciones/destino_seguro`) */
const fetchNodoSeguro = crearFetchSeguro(permiteHttpNodo)
let fetchNodo: typeof fetch = fetchNodoSeguro

export function fijarFetchNodo(fn?: typeof fetch) {
    fetchNodo = fn ?? fetchNodoSeguro
}

export interface PeticionNodo {
    metodo: 'GET' | 'PUT' | 'POST' | 'DELETE'
    /** relativa a la URL base: `/integracion/abonados/12` */
    ruta: string
    /** cuerpo JSON ya serializado (lo que se firma); null = sin cuerpo */
    cuerpo: string | null
    /** `X-Webhook-Id`; el mismo en cada reintento. Por defecto uno nuevo */
    webhookId?: string
}

export type RespuestaNodo =
    | {
          tipo: 'respuesta'
          status: number
          texto: string
          json: unknown
          /** segundos de `Retry-After` (número o fecha HTTP), o null */
          retryAfterS: number | null
      }
    | { tipo: 'sin_conexion'; error: string }

/** Lee `Retry-After` en segundos (entero o fecha HTTP). */
export function leerRetryAfter(valor: string | null, ahora = new Date()): number | null {
    if (!valor) return null
    const texto = valor.trim()
    if (/^\d+$/.test(texto)) return Number(texto)
    const fecha = Date.parse(texto)
    if (Number.isNaN(fecha)) return null
    return Math.max(0, Math.ceil((fecha - ahora.getTime()) / 1000))
}

export async function llamarNodo(config: ConfigNodo, peticion: PeticionNodo): Promise<RespuestaNodo> {
    // empresa de demostración (`#shared/empresa_demo`): ni lecturas ni escrituras a Nodo
    if (await esEmpresaDemo(config.empresaId)) return { tipo: 'sin_conexion', error: DETALLE_EMPRESA_DEMO }
    if (!config.urlBase || !config.token || !config.secretoSalida) {
        return { tipo: 'sin_conexion', error: 'El conector con Nodo no tiene URL, token o secreto de firma' }
    }
    const id = peticion.webhookId ?? randomUUID()
    const cuerpo = peticion.cuerpo ?? ''
    const cabeceras: Record<string, string> = {
        ...cabecerasFirmadas(config.secretoSalida, id, cuerpo),
        accept: 'application/json, application/problem+json',
        authorization: `Bearer ${config.token}`,
    }
    if (peticion.cuerpo === null) delete cabeceras['content-type']
    if (peticion.metodo !== 'GET') cabeceras['idempotency-key'] = id
    try {
        const respuesta = await fetchNodo(`${config.urlBase}${peticion.ruta}`, {
            method: peticion.metodo,
            headers: cabeceras,
            body: peticion.cuerpo ?? undefined,
            signal: AbortSignal.timeout(TIMEOUT_NODO_MS),
            redirect: 'error',
        })
        const texto = await respuesta.text().catch(() => '')
        let json: unknown = null
        try {
            json = texto ? JSON.parse(texto) : null
        } catch {
            json = null
        }
        return {
            tipo: 'respuesta',
            status: respuesta.status,
            texto,
            json,
            retryAfterS: leerRetryAfter(respuesta.headers.get('retry-after')),
        }
    } catch (fallo) {
        const causa = (fallo as { cause?: { code?: string } }).cause?.code
        return {
            tipo: 'sin_conexion',
            error:
                (fallo as Error).name === 'TimeoutError'
                    ? `Nodo no respondió en ${TIMEOUT_NODO_MS / 1000} s`
                    : `Sin conexión con Nodo: ${causa ?? mensajeErrorSeguro(fallo)}`,
        }
    }
}

/** Cómo se lee una respuesta de Nodo (§3, 0.4.1). */
export type LecturaRespuesta = 'entregado' | 'reintentar' | 'rechazado'

export function leerStatus(status: number): LecturaRespuesta {
    if (status >= 200 && status < 300) return 'entregado'
    if (status === 408 || status === 429 || status >= 500) return 'reintentar'
    return 'rechazado'
}

/** `code` del problem+json de Nodo (o el final de `type`), si viene. */
export function codigoProblema(json: unknown): string | null {
    if (!json || typeof json !== 'object' || Array.isArray(json)) return null
    const p = json as { code?: unknown; type?: unknown }
    if (typeof p.code === 'string' && p.code) return p.code.slice(0, 100)
    if (typeof p.type === 'string' && p.type) {
        const fin = p.type.split(/[:/#]/).filter(Boolean).pop()
        if (fin && fin !== 'about' && fin !== 'blank') return fin.slice(0, 100)
    }
    return null
}

/** Texto corto de la respuesta para guardar o mostrar, sin la contraseña si se pasa. */
export function resumenRespuesta(status: number, texto: string, ocultar: Array<string | null> = []): string {
    let detalle = texto.slice(0, 500)
    for (const secreto of ocultar) if (secreto) detalle = detalle.split(secreto).join('***')
    return `HTTP ${status}${detalle ? `: ${detalle}` : ''}`.slice(0, 600)
}

// ── Errores de las lecturas síncronas (GET) ───────────────────────────────────────────────────

/** 503: el conector de la empresa está apagado o incompleto. */
export class NodoNoConfigurado extends Problema {
    constructor(detalle = 'La empresa no tiene el conector con Nodo encendido y completo') {
        super(503, 'nodo_no_configurado', 'Nodo no configurado', detalle)
    }
}

/** 502: Nodo no respondió, respondió 5xx, 408 o 429. Repetir más tarde puede servir. */
export class NodoNoDisponible extends Problema {
    readonly retryAfterS: number | null
    constructor(detalle: string, retryAfterS: number | null = null) {
        super(502, 'nodo_no_disponible', 'Nodo no disponible', detalle)
        this.retryAfterS = retryAfterS
    }
}

/** 502: Nodo rechazó la llamada (4xx distinto de 408 y 429). Repetir igual no sirve. */
export class NodoRechazo extends Problema {
    readonly statusNodo: number
    readonly codigoNodo: string | null
    constructor(statusNodo: number, codigoNodo: string | null, detalle: string) {
        super(502, 'nodo_rechazo', 'Nodo rechazó la llamada', detalle)
        this.statusNodo = statusNodo
        this.codigoNodo = codigoNodo
    }
}

/** GET a Nodo que devuelve el JSON o lanza `NodoNoDisponible` / `NodoRechazo`. */
export async function leerDeNodo<T>(config: ConfigNodo, ruta: string): Promise<T> {
    const r = await llamarNodo(config, { metodo: 'GET', ruta, cuerpo: null })
    if (r.tipo === 'sin_conexion') throw new NodoNoDisponible(r.error)
    const lectura = leerStatus(r.status)
    if (lectura === 'entregado') return r.json as T
    if (lectura === 'reintentar') {
        throw new NodoNoDisponible(resumenRespuesta(r.status, r.texto), r.retryAfterS)
    }
    throw new NodoRechazo(r.status, codigoProblema(r.json), resumenRespuesta(r.status, r.texto))
}
