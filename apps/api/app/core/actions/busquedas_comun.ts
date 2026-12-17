import type { Transaccion } from '#shared/domain_action'
import { Conflicto, Prohibido } from '#shared/errores'
import type { BusquedaGuardadaVista, ListaBusqueda } from '#core/consultas/busquedas_guardadas'

/** Usuario que guarda o cambia una búsqueda (las búsquedas son de personas y tokens, no del sistema). */
export function usuarioDeLaAccion(t: Transaccion): number {
    const actor = t.ctx.actor
    if (actor.id === null || actor.tipo === 'sistema' || actor.tipo === 'cliente') {
        throw new Prohibido('Las búsquedas guardadas son de un usuario')
    }
    return actor.id
}

/** 409 `busqueda_repetida` si la persona ya tiene una búsqueda con ese nombre en la lista y empresa. */
export async function exigirSinNombreRepetido(
    t: Transaccion,
    usuarioId: number,
    lista: ListaBusqueda,
    empresaId: number | null,
    nombre: string,
    exceptoId: number | null,
) {
    const repetida = await t.trx
        .from('core.busquedas_guardadas')
        .where({ usuario_id: usuarioId, lista })
        .whereRaw('coalesce(empresa_id, 0) = ?', [empresaId ?? 0])
        .whereRaw('lower(btrim(nombre)) = lower(btrim(?))', [nombre])
        .if(exceptoId !== null, (q) => q.whereNot('id', exceptoId!))
        .select('id')
        .first()
    if (repetida) {
        throw new Conflicto(`Ya tienes una búsqueda llamada «${nombre.trim()}»`, 'busqueda_repetida')
    }
}

/** Campos de una búsqueda guardada que entran en `audit.cambios`. */
export function auditable(b: BusquedaGuardadaVista) {
    return { nombre: b.nombre, criterios: b.criterios, compartida: b.compartida }
}
