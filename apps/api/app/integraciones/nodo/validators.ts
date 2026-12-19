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

/**
 * `?estado=rechazado,fallido` (el parser de la consulta ya lo da como lista) o `?estado=a&estado=b`: una
 * lista de estados sin repetidos.
 */
function listaDeEstados(valor: unknown): unknown {
    if (valor === undefined || valor === null) return valor
    const partes = (Array.isArray(valor) ? valor : [valor]).flatMap((v) =>
        typeof v === 'string' ? v.split(',').map((x) => x.trim()) : [v],
    )
    return [...new Set(partes)]
}

export const listarEnviosNodoValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        estado: vine
            .array(vine.enum(ESTADOS_ENVIO_NODO))
            .minLength(1)
            .parse(listaDeEstados)
            .optional()
            .meta({
                description:
                    'Uno o varios estados separados por coma (`rechazado,fallido` = «Por revisar») o repitiendo el ' +
                    'parámetro',
            }),
        servicio_id: idEntidad().optional(),
        plan_id: idEntidad().optional(),
        q: vine
            .string()
            .trim()
            .minLength(1)
            .maxLength(100)
            .optional()
            .meta({
                description:
                    'Parte del código o del nombre del servicio, del nombre del titular o del nombre del plan (sin ' +
                    'distinguir mayúsculas)',
            }),
    }),
)

export const listarConciliacionesNodoValidator = vine.compile(vine.object({ ...reglasPaginacion }))
