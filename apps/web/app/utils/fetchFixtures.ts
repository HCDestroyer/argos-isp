/**
 * `fetch` falso para el modo fixtures (`NUXT_PUBLIC_USE_FIXTURES=true`).
 *
 * Se pasa a `createApiClient({ fetch })`, así que el resto del panel usa el mismo cliente
 * tipado de `@argosisp/contracts` con o sin backend. Las rutas se declaran como
 * `'MÉTODO /api/v1/recurso/:id'` en `apps/web/fixtures/index.ts`.
 */

/** Origen ficticio: openapi-fetch necesita una URL absoluta para construir el `Request`. */
export const ORIGEN_FIXTURES = 'http://fixtures.argosisp.local'

export interface SolicitudFixture {
    metodo: string
    ruta: string
    params: Record<string, string>
    query: URLSearchParams
    headers: Headers
    /** Cuerpo JSON ya parseado, o `null` si no hay. */
    cuerpo: unknown
    /** Token de la sesión: el Bearer recibido o, sin él, el de la cookie de sesión simulada. */
    token: string | null
    /** El token vino de la cookie de sesión (`credentials: 'include'`), no de `Authorization`. */
    porCookie: boolean
}

export interface RespuestaFixture {
    status: number
    /** JSON, o `Uint8Array` para responder un archivo (p. ej. un PDF) tal cual. */
    cuerpo?: unknown
    /** Por defecto `application/json`, o `application/problem+json` si `status >= 400`. */
    contentType?: string
    /** Cabeceras extra (p. ej. `Retry-After` de un 429). */
    headers?: Record<string, string>
}

export type ManejadorFixture = (solicitud: SolicitudFixture) => RespuestaFixture | Promise<RespuestaFixture>

export type RutasFixture = Record<string, ManejadorFixture>

export interface OpcionesFetchFixtures {
    /** Latencia simulada en milisegundos (0 en pruebas). */
    demoraMs?: number
    /**
     * Cookie `argos_sesion` simulada (la `HttpOnly` que pone la API): el navegador la manda con
     * `credentials: 'include'` y el JavaScript del panel nunca la ve.
     */
    cookieSesion?: () => string | null
}

interface RutaCompilada {
    metodo: string
    segmentos: string[]
    manejador: ManejadorFixture
}

function compilarRutas(rutas: RutasFixture): RutaCompilada[] {
    return Object.entries(rutas).map(([clave, manejador]) => {
        const [metodo = '', patron = ''] = clave.trim().split(/\s+/)
        return { metodo: metodo.toUpperCase(), segmentos: patron.split('/').filter(Boolean), manejador }
    })
}

function coincidir(ruta: RutaCompilada, segmentos: string[]): Record<string, string> | null {
    if (ruta.segmentos.length !== segmentos.length) {
        return null
    }
    const params: Record<string, string> = {}
    for (const [indice, patron] of ruta.segmentos.entries()) {
        const valor = segmentos[indice] ?? ''
        if (patron.startsWith(':')) {
            params[patron.slice(1)] = decodeURIComponent(valor)
        }
        else if (patron !== valor) {
            return null
        }
    }
    return params
}

function responder({ status, cuerpo, contentType, headers = {} }: RespuestaFixture): Response {
    if (cuerpo === undefined || status === 204) {
        return new Response(null, { status, headers })
    }
    // Archivos (PDF del aviso de cobro): el cuerpo va tal cual, con su `contentType`.
    if (cuerpo instanceof Uint8Array) {
        const bytes = new Uint8Array(cuerpo.byteLength)
        bytes.set(cuerpo)
        return new Response(bytes, { status, headers: { ...headers, 'Content-Type': contentType ?? 'application/octet-stream' } })
    }
    const tipo = contentType ?? (status >= 400 ? 'application/problem+json' : 'application/json')
    return new Response(JSON.stringify(cuerpo), { status, headers: { ...headers, 'Content-Type': tipo } })
}

async function leerCuerpo(request: Request): Promise<unknown> {
    // Multipart (logo de una empresa): campos de texto y archivos (`File`) como objeto.
    if ((request.headers.get('Content-Type') ?? '').includes('multipart/form-data')) {
        const datos = await request.formData()
        const campos: Record<string, FormDataEntryValue> = {}
        datos.forEach((valor, nombre) => {
            campos[nombre] = valor
        })
        return campos
    }
    const texto = await request.text()
    if (!texto) {
        return null
    }
    try {
        return JSON.parse(texto) as unknown
    }
    catch {
        return texto
    }
}

/**
 * Las peticiones que respondieron los fixtures (`MÉTODO /ruta`), en orden: las pruebas comprueban
 * con esto que una pantalla no pide de más (una lectura por router, ninguna por tecla). Se vacía
 * con `registroFixtures.length = 0`.
 */
export const registroFixtures: string[] = []

export function crearFetchFixtures(rutas: RutasFixture, opciones: OpcionesFetchFixtures = {}): typeof fetch {
    const compiladas = compilarRutas(rutas)

    return async (entrada, init) => {
        const request = new Request(entrada, init)
        const url = new URL(request.url)
        const metodo = request.method.toUpperCase()
        const segmentos = url.pathname.split('/').filter(Boolean)
        registroFixtures.push(`${metodo} ${url.pathname}`)

        if (opciones.demoraMs) {
            await new Promise(resolve => setTimeout(resolve, opciones.demoraMs))
        }

        for (const ruta of compiladas) {
            if (ruta.metodo !== metodo) {
                continue
            }
            const params = coincidir(ruta, segmentos)
            if (!params) {
                continue
            }
            const autorizacion = request.headers.get('Authorization')
            const bearer = autorizacion?.startsWith('Bearer ') ? autorizacion.slice(7) : null
            // Como la API: un Bearer explícito gana; si no, la cookie (si el navegador la manda).
            const cookie = !bearer && request.credentials !== 'omit' ? (opciones.cookieSesion?.() ?? null) : null
            return responder(await ruta.manejador({
                metodo,
                ruta: url.pathname,
                params,
                query: url.searchParams,
                headers: request.headers,
                cuerpo: await leerCuerpo(request),
                token: bearer ?? cookie,
                porCookie: cookie !== null,
            }))
        }

        return responder({
            status: 501,
            cuerpo: {
                type: 'about:blank',
                title: 'Sin fixture',
                status: 501,
                detail: `No hay fixture para ${metodo} ${url.pathname}. Agrégalo en apps/web/fixtures/index.ts.`,
            },
        })
    }
}
