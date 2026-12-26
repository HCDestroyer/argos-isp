/*
|--------------------------------------------------------------------------
| Rutas del portal del cliente (A5)
|--------------------------------------------------------------------------
*/
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { definirRuta, etagCoincide, sinCambios, type Ruta } from '#shared/rutas'
import { NoEncontrado, ValidacionFallida } from '#shared/errores'
import { lista, objeto, pagina } from '#shared/openapi/esquemas'
import {
    DestinoCorte,
    Empresa,
    EmpresaPublica,
    EstadoPortal,
    PlantillaDocumento,
    PlantillaDocumentoFabrica,
    PlantillaDocumentoResumen,
    PortalContacto,
    PortalCondicionesPromesa,
    NodoPortal,
    NodoPortalCreado,
    NodoPortalInterno,
    NodoPortalInternoCreado,
    NodoPortalInternoRevocado,
    PortalBanco,
    PortalCorte,
    PortalComprobante,
    PortalCuenta,
    PortalFactura,
    PortalFacturaDetalle,
    PortalNotaCredito,
    PortalPago,
    PortalPagoEnLinea,
    PortalPromesa,
    PortalPromesaSolicitada,
    PortalSesion,
    PortalEntrada,
    PortalContrasenaCambiada,
    PortalContrasenaDefecto,
    ClienteContrasenaPortal,
    PortalSolicitudCodigo,
    PortalTelegram,
    PortalVinculoTelegram,
    PortalWhatsapp,
    PortalEcoIp,
    CodigoCorteServicio,
    QuienSoy,
} from '#portal/esquemas'
import { exigirCliente, exigirServicio } from '#core/acceso_empresa'
import EntrarConContrasena, { CodigosPrimeraEntradaAgotados } from '#portal/actions/entrar_con_contrasena'
import AbrirSesionCorte from '#portal/actions/abrir_sesion_corte'
import CambiarContrasenaPortal from '#portal/actions/cambiar_contrasena'
import ConfigurarContrasenaDefecto, {
    verContrasenaDefecto,
} from '#portal/actions/configurar_contrasena_defecto'
import RestaurarContrasenaPortal, {
    verContrasenaPortalCliente,
} from '#portal/actions/restaurar_contrasena_portal'
import { DemasiadosIntentosPortal } from '#portal/acceso/contrasenas'
import { nombreParcial } from '#portal/consultas'
import {
    condicionesPromesaValidator,
    cambiarContrasenaValidator,
    configurarContrasenaDefectoValidator,
    entrarConContrasenaValidator,
    configurarPortalCorteValidator,
    crearNodoPortalValidator,
    editarContactoValidator,
    editarEmpresaValidator,
    editarPlantillaDocumentoValidator,
    editarPlantillaPorIdValidator,
    crearPlantillaDocumentoValidator,
    fabricaDocumentoValidator,
    imprimirDocumentoValidator,
    imprimirReciboCobroValidator,
    listarPlantillasDocumentoValidator,
    versionPlantillaDocumentoValidator,
    empresaPortalValidator,
    iniciarPagoValidator,
    paginaPortalValidator,
    vistaPreviaDocumentoValidator,
    solicitarCodigoValidator,
    solicitarPromesaValidator,
    subirComprobanteValidator,
    verificarCodigoValidator,
    vincularTelegramValidator,
    registrarWhatsappValidator,
} from '#portal/validators'
import { ipOrigenDelCliente } from '#portal/ip_origen'
import {
    DemasiadasPeticiones,
    limitarCodigoFallido,
    limitarPorCodigo,
    limitarPorIp,
} from '#portal/limite_peticiones'
import {
    estadoCodigoCorte,
    graciaCodigoCorteMin,
    normalizarCodigoCorte,
    servicioDelCodigoCorte,
} from '#portal/codigos_corte'
import { clasificarIp, type OrigenPortal } from '#portal/identificacion'
import {
    borrarCookieSesion,
    clienteDeLaSesion,
    clienteDeLaSesionSiHay,
    exigirSesionPortal,
    exigirSesionVerificada,
    DETALLE_CONTRASENA_DESDE_CORTE,
    ponerCookieSesion,
} from '#portal/acceso/sesion'
import { cuentaPortal, facturaPortal, facturasPortal, pagosPortal, promesasPortal } from '#portal/cuenta'
import { notasCreditoPortal, xmlDeFacturaCliente, xmlDeNotaCliente, type XmlDte } from '#portal/fel'
import IdentificarPorIp from '#portal/actions/identificar_por_ip'
import ConsultarEstadoPorIp from '#portal/actions/consultar_estado_por_ip'
import EmitirCodigoCortePorIp from '#portal/actions/emitir_codigo_corte_ip'
import SolicitarCodigoPortal from '#portal/actions/solicitar_codigo'
import VerificarCodigoPortal from '#portal/actions/verificar_codigo'
import CerrarSesionPortal from '#portal/actions/cerrar_sesion'
import EditarContactoPortal from '#portal/actions/editar_contacto'
import GenerarCodigoTelegram from '#notify/actions/generar_codigo_telegram'
import DesvincularTelegramPortal from '#portal/actions/desvincular_telegram'
import { estadoTelegram } from '#portal/acceso/telegram'
import { whatsappPortal } from '#portal/whatsapp'
import RegistrarWhatsappPortal from '#portal/actions/registrar_whatsapp'
import EditarPlantillaDocumento from '#portal/actions/editar_plantilla_documento'
import CrearPlantillaDocumento from '#portal/actions/crear_plantilla_documento'
import PredeterminarPlantillaDocumento from '#portal/actions/predeterminar_plantilla_documento'
import DesactivarPlantillaDocumento from '#portal/actions/desactivar_plantilla_documento'
import ActivarPlantillaDocumento from '#portal/actions/activar_plantilla_documento'
import EditarEmpresa from '#portal/actions/editar_empresa'
import ConfigurarPortalCorte from '#portal/actions/configurar_portal_corte'
import { verPortalCorte } from '#portal/corte'
import { leerEmpresa, verEmpresa } from '#portal/empresa'
import { fuenteCuentasDeposito } from '#portal/cuentas_deposito'
import { empresaDelServicio, empresaPrincipalDelCliente, marcaDeEmpresa, urlLogoPortal } from '#portal/marca'
import { leerDestinoCorte, resolverServicio } from '#portal/consultas'
import { EMPRESA_PRINCIPAL, filaEmpresa, resolverEmpresaActiva } from '#core/empresas'
import { leerArchivoLogo } from '#core/logos'
import { rechazarSiPendiente } from '#core/instalacion'
import {
    PLANTILLAS_FABRICA,
    VARIABLES_DOCUMENTO,
    avisoCobroPdf,
    esTipoDocumento,
    listarPlantillas,
    notaCreditoPdf,
    pdfDesdePlantilla,
    plantillaPorId,
    plantillaPredeterminada,
    reciboCobroPdf,
    vistaEjemplo,
    type DocumentoPdf,
    type TipoDocumento,
} from '#portal/documentos/render'
import {
    condicionesPromesa,
    errorParaCliente,
    promesaParaCliente,
    servicioDeLaPeticion,
    venceAlFinalDelDia,
} from '#portal/promesas'
import CrearPromesaPago from '#billing/actions/crear_promesa_pago'
import RegistrarComprobante from '#billing/actions/registrar_comprobante'
import {
    archivoDeLaPeticion,
    bancosPortal,
    comprobanteParaCliente,
    comprobantesPortal,
    errorComprobanteParaCliente,
    titularDeLaPeticion,
} from '#portal/comprobantes'
import CrearCobroPasarela from '#billing/actions/crear_cobro_pasarela'
import {
    cobroDeLaPeticion,
    cobroParaCliente,
    errorPagoParaCliente,
    facturasAPagar,
    pagadorDeLaPeticion,
    pagoEnLineaDisponible,
    urlRetornoPortal,
} from '#portal/pagos_en_linea'
import { exigirAlcance } from '#core/acl'
import { readFile } from 'node:fs/promises'
import { exigirAccesoEmpresa, empresasDeLaLista } from '#shared/empresa_activa'
import { Anuncio, MetricasAnuncio, PortalAnuncio } from '#portal/esquemas'
import {
    anunciosPortalValidator,
    crearAnuncioValidator,
    editarAnuncioValidator,
    estadoAnuncioValidator,
    eventoAnuncioValidator,
    imagenAnuncioValidator,
    listarAnunciosValidator,
} from '#portal/validators'
import {
    anuncioVigente,
    anunciosParaCliente,
    filaDeAnuncio,
    listarAnuncios,
    metricasDeAnuncio,
    verAnuncio,
    type AnuncioVista,
} from '#portal/anuncios'
import { TAMANO_MAXIMO_IMAGEN, leerImagenAnuncio } from '#portal/anuncios_imagenes'
import CrearAnuncio from '#portal/actions/crear_anuncio'
import EditarAnuncio from '#portal/actions/editar_anuncio'
import CambiarImagenAnuncio from '#portal/actions/cambiar_imagen_anuncio'
import PublicarAnuncio from '#portal/actions/publicar_anuncio'
import ArchivarAnuncio from '#portal/actions/archivar_anuncio'
import RegistrarEventoAnuncio from '#portal/actions/registrar_evento_anuncio'
import CrearNodoPortal from '#portal/actions/crear_nodo_portal'
import RevocarNodoPortal from '#portal/actions/revocar_nodo_portal'
import { idDeNodoPorNombre, listarNodosPortal, vistaInterna } from '#portal/nodos_portal'
import { dimensionesDeFactura } from '#billing/facturas'
import Canjear from '#lealtad/actions/canjear'
import { PortalCanje, PortalPremio, PortalPuntosEmpresa } from '#portal/esquemas'
import { canjearPuntosValidator } from '#portal/validators'
import { canjePortal, canjesPortal, exigirPremioDelPortal, premiosPortal, puntosPortal } from '#portal/puntos'
import { PortalAvisoSorteo, PortalSorteoPublico } from '#portal/esquemas'
import { avisosSorteoValidator } from '#portal/validators'
import { avisosDeSorteo, sorteoPublico } from '#portal/sorteos'
import { verificacionSorteo } from '#lealtad/sorteos'
import { VerificacionSorteo } from '#lealtad/esquemas'
import { PortalBonificacion } from '#portal/esquemas'
import { bonificacionesPortal } from '#portal/bonificaciones'
import { rutasSoportePortal } from '#portal/soporte/rutas'

/** Responde un PDF en línea (se abre en el navegador; el usuario lo guarda si quiere). */
function enviarPdf(ctx: HttpContext, documento: DocumentoPdf): void {
    ctx.response.header('Content-Type', 'application/pdf')
    ctx.response.header('Content-Disposition', `inline; filename="${documento.nombreArchivo}"`)
    ctx.response.header('Cache-Control', 'private, no-store')
    ctx.response.send(documento.pdf)
}

/** Responde el XML certificado de un DTE como descarga. */
function enviarXml(ctx: HttpContext, documento: XmlDte): void {
    ctx.response.header('Content-Type', 'application/xml; charset=utf-8')
    ctx.response.header('Content-Disposition', `attachment; filename="${documento.nombreArchivo}"`)
    ctx.response.header('Cache-Control', 'private, no-store')
    ctx.response.header('X-Content-Type-Options', 'nosniff')
    ctx.response.send(documento.xml)
}

const PARAMETRO_TIPO = { tipo: { type: 'string', enum: ['aviso_cobro', 'nota_credito', 'recibo_cobro'] } }

const SOBRE_PLANTILLA_ID =
    'Con `?plantilla_id=` imprime con esa plantilla (activa y del mismo documento; si no, 422 en `plantilla_id`), ' +
    'por ejemplo la de POS 80 mm; sin él, con la predeterminada.'

function tipoDocumento(valor: unknown): TipoDocumento {
    if (!esTipoDocumento(valor)) throw new NoEncontrado(`No hay plantilla de documento "${String(valor)}"`)
    return valor
}

const SOBRE_LA_IP =
    'La IP de origen sale del socket, o de `X-Forwarded-For` (`PORTAL_CABECERA_IP`) solo si la conexión ' +
    'viene de un proxy listado en `PORTAL_PROXIES_CONFIABLES`. Límite por IP (IPv6: por /64): ' +
    '`PORTAL_LIMITE_PETICIONES` por `PORTAL_LIMITE_VENTANA_S` (30 por minuto por defecto, contador propio ' +
    'de cada endpoint); al pasarse responde 429 problem+json con `Retry-After`.'

const SOBRE_LA_SESION =
    'Requiere la sesión del portal: cookie httpOnly `argos_portal` que pone `POST /portal/verificar` ' +
    '(sin ella o vencida responde 401). Solo devuelve datos del cliente de la sesión. Con límite de ' +
    'peticiones por IP como las rutas sin sesión (429).'

const SOBRE_EL_CODIGO =
    'Con un código de corte (`?c=` o cabecera `X-Argos-Corte`, lo pone el proxy del router en modo `codigo`, ' +
    '`contratos/corte-identificacion.md`) identifica por el código y no por la IP, y el límite se cuenta por ' +
    'código; un código que no existe o venció cuenta además en `PORTAL_LIMITE_CODIGOS_FALLIDOS` por IP.'

const SOBRE_SESION_VERIFICADA =
    'Exige una sesión abierta con código o contraseña: con la de «Ver mi cuenta» en /corte (origen `corte`) ' +
    'responde 403 `sesion_insuficiente` (cambiar los canales de la cuenta no se hace solo con la IP o el código de corte).'

/** Código de corte de la petición: cabecera `X-Argos-Corte` o `?c=` (la cabecera manda). */
function codigoDeLaPeticion(ctx: HttpContext): { codigo: string | null; trajo: boolean } {
    const crudo = ctx.request.header('x-argos-corte') ?? ctx.request.qs().c
    const trajo = typeof crudo === 'string' && crudo.trim() !== ''
    return { codigo: trajo ? normalizarCodigoCorte(crudo) : null, trajo }
}

/**
 * Origen de la petición (IP ya resuelta y código de corte vigente, si trae) con el límite de peticiones
 * aplicado: por código si es vigente (detrás de un NAT todos comparten la IP pública), si no por IP. Todas
 * las rutas `/portal/*` lo llaman (también las de la sesión): son públicas en el walled garden. Cada
 * endpoint tiene su contador.
 */
async function origenDelCliente(ctx: HttpContext, endpoint: string): Promise<OrigenPortal> {
    ctx.response.header('Cache-Control', 'no-store')
    const aplicados = limitesAplicados.get(ctx) ?? new Map<string, OrigenPortal>()
    const yaContado = aplicados.get(endpoint)
    if (yaContado) return yaContado
    const ip = await ipOrigenDelCliente(ctx)
    if (!ip) throw new Error('La conexión no trae una IP de origen válida')
    const { codigo, trajo } = codigoDeLaPeticion(ctx)
    let origen: OrigenPortal
    if (codigo && (await servicioDelCodigoCorte(codigo)) !== null) {
        await limitarPorCodigo(ctx, endpoint, codigo)
        origen = { ip, codigo }
    } else {
        if (trajo) await limitarCodigoFallido(ctx, ip)
        await limitarPorIp(ctx, endpoint, ip)
        // Sin código, el origen es solo la IP (así queda en la auditoría, como siempre).
        origen = trajo ? { ip, codigoInvalido: true } : { ip }
    }
    aplicados.set(endpoint, origen)
    limitesAplicados.set(ctx, aplicados)
    return origen
}

/** Solo la IP (rutas que no identifican al servicio por código). */
async function ipDelCliente(ctx: HttpContext, endpoint: string): Promise<string> {
    const origen = await origenDelCliente(ctx, endpoint)
    return origen.ip
}

/** Endpoints cuyo límite ya se contó en esta petición (el gancho `antes` y el handler cuentan una vez). */
const limitesAplicados = new WeakMap<HttpContext, Map<string, OrigenPortal>>()

/**
 * Gancho `antes` de las rutas con cuerpo o query (`a5.md` fila 27): el límite corre **antes** de
 * validar con VineJS, así un cuerpo inválido (422) también consume el cupo. El handler vuelve a
 * llamar `ipDelCliente` con el mismo endpoint y no cuenta dos veces.
 */
function limitarAntesDeValidar(endpoint: string): (ctx: HttpContext) => Promise<void> {
    return async (ctx) => {
        await ipDelCliente(ctx, endpoint)
    }
}

/**
 * Contexto de una acción pedida desde el portal: actor `cliente` si la petición trae la sesión (el
 * cliente se autenticó con su código), actor `sistema` si solo se identificó por la IP de origen
 * (la IP no autentica a nadie). Canal `portal` en los dos casos.
 */
function contextoDelTitular(ctx: HttpContext, titular: { clienteId: number; porSesion: boolean }) {
    return titular.porSesion ? ctx.contextoCliente(titular.clienteId) : ctx.contextoAccion('portal')
}

/** Límite por IP y luego la sesión del portal (401 sin ella). */
async function clienteDeLaSesionLimitada(ctx: HttpContext, endpoint: string): Promise<number> {
    await ipDelCliente(ctx, endpoint)
    return clienteDeLaSesion(ctx)
}

const publicas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/quien-soy',
        operacion: 'portalQuienSoy',
        resumen: 'Identifica al cliente por el código de corte o la IP de origen (página de corte)',
        descripcion:
            'Sin login. Solo devuelve nombre parcial, estado y montos. Sin identificar, `motivo` dice por qué (la ' +
            `IP es de un router, del servidor o de un proxy: hay NAT o un proxy en medio). ${SOBRE_EL_CODIGO} ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Identificación mínima', esquema: QuienSoy },
        handler: async (ctx) => {
            const origen = await origenDelCliente(ctx, 'quien-soy')
            return new IdentificarPorIp().execute(origen, ctx.contextoAccion('portal'))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/eco-ip',
        operacion: 'portalEcoIp',
        resumen: 'Qué IP de origen ve el portal (diagnóstico de corte del router)',
        descripcion:
            'Sin login y sin datos de clientes: solo la IP con la que llegó la petición y si es de infraestructura ' +
            '(router, servidor, proxy). El diagnóstico de corte la pide desde el router (`/tool/fetch` con ' +
            '`src-address` = el gateway de los clientes) para saber si hay NAT o un proxy entre el router y el ' +
            `portal (\`contratos/corte-identificacion.md\`). ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'IP vista', esquema: PortalEcoIp },
        handler: async (ctx) => {
            const ip = await ipDelCliente(ctx, 'eco-ip')
            return { ip, infraestructura: await clasificarIp(ip) }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/destino-corte',
        operacion: 'portalDestinoCorte',
        resumen: 'A dónde redirige el portal cautivo al suspendido de la IP de origen',
        descripcion:
            'Sin login. Lo consulta el servidor del portal antes del 302 de las sondas de portal cautivo y de ' +
            'cualquier HTTP de un suspendido: la `url_corte` de su empresa, o null (la página /corte). Sin datos ' +
            'del cliente. Si identificó por una IP de cliente a un suspendido, devuelve además el `codigo` de su ' +
            'suspensión (lo crea si falta, `portal.codigo_corte.emitir`) para que el portal redirija a ' +
            `\`/corte?c=\` (\`contratos/corte-identificacion.md\` §5 ter.1). ${SOBRE_EL_CODIGO} ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Destino del 302', esquema: DestinoCorte },
        handler: async (ctx) => {
            const origen = await origenDelCliente(ctx, 'destino-corte')
            const destino = await leerDestinoCorte(origen)
            // Primer salto identificado por una IP de cliente (túnel, LAN o IPv6, sin NAT): el código de la
            // suspensión para el segundo salto (`contratos/corte-identificacion.md` §5 ter.1). Con la URL de
            // corte de la empresa (P3) no hace falta: el portal redirige allí.
            if (destino.servicioId === null || destino.por !== 'ip' || destino.url !== null) {
                return { url: destino.url, codigo: null }
            }
            const emitido = await new EmitirCodigoCortePorIp().execute(
                { servicio_id: destino.servicioId, ip: origen.ip },
                ctx.contextoAccion('portal'),
            )
            return { url: destino.url, codigo: emitido.codigo }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/estado',
        operacion: 'portalEstado',
        resumen: 'Estado del servicio de la IP de origen (estado en vivo de la página de corte)',
        descripcion:
            'Sin login. La página de corte lo consulta cada 5 s tras un pago o una promesa hasta ver ' +
            `\`activo\`. Solo devuelve estado y monto adeudado, sin datos personales. ${SOBRE_EL_CODIGO} ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Estado y monto', esquema: EstadoPortal },
        handler: async (ctx) => {
            const origen = await origenDelCliente(ctx, 'estado')
            return new ConsultarEstadoPorIp().execute(origen, ctx.contextoAccion('portal'))
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/codigo',
        operacion: 'portalSolicitarCodigo',
        resumen: 'Pide un código de acceso al portal (correo o Telegram registrado del cliente)',
        descripcion:
            'Con `identificador` (NIT/CUI o usuario PPPoE) o `por_ip: true` (desde /corte). El código ' +
            '(6 dígitos, `PORTAL_CODIGO_VIGENCIA_S`) va SIEMPRE al destino registrado del cliente. Por ' +
            'identificador responde igual exista o no el cliente (mismo cuerpo y status: el envío se ' +
            'encola y nunca responde 503 por el canal); por IP responde 422 `no_identificado` ' +
            'o `sin_destino`. Máximo `PORTAL_CODIGO_MAX_HORA` códigos por cliente por hora; por IP, 503 si el ' +
            `canal no acepta el mensaje. ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        antes: limitarAntesDeValidar('codigo'),
        permiso: null,
        cuerpo: solicitarCodigoValidator,
        respuesta: {
            status: 202,
            descripcion: 'Código enviado por IP, o solicitud ciega por identificador (envío encolado)',
            esquema: PortalSolicitudCodigo,
        },
        handler: async (ctx, { cuerpo }) => {
            const { ip, codigo } = await origenDelCliente(ctx, 'codigo')
            if (!cuerpo.identificador && cuerpo.por_ip !== true) {
                throw new ValidacionFallida([
                    {
                        field: 'identificador',
                        message: 'Escribe tu NIT, CUI o usuario de conexión',
                        rule: 'required',
                    },
                ])
            }
            try {
                return await new SolicitarCodigoPortal().execute(
                    { ip, identificador: cuerpo.identificador, por_ip: cuerpo.por_ip, codigo },
                    ctx.contextoAccion('portal'),
                )
            } catch (error) {
                if (error instanceof DemasiadasPeticiones) {
                    ctx.response.header('Retry-After', String(error.reintentarEnS))
                }
                throw error
            }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/verificar',
        operacion: 'portalVerificarCodigo',
        resumen: 'Verifica el código y abre la sesión del portal (cookie httpOnly)',
        descripcion:
            'Pone la cookie httpOnly `argos_portal` (SameSite=Strict, ruta /api/v1/portal). El token nunca ' +
            'va en el cuerpo. Código incorrecto, vencido, usado o sin intentos (`PORTAL_CODIGO_INTENTOS`): ' +
            '422 `codigo_invalido`. Con el código que envió `POST /portal/entrar` (primera entrada con la contraseña ' +
            'de la empresa) la sesión queda `origen: contrasena` y `debe_cambiar_contrasena: true`. ' +
            `${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        antes: limitarAntesDeValidar('verificar'),
        permiso: null,
        cuerpo: verificarCodigoValidator,
        respuesta: { status: 200, descripcion: 'Sesión abierta', esquema: PortalSesion },
        handler: async (ctx, { cuerpo }) => {
            const ip = await ipDelCliente(ctx, 'verificar')
            const { token, sesion } = await new VerificarCodigoPortal().execute(
                { solicitud: cuerpo.solicitud, secreto: cuerpo.codigo, ip },
                ctx.contextoAccion('portal'),
            )
            ponerCookieSesion(ctx, token)
            return sesion
        },
    }),
]

const autenticadas: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/portal/salir',
        operacion: 'portalSalir',
        resumen: 'Cierra la sesión del portal',
        descripcion: SOBRE_LA_SESION,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 204, descripcion: 'Sesión cerrada' },
        handler: async (ctx) => {
            await ipDelCliente(ctx, 'salir')
            const sesion = await exigirSesionPortal(ctx, { permitirCambioPendiente: true })
            await new CerrarSesionPortal().execute(
                { sesionId: sesion.id, clienteId: sesion.clienteId },
                ctx.contextoCliente(sesion.clienteId),
            )
            borrarCookieSesion(ctx)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/cuenta',
        operacion: 'portalCuenta',
        resumen: 'Datos de contacto, servicios y saldo del cliente de la sesión',
        descripcion: SOBRE_LA_SESION,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'Cuenta del cliente', esquema: PortalCuenta },
        handler: async (ctx) => cuentaPortal(await clienteDeLaSesionLimitada(ctx, 'cuenta')),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/facturas',
        operacion: 'portalFacturas',
        resumen: 'Facturas (avisos de cobro) del cliente de la sesión',
        descripcion: SOBRE_LA_SESION,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        query: paginaPortalValidator,
        limitada: true,
        antes: limitarAntesDeValidar('facturas'),
        respuesta: { status: 200, descripcion: 'Página de facturas', esquema: pagina(PortalFactura) },
        handler: async (ctx, { query }) =>
            facturasPortal(await clienteDeLaSesionLimitada(ctx, 'facturas'), query),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/bonificaciones',
        operacion: 'portalBonificaciones',
        resumen: 'Periodos bonificados del cliente de la sesión (mes gratis, canje, cargo sin costo)',
        descripcion:
            'Decisión del PM: un periodo en cero no es una factura de Q0 sino una bonificación (A3). Sin ' +
            `montos, documento ni motivo interno: el portal la muestra como «Mes bonificado». ${SOBRE_LA_SESION}`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        query: paginaPortalValidator,
        limitada: true,
        antes: limitarAntesDeValidar('bonificaciones'),
        respuesta: {
            status: 200,
            descripcion: 'Página de bonificaciones',
            esquema: pagina(PortalBonificacion),
        },
        handler: async (ctx, { query }) =>
            bonificacionesPortal(await clienteDeLaSesionLimitada(ctx, 'bonificaciones'), query),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/facturas/:id',
        operacion: 'portalFactura',
        resumen: 'Detalle de una factura del cliente de la sesión',
        descripcion: `${SOBRE_LA_SESION} Una factura de otro cliente responde 404.`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'Factura con líneas', esquema: PortalFacturaDetalle },
        handler: async (ctx, { params }) =>
            facturaPortal(await clienteDeLaSesionLimitada(ctx, 'factura'), Number(params.id)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/notas-credito',
        operacion: 'portalNotasCredito',
        resumen: 'Notas de crédito (internas y NCRE) del cliente de la sesión',
        descripcion: `${SOBRE_LA_SESION} Solo las de sus facturas visibles en el portal; una nota anulada sale como anulada.`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        query: paginaPortalValidator,
        limitada: true,
        antes: limitarAntesDeValidar('notas-credito'),
        respuesta: {
            status: 200,
            descripcion: 'Página de notas de crédito',
            esquema: pagina(PortalNotaCredito),
        },
        handler: async (ctx, { query }) =>
            notasCreditoPortal(await clienteDeLaSesionLimitada(ctx, 'notas-credito'), query),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/pagos',
        operacion: 'portalPagos',
        resumen: 'Pagos del cliente de la sesión',
        descripcion: SOBRE_LA_SESION,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        query: paginaPortalValidator,
        limitada: true,
        antes: limitarAntesDeValidar('pagos'),
        respuesta: { status: 200, descripcion: 'Página de pagos', esquema: pagina(PortalPago) },
        handler: async (ctx, { query }) => pagosPortal(await clienteDeLaSesionLimitada(ctx, 'pagos'), query),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/promesas',
        operacion: 'portalPromesas',
        resumen: 'Promesas de pago del cliente de la sesión (solo lectura)',
        descripcion: SOBRE_LA_SESION,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        query: paginaPortalValidator,
        limitada: true,
        antes: limitarAntesDeValidar('promesas-lista'),
        respuesta: { status: 200, descripcion: 'Página de promesas', esquema: pagina(PortalPromesa) },
        handler: async (ctx, { query }) =>
            promesasPortal(await clienteDeLaSesionLimitada(ctx, 'promesas-lista'), query),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/portal/contacto',
        operacion: 'portalEditarContacto',
        resumen: 'El cliente edita su correo, teléfonos y canal preferido',
        descripcion:
            `${SOBRE_LA_SESION} Acción \`portal.editar_contacto\` (canal portal) sobre \`clientes.editar\`: ` +
            'diff en audit.cambios, 409 si `version` cambió, 422 `telegram_no_vinculado`. ' +
            SOBRE_SESION_VERIFICADA,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        versionada: true,
        cuerpo: editarContactoValidator,
        limitada: true,
        antes: limitarAntesDeValidar('contacto'),
        respuesta: { status: 200, descripcion: 'Contacto actualizado', esquema: PortalContacto },
        handler: async (ctx, { cuerpo }) => {
            await ipDelCliente(ctx, 'contacto')
            const sesion = exigirSesionVerificada(await exigirSesionPortal(ctx))
            return new EditarContactoPortal().execute(
                { ...cuerpo, clienteId: sesion.clienteId },
                ctx.contextoCliente(sesion.clienteId),
            )
        },
    }),
]

const SOBRE_TELEGRAM = 'Contrato con el bot en `.claude/integration/contratos/telegram.md`.'

const telegram: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/telegram',
        operacion: 'portalTelegram',
        resumen: 'Estado de la vinculación de Telegram del cliente de la sesión',
        descripcion: `${SOBRE_LA_SESION} El portal la consulta cada 3 s mientras el código está vigente. ${SOBRE_TELEGRAM}`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'Estado de Telegram', esquema: PortalTelegram },
        handler: async (ctx) => estadoTelegram(await clienteDeLaSesionLimitada(ctx, 'telegram')),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/telegram/vincular',
        operacion: 'portalVincularTelegram',
        resumen: 'Genera el código de un solo uso y el enlace al bot para vincular Telegram',
        descripcion:
            `${SOBRE_LA_SESION} Llama \`GenerarCodigoTelegram\` de A6 (\`notificaciones.telegram_codigo\`, canal ` +
            'portal): vence a los `TELEGRAM_CODIGO_VIGENCIA_S` y reemplaza el código pendiente anterior de ese ' +
            'bot. Con `empresa_id` (una de `GET /portal/telegram` → `empresas`), el bot de esa empresa; 404 si ' +
            'el cliente no tiene servicios en ella. 503 ' +
            `\`telegram_no_configurado\` sin bot. ${SOBRE_SESION_VERIFICADA} ${SOBRE_LA_IP} ${SOBRE_TELEGRAM}`,
        etiqueta: 'portal',
        seguridad: 'portal',
        limitada: true,
        antes: limitarAntesDeValidar('telegram-vincular'),
        permiso: null,
        cuerpo: vincularTelegramValidator,
        respuesta: { status: 201, descripcion: 'Enlace al bot', esquema: PortalVinculoTelegram },
        handler: async (ctx, { cuerpo }) => {
            await ipDelCliente(ctx, 'telegram-vincular')
            const sesion = exigirSesionVerificada(await exigirSesionPortal(ctx))
            try {
                return await new GenerarCodigoTelegram().execute(
                    { cliente_id: sesion.clienteId, empresa_id: cuerpo.empresa_id ?? null },
                    ctx.contextoCliente(sesion.clienteId),
                )
            } catch (error) {
                // Una empresa en la que el cliente no tiene servicios: como un recurso ajeno.
                if (
                    error instanceof ValidacionFallida &&
                    error.errores?.some((e) => e.rule === 'servicio_en_empresa')
                ) {
                    throw new NoEncontrado('No tienes servicios con esa empresa')
                }
                throw error
            }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/telegram/desvincular',
        operacion: 'portalDesvincularTelegram',
        resumen: 'Quita el chat de Telegram del cliente de la sesión',
        descripcion:
            `${SOBRE_LA_SESION} Acción \`portal.desvincular_telegram\` sobre \`clientes.desvincular_telegram\`. ` +
            `Si el canal preferido era Telegram pasa a correo. Idempotente. ${SOBRE_SESION_VERIFICADA}`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'Estado de Telegram', esquema: PortalTelegram },
        handler: async (ctx) => {
            await ipDelCliente(ctx, 'telegram-desvincular')
            const sesion = exigirSesionVerificada(await exigirSesionPortal(ctx))
            return new DesvincularTelegramPortal().execute(
                { clienteId: sesion.clienteId },
                ctx.contextoCliente(sesion.clienteId),
            )
        },
    }),
]

const SOBRE_WHATSAPP =
    'Contrato Iris 0.6.0 §6.4: el registro de permisos vive en Iris; Argos muestra lo último que sabe ' +
    '(incluida una baja dada en el chat) y nunca el número.'

const whatsapp: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/whatsapp',
        operacion: 'portalWhatsapp',
        resumen: '«Acepta avisos por WhatsApp» del cliente de la sesión',
        descripcion:
            `${SOBRE_LA_SESION} Lee \`verWhatsappCliente\` de A6 por cada empresa con servicios vigentes del ` +
            'cliente. `visible` solo si `whatsapp.activo` está encendido en alguna; `disponible` si además el ' +
            `conector Iris permite enviar. ${SOBRE_WHATSAPP}`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'WhatsApp del cliente', esquema: PortalWhatsapp },
        handler: async (ctx) => whatsappPortal(await clienteDeLaSesionLimitada(ctx, 'whatsapp')),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/whatsapp',
        operacion: 'portalRegistrarWhatsapp',
        resumen: 'El cliente acepta (`acepta`) o se da de baja (`baja`) de los avisos por WhatsApp',
        descripcion:
            `${SOBRE_LA_SESION} Acción \`portal.registrar_whatsapp\` (canal portal) sobre ` +
            '`notificaciones.registrar_consentimiento` de A6 con `origen: argos_portal`, una vez por empresa con ' +
            'WhatsApp encendido; queda en la cola hacia Iris (sale al activarse el conector). Una `baja` deja de ' +
            'pedir avisos por WhatsApp al instante. 422 `whatsapp_no_disponible` si ninguna empresa del cliente ' +
            `lo tiene encendido. Acepta \`Idempotency-Key\`. ${SOBRE_SESION_VERIFICADA} ${SOBRE_WHATSAPP}`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        idempotente: true,
        limitada: true,
        antes: limitarAntesDeValidar('whatsapp-registrar'),
        cuerpo: registrarWhatsappValidator,
        respuesta: {
            status: 200,
            descripcion: 'WhatsApp del cliente, ya con la marca',
            esquema: PortalWhatsapp,
        },
        handler: async (ctx, { cuerpo }) => {
            await ipDelCliente(ctx, 'whatsapp-registrar')
            const sesion = exigirSesionVerificada(await exigirSesionPortal(ctx))
            await new RegistrarWhatsappPortal().execute(
                { clienteId: sesion.clienteId, estado: cuerpo.estado },
                ctx.contextoCliente(sesion.clienteId),
            )
            return whatsappPortal(sesion.clienteId)
        },
    }),
]

const documentos: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/facturas/:id/pdf',
        operacion: 'portalFacturaPdf',
        resumen: 'PDF del aviso de cobro (o factura, con FEL) de una factura del cliente de la sesión',
        descripcion:
            `${SOBRE_LA_SESION} Con la marca de la empresa que emite la factura y, si su DTE está certificado, ` +
            'serie, número y autorización. Una factura de otro cliente o por certificar responde 404. ' +
            'Responde application/pdf.',
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'PDF', contenido: 'application/pdf' },
        handler: async (ctx, { params }) => {
            const clienteId = await clienteDeLaSesionLimitada(ctx, 'factura-pdf')
            enviarPdf(ctx, await avisoCobroPdf(Number(params.id), { clienteId }))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/facturas/:id/xml',
        operacion: 'portalFacturaXml',
        resumen: 'XML certificado (FEL) de una factura del cliente de la sesión',
        descripcion:
            `${SOBRE_LA_SESION} 404 si la factura es de otro cliente, está por certificar o su DTE no está ` +
            'certificado. Responde application/xml como descarga.',
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'XML', contenido: 'application/xml' },
        handler: async (ctx, { params }) => {
            const clienteId = await clienteDeLaSesionLimitada(ctx, 'factura-xml')
            enviarXml(ctx, await xmlDeFacturaCliente(clienteId, Number(params.id)))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/notas-credito/:id/xml',
        operacion: 'portalNotaCreditoXml',
        resumen: 'XML certificado (NCRE) de una nota de crédito del cliente de la sesión',
        descripcion: `${SOBRE_LA_SESION} 404 si la nota es de otro cliente o su NCRE no está certificada.`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'XML', contenido: 'application/xml' },
        handler: async (ctx, { params }) => {
            const clienteId = await clienteDeLaSesionLimitada(ctx, 'nota-xml')
            enviarXml(ctx, await xmlDeNotaCliente(clienteId, Number(params.id)))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/notas-credito/:id/pdf',
        operacion: 'portalNotaCreditoPdf',
        resumen: 'PDF de una nota de crédito (NCRE) del cliente de la sesión',
        descripcion:
            `${SOBRE_LA_SESION} Representación gráfica con la plantilla \`nota_credito\` y la marca de la empresa ` +
            'de su factura: datos de la NCRE (autorización, serie, número, fecha) y la factura de origen; ' +
            '«ANULADA» si se anuló. Una nota de otro cliente responde 404. Responde application/pdf.',
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'PDF', contenido: 'application/pdf' },
        handler: async (ctx, { params }) => {
            const clienteId = await clienteDeLaSesionLimitada(ctx, 'nota-pdf')
            enviarPdf(ctx, await notaCreditoPdf(Number(params.id), { clienteId }))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/documentos/nota-credito/:notaId',
        operacion: 'documentosNotaCreditoPdf',
        resumen: 'PDF de una nota de crédito (panel)',
        descripcion:
            'Mismo PDF que ve el cliente en el portal. Respeta el alcance del usuario sobre la factura de la nota. ' +
            `${SOBRE_PLANTILLA_ID} Responde application/pdf.`,
        etiqueta: 'documentos',
        permiso: 'facturas.ver',
        query: imprimirDocumentoValidator,
        respuesta: { status: 200, descripcion: 'PDF', contenido: 'application/pdf' },
        handler: async (ctx, { params, query }) => {
            const id = Number(params.notaId)
            const nota = (await db
                .from('billing.notas_credito')
                .where('id', id)
                .select('factura_id')
                .first()) as {
                factura_id: number
            } | null
            if (!nota) throw new NoEncontrado(`La nota de crédito ${id} no existe`)
            exigirAlcance(ctx.alcance, await dimensionesDeFactura(Number(nota.factura_id)))
            enviarPdf(ctx, await notaCreditoPdf(id, { plantillaId: query.plantilla_id }))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/documentos/aviso-cobro/:facturaId',
        operacion: 'documentosAvisoCobroPdf',
        resumen: 'PDF del aviso de cobro de una factura (panel)',
        descripcion:
            'Mismo PDF que ve el cliente en el portal. Respeta el alcance del usuario. ' +
            `${SOBRE_PLANTILLA_ID} Responde application/pdf.`,
        etiqueta: 'documentos',
        permiso: 'facturas.ver',
        query: imprimirDocumentoValidator,
        respuesta: { status: 200, descripcion: 'PDF', contenido: 'application/pdf' },
        handler: async (ctx, { params, query }) => {
            const id = Number(params.facturaId)
            exigirAlcance(ctx.alcance, await dimensionesDeFactura(id))
            enviarPdf(ctx, await avisoCobroPdf(id, { plantillaId: query.plantilla_id }))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/documentos/recibo-cobro/:cobroId',
        operacion: 'documentosReciboCobroPdf',
        resumen: 'PDF del recibo de un cobro de caja (panel)',
        descripcion:
            'El recibo de `GET /cobros/:id` con la plantilla `recibo_cobro`: una sección por empresa con su marca y ' +
            'su pago. Solo las secciones de las empresas del alcance del usuario (403 `empresa_no_permitida` si ' +
            `ninguna). ${SOBRE_PLANTILLA_ID} Con \`reimpresion_id\` (una reimpresión registrada de este cobro) ` +
            'estampa «REIMPRESIÓN · fecha · usuario» arriba y como marca de agua; 422 en `reimpresion_id` si ' +
            'no existe o es de otro cobro. Responde application/pdf.',
        etiqueta: 'documentos',
        permiso: 'pagos.ver',
        query: imprimirReciboCobroValidator,
        respuesta: { status: 200, descripcion: 'PDF', contenido: 'application/pdf' },
        handler: async (ctx, { params, query }) => {
            enviarPdf(
                ctx,
                await reciboCobroPdf(Number(params.cobroId), {
                    permitidas: ctx.empresa?.permitidas ?? null,
                    alcance: ctx.alcance,
                    plantillaId: query.plantilla_id,
                    reimpresionId: query.reimpresion_id,
                }),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/documentos/plantillas/:tipo',
        operacion: 'documentosPlantillaVer',
        resumen: 'Plantilla predeterminada de un documento y sus variables (editor del panel)',
        descripcion:
            'La predeterminada del tipo (la que usan el portal, el correo y los procesos). Sin predeterminada ' +
            'guardada, la de fábrica en carta con `id` null y `version` 0. Las demás: `GET /plantillas-documentos`.',
        etiqueta: 'documentos',
        permiso: 'documentos.ver',
        parametros: PARAMETRO_TIPO,
        respuesta: { status: 200, descripcion: 'Plantilla', esquema: PlantillaDocumento },
        handler: async (_ctx, { params }) => {
            const tipo = tipoDocumento(params.tipo)
            return { ...(await plantillaPredeterminada(tipo)), variables: VARIABLES_DOCUMENTO[tipo] }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/documentos/plantillas/:tipo/fabrica',
        operacion: 'documentosPlantillaFabrica',
        resumen: 'Plantilla HTML de fábrica de un documento (para restaurar o comparar en el editor)',
        descripcion:
            'La plantilla que trae esta versión de ArgosIsp en el formato pedido (`?formato=`, carta si no), con el ' +
            'bloque FEL, aunque la empresa haya guardado otra. No guarda nada: para restaurarla se envía este ' +
            '`html` (o `html: null` en `PUT /plantillas-documentos/:id`) con la `version` vigente.',
        etiqueta: 'documentos',
        permiso: 'documentos.ver',
        parametros: PARAMETRO_TIPO,
        query: fabricaDocumentoValidator,
        respuesta: { status: 200, descripcion: 'Plantilla de fábrica', esquema: PlantillaDocumentoFabrica },
        handler: async (_ctx, { params, query }) => {
            const tipo = tipoDocumento(params.tipo)
            const formato = query.formato ?? 'carta'
            return {
                tipo,
                formato,
                html: PLANTILLAS_FABRICA[tipo][formato],
                variables: VARIABLES_DOCUMENTO[tipo],
            }
        },
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/documentos/plantillas/:tipo',
        operacion: 'documentosPlantillaEditar',
        resumen: 'Guarda el HTML de la plantilla predeterminada de un documento',
        descripcion:
            'Valida Mustache (sin `{{{ }}}`) y que genere el PDF con datos de ejemplo (422). `version` 0 guarda la ' +
            'de fábrica como predeterminada («Carta»). Diff en audit.cambios. Para las demás plantillas: ' +
            '`PUT /plantillas-documentos/:id`.',
        etiqueta: 'documentos',
        permiso: 'documentos.editar',
        versionada: true,
        parametros: PARAMETRO_TIPO,
        cuerpo: editarPlantillaDocumentoValidator,
        respuesta: { status: 200, descripcion: 'Plantilla guardada', esquema: PlantillaDocumento },
        handler: async (ctx, { cuerpo, params }) => {
            const tipo = tipoDocumento(params.tipo)
            const plantilla = await new EditarPlantillaDocumento().execute(
                { tipo, html: cuerpo.html, version: cuerpo.version },
                ctx.contextoAccion(),
            )
            return { ...plantilla, variables: VARIABLES_DOCUMENTO[tipo] }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/documentos/plantillas/:tipo/vista-previa',
        operacion: 'documentosPlantillaVistaPrevia',
        resumen: 'PDF de prueba de una plantilla con datos de ejemplo (no guarda nada)',
        descripcion:
            'En el `formato` pedido (carta si no se envía; `pos_80` = rollo de 80 mm). 422 si la plantilla no es ' +
            'válida. Responde application/pdf.',
        etiqueta: 'documentos',
        permiso: 'documentos.editar',
        parametros: PARAMETRO_TIPO,
        cuerpo: vistaPreviaDocumentoValidator,
        respuesta: { status: 200, descripcion: 'PDF', contenido: 'application/pdf' },
        handler: async (ctx, { cuerpo, params }) => {
            const pdf = await pdfDesdePlantilla(cuerpo.html, await vistaEjemplo(tipoDocumento(params.tipo)), {
                formato: cuerpo.formato,
            })
            enviarPdf(ctx, { pdf, nombreArchivo: 'vista-previa.pdf' })
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/plantillas-documentos',
        operacion: 'plantillasDocumentosListar',
        resumen: 'Plantillas de documentos guardadas (todas o de un tipo)',
        descripcion:
            'Sin el HTML. Por tipo, la predeterminada primero y luego por nombre. `?activa=true` da las que se ' +
            'ofrecen al imprimir. Son pocas: todo cabe en una página (`nextCursor` siempre null).',
        etiqueta: 'documentos',
        permiso: 'documentos.ver',
        query: listarPlantillasDocumentoValidator,
        respuesta: { status: 200, descripcion: 'Plantillas', esquema: pagina(PlantillaDocumentoResumen) },
        handler: async (_ctx, { query }) => {
            const plantillas = await listarPlantillas({ tipo: query.tipo, activa: query.activa })
            return { data: plantillas.map(({ html: _html, ...resumen }) => resumen), nextCursor: null }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/plantillas-documentos',
        operacion: 'plantillasDocumentosCrear',
        resumen: 'Crear otra plantilla de un documento',
        descripcion:
            'Desde la de fábrica de su formato (sin `html` ni `copiar_de_id`; sigue a la versión instalada hasta ' +
            'que se edite), copiando otra del mismo tipo (`copiar_de_id`, 422 si es de otro) o con HTML propio. ' +
            'Nace activa y no predeterminada. Nombre único por tipo (422 en `nombre`).',
        etiqueta: 'documentos',
        permiso: 'documentos.crear',
        cuerpo: crearPlantillaDocumentoValidator,
        respuesta: { status: 201, descripcion: 'Plantilla creada', esquema: PlantillaDocumento },
        handler: async (ctx, { cuerpo }) => {
            const plantilla = await new CrearPlantillaDocumento().execute(cuerpo, ctx.contextoAccion())
            return { ...plantilla, variables: VARIABLES_DOCUMENTO[plantilla.tipo] }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/plantillas-documentos/:id',
        operacion: 'plantillasDocumentosVer',
        resumen: 'Ver una plantilla de documento con su HTML y variables',
        etiqueta: 'documentos',
        permiso: 'documentos.ver',
        respuesta: { status: 200, descripcion: 'Plantilla', esquema: PlantillaDocumento },
        handler: async (_ctx, { params }) => {
            const plantilla = await plantillaPorId(Number(params.id))
            return { ...plantilla, variables: VARIABLES_DOCUMENTO[plantilla.tipo] }
        },
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/plantillas-documentos/:id',
        operacion: 'plantillasDocumentosEditar',
        resumen: 'Editar nombre, formato y HTML de una plantilla de documento',
        descripcion:
            'Valida el HTML con los datos de ejemplo en su formato (422). `html: null` vuelve a la de fábrica. ' +
            'Nombre único por tipo (422). 409 si cambió la `version`. Diff en audit.cambios.',
        etiqueta: 'documentos',
        permiso: 'documentos.editar',
        versionada: true,
        cuerpo: editarPlantillaPorIdValidator,
        respuesta: { status: 200, descripcion: 'Plantilla guardada', esquema: PlantillaDocumento },
        handler: async (ctx, { cuerpo, params }) => {
            const plantilla = await new EditarPlantillaDocumento().execute(
                { ...cuerpo, plantilla_id: Number(params.id) },
                ctx.contextoAccion(),
            )
            return { ...plantilla, variables: VARIABLES_DOCUMENTO[plantilla.tipo] }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/plantillas-documentos/:id/predeterminar',
        operacion: 'plantillasDocumentosPredeterminar',
        resumen: 'Marcar una plantilla como la predeterminada de su documento',
        descripcion:
            'La que usan el portal, el correo y los procesos automáticos; la anterior deja de serlo. Solo una ' +
            'activa (422 `plantilla_inactiva`). 409 si cambió la `version`. Idempotente si ya lo era.',
        etiqueta: 'documentos',
        permiso: 'documentos.predeterminar',
        versionada: true,
        cuerpo: versionPlantillaDocumentoValidator,
        respuesta: { status: 200, descripcion: 'Plantilla predeterminada', esquema: PlantillaDocumento },
        handler: async (ctx, { cuerpo, params }) => {
            const plantilla = await new PredeterminarPlantillaDocumento().execute(
                { plantilla_id: Number(params.id), version: cuerpo.version },
                ctx.contextoAccion(),
            )
            return { ...plantilla, variables: VARIABLES_DOCUMENTO[plantilla.tipo] }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/plantillas-documentos/:id/desactivar',
        operacion: 'plantillasDocumentosDesactivar',
        resumen: 'Desactivar una plantilla de documento',
        descripcion:
            'Deja de ofrecerse al imprimir (pedirla con `?plantilla_id=` responde 422). Nunca la predeterminada ' +
            '(422 `plantilla_predeterminada`). 409 si cambió la `version`. Idempotente.',
        etiqueta: 'documentos',
        permiso: 'documentos.desactivar',
        versionada: true,
        cuerpo: versionPlantillaDocumentoValidator,
        respuesta: { status: 200, descripcion: 'Plantilla desactivada', esquema: PlantillaDocumento },
        handler: async (ctx, { cuerpo, params }) => {
            const plantilla = await new DesactivarPlantillaDocumento().execute(
                { plantilla_id: Number(params.id), version: cuerpo.version },
                ctx.contextoAccion(),
            )
            return { ...plantilla, variables: VARIABLES_DOCUMENTO[plantilla.tipo] }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/plantillas-documentos/:id/activar',
        operacion: 'plantillasDocumentosActivar',
        resumen: 'Volver a activar una plantilla de documento',
        descripcion: '409 si cambió la `version`. Idempotente.',
        etiqueta: 'documentos',
        permiso: 'documentos.activar',
        versionada: true,
        cuerpo: versionPlantillaDocumentoValidator,
        respuesta: { status: 200, descripcion: 'Plantilla activada', esquema: PlantillaDocumento },
        handler: async (ctx, { cuerpo, params }) => {
            const plantilla = await new ActivarPlantillaDocumento().execute(
                { plantilla_id: Number(params.id), version: cuerpo.version },
                ctx.contextoAccion(),
            )
            return { ...plantilla, variables: VARIABLES_DOCUMENTO[plantilla.tipo] }
        },
    }),
]

const SOBRE_LA_IDENTIFICACION =
    'Sin `servicio_id` identifica el servicio por la IP de origen (página de corte; 422 `no_identificado` ' +
    'si la IP no es de ningún servicio). Con `servicio_id` exige la sesión del portal (cookie `argos_portal`, ' +
    '401 sin ella) y que el servicio sea del cliente (404 si no).'

const promesas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/promesas/condiciones',
        operacion: 'portalPromesaCondiciones',
        resumen: 'Límites de una promesa de pago desde el portal (antes de enviarla)',
        descripcion:
            'Solo lectura: plazo y fecha máximos del canal portal, lo que cubriría la promesa (`monto_promesa`: ' +
            'todo lo vencido, y sus `facturas`), abono inicial y si ' +
            'requiere aprobación, de las reglas de la plantilla. No adelanta las reglas de historial: esas las ' +
            `dice el resultado de \`POST /portal/promesas\`. ${SOBRE_LA_IDENTIFICACION} ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        antes: limitarAntesDeValidar('promesas-condiciones'),
        permiso: null,
        query: condicionesPromesaValidator,
        respuesta: { status: 200, descripcion: 'Condiciones', esquema: PortalCondicionesPromesa },
        handler: async (ctx, { query }) => {
            const ip = await origenDelCliente(ctx, 'promesas-condiciones')
            return condicionesPromesa(await servicioDeLaPeticion(ctx, ip, query.servicio_id))
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/promesas',
        operacion: 'portalSolicitarPromesa',
        resumen: 'El cliente solicita una promesa de pago (aprobada, rechazada o pendiente de aprobación)',
        descripcion:
            'La promesa cubre todo lo vencido: Argos calcula el monto (`monto` del cuerpo se ignora) y responde ' +
            '`monto` y `facturas`; se cumple cuando todas quedan pagadas. ' +
            'Llama `promesas.crear` (`CrearPromesaPago` de A3) con canal `portal` (actor `cliente` con la sesión, ' +
            '`sistema` por la IP; con canal `portal` no escribe `aprobada_por`): la promesa ' +
            'se guarda siempre con su evaluación. Aprobada: el servicio se reactiva en la misma transacción ' +
            '(la página lo ve con `GET /portal/estado`). `motivo` va en palabras del cliente. 409 ' +
            '`promesa_abierta` si ya hay una activa o pendiente; 422 si la fecha ya pasó; 422 `servicio_pendiente_instalacion` si el servicio aún no está instalado; 422 `suspension_manual` (sin guardar nada) si un operador lo suspendió a mano: la promesa no lo reactivaría. ' +
            `${SOBRE_LA_IDENTIFICACION} ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        antes: limitarAntesDeValidar('promesas'),
        idempotente: true,
        permiso: null,
        cuerpo: solicitarPromesaValidator,
        respuesta: { status: 201, descripcion: 'Promesa evaluada', esquema: PortalPromesaSolicitada },
        handler: async (ctx, { cuerpo }) => {
            const ip = await origenDelCliente(ctx, 'promesas')
            const titular = await titularDeLaPeticion(ctx, ip, cuerpo.servicio_id)
            try {
                // Pendiente de instalación: sin corte no hay promesa (`contratos/instalacion.md` §3).
                // Respaldo hasta que `CrearPromesaPago` (A3) lo rechace; no evalúa la promesa.
                await rechazarSiPendiente(titular.servicioId, 'pedir una promesa de pago sobre')
                const promesa = await new CrearPromesaPago().execute(
                    {
                        servicio_id: titular.servicioId,
                        vence_en: venceAlFinalDelDia(cuerpo.vence_el),
                        // sin monto: la promesa cubre todo lo vencido (`contratos/promesas.md`)
                        canal: 'portal',
                    },
                    contextoDelTitular(ctx, titular),
                )
                return promesaParaCliente(promesa)
            } catch (error) {
                throw errorParaCliente(error)
            }
        },
    }),
]

const SOBRE_EL_PAGO =
    'Contrato en `.claude/integration/contratos/pago-en-linea.md`. El pago lo registra el webhook firmado ' +
    'de la pasarela (A3), que reactiva el servicio: la página de corte lo ve con `GET /portal/estado`.'

const pagosEnLinea: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/portal/pagos/iniciar',
        operacion: 'portalIniciarPago',
        resumen: 'Pagar en línea: crea el cobro en la pasarela y devuelve la url de pago del proveedor',
        descripcion:
            'Llama `pasarela.crear_cobro` (`CrearCobroPasarela` de A3) con canal `portal`, actor `cliente` con ' +
            'la sesión o `sistema` por la IP. Sin ' +
            '`facturas` cobra las facturas vencidas con saldo del servicio (o todo lo pendiente del servicio si ' +
            'nada está vencido); 422 `sin_deuda` si no debe nada. `facturas` concretas exigen la sesión y deben ' +
            'ser del cliente (404 si no). Un cobro es de una sola empresa: facturas de varias empresas → 422 ' +
            '`pago_de_varias_empresas` (se paga un servicio o las facturas de una empresa a la vez). ' +
            '503 `pasarela_no_configurada` sin pasarela. La pasarela devuelve al ' +
            'cliente a `<PORTAL_URL_PUBLICA>/corte?pago=<id>&estado=<pagado|fallido>` (`url_retorno`). ' +
            `${SOBRE_LA_IDENTIFICACION} ${SOBRE_LA_IP} ${SOBRE_EL_PAGO}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        antes: limitarAntesDeValidar('pagos-iniciar'),
        idempotente: true,
        permiso: null,
        cuerpo: iniciarPagoValidator,
        respuesta: { status: 201, descripcion: 'Cobro creado', esquema: PortalPagoEnLinea },
        handler: async (ctx, { cuerpo }) => {
            const ip = await origenDelCliente(ctx, 'pagos-iniciar')
            const pagador = await pagadorDeLaPeticion(ctx, ip, cuerpo)
            const facturas = await facturasAPagar(ctx, pagador, cuerpo.facturas)
            try {
                // Actor `cliente` con la sesión, `sistema` solo por IP (`creado_por` = usuarioDelActor: null).
                const cobro = await new CrearCobroPasarela().execute(
                    {
                        cliente_id: pagador.clienteId,
                        servicio_id: pagador.servicioId,
                        facturas,
                        url_retorno: urlRetornoPortal(),
                    },
                    contextoDelTitular(ctx, pagador),
                )
                return cobroParaCliente(cobro)
            } catch (error) {
                throw errorPagoParaCliente(error)
            }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/pagos/en-linea/:id',
        operacion: 'portalPagoEnLinea',
        resumen: 'Estado de un pago en línea (página de retorno `/corte?pago=<id>`)',
        descripcion:
            'Solo lectura: `pendiente` hasta que llegue el webhook, luego `pagado`, `fallido` o `expirado`. ' +
            'Responde solo si el cobro es del cliente de la sesión del portal o del servicio de la IP de origen; ' +
            `cualquier otro, 404. ${SOBRE_LA_IP} ${SOBRE_EL_PAGO}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Pago en línea', esquema: PortalPagoEnLinea },
        handler: async (ctx, { params }) => {
            const ip = await origenDelCliente(ctx, 'pagos-en-linea')
            const id = Number(params.id)
            if (!Number.isSafeInteger(id) || id < 1) {
                throw new NoEncontrado('No encontramos ese pago en línea')
            }
            return cobroDeLaPeticion(ctx, ip, id)
        },
    }),
]

/**
 * Empresa de `GET /portal/empresa` (multiempresa): `empresa_id` explícito (404 si no existe); con
 * `de=cliente`, la principal del cliente de la sesión (401 sin ella); sin parámetros, la del
 * servicio de la IP de origen, si no la principal del cliente de la sesión, si no la principal.
 */
async function empresaDeLaPeticion(
    ctx: HttpContext,
    ip: string | OrigenPortal,
    query: { empresa_id?: number; de?: 'cliente' },
): Promise<number> {
    if (query.empresa_id !== undefined) {
        await filaEmpresa(query.empresa_id)
        return query.empresa_id
    }
    if (query.de === 'cliente') {
        return empresaPrincipalDelCliente(await clienteDeLaSesion(ctx, { permitirCambioPendiente: true }))
    }
    const servicioId = await resolverServicio(db.connection(), ip)
    const porIp = servicioId ? await empresaDelServicio(servicioId) : null
    if (porIp !== null) return porIp
    const clienteId = await clienteDeLaSesionSiHay(ctx)
    return clienteId === null ? EMPRESA_PRINCIPAL : empresaPrincipalDelCliente(clienteId)
}

const empresa: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/empresa',
        operacion: 'portalEmpresa',
        resumen: 'Marca, contacto, instrucciones de pago y cuentas para depósito de una empresa',
        descripcion:
            'Sin login: es información pública de la empresa (la de sus avisos de cobro). Multiempresa: con ' +
            '`empresa_id`, esa empresa (404 si no existe); con `de=cliente`, la principal del cliente de la ' +
            'sesión (401 sin sesión); sin parámetros, la del servicio de la IP de origen (página de corte), ' +
            'si no la principal del cliente de la sesión, si no la principal de la instalación. Las cuentas ' +
            `de depósito son solo las de esa empresa. ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        antes: limitarAntesDeValidar('empresa'),
        permiso: null,
        query: empresaPortalValidator,
        respuesta: { status: 200, descripcion: 'Empresa', esquema: EmpresaPublica },
        handler: async (ctx, { query }) => {
            const ip = await origenDelCliente(ctx, 'empresa')
            const empresaId = await empresaDeLaPeticion(ctx, ip, query)
            const datos = await leerEmpresa(undefined, empresaId)
            const fila = await filaEmpresa(empresaId)
            return {
                id: empresaId,
                logo_url: urlLogoPortal(empresaId, fila.logo_etag),
                ...datos,
                // Responsable en las políticas del portal. La empresa 1 sin guardar (versión 0) no
                // tiene nombre legal: `null`, nunca el nombre por defecto del entorno.
                razon_social: Number(fila.version) > 0 ? fila.razon_social?.trim() || null : null,
                cuentas_deposito: await fuenteCuentasDeposito().activas(empresaId),
                // Cada empresa tiene su cuenta de pasarela (D0); cada cobro lleva facturas de una empresa.
                pago_en_linea: await pagoEnLineaDisponible(empresaId),
            }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/empresas/:id/logo',
        operacion: 'portalEmpresaLogo',
        resumen: 'Logo de una empresa por el mismo origen del portal (walled garden)',
        descripcion:
            'El mismo archivo que `GET /empresas/:id/logo`, bajo `/portal` para que el cliente suspendido lo ' +
            'alcance. `ETag` y caché larga (la URL lleva `?v=<etag>`); con `If-None-Match` igual responde ' +
            `304. 404 si la empresa no existe o no tiene logo. ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Imagen del logo', contenido: 'image/*', etag: true },
        handler: async (ctx, { params }) => {
            await ipDelCliente(ctx, 'logo')
            const id = Number(params.id)
            if (!Number.isSafeInteger(id) || id < 1) throw new NoEncontrado('La empresa no existe')
            const fila = await filaEmpresa(id)
            if (!fila.logo || !fila.logo_tipo || !fila.logo_etag) {
                throw new NoEncontrado('La empresa no tiene logo')
            }
            // `ipDelCliente` pone no-store; el logo cambia de URL al cambiar (`?v=`), se puede guardar.
            ctx.response.header('Cache-Control', 'public, max-age=86400')
            ctx.response.header('ETag', `"${fila.logo_etag}"`)
            ctx.response.header('X-Content-Type-Options', 'nosniff')
            if (etagCoincide(ctx, fila.logo_etag)) return sinCambios()
            const contenido = await leerArchivoLogo(fila.logo)
            ctx.response.header('Content-Type', fila.logo_tipo)
            if (fila.logo_tipo === 'image/svg+xml') {
                ctx.response.header(
                    'Content-Security-Policy',
                    "default-src 'none'; style-src 'unsafe-inline'; sandbox",
                )
            }
            return contenido
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/empresa',
        operacion: 'empresaVer',
        resumen: 'Configuración de la empresa (panel)',
        descripcion:
            'La empresa activa (`X-Empresa-Id`, o la única del usuario o de la instalación). 422 ' +
            '`empresa_requerida` si el usuario tiene varias y no eligió; 403 `empresa_no_permitida` fuera de su alcance.',
        etiqueta: 'empresa',
        permiso: 'empresa.ver',
        respuesta: { status: 200, descripcion: 'Empresa', esquema: Empresa },
        handler: async (ctx) => verEmpresa(undefined, await resolverEmpresaActiva(ctx.contextoAccion())),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/empresa',
        operacion: 'empresaEditar',
        resumen: 'Edita la configuración de la empresa',
        descripcion:
            'Nombre, NIT, dirección, teléfonos, WhatsApp, correo, horario e instrucciones de pago de la empresa ' +
            'activa (`X-Empresa-Id`, o la única del usuario o de la instalación; 422 `empresa_requerida` si el ' +
            'usuario tiene varias y no eligió, 403 `empresa_no_permitida` fuera de su alcance). `version` 0 ' +
            'la crea. Diff por campo en audit.cambios. Las cuentas bancarias se editan en /cuentas-bancarias (A3).',
        etiqueta: 'empresa',
        permiso: 'empresa.editar',
        versionada: true,
        cuerpo: editarEmpresaValidator,
        respuesta: { status: 200, descripcion: 'Empresa guardada', esquema: Empresa },
        handler: async (ctx, { cuerpo }) => new EditarEmpresa().execute(cuerpo, ctx.contextoAccion()),
    }),
]

const comprobantes: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/bancos',
        operacion: 'portalBancos',
        resumen: 'Bancos de origen para el comprobante (transferencia y ACH)',
        descripcion: `Sin login: catálogo \`billing.bancos\` de A3, solo los activos. ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Bancos', esquema: lista(PortalBanco) },
        handler: async (ctx) => {
            await ipDelCliente(ctx, 'bancos')
            return bancosPortal()
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/comprobantes',
        operacion: 'portalSubirComprobante',
        resumen: 'El cliente sube el comprobante de un depósito, transferencia, ACH o remesa',
        descripcion:
            '`multipart/form-data`: los campos más el archivo `archivo`. Llama `comprobantes.registrar` ' +
            '(`RegistrarComprobante` de A3) con canal `portal`, actor `cliente` con la sesión o `sistema` por la ' +
            'IP: queda `pendiente` hasta que ' +
            'el panel lo revise; no cambia el estado del servicio. 422 por campo con el texto para el cliente ' +
            '(`archivo` con `rule` `required`, `tipo` o `tamano`); 422 `cuenta_de_otra_empresa` (campo ' +
            '`cuenta_bancaria_id`) si la cuenta es de otra empresa que la del servicio; 409 `referencia_duplicada`. ' +
            `${SOBRE_LA_IDENTIFICACION} ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        antes: limitarAntesDeValidar('comprobantes'),
        idempotente: true,
        permiso: null,
        cuerpo: subirComprobanteValidator,
        multipart: {
            archivos: {
                archivo:
                    'Foto (JPG, PNG o WebP) o PDF del comprobante, hasta 5 MB; el tipo se decide por el contenido',
            },
        },
        respuesta: { status: 201, descripcion: 'Comprobante recibido', esquema: PortalComprobante },
        handler: async (ctx, { cuerpo }) => {
            const ip = await origenDelCliente(ctx, 'comprobantes')
            const titular = await titularDeLaPeticion(ctx, ip, cuerpo.servicio_id)
            const archivo = await archivoDeLaPeticion(ctx)
            try {
                // Actor `cliente` con la sesión, `sistema` solo por IP (`registrado_por` = usuarioDelActor: null).
                const comprobante = await new RegistrarComprobante().execute(
                    {
                        cliente_id: titular.clienteId,
                        servicio_id: titular.servicioId,
                        metodo: cuerpo.metodo,
                        cuenta_bancaria_id: cuerpo.cuenta_bancaria_id,
                        banco_origen_id: cuerpo.banco_origen_id ?? null,
                        referencia: cuerpo.referencia,
                        monto: cuerpo.monto,
                        fecha_deposito: cuerpo.fecha_deposito,
                        nota: cuerpo.nota ?? null,
                        canal: 'portal',
                        archivo,
                    },
                    contextoDelTitular(ctx, titular),
                )
                return comprobanteParaCliente(comprobante)
            } catch (error) {
                throw errorComprobanteParaCliente(error)
            }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/comprobantes',
        operacion: 'portalComprobantes',
        resumen: 'Comprobantes de depósito del cliente de la sesión, con su estado (solo lectura)',
        descripcion: `${SOBRE_LA_SESION} Incluye el motivo cuando se rechazó.`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        query: paginaPortalValidator,
        limitada: true,
        antes: limitarAntesDeValidar('comprobantes-lista'),
        respuesta: { status: 200, descripcion: 'Página de comprobantes', esquema: pagina(PortalComprobante) },
        handler: async (ctx, { query }) =>
            comprobantesPortal(await clienteDeLaSesionLimitada(ctx, 'comprobantes-lista'), query),
    }),
]

/*
|--------------------------------------------------------------------------
| Anuncios (contrato `anuncios.md`): panel y portal
|--------------------------------------------------------------------------
*/

async function imagenDeLaPeticion(ctx: HttpContext): Promise<Uint8Array> {
    const archivos = ctx.request.files('imagen')
    if (archivos.length > 1) {
        throw new ValidacionFallida([{ field: 'imagen', rule: 'unico', message: 'Más de un archivo' }])
    }
    const archivo = archivos[0]
    if (!archivo?.tmpPath) {
        throw new ValidacionFallida([
            { field: 'imagen', rule: 'required', message: 'Falta el archivo de la imagen' },
        ])
    }
    if (archivo.size > TAMANO_MAXIMO_IMAGEN) {
        throw new ValidacionFallida([
            {
                field: 'imagen',
                rule: 'tamano',
                message: `La imagen pesa ${Math.ceil(archivo.size / 1024)} KB; el máximo es 1024 KB`,
            },
        ])
    }
    return readFile(archivo.tmpPath)
}

/** Anuncio de la empresa que el usuario puede ver (403 `empresa_no_permitida` si no). */
async function anuncioDelPanel(ctx: HttpContext, id: number): Promise<AnuncioVista> {
    const anuncio = await verAnuncio(id)
    exigirAccesoEmpresa(ctx.contextoAccion(), anuncio.empresa_id)
    return anuncio
}

/** Imagen con ETag y caché; `nosniff` porque el tipo sale de la firma guardada. */
async function enviarImagenAnuncio(
    ctx: HttpContext,
    fila: { imagen: string | null; imagen_tipo: string | null; imagen_etag: string | null },
    cache: string,
) {
    if (!fila.imagen || !fila.imagen_tipo || !fila.imagen_etag) {
        throw new NoEncontrado('El anuncio no tiene imagen')
    }
    ctx.response.header('ETag', `"${fila.imagen_etag}"`)
    ctx.response.header('Cache-Control', cache)
    ctx.response.header('X-Content-Type-Options', 'nosniff')
    if (etagCoincide(ctx, fila.imagen_etag)) return sinCambios()
    const contenido = await leerImagenAnuncio(fila.imagen)
    ctx.response.header('Content-Type', fila.imagen_tipo)
    return contenido
}

const SOBRE_EL_ANUNCIO =
    'Solo de una empresa a la que el usuario tiene acceso (403 `empresa_no_permitida`). Contrato `anuncios.md`.'

const anuncios: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/anuncios',
        operacion: 'anunciosListar',
        resumen: 'Anuncios del portal (de la empresa activa)',
        etiqueta: 'anuncios',
        permiso: 'anuncios.ver',
        query: listarAnunciosValidator,
        respuesta: { status: 200, descripcion: 'Página de anuncios', esquema: pagina(Anuncio) },
        handler: (ctx, { query }) => listarAnuncios({ ...query, empresas: empresasDeLaLista(ctx.empresa) }),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/anuncios',
        operacion: 'anunciosCrear',
        resumen: 'Crear un anuncio (en borrador)',
        descripcion:
            'En la empresa activa (`X-Empresa-Id`; 422 `empresa_requerida` si el usuario tiene varias y no ' +
            'eligió). Texto plano. El botón lleva texto y URL juntos: `http(s)://…` o una ruta del portal (`/…`).',
        etiqueta: 'anuncios',
        permiso: 'anuncios.administrar',
        cuerpo: crearAnuncioValidator,
        respuesta: { status: 201, descripcion: 'Anuncio creado', esquema: Anuncio },
        handler: (ctx, { cuerpo }) => new CrearAnuncio().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/anuncios/:id',
        operacion: 'anunciosVer',
        resumen: 'Ver un anuncio',
        descripcion: SOBRE_EL_ANUNCIO,
        etiqueta: 'anuncios',
        permiso: 'anuncios.ver',
        respuesta: { status: 200, descripcion: 'Anuncio', esquema: Anuncio },
        handler: (ctx, { params }) => anuncioDelPanel(ctx, Number(params.id)),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/anuncios/:id',
        operacion: 'anunciosEditar',
        resumen: 'Editar un anuncio (borrador o publicado)',
        descripcion: `Solo los campos enviados; \`null\` borra los opcionales. Archivado: 422 \`anuncio_archivado\`. ${SOBRE_EL_ANUNCIO}`,
        etiqueta: 'anuncios',
        permiso: 'anuncios.administrar',
        cuerpo: editarAnuncioValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Anuncio actualizado', esquema: Anuncio },
        handler: (ctx, { cuerpo, params }) =>
            new EditarAnuncio().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/anuncios/:id/imagen',
        operacion: 'anunciosCambiarImagen',
        resumen: 'Subir o quitar la imagen de un anuncio',
        descripcion:
            '`multipart/form-data` con `imagen`: PNG, JPEG o WebP (por su contenido), hasta 1 MB y de 64 a 4096 px ' +
            'por lado; `alt` (texto alternativo) obligatorio si el anuncio aún no tiene. `quitar=true` sin archivo ' +
            `la quita. ${SOBRE_EL_ANUNCIO}`,
        etiqueta: 'anuncios',
        permiso: 'anuncios.administrar',
        cuerpo: imagenAnuncioValidator,
        multipart: { archivos: { imagen: 'PNG, JPEG o WebP, hasta 1 MB' }, archivosOpcionales: ['imagen'] },
        versionada: true,
        respuesta: { status: 200, descripcion: 'Anuncio con su imagen', esquema: Anuncio },
        handler: async (ctx, { cuerpo, params }) => {
            const contenido = cuerpo.quitar ? new Uint8Array() : await imagenDeLaPeticion(ctx)
            return new CambiarImagenAnuncio().execute(
                {
                    id: Number(params.id),
                    version: cuerpo.version,
                    contenido,
                    alt: cuerpo.alt,
                    quitar: cuerpo.quitar === true,
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/anuncios/:id/imagen',
        operacion: 'anunciosImagen',
        resumen: 'Imagen de un anuncio (vista previa del panel, con ETag)',
        descripcion: SOBRE_EL_ANUNCIO,
        etiqueta: 'anuncios',
        permiso: 'anuncios.ver',
        respuesta: { status: 200, descripcion: 'Imagen', contenido: 'image/*', etag: true },
        handler: async (ctx, { params }) => {
            const fila = await filaDeAnuncio(Number(params.id))
            exigirAccesoEmpresa(ctx.contextoAccion(), fila.empresa_id)
            return enviarImagenAnuncio(ctx, fila, 'private, max-age=60')
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/anuncios/:id/publicar',
        operacion: 'anunciosPublicar',
        resumen: 'Publicar un anuncio (se ve en el portal dentro de su vigencia)',
        descripcion: `Desde borrador o archivado; ya publicado no cambia nada. Con \`fin\` pasado, 422 \`anuncio_vencido\`. ${SOBRE_EL_ANUNCIO}`,
        etiqueta: 'anuncios',
        permiso: 'anuncios.administrar',
        cuerpo: estadoAnuncioValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Anuncio publicado', esquema: Anuncio },
        handler: (ctx, { cuerpo, params }) =>
            new PublicarAnuncio().execute(
                { id: Number(params.id), version: cuerpo.version },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/anuncios/:id/archivar',
        operacion: 'anunciosArchivar',
        resumen: 'Archivar un anuncio (deja de verse; conserva sus métricas)',
        descripcion: `Desde borrador o publicado; ya archivado no cambia nada. ${SOBRE_EL_ANUNCIO}`,
        etiqueta: 'anuncios',
        permiso: 'anuncios.administrar',
        cuerpo: estadoAnuncioValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Anuncio archivado', esquema: Anuncio },
        handler: (ctx, { cuerpo, params }) =>
            new ArchivarAnuncio().execute(
                { id: Number(params.id), version: cuerpo.version },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/anuncios/:id/metricas',
        operacion: 'anunciosMetricas',
        resumen: 'Vistas y clics de un anuncio (totales, por lugar y por día)',
        descripcion: `Visitantes distintos (uno por sesión del navegador), sin datos personales. ${SOBRE_EL_ANUNCIO}`,
        etiqueta: 'anuncios',
        permiso: 'anuncios.ver',
        respuesta: { status: 200, descripcion: 'Métricas', esquema: MetricasAnuncio },
        handler: async (ctx, { params }) => {
            await anuncioDelPanel(ctx, Number(params.id))
            return metricasDeAnuncio(Number(params.id))
        },
    }),
]

/**
 * Cliente al que se le muestran anuncios: en la página de corte, el del servicio de la IP (y solo su
 * empresa); si no hay servicio en la IP o en el inicio del portal, el de la sesión. Sin ninguno, null.
 */
async function clienteDeLosAnuncios(
    ctx: HttpContext,
    ip: string | OrigenPortal,
    lugar: 'portal_inicio' | 'pagina_corte',
): Promise<{ clienteId: number | null; empresaId?: number }> {
    if (lugar === 'pagina_corte') {
        const servicioId = await resolverServicio(db.connection(), ip)
        if (servicioId) {
            const fila = (await db
                .from('core.servicios')
                .where('id', servicioId)
                .select('cliente_id', db.raw('coalesce(empresa_id, 1)::int as empresa_id'))
                .first()) as { cliente_id: number; empresa_id: number } | null
            if (fila) return { clienteId: Number(fila.cliente_id), empresaId: Number(fila.empresa_id) }
        }
    }
    return { clienteId: await clienteDeLaSesionSiHay(ctx) }
}

const anunciosPortal: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/anuncios',
        operacion: 'portalAnuncios',
        resumen: 'Anuncios vigentes para el cliente en un lugar del portal',
        descripcion:
            '`lugar=pagina_corte`: el cliente del servicio de la IP (solo su empresa) o, si no, el de la sesión. ' +
            '`lugar=portal_inicio`: el de la sesión. Solo publicados, dentro de su vigencia y cuya audiencia le ' +
            'aplica (`todos`, `suspendidos`: algún servicio suspendido o limitado, `al_dia`: sin eso ni facturas ' +
            `vencidas, \`con_puntos\`: saldo de puntos > 0). Sin cliente identificado: lista vacía. ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        query: anunciosPortalValidator,
        respuesta: { status: 200, descripcion: 'Anuncios', esquema: objeto({ data: lista(PortalAnuncio) }) },
        // el límite va antes de validar: un `lugar` inválido también consume el cupo
        antes: async (ctx) => {
            await ipDelCliente(ctx, 'anuncios')
        },
        handler: async (ctx, { query }) => {
            const ip = await origenDelCliente(ctx, 'anuncios')
            const { clienteId, empresaId } = await clienteDeLosAnuncios(ctx, ip, query.lugar)
            return { data: await anunciosParaCliente(clienteId, query.lugar, empresaId) }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/anuncios/:id/imagen',
        operacion: 'portalAnuncioImagen',
        resumen: 'Imagen de un anuncio vigente (mismo origen del portal, con ETag)',
        descripcion: `Solo de anuncios publicados y vigentes; si no, 404. ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Imagen', contenido: 'image/*', etag: true },
        handler: async (ctx, { params }) => {
            await ipDelCliente(ctx, 'anuncios-imagen')
            const fila = await anuncioVigente(Number(params.id))
            return enviarImagenAnuncio(ctx, fila, 'public, max-age=300')
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/anuncios/:id/eventos',
        operacion: 'portalAnuncioEvento',
        resumen: 'Cuenta una vista o un clic de un anuncio vigente',
        descripcion:
            '`visitante` es un UUID que el navegador genera por sesión (sin datos personales; nada va en la URL). ' +
            'Idempotente: una vista y un clic por visitante y anuncio. 404 si el anuncio no está vigente. ' +
            SOBRE_LA_IP,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        cuerpo: eventoAnuncioValidator,
        respuesta: { status: 204, descripcion: 'Contado (o ya estaba)' },
        antes: async (ctx) => {
            await ipDelCliente(ctx, 'anuncios-eventos')
        },
        handler: async (ctx, { cuerpo, params }) => {
            const fila = await anuncioVigente(Number(params.id))
            if (!fila.lugares.includes(cuerpo.lugar)) {
                throw new NoEncontrado('El anuncio no está en ese lugar')
            }
            await new RegistrarEventoAnuncio().execute(
                { anuncio_id: fila.id, tipo: cuerpo.tipo, visitante: cuerpo.visitante, lugar: cuerpo.lugar },
                ctx.contextoAccion('portal'),
            )
        },
    }),
]

/** Nodos portal remotos (contrato `nodo-portal.md`): tokens del portal que corre en otro servidor. */
const nodosPortal: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/nodos-portal',
        operacion: 'nodosPortalCrear',
        resumen: 'Dar de alta un nodo portal remoto (el token se muestra una sola vez)',
        descripcion:
            'El token `argn_…` va en `X-Argos-Nodo-Token`. Solo sirve en `/api/v1/portal/**` y ' +
            '`GET /version`; con él la API toma la IP del cliente de `X-Argos-Cliente-Ip`. Mismas acciones ' +
            'que `POST /internal/nodos-portal` (CLI). 409 `nodo_portal_existe` si el nombre ya se usó.',
        etiqueta: 'portal',
        permiso: 'nodos_portal.administrar',
        cuerpo: crearNodoPortalValidator,
        respuesta: { status: 201, descripcion: 'Nodo creado', esquema: NodoPortalCreado },
        handler: (ctx, { cuerpo }) => new CrearNodoPortal().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/nodos-portal',
        operacion: 'nodosPortalListar',
        resumen: 'Listar nodos portal remotos',
        etiqueta: 'portal',
        permiso: 'nodos_portal.administrar',
        query: paginaPortalValidator,
        respuesta: { status: 200, descripcion: 'Página de nodos', esquema: pagina(NodoPortal) },
        handler: (_ctx, { query }) => listarNodosPortal(query),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/nodos-portal/:id/revocar',
        operacion: 'nodosPortalRevocar',
        resumen: 'Revocar el token de un nodo portal (401 desde su siguiente petición)',
        etiqueta: 'portal',
        permiso: 'nodos_portal.administrar',
        respuesta: { status: 200, descripcion: 'Nodo revocado', esquema: NodoPortal },
        handler: (ctx, { params }) =>
            new RevocarNodoPortal().execute({ id: Number(params.id) }, ctx.contextoAccion()),
    }),
]

/**
 * Las mismas acciones para el CLI (`argosisp nodo-portal crear|listar|revocar`), que corre dentro
 * del contenedor de la API con `INTERNAL_TOKEN`. Actor `sistema`, canal `interno`.
 */
const SOBRE_EL_CLI =
    'Token interno (`INTERNAL_TOKEN`); lo usa `argosisp nodo-portal`. Contrato `nodo-portal.md` §4.'
const nodosPortalInternos: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/internal/nodos-portal',
        operacion: 'internoNodosPortalCrear',
        resumen: 'Dar de alta un nodo portal desde el CLI (el token se muestra una sola vez)',
        descripcion: `${SOBRE_EL_CLI} 409 \`nodo_portal_existe\` si el nombre ya se usó.`,
        etiqueta: 'interno',
        seguridad: 'interno',
        permiso: null,
        cuerpo: crearNodoPortalValidator,
        respuesta: { status: 201, descripcion: 'Nodo creado', esquema: NodoPortalInternoCreado },
        handler: async (ctx, { cuerpo }) => {
            const { token, datos } = await new CrearNodoPortal().execute(
                cuerpo,
                ctx.contextoAccion('interno'),
            )
            return { nombre: datos.nombre, token, creado_en: datos.created_at }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/internal/nodos-portal',
        operacion: 'internoNodosPortalListar',
        resumen: 'Listar nodos portal (CLI)',
        descripcion: SOBRE_EL_CLI,
        etiqueta: 'interno',
        seguridad: 'interno',
        permiso: null,
        query: paginaPortalValidator,
        respuesta: { status: 200, descripcion: 'Página de nodos', esquema: pagina(NodoPortalInterno) },
        handler: async (_ctx, { query }) => {
            const resultado = await listarNodosPortal({ ...query, limit: query.limit ?? 200 })
            return { ...resultado, data: resultado.data.map(vistaInterna) }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/internal/nodos-portal/:nombre/revocar',
        operacion: 'internoNodosPortalRevocar',
        resumen: 'Revocar un nodo portal por nombre (CLI)',
        descripcion: SOBRE_EL_CLI,
        etiqueta: 'interno',
        seguridad: 'interno',
        permiso: null,
        parametros: { nombre: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,62}$' } },
        respuesta: { status: 200, descripcion: 'Nodo revocado', esquema: NodoPortalInternoRevocado },
        handler: async (ctx, { params }) => {
            const id = await idDeNodoPorNombre(String(params.nombre))
            const nodo = await new RevocarNodoPortal().execute({ id }, ctx.contextoAccion('interno'))
            return { nombre: nodo.nombre, revocado_en: nodo.revocado_en }
        },
    }),
]

/**
 * Puntos de lealtad (contrato `lealtad.md` §12): solo con la sesión y solo de las empresas cuyo
 * programa activo tiene `visible_portal`. El canje lo decide `lealtad.canjear` (A3) con el actor
 * `cliente`, que exige además `canje_portal`.
 */
const SOBRE_LOS_PUNTOS =
    'Solo de las empresas cuyo programa activo tiene `visible_portal` (se enciende en el panel); sin ' +
    `ninguna, lista vacía. ${SOBRE_LA_SESION}`

const puntosPortalRutas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/puntos',
        operacion: 'portalPuntos',
        resumen: 'Puntos del cliente por empresa: saldo, lo que vence pronto, movimientos y términos',
        descripcion: SOBRE_LOS_PUNTOS,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: {
            status: 200,
            descripcion: 'Puntos',
            esquema: objeto({ data: lista(PortalPuntosEmpresa) }),
        },
        handler: async (ctx) => ({
            data: await puntosPortal(await clienteDeLaSesionLimitada(ctx, 'puntos')),
        }),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/premios',
        operacion: 'portalPremios',
        resumen: 'Premios canjeables desde el portal, con lo que le falta al cliente para cada uno',
        descripcion: `Activos y con \`en_portal\`, del más barato al más caro. ${SOBRE_LOS_PUNTOS}`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'Premios', esquema: objeto({ data: lista(PortalPremio) }) },
        handler: async (ctx) => ({
            data: await premiosPortal(await clienteDeLaSesionLimitada(ctx, 'premios')),
        }),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/canjes',
        operacion: 'portalCanjes',
        resumen: 'Canjes del cliente de la sesión y su estado',
        descripcion: SOBRE_LA_SESION,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        query: paginaPortalValidator,
        limitada: true,
        antes: limitarAntesDeValidar('canjes-lista'),
        respuesta: { status: 200, descripcion: 'Página de canjes', esquema: pagina(PortalCanje) },
        handler: async (ctx, { query }) =>
            canjesPortal(await clienteDeLaSesionLimitada(ctx, 'canjes-lista'), query),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/canjes',
        operacion: 'portalCanjear',
        resumen: 'El cliente canjea sus puntos por un premio',
        descripcion:
            'Llama `lealtad.canjear` (A3) con actor `cliente` y canal `portal`. 404 si el premio no está en el ' +
            'portal (inactivo, sin `en_portal` o de un programa no visible). Errores de la acción: 403 ' +
            '`canje_portal_inactivo`, 422 `saldo_insuficiente`, `servicio_no_valido`, `premio_inactivo`, ' +
            '`recompensa_no_disponible`, `parametro_sin_confirmar`; 409 `sin_existencias`, `canje_pendiente`. ' +
            `Un descuento queda \`reservado\` para la próxima factura del servicio. ${SOBRE_LA_SESION}`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        antes: limitarAntesDeValidar('canjes'),
        idempotente: true,
        cuerpo: canjearPuntosValidator,
        respuesta: { status: 201, descripcion: 'Canje hecho', esquema: PortalCanje },
        handler: async (ctx, { cuerpo }) => {
            const clienteId = await clienteDeLaSesionLimitada(ctx, 'canjes')
            await exigirPremioDelPortal(clienteId, cuerpo.premio_id)
            const canje = await new Canjear().execute(
                {
                    cliente_id: clienteId,
                    servicio_id: cuerpo.servicio_id,
                    premio_id: cuerpo.premio_id,
                    canal: 'portal',
                },
                ctx.contextoCliente(clienteId),
            )
            return canjePortal(clienteId, canje.id)
        },
    }),
]

/**
 * Sorteos (contrato `lealtad.md` §7 y §12). La lista con boletos y seudónimo del cliente es
 * `GET /portal/sorteos` (A3); aquí, el aviso de los próximos (carrusel del inicio y de la página de
 * corte) y la página pública de bases, resultado y verificación, que también pasa por el proxy del
 * portal (y por un nodo portal remoto) porque está bajo `/portal`.
 */
const sorteosPortalRutas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/portal/avisos-sorteo',
        operacion: 'portalAvisosSorteo',
        resumen: 'Sorteos próximos ya abiertos al público, para el carrusel del portal',
        descripcion:
            'Con bases publicadas o participación abierta y fecha de sorteo futura (los activa el panel al ' +
            'publicar sus bases). `lugar=pagina_corte`: los de la empresa del servicio de la IP (o, sin él, los ' +
            'del cliente de la sesión); `lugar=portal_inicio`: los de las empresas del cliente de la sesión. ' +
            `Sin cliente identificado, lista vacía. Sin imágenes ni datos de nadie. ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        query: avisosSorteoValidator,
        respuesta: {
            status: 200,
            descripcion: 'Avisos',
            esquema: objeto({ data: lista(PortalAvisoSorteo) }),
        },
        antes: async (ctx) => {
            await ipDelCliente(ctx, 'avisos-sorteo')
        },
        handler: async (ctx, { query }) => {
            const ip = await origenDelCliente(ctx, 'anuncios')
            const { clienteId, empresaId } = await clienteDeLosAnuncios(ctx, ip, query.lugar)
            return { data: await avisosDeSorteo(clienteId, empresaId) }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/sorteos/:id/publico',
        operacion: 'portalSorteoPublico',
        resumen: 'Página pública de un sorteo: bases, premios, compromiso y ganadores por seudónimo',
        descripcion:
            'Sin sesión, desde que publica sus bases (antes o inexistente, 404). Los ganadores salen por ' +
            `seudónimo después de ejecutar. ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Sorteo', esquema: PortalSorteoPublico },
        handler: async (ctx, { params }) => {
            await ipDelCliente(ctx, 'sorteo-publico')
            return sorteoPublico(Number(params.id))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/sorteos/:id/verificacion',
        operacion: 'portalSorteoVerificacion',
        resumen:
            'Datos para recalcular el resultado de un sorteo (los de `GET /lealtad/sorteos/:id/verificacion`)',
        descripcion: `Sin sesión, después de ejecutar (antes, 404). Lista por seudónimo. ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Verificación', esquema: VerificacionSorteo },
        handler: async (ctx, { params }) => {
            await ipDelCliente(ctx, 'sorteo-verificacion')
            return verificacionSorteo(Number(params.id))
        },
    }),
]

/**
 * Portal de corte (pedido del PM, 6 nov): destino del dst-nat de los routers y modo de suspensión,
 * editables en el panel en vez de variables de entorno (`#portal/corte`). Global: los routers no son
 * de una empresa. `GET /internal/corte/configuracion` lo lee `services/coa` (modo de suspensión).
 */
const SOBRE_PORTAL_CORTE =
    'Global (un router sirve a varias empresas; la página por empresa es `empresas.url_corte`). `version` 0 = ' +
    'nunca se guardó: los valores salen de las variables de antes (`ROUTERS_SERVICIO_PORTAL_V4/_V6/_PUERTO`, ' +
    '`COA_SUSPENDER`), que desde la primera edición ya no se leen.'
const portalCorte: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/codigo-corte',
        operacion: 'servicioCodigoCorte',
        resumen: 'Estado del código de corte del servicio (ficha del servicio)',
        descripcion:
            'Si el servicio tiene un código de corte abierto (suspendido en un router con ' +
            '`corte_identificacion = codigo`) y cuándo se emitió o cerró. El código nunca sale por la API: da acceso ' +
            'a la página de corte de ese servicio y solo lo lleva la regla `/ip proxy access` del router ' +
            '(`contratos/corte-identificacion.md`). 404 si el servicio no existe; alcance por router y zona.',
        etiqueta: 'portal',
        permiso: 'servicios.ver',
        respuesta: { status: 200, descripcion: 'Estado del código', esquema: CodigoCorteServicio },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            if (!Number.isSafeInteger(id) || id < 1) throw new NoEncontrado('El servicio no existe')
            await exigirServicio(ctx, id)
            const router = (await db
                .from('core.servicios as s')
                .join('network.routers as r', 'r.id', 's.router_id')
                .where('s.id', id)
                .select('r.corte_identificacion')
                .first()) as { corte_identificacion: 'ip' | 'codigo' } | null
            const estado = await estadoCodigoCorte(id)
            return {
                servicio_id: id,
                corte_identificacion: router?.corte_identificacion ?? 'ip',
                activo: estado.activo,
                creado_en: estado.creado_en ? estado.creado_en.toISOString() : null,
                cerrado_en: estado.cerrado_en ? estado.cerrado_en.toISOString() : null,
                resuelve_hasta: estado.cerrado_en
                    ? new Date(estado.cerrado_en.getTime() + graciaCodigoCorteMin() * 60_000).toISOString()
                    : null,
            }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/corte/configuracion',
        operacion: 'portalCorteVer',
        resumen: 'Configuración del portal de corte (destino del NAT de los routers y modo de suspensión)',
        descripcion: SOBRE_PORTAL_CORTE,
        etiqueta: 'portal',
        permiso: 'portal_corte.ver',
        respuesta: { status: 200, descripcion: 'Configuración', esquema: PortalCorte },
        handler: async () => verPortalCorte(),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/corte/configuracion',
        operacion: 'portalCorteConfigurar',
        resumen: 'Edita la configuración del portal de corte',
        descripcion:
            `${SOBRE_PORTAL_CORTE} Solo cambia los campos enviados; 409 si \`version\` cambió. Si algo cambió emite ` +
            '`portal.config_cambiada` (`empresa_id: null`): con IPv4, IPv6 o puerto se reconcilian todos los ' +
            'routers con API (dst-nat y `argos-portal`); el modo de suspensión lo relee `coa` y aplica desde la ' +
            'siguiente suspensión. Diff por campo en audit.cambios.',
        etiqueta: 'portal',
        permiso: 'portal_corte.configurar',
        versionada: true,
        cuerpo: configurarPortalCorteValidator,
        respuesta: { status: 200, descripcion: 'Configuración guardada', esquema: PortalCorte },
        handler: (ctx, { cuerpo }) => new ConfigurarPortalCorte().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/internal/corte/configuracion',
        operacion: 'internoPortalCorte',
        resumen: 'Configuración del portal de corte para los servicios internos (coa)',
        descripcion:
            'Token interno (`INTERNAL_TOKEN`). Mismo JSON que `GET /corte/configuracion`. `coa` lo lee al arrancar y ' +
            'otra vez con cada `portal.config_cambiada` cuyo `campos` traiga `modo_suspension` ' +
            '(`desconectar` = su `disconnect`, `coa` = `coa`).',
        etiqueta: 'interno',
        seguridad: 'interno',
        permiso: null,
        respuesta: { status: 200, descripcion: 'Configuración', esquema: PortalCorte },
        handler: async () => verPortalCorte(),
    }),
]

/**
 * Entrada con documento y contraseña, «Ver mi cuenta» en `/corte` y contraseña por defecto
 * (pedido del PM; `README.md` § Acceso con documento y contraseña).
 */
const SOBRE_LA_CONTRASENA =
    'Límite por documento (`PORTAL_CONTRASENA_FALLOS_DOCUMENTO`, 5 fallidos) y por IP o /64 ' +
    '(`PORTAL_CONTRASENA_FALLOS_IP`, 20) en `PORTAL_CONTRASENA_VENTANA_S` (900 s), en Postgres: 429 ' +
    '`demasiados_intentos` con `Retry-After`, sin decir cuál de los dos.'

const accesoContrasena: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/portal/entrar',
        operacion: 'portalEntrarConContrasena',
        resumen: 'Entra al portal con el documento y la contraseña (cookie httpOnly)',
        descripcion:
            'Usuario = el documento del cliente (NIT, CUI o pasaporte; sin espacios ni guiones, en mayúsculas; `CF` ' +
            'no). Con su contraseña propia responde `resultado: sesion` y pone la cookie. Con la por defecto de su ' +
            'empresa (la misma para todos sus clientes) no abre sesión: envía un código al correo o Telegram ' +
            'registrado y responde `resultado: codigo_requerido` con la solicitud; `POST /portal/verificar` abre la ' +
            'sesión con `debe_cambiar_contrasena: true` (el resto del portal responde 403 `cambio_contrasena_requerido` ' +
            'hasta cambiarla). Sin correo ni Telegram registrado (o sin canal disponible): 403 `sin_canal_registrado` ' +
            '(pedir ayuda a la empresa); con `PORTAL_CODIGO_MAX_HORA` códigos en la hora: 429; si el canal no acepta ' +
            'el mensaje: 503 `envio_codigo_fallido`. Un documento de varios clientes solo entra con una contraseña ' +
            'propia que coincida con uno. Con `empresa_id`, solo clientes con servicios en esa empresa. Documento o ' +
            `contraseña errados: 422 \`credenciales_invalidas\` con el mismo texto. ${SOBRE_LA_CONTRASENA} ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        antes: limitarAntesDeValidar('entrar'),
        permiso: null,
        cuerpo: entrarConContrasenaValidator,
        respuesta: { status: 200, descripcion: 'Sesión abierta o código enviado', esquema: PortalEntrada },
        handler: async (ctx, { cuerpo }) => {
            const ip = await ipDelCliente(ctx, 'entrar')
            try {
                const { token, entrada } = await new EntrarConContrasena().execute(
                    { ...cuerpo, ip },
                    ctx.contextoAccion('portal'),
                )
                if (token) ponerCookieSesion(ctx, token)
                return entrada
            } catch (error) {
                if (
                    error instanceof DemasiadosIntentosPortal ||
                    error instanceof CodigosPrimeraEntradaAgotados
                ) {
                    ctx.response.header('Retry-After', String(error.reintentarEnS))
                }
                throw error
            }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/corte/sesion',
        operacion: 'portalSesionDesdeCorte',
        resumen: '«Ver mi cuenta» en /corte: abre la sesión del cliente identificado, sin pedir nada',
        descripcion:
            'Identifica igual que `GET /portal/quien-soy` (código de corte vigente o IP), en el momento. Por IP exige ' +
            'además que la IP esté en una sesión PPPoE vigente del servicio. Sesión corta ' +
            '(`PORTAL_SESION_CORTE_MAX_S`, 900 s) con alcance al cliente del servicio, `origen: corte`. Sin ' +
            `identificar: 422 \`no_identificado\`. ${SOBRE_EL_CODIGO} ${SOBRE_LA_IP}`,
        etiqueta: 'portal',
        seguridad: 'publico',
        limitada: true,
        permiso: null,
        respuesta: { status: 200, descripcion: 'Sesión abierta', esquema: PortalSesion },
        handler: async (ctx) => {
            const origen = await origenDelCliente(ctx, 'corte-sesion')
            const { token, sesion } = await new AbrirSesionCorte().execute(
                origen,
                ctx.contextoAccion('portal'),
            )
            ponerCookieSesion(ctx, token)
            return sesion
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/portal/sesion',
        operacion: 'portalSesion',
        resumen: 'La sesión del portal: cómo se abrió y si debe cambiar la contraseña',
        descripcion: `${SOBRE_LA_SESION} Responde también con \`debe_cambiar_contrasena\` (no da 403).`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        respuesta: { status: 200, descripcion: 'Sesión vigente', esquema: PortalSesion },
        handler: async (ctx) => {
            await ipDelCliente(ctx, 'sesion')
            const sesion = await exigirSesionPortal(ctx, { permitirCambioPendiente: true })
            const cliente = (await db
                .from('core.clientes')
                .where('id', sesion.clienteId)
                .select('nombre')
                .firstOrFail()) as { nombre: string }
            return {
                cliente: { nombre_parcial: nombreParcial(cliente.nombre) },
                expira_en: sesion.expiraEn.toISOString(),
                empresa_principal: await marcaDeEmpresa(await empresaPrincipalDelCliente(sesion.clienteId)),
                origen: sesion.origen,
                debe_cambiar_contrasena: sesion.debeCambiarContrasena,
            }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/portal/contrasena',
        operacion: 'portalCambiarContrasena',
        resumen: 'El cliente cambia su contraseña del portal (pide la actual)',
        descripcion:
            'La actual es la propia o, si no tiene, la por defecto de su empresa (422 en `contrasena_actual`). La ' +
            'nueva (8 a 128) no puede ser la por defecto ni el documento (422 en `contrasena_nueva`). Quita ' +
            '`debe_cambiar_contrasena` y cierra las demás sesiones del portal del cliente. Admite la sesión que ' +
            'debe cambiarla; con la de «Ver mi cuenta» en /corte (origen `corte`) responde 403 `sesion_insuficiente`. ' +
            `${SOBRE_LA_CONTRASENA} ${SOBRE_LA_SESION}`,
        etiqueta: 'portal',
        seguridad: 'portal',
        permiso: null,
        limitada: true,
        antes: limitarAntesDeValidar('contrasena'),
        cuerpo: cambiarContrasenaValidator,
        respuesta: { status: 200, descripcion: 'Contraseña cambiada', esquema: PortalContrasenaCambiada },
        handler: async (ctx, { cuerpo }) => {
            const ip = await ipDelCliente(ctx, 'contrasena')
            // Con la sesión de /corte (IP o código de corte) no: quien está en el Wi-Fi del cliente y sabe
            // la contraseña de la empresa fijaría una propia y se quedaría con la cuenta (PORTAL-4).
            const sesion = exigirSesionVerificada(
                await exigirSesionPortal(ctx, { permitirCambioPendiente: true }),
                DETALLE_CONTRASENA_DESDE_CORTE,
            )
            try {
                return await new CambiarContrasenaPortal().execute(
                    { ...cuerpo, clienteId: sesion.clienteId, sesionId: sesion.id, ip },
                    ctx.contextoCliente(sesion.clienteId),
                )
            } catch (error) {
                if (error instanceof DemasiadosIntentosPortal) {
                    ctx.response.header('Retry-After', String(error.reintentarEnS))
                }
                throw error
            }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/empresa/contrasena-portal',
        operacion: 'empresaContrasenaPortalVer',
        resumen: 'Si la empresa activa tiene contraseña por defecto del portal (nunca la contraseña)',
        descripcion:
            'Empresa activa (`X-Empresa-Id` o la única): 422 `empresa_requerida`, 403 `empresa_no_permitida`. ' +
            '`version` 0 = nunca se configuró.',
        etiqueta: 'empresa',
        permiso: 'empresa.ver',
        respuesta: { status: 200, descripcion: 'Estado', esquema: PortalContrasenaDefecto },
        handler: async (ctx) =>
            verContrasenaDefecto(db.connection(), await resolverEmpresaActiva(ctx.contextoAccion())),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/empresa/contrasena-portal',
        operacion: 'empresaContrasenaPortalConfigurar',
        resumen: 'Configura la contraseña por defecto del portal de la empresa activa',
        descripcion:
            'Con ella entran al portal (documento + contraseña) los clientes sin contraseña propia, y el portal les ' +
            'pide cambiarla. Solo se guarda el hash; la auditoría la registra como `***`. Empresa activa ' +
            '(`X-Empresa-Id` o la única): 422 `empresa_requerida`, 403 `empresa_no_permitida`. `version` 0 la crea, ' +
            '409 si cambió. No toca a los clientes con contraseña propia ni cierra sesiones.',
        etiqueta: 'empresa',
        permiso: 'portal.configurar_contrasena_defecto',
        versionada: true,
        cuerpo: configurarContrasenaDefectoValidator,
        respuesta: { status: 200, descripcion: 'Configurada', esquema: PortalContrasenaDefecto },
        handler: async (ctx, { cuerpo }) =>
            new ConfigurarContrasenaDefecto().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/clientes/:id/contrasena-portal',
        operacion: 'clientesContrasenaPortalVer',
        resumen:
            'Si el cliente tiene contraseña propia del portal o usa la por defecto (nunca la contraseña)',
        etiqueta: 'clientes',
        permiso: 'clientes.ver',
        respuesta: { status: 200, descripcion: 'Estado', esquema: ClienteContrasenaPortal },
        handler: async (ctx, { params }) => {
            const clienteId = Number(params.id)
            await exigirCliente(ctx, clienteId)
            await filaCliente(clienteId)
            return verContrasenaPortalCliente(db.connection(), clienteId)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/clientes/:id/restaurar-contrasena-portal',
        operacion: 'clientesRestaurarContrasenaPortal',
        resumen: 'Restaura la contraseña del portal del cliente a la por defecto de su empresa',
        descripcion:
            'Borra su contraseña propia (entra con la por defecto y el portal le pide cambiarla) y cierra sus sesiones ' +
            'del portal. Idempotente. Diff `portal_contrasena` (`***`) en audit.cambios. `defecto_configurada: false` ' +
            'avisa que su empresa no tiene contraseña por defecto (solo podrá entrar con código).',
        etiqueta: 'clientes',
        permiso: 'clientes.restaurar_contrasena_portal',
        respuesta: { status: 200, descripcion: 'Restaurada', esquema: ClienteContrasenaPortal },
        handler: async (ctx, { params }) => {
            const clienteId = Number(params.id)
            await exigirCliente(ctx, clienteId)
            return new RestaurarContrasenaPortal().execute({ cliente_id: clienteId }, ctx.contextoAccion())
        },
    }),
]

/** 404 si el cliente no existe (lectura del panel). */
async function filaCliente(clienteId: number): Promise<void> {
    const fila = await db.from('core.clientes').where('id', clienteId).select('id').first()
    if (!fila) throw new NoEncontrado(`El cliente ${clienteId} no existe`)
}

const portal: Ruta[] = [
    ...publicas,
    ...accesoContrasena,
    ...autenticadas,
    ...telegram,
    ...whatsapp,
    ...promesas,
    ...comprobantes,
    ...pagosEnLinea,
    ...documentos,
    ...empresa,
    ...anuncios,
    ...anunciosPortal,
    ...nodosPortal,
    ...nodosPortalInternos,
    ...portalCorte,
    ...puntosPortalRutas,
    ...sorteosPortalRutas,
    ...rutasSoportePortal,
]

export default portal
