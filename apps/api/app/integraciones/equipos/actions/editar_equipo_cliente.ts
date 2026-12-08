import { DomainAction, type Transaccion } from '#shared/domain_action'
import { ConflictoVersion } from '#shared/errores'
import {
    equipoDelServicio,
    normalizarDatos,
    planoAuditable,
    servicioDeEquipos,
    TABLA_EQUIPOS_CLIENTE,
    vistaEquipoCliente,
    type DatosEquipo,
    type FilaEquipoCliente,
    type VistaEquipoCliente,
} from '#integraciones/equipos/equipos_cliente'

export interface EntradaEditarEquipoCliente extends DatosEquipo {
    servicio_id: number
    equipo_id: number
    version: number
}

/**
 * `equipos_cliente.editar` (`PUT /servicios/:id/equipos-cliente/:equipoId`; §10.15): cambia los datos de un
 * equipo del cliente (no la clave ni el rol). Con `version` (409). Diff en `audit.cambios` y
 * `servicio.equipos_cliente_cambiado` si algo cambió.
 */
export default class EditarEquipoCliente extends DomainAction<
    EntradaEditarEquipoCliente,
    VistaEquipoCliente
> {
    readonly nombre = 'equipos_cliente.editar'

    protected async handle(input: EntradaEditarEquipoCliente, t: Transaccion): Promise<VistaEquipoCliente> {
        const servicio = await servicioDeEquipos(t, input.servicio_id)
        const antes = await equipoDelServicio(t, input.servicio_id, input.equipo_id)
        if (Number(antes.version) !== input.version) {
            throw new ConflictoVersion('equipo_cliente', input.equipo_id)
        }
        const resto: DatosEquipo = Object.fromEntries(
            Object.entries(input).filter(([k]) => !['servicio_id', 'equipo_id', 'version'].includes(k)),
        )
        const cambios = Object.fromEntries(
            Object.entries(await normalizarDatos(input.servicio_id, resto)).filter(
                ([, v]) => v !== undefined,
            ),
        )
        const campos = await t.registrarCambios(
            { tipo: 'equipo_cliente', id: Number(antes.id) },
            planoAuditable(antes),
            planoAuditable({ ...antes, ...cambios }),
        )
        if (campos.length === 0) return vistaEquipoCliente(antes)
        const [fila] = (await t.trx
            .from(TABLA_EQUIPOS_CLIENTE)
            .where('id', antes.id)
            .update({ ...cambios, version: Number(antes.version) + 1, updated_at: new Date() })
            .returning('*')) as FilaEquipoCliente[]
        await t.emit('servicio.equipos_cliente_cambiado', {
            servicio_id: input.servicio_id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            equipo_id: Number(antes.id),
            rol: antes.rol,
            accion: 'editado',
            campos,
            clave_cambiada: false,
            origen: null,
        })
        return vistaEquipoCliente(fila!)
    }
}
