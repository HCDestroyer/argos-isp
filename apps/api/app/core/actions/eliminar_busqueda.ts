import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ConflictoVersion } from '#shared/errores'
import { verBusquedaPropia } from '#core/consultas/busquedas_guardadas'
import { auditable, usuarioDeLaAccion } from '#core/actions/busquedas_comun'

export interface EntradaEliminarBusqueda {
    id: number
    version: number
}

/**
 * `busquedas.eliminar`: borra una búsqueda propia (solo criterios; no toca clientes). Deja en
 * `audit.cambios` lo que tenía, para saber qué se borró.
 */
export default class EliminarBusqueda extends DomainAction<EntradaEliminarBusqueda, { id: number }> {
    readonly nombre = 'busquedas.eliminar'

    protected async handle(input: EntradaEliminarBusqueda, t: Transaccion) {
        t.fijarEntidad('busqueda_guardada', input.id)
        const usuarioId = usuarioDeLaAccion(t)
        const antes = await verBusquedaPropia(t.trx, input.id, usuarioId)
        if (antes.version !== input.version) throw new ConflictoVersion('core.busquedas_guardadas', input.id)
        await t.trx.from('core.busquedas_guardadas').where({ id: input.id, version: input.version }).delete()
        await t.registrarCambios({ tipo: 'busqueda_guardada', id: input.id }, auditable(antes), {
            nombre: null,
            criterios: null,
            compartida: null,
        })
        return { id: input.id }
    }
}
