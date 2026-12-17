import { DomainAction, type Transaccion } from '#shared/domain_action'
import { actualizarConVersion } from '#shared/version'
import {
    validarCriterios,
    verBusquedaPropia,
    type BusquedaGuardadaVista,
} from '#core/consultas/busquedas_guardadas'
import { auditable, usuarioDeLaAccion } from '#core/actions/busquedas_comun'

export interface EntradaCambiarCriteriosBusqueda {
    id: number
    version: number
    criterios: Record<string, unknown>
}

/** `busquedas.cambiar_criterios`: guarda criterios nuevos sobre una búsqueda propia (`version`, 409). */
export default class CambiarCriteriosBusqueda extends DomainAction<
    EntradaCambiarCriteriosBusqueda,
    BusquedaGuardadaVista
> {
    readonly nombre = 'busquedas.cambiar_criterios'

    protected async handle(input: EntradaCambiarCriteriosBusqueda, t: Transaccion) {
        t.fijarEntidad('busqueda_guardada', input.id)
        const usuarioId = usuarioDeLaAccion(t)
        const antes = await verBusquedaPropia(t.trx, input.id, usuarioId)
        const criterios = await validarCriterios(antes.lista, input.criterios)
        await actualizarConVersion(t.trx, 'core.busquedas_guardadas', input.id, input.version, {
            criterios: JSON.stringify(criterios),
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
