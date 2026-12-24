import db from '@adonisjs/lucid/services/db'
import type { HttpContext } from '@adonisjs/core/http'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { Prohibido } from '#shared/errores'
import { esTokenIris } from '#integraciones/iris/atencion'
import type { EmpresaDelAlcance } from '#integraciones/iris/actions/canjear_enlace_iris'

/**
 * `GET /integraciones/iris/empresas` (contrato Iris 0.18.0, §2.5 y §15): Iris relee las empresas de
 * su alcance (revisión periódica, al activar el conector, con un botón y al recibir un webhook de una
 * empresa que no conoce). Solo lectura: no audita ni emite eventos.
 *
 * - Misma forma que `empresas[]` del canje (`EmpresaDelAlcance`: `id`, `nombre`, `nit`) más `activa`
 *   y `es_demo`, para que Iris use un solo tipo.
 * - Alcance del usuario técnico Iris: con `alcance_global`, todas las empresas; si no, las asignadas
 *   (`core.usuarios_empresas`). **Inactivas incluidas** con `activa: false`: así Iris retira la que
 *   se desactivó (el canje solo trae las activas).
 * - Sin paginar (son pocas), en orden de id.
 */
export interface EmpresaIris extends EmpresaDelAlcance {
    /** false: Argos la desactivó; Iris la retira */
    activa: boolean
    /** empresa de demostración (§15): se fija al crearla y nunca cambia */
    es_demo: boolean
}

export async function empresasIris(
    usuarioId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<EmpresaIris[]> {
    const usuario = (await cliente
        .from('core.usuarios')
        .where('id', usuarioId)
        .select('alcance_global')
        .first()) as { alcance_global: boolean } | null
    const consulta = cliente.from('core.empresas as e')
    if (!usuario?.alcance_global) {
        consulta
            .join('core.usuarios_empresas as ue', 'ue.empresa_id', 'e.id')
            .where('ue.usuario_id', usuarioId)
    }
    const filas = (await consulta
        .orderBy('e.id', 'asc')
        .select('e.id', 'e.nombre_comercial', 'e.nit', 'e.activa', 'e.es_demo')) as Array<{
        id: number
        nombre_comercial: string
        nit: string | null
        activa: boolean
        es_demo: boolean
    }>
    return filas.map((f) => ({
        id: Number(f.id),
        nombre: f.nombre_comercial,
        nit: f.nit,
        activa: Boolean(f.activa),
        es_demo: Boolean(f.es_demo),
    }))
}

/** Solo el token `atk_` del usuario técnico Iris; una sesión del panel u otro token: 403. */
export async function leerEmpresasIris(ctx: HttpContext): Promise<{ data: EmpresaIris[] }> {
    if (!esTokenIris(ctx)) {
        throw new Prohibido('Solo el token de la integración Iris puede leer sus empresas')
    }
    return { data: await empresasIris(ctx.auth.user!.id) }
}
