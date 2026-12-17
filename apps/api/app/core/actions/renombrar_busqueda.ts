import { DomainAction, type Transaccion } from '#shared/domain_action'
import { actualizarConVersion } from '#shared/version'
import { verBusquedaPropia, type BusquedaGuardadaVista } from '#core/consultas/busquedas_guardadas'
import { auditable, exigirSinNombreRepetido, usuarioDeLaAccion } from '#core/actions/busquedas_comun'

export interface EntradaRenombrarBusqueda {
    id: number
    version: number
    nombre: string
}

/** `busquedas.renombrar`: cambia el nombre de una búsqueda propia (`version`, 409). */
export default class RenombrarBusqueda extends DomainAction<EntradaRenombrarBusqueda, BusquedaGuardadaVista> {
    readonly nombre = 'busquedas.renombrar'

    protected async handle(input: EntradaRenombrarBusqueda, t: Transaccion) {
        t.fijarEntidad('busqueda_guardada', input.id)
        const usuarioId = usuarioDeLaAccion(t)
        const antes = await verBusquedaPropia(t.trx, input.id, usuarioId)
        await exigirSinNombreRepetido(t, usuarioId, antes.lista, antes.empresa_id, input.nombre, input.id)
        await actualizarConVersion(t.trx, 'core.busquedas_guardadas', input.id, input.version, {
            nombre: input.nombre.trim(),
        })
        const despues = await verBusquedaPropia(t.trx, input.id, usuarioId)
        await t.registrarCambios(
            { tipo: 'busqueda_guardada', id: input.id },
            auditable(antes),
            auditable(despues),
        )
        return despues
    }
}
