import { DomainAction, type Transaccion } from '#shared/domain_action'
import { SolicitudInvalida } from '#shared/errores'
import { servicioDeNodo } from '#core/iptv'
import RestablecerCredencialesIptv from '#core/actions/restablecer_credenciales_iptv'

export interface EntradaSolicitarRestablecimientoIptv {
    servicio_id: number
    solicitado_en?: string
    solicitado_por?: string | null
    cliente_id?: number | null
    empresa_id?: number | null
}

export interface SalidaSolicitarRestablecimientoIptv {
    servicio_id: number
    /** la contraseña nueva va a Nodo por `POST /integracion/abonados/{id}/credenciales` (§4.1) */
    estado: 'en_cola'
}

/**
 * Nodo pide restablecer la contraseña de TV (`contratos/nodo-iptv.md` §4.2, `iptv.solicitar`): Argos
 * responde `202`, genera una contraseña y la manda por la cola de §4.1 (`RestablecerCredencialesIptv`,
 * anidada: una sola transacción, su propia auditoría y la de este pedido). Nunca lleva la contraseña.
 */
export default class SolicitarRestablecimientoIptv extends DomainAction<
    EntradaSolicitarRestablecimientoIptv,
    SalidaSolicitarRestablecimientoIptv
> {
    readonly nombre = 'iptv.solicitar_restablecimiento'

    protected async handle(
        input: EntradaSolicitarRestablecimientoIptv,
        t: Transaccion,
    ): Promise<SalidaSolicitarRestablecimientoIptv> {
        const empresaId = t.ctx.empresaId
        if (!empresaId) throw new SolicitudInvalida('Nodo debe mandar X-Empresa-Id')
        t.fijarEntidad('servicio', input.servicio_id)
        t.fijarEmpresa(empresaId)
        await servicioDeNodo(t.trx, input.servicio_id, empresaId, input)
        await new RestablecerCredencialesIptv().execute({ id: input.servicio_id }, t.ctx, { trx: t.trx })
        return { servicio_id: input.servicio_id, estado: 'en_cola' }
    }
}
