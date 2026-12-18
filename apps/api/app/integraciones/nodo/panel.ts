import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { MASCARA } from '#shared/enmascarar'
import type { ContextoAccion } from '#shared/contexto'
import { tieneAccesoEmpresa } from '#shared/empresa_activa'
import {
    configDesdeFila,
    conectorListo,
    empresasQueCompartenNodo,
    leerFilaNodo,
    type FilaConectorNodo,
} from '#integraciones/nodo/configuracion'
import { resumenEnviosNodo } from '#integraciones/nodo/envios'

/** El conector como lo ve el panel: nunca secretos (`***` o null). */
export interface VistaConectorNodo {
    empresa_id: number
    activo: boolean
    url_base: string | null
    token: string | null
    secreto_salida: string | null
    secreto_entrada: string | null
    /** encendido, completo y con la última prueba en ok */
    operativo: boolean
    probado_en: string | null
    prueba_ok: boolean | null
    prueba_error: string | null
    prueba_latencia_ms: number | null
    /** otras empresas cuyo conector apunta al mismo Nodo (solo las que el usuario puede ver) */
    comparten: Array<{ empresa_id: number; nombre: string }>
    /** cuántas otras empresas comparten este Nodo (todas, las vea o no el usuario) */
    comparten_total: number
    envios: { pendientes: number; rechazados: number; fallidos: number }
    /** 0 = nunca guardado */
    version: number
}

/** Operativo: encendido, con URL, token y secreto, y la última prueba en ok. */
export function operativoDeFila(fila: FilaConectorNodo | null, empresaId: number): boolean {
    if (!fila) return false
    return conectorListo(configDesdeFila(fila, empresaId)) && fila.prueba_ok === true
}

/** Para `audit.cambios`: los secretos solo como «hay» (`***`). */
export function conectorSinSecretos(
    fila: FilaConectorNodo | null,
    nuevos: { token?: boolean; secreto_salida?: boolean; secreto_entrada?: boolean } = {},
): Record<string, unknown> | null {
    if (!fila) return null
    const marca = (hay: string | null, nuevo?: boolean) =>
        hay ? (nuevo ? `${MASCARA} (nuevo)` : MASCARA) : null
    return {
        activo: fila.activo,
        url_base: fila.url_base,
        token: marca(fila.token_cifrado, nuevos.token),
        secreto_salida: marca(fila.secreto_salida_cifrado, nuevos.secreto_salida),
        secreto_entrada: marca(fila.secreto_entrada_cifrado, nuevos.secreto_entrada),
    }
}

const iso = (valor: Date | null) => (valor ? new Date(valor).toISOString() : null)

export async function vistaDeFila(
    fila: FilaConectorNodo | null,
    empresaId: number,
    ctx: ContextoAccion | null,
    cliente: QueryClientContract = db.connection(),
): Promise<VistaConectorNodo> {
    const todas = await empresasQueCompartenNodo(empresaId, cliente)
    const otras = todas.filter((id) => id !== empresaId)
    const visibles = ctx ? otras.filter((id) => tieneAccesoEmpresa(ctx, id)) : otras
    const nombres =
        visibles.length === 0
            ? []
            : ((await cliente
                  .from('core.empresas')
                  .whereIn('id', visibles)
                  .orderBy('id')
                  .select('id', 'nombre_comercial', 'razon_social')) as Array<{
                  id: number | string
                  nombre_comercial: string | null
                  razon_social: string | null
              }>)
    return {
        empresa_id: empresaId,
        activo: fila?.activo ?? false,
        url_base: fila?.url_base ?? null,
        token: fila?.token_cifrado ? MASCARA : null,
        secreto_salida: fila?.secreto_salida_cifrado ? MASCARA : null,
        secreto_entrada: fila?.secreto_entrada_cifrado ? MASCARA : null,
        operativo: operativoDeFila(fila, empresaId),
        probado_en: iso(fila?.probado_en ?? null),
        prueba_ok: fila?.prueba_ok ?? null,
        prueba_error: fila?.prueba_error ?? null,
        prueba_latencia_ms: fila?.prueba_latencia_ms ?? null,
        comparten: nombres.map((e) => ({
            empresa_id: Number(e.id),
            nombre: e.nombre_comercial ?? e.razon_social ?? `Empresa ${e.id}`,
        })),
        comparten_total: otras.length,
        envios: await resumenEnviosNodo(empresaId, cliente),
        version: fila?.version ?? 0,
    }
}

export async function vistaConectorNodo(
    empresaId: number,
    ctx: ContextoAccion | null,
): Promise<VistaConectorNodo> {
    return vistaDeFila(await leerFilaNodo(empresaId), empresaId, ctx)
}
