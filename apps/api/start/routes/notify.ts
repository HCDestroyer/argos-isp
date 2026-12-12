/*
|--------------------------------------------------------------------------
| Rutas de notificaciones (A6): plantillas y registro de envíos
|--------------------------------------------------------------------------
*/
import { definirRuta, type Ruta } from '#shared/rutas'
import { lista, pagina } from '#shared/openapi/esquemas'
import {
    ConfiguracionNotificaciones,
    EnvioNotificacion,
    EventoNotificacion,
    VistaPreviaPlantilla,
    PlantillaNotificacion,
    RecordatorioPago,
    ResultadoPruebaCanal,
    TelegramWebhookRespuesta,
    ConsentimientoWhatsapp,
    WhatsappCliente,
    AvisoPagoWhatsapp,
    PlantillasWhatsappIris,
} from '#notify/esquemas'
import { plantillasWhatsappIris } from '#notify/plantillas_whatsapp_iris'
import { EmpresaRequerida } from '#shared/empresa_activa'
import { exigirCliente } from '#core/acceso_empresa'
import { dimensionesDePago } from '#billing/pagos'
import { exigirAcceso } from '#billing/empresa'
import { verAvisoPagoWhatsapp, verWhatsappCliente } from '#notify/consentimientos'
import RegistrarConsentimientoWhatsapp from '#notify/actions/registrar_consentimiento_whatsapp'
import { listarEnvios, listarPlantillas, listarRecordatorios } from '#notify/consultas'
import { catalogoEventos, vistaPrevia } from '#notify/catalogo'
import db from '@adonisjs/lucid/services/db'
import EditarPlantillaNotificacion from '#notify/actions/editar_plantilla_notificacion'
import EditarRecordatorio from '#notify/actions/editar_recordatorio'
import * as v from '#notify/validators'
import { NoAutenticado } from '#shared/errores'
import { configBotGlobal, secretoCoincide } from '#notify/telegram/config'
import { procesarActualizacion } from '#notify/telegram/bot'
import { configuracionesDelBot, construirCanal } from '#notify/configuracion'
import {
    listarConfiguracionesEmpresas,
    verConfiguracionEmpresa,
    verConfiguracionGlobal,
} from '#notify/configuracion_panel'
import ConfigurarNotificaciones from '#notify/actions/configurar_notificaciones'
import ProbarCanalNotificacion from '#notify/actions/probar_canal_notificacion'
import recordatorios from '#start/routes/recordatorios'

const DESCRIPCION_CONFIGURACION =
    'Global (`empresa_id` null) o de una empresa (`hereda` = usa la global). Los secretos ' +
    '(contraseña SMTP, token del bot, secreto del webhook) salen siempre como `***` y en la ' +
    'auditoría también; solo se reemplazan (texto) o se borran (null). Contrato en ' +
    '`.claude/integration/a6.md` (pantallas de A4).'

const notify: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/notificaciones/consentimientos',
        operacion: 'notificacionesConsentimientoRegistrar',
        resumen: 'Registrar «Acepta avisos por WhatsApp» de un cliente (permiso de contacto hacia Iris)',
        descripcion:
            'Contrato Iris 0.6.0 §6.4 (A21). Lo llama el panel al crear o editar un cliente con la casilla ' +
            '(`origen = argos_panel`; el portal usa la misma acción con `argos_portal`). El registro vive ' +
            'solo en Iris: queda en la cola hacia `POST <iris>/mensajeria/consentimientos` ' +
            '(`entrega: pendiente`) y sale con el conector activo y contrato ≥ 0.6.0. Con `baja`, Argos ' +
            'deja de pedir avisos por WhatsApp al instante. Queda en la línea de tiempo del cliente.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.registrar_consentimiento',
        cuerpo: v.registrarConsentimientoValidator,
        idempotente: true,
        respuesta: {
            status: 201,
            descripcion: 'Consentimiento en la cola hacia Iris',
            esquema: ConsentimientoWhatsapp,
        },
        handler: async (ctx, { cuerpo }) => {
            await exigirCliente(ctx, cuerpo.cliente_id)
            return new RegistrarConsentimientoWhatsapp().execute(
                {
                    cliente_id: cuerpo.cliente_id,
                    estado: cuerpo.estado,
                    origen: 'argos_panel',
                    empresa_id: cuerpo.empresa_id ?? ctx.empresa?.activa ?? null,
                    telefono: cuerpo.telefono ?? null,
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notificaciones/whatsapp/clientes/:id',
        operacion: 'notificacionesWhatsappCliente',
        resumen:
            'WhatsApp de un cliente: canal disponible, último estado de contacto y última marca enviada a Iris',
        descripcion:
            'Para la ficha del cliente y la casilla «Acepta avisos por WhatsApp» (A4). `contacto.estado = baja` ' +
            'con `origen` `iris_*` es una baja que el cliente dio en el chat (`contacto.baja`, §6.4): Argos ya ' +
            'no le pide avisos por WhatsApp. No muestra el número: lo tiene Iris.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver',
        respuesta: { status: 200, descripcion: 'WhatsApp del cliente', esquema: WhatsappCliente },
        handler: async (ctx, { params }) => {
            await exigirCliente(ctx, Number(params.id))
            return verWhatsappCliente(Number(params.id), ctx.empresa?.activa ?? null)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/iris/plantillas-whatsapp',
        operacion: 'irisPlantillasWhatsapp',
        resumen: 'Plantillas de WhatsApp de Iris y qué avisos tienen plantilla aprobada (solo lectura)',
        descripcion:
            'Contrato Iris 0.13.0 §6.7 (A52). De la empresa activa (`X-Empresa-Id`; sin ella y con varias ' +
            'empresas, 422 `empresa_requerida`). Se lee de Iris en cada petición (sin caché) con el token del ' +
            'conector y se combina con `capacidades.mensajeria` (C1, C8, C12): por cada código de §6.3 que ' +
            'pide Argos, si tiene plantilla aprobada, en qué canales lo declara Iris y si sale con ' +
            '`entrega_auto`. Las plantillas se editan solo en Iris. Errores: 422 `iris_apagado` (conector ' +
            'apagado o sin URL/token), 422 `iris_contrato_anterior` (contrato < 0.13.0), 422 ' +
            '`iris_empresa_no_permitida` (empresa fuera del alcance del conector), 504 `iris_sin_respuesta` ' +
            '(timeout de 5 s) y 502 `iris_error` (cualquier otro error de Iris). Nunca trae ids de WABA o Meta ' +
            'ni motivos de rechazo.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver_plantillas_iris',
        respuesta: {
            status: 200,
            descripcion: 'Plantillas y avisos de la empresa',
            esquema: PlantillasWhatsappIris,
        },
        handler: async (ctx) => {
            const empresaId = ctx.empresa?.activa ?? null
            if (empresaId === null) throw new EmpresaRequerida()
            return plantillasWhatsappIris(empresaId)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notificaciones/pagos/:id/whatsapp',
        operacion: 'notificacionesPagoWhatsapp',
        resumen: 'Comprobante de un pago por WhatsApp (Iris): canal disponible y estado del envío',
        descripcion:
            'Para la pantalla de éxito del cobro (A4). Con permiso `pagos.ver`, no `notificaciones.ver`: el ' +
            'cajero lo ve. El comprobante lo manda Iris al registrarse el pago (`pago_recibido`); aquí solo ' +
            'se lee. `envio` null = aún no se programa. No muestra el número ni el texto.',
        etiqueta: 'notificaciones',
        permiso: 'pagos.ver',
        respuesta: { status: 200, descripcion: 'Aviso del pago', esquema: AvisoPagoWhatsapp },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAcceso(ctx, await dimensionesDePago(id))
            return verAvisoPagoWhatsapp(id)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notificaciones/plantillas',
        operacion: 'notificacionesPlantillasListar',
        resumen: 'Listar plantillas de notificación (por evento y canal)',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver',
        respuesta: { status: 200, descripcion: 'Plantillas', esquema: lista(PlantillaNotificacion) },
        handler: () => listarPlantillas(),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notificaciones/eventos',
        operacion: 'notificacionesEventosListar',
        resumen: 'Eventos con plantilla y sus variables Mustache (con ejemplos)',
        descripcion:
            'Avisos al cliente, recordatorios y alertas al equipo. Las variables son las que arma el aviso ' +
            'real para ese evento; la empresa es la activa (o la principal), con sus datos reales.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver',
        respuesta: { status: 200, descripcion: 'Eventos', esquema: lista(EventoNotificacion) },
        handler: (ctx) => catalogoEventos(db.connection(), ctx.empresa?.activa ?? null),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/notificaciones/plantillas/vista-previa',
        operacion: 'notificacionesPlantillasVistaPrevia',
        resumen: 'Vista previa de una plantilla con datos de ejemplo del evento (no guarda)',
        descripcion:
            'Renderiza asunto y cuerpo como el envío real, con el ejemplo de `GET /notificaciones/eventos` ' +
            'y la empresa activa. 422 si el evento no tiene plantilla o el Mustache no es válido. ' +
            '`variables_desconocidas` lista lo que la plantilla usa y el evento no trae.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver',
        cuerpo: v.vistaPreviaPlantillaValidator,
        respuesta: { status: 200, descripcion: 'Vista previa', esquema: VistaPreviaPlantilla },
        handler: (ctx, { cuerpo }) => vistaPrevia(db.connection(), cuerpo, ctx.empresa?.activa ?? null),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/notificaciones/plantillas/:id',
        operacion: 'notificacionesPlantillasEditar',
        resumen: 'Editar asunto, cuerpo o activación de una plantilla de notificación',
        descripcion: 'Valida la sintaxis Mustache (422). Variables en apps/api/app/notify/README.md.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.editar',
        cuerpo: v.editarPlantillaNotificacionValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Plantilla actualizada', esquema: PlantillaNotificacion },
        handler: (ctx, { cuerpo, params }) =>
            new EditarPlantillaNotificacion().execute(
                { ...cuerpo, id: Number(params.id) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notificaciones/envios',
        operacion: 'notificacionesEnviosListar',
        resumen: 'Registro de envíos (por cliente, evento, canal o estado)',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver',
        query: v.listarEnviosValidator,
        respuesta: { status: 200, descripcion: 'Página de envíos', esquema: pagina(EnvioNotificacion) },
        handler: (_ctx, { query }) => listarEnvios(query),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notificaciones/recordatorios',
        operacion: 'notificacionesRecordatoriosListar',
        resumen: 'Recordatorios de pago configurados (hasta tres)',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver',
        respuesta: { status: 200, descripcion: 'Recordatorios', esquema: lista(RecordatorioPago) },
        handler: () => listarRecordatorios(),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/notificaciones/recordatorios/:id',
        operacion: 'notificacionesRecordatoriosEditar',
        resumen: 'Configurar un recordatorio de pago: días respecto al vencimiento, hora y activo',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.editar',
        cuerpo: v.editarRecordatorioValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Recordatorio actualizado', esquema: RecordatorioPago },
        handler: (ctx, { cuerpo, params }) =>
            new EditarRecordatorio().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notificaciones/configuracion',
        operacion: 'notificacionesConfiguracionVer',
        resumen: 'Configuración global de los canales de notificación (correo y Telegram)',
        descripcion:
            DESCRIPCION_CONFIGURACION +
            ' Sin configuración guardada (`origen: entorno`) muestra lo que rige: las variables de entorno.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver',
        respuesta: { status: 200, descripcion: 'Configuración global', esquema: ConfiguracionNotificaciones },
        handler: () => verConfiguracionGlobal(),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/notificaciones/configuracion',
        operacion: 'notificacionesConfiguracionGuardar',
        resumen: 'Guardar la configuración global de los canales (servidor, credenciales, interruptores)',
        descripcion:
            DESCRIPCION_CONFIGURACION +
            ' `version: 0` la crea si no existe. Emite `notificaciones.config_cambiada`: el worker la ' +
            'recarga sin reiniciarse.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.configurar',
        cuerpo: v.configurarNotificacionesGlobalValidator,
        versionada: true,
        respuesta: {
            status: 200,
            descripcion: 'Configuración guardada',
            esquema: ConfiguracionNotificaciones,
        },
        handler: (ctx, { cuerpo }) =>
            new ConfigurarNotificaciones().execute({ ...cuerpo, empresa_id: null }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/notificaciones/configuracion/probar',
        operacion: 'notificacionesConfiguracionProbar',
        resumen: 'Enviar una prueba por correo o Telegram con la configuración global guardada',
        descripcion:
            'No mira los interruptores. Responde 200 aunque falle: `estado: fallido` y `error` con el ' +
            'mensaje real del servidor SMTP o de la Bot API. Queda en `notify.envios`.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.probar',
        cuerpo: v.probarCanalValidator,
        respuesta: { status: 200, descripcion: 'Resultado de la prueba', esquema: ResultadoPruebaCanal },
        handler: (ctx, { cuerpo }) =>
            new ProbarCanalNotificacion().execute({ ...cuerpo, empresa_id: null }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notificaciones/configuracion/empresas',
        operacion: 'notificacionesConfiguracionEmpresasListar',
        resumen: 'Empresas con configuración de canales guardada (propia o marcada para heredar)',
        descripcion: DESCRIPCION_CONFIGURACION,
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver',
        respuesta: {
            status: 200,
            descripcion: 'Configuraciones por empresa',
            esquema: lista(ConfiguracionNotificaciones),
        },
        handler: () => listarConfiguracionesEmpresas(),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/notificaciones/configuracion/empresas/:empresaId',
        operacion: 'notificacionesConfiguracionEmpresaVer',
        resumen: 'Configuración de canales de una empresa (o `hereda` si no tiene la suya)',
        descripcion: DESCRIPCION_CONFIGURACION,
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.ver',
        respuesta: {
            status: 200,
            descripcion: 'Configuración de la empresa',
            esquema: ConfiguracionNotificaciones,
        },
        handler: (_ctx, { params }) => verConfiguracionEmpresa(Number(params.empresaId)),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/notificaciones/configuracion/empresas/:empresaId',
        operacion: 'notificacionesConfiguracionEmpresaGuardar',
        resumen: 'Guardar la configuración de canales de una empresa (o volver a heredar la global)',
        descripcion: DESCRIPCION_CONFIGURACION + ' `version: 0` la crea si no existe.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.configurar',
        cuerpo: v.configurarNotificacionesEmpresaValidator,
        versionada: true,
        respuesta: {
            status: 200,
            descripcion: 'Configuración guardada',
            esquema: ConfiguracionNotificaciones,
        },
        handler: (ctx, { cuerpo, params }) =>
            new ConfigurarNotificaciones().execute(
                { ...cuerpo, empresa_id: Number(params.empresaId) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/notificaciones/configuracion/empresas/:empresaId/probar',
        operacion: 'notificacionesConfiguracionEmpresaProbar',
        resumen: 'Enviar una prueba con la configuración de la empresa (o la global si hereda)',
        descripcion: 'Igual que `POST /notificaciones/configuracion/probar`.',
        etiqueta: 'notificaciones',
        permiso: 'notificaciones.probar',
        cuerpo: v.probarCanalValidator,
        respuesta: { status: 200, descripcion: 'Resultado de la prueba', esquema: ResultadoPruebaCanal },
        handler: (ctx, { cuerpo, params }) =>
            new ProbarCanalNotificacion().execute(
                { ...cuerpo, empresa_id: Number(params.empresaId) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/telegram/webhook/:bot',
        operacion: 'telegramWebhookBot',
        resumen: 'Webhook de un bot de Telegram por su id (lo llama Telegram, no el panel)',
        descripcion:
            'Una URL por bot: `:bot` es el id público del bot (parte numérica del token, ' +
            '`telegram.bot_id` de la configuración). Autenticado con ' +
            '`X-Telegram-Bot-Api-Secret-Token` = el secreto del webhook de ese bot (401 si falta, no ' +
            'coincide o el bot no está configurado). Responde por el mismo bot. Mismos comandos que ' +
            '`POST /telegram/webhook`.',
        etiqueta: 'notificaciones',
        seguridad: 'publico',
        permiso: null,
        parametros: { bot: { type: 'string', pattern: '^\\d{1,20}$', description: 'Id del bot' } },
        cuerpo: v.telegramActualizacionValidator,
        respuesta: { status: 200, descripcion: 'Actualización procesada', esquema: TelegramWebhookRespuesta },
        handler: async (ctx, { cuerpo, params }) => {
            const secreto = ctx.request.header('x-telegram-bot-api-secret-token')
            const candidatas = await configuracionesDelBot(String(params.bot))
            const config = candidatas.find((c) => secretoCoincide(secreto, c.telegram.webhookSecreto))
            if (!config) throw new NoAutenticado('Secreto del webhook de Telegram inválido')
            await procesarActualizacion(cuerpo, ctx.contextoAccion('webhook'), {
                canal: construirCanal(config, 'telegram'),
                botId: String(params.bot),
            })
            return { ok: true }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/telegram/webhook',
        operacion: 'telegramWebhook',
        resumen: 'Webhook del bot de Telegram (lo llama Telegram, no el panel)',
        descripcion:
            'Bot de la configuración global (ruta anterior a `/telegram/webhook/:bot`). Autenticado ' +
            'con el header `X-Telegram-Bot-Api-Secret-Token` = el secreto del webhook global ' +
            '(401 si falta o no coincide; sin secreto configurado rechaza todo). Comandos: ' +
            '`/start <código>` vincula el chat (código de `GenerarCodigoTelegram`), `/estado`, ' +
            '`/desvincular`, `/ayuda`. Responde por la Bot API; contrato en ' +
            '`.claude/integration/contratos/telegram.md`.',
        etiqueta: 'notificaciones',
        seguridad: 'publico',
        permiso: null,
        cuerpo: v.telegramActualizacionValidator,
        respuesta: { status: 200, descripcion: 'Actualización procesada', esquema: TelegramWebhookRespuesta },
        handler: async (ctx, { cuerpo }) => {
            const secreto = ctx.request.header('x-telegram-bot-api-secret-token')
            const bot = await configBotGlobal()
            if (!secretoCoincide(secreto, bot.secreto)) {
                throw new NoAutenticado('Secreto del webhook de Telegram inválido')
            }
            await procesarActualizacion(cuerpo, ctx.contextoAccion('webhook'))
            return { ok: true }
        },
    }),
    ...recordatorios,
]

export default notify
