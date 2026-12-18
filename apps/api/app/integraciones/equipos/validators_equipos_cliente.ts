import vine from '@vinejs/vine'
import { ROLES_EQUIPO_MANUALES } from '#integraciones/equipos/equipos_cliente'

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
        rol: vine.enum(ROLES_EQUIPO_MANUALES).meta({
            description: 'Uno por rol y servicio. El decodificador lo reporta Nodo (no se agrega a mano)',
        }),
        ...datos,
    }),
)

export const editarEquipoClienteValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().min(1),
        ...datos,
    }),
)

/**
 * `POST /servicios/:id/equipos-cliente/clave`. Los largos y formatos de `clave`, `usuario`, `serie` y `mac`
 * los revisa la acción con los códigos de `iris.md` §14 (`clave_invalida`, `usuario_invalido`,
 * `identificador_requerido`, `identificador_doble`); aquí solo los tipos y un tope de tamaño.
 */
export const fijarClaveEquipoClienteValidator = vine.compile(
    vine.object({
        equipo_id: vine.number().withoutDecimals().positive().nullable().optional().meta({
            description: 'Panel: el equipo (con `version`). Iris no lo manda',
        }),
        version: vine.number().withoutDecimals().min(1).nullable().optional(),
        rol: vine.enum(ROLES_EQUIPO_MANUALES).nullable().optional().meta({
            description: 'Sin `equipo_id` (Iris): el rol del equipo, con exactamente uno de serie o MAC',
        }),
        serie: vine.string().trim().maxLength(256).nullable().optional(),
        mac: vine.string().trim().maxLength(256).nullable().optional(),
        reemplaza: vine
            .object({
                serie: vine.string().trim().maxLength(256).nullable().optional(),
                mac: vine.string().trim().maxLength(256).nullable().optional(),
            })
            .nullable()
            .optional()
            .meta({
                description:
                    'Sin `equipo_id`: el aparato que Argos tiene en ese rol (serie o MAC). Si coincide, el equipo pasa al aparato nuevo',
            }),
        usuario: vine.string().maxLength(1024).nullable().optional().meta({
            description: 'De 1 a 64 caracteres (`422 usuario_invalido`)',
        }),
        // `any`: un texto vacío o demasiado largo lo rechaza la acción con `clave_invalida` (no el 422 genérico)
        clave: vine.any().optional().meta({
            type: 'string',
            description:
                'De 1 a 128 caracteres UTF-8, sin caracteres de control (`422 clave_invalida`). Se guarda cifrada; nunca vuelve ni se audita',
        }),
    }),
)
