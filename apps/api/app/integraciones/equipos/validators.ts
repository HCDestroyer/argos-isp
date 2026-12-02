import vine from '@vinejs/vine'
import { dinero, idEntidad, instanteIso } from '#shared/validadores'
import { reglasPaginacion } from '#shared/paginacion'

/**
 * Validadores de equipos (contrato Iris 0.9.0 §12) y del reenvío de la bienvenida (§12.5). Los
 * largos del SSID y la clave los revisa la acción (`422 wifi_invalido`, como pide el contrato).
 */

const textoCorto = (max: number) => vine.string().trim().maxLength(max)
const ssid = () => vine.string().maxLength(200).nullable().optional().meta({ description: 'SSID, 1 a 32' })
const clave = () =>
    vine
        .string()
        .maxLength(200)
        .nullable()
        .optional()
        .meta({ description: 'Clave WPA2, 8 a 63. Nunca vuelve en respuestas, eventos ni auditoría' })

export const aprovisionarValidator = vine.compile(
    vine.object({
        equipo: vine.object({
            tipo: vine.enum(['ont', 'cpe_wireless', 'router_tr069'] as const),
            serie: textoCorto(64).nullable().optional(),
            mac: textoCorto(32).nullable().optional(),
            unidad_id: idEntidad().nullable().optional(),
            modelo: textoCorto(100).nullable().optional(),
        }),
        planta: vine
            .object({
                olt: textoCorto(100).nullable().optional(),
                slot: vine.number().withoutDecimals().min(0).nullable().optional(),
                pon: vine.number().withoutDecimals().min(0).nullable().optional(),
                caja: textoCorto(100).nullable().optional(),
                puerto: vine.number().withoutDecimals().min(0).nullable().optional(),
            })
            .nullable()
            .optional(),
        wireless: vine
            .object({
                ap: textoCorto(100).nullable().optional(),
                sector: textoCorto(100).nullable().optional(),
            })
            .nullable()
            .optional(),
        wifi: vine.object({ ssid: ssid(), clave: clave() }).nullable().optional(),
        tecnico: vine
            .object({ id_externo: textoCorto(100).minLength(1) })
            .nullable()
            .optional(),
        origen_tipo: vine
            .enum(['iris_orden'] as const)
            .nullable()
            .optional(),
        origen_id: textoCorto(100).minLength(1).nullable().optional(),
    }),
)

export const cambiarWifiValidator = vine.compile(
    vine.object({
        ssid: ssid(),
        clave: clave(),
        origen_tipo: vine.enum(['iris_orden', 'iris_ticket', 'iris_conversacion'] as const),
        origen_id: textoCorto(100).minLength(1),
        verificacion: vine
            .object({
                metodo: textoCorto(40).minLength(1).meta({
                    description:
                        '`codigo_telefono`, `codigo_correo` o `datos_titular`; una persona además `presencial` o `llamada_verificada`',
                }),
                verificado_en: instanteIso(),
                cliente_id: idEntidad(),
            })
            .nullable()
            .optional(),
    }),
)

export const reenviarBienvenidaValidator = vine.compile(
    vine.object({
        origen_tipo: vine
            .enum(['iris_orden'] as const)
            .nullable()
            .optional(),
        origen_id: textoCorto(100).minLength(1).nullable().optional(),
        canales: vine
            .array(vine.enum(['whatsapp', 'correo', 'telegram'] as const))
            .minLength(1)
            .maxLength(3)
            .nullable()
            .optional()
            .meta({ description: 'Sin él, todos los canales que Argos tenga configurados' }),
    }),
)

const url = () => vine.string().trim().maxLength(500).nullable().optional()
const secreto = () =>
    vine
        .string()
        .maxLength(500)
        .nullable()
        .optional()
        .meta({ description: 'Omitido: se conserva; null: se borra; texto: se reemplaza. Nunca vuelve' })

/** `PUT /integraciones/acs` (`contratos/equipos-olt-acs.md` §5.1). */
export const configurarAcsValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().min(0),
        activo: vine.boolean().optional(),
        url: url().meta({ description: 'URL del NBI de GenieACS (o del proxy que lo protege)' }),
        usuario: vine.string().trim().maxLength(200).nullable().optional(),
        clave: secreto(),
        ca: vine
            .string()
            .trim()
            .maxLength(20_000)
            .nullable()
            .optional()
            .meta({ description: 'Certificado raíz propio del proxy HTTPS del NBI (PEM); null lo borra' }),
        pppoe_por_acs: vine.boolean().optional().meta({
            description:
                'Configurar usuario y clave PPPoE en el equipo por TR-069 al aprovisionar (solo con el ACS operativo)',
        }),
    }),
)

const perfilesInstancia = () =>
    vine
        .array(
            vine.object({
                smartolt_olt_id: vine.string().trim().minLength(1).maxLength(50),
                plan_id: idEntidad().nullable().optional(),
                authorization_preset_id: vine.number().withoutDecimals().min(1),
                pon_type: vine
                    .enum(['gpon', 'epon'] as const)
                    .nullable()
                    .optional(),
            }),
        )
        .maxLength(500)
        .optional()
        .meta({
            description:
                'Reemplaza los perfiles de las OLT de esta instancia: OLT de SmartOLT + plan (null = cualquiera) → preset',
        })

/** `POST /integraciones/smartolt/instancias` (`contratos/equipos-olt-acs.md` §5.1). */
export const crearInstanciaSmartOltValidator = vine.compile(
    vine.object({
        nombre: vine.string().trim().minLength(1).maxLength(100),
        url: vine.string().trim().maxLength(500).meta({ description: '`https://<subdominio>.smartolt.com`' }),
        token: vine
            .string()
            .maxLength(500)
            .meta({ description: 'Clave de API de esa cuenta (General > API key). Nunca vuelve' }),
        compartida: vine
            .boolean()
            .optional()
            .meta({ description: 'Compartida con todas las empresas (solo con alcance global)' }),
        empresa_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Empresa dueña (sin `compartida`); por defecto la activa' }),
        activo: vine.boolean().optional(),
        nota: vine.string().trim().maxLength(1000).nullable().optional(),
    }),
)

/** `PUT /integraciones/smartolt/instancias/:id`. */
export const editarInstanciaSmartOltValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().min(1),
        nombre: vine.string().trim().minLength(1).maxLength(100).optional(),
        url: vine.string().trim().maxLength(500).optional(),
        token: vine
            .string()
            .maxLength(500)
            .optional()
            .meta({ description: 'Omitido: se conserva. Nunca vuelve' }),
        activo: vine.boolean().optional(),
        nota: vine.string().trim().maxLength(1000).nullable().optional(),
        token_restringido: vine.boolean().optional().meta({
            description:
                'El token tiene restricciones de zona o VLAN en SmartOLT: la lectura de «Traer configuración» lo avisa',
        }),
        compartida: vine
            .boolean()
            .optional()
            .meta({ description: 'Pasarla a compartida o devolverla a una empresa (alcance global)' }),
        empresa_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'Empresa dueña (sin `compartida`); con acceso a ella' }),
        perfiles: perfilesInstancia(),
    }),
)

/** `POST /integraciones/smartolt/olts/:id/vincular`. */
export const vincularOltSmartOltValidator = vine.compile(
    vine.object({
        olt_id: idEntidad()
            .nullable()
            .meta({ description: 'OLT de la red de acceso de Argos (`network.olts`); null la desvincula' }),
    }),
)

export const listarInstanciasSmartOltValidator = vine.compile(vine.object({ ...reglasPaginacion }))

// ── «Traer configuración de SmartOLT» ─────────────────────────────────────────────────────────

const smartoltId = () => vine.string().trim().minLength(1).maxLength(100)

const elementoTraer = () =>
    vine.object({
        tipo: vine.enum(['olt', 'puerto_pon', 'vlan', 'zona', 'plan_perfil', 'plan_nuevo'] as const),
        smartolt_id: smartoltId().meta({
            description:
                'Id del elemento en la lectura: OLT `id`; puerto `olt:board/port`; VLAN `olt:id`; zona `id`; plan `bajadaId:subidaId`',
        }),
        accion: vine.enum(['ligar', 'crear', 'adoptar', 'omitir'] as const),
        destino_id: idEntidad().nullable().optional().meta({ description: 'Al ligar: el registro de Argos' }),
        router_id: idEntidad()
            .nullable()
            .optional()
            .meta({ description: 'VLAN a crear o adoptar: su router' }),
        interfaz_padre: vine.string().trim().maxLength(64).nullable().optional(),
        nombre: vine.string().trim().minLength(1).maxLength(100).nullable().optional().meta({
            description: 'Otro nombre al crear (p. ej. si el de SmartOLT ya existe en Argos)',
        }),
        puerto_smartolt_id: smartoltId().nullable().optional().meta({
            description: 'VLAN: el puerto de SmartOLT (`olt:board/port`) del que cuelga en Argos',
        }),
        plan: vine
            .object({
                nombre: vine.string().trim().minLength(1).maxLength(100),
                precio: dinero(),
                bajada_limitada_kbps: vine.number().withoutDecimals().min(1).nullable().optional(),
                subida_limitada_kbps: vine.number().withoutDecimals().min(1).nullable().optional(),
            })
            .nullable()
            .optional()
            .meta({ description: 'Plan nuevo: el precio es obligatorio (SmartOLT no lo tiene)' }),
    })

export const traerConfiguracionValidator = vine.compile(
    vine.object({
        lectura_id: idEntidad(),
        huella: vine.string().trim().minLength(1).maxLength(128),
        empresa_id: idEntidad().nullable().optional().meta({
            description:
                'Dónde se crea lo nuevo: omitido = la empresa activa; null = compartido (alcance global)',
        }),
        elementos: vine.array(elementoTraer()).maxLength(2000),
    }),
)

export const reintentarTraidaValidator = vine.compile(
    vine.object({
        elementos: vine.array(idEntidad()).minLength(1).maxLength(2000).distinct().optional().meta({
            description:
                'Ids de `fallido[].elemento_id` a reintentar (el «Reintentar» de una fila). Sin él, todo lo fallido',
        }),
        cambios: vine
            .array(
                vine.object({
                    elemento_id: idEntidad(),
                    nombre: vine.string().trim().minLength(1).maxLength(100),
                }),
            )
            .maxLength(500)
            .optional(),
    }),
)

export const borradorSmartOltValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().min(0).meta({ description: '0 = no hay borrador aún' }),
        paso: vine.enum(['comparar', 'red', 'planes', 'revisar'] as const),
        elecciones: vine.array(elementoTraer()).maxLength(2000),
        lectura_id: idEntidad().nullable().optional(),
        huella: vine.string().trim().maxLength(128).nullable().optional(),
    }),
)

export const omitirSmartOltValidator = vine.compile(
    vine.object({
        tipo: vine.enum(['olt', 'puerto_pon', 'vlan', 'zona', 'plan'] as const),
        smartolt_id: smartoltId(),
        nombre: vine.string().trim().maxLength(200).nullable().optional(),
    }),
)

export const volverASugerirValidator = vine.compile(
    vine.object({
        tipo: vine.enum(['olt', 'puerto_pon', 'vlan', 'zona', 'plan'] as const),
        smartolt_id: smartoltId(),
    }),
)

export const listarTraidasValidator = vine.compile(vine.object({ ...reglasPaginacion }))
