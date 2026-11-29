import db from '@adonisjs/lucid/services/db'
import { ajustesCajas } from '#ledger/custodia'

/**
 * Receptores de una entrega (pedido de A4): las personas activas de la empresa de la caja que tienen
 * `cajas.recibir_entrega` (si su permiso está acotado a cajas, que incluya esta), para el paso
 * «Entregar» del cierre de turno. El cajero no lee `/usuarios` ni `/roles`.
 */

export interface Receptor {
    id: number
    nombre: string
    /** rol(es) por los que tiene el permiso */
    rol: string
}

export async function receptoresDeCaja(
    cajaId: number,
    empresaId: number,
): Promise<{ data: Receptor[]; autoentrega: boolean }> {
    const filas = (await db
        .from('core.usuarios as u')
        .join('core.usuarios_roles as ur', 'ur.usuario_id', 'u.id')
        .join('core.roles as r', 'r.id', 'ur.role_id')
        .join('core.roles_permisos as rp', 'rp.role_id', 'ur.role_id')
        .join('core.permisos as p', 'p.id', 'rp.permiso_id')
        .where('u.activo', true)
        .where('p.nombre', 'cajas.recibir_entrega')
        .where((q) =>
            q
                .where('u.alcance_global', true)
                .orWhereExists(
                    db
                        .from('core.usuarios_empresas as ue')
                        .whereRaw('ue.usuario_id = u.id')
                        .where('ue.empresa_id', empresaId)
                        .select(db.raw('1')),
                ),
        )
        // un permiso acotado a otras cajas no vale para esta; router y zona no restringen una caja
        .where((q) =>
            q
                .whereNull('ur.alcance_tipo')
                .orWhere('ur.alcance_tipo', '<>', 'caja')
                .orWhere('ur.alcance_id', cajaId),
        )
        .groupBy('u.id', 'u.nombre')
        .orderBy('u.nombre', 'asc')
        .select(
            'u.id',
            'u.nombre',
            db.raw("string_agg(DISTINCT r.nombre, ', ' ORDER BY r.nombre) AS rol"),
        )) as Array<{
        id: number
        nombre: string
        rol: string
    }>
    const ajustes = await ajustesCajas(empresaId)
    return {
        data: filas.map((f) => ({ id: Number(f.id), nombre: f.nombre, rol: f.rol })),
        autoentrega: ajustes.autoentrega,
    }
}
