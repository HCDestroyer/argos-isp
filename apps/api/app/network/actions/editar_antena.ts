import { DomainAction, type Transaccion } from '#shared/domain_action'
import { CAMPOS_ANTENA, type PuntoAccesoVista } from '#network/red_acceso/puntos_acceso'
import {
    editarPunto,
    type CambiosAntena,
    type CambiosComunesPunto,
} from '#network/red_acceso/puntos_acceso_edicion'

export type EntradaEditarAntena = Omit<CambiosComunesPunto, 'router_id' | 'activo'> &
    CambiosAntena & { id: number; version: number }

/**
 * Edita una antena (control optimista por `version`, 409). El router no se edita: se usa
 * `puntos_acceso.mover_router`. Activar o desactivar tienen su acción. `redes_ipv4_ids` reemplaza el rango.
 */
export default class EditarAntena extends DomainAction<EntradaEditarAntena, PuntoAccesoVista> {
    readonly nombre = 'antenas.editar'

    protected async handle(input: EntradaEditarAntena, t: Transaccion): Promise<PuntoAccesoVista> {
        const { id, version, ...resto } = input
        const antena = Object.fromEntries(CAMPOS_ANTENA.map((c) => [c, resto[c]])) as CambiosAntena
        const comunes = Object.fromEntries(
            Object.entries(resto).filter(([c]) => !(CAMPOS_ANTENA as readonly string[]).includes(c)),
        ) as CambiosComunesPunto
        const { despues } = await editarPunto(t, { id, version, comunes, antena })
        return despues
    }
}
