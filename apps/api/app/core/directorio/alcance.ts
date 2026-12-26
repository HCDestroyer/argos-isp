import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { esNivel, rangoNivel, type Nivel } from '#core/directorio/errores'

/**
 * Alcance de directorio de una persona (contrato Iris 0.20.0 §16.3): lista de (servidor, empresa, nivel
 * máximo), por rol y por usuario, con la opción «excluir el propio servidor».
 *
 * - **Roles:** se suman los pares de todos los roles del usuario; si dos roles dan el mismo par, vale el
 *   nivel más alto.
 * - **Usuario:** ajusta lo que da el rol, par por par: su nivel reemplaza el del rol (más alto o más
 *   bajo) y `ninguno` quita el par. `excluir_propio` del usuario (si no es null) reemplaza el de los
 *   roles; sin él, se excluye el propio si algún rol lo excluye.
 * - Solo cuentan los servidores vivos (sin baja). Cada par nombra una empresa por su id **en ese
 *   servidor**; no hay comodines, así que una empresa demo (§15) solo entra si se lista una por una.
 */

export interface ParAlcance {
    servidor_id: number
    empresa_id: number
    nivel: Nivel
}

export interface AlcanceDirectorio {
    pares: ParAlcance[]
    excluir_propio: boolean
}

export async function alcanceDirectorioDeUsuario(
    usuarioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<AlcanceDirectorio> {
    const roles = (
        (await cliente
            .from('core.usuarios_roles')
            .where('usuario_id', usuarioId)
            .distinct('role_id')) as Array<{
            role_id: number
        }>
    ).map((r) => Number(r.role_id))

    const filas = (await cliente
        .from('core.directorio_alcances as a')
        .join('core.directorio_servidores as s', 's.id', 'a.servidor_id')
        .whereNull('s.dado_de_baja_en')
        .where((w) => {
            w.where((u) => u.where('a.sujeto_tipo', 'usuario').where('a.sujeto_id', usuarioId))
            if (roles.length > 0) {
                w.orWhere((r) => r.where('a.sujeto_tipo', 'rol').whereIn('a.sujeto_id', roles))
            }
        })
        .select('a.sujeto_tipo', 'a.servidor_id', 'a.empresa_id', 'a.nivel', 's.propio')) as Array<{
        sujeto_tipo: 'rol' | 'usuario'
        servidor_id: number
        empresa_id: number
        nivel: string
        propio: boolean
    }>

    const pares = new Map<string, ParAlcance>()
    const clave = (s: number, e: number) => `${s}:${e}`
    for (const f of filas.filter((x) => x.sujeto_tipo === 'rol')) {
        if (!esNivel(f.nivel)) continue
        const k = clave(Number(f.servidor_id), Number(f.empresa_id))
        const previo = pares.get(k)
        if (!previo || rangoNivel(f.nivel) > rangoNivel(previo.nivel)) {
            pares.set(k, {
                servidor_id: Number(f.servidor_id),
                empresa_id: Number(f.empresa_id),
                nivel: f.nivel,
            })
        }
    }
    for (const f of filas.filter((x) => x.sujeto_tipo === 'usuario')) {
        const k = clave(Number(f.servidor_id), Number(f.empresa_id))
        if (f.nivel === 'ninguno') pares.delete(k)
        else if (esNivel(f.nivel)) {
            pares.set(k, {
                servidor_id: Number(f.servidor_id),
                empresa_id: Number(f.empresa_id),
                nivel: f.nivel,
            })
        }
    }

    const opciones = (await cliente
        .from('core.directorio_alcance_opciones')
        .where((w) => {
            w.where((u) => u.where('sujeto_tipo', 'usuario').where('sujeto_id', usuarioId))
            if (roles.length > 0) w.orWhere((r) => r.where('sujeto_tipo', 'rol').whereIn('sujeto_id', roles))
        })
        .select('sujeto_tipo', 'excluir_propio')) as Array<{
        sujeto_tipo: 'rol' | 'usuario'
        excluir_propio: boolean | null
    }>
    const delUsuario = opciones.find((o) => o.sujeto_tipo === 'usuario')?.excluir_propio
    const excluir =
        delUsuario !== null && delUsuario !== undefined
            ? delUsuario
            : opciones.some((o) => o.sujeto_tipo === 'rol' && o.excluir_propio === true)

    let lista = [...pares.values()]
    if (excluir) {
        const propios = new Set(filas.filter((f) => f.propio).map((f) => Number(f.servidor_id)))
        lista = lista.filter((p) => !propios.has(p.servidor_id))
    }
    lista.sort((a, b) => a.servidor_id - b.servidor_id || a.empresa_id - b.empresa_id)
    return { pares: lista, excluir_propio: excluir }
}

/** Pares del alcance agrupados por servidor (en orden de id). */
export function paresPorServidor(alcance: AlcanceDirectorio): Map<number, ParAlcance[]> {
    const mapa = new Map<number, ParAlcance[]>()
    for (const par of alcance.pares) {
        const lista = mapa.get(par.servidor_id) ?? []
        lista.push(par)
        mapa.set(par.servidor_id, lista)
    }
    return mapa
}
