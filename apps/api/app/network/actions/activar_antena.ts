import { DomainAction, type Transaccion } from '#shared/domain_action'
import type { PuntoAccesoVista } from '#network/red_acceso/puntos_acceso'
import { editarPunto } from '#network/red_acceso/puntos_acceso_edicion'

/** Vuelve a ofrecer una antena desactivada a los servicios nuevos. */
export default class ActivarAntena extends DomainAction<{ id: number; version: number }, PuntoAccesoVista> {
    readonly nombre = 'antenas.activar'

    protected async handle(
        input: { id: number; version: number },
        t: Transaccion,
    ): Promise<PuntoAccesoVista> {
        const { despues } = await editarPunto(t, { ...input, comunes: { activo: true } })
        return despues
    }
}
