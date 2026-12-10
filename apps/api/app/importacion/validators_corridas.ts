import vine from '@vinejs/vine'
import { reglasPaginacion } from '#shared/paginacion'
import { fechaIso } from '#shared/validadores'
import { ESTADOS_CORRIDA, ORIGENES_PANEL, TIPOS_ARCHIVO } from '#importacion/corridas'
import { ENTIDADES } from '#importacion/canonico'
import { SEPARADORES_DECIMALES } from '#importacion/montos'
import { ARCHIVOS } from '#importacion/origenes/csv'

const separador = () =>
    vine.enum(SEPARADORES_DECIMALES).meta({ description: '`punto` (1250.50, de fábrica) o `coma` (1250,50)' })

/** Igual que `core.ids_externos.sistema`. */
const sistema = () =>
    vine
        .string()
        .trim()
        .regex(/^[a-z0-9_]{1,40}$/)

/** Validadores de importar desde el panel (A6, `contratos/importar-otros.md` §7). */

/** `POST /importacion/archivos?tipo=` (el archivo va en el cuerpo multipart, campo `archivo`). */
export const subirArchivoQueryValidator = vine.compile(
    vine.object({
        tipo: vine.enum(TIPOS_ARCHIVO).meta({
            description:
                '`volcado` (.sql de Mikrowisp o SmartISP), `saldos_a_favor` (CSV de WispHub) o `csv` (una entidad del formato canónico en .csv o .xlsx, con `entidad`)',
        }),
        entidad: vine
            .enum(ENTIDADES)
            .optional()
            .meta({ description: 'Solo con tipo=csv (obligatoria): qué trae el archivo' }),
        decimal: separador().optional().meta({
            description: 'Solo con tipo=csv: separador decimal con que se revisa (punto por defecto)',
        }),
    }),
)

/** `GET /importacion/archivos/:id/revision?decimal=` */
export const revisarArchivoQueryValidator = vine.compile(
    vine.object({
        decimal: separador()
            .optional()
            .meta({ description: 'Separador decimal del archivo (punto por defecto)' }),
    }),
)

export const correrImportacionValidator = vine.compile(
    vine.object({
        origen: vine.enum(ORIGENES_PANEL),
        en_seco: vine.boolean().meta({ description: 'true = vista previa (no guarda nada)' }),
        desde: fechaIso()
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
        sistema: sistema().nullable().optional().meta({
            description:
                'csv (obligatorio): de qué sistema salen los archivos, en minúsculas, dígitos y _ (mikrowisp, smartisp, wisphub o el de «Otro», p. ej. gestion_pro). Es la clave de idempotencia: importar otra vez con el mismo no duplica. En los demás orígenes, el mismo origen o nada',
        }),
        sistema_nombre: vine.string().trim().maxLength(80).nullable().optional().meta({
            description: 'csv: el nombre como lo escribió la persona («Gestión Pro»), solo para mostrar',
        }),
        archivos: vine
            .object(
                Object.fromEntries(ENTIDADES.map((e) => [e, archivoId()])) as Record<
                    (typeof ENTIDADES)[number],
                    ReturnType<typeof archivoId>
                >,
            )
            .nullable()
            .optional()
            .meta({
                description:
                    'csv: el archivo subido (tipo=csv) de cada entidad. routers, planes, clientes y servicios son obligatorios (422 importacion_incompleta)',
            }),
        decimal: vine
            .object({
                general: separador().nullable().optional(),
                archivos: vine
                    .object(
                        Object.fromEntries(
                            Object.values(ARCHIVOS).map((a) => [a, separadorOpcional()]),
                        ) as Record<string, ReturnType<typeof separadorOpcional>>,
                    )
                    .nullable()
                    .optional(),
            })
            .nullable()
            .optional()
            .meta({
                description:
                    'csv: separador decimal general (punto por defecto) y por archivo (`{ "facturas.csv": "coma" }`), como --decimal. El del archivo manda',
            }),
    }),
)

function archivoId() {
    return vine.number().withoutDecimals().positive().nullable().optional()
}

function separadorOpcional() {
    return separador().nullable().optional()
}

export const listarCorridasValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        estado: vine.enum(ESTADOS_CORRIDA).optional(),
        sistema: sistema().optional(),
    }),
)

/**
 * Campos de texto del multipart de `POST /importacion/archivos`: ninguno (el tipo va en la query y el
 * archivo en `archivo`). El cuerpo se procesa a mano para escribirlo mientras llega.
 */
export const subirArchivoCuerpoValidator = vine.compile(vine.object({}))
