import { DomainAction, type Transaccion } from '#shared/domain_action'
import { Conflicto } from '#shared/errores'
import {
    normalizarDatos,
    planoAuditable,
    servicioDeEquipos,
    TABLA_EQUIPOS_CLIENTE,
    vistaEquipoCliente,
    type DatosEquipo,
    type FilaEquipoCliente,
    type RolEquipo,
    type VistaEquipoCliente,
} from '#integraciones/equipos/equipos_cliente'

export interface EntradaAgregarEquipoCliente extends DatosEquipo {
    servicio_id: number
    rol: RolEquipo
}

/**
 * `equipos_cliente.agregar` (`POST /servicios/:id/equipos-cliente`; §10.15): agrega un equipo en casa del
 * cliente (antena, router u ONU), uno por rol (`409 equipo_cliente_repetido`). Sin la clave: esa va por
 * `equipos_cliente.fijar_clave`. `unidad_id` debe estar en comodato en el servicio (lectura pública de
 * inventario). Diff en `audit.cambios` y `servicio.equipos_cliente_cambiado`.
 */
export default class AgregarEquipoCliente extends DomainAction<
    EntradaAgregarEquipoCliente,
    VistaEquipoCliente
> {
    readonly nombre = 'equipos_cliente.agregar'

    protected async handle(input: EntradaAgregarEquipoCliente, t: Transaccion): Promise<VistaEquipoCliente> {
        const servicio = await servicioDeEquipos(t, input.servicio_id)
        const repetido = await t.trx
            .from(TABLA_EQUIPOS_CLIENTE)
            .where({ servicio_id: input.servicio_id, rol: input.rol })
            .first()
        if (repetido) {
            throw new Conflicto(
                `El servicio ya tiene un equipo con el rol ${input.rol}: edítalo`,
                'equipo_cliente_repetido',
                'Equipo repetido',
            )
        }
        const { rol } = input
        const resto: DatosEquipo = Object.fromEntries(
            Object.entries(input).filter(([k]) => k !== 'servicio_id' && k !== 'rol'),
        )
        const datos = await normalizarDatos(input.servicio_id, resto)
        const [fila] = (await t.trx
            .knexQuery()
            .table(TABLA_EQUIPOS_CLIENTE)
            .insert({ ...datos, servicio_id: input.servicio_id, empresa_id: servicio.empresa_id, rol })
            .returning('*')) as FilaEquipoCliente[]
        t.fijarEntidad('equipo_cliente', Number(fila!.id))
        const campos = await t.registrarCambios(
            { tipo: 'equipo_cliente', id: Number(fila!.id) },
            null,
            planoAuditable({ rol, ...datos }),
        )
        await t.emit('servicio.equipos_cliente_cambiado', {
            servicio_id: input.servicio_id,
            empresa_id: servicio.empresa_id,
            cliente_id: servicio.cliente_id,
            equipo_id: Number(fila!.id),
            rol,
            accion: 'agregado',
            campos,
            clave_cambiada: false,
            origen: null,
        })
        return vistaEquipoCliente(fila!)
    }
}
