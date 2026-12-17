import { DomainAction, type Transaccion } from '#shared/domain_action'
import { actualizarConVersion } from '#shared/version'
import { verBusquedaPropia, type BusquedaGuardadaVista } from '#core/consultas/busquedas_guardadas'
import { auditable, usuarioDeLaAccion } from '#core/actions/busquedas_comun'

export interface EntradaCompartirBusqueda {
    id: number
    version: number
    compartida: boolean
}

/**
 * `busquedas.compartir`: muestra (o deja de mostrar) una búsqueda propia al equipo de su empresa.
 * Solo quien la guardó y con el permiso (lo exige la ruta).
 */
export default class CompartirBusqueda extends DomainAction<EntradaCompartirBusqueda, BusquedaGuardadaVista> {
    readonly nombre = 'busquedas.compartir'

    protected async handle(input: EntradaCompartirBusqueda, t: Transaccion) {
        t.fijarEntidad('busqueda_guardada', input.id)
        const usuarioId = usuarioDeLaAccion(t)
        const antes = await verBusquedaPropia(t.trx, input.id, usuarioId)
        await actualizarConVersion(t.trx, 'core.busquedas_guardadas', input.id, input.version, {
            compartida: input.compartida,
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
