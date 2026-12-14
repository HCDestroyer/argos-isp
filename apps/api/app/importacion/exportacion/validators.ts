import vine from '@vinejs/vine'
import '#shared/vine_meta'
import { reglasPaginacion } from '#shared/paginacion'
import { ESTADOS_EXPORTACION, FORMATOS_EXPORTACION } from '#importacion/exportacion/registro'

/** Cuerpo de `POST /exportaciones`. */
export const solicitarExportacionValidator = vine.compile(
    vine.object({
        formato: vine
            .enum(FORMATOS_EXPORTACION)
            .optional()
            .meta({ description: 'Hoy solo `csv` (por defecto): el formato canónico del importador' }),
    }),
)

/** Query de `GET /exportaciones`. */
export const listarExportacionesValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        estado: vine.enum(ESTADOS_EXPORTACION).optional().meta({ description: 'Sin filtro: todas' }),
    }),
)
