import type { QueryClientContract } from '@adonisjs/lucid/types/database'

/**
 * Multiempresa de sesiones y eventos de red (`contratos/multiempresa.md`, auditoría dic-2026 RADIUS-5).
 *
 * Una sesión (o una fila de `audit.red`) es de la empresa de su servicio. Sin servicio (un `user_ppp`
 * desconocido o un comando al router) se ve con la regla de los routers (`consultas/routers.ts`): la
 * del router sin empresa sugerida es compartida, y la de uno sugerido, de esa empresa.
 * Con una sola empresa todo es de la empresa 1 o compartido: las listas no cambian.
 */

// Knex (lo que devuelve `db.from()`): se tipa por lo que se usa para no atarse a sus genéricos.
interface ConsultaFiltrable {
    where(callback: (q: ConsultaFiltrable) => void): this
    orWhere(callback: (q: ConsultaFiltrable) => void): this
    whereNull(columna: string): this
    orWhereIn(columna: string, valores: number[]): this
    whereIn(columna: string, valores: number[]): this
    whereRaw(sql: string): this
    whereExists(callback: (q: ConsultaFiltrable) => void): this
    orWhereExists(callback: (q: ConsultaFiltrable) => void): this
    from(tabla: string): this
}

/**
 * Filtra `alias` (con columnas `servicio_id` y `router_id`) por las empresas `ids`. Para usar con
 * `filtrarPorEmpresa(consulta, empresas, (q, ids) => filtrarPorEmpresaDeRed(q, 'ses', ids))`.
 */
export function filtrarPorEmpresaDeRed<Q>(consulta: Q, alias: string, ids: number[]): Q {
    const q = consulta as unknown as ConsultaFiltrable
    q.where((w) =>
        w
            .whereExists((s) =>
                s
                    .from('core.servicios as s_emp')
                    .whereRaw(`s_emp.id = ${alias}.servicio_id`)
                    .whereIn('s_emp.empresa_id', ids),
            )
            .orWhere((o) =>
                o.whereNull(`${alias}.servicio_id`).where((r) =>
                    r.whereNull(`${alias}.router_id`).orWhereExists((x) =>
                        x
                            .from('network.routers as r_emp')
                            .whereRaw(`r_emp.id = ${alias}.router_id`)
                            .where((y) =>
                                y
                                    .whereNull('r_emp.empresa_sugerida_id')
                                    .orWhereIn('r_emp.empresa_sugerida_id', ids),
                            ),
                    ),
                ),
            ),
    )
    return consulta
}

/** Empresa de una sesión: la de su servicio o, sin servicio, la sugerida de su router (null = compartida). */
export async function empresaDeSesion(
    cliente: QueryClientContract,
    sesionId: number,
): Promise<number | null> {
    const fila = (await cliente
        .from('network.sesiones as ses')
        .leftJoin('core.servicios as s', 's.id', 'ses.servicio_id')
        .leftJoin('network.routers as r', 'r.id', 'ses.router_id')
        .where('ses.id', sesionId)
        .select(cliente.raw('COALESCE(s.empresa_id, r.empresa_sugerida_id) AS empresa_id'))
        .first()) as { empresa_id: number | string | null } | null
    return fila?.empresa_id === null || fila?.empresa_id === undefined ? null : Number(fila.empresa_id)
}
