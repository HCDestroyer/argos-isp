import vine from '@vinejs/vine'
import '#shared/vine_meta'
import { reglasPaginacion } from '#shared/paginacion'
import { ESTADOS_RESPALDO } from '#operacion/respaldos/registro'

/** Query de `GET /respaldos`. */
export const listarRespaldosValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        estado: vine
            .enum(ESTADOS_RESPALDO)
            .optional()
            .meta({ description: 'Sin filtro: solicitado, en_curso, listo y fallido' }),
    }),
)

/** Query de `GET /respaldos/:id/descarga` y `/sha256`. */
export const parteRespaldoValidator = vine.compile(
    vine.object({
        parte: vine
            .enum(['dump', 'comprobantes'] as const)
            .optional()
            .meta({ description: '`dump` (por defecto) o `comprobantes` (el tar de los comprobantes)' }),
    }),
)

/** Cuerpo de `POST /respaldos/:id/borrar`. */
export const borrarRespaldoValidator = vine.compile(
    vine.object({
        confirmacion: vine
            .string()
            .trim()
            .maxLength(80)
            .meta({ description: 'La `clave` del respaldo, escrita para confirmar' }),
        motivo: vine
            .string()
            .trim()
            .minLength(5)
            .maxLength(500)
            .meta({
                description:
                    'Por qué se borra (5 a 500 caracteres): queda en la auditoría de `respaldos.borrar` y en ' +
                    '`respaldo.borrado`',
            }),
    }),
)
