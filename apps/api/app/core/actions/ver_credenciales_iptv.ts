import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado } from '#shared/errores'
import { contrasenaIptv, exigirServicioConIptv, filaIptv } from '#core/iptv'

export interface CredencialesIptvServicio {
    servicio_id: number
    usuario: string
    /** null si el abonado se ligó desde Nodo y la contraseña se puso allí (Argos no la conoce) */
    contrasena: string | null
    origen_contrasena: 'argos' | 'nodo' | 'iris'
}

/**
 * Muestra la contraseña de TV en claro (`contratos/nodo-iptv.md` §7, `iptv.ver_credenciales`). Es una
 * acción, no una lectura: cada consulta queda en `audit.acciones` con actor y canal. La respuesta lleva
 * la contraseña; la auditoría no.
 */
export default class VerCredencialesIptv extends DomainAction<{ id: number }, CredencialesIptvServicio> {
    readonly nombre = 'iptv.ver_credenciales'

    protected async handle(input: { id: number }, t: Transaccion): Promise<CredencialesIptvServicio> {
        t.fijarEntidad('servicio', input.id)
        const servicio = (await t.trx
            .from('core.servicios')
            .where('id', input.id)
            .select('empresa_id')
            .first()) as {
            empresa_id: number
        } | null
        if (!servicio) throw new NoEncontrado(`El servicio ${input.id} no existe`)
        t.fijarEmpresa(Number(servicio.empresa_id))
        const fila = exigirServicioConIptv(await filaIptv(input.id, t.trx), input.id)
        return {
            servicio_id: input.id,
            usuario: fila.usuario,
            contrasena: contrasenaIptv(fila),
            origen_contrasena: fila.origen_contrasena,
        }
    }
}
