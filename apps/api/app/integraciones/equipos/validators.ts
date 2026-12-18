import { PERFILES_SENAL, TECNOLOGIAS_SENAL } from '#integraciones/equipos/limites_senal'
import vine from '@vinejs/vine'
import { credencialesIptvIris, dinero, idEntidad, instanteIso } from '#shared/validadores'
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
                antena_id: idEntidad().nullable().optional().meta({
                    description:
                        'Reservado (P2, PM 3 dic 2026): la antena del catálogo de A1 de la que cuelga el servicio. Hoy se guarda en el pedido sin validar',
                }),
            })
            .nullable()
            .optional(),
        wifi: vine.object({ ssid: ssid(), clave: clave() }).nullable().optional(),
        iptv: credencialesIptvIris(),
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

/** `POST /aprovisionamientos/:id/reintentar-iptv` (0.17.0): solo el paso Nodo. */
export const reintentarPasoIptvValidator = vine.compile(
    vine.object({
        iptv: credencialesIptvIris(),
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
                authorization_preset_id: vine.number().withoutDecimals().min(1).optional().meta({
                    description:
                        'Número del preset (compatibilidad). Manda este o `authorization_preset_nombre`',
                }),
                authorization_preset_nombre: vine
                    .string()
                    .trim()
                    .minLength(1)
                    .maxLength(200)
                    .optional()
                    .meta({
                        description:
                            'P4: nombre del preset en SmartOLT (de `GET …/olts/:olt_id/perfiles`); Argos lo busca en esa OLT y guarda número y nombre',
                    }),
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
        tr069_perfil: vine.string().trim().maxLength(100).nullable().optional().meta({
            description:
                'Perfil TR-069 de la cuenta (nombre en SmartOLT, ligado a la OLT): Argos llama a `enable_tr069` con él al aprovisionar una ONT',
        }),
        tr069_interfaz: vine
            .enum(['wan', 'mgmt', 'dhcp'] as const)
            .nullable()
            .optional()
            .meta({ description: 'Interfaz de la sesión TR-069 (`enable_tr069`); null = la de la OLT' }),
        pppoe_por_tr069: vine.boolean().optional().meta({
            description:
                'Poner usuario y clave PPPoE en la ONU por el TR-069 de SmartOLT al aprovisionar (empresas sin ACS)',
        }),
        tr069: vine.boolean().optional().meta({
            description:
                'La cuenta usa el servidor TR-069 integrado de SmartOLT: Argos lee el Wi-Fi y el diagnóstico de sus ONU por SmartOLT (contrato equipos-olt-acs §10)',
        }),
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
        tr069_perfil: vine.string().trim().maxLength(100).nullable().optional().meta({
            description:
                'Perfil TR-069 de la cuenta (nombre en SmartOLT, ligado a la OLT): Argos llama a `enable_tr069` con él al aprovisionar una ONT',
        }),
        tr069_interfaz: vine
            .enum(['wan', 'mgmt', 'dhcp'] as const)
            .nullable()
            .optional()
            .meta({ description: 'Interfaz de la sesión TR-069 (`enable_tr069`); null = la de la OLT' }),
        pppoe_por_tr069: vine.boolean().optional().meta({
            description:
                'Poner usuario y clave PPPoE en la ONU por el TR-069 de SmartOLT al aprovisionar (empresas sin ACS)',
        }),
        tr069: vine.boolean().optional().meta({
            description:
                'La cuenta usa el servidor TR-069 integrado de SmartOLT: Argos lee el Wi-Fi y el diagnóstico de sus ONU por SmartOLT (contrato equipos-olt-acs §10)',
        }),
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

// ── TR-069 de SmartOLT y acciones sobre el equipo desde el panel (contrato equipos-olt-acs §10.5) ──

/** `GET /servicios/:id/equipo/tr069`. */
export const diagnosticoTr069Validator = vine.compile(
    vine.object({
        vivo: vine.boolean().optional().meta({
            description:
                'Leer ahora: el Wi-Fi de la ONU en vivo (`live=1` en SmartOLT: una por ONU cada 60 s) y sus niveles ópticos desde la OLT (`get_onu_full_status_info`, uno por servicio y minuto); sin él, lo que SmartOLT guardó',
        }),
    }),
)

/** `POST /servicios/:id/equipo/wifi`. */
export const cambiarWifiEquipoValidator = vine.compile(
    vine.object({
        banda: vine.enum(['2.4', '5', 'ambas'] as const).meta({
            description:
                'Banda cuyo SSID principal cambia (SmartOLT); `ambas` = 2.4 y 5 GHz. Por el ACS no aplica',
        }),
        ssid: ssid(),
        clave: clave(),
    }),
)

/** `POST /servicios/:id/equipo/restaurar`. */
export const restaurarEquipoValidator = vine.compile(
    vine.object({
        confirmar: vine
            .boolean()
            .meta({ description: '`true`: restaurar de fábrica borra la configuración de la ONU' }),
        motivo: vine.string().trim().minLength(3).maxLength(500).meta({
            description:
                'Por qué se restaura de fábrica (PM, 3 dic 2026: nivel 3 con motivo); queda en la auditoría',
        }),
    }),
)

const dbm = () => vine.number().range([-100, 100])
const recepcion = () =>
    vine.object({ min: dbm(), max: dbm(), aviso_margen: vine.number().range([0, 20]) }).optional()
const umbral = () => vine.object({ bien: dbm(), mal: dbm() }).optional()

/** `GET /integraciones/equipos/limites-senal` (§10.14). */
export const listarLimitesSenalValidator = vine.compile(
    vine.object({
        tecnologia: vine.enum(TECNOLOGIAS_SENAL).optional().meta({ description: 'Solo esta tecnología' }),
    }),
)

/** `POST /integraciones/equipos/limites-senal` (§10.14). */
export const cambiarLimitesSenalValidator = vine.compile(
    vine.object({
        tecnologia: vine.enum(TECNOLOGIAS_SENAL),
        version: vine.number().withoutDecimals().min(0).meta({
            description:
                'La versión leída (0 si la empresa usa los globales o los de fábrica): 409 si cambió',
        }),
        perfil: vine.enum(PERFILES_SENAL).meta({
            description:
                'Fibra: clase_b_plus (de fábrica), clase_c_plus o personalizado. Inalámbrico: estandar (de fábrica) o personalizado',
        }),
        valores: vine
            .object({
                rx_onu: recepcion(),
                rx_olt: recepcion(),
                tx: vine.object({ min: dbm(), max: dbm() }).optional(),
                temperatura: vine
                    .object({ aviso: vine.number().range([0, 150]), critico: vine.number().range([0, 150]) })
                    .optional(),
                catv_rx: recepcion(),
                rssi: umbral(),
                snr: umbral(),
                ccq: umbral(),
            })
            .optional()
            .meta({
                description:
                    'Solo los niveles de la tecnología. Con un perfil del estándar, solo temperatura y catv_rx (fibra); con personalizado, cualquiera. Lo que falta queda como estaba',
            }),
    }),
)

/** `POST /integraciones/equipos/limites-senal/restablecer` (§10.14). */
export const restablecerLimitesSenalValidator = vine.compile(
    vine.object({
        tecnologia: vine.enum(TECNOLOGIAS_SENAL),
        version: vine.number().withoutDecimals().min(0),
    }),
)

/** `POST /servicios/:id/equipo/reaprovisionar` (§10.13). */
export const reaprovisionarEquipoValidator = vine.compile(
    vine.object({
        serie: vine.string().trim().maxLength(40).nullable().optional().meta({
            description:
                'Serie (o MAC en EPON) de la ONU nueva para cambiar la ONU; sin ella, la misma de antes (repetir la autorización)',
        }),
        motivo: vine.string().trim().maxLength(500).nullable().optional().meta({
            description: 'Por qué se vuelve a aprovisionar (opcional; queda en la auditoría)',
        }),
    }),
)

/** `POST /servicios/:id/equipo/desaprovisionar` (§10.13). */
export const desaprovisionarEquipoValidator = vine.compile(
    vine.object({
        confirmar: vine.boolean().meta({ description: '`true`: el cliente se queda sin internet' }),
        motivo: vine.string().trim().minLength(3).maxLength(500).meta({
            description: 'Por qué se quita la ONU de SmartOLT (obligatorio; queda en la auditoría)',
        }),
    }),
)

/** `POST /servicios/:id/equipo/clave-web` (solo personal; la clave nunca vuelve ni se audita). */
export const claveWebEquipoValidator = vine.compile(
    vine.object({
        usuario: vine.string().trim().maxLength(50).nullable().optional().meta({
            description: 'Usuario de la página web de la ONU: 5 a 16 letras o dígitos (regla de SmartOLT)',
        }),
        clave: vine.string().maxLength(50).nullable().optional().meta({
            description:
                'Clave de la página web de la ONU: 8 a 16 letras o dígitos. Nunca vuelve ni se audita',
        }),
    }),
)

/** `GET /integraciones/smartolt/equipos` (§10.10). */
export const listarEquiposOnuValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        modelo: vine
            .string()
            .trim()
            .maxLength(100)
            .optional()
            .meta({ description: 'Modelo (tipo de ONU), contiene' }),
        generica: vine
            .boolean()
            .optional()
            .meta({ description: 'Solo genéricas (`true`) o solo no genéricas (`false`)' }),
        sin_catv: vine.boolean().optional().meta({ description: 'Solo ONU de un modelo conocido sin CATV' }),
    }),
)

// ── CATV por TR-069 (lote T3c, `contratos/tipos-servicio.md` §5 bis) ─────────────────────────

const camposModeloCatv = {
    modelo: vine.string().trim().minLength(1).maxLength(120).meta({
        description:
            'Modelo de la ONU tal como lo informa el ACS (clase de producto, `_ProductClass`) o el tipo de SmartOLT; sin mayúsculas',
    }),
    ruta: vine.string().trim().minLength(3).maxLength(256).meta({
        description:
            'Parámetro TR-069 que enciende o apaga el RF de CATV (TR-098 `InternetGatewayDevice.…` o TR-181 `Device.…`); depende del fabricante',
    }),
    valor_encendido: vine
        .string()
        .trim()
        .minLength(1)
        .maxLength(64)
        .meta({ description: 'Valor con el CATV encendido' }),
    valor_apagado: vine
        .string()
        .trim()
        .minLength(1)
        .maxLength(64)
        .meta({ description: 'Valor con el CATV apagado' }),
    tipo_valor: vine.enum(['xsd:boolean', 'xsd:unsignedInt', 'xsd:int', 'xsd:string'] as const),
    nota: vine.string().trim().maxLength(500).nullable().optional(),
}

export const crearModeloCatvValidator = vine.compile(vine.object(camposModeloCatv))

export const editarModeloCatvValidator = vine.compile(
    vine.object({ version: vine.number().withoutDecimals().min(1), ...camposModeloCatv }),
)

/** ◆7: probar una ruta sin guardarla (modelo, ruta, valores y tipo en el cuerpo). */
export const probarRutaCatvValidator = vine.compile(
    vine.object({
        modelo: camposModeloCatv.modelo,
        ruta: camposModeloCatv.ruta,
        valor_encendido: camposModeloCatv.valor_encendido,
        valor_apagado: camposModeloCatv.valor_apagado,
        tipo_valor: camposModeloCatv.tipo_valor,
        servicio_id: idEntidad().nullable().optional().meta({
            description:
                'Servicio con un equipo de ese modelo en el ACS: se le pide el valor en vivo; sin él, se lee lo que el ACS guarda de un equipo de esa clase',
        }),
    }),
)

export const probarModeloCatvValidator = vine.compile(
    vine.object({
        servicio_id: idEntidad().nullable().optional().meta({
            description: 'Servicio con un equipo de ese modelo en el ACS: se le pide el valor en vivo',
        }),
    }),
)
