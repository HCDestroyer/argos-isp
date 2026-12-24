import vine from '@vinejs/vine'
import '#shared/vine_meta'

/** Query de `GET /demo/integraciones-reales`. */
export const revisionIntegracionesDemoValidator = vine.compile(
    vine.object({
        confirmacion: vine
            .string()
            .maxLength(300)
            .optional()
            .meta({ description: 'Lo que escribió la persona para aceptar (el nombre de la instalación)' }),
    }),
)
