import vine from '@vinejs/vine'
import { reglasPaginacion } from '#shared/paginacion'
import { ESTADOS_CORRIDA, ORIGENES_PANEL, TIPOS_ARCHIVO } from '#importacion/corridas'

/** Validadores de importar desde el panel (A6, `contratos/importar-otros.md` §7). */

/** `POST /importacion/archivos?tipo=` (el archivo va en el cuerpo multipart, campo `archivo`). */
export const subirArchivoQueryValidator = vine.compile(
    vine.object({
        tipo: vine.enum(TIPOS_ARCHIVO).meta({
            description: '`volcado` (.sql de Mikrowisp o SmartISP) o `saldos_a_favor` (CSV de WispHub)',
        }),
    }),
)

export const correrImportacionValidator = vine.compile(
    vine.object({
        origen: vine.enum(ORIGENES_PANEL),
        en_seco: vine.boolean().meta({ description: 'true = vista previa (no guarda nada)' }),
        desde: vine
            .date({ formats: ['YYYY-MM-DD'] })
            .transform((d) => d.toISOString().slice(0, 10))
            .nullable()
            .optional()
            .meta({ description: 'WispHub: primer día de facturas; por defecto la instalación más antigua' }),
        inferir_redes: vine.number().withoutDecimals().range([16, 30]).nullable().optional().meta({
            description:
                'WispHub: inferir las redes con este prefijo (p. ej. 24); null = las de ArgosIsp (recomendado)',
        }),
        aceptar_claves_nuevas: vine.boolean().optional().meta({
            description:
                'Importar igual aunque haya routers que dejarían servicios sin clave PPPoE (ArgosIsp genera claves nuevas). Desmarcada por defecto',
        }),
        volcado_id: vine
            .number()
            .withoutDecimals()
            .positive()
            .nullable()
            .optional()
            .meta({ description: 'Mikrowisp y SmartISP: el volcado subido' }),
        saldos_a_favor_id: vine
            .number()
            .withoutDecimals()
            .positive()
            .nullable()
            .optional()
            .meta({ description: 'WispHub: el CSV de saldos a favor subido (opcional)' }),
    }),
)

export const listarCorridasValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        estado: vine.enum(ESTADOS_CORRIDA).optional(),
    }),
)

/**
 * Campos de texto del multipart de `POST /importacion/archivos`: ninguno (el tipo va en la query y el
 * archivo en `archivo`). El cuerpo se procesa a mano para escribirlo mientras llega.
 */
export const subirArchivoCuerpoValidator = vine.compile(vine.object({}))
