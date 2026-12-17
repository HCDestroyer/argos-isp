import { mensajeErrorSeguro } from '#shared/error_seguro'
import {
    primeraInstalacion,
    tipoPlan,
    ventanasMensuales,
    type DatosWisphub,
    type ObjetoWisphub,
} from '#importacion/origenes/wisphub'

/**
 * Cliente de **solo lectura** de la API REST de WispHub (https://wisphub.net/api-docs/) para el
 * importador. Toda la descarga termina antes de que el importador abra su transacción: un corte a
 * media lectura no deja nada a medias en ArgosIsp (`contratos/importar-otros.md` §4.1).
 *
 * - `Authorization: Api-Key <clave>`; la clave nunca sale en errores ni logs.
 * - Listas paginadas `?limit=&offset=` (`{ count, next, previous, results }`): se avanza por
 *   `offset` hasta `count`.
 * - Reintentos con espera exponencial en red, tiempo agotado, 429 y 5xx (respeta `Retry-After`).
 * - Solo `GET`: este cliente no tiene forma de escribir en WispHub.
 */

export const URL_WISPHUB = 'https://api.wisphub.net'
const LIMITE_PAGINA = 200
const MAX_ESPERA_MS = 60_000

export type CodigoErrorWisphub =
    | 'wisphub_sin_conexion'
    | 'wisphub_clave_invalida'
    | 'wisphub_permiso'
    | 'wisphub_no_disponible'
    | 'wisphub_respuesta_invalida'
    | 'wisphub_sin_desde'
    | 'wisphub_url'

export class ErrorWisphub extends Error {
    constructor(
        readonly codigo: CodigoErrorWisphub,
        message: string,
        readonly status: number | null = null,
    ) {
        super(message)
    }
}

/** Permiso de WispHub que pide cada endpoint (para el mensaje del 403). */
const PERMISOS: Array<[RegExp, string]> = [
    [/^\/api\/clientes\//, 'Lista de Clientes'],
    [/^\/api\/facturas\//, 'Lista de Facturas'],
    [/^\/api\/formas-de-pago\//, 'Formas de Pagos Facturas'],
    [/^\/api\/plan-internet\/(pppoe|queue)\//, 'Planes Internet y Agregar Registros'],
]

export interface ConexionWisphub {
    url: string
    apiKey: string
}

export interface OpcionesClienteWisphub {
    /** pausa entre peticiones (ms); por defecto 200 */
    pausaMs?: number
    timeoutMs?: number
    reintentos?: number
    /** aceptar `http://` (solo el simulado de pruebas) */
    permitirHttp?: boolean
    /** espera inyectable (pruebas) */
    esperar?: (ms: number) => Promise<void>
}

/** Normaliza la URL base: sin barra final ni `/api`; `https` salvo `permitirHttp`. */
export function normalizarUrlWisphub(valor: string, permitirHttp = false): string {
    let url: URL
    try {
        url = new URL(valor.trim() || URL_WISPHUB)
    } catch {
        throw new ErrorWisphub('wisphub_url', 'La URL de WispHub no es válida (ej. https://api.wisphub.net)')
    }
    if (url.protocol !== 'https:' && !(permitirHttp && url.protocol === 'http:')) {
        throw new ErrorWisphub('wisphub_url', 'La URL de WispHub debe empezar con https://')
    }
    if (url.username || url.password || url.search || url.hash) {
        throw new ErrorWisphub('wisphub_url', 'La URL de WispHub no lleva usuario, consulta ni fragmento')
    }
    const ruta = url.pathname.replace(/\/+$/, '').replace(/\/api$/, '')
    return `${url.origin}${ruta}`
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export class ClienteWisphub {
    readonly base: string
    readonly #apiKey: string
    readonly #pausaMs: number
    readonly #timeoutMs: number
    readonly #reintentos: number
    readonly #esperar: (ms: number) => Promise<void>
    /** peticiones hechas (para el reporte y las pruebas) */
    peticiones = 0

    constructor(conexion: ConexionWisphub, opciones: OpcionesClienteWisphub = {}) {
        this.base = normalizarUrlWisphub(conexion.url, opciones.permitirHttp ?? false)
        if (!conexion.apiKey.trim()) {
            throw new ErrorWisphub('wisphub_sin_conexion', 'Falta la clave de API de WispHub')
        }
        this.#apiKey = conexion.apiKey.trim()
        this.#pausaMs = opciones.pausaMs ?? 200
        this.#timeoutMs = opciones.timeoutMs ?? 30_000
        this.#reintentos = opciones.reintentos ?? 5
        this.#esperar = opciones.esperar ?? dormir
    }

    /** `GET /api<ruta>` con su consulta. Devuelve el JSON; 404 → `null`. */
    async get(ruta: string, consulta: Record<string, string | number> = {}): Promise<unknown> {
        const camino = `/api${ruta}`
        const qs = new URLSearchParams(
            Object.entries(consulta).map(([k, v]): [string, string] => [k, String(v)]),
        ).toString()
        const url = `${this.base}${camino}${qs ? `?${qs}` : ''}`
        let ultimo = ''
        for (let intento = 0; intento <= this.#reintentos; intento++) {
            if (this.peticiones > 0 && this.#pausaMs > 0) await this.#esperar(this.#pausaMs)
            this.peticiones++
            let respuesta: Response
            try {
                respuesta = await fetch(url, {
                    method: 'GET',
                    headers: { Authorization: `Api-Key ${this.#apiKey}`, Accept: 'application/json' },
                    signal: AbortSignal.timeout(this.#timeoutMs),
                    redirect: 'error',
                })
            } catch (error) {
                const nombre = (error as Error).name
                ultimo = nombre === 'TimeoutError' ? 'tiempo agotado' : 'sin conexión'
                await this.#esperar(espera(intento, null))
                continue
            }
            if (respuesta.status === 401) {
                throw new ErrorWisphub('wisphub_clave_invalida', 'WispHub rechazó la clave de API (401)', 401)
            }
            if (respuesta.status === 403) {
                const permiso = PERMISOS.find(([re]) => re.test(camino))?.[1]
                throw new ErrorWisphub(
                    'wisphub_permiso',
                    `WispHub negó ${camino} (403)` +
                        (permiso ? `: al usuario de la clave le falta el permiso «${permiso}»` : ''),
                    403,
                )
            }
            if (respuesta.status === 404) return null
            if (respuesta.status === 429 || respuesta.status >= 500) {
                ultimo = `HTTP ${respuesta.status}`
                await respuesta.body?.cancel()
                await this.#esperar(espera(intento, respuesta.headers.get('retry-after')))
                continue
            }
            if (!respuesta.ok) {
                throw new ErrorWisphub(
                    'wisphub_respuesta_invalida',
                    `WispHub respondió ${respuesta.status} a ${camino}`,
                    respuesta.status,
                )
            }
            try {
                return await respuesta.json()
            } catch {
                throw new ErrorWisphub('wisphub_respuesta_invalida', `WispHub no devolvió JSON en ${camino}`)
            }
        }
        throw new ErrorWisphub(
            'wisphub_no_disponible',
            `WispHub no respondió ${camino} tras ${this.#reintentos + 1} intentos (${ultimo})`,
        )
    }

    /** Todas las páginas de una lista (`results`), avanzando por `offset` hasta `count`. */
    async lista(ruta: string, consulta: Record<string, string | number> = {}): Promise<ObjetoWisphub[]> {
        const todos: ObjetoWisphub[] = []
        let offset = 0
        for (;;) {
            const pagina = await this.get(ruta, { ...consulta, limit: LIMITE_PAGINA, offset })
            const { results, count } = paginaValida(pagina, ruta)
            todos.push(...results)
            offset += results.length
            if (results.length === 0 || offset >= count) return todos
        }
    }
}

function paginaValida(pagina: unknown, ruta: string): { results: ObjetoWisphub[]; count: number } {
    const p = pagina as { results?: unknown; count?: unknown } | null
    if (!p || !Array.isArray(p.results) || typeof p.count !== 'number') {
        throw new ErrorWisphub(
            'wisphub_respuesta_invalida',
            `WispHub devolvió en ${ruta} una lista sin "results" y "count" (formato no documentado)`,
        )
    }
    const results = p.results.filter(
        (r): r is ObjetoWisphub => !!r && typeof r === 'object' && !Array.isArray(r),
    )
    return { results, count: p.count }
}

function espera(intento: number, retryAfter: string | null): number {
    const segundos = retryAfter ? Number(retryAfter) : Number.NaN
    if (Number.isFinite(segundos) && segundos >= 0) return Math.min(segundos * 1000, MAX_ESPERA_MS)
    return Math.min(500 * 2 ** intento, MAX_ESPERA_MS)
}

export interface OpcionesDescarga {
    /** primer día de facturas (YYYY-MM-DD); por defecto la `fecha_instalacion` más antigua */
    desde?: string | null
    /** último día (YYYY-MM-DD); por defecto hoy (UTC) */
    hasta?: string | null
    /** avance para la consola */
    alAvanzar?: (mensaje: string) => void
}

/** Lee todo lo que el importador usa de WispHub (`contratos/importar-otros.md` §4.1). */
export async function descargarWisphub(
    cliente: ClienteWisphub,
    opciones: OpcionesDescarga = {},
): Promise<DatosWisphub & { desde: string; hasta: string }> {
    const avisar = opciones.alAvanzar ?? (() => {})
    const clientes = await cliente.lista('/clientes/')
    avisar(`WispHub: ${clientes.length} servicios`)
    const planes = await cliente.lista('/plan-internet/')
    const planesDetalle: ObjetoWisphub[] = []
    for (const p of planes) {
        const tipo = tipoPlan(p.tipo)
        if (!tipo) continue
        try {
            const detalle = await cliente.get(`/plan-internet/${tipo}/${String(p.id)}/`)
            planesDetalle.push(
                detalle && typeof detalle === 'object'
                    ? { ...(detalle as ObjetoWisphub), id: p.id, tipo: p.tipo }
                    : { id: p.id, tipo: p.tipo, error: 'no encontrado (404)' },
            )
        } catch (error) {
            if (!(error instanceof ErrorWisphub) || error.codigo !== 'wisphub_permiso') throw error
            planesDetalle.push({ id: p.id, tipo: p.tipo, error: mensajeErrorSeguro(error) })
        }
    }
    avisar(`WispHub: ${planes.length} planes`)
    const routers = await cliente.lista('/router/')
    const zonas = await cliente.lista('/zonas/')
    let formasPago: ObjetoWisphub[] = []
    try {
        formasPago = await cliente.lista('/formas-de-pago/')
    } catch (error) {
        // solo da nombres que ya vienen en cada factura: sin el permiso se sigue
        if (!(error instanceof ErrorWisphub) || error.codigo !== 'wisphub_permiso') throw error
    }

    const hasta = opciones.hasta ?? new Date().toISOString().slice(0, 10)
    const desde = opciones.desde ?? primeraInstalacion(clientes)
    if (!desde) {
        throw new ErrorWisphub(
            'wisphub_sin_desde',
            'No hay fecha_instalacion en los clientes de WispHub: indique desde cuándo traer facturas (--desde=AAAA-MM-DD)',
        )
    }
    const facturas: ObjetoWisphub[] = []
    for (const [inicio, fin] of ventanasMensuales(desde, hasta)) {
        facturas.push(
            ...(await cliente.lista('/facturas/', {
                fecha_emision__range_0: inicio,
                fecha_emision__range_1: fin,
            })),
        )
    }
    avisar(`WispHub: ${facturas.length} facturas desde ${desde}`)
    return { clientes, planes, planesDetalle, routers, zonas, formasPago, facturas, desde, hasta }
}

/** Prueba la conexión: una página de un elemento de `/clientes/`. */
export async function probarWisphub(
    cliente: ClienteWisphub,
): Promise<{ servicios: number; latencia_ms: number }> {
    const inicio = Date.now()
    const pagina = await cliente.get('/clientes/', { limit: 1, offset: 0 })
    const { count } = paginaValida(pagina, '/clientes/')
    return { servicios: count, latencia_ms: Date.now() - inicio }
}
