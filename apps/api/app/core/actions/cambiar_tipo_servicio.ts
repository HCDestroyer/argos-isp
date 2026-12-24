import { DomainAction, type Transaccion } from '#shared/domain_action'
import { NoEncontrado, ReglaNegocio, ValidacionFallida } from '#shared/errores'
import { verificarVersion } from '#shared/version'
import type { ServicioVista } from '#core/consultas/servicios'
import { verServicio } from '#core/consultas/servicios'
import EditarServicio from '#core/actions/editar_servicio'
import {
    PlanNoPermitido,
    RouterRequerido,
    modoDePlan,
    planAplicableDeTipo,
    planDestino,
} from '#core/instalacion_iris'
import type { MOTIVOS_CAMBIO_TIPO } from '#core/validators_instalacion'
import { capacidadesDe, type ComponenteServicio, type TipoServicio } from '#core/tipos_servicio'
import SeguirCambioTipoCatv from '#integraciones/equipos/actions/seguir_cambio_tipo_catv'

export interface EntradaCambiarTipoServicio {
    id: number
    plan_id: number
    /** obligatorio si el plan agrega `internet` o `iptv` a un servicio sin router */
    router_id?: number
    motivo: (typeof MOTIVOS_CAMBIO_TIPO)[number]
    /** obligatorio con `motivo: otro`; queda solo en la auditoría */
    motivo_texto?: string
    version: number
    origen_tipo: 'iris_orden'
    origen_id: string
}

/** 422 `servicio_no_activo` (§13.4): `cambiar-tipo` solo con el servicio `activo`. */
export class ServicioNoActivo extends ReglaNegocio {
    constructor(estado: string) {
        super(
            `El servicio no está activo (está ${estado}): el tipo se cambia con el servicio activo; ` +
                'en pendiente_instalacion se usa cambiar-plan',
            'servicio_no_activo',
        )
    }
}

/**
 * `servicios.cambiar_tipo` (`POST /servicios/:id/cambiar-tipo`, contrato Iris 0.15.1 §13.4, A56): al
 * cerrar una orden `cambio_tipo` de Iris, el servicio activo pasa a un plan de otro tipo (por ejemplo,
 * de cable a cable con internet).
 *
 * - Solo con el servicio `activo` (422 `servicio_no_activo`), `version` obligatoria (409
 *   `conflicto_version`) y `origen_tipo: iris_orden`.
 * - Plan aplicable: activo, del mismo modo y, si usa router, asignado a todos los routers o al indicado
 *   (422 `plan_no_permitido`). Si agrega `internet` o `iptv` a un servicio sin router, `router_id` es
 *   obligatorio (422 `router_requerido`).
 * - La red la hace la edición del plan (`servicios.editar` anidada, la misma ruta del panel): agregar
 *   internet asigna la IP en ese router, genera el PPPoE y emite `asignacion.cambiada`; quitarlo libera la
 *   IP y `servicio.config_cambiada` hace que `coa` desconecte y `routeros` borre el `/ppp secret`. Emite
 *   `servicio.config_cambiada` con `plan`, `tipo_servicio`, `router` (si cambió) y la orden de Iris en
 *   `origen_tipo`/`origen_id`. No cambia el estado del servicio.
 * - **CATV** (`catv.seguir_cambio_tipo`, anidada): si el plan nuevo agrega `cable`, lo enciende; si lo
 *   quita, lo apaga, con una orden explícita del motor de CATV (SmartOLT o el ACS) aunque el servicio ya
 *   no tenga el componente. Sin vía remota, o si la orden falla, el respaldo de §13.2
 *   (`servicio.corte_manual_solicitado`).
 * - **Factura:** igual que el cambio de plan del panel: el precio nuevo se factura desde el siguiente
 *   periodo, sin nota de crédito ni cobro proporcional.
 */
export default class CambiarTipoServicio extends DomainAction<EntradaCambiarTipoServicio, ServicioVista> {
    readonly nombre = 'servicios.cambiar_tipo'

    protected async handle(input: EntradaCambiarTipoServicio, t: Transaccion): Promise<ServicioVista> {
        t.fijarEntidad('servicio', input.id)
        if (input.motivo === 'otro' && !input.motivo_texto?.trim()) {
            throw new ValidacionFallida([
                { field: 'motivo_texto', rule: 'required', message: 'Con motivo otro, escribe el motivo' },
            ])
        }
        const servicio = (await t.trx
            .from('core.servicios as s')
            .join('network.planes as p', 'p.id', 's.plan_id')
            .where('s.id', input.id)
            .forUpdate('s')
            .select(
                's.id',
                's.estado',
                's.router_id',
                's.plan_id',
                's.empresa_id',
                's.version',
                's.tipo_servicio',
                'p.componentes',
            )
            .first()) as {
            id: number
            estado: string
            router_id: number | string | null
            plan_id: number | string
            empresa_id: number | string
            version: number
            tipo_servicio: TipoServicio
            componentes: ComponenteServicio[] | null
        } | null
        if (!servicio) throw new NoEncontrado(`El servicio ${input.id} no existe`)
        t.fijarEmpresa(Number(servicio.empresa_id))
        if (servicio.estado !== 'activo') throw new ServicioNoActivo(servicio.estado)
        verificarVersion('servicio', input.id, servicio.version, input.version)

        const plan = await planDestino(t.trx, input.plan_id)
        if (!plan) throw new PlanNoPermitido()
        const routerActual = servicio.router_id === null ? null : Number(servicio.router_id)
        if (plan.usaRouter && routerActual === null && input.router_id === undefined) {
            throw new RouterRequerido()
        }
        const routerId = plan.usaRouter ? (input.router_id ?? routerActual) : null
        const modo = await modoDePlan(t.trx, Number(servicio.plan_id))
        if (!(await planAplicableDeTipo(t.trx, plan, routerId, modo))) throw new PlanNoPermitido()

        const cambiaRouter = plan.usaRouter && routerId !== routerActual
        if (plan.id === Number(servicio.plan_id) && !cambiaRouter) return verServicio(input.id, t.trx)
        const editado = await new EditarServicio().execute(
            {
                id: input.id,
                version: servicio.version,
                plan_id: plan.id,
                // confirma el tipo del plan nuevo (la edición rechaza un cambio de tipo sin confirmar)
                tipo_servicio: plan.tipo_servicio,
                ...(cambiaRouter ? { router_id: routerId! } : {}),
                origen: { origen_tipo: input.origen_tipo, origen_id: input.origen_id },
            },
            t.ctx,
            { trx: t.trx },
        )
        // CATV: solo si cambió el componente `cable`
        const teniaCable = capacidadesDe(servicio.tipo_servicio, servicio.componentes).corteSmartolt
        const tieneCable = capacidadesDe(plan.tipo_servicio, plan.componentes).corteSmartolt
        if (teniaCable !== tieneCable) {
            await new SeguirCambioTipoCatv().execute(
                { servicio_id: input.id, accion: tieneCable ? 'reconectar' : 'cortar' },
                t.ctx,
                { trx: t.trx },
            )
        }
        return Object.fromEntries(
            Object.entries(editado).filter(([clave]) => clave !== 'warnings'),
        ) as unknown as ServicioVista
    }
}
