import { DomainAction, type Transaccion } from '#shared/domain_action'
import type { PuntoAccesoVista, DatosAntena } from '#network/red_acceso/puntos_acceso'
import {
    crearAntena,
    type CambiosAntena,
    type CambiosComunesPunto,
} from '#network/red_acceso/puntos_acceso_edicion'

export type EntradaCrearAntena = CambiosComunesPunto &
    CambiosAntena & { router_id: number; nombre: string; tipo_antena: DatosAntena['tipo_antena'] }

/**
 * Registra una antena (AP o sector): el punto de acceso inalámbrico (`contratos/antenas.md`). Nombre único
 * por router (409 `punto_duplicado`); rango opcional (`redes_ipv4_ids`, redes del router libres de otro
 * punto). Nunca credenciales del equipo.
 */
export default class CrearAntena extends DomainAction<EntradaCrearAntena, PuntoAccesoVista> {
    readonly nombre = 'antenas.crear'

    protected async handle(input: EntradaCrearAntena, t: Transaccion): Promise<PuntoAccesoVista> {
        return crearAntena(t, input)
    }
}
