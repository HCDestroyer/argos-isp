import logger from '@adonisjs/core/services/logger'
import { errorDestinoProhibido } from '#integraciones/destino_seguro'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { descifrar } from '#shared/cifrado'

/**
 * Conector Nodo (plataforma IPTV) por empresa (`integraciones.nodo_conectores`, `contratos/nodo-iptv.md`
 * §3). Regla 14: uno por empresa, nunca un global implícito. Varias empresas pueden apuntar al mismo
 * Nodo (misma URL): el usuario de TV es único por Nodo (§7), y `empresasQueCompartenNodo` dice qué
 * empresas comparten ese espacio de usuarios.
 *
 * Sin caché en memoria: cada lectura va a la base (una fila por PK), así que no hay nada que
 * invalidar entre procesos (regla 5). Los secretos en claro nunca salen del proceso ni van al log.
 */

export const TABLA_CONECTOR_NODO = 'integraciones.nodo_conectores'

/** Fila de `integraciones.nodo_conectores`. */
export interface FilaConectorNodo {
    empresa_id: number
    activo: boolean
    url_base: string | null
    token_cifrado: string | null
    secreto_salida_cifrado: string | null
    secreto_entrada_cifrado: string | null
    probado_en: Date | null
    prueba_ok: boolean | null
    prueba_error: string | null
    prueba_latencia_ms: number | null
    probado_por_id: number | null
    version: number
    created_at: Date
    updated_at: Date
}

/** Configuración efectiva con los secretos en claro. Nunca sale del proceso (ni al log). */
export interface ConfigNodo {
    empresaId: number
    activo: boolean
    /** sin `/` final; p. ej. `https://nodo.isp.example` (Argos añade `/integracion/...`) */
    urlBase: string | null
    token: string | null
    /** con el que Argos firma lo que manda (lo genera Nodo, el receptor) */
    secretoSalida: string | null
    /** con el que Argos valida lo que manda Nodo (lo genera Argos, el receptor) */
    secretoEntrada: string | null
    /** secretos guardados que no se pudieron descifrar (cambió `AAA_PPP_KEY`) */
    erroresCifrado: string[]
}

function descifrarCampo(valor: string | null, campo: string, errores: string[]): string | null {
    if (valor === null) return null
    try {
        return descifrar(valor)
    } catch {
        errores.push(campo)
        return null
    }
}

export function configDesdeFila(fila: FilaConectorNodo | null, empresaId: number): ConfigNodo {
    const errores: string[] = []
    const config: ConfigNodo = {
        empresaId,
        activo: fila?.activo ?? false,
        urlBase: fila?.url_base ? fila.url_base.replace(/\/+$/, '') : null,
        token: descifrarCampo(fila?.token_cifrado ?? null, 'token', errores),
        secretoSalida: descifrarCampo(fila?.secreto_salida_cifrado ?? null, 'secreto_salida', errores),
        secretoEntrada: descifrarCampo(fila?.secreto_entrada_cifrado ?? null, 'secreto_entrada', errores),
        erroresCifrado: errores,
    }
    if (errores.length > 0) {
        logger.error(
            { empresa_id: empresaId, campos: errores },
            'nodo: no se pudieron descifrar secretos del conector (¿cambió AAA_PPP_KEY?)',
        )
    }
    return config
}

export async function leerFilaNodo(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<FilaConectorNodo | null> {
    return ((await cliente.from(TABLA_CONECTOR_NODO).where('empresa_id', empresaId).first()) ??
        null) as FilaConectorNodo | null
}

/** Configuración vigente del conector de la empresa (apagada si no existe). */
export async function configNodo(empresaId: number, cliente?: QueryClientContract): Promise<ConfigNodo> {
    return configDesdeFila(await leerFilaNodo(empresaId, cliente), empresaId)
}

/** Listo para llamar a Nodo: encendido, con URL, token y secreto de firma. */
export function conectorListo(config: ConfigNodo): boolean {
    return Boolean(config.activo && config.urlBase && config.token && config.secretoSalida)
}

/**
 * `http://` solo con `NODO_PERMITIR_HTTP=true` (laboratorio; se lee en cada llamada para que las
 * pruebas lo cambien sin reiniciar). En producción, solo `https://`.
 */
export function permiteHttpNodo(): boolean {
    const valor = process.env.NODO_PERMITIR_HTTP
    return valor === 'true' || valor === '1'
}

/**
 * Normaliza la URL base de Nodo: `https://host[:puerto][/ruta]` sin consulta, fragmento, credenciales
 * ni `/` final; el host en minúsculas (lo hace `URL`). Dos empresas con la misma URL normalizada
 * comparten Nodo.
 */
export function normalizarUrlNodo(
    valor: string,
): { url: string; error: null } | { url: null; error: string } {
    let url: URL
    try {
        url = new URL(valor)
    } catch {
        return { url: null, error: 'No es una URL válida' }
    }
    if (url.protocol === 'http:' && !permiteHttpNodo()) {
        return { url: null, error: 'Solo https:// (http:// solo en laboratorio con NODO_PERMITIR_HTTP)' }
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return { url: null, error: 'Solo https://' }
    if (url.username || url.password) return { url: null, error: 'La URL no lleva usuario ni contraseña' }
    if (url.search || url.hash) return { url: null, error: 'La URL no lleva consulta ni fragmento' }
    const destino = permiteHttpNodo() ? null : errorDestinoProhibido(url.hostname)
    if (destino) return { url: null, error: destino }
    const ruta = url.pathname.replace(/\/+$/, '')
    return { url: `${url.origin}${ruta}`, error: null }
}

/**
 * Empresas cuyo conector apunta al mismo Nodo (misma URL normalizada, encendido o no), incluida la
 * propia y en orden de id. Es el espacio del usuario de TV, único por Nodo (§7, 0.3.0): A1 revisa que
 * el usuario no esté tomado en ninguna de ellas. Sin conector o sin URL: solo la propia empresa.
 */
export async function empresasQueCompartenNodo(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<number[]> {
    const fila = await leerFilaNodo(empresaId, cliente)
    if (!fila?.url_base) return [empresaId]
    const filas = (await cliente
        .from(TABLA_CONECTOR_NODO)
        .whereRaw('lower(url_base) = lower(?)', [fila.url_base])
        .orderBy('empresa_id')
        .select('empresa_id')) as Array<{ empresa_id: number | string }>
    const ids = filas.map((f) => Number(f.empresa_id))
    return ids.includes(empresaId) ? ids : [empresaId, ...ids].toSorted((a, b) => a - b)
}
