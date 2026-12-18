import vine from '@vinejs/vine'
import { idEntidad } from '#shared/validadores'
import { reglasPaginacion } from '#shared/paginacion'

/** Validadores del conector Nodo (IPTV, `contratos/nodo-iptv.md` §3). */

const secreto = (descripcion: string) =>
    vine.string().trim().maxLength(500).nullable().optional().meta({ description: descripcion })

export const configurarNodoValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().min(0),
        activo: vine.boolean().optional(),
        url_base: vine
            .string()
            .trim()
            .maxLength(500)
            .nullable()
            .optional()
            .meta({ description: 'URL base de la API de integración de Nodo (`https://…`); null la borra' }),
        token: secreto(
            'Token de sistema de Nodo (Bearer). Omitido: se conserva; null: se borra; texto: se reemplaza. Nunca vuelve',
        ),
        secreto_salida: secreto(
            'Secreto que generó Nodo para validar las firmas de Argos. Omitido: se conserva; null: se borra. Nunca vuelve',
        ),
        regenerar_secreto_entrada: vine.boolean().optional().meta({
            description:
                'Genera otro secreto para validar las firmas de Nodo (el anterior deja de valer); vuelve una sola vez en `secreto_entrada_nuevo`',
        }),
    }),
)

export const ESTADOS_ENVIO_NODO = ['pendiente', 'enviado', 'rechazado', 'fallido', 'descartado'] as const

export const listarEnviosNodoValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        estado: vine.enum(ESTADOS_ENVIO_NODO).optional(),
        servicio_id: idEntidad().optional(),
        plan_id: idEntidad().optional(),
    }),
)

export const listarConciliacionesNodoValidator = vine.compile(vine.object({ ...reglasPaginacion }))
