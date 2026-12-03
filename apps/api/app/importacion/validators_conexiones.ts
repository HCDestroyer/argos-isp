import vine from '@vinejs/vine'
import { versionEsperada } from '#shared/validadores'

/** Validadores de las conexiones para importar (A6). */

export const guardarConexionValidator = vine.compile(
    vine.object({
        url: vine
            .string()
            .trim()
            .maxLength(300)
            .nullable()
            .optional()
            .meta({ description: 'Base de la API; por defecto https://api.wisphub.net' }),
        api_key: vine
            .string()
            .trim()
            .minLength(8)
            .maxLength(300)
            .optional()
            .meta({ description: 'Clave de API; omitida al editar = se conserva. Nunca vuelve' }),
        version: versionEsperada().optional(),
    }),
)
