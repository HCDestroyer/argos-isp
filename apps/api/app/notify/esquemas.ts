import {
    auditable,
    booleano,
    definirEsquema,
    entero,
    enumerado,
    id,
    instante,
    nulable,
    objeto,
    texto,
} from '#shared/openapi/esquemas'

/**
 * Schemas de respuesta del módulo notify.
 */

const canal = enumerado(['correo', 'telegram', 'whatsapp'])

export const PlantillaNotificacion = definirEsquema(
    'PlantillaNotificacion',
    objeto({
        id,
        evento: { type: 'string', description: 'Evento del catálogo o `recordatorio.N`' },
        canal,
        asunto: nulable(texto),
        cuerpo: { type: 'string', description: 'Mustache, texto plano' },
        activa: booleano,
        ...auditable,
    }),
)

export const EnvioNotificacion = definirEsquema(
    'EnvioNotificacion',
    objeto({
        id,
        cliente_id: nulable(id),
        origen: { type: 'string', description: '`outbox:<id>`, `recordatorio:<n>:factura:<id>`…' },
        evento: texto,
        canal,
        destino: texto,
        asunto: nulable(texto),
        cuerpo: nulable(texto),
        estado: enumerado(['encolado', 'enviado', 'fallido', 'omitido']),
        error: nulable(texto),
        motivo: {
            ...nulable(texto),
            description: 'Por qué quedó `omitido` (canal o tipo de aviso apagado en la configuración)',
        },
        empresa_id: { ...nulable(id), description: 'Empresa cuya configuración se aplicó (null = global)' },
        intentos: entero,
        proveedor_id: nulable(texto),
        fallback_de: nulable(id),
        enviado_en: nulable(instante),
        entregado_en: {
            ...nulable(instante),
            description: 'WhatsApp por Iris: cuándo Iris lo entregó (`aviso.entregado`)',
        },
        leido_en: { ...nulable(instante), description: 'WhatsApp por Iris: cuándo lo leyó el cliente' },
        created_at: instante,
        updated_at: instante,
    }),
)

export const RecordatorioPago = definirEsquema(
    'RecordatorioPago',
    objeto({
        id,
        orden: { type: 'integer', minimum: 1, maximum: 3, description: 'Plantilla `recordatorio.<orden>`' },
        dias: { type: 'integer', description: 'Días respecto al vencimiento (negativo = antes)' },
        hora: { type: 'string', description: 'HH:MM:SS hora de Guatemala' },
        activo: booleano,
        ...auditable,
    }),
)

export const TelegramWebhookRespuesta = definirEsquema('TelegramWebhookRespuesta', objeto({ ok: booleano }))

const secreto = {
    type: ['string', 'null'],
    enum: ['***', null],
    description: '`***` si hay uno guardado, null si no. Nunca se devuelve el valor',
}

export const ConfiguracionNotificaciones = definirEsquema(
    'ConfiguracionNotificaciones',
    objeto({
        id: { ...nulable(id), description: 'null: todavía no hay configuración guardada' },
        empresa_id: { ...nulable(id), description: 'null: configuración global' },
        hereda: {
            type: 'boolean',
            description: 'Solo empresas: usa la configuración global. La global siempre es false',
        },
        origen: {
            ...enumerado(['guardada', 'entorno', 'sin_configurar']),
            description:
                '`guardada`: fila del panel. `entorno`: global sin guardar, rigen las variables de entorno. `sin_configurar`: empresa sin fila (hereda la global)',
        },
        sembrada_desde_entorno: booleano,
        correo: objeto({
            activo: booleano,
            host: nulable(texto),
            puerto: nulable(entero),
            tls: enumerado(['auto', 'starttls', 'tls', 'ninguno']),
            usuario: nulable(texto),
            password: secreto,
            remitente: nulable(texto),
            nombre_visible: nulable(texto),
            contabilidad: {
                ...nulable(texto),
                description:
                    'Correo de contabilidad para los avisos fiscales (integridad del libro, DTE rechazado, contingencia FEL, nota de crédito anulada, libro y cierres); direcciones separadas por coma',
            },
        }),
        telegram: objeto({
            clientes_activo: booleano,
            alertas_activo: booleano,
            token: secreto,
            bot_id: { ...nulable(texto), description: 'Id público del bot (parte numérica del token)' },
            bot_nombre: nulable(texto),
            chat_equipo: nulable(texto),
            webhook_secreto: secreto,
            webhook_ruta: {
                ...nulable(texto),
                description: 'Ruta del webhook de este bot: `/api/v1/telegram/webhook/<bot_id>`',
            },
        }),
        whatsapp: objeto({
            activo: {
                type: 'boolean',
                description:
                    'WhatsApp por la mensajería de Iris (contrato Iris 0.6.0 §6). Apagado por defecto; además necesita el conector Iris activo con contrato ≥ 0.6.0',
            },
        }),
        avisos: objeto({
            factura: booleano,
            vencimiento: booleano,
            recordatorio: booleano,
            corte: booleano,
            pago: booleano,
            promesa: booleano,
            comprobante: booleano,
            lealtad: booleano,
        }),
        version: {
            type: 'integer',
            minimum: 0,
            description: 'Control optimista: envíala al guardar (0 = sin guardar)',
        },
        created_at: nulable(instante),
        updated_at: nulable(instante),
    }),
)

export const ResultadoPruebaCanal = definirEsquema(
    'ResultadoPruebaCanal',
    objeto({
        estado: enumerado(['enviado', 'fallido']),
        error: { ...nulable(texto), description: 'Error real del servidor SMTP o de la Bot API' },
        destino: texto,
        origen: {
            ...enumerado(['global', 'empresa', 'entorno']),
            description: 'Configuración con la que se probó',
        },
        envio_id: id,
    }),
)

const variableCatalogo = objeto({
    nombre: { type: 'string', description: 'Nombre completo para Mustache: `factura.total_q`' },
    tipo: enumerado(['texto', 'numero', 'booleano']),
    ejemplo: { type: 'string', description: 'Valor de ejemplo (el de la vista previa), como texto' },
})

export const EventoNotificacion = definirEsquema(
    'EventoNotificacion',
    objeto({
        evento: {
            type: 'string',
            description: 'Evento de la plantilla (`factura.emitida`, `recordatorio.1`, `alerta.…`)',
        },
        nombre: { type: 'string', description: 'Nombre legible en español' },
        grupo: enumerado(['cliente', 'recordatorio', 'alerta']),
        tipo_aviso: {
            ...nulable(texto),
            description:
                'Interruptor de `avisos` de la configuración que lo apaga; null = no se apaga por tipo',
        },
        canales: { type: 'array', items: canal, description: 'Canales con plantilla de fábrica' },
        variables: {
            type: 'array',
            description:
                'Variables Mustache por grupo, las mismas que arma el aviso real. En las alertas, `alerta.*` sale de sus plantillas de fábrica y el ejemplo es el nombre',
            items: objeto({
                grupo: { type: 'string', description: 'Primer nivel: `empresa`, `factura`, `alerta`…' },
                etiqueta: texto,
                variables: { type: 'array', items: variableCatalogo },
            }),
        },
    }),
)

export const VistaPreviaPlantilla = definirEsquema(
    'VistaPreviaPlantilla',
    objeto({
        evento: texto,
        canal,
        asunto: nulable(texto),
        cuerpo: texto,
        mensaje: {
            type: 'string',
            description:
                'Lo que recibe el destinatario: en Telegram, asunto y cuerpo en un solo texto (máx. 4096)',
        },
        variables_desconocidas: {
            type: 'array',
            items: texto,
            description: 'Variables que la plantilla usa y el evento no trae: se renderizan vacías',
        },
    }),
)

const entrega = enumerado(['pendiente', 'enviado', 'fallido'])

export const ConsentimientoWhatsapp = definirEsquema(
    'ConsentimientoWhatsapp',
    objeto(
        {
            id,
            empresa_id: { ...id, description: 'Empresa del permiso de contacto (obligatoria en Iris)' },
            cliente_id: id,
            canal: enumerado(['whatsapp']),
            estado: enumerado(['acepta', 'baja']),
            origen: enumerado(['argos_panel', 'argos_portal']),
            ocurrido_en: instante,
            telefono: {
                ...nulable(texto),
                description:
                    'Número de un contacto (E.164) o null = el permiso del cliente (contrato Iris 0.10.0 §6.4)',
            },
            idempotency_key: {
                type: 'string',
                description:
                    '`argos:consentimiento:<empresa_id>:<cliente_id>:whatsapp:<ocurrido_en>` (contrato Iris §6.4); con número, `…:whatsapp:<h>:<ocurrido_en>` (`<h>`: 16 primeros hex del HMAC-SHA256 de `consentimiento:` + número E.164 con el secreto de webhooks del conector, contrato 0.12.1; el número solo va en el cuerpo)',
            },
            entrega: {
                ...entrega,
                description:
                    '`pendiente`: en la cola hacia Iris (sale al activarse el conector); `enviado`; `fallido`',
            },
            intentos: entero,
            ultimo_error: nulable(texto),
            enviado_en: nulable(instante),
            consentimiento_id: { ...nulable(texto), description: 'Id del registro en Iris (al entregarse)' },
            estado_vigente: {
                ...nulable(enumerado(['acepta', 'baja'])),
                description:
                    'Estado que quedó vigente en Iris; puede diferir de `estado` (una baja dada en el chat manda)',
            },
        },
        ['telefono'],
    ),
)

export const WhatsappCliente = definirEsquema(
    'WhatsappCliente',
    objeto({
        cliente_id: id,
        canal: objeto({
            activo: {
                type: 'boolean',
                description: 'Interruptor de WhatsApp en la configuración que aplica',
            },
            disponible: {
                type: 'boolean',
                description: 'Encendido y con el conector Iris activo con contrato ≥ 0.6.0',
            },
            motivo: { ...nulable(texto), description: 'Por qué no está disponible' },
        }),
        contacto: {
            ...nulable(
                objeto({
                    estado: enumerado(['acepta', 'baja']),
                    ocurrido_en: instante,
                    origen: {
                        type: 'string',
                        description:
                            '`argos_panel`, `argos_portal`, `iris_vigente` (Iris respondió otro estado vigente) o, con una baja que dio el cliente en Iris, `iris_cliente` / `iris_agente`',
                    },
                }),
            ),
            description:
                'Último estado de contacto por WhatsApp conocido en Argos (el registro vive en Iris)',
        },
        ultimo_consentimiento: nulable(ConsentimientoWhatsapp),
    }),
)

/*
| Plantillas de recordatorio (R1, `contratos/recordatorios.md`)
*/

export const PasoRecordatorio = definirEsquema(
    'PasoRecordatorio',
    objeto({
        orden: { type: 'integer', minimum: 1, maximum: 8 },
        disparador: enumerado(['vencimiento', 'corte_proximo', 'promesa_por_vencer']),
        dias: { type: 'integer', minimum: -60, maximum: 60, description: 'Negativo antes, positivo después' },
        hora: { type: 'string', description: 'HH:MM, hora de Guatemala' },
        aviso: enumerado(['factura_por_vencer', 'factura_vencida', 'corte_proximo', 'promesa_por_vencer']),
        evento_plantilla: enumerado([
            'recordatorio.1',
            'recordatorio.2',
            'recordatorio.3',
            'recordatorio.corte_proximo',
            'recordatorio.promesa_por_vencer',
        ]),
        canales: { type: 'array', items: canal, description: 'Vacío = el que elija Iris' },
        activo: booleano,
    }),
)

export const PlantillaRecordatorio = definirEsquema(
    'PlantillaRecordatorio',
    objeto({
        id,
        empresa_id: id,
        nombre: texto,
        descripcion: nulable(texto),
        por_defecto: booleano,
        servicio_id: { ...nulable(id), description: 'Con valor: la personalizada de ese servicio' },
        retirada_en: nulable(instante),
        retirada_por: nulable(id),
        motivo_retiro: nulable(texto),
        pasos: { type: 'array', items: PasoRecordatorio },
        ...auditable,
    }),
)

const origenRecordatorio = enumerado([
    'personalizada',
    'asignada_servicio',
    'asignada_suscripcion',
    'por_defecto',
])

export const RecordatoriosDestino = definirEsquema(
    'RecordatoriosDestino',
    objeto({
        empresa_id: id,
        servicio_id: nulable(id),
        suscripcion_id: nulable(id),
        origen: { ...nulable(origenRecordatorio), description: 'De dónde sale la plantilla que rige' },
        plantilla: { anyOf: [PlantillaRecordatorio, { type: 'null' }], description: 'La que rige' },
        asignada: {
            anyOf: [objeto({ plantilla_id: id, nombre: texto, retirada: booleano }), { type: 'null' }],
            description: 'La asignada (aunque la personalizada la tape); null = la por defecto',
        },
        personalizada: booleano,
    }),
)

export const AsignacionRecordatorio = definirEsquema(
    'AsignacionRecordatorio',
    objeto({
        empresa_id: id,
        servicio_id: nulable(id),
        suscripcion_id: nulable(id),
        plantilla_id: { ...nulable(id), description: 'null = la por defecto de la empresa' },
        cambio: booleano,
    }),
)

export const AsignacionRecordatorioMasiva = definirEsquema(
    'AsignacionRecordatorioMasiva',
    objeto({ plantilla_id: id, asignados: entero, sin_cambios: entero }),
)

export const AvisoPagoWhatsapp = definirEsquema(
    'AvisoPagoWhatsapp',
    objeto({
        pago_id: id,
        cliente_id: id,
        empresa_id: id,
        canal: objeto({
            activo: {
                type: 'boolean',
                description: 'Interruptor de WhatsApp en la configuración de la empresa del pago',
            },
            disponible: {
                type: 'boolean',
                description: 'Encendido y con el conector Iris activo con contrato ≥ 0.6.0',
            },
            motivo: { ...nulable(texto), description: 'Por qué no está disponible' },
        }),
        plantilla_activa: {
            type: 'boolean',
            description:
                'La plantilla `whatsapp` de `pago.registrado` o `comprobante.aprobado` (`pago_recibido`) está activa',
        },
        envio: {
            ...nulable(
                objeto({
                    id,
                    evento: texto,
                    estado: enumerado(['encolado', 'enviado', 'fallido', 'omitido']),
                    error: nulable(texto),
                    motivo: nulable(texto),
                    enviado_en: nulable(instante),
                    entregado_en: nulable(instante),
                    leido_en: nulable(instante),
                    created_at: instante,
                }),
            ),
            description:
                'Último envío por WhatsApp (Iris) de este pago; null si aún no se programa o no corresponde',
        },
    }),
)

/*
| Plantillas de WhatsApp de Iris (contrato Iris 0.13.0 §6.7, A52): solo lectura
*/

const canalIris = enumerado(['whatsapp', 'correo', 'telegram'])

export const PlantillaWhatsappIris = definirEsquema(
    'PlantillaWhatsappIris',
    objeto({
        nombre: texto,
        idioma: nulable(texto),
        categoria: nulable(texto),
        estado: {
            ...texto,
            description:
                'Estado de Meta tal como lo da Iris (`APPROVED`, `FLAGGED`, `PENDING`, `REJECTED`, `PAUSED`, `DISABLED`, `IN_APPEAL`, `LIMIT_EXCEEDED`), sin motivo de rechazo',
        },
        aprobada: {
            ...booleano,
            description:
                'Utilizable: `estado` es exactamente `APPROVED` o `FLAGGED`; cualquier otro valor (también desconocido o en minúsculas) no',
        },
        codigos_aviso: { type: 'array', items: texto, description: 'Códigos de §6.3 que atiende' },
        vista_previa: { ...nulable(texto), description: 'Texto con las variables como `{{nombre}}`' },
        ruta: {
            ...nulable(texto),
            description:
                'Ficha de la plantilla en el panel de Iris (contrato 0.16.1 §6.7), tal como la dio Iris, p. ej. ' +
                '`/administracion/plantillas-whatsapp/482?empresa=3`: destino `plantilla_whatsapp` de ' +
                '`POST /integraciones/iris/abrir`. `null` con Iris < 0.16.1 o si no cumple el patrón: sin «Abrir en Iris»',
        },
    }),
)

export const AvisoWhatsappIris = definirEsquema(
    'AvisoWhatsappIris',
    objeto({
        codigo: { ...texto, description: 'Código de aviso de §6.3 que pide Argos' },
        plantilla_aprobada: booleano,
        plantillas: {
            type: 'array',
            items: objeto({ nombre: texto, idioma: nulable(texto) }),
            description: 'Plantillas aprobadas que atienden el código',
        },
        canales: {
            type: 'array',
            items: canalIris,
            description:
                'Canales donde Iris declara el código (`capacidades.mensajeria`, C8); vacío = Argos usa su texto local',
        },
        entrega_auto: {
            ...booleano,
            description: 'La empresa tiene `entrega_auto` (C12) y el código está en algún canal declarado',
        },
    }),
)

export const PlantillasWhatsappIris = definirEsquema(
    'PlantillasWhatsappIris',
    objeto({
        empresa_id: id,
        leido_en: { ...instante, description: 'Momento de la lectura (sin caché: se lee en cada petición)' },
        plantillas: { type: 'array', items: PlantillaWhatsappIris },
        mensajeria: objeto({
            declarada: {
                ...booleano,
                description: 'Iris declara mensajería para la empresa (contrato ≥ 0.15.0)',
            },
            entrega_auto: booleano,
            canales: {
                type: 'array',
                items: objeto({ canal: canalIris, codigos: { type: 'array', items: texto } }),
            },
        }),
        avisos: { type: 'array', items: AvisoWhatsappIris },
    }),
)
