/*
|--------------------------------------------------------------------------
| Conector Iris (A1): contrato `.claude/integration/contratos/iris.md` §1
|--------------------------------------------------------------------------
|
| Réplica del conector Horus: configuración, usuario técnico y sus tokens, enlace de conexión,
| autologin en los dos sentidos y resolver de IPs. Solo validan y llaman acciones.
|
*/
import type { HttpContext } from '@adonisjs/core/http'
import { definirRuta, type Ruta } from '#shared/rutas'
import { lista } from '#shared/openapi/esquemas'
import { Prohibido } from '#shared/errores'
import { urlPublicaApi } from '#integraciones/horus/panel'
import { hashCodigo } from '#integraciones/horus/actions/generar_enlace_horus'
import { ResolucionIpsHorus, TicketSsoEmitido, TokenApi } from '#core/esquemas'
import * as v from '#core/validators'
import ResolverIps from '#core/actions/resolver_ips'
import VerificarIdentidadCliente from '#core/actions/verificar_identidad_cliente'
import { DemasiadosIntentosIdentidad } from '#core/limite_identidad'
import { exigirCliente } from '#core/acceso_empresa'
import EmitirTicketSso from '#core/actions/emitir_ticket_sso'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import RevocarTokenIris from '#core/actions/revocar_token_iris'
import { listarTokensIris, usuarioIris } from '#core/integraciones_iris'
import { alcanceDePermiso } from '#core/acl'
import { alcancesDelToken } from '#middleware/autorizar_middleware'
import { definirEsquema, id, objeto } from '#shared/openapi/esquemas'
import ConfigurarIris from '#integraciones/iris/actions/configurar_iris'
import GenerarEnlaceIris from '#integraciones/iris/actions/generar_enlace_iris'
import CanjearEnlaceIris from '#integraciones/iris/actions/canjear_enlace_iris'
import AbrirEnIris from '#integraciones/iris/actions/abrir_en_iris'
import AutorizarIris from '#integraciones/iris/actions/autorizar_iris'
import InformarContratoIris, { ContratoRegresivo } from '#integraciones/iris/actions/informar_contrato_iris'
import InformarSincronizacionIris from '#integraciones/iris/actions/informar_sincronizacion_iris'
import RevocarConexionIris from '#integraciones/iris/actions/revocar_conexion_iris'
import { vistaPreviaAutorizacionIris } from '#integraciones/iris/autorizacion'
import { estadoConectorIris, verConectorIris } from '#integraciones/iris/configuracion'
import * as vi from '#integraciones/iris/validators'
import { leerEmpresasIris } from '#integraciones/iris/empresas_iris'
import {
    AutorizacionIris,
    CanjeConexionIris,
    ConectorIris,
    ContratoConectorIris,
    EmpresasIris,
    EnlaceConexionIris,
    EstadoConectorIris,
    SincronizacionIrisGuardada,
    TicketIris,
    VerificacionIdentidad,
    VistaPreviaAutorizacionIris,
} from '#integraciones/iris/esquemas'

const TokenIrisCreado = definirEsquema(
    'TokenIrisCreado',
    objeto({
        token: { type: 'string', description: 'Valor `atk_…`; se muestra una sola vez' },
        datos: TokenApi,
        usuario_id: { ...id, description: 'Usuario técnico Iris' },
    }),
)

/** Id del token `atk_` con que se autenticó la petición; null con sesión o cookie. */
function tokenDeLaPeticion(ctx: HttpContext): number | null {
    if (ctx.auth.authenticatedViaGuard !== 'tokens') return null
    const tokenId = ctx.auth.use('tokens').token?.id
    return tokenId === undefined ? null : Number(tokenId)
}

/**
 * `GET /integraciones/iris/estado`: el panel con `iris.abrir` (botón «Ver en Iris») o el token del
 * usuario técnico Iris, que lee ahí `version_argos` y `contrato` (contrato 0.5.0). 403 a los demás.
 */
async function exigirEstadoIris(ctx: HttpContext) {
    const usuario = ctx.auth.user!
    if ((await alcanceDePermiso(usuario.id, 'iris.abrir', alcancesDelToken(ctx))) !== null) return
    if (tokenDeLaPeticion(ctx) !== null && (await usuarioIris()) === usuario.id) return
    throw new Prohibido('Se requiere el permiso iris.abrir o el token de la integración Iris')
}

/** URL pública de la API de Argos (donde Iris canjea el enlace). */
function baseArgos(ctx: HttpContext): string {
    return urlPublicaApi() ?? `${ctx.request.protocol()}://${ctx.request.host()}`
}

const iris: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/iris',
        operacion: 'irisVer',
        resumen: 'Conector Iris (secretos como ***)',
        etiqueta: 'integraciones',
        permiso: 'iris.ver',
        respuesta: { status: 200, descripcion: 'Conector', esquema: ConectorIris },
        handler: () => verConectorIris(),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/iris/estado',
        operacion: 'irisEstado',
        resumen: 'Si "Ver en Iris" puede funcionar, versión de Argos y del contrato (sin URL ni secretos)',
        descripcion:
            'Con el permiso `iris.abrir` (botón «Ver en Iris» del panel) o con el token `atk_` del usuario ' +
            'técnico Iris (403 a cualquier otro). `version_argos` es la versión instalada (`GET /version`) y ' +
            '`contrato` la del contrato Iris ↔ Argos que habla este Argos (contrato Iris 0.5.0).',
        etiqueta: 'integraciones',
        // `iris.abrir` o el token de Iris (que no lo tiene): lo comprueba `exigirEstadoIris`
        permiso: null,
        respuesta: { status: 200, descripcion: 'Estado', esquema: EstadoConectorIris },
        handler: async (ctx) => {
            await exigirEstadoIris(ctx)
            return estadoConectorIris()
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/iris/empresas',
        operacion: 'irisEmpresas',
        resumen: 'Iris relee las empresas de su alcance (servidor a servidor)',
        descripcion:
            'Contrato Iris 0.18.0 (§2.5 y §15). Solo con el token `atk_` del usuario técnico Iris (403 con una ' +
            'sesión del panel o con el token de otro usuario). Sin cabeceras `X-Iris-*`. Las empresas del alcance ' +
            'del usuario técnico (con `alcance_global`, todas), **inactivas incluidas** con `activa: false`, en ' +
            'orden de id y sin paginar. Cada una con la forma de `empresas[]` del canje (`id`, `nombre`, `nit`) ' +
            'más `activa` y `es_demo`. Solo lectura: no audita.',
        etiqueta: 'integraciones',
        // solo el token de Iris (que no tiene un permiso propio para esto): lo comprueba `leerEmpresasIris`
        permiso: null,
        respuesta: { status: 200, descripcion: 'Empresas del alcance de Iris', esquema: EmpresasIris },
        handler: (ctx) => leerEmpresasIris(ctx),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/integraciones/iris/contrato',
        operacion: 'irisInformarContrato',
        resumen: 'Iris informa la versión del contrato que habla (servidor a servidor)',
        descripcion:
            'Contrato Iris 0.5.0 («Versión y compatibilidad»). Solo con el token `atk_` del usuario técnico ' +
            'Iris (403 con cualquier otra credencial; si el conector se preparó con un enlace, solo el `atk_` de ' +
            'ese canje). Guarda `contrato` (semver) en el conector: Argos solo envía los webhooks nuevos de ' +
            '0.5.0 a un conector con contrato ≥ 0.5.0. Permiso `sso.emitir`, que el token de Iris ya tiene. ' +
            'Responde `contrato_iris` (el guardado) y, como el canje, `version_argos` y `contrato` (el de Argos). ' +
            'Contrato 0.6.2: `receptor_argos` opcional (false = Iris no tiene el receptor de Argos: ' +
            '`GET /integraciones/iris` pasa a `requiere_reconectar: true`); omitido, se conserva el anterior. ' +
            'Contrato 0.14.0 (§3.3, §4.5): una versión menor que la última aceptada responde 409 contrato_regresivo ' +
            '(no se guarda y se avisa al admin; bajar exige un canje nuevo aprobado en el panel); una mayor que el ' +
            '`contrato` que habla Argos, 422 contrato_no_soportado (no se registra). Al pasar a ≥ 0.14.0 empieza la ' +
            'carga inicial de vínculos de técnicos, que Iris cierra con `vinculos_cargados` (§6.6, N-1).',
        etiqueta: 'integraciones',
        permiso: 'sso.emitir',
        cuerpo: vi.contratoIrisValidator,
        respuesta: { status: 200, descripcion: 'Contrato guardado', esquema: ContratoConectorIris },
        handler: async (ctx, { cuerpo }) => {
            const salida = await new InformarContratoIris().execute(
                {
                    contrato: cuerpo.contrato,
                    receptor_argos: cuerpo.receptor_argos ?? null,
                    ...(cuerpo.token_portal !== undefined ? { token_portal: cuerpo.token_portal } : {}),
                    ...(cuerpo.vinculos_cargados !== undefined
                        ? { vinculos_cargados: cuerpo.vinculos_cargados }
                        : {}),
                    atk_id: tokenDeLaPeticion(ctx),
                },
                ctx.contextoAccion(),
            )
            // 0.14.0: el aviso al admin quedó guardado (outbox); la respuesta es el 409
            if (salida.regresivo) throw new ContratoRegresivo(salida.contrato_iris, cuerpo.contrato)
            return {
                contrato_iris: salida.contrato_iris,
                version_argos: salida.version_argos,
                contrato: salida.contrato,
            }
        },
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/integraciones/iris/sincronizacion',
        operacion: 'irisInformarSincronizacion',
        resumen: 'Iris informa el avance de su primera sincronización (servidor a servidor)',
        descripcion:
            'Contrato Iris 0.8.0 (§2.5). Solo con el token `atk_` del usuario técnico Iris, como ' +
            '`PUT /integraciones/iris/contrato` (403 con cualquier otra credencial; si el conector se preparó con ' +
            'un enlace, solo el `atk_` de ese canje). Permiso de ruta `sso.emitir`. Funciona con el conector ' +
            'apagado. Se guarda en el conector y sale en `GET /integraciones/iris` (`sincronizacion`). ' +
            'Idempotente: la misma `sincronizacion_id` con el mismo `actualizada_en` responde lo guardado. ' +
            '409 `sincronizacion_vieja` si `actualizada_en` es menor que el guardado para esa sincronización o ' +
            'si `sincronizacion_id` es más vieja que la guardada (UUID v7). Iris lo manda solo al cambiar de ' +
            'etapa o de estado.',
        etiqueta: 'integraciones',
        permiso: 'sso.emitir',
        cuerpo: vi.sincronizacionIrisValidator,
        respuesta: {
            status: 200,
            descripcion: 'Sincronización guardada',
            esquema: SincronizacionIrisGuardada,
        },
        handler: (ctx, { cuerpo }) =>
            new InformarSincronizacionIris().execute(
                { ...cuerpo, atk_id: tokenDeLaPeticion(ctx) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/integraciones/iris',
        operacion: 'irisConfigurar',
        resumen: 'Configurar el conector Iris a mano (URL, token iris_pat_, receptor, encendido)',
        descripcion:
            'Alternativa al enlace de conexión. El token y los secretos son de solo escritura (`***`). ' +
            'Encender exige URL y token (422). Solo https:// salvo `IRIS_PERMITIR_HTTP` (laboratorio).',
        etiqueta: 'integraciones',
        permiso: 'iris.configurar',
        cuerpo: vi.configurarIrisValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Conector', esquema: ConectorIris },
        handler: (ctx, { cuerpo }) => new ConfigurarIris().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/enlace',
        operacion: 'irisEnlaceGenerar',
        resumen: 'Generar enlace de conexión para pegar en Iris (15 min, un solo uso)',
        descripcion:
            'Contrato Iris §1.3. `https://<argos>/conectar#<codigo>` se muestra una sola vez; Argos guarda ' +
            'solo el SHA-256. Iris lo canjea en `POST /integraciones/iris/conexion/canjear`. Un enlace nuevo ' +
            'anula los anteriores sin usar.',
        etiqueta: 'integraciones',
        permiso: 'iris.configurar',
        respuesta: { status: 201, descripcion: 'Enlace', esquema: EnlaceConexionIris },
        handler: (ctx) => new GenerarEnlaceIris().execute({ base_url: baseArgos(ctx) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/iris/autorizar/vista-previa',
        operacion: 'irisAutorizarVistaPrevia',
        resumen: 'Conectar con un botón: qué Iris pide conectarse y qué empresas verá',
        descripcion:
            'Contrato Iris §1.4 paso 3, para la pantalla `/integraciones/iris/autorizar` del panel. Normaliza ' +
            '`iris` a `https://host[:puerto]`; `origen_conocido` dice si es el del conector Iris o está en ' +
            '`ARGOSISP_IRIS_ORIGENES` (si no, el admin escribe el dominio para confirmar). `empresas[]` y ' +
            '`alcance_global`, iguales a los del canje. 422 `iris_origen_invalido`.',
        etiqueta: 'integraciones',
        permiso: 'iris.configurar',
        query: vi.vistaPreviaAutorizarIrisValidator,
        respuesta: { status: 200, descripcion: 'Vista previa', esquema: VistaPreviaAutorizacionIris },
        handler: (_ctx, { query }) => vistaPreviaAutorizacionIris(query.iris),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/autorizar',
        operacion: 'irisAutorizar',
        resumen: 'Conectar con un botón: aprobar la conexión que Iris pidió (state + PKCE S256)',
        descripcion:
            'Contrato Iris §1.4 paso 4. Crea el mismo código de conexión de §1.3 (15 min, un uso; anula los ' +
            'anteriores sin usar), ligado al `code_challenge` y al origen de Iris, y responde `redirigir_a` = ' +
            '`<iris>/administracion/integraciones/argos/vuelta#codigo=…&api=<API_PUBLIC_URL>&state=…`. Origen ' +
            'desconocido (ni el conector ni `ARGOSISP_IRIS_ORIGENES`) exige `confirmar_origen` igual a su host. ' +
            '422 `iris_origen_invalido`, `iris_origen_no_confirmado` y `code_challenge_invalido`.',
        etiqueta: 'integraciones',
        permiso: 'iris.configurar',
        cuerpo: vi.autorizarIrisValidator,
        respuesta: { status: 200, descripcion: 'URL de vuelta a Iris', esquema: AutorizacionIris },
        handler: (ctx, { cuerpo }) =>
            new AutorizarIris().execute({ ...cuerpo, base_url: baseArgos(ctx) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/conexion/canjear',
        operacion: 'irisEnlaceCanjear',
        resumen: 'Canje del enlace de conexión de Argos (lo llama Iris, servidor a servidor)',
        descripcion:
            'Sin sesión: lo autentica el código. `sistema: "iris"`, `base_url` (origen de la API de Iris), ' +
            '`token` (`iris_pat_`) y `webhook` (receptor de Iris para §2.3 con su secreto). Devuelve el ' +
            '`atk_` del usuario técnico Iris (permisos de §1.1; revoca el del canje anterior), el receptor ' +
            'de Argos con su secreto (reservado) y `conector_id`. El conector queda apagado. 410 ' +
            '`enlace_vencido` si el código venció, se usó, se anuló o no existe; la misma petición repetida ' +
            'antes de vencer recibe la misma respuesta. Responde además `panel_url` (`PANEL_URL_PUBLICA`). ' +
            'Un código de «Conectar con un botón» (§1.4) exige `code_verifier`: si falta o no coincide, 401 ' +
            '`codigo_invalido` y el código queda gastado; el enlace de §1.3 no lo pide. Contrato 0.6.2: ' +
            '`receptor_argos` opcional (true = Iris guardó el receptor de esta respuesta); se guarda en el conector.',
        etiqueta: 'integraciones',
        seguridad: 'publico',
        permiso: null,
        cuerpo: vi.canjearEnlaceIrisValidator,
        respuesta: {
            status: 200,
            descripcion: 'Credenciales de Argos para Iris',
            esquema: CanjeConexionIris,
        },
        handler: (ctx, { cuerpo }) =>
            new CanjearEnlaceIris().execute(
                {
                    codigo_sha256: hashCodigo(cuerpo.codigo),
                    sistema: cuerpo.sistema,
                    base_url: cuerpo.base_url,
                    token: cuerpo.token,
                    webhook: cuerpo.webhook,
                    code_verifier: cuerpo.code_verifier ?? null,
                    contrato: cuerpo.contrato ?? null,
                    receptor_argos: cuerpo.receptor_argos ?? null,
                    token_portal: cuerpo.token_portal ?? null,
                },
                ctx.contextoAccion('webhook'),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/conexion/revocar',
        operacion: 'irisConexionRevocar',
        resumen: 'Iris revoca su propio token atk_ (por ejemplo, al rechazar un canje)',
        descripcion:
            'Contrato Iris 0.6.3. Solo con el token `atk_` del usuario técnico Iris, y revoca ese mismo token ' +
            '(403 con cualquier otra credencial). Si es el `atk_` de una reconexión pendiente, la descarta y ' +
            'el conector sigue igual con el `atk_` anterior. Si es el `atk_` del último canje, el conector queda ' +
            'desconectado: apagado, sin secretos, `estado_canje: desconectado` y `motivo_desconexion: ' +
            'revocado_por_iris` en `GET /integraciones/iris`, sin borrar el historial; volver a conectar es ' +
            'otro canje. Sin cuerpo; responde 204. Repetirlo con el mismo token responde 401 (el token ya no ' +
            'autentica): para Iris, 204 y 401 significan que el token ya no sirve. Permiso `sso.emitir`, que el ' +
            'token de Iris ya tiene (como `PUT /integraciones/iris/contrato`).',
        etiqueta: 'integraciones',
        permiso: 'sso.emitir',
        respuesta: { status: 204, descripcion: 'Token revocado' },
        handler: async (ctx) => {
            await new RevocarConexionIris().execute({ atk_id: tokenDeLaPeticion(ctx) }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/abrir',
        operacion: 'irisAbrir',
        resumen: 'Ver en Iris: URL de autologin con ticket de un solo uso',
        descripcion:
            'Contrato Iris §1.3. El servidor de Argos pide el ticket a Iris con el `iris_pat_` y devuelve ' +
            'solo la URL. Destinos `ticket`, `orden` y `prospecto` (con `id_externo`, ids de Iris) y, desde ' +
            'Iris 0.16.1, `plantilla_whatsapp` (con la `ruta` de la plantilla tal como la dio Iris; 422 ' +
            '`validacion` en `destino.ruta` si falta o no cumple el patrón). 422 `iris_apagado` con el ' +
            'conector apagado o sin configurar; 422 `iris_destino_rechazado` con el `detail` y los `errors[]` de ' +
            'Iris si Iris responde 422 (p. ej. la plantilla ya no existe); 502 `iris_error` con el error real si ' +
            'Iris falla.',
        etiqueta: 'integraciones',
        permiso: 'iris.abrir',
        cuerpo: vi.abrirEnIrisValidator,
        respuesta: { status: 200, descripcion: 'URL de Iris', esquema: TicketIris },
        handler: (ctx, { cuerpo }) =>
            new AbrirEnIris().execute({ destino: cuerpo.destino }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/sso/tickets',
        operacion: 'irisSsoTicket',
        resumen: 'Pedir un ticket de autologin para un usuario de Iris (servidor a servidor)',
        descripcion:
            'Igual que el de Horus: solo con el token `atk_` del usuario técnico Iris (403 con cualquier ' +
            'otra credencial; si el conector se preparó con un enlace, solo el `atk_` de ese canje, y 409 ' +
            '`iris_apagado` mientras esté apagado). Destino `cliente` o `servicio` con el id de Argos; ' +
            '**opcional** (contrato 0.7.0, «Vincular mi usuario de Argos»): sin destino el canje lleva al ' +
            'inicio del panel, también después de `POST /auth/sso/vincular`. `usuario.id_externo` es el id ' +
            'de `X-Iris-Actor: usuario:<id>` (1 a 64 caracteres A-Z a-z 0-9 _ -; si no, 422). ' +
            'Devuelve la URL del panel con el ticket en el fragmento (60 s, un solo uso).',
        etiqueta: 'integraciones',
        permiso: 'sso.emitir',
        cuerpo: v.emitirTicketSsoIrisValidator,
        respuesta: { status: 201, descripcion: 'Ticket emitido', esquema: TicketSsoEmitido },
        handler: (ctx, { cuerpo }) => {
            const tokenId =
                ctx.auth.authenticatedViaGuard === 'tokens' ? ctx.auth.use('tokens').token?.id : undefined
            if (!tokenId) {
                throw new Prohibido('Solo el token de la integración Iris puede pedir tickets de autologin')
            }
            return new EmitirTicketSso().execute(
                { ...cuerpo, conector: 'iris', atk_id: tokenId },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/verificar-identidad',
        operacion: 'irisVerificarIdentidad',
        resumen: 'Verificar la identidad de un cliente sin recibir el dato (contrato Iris 0.6.0 §7.5)',
        descripcion:
            '`metodo` = `documento` (NIT o CUI completo; sin guiones ni espacios y sin distinguir mayúsculas), ' +
            '`nombre` (sin mayúsculas, tildes, signos ni espacios repetidos) o `codigo_cliente`. Compara en ' +
            'tiempo constante y responde solo `{ coincide }`. Sin documento (`cf`): `422 metodo_no_disponible`, ' +
            'que no cuenta como intento. 5 intentos fallidos por cliente cada 30 minutos: después, ' +
            '`429 demasiados_intentos` con `Retry-After` (un acierto no reinicia el contador). Cada intento ' +
            'queda auditado con `valor` como `***`. Fuera del alcance de empresas: 403.',
        etiqueta: 'integraciones',
        permiso: 'clientes.verificar_identidad',
        cuerpo: vi.verificarIdentidadValidator,
        cabecerasIris: true,
        limitada: true,
        respuesta: { status: 200, descripcion: 'Resultado', esquema: VerificacionIdentidad },
        handler: async (ctx, { cuerpo }) => {
            await exigirCliente(ctx, cuerpo.cliente_id)
            try {
                return await new VerificarIdentidadCliente().execute(cuerpo, ctx.contextoAccion())
            } catch (error) {
                if (error instanceof DemasiadosIntentosIdentidad) {
                    ctx.response.header('Retry-After', String(error.reintentarEnS))
                }
                throw error
            }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/resolver',
        operacion: 'irisResolver',
        resumen: 'Resolver un lote de IPs a servicio, cliente y empresa (Iris)',
        descripcion:
            'Pedido A8 de Iris: igual que `POST /integraciones/horus/resolver` (1 a 500 IPv4 o IPv6 en el ' +
            'cuerpo, nunca en la URL; prefijo más largo; fuera del alcance del token → `no_encontrada`). ' +
            'Cada llamada queda en la bitácora (`ip.resolver`).',
        etiqueta: 'integraciones',
        permiso: 'ip.resolver',
        cuerpo: v.resolverIpsValidator,
        respuesta: { status: 200, descripcion: 'Un resultado por IP, en orden', esquema: ResolucionIpsHorus },
        handler: (ctx, { cuerpo }) => new ResolverIps(ctx.alcance).execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/iris/tokens',
        operacion: 'irisTokens',
        resumen: 'Tokens del usuario técnico Iris (sin su valor)',
        etiqueta: 'integraciones',
        permiso: 'iris.ver',
        respuesta: { status: 200, descripcion: 'Tokens, los más nuevos primero', esquema: lista(TokenApi) },
        handler: () => listarTokensIris(),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/tokens',
        operacion: 'irisGenerarToken',
        resumen: 'Generar un token atk_ del usuario técnico Iris (se muestra una sola vez)',
        descripcion:
            'Crea, la primera vez, el usuario técnico "Iris" y su rol `integracion_iris` con los permisos del ' +
            'contrato Iris §1.1 que existen en Argos. Su alcance son las empresas del usuario Iris (o global), ' +
            'nunca zonas ni routers: `routers`/`zonas` no vacíos, o roles del usuario con alcance por zona o ' +
            'router, responden 422 `usuario_tecnico_solo_empresas` (contrato Iris 0.3.1 §1). No revoca los anteriores.',
        etiqueta: 'integraciones',
        permiso: 'iris.generar_token',
        cuerpo: v.generarTokenIrisValidator,
        respuesta: { status: 201, descripcion: 'Token generado', esquema: TokenIrisCreado },
        handler: (ctx, { cuerpo }) => new GenerarTokenIris().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/iris/tokens/:id/revocar',
        operacion: 'irisRevocarToken',
        resumen: 'Revocar un token del usuario técnico Iris',
        etiqueta: 'integraciones',
        permiso: 'iris.revocar_token',
        respuesta: { status: 200, descripcion: 'Token revocado', esquema: TokenApi },
        handler: (ctx, { params }) =>
            new RevocarTokenIris().execute({ id: Number(params.id) }, ctx.contextoAccion()),
    }),
]

export default iris
