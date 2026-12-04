import vine from '@vinejs/vine'
import { ROLES_EQUIPO } from '#integraciones/equipos/equipos_cliente'

/** Validadores de los equipos en casa del cliente (§10.15). */

const datos = {
    marca: vine.string().trim().maxLength(80).nullable().optional(),
    modelo: vine.string().trim().maxLength(80).nullable().optional(),
    serie: vine
        .string()
        .trim()
        .maxLength(64)
        .nullable()
        .optional()
        .meta({ description: 'Se guarda en mayúsculas' }),
    mac: vine
        .string()
        .trim()
        .maxLength(32)
        .nullable()
        .optional()
        .meta({ description: 'Se guarda como AA:BB:CC:DD:EE:FF' }),
    ip_gestion: vine.string().trim().maxLength(64).nullable().optional().meta({
        description: 'IP o nombre con que se entra al equipo (gestión)',
    }),
    puerto: vine.number().withoutDecimals().range([1, 65535]).nullable().optional(),
    usuario: vine.string().trim().maxLength(80).nullable().optional(),
    unidad_id: vine.number().withoutDecimals().positive().nullable().optional().meta({
        description: 'Unidad del inventario en comodato en este servicio',
    }),
}

export const agregarEquipoClienteValidator = vine.compile(
    vine.object({
        rol: vine.enum(ROLES_EQUIPO).meta({ description: 'Uno por rol y servicio' }),
        ...datos,
    }),
)

export const editarEquipoClienteValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().min(1),
        ...datos,
    }),
)

export const fijarClaveEquipoClienteValidator = vine.compile(
    vine.object({
        equipo_id: vine.number().withoutDecimals().positive().nullable().optional().meta({
            description: 'Panel: el equipo (con `version`). Iris no lo manda',
        }),
        version: vine.number().withoutDecimals().min(1).nullable().optional(),
        rol: vine.enum(ROLES_EQUIPO).nullable().optional().meta({
            description: 'Sin `equipo_id` (Iris): el rol del equipo, con su serie o MAC',
        }),
        serie: vine.string().trim().maxLength(64).nullable().optional(),
        mac: vine.string().trim().maxLength(32).nullable().optional(),
        usuario: vine.string().trim().maxLength(80).nullable().optional(),
        clave: vine.string().minLength(1).maxLength(128).meta({
            description: 'Se guarda cifrada; nunca vuelve ni se audita',
        }),
    }),
)
