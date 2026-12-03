import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import db from '@adonisjs/lucid/services/db'
import env from '#start/env'
import { descifrar } from '#shared/cifrado'
import { ClienteWisphub, ErrorWisphub, type OpcionesClienteWisphub } from '#importacion/origenes/wisphub_api'

/**
 * Conexiones a la API de otro sistema para importar (`importacion.conexiones_origen`,
 * `contratos/importar-otros.md` §6). Una por empresa y sistema; la clave de API va cifrada y nunca
 * sale de aquí salvo hacia el cliente HTTP del origen.
 */

export const TABLA_CONEXIONES = 'importacion.conexiones_origen'
export const SISTEMAS_CONEXION = ['wisphub'] as const
export type SistemaConexion = (typeof SISTEMAS_CONEXION)[number]

export interface FilaConexion {
    id: number | string
    empresa_id: number | string
    sistema: SistemaConexion
    url: string
    api_key_cifrada: string
    version: number
    probado_en: Date | null
    prueba_ok: boolean | null
    prueba_error: string | null
    prueba_servicios: number | null
    prueba_latencia_ms: number | null
    updated_at: Date
}

/** Lo que devuelve la API: nunca la clave. */
export interface VistaConexion {
    id: number
    empresa_id: number
    sistema: SistemaConexion
    url: string
    tiene_clave: boolean
    version: number
    probado_en: string | null
    prueba_ok: boolean | null
    prueba_error: string | null
    prueba_servicios: number | null
    prueba_latencia_ms: number | null
    actualizado_en: string
}

export function vistaConexion(f: FilaConexion): VistaConexion {
    return {
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        sistema: f.sistema,
        url: f.url,
        tiene_clave: !!f.api_key_cifrada,
        version: f.version,
        probado_en: f.probado_en ? new Date(f.probado_en).toISOString() : null,
        prueba_ok: f.prueba_ok,
        prueba_error: f.prueba_error,
        prueba_servicios: f.prueba_servicios,
        prueba_latencia_ms: f.prueba_latencia_ms,
        actualizado_en: new Date(f.updated_at).toISOString(),
    }
}

export async function leerConexion(
    trx: TransactionClientContract | typeof db,
    empresaId: number,
    sistema: SistemaConexion,
): Promise<FilaConexion | null> {
    return ((await trx.from(TABLA_CONEXIONES).where({ empresa_id: empresaId, sistema }).first()) ??
        null) as FilaConexion | null
}

export async function listarConexiones(empresaId: number): Promise<VistaConexion[]> {
    const filas = (await db
        .from(TABLA_CONEXIONES)
        .where('empresa_id', empresaId)
        .orderBy('sistema')) as FilaConexion[]
    return filas.map(vistaConexion)
}

/** `WISPHUB_PERMITIR_HTTP=true`: acepta `http://` (solo el simulado de pruebas y el laboratorio). */
export function permitirHttpWisphub(): boolean {
    return env.get('WISPHUB_PERMITIR_HTTP') === true || process.env.WISPHUB_PERMITIR_HTTP === 'true'
}

/** Cliente de WispHub con la clave guardada de la empresa (la descifra aquí). */
export function clienteDeConexion(f: FilaConexion, opciones: OpcionesClienteWisphub = {}): ClienteWisphub {
    let apiKey: string
    try {
        apiKey = descifrar(f.api_key_cifrada)
    } catch {
        throw new ErrorWisphub(
            'wisphub_sin_conexion',
            'No se pudo descifrar la clave de API guardada (¿cambió AAA_PPP_KEY?): vuelva a guardarla en el panel',
        )
    }
    return new ClienteWisphub(
        { url: f.url, apiKey },
        {
            permitirHttp: permitirHttpWisphub(),
            pausaMs: env.get('WISPHUB_PAUSA_MS') ?? 200,
            ...opciones,
        },
    )
}
