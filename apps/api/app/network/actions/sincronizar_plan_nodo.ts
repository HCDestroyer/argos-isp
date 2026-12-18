import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ReglaNegocio } from '#shared/errores'
import { verPlan, type PlanVista } from '#network/consultas/planes'
import { sincronizarPaqueteNodo } from '#network/paquete_nodo'
import { conIptv } from '#core/iptv'

export interface SalidaSincronizarPlanNodo {
    plan: PlanVista
    /** se encoló al menos un `PUT /integracion/paquetes/{plan_id}` (false: ningún conector encendido) */
    encolado: boolean
}

/**
 * «Reintentar» de la pantalla del plan (`contratos/nodo-iptv.md` §5): vuelve a mandar a Nodo el plan con
 * IPTV tal como está, con una `version` nueva, a cada Nodo con un conector encendido. Sirve también para
 * un plan creado antes de encender el conector. 422 `plan_sin_iptv` si el plan no trae IPTV.
 */
export default class SincronizarPlanNodo extends DomainAction<{ id: number }, SalidaSincronizarPlanNodo> {
    readonly nombre = 'planes.sincronizar_nodo'

    protected async handle(input: { id: number }, t: Transaccion): Promise<SalidaSincronizarPlanNodo> {
        t.fijarEntidad('plan', input.id)
        const plan = await verPlan(input.id, t.trx)
        if (!conIptv(plan.tipo_servicio, plan.componentes)) {
            throw new ReglaNegocio(`El plan ${plan.nombre} no tiene IPTV`, 'plan_sin_iptv')
        }
        const encolado = await sincronizarPaqueteNodo(t, plan, plan, { forzar: true })
        return { plan, encolado }
    }
}
