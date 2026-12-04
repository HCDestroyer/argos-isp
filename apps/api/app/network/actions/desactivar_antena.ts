import { DomainAction, type Transaccion } from '#shared/domain_action'
import type { PuntoAccesoVista } from '#network/red_acceso/puntos_acceso'
import { editarPunto } from '#network/red_acceso/puntos_acceso_edicion'

/**
 * Desactiva una antena: deja de ofrecerse a servicios nuevos (422 `punto_inactivo`); los que ya cuelgan
 * de ella la conservan. Emite `red_acceso.cambiada` con `campos: ['activo']`.
 */
export default class DesactivarAntena extends DomainAction<
    { id: number; version: number },
    PuntoAccesoVista
> {
    readonly nombre = 'antenas.desactivar'

    protected async handle(
        input: { id: number; version: number },
        t: Transaccion,
    ): Promise<PuntoAccesoVista> {
        const { despues } = await editarPunto(t, { ...input, comunes: { activo: false } })
        return despues
    }
}
