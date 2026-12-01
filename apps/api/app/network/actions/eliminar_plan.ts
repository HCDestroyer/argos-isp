import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Problema } from '#shared/errores'
import { evaluarComprobaciones, type Comprobacion } from '#core/eliminacion'
import { verPlan } from '#network/consultas/planes'

/**
 * Elimina un plan **que nunca se usó** (`contratos/eliminar.md`): sin servicios (también retirados),
 * historial de asignaciones, planes temporales, adicionales de servicio, premios de lealtad ni
 * promociones de velocidad. Con algo de eso: 422 `plan_con_historial` con la lista en `errors[]`
 * (se desactiva con `planes.editar`).
 *
 * Lo que solo es configuración del plan se borra con él: implementaciones por router
 * (`planes_routers`), adicionales del plan, perfiles de SmartOLT (`equipos_perfiles`,
 * `smartolt_planes_perfiles`) y sus ids externos.
 *
 * Hoy solo la usa «Deshacer» de la traída de SmartOLT (A6), anidada; no tiene ruta propia.
 * Emite `catalogo.cambiado` (`catalogo: 'plan'`, `campos: ['activo']`): deja de ofrecerse.
 */
export function comprobacionesPlan(id: number): Comprobacion[] {
    return [
        {
            codigo: 'servicios',
            nombre: ['servicio (también cuentan los retirados)', 'servicios (también cuentan los retirados)'],
            consulta: (c) => c.from('core.servicios').where('plan_id', id),
        },
        {
            codigo: 'historial_asignaciones',
            nombre: ['tramo de historial de servicios', 'tramos de historial de servicios'],
            consulta: (c) => c.from('network.asignaciones_historial').where('plan_id', id),
        },
        {
            codigo: 'planes_temporales',
            nombre: ['plan temporal', 'planes temporales'],
            consulta: (c) =>
                c
                    .from('core.servicios_planes_temporales')
                    .where((w) => w.where('plan_id', id).orWhere('plan_original_id', id)),
        },
        {
            codigo: 'adicionales',
            nombre: ['adicional de servicio', 'adicionales de servicio'],
            consulta: (c) => c.from('core.servicios_adicionales').where('plan_id', id),
        },
        {
            codigo: 'premios',
            nombre: ['premio de lealtad', 'premios de lealtad'],
            consulta: (c) => c.from('lealtad.premios').where('plan_destino_id', id),
        },
        {
            codigo: 'promociones',
            nombre: ['promoción de velocidad', 'promociones de velocidad'],
            consulta: (c) => c.from('core.promociones_velocidad').where('plan_destino_id', id),
        },
        {
            codigo: 'promociones_tramos',
            nombre: ['tramo de promoción', 'tramos de promoción'],
            consulta: (c) =>
                c
                    .from('core.promociones_velocidad_tramos')
                    .where((w) => w.where('plan_destino_id', id).orWhere('plan_original_id', id)),
        },
    ]
}

export default class EliminarPlan extends DomainAction<{ id: number }, void> {
    readonly nombre = 'planes.eliminar'

    protected async handle(input: { id: number }, t: Transaccion): Promise<void> {
        t.fijarEntidad('plan', input.id)
        const plan = await verPlan(input.id, t.trx)
        await t.trx.from('network.planes').where('id', input.id).forUpdate()
        const r = await evaluarComprobaciones(comprobacionesPlan(input.id), t.trx)
        if (!r.eliminable) {
            throw new Problema(
                422,
                'plan_con_historial',
                'Plan con historial',
                `${plan.nombre} ${r.motivos.map((m) => m.mensaje).join(', ')}`,
                r.motivos.map((m) => ({ field: m.codigo, message: m.mensaje, rule: 'historial' })),
            )
        }
        await t.trx.from('integraciones.equipos_perfiles').where('plan_id', input.id).delete()
        await t.trx.from('network.planes_adicionales').where('plan_id', input.id).delete()
        await t.trx.from('core.ids_externos').where({ entidad_tipo: 'plan', entidad_id: input.id }).delete()
        await t.trx.from('network.planes').where('id', input.id).delete()
        await t.registrarCambios({ tipo: 'plan', id: input.id }, plan, null)
        await t.emit('catalogo.cambiado', {
            catalogo: 'plan',
            id: input.id,
            empresa_id: null,
            campos: ['activo'],
        })
    }
}
