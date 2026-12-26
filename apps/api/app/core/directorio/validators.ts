import vine from '@vinejs/vine'
import { idEntidad, versionEsperada } from '#shared/validadores'
import { NIVELES } from '#core/directorio/errores'

/**
 * Validadores del directorio de clientes (contrato Iris 0.20.0 §16). Las rutas de búsqueda y lectura de
 * Iris y del panel validan **dentro** de la acción (`validarEnHandler`) con las reglas exactas de §16.4 y
 * §16.5 (`validarBusqueda`, `validarLectura` en `#core/directorio/consulta`); estos esquemas documentan
 * el OpenAPI.
 */

const actorDeclarado = () =>
    vine
        .object({
            usuario_id: idEntidad(),
            nombre: vine.string().trim().minLength(1).maxLength(200),
            via: vine
                .object({
                    sistema: vine.enum(['iris'] as const),
                    actor: vine.string().regex(/^usuario:[A-Za-z0-9_-]{1,64}$/),
                })
                .nullable(),
        })
        .meta({
            description:
                'Actor declarado por el directorio (va firmado en el cuerpo). Solo sirve para auditoría y topes; no da permisos',
        })

/** `POST /directorio/buscar` (Iris y panel del Argos directorio). */
export const buscarDirectorioValidator = vine.compile(
    vine.object({
        q: vine.string().meta({
            description: 'Texto buscado: de 3 a 100 caracteres (se recorta), sin caracteres de control',
        }),
        servidores: vine.array(idEntidad()).maxLength(20).optional().meta({
            description: 'Ids de servidores del alcance, sin repetir; sin el campo, todos los del alcance',
        }),
        limite: vine
            .number()
            .withoutDecimals()
            .min(1)
            .max(20)
            .optional()
            .meta({ description: 'Por servidor; 20 por defecto' }),
    }),
)

/** `POST /directorio/clientes/leer`. */
export const leerDirectorioValidator = vine.compile(
    vine.object({
        servidor_uid: vine
            .string()
            .uuid()
            .optional()
            .meta({ description: 'UUID del servidor (el que Iris guarda)' }),
        servidor_id: idEntidad().optional().meta({ description: 'Id de la conexión en esta sesión' }),
        empresa_id: idEntidad(),
        cliente_id: idEntidad(),
        nivel: vine.enum(['basica', 'servicios'] as const),
    }),
)

/** Cuerpo de `POST <dueño>/api/v1/directorio/servidor/buscar` (§16.9). */
export const buscarDuenoValidator = vine.compile(
    vine.object({
        q: vine.string().trim().minLength(3).maxLength(100),
        empresas: vine.array(idEntidad()).maxLength(100).distinct().optional(),
        limite: vine.number().withoutDecimals().min(1).max(20),
        actor: actorDeclarado(),
    }),
)

/** Cuerpo de `POST <dueño>/api/v1/directorio/servidor/clientes/leer` (§16.9). */
export const leerDuenoValidator = vine.compile(
    vine.object({
        empresa_id: idEntidad(),
        cliente_id: idEntidad(),
        nivel: vine.enum(NIVELES),
        actor: actorDeclarado(),
    }),
)

/** `POST <dueño>/api/v1/directorio/conexion/canjear` (de servidor a servidor, sin sesión). */
export const canjearConexionValidator = vine.compile(
    vine.object({
        codigo: vine.string().trim().minLength(16).maxLength(200),
        directorio: vine.object({
            nombre: vine.string().trim().minLength(1).maxLength(80),
            url_base: vine.string().trim().maxLength(500).nullable().optional().meta({
                description:
                    'URL pública del Argos directorio (informativa; null si no la tiene configurada)',
            }),
            version_argos: vine.string().trim().maxLength(50).nullable().optional(),
            contrato_directorio: vine.string().trim().maxLength(20),
        }),
    }),
)

/** `POST /directorio/exposicion/codigos` (dueño, `directorio.exponer`). */
export const generarCodigoValidator = vine.compile(
    vine.object({
        empresas: vine.array(idEntidad()).minLength(1).maxLength(100).distinct(),
        nivel_maximo: vine.enum(NIVELES),
        limite_por_minuto: vine.number().withoutDecimals().min(1).max(100000).optional().meta({
            description: 'Peticiones por minuto de la credencial (600 por defecto)',
        }),
    }),
)

/** `PUT /directorio/exposicion`. */
export const cambiarExposicionValidator = vine.compile(
    vine.object({ expone: vine.boolean(), version: versionEsperada() }),
)

/** `POST /directorio/conexiones` (Argos directorio, `directorio.conexiones`). */
export const conectarServidorValidator = vine.compile(
    vine.object({
        enlace: vine
            .string()
            .trim()
            .maxLength(800)
            .meta({ description: '`https://<dueño>/conectar#<codigo>`' }),
        nombre: vine.string().trim().minLength(1).maxLength(80).optional().meta({
            description: 'Nombre con que se muestra (por defecto, el que informa el dueño)',
        }),
    }),
)

/** `PUT /directorio/ajustes`. */
export const ajustesDirectorioValidator = vine.compile(
    vine.object({
        activo: vine.boolean().optional(),
        nombre_servidor: vine.string().trim().minLength(1).maxLength(80).optional(),
        busquedas_persona_minuto: vine.number().withoutDecimals().min(1).max(10000).optional(),
        busquedas_persona_dia: vine.number().withoutDecimals().min(1).max(100000).optional(),
        lecturas_persona_minuto: vine.number().withoutDecimals().min(1).max(10000).optional(),
        busquedas_conector_minuto: vine.number().withoutDecimals().min(1).max(100000).optional(),
        version: versionEsperada(),
    }),
)

/** `PUT /directorio/alcances/roles/:id` y `…/usuarios/:id`. */
export const alcanceDirectorioValidator = vine.compile(
    vine.object({
        excluir_propio: vine.boolean().nullable().meta({
            description: 'Excluir el servidor propio. En un usuario, null hereda lo de sus roles',
        }),
        pares: vine
            .array(
                vine.object({
                    servidor_id: idEntidad(),
                    empresa_id: idEntidad(),
                    nivel: vine.enum([...NIVELES, 'ninguno'] as const).meta({
                        description: '`ninguno` solo en un usuario: quita el par que le da un rol',
                    }),
                }),
            )
            .maxLength(500),
        version: vine
            .number()
            .withoutDecimals()
            .min(0)
            .meta({ description: 'Versión leída (0 si no existía)' }),
    }),
)
