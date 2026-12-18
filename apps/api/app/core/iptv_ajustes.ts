import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Ajustes de la TV por empresa (diseño «Configuración de TV» del 18 dic, ◆1; `contratos/nodo-iptv.md` §7).
 *
 * `entrega_credenciales`: cómo recibe el cliente su usuario y contraseña de TV.
 * - `ninguno` (de fábrica): el técnico las entrega en persona;
 * - `iris`: Iris las manda por su mensajería (solo si el técnico las escribió en Iris);
 * - `argos`: notify de Argos manda el aviso «Datos de tu TV» (WhatsApp o correo; lo conecta A6).
 */
export const ENTREGAS_CREDENCIALES_IPTV = ['ninguno', 'iris', 'argos'] as const
export type EntregaCredencialesIptv = (typeof ENTREGAS_CREDENCIALES_IPTV)[number]

export interface AjustesIptvEmpresa {
    empresa_id: number
    entrega_credenciales: EntregaCredencialesIptv
    /** 0 = nunca se guardó (de fábrica) */
    version: number
    actualizado_por: { id: number; nombre: string } | null
    actualizado_en: string | null
}

/**
 * Cómo se entrega la clave de TV en la empresa (sin fila, `ninguno`). Para A6: el aviso «Datos de tu TV»
 * sale solo con `argos`. Se lee en cada llamada, sin caché (regla 5).
 */
export async function entregaCredencialesIptv(
    cliente: QueryClientContract,
    empresaId: number,
): Promise<EntregaCredencialesIptv> {
    const fila = (await cliente
        .from('core.iptv_ajustes')
        .where('empresa_id', empresaId)
        .select('entrega_credenciales')
        .first()) as { entrega_credenciales: EntregaCredencialesIptv } | null
    return fila?.entrega_credenciales ?? 'ninguno'
}

/** `entrega_credenciales` de varias empresas a la vez (sin fila, `ninguno`). */
export async function entregasCredencialesIptv(
    empresas: number[],
    cliente: QueryClientContract = db.connection(),
): Promise<Map<number, EntregaCredencialesIptv>> {
    const filas = (await cliente
        .from('core.iptv_ajustes')
        .whereIn('empresa_id', empresas)
        .select('empresa_id', 'entrega_credenciales')) as Array<{
        empresa_id: number
        entrega_credenciales: EntregaCredencialesIptv
    }>
    const mapa = new Map(empresas.map((e) => [e, 'ninguno' as EntregaCredencialesIptv]))
    for (const f of filas) mapa.set(Number(f.empresa_id), f.entrega_credenciales)
    return mapa
}

/** Ajustes de la TV de una empresa para `GET /empresas/:id/iptv`. */
export async function verAjustesIptv(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<AjustesIptvEmpresa> {
    const fila = (await cliente
        .from('core.iptv_ajustes as a')
        .leftJoin('core.usuarios as u', 'u.id', 'a.actualizado_por')
        .where('a.empresa_id', empresaId)
        .select('a.entrega_credenciales', 'a.version', 'a.actualizado_por', 'u.nombre', 'a.updated_at')
        .first()) as {
        entrega_credenciales: EntregaCredencialesIptv
        version: number
        actualizado_por: number | null
        nombre: string | null
        updated_at: Date
    } | null
    if (!fila) {
        return {
            empresa_id: empresaId,
            entrega_credenciales: 'ninguno',
            version: 0,
            actualizado_por: null,
            actualizado_en: null,
        }
    }
    return {
        empresa_id: empresaId,
        entrega_credenciales: fila.entrega_credenciales,
        version: Number(fila.version),
        actualizado_por:
            fila.actualizado_por === null
                ? null
                : { id: Number(fila.actualizado_por), nombre: fila.nombre ?? '' },
        actualizado_en: new Date(fila.updated_at).toISOString(),
    }
}
