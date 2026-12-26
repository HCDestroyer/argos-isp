/*
|--------------------------------------------------------------------------
| Directorio de clientes entre varios Argos (A1, contrato Iris 0.20.0 §16)
|--------------------------------------------------------------------------
|
| - Iris y el panel del Argos directorio: buscar, leer una ficha y los servidores del alcance
|   (`directorio.buscar`; con el token de Iris, `X-Iris-Actor` decide el usuario vinculado).
| - Administración del Argos directorio: ajustes, conexiones y alcance por rol y por usuario.
| - Servidor dueño: códigos de conexión, credenciales, exposición, y las rutas que llama otro Argos
|   (canje sin sesión; `servidor/*` y `conexion/revocar` con su `atk_` y la firma v2).
|
*/
import type { HttpContext } from '@adonisjs/core/http'
import { definirRuta, type Ruta } from '#shared/rutas'
import { urlPublicaApi } from '#integraciones/horus/panel'
import { lista } from '#shared/openapi/esquemas'
import * as v from '#core/directorio/validators'
import * as e from '#core/directorio/esquemas'
import { CONTRATO_DIRECTORIO, uidInstalacion } from '#core/directorio/ajustes'
import { origenDirectorio, resolverPersona, RechazoPersona } from '#core/directorio/persona'
import { servidoresDelAlcance } from '#core/directorio/consulta'
import { ultimoEstado } from '#core/directorio/circuito'
import { peticionFirmada, exigirPeticionDirectorio } from '#core/directorio/peticion_dueno'
import {
    listarConexiones,
    listarCredencialesDirectorio,
    verAjustesDirectorio,
    verAlcanceSujeto,
    versionDueno,
} from '#core/directorio/consultas_admin'
import { avisosDirectorio } from '#core/directorio/avisos'
import BuscarEnDirectorio from '#core/directorio/actions/buscar_en_directorio'
import LeerClienteDirectorio from '#core/directorio/actions/leer_cliente_directorio'
import CambiarAjustesDirectorio from '#core/directorio/actions/cambiar_ajustes_directorio'
import ConectarServidorDirectorio from '#core/directorio/actions/conectar_servidor_directorio'
import ProbarServidorDirectorio from '#core/directorio/actions/probar_servidor_directorio'
import DarBajaServidorDirectorio from '#core/directorio/actions/dar_baja_servidor_directorio'
import FijarAlcanceDirectorio from '#core/directorio/actions/fijar_alcance_directorio'
import GenerarCodigoDirectorio, {
    hashCodigoDirectorio,
} from '#core/directorio/actions/generar_codigo_directorio'
import CanjearConexionDirectorio from '#core/directorio/actions/canjear_conexion_directorio'
import RevocarCredencialDirectorio from '#core/directorio/actions/revocar_credencial_directorio'
import CambiarExposicionDirectorio from '#core/directorio/actions/cambiar_exposicion_directorio'
import ResponderBusquedaDirectorio from '#core/directorio/actions/responder_busqueda_directorio'
import ResponderLecturaDirectorio from '#core/directorio/actions/responder_lectura_directorio'
import db from '@adonisjs/lucid/services/db'

const ETIQUETA = 'directorio'

const DESCRIPCION_ACTOR =
    'Con el token de Iris: `X-Iris-Actor: usuario:<id en Iris>` obligatorio (`X-Iris-Conversacion` opcional) y ' +
    'decide el usuario de Argos vinculado; errores en el orden de §16.3: `400 cabecera_iris_requerida`, ' +
    '`403 actor_ia_no_permitido`, `403 actor_no_permitido`, `409 iris_apagado`, `403 actor_sin_vinculo`, ' +
    '`403 actor_inactivo`, `403 actor_sin_permiso`, `403 sin_alcance_directorio`, `422 capacidad_no_disponible`.'

/** URL pública de este Argos (la del enlace de conexión). */
function baseArgos(ctx: HttpContext): string {
    return urlPublicaApi() ?? `${ctx.request.protocol()}://${ctx.request.host()}`
}

/** Cabeceras de identidad del dueño en cada respuesta (§16.9). */
async function cabecerasDueno(ctx: HttpContext) {
    ctx.response.header('X-Directorio-Servidor-Uid', await uidInstalacion())
    ctx.response.header('X-Directorio-Contrato', CONTRATO_DIRECTORIO)
}

const directorio: Ruta[] = [
    /* ---------------------------------------------------------- Iris y panel */
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/buscar',
        operacion: 'directorioBuscar',
        resumen: 'Buscar clientes en los servidores Argos del directorio (§16.4)',
        descripcion:
            'Siempre POST: el texto buscado nunca va en la URL. Una fila por (servidor, empresa, cliente), 20 por ' +
            'servidor como mucho, sin paginación a propósito. Un servidor que falla nunca hace fallar la búsqueda: ' +
            '`servidores[]` dice el estado de cada uno y `completa` es true solo si todos respondieron. Coincide por ' +
            'teléfono exacto, código exacto o nombre que contiene q (sin tildes); nunca por NIT/CUI. ' +
            DESCRIPCION_ACTOR +
            ' Además `422 validacion` (q, servidores con `servidor_no_disponible`, limite) y `429 limite_busquedas` ' +
            '(`Retry-After`, `extensions.alcance`: persona | conector).',
        etiqueta: ETIQUETA,
        permiso: 'directorio.buscar',
        actorIrisPropio: true,
        validarEnHandler: true,
        limitada: true,
        cuerpo: v.buscarDirectorioValidator,
        respuesta: {
            status: 200,
            descripcion: 'Resultados y estado de cada servidor',
            esquema: e.BusquedaDirectorio,
        },
        handler: (ctx, { cuerpo }) =>
            new BuscarEnDirectorio().buscar(cuerpo as unknown, origenDirectorio(ctx), ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/clientes/leer',
        operacion: 'directorioLeerCliente',
        resumen: 'Leer la ficha de un cliente de un servidor del directorio (§16.5)',
        descripcion:
            'Lleva uno de `servidor_uid` (el que se guarda) o `servidor_id` (el de la sesión); sin ninguno o con los ' +
            'dos, `422 validacion` (`uno_de_dos`). `nivel`: basica | servicios. ' +
            DESCRIPCION_ACTOR +
            ' Además `403 fuera_de_alcance`, `403 nivel_no_permitido`, `404 cliente_no_encontrado` (no existe en ese ' +
            'servidor), `404 cliente_fuera_de_empresa` (existe pero ya no está en esa empresa; 0.20.1), `429 ' +
            'limite_busquedas` y `503 servidor_no_disponible` (`extensions.servidor`).',
        etiqueta: ETIQUETA,
        permiso: 'directorio.buscar',
        actorIrisPropio: true,
        validarEnHandler: true,
        limitada: true,
        cuerpo: v.leerDirectorioValidator,
        respuesta: { status: 200, descripcion: 'Ficha al nivel pedido', esquema: e.FichaDirectorio },
        handler: (ctx, { cuerpo }) =>
            new LeerClienteDirectorio().leer(cuerpo as unknown, origenDirectorio(ctx), ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/directorio/servidores',
        operacion: 'directorioServidores',
        resumen: 'Servidores del alcance de la persona, con su nivel efectivo y último estado (§16.5 bis)',
        descripcion:
            'No consulta a ningún dueño ni deja auditoría: es una lectura de la configuración propia. ' +
            DESCRIPCION_ACTOR,
        etiqueta: ETIQUETA,
        permiso: 'directorio.buscar',
        actorIrisPropio: true,
        respuesta: { status: 200, descripcion: 'Servidores', esquema: e.ServidoresDirectorio },
        handler: async (ctx) => {
            try {
                const { persona } = await resolverPersona(
                    origenDirectorio(ctx),
                    ctx.contextoAccion(),
                    'directorio.buscar',
                )
                return { data: await servidoresDelAlcance(persona, ultimoEstado) }
            } catch (error) {
                throw error instanceof RechazoPersona ? error.causa : error
            }
        },
    }),

    /* ---------------------------------------------------------- administración del Argos directorio */
    definirRuta({
        metodo: 'get',
        ruta: '/directorio/ajustes',
        operacion: 'directorioAjustesVer',
        resumen: 'Ajustes del directorio: rol encendido, exposición, nombre, topes y servidor_uid',
        etiqueta: ETIQUETA,
        permiso: 'directorio.conexiones',
        permisosAlternos: ['directorio.exponer', 'directorio.alcance'],
        respuesta: { status: 200, descripcion: 'Ajustes', esquema: e.AjustesDirectorio },
        handler: () => verAjustesDirectorio(),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/directorio/ajustes',
        operacion: 'directorioAjustesCambiar',
        resumen: 'Encender el directorio, nombrar este servidor y fijar los topes',
        etiqueta: ETIQUETA,
        permiso: 'directorio.conexiones',
        cuerpo: v.ajustesDirectorioValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Ajustes', esquema: e.AjustesDirectorio },
        handler: async (ctx, { cuerpo }) => {
            await new CambiarAjustesDirectorio().execute(cuerpo, ctx.contextoAccion())
            return verAjustesDirectorio()
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/directorio/conexiones',
        operacion: 'directorioConexiones',
        resumen: 'Servidores conectados al directorio (el propio primero); nunca credenciales',
        etiqueta: ETIQUETA,
        permiso: 'directorio.conexiones',
        permisosAlternos: ['directorio.alcance'],
        respuesta: {
            status: 200,
            descripcion: 'Conexiones',
            esquema: {
                type: 'object',
                required: ['data'],
                properties: { data: lista(e.ConexionDirectorio) },
            },
        },
        handler: () => listarConexiones(),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/directorio/avisos',
        operacion: 'directorioAvisos',
        resumen: 'Avisos de la campana: servidores conectados sin acceso o con versión incompatible',
        descripcion:
            'Uno por servidor y por cambio de estado (id estable mientras dure); desaparece cuando el servidor ' +
            'vuelve a responder. Sin consultar a ningún dueño y sin auditoría (es una lectura). Vacío con el ' +
            'directorio apagado.',
        etiqueta: ETIQUETA,
        permiso: 'directorio.conexiones',
        respuesta: {
            status: 200,
            descripcion: 'Avisos abiertos, el más reciente primero',
            esquema: {
                type: 'object',
                required: ['data'],
                properties: { data: lista(e.AvisoDirectorio) },
            },
        },
        handler: () => avisosDirectorio(),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/conexiones',
        operacion: 'directorioConectar',
        resumen: 'Conectar un servidor dueño pegando su enlace (canje de servidor a servidor)',
        descripcion:
            '`409 servidor_uid_duplicado` si ese uid ya tiene otra conexión viva; `422` con el código del dueño si el ' +
            'canje falla (`codigo_no_valido`, `directorio_no_expuesto`, `contrato_incompatible`) o ' +
            '`servidor_no_disponible`.',
        etiqueta: ETIQUETA,
        permiso: 'directorio.conexiones',
        cuerpo: v.conectarServidorValidator,
        respuesta: { status: 201, descripcion: 'Conexión creada', esquema: e.ConexionDirectorio },
        handler: (ctx, { cuerpo }) => new ConectarServidorDirectorio().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/conexiones/:id/probar',
        operacion: 'directorioProbar',
        resumen: 'Probar una conexión (versión del dueño); limpia el sin acceso si vuelve a responder',
        etiqueta: ETIQUETA,
        permiso: 'directorio.conexiones',
        respuesta: { status: 200, descripcion: 'Resultado', esquema: e.PruebaConexionDirectorio },
        handler: (ctx, { params }) =>
            new ProbarServidorDirectorio().execute({ id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/conexiones/:id/baja',
        operacion: 'directorioDarBaja',
        resumen: 'Dar de baja una conexión (el dueño revoca la credencial)',
        etiqueta: ETIQUETA,
        permiso: 'directorio.conexiones',
        respuesta: { status: 200, descripcion: 'Conexión dada de baja', esquema: e.ConexionDirectorio },
        handler: (ctx, { params }) =>
            new DarBajaServidorDirectorio().execute({ id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/directorio/alcances/roles/:id',
        operacion: 'directorioAlcanceRolVer',
        resumen: 'Alcance de directorio de un rol',
        etiqueta: ETIQUETA,
        permiso: 'directorio.alcance',
        respuesta: { status: 200, descripcion: 'Alcance', esquema: e.AlcanceDirectorio },
        handler: async (_ctx, { params }) => verAlcanceSujeto('rol', Number(params.id)),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/directorio/alcances/roles/:id',
        operacion: 'directorioAlcanceRolFijar',
        resumen: 'Fijar el alcance de directorio de un rol (servidor, empresa y nivel)',
        etiqueta: ETIQUETA,
        permiso: 'directorio.alcance',
        cuerpo: v.alcanceDirectorioValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Alcance', esquema: e.AlcanceDirectorio },
        handler: (ctx, { cuerpo, params }) =>
            new FijarAlcanceDirectorio().execute(
                { ...cuerpo, sujeto_tipo: 'rol', sujeto_id: Number(params.id) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/directorio/alcances/usuarios/:id',
        operacion: 'directorioAlcanceUsuarioVer',
        resumen: 'Alcance de directorio propio de un usuario (ajusta lo que dan sus roles)',
        etiqueta: ETIQUETA,
        permiso: 'directorio.alcance',
        respuesta: { status: 200, descripcion: 'Alcance', esquema: e.AlcanceDirectorio },
        handler: async (_ctx, { params }) => verAlcanceSujeto('usuario', Number(params.id)),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/directorio/alcances/usuarios/:id',
        operacion: 'directorioAlcanceUsuarioFijar',
        resumen: 'Fijar el alcance de directorio de un usuario (`ninguno` quita un par de sus roles)',
        etiqueta: ETIQUETA,
        permiso: 'directorio.alcance',
        cuerpo: v.alcanceDirectorioValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Alcance', esquema: e.AlcanceDirectorio },
        handler: (ctx, { cuerpo, params }) =>
            new FijarAlcanceDirectorio().execute(
                { ...cuerpo, sujeto_tipo: 'usuario', sujeto_id: Number(params.id) },
                ctx.contextoAccion(),
            ),
    }),

    /* ---------------------------------------------------------- servidor dueño: administración */
    definirRuta({
        metodo: 'put',
        ruta: '/directorio/exposicion',
        operacion: 'directorioExposicion',
        resumen: 'Exponer o dejar de exponer este servidor a otros directorios',
        etiqueta: ETIQUETA,
        permiso: 'directorio.exponer',
        cuerpo: v.cambiarExposicionValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Ajustes', esquema: e.AjustesDirectorio },
        handler: async (ctx, { cuerpo }) => {
            await new CambiarExposicionDirectorio().execute(cuerpo, ctx.contextoAccion())
            return verAjustesDirectorio()
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/exposicion/codigos',
        operacion: 'directorioGenerarCodigo',
        resumen: 'Código de conexión de directorio (un solo uso, 15 min) con empresas, nivel y tope',
        etiqueta: ETIQUETA,
        permiso: 'directorio.exponer',
        cuerpo: v.generarCodigoValidator,
        respuesta: {
            status: 201,
            descripcion: 'Enlace (se muestra una sola vez)',
            esquema: e.CodigoDirectorio,
        },
        handler: (ctx, { cuerpo }) =>
            new GenerarCodigoDirectorio().execute(
                { ...cuerpo, base_url: baseArgos(ctx) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/directorio/exposicion/credenciales',
        operacion: 'directorioCredenciales',
        resumen: 'Credenciales que este servidor dio a otros directorios (sin token ni secreto)',
        etiqueta: ETIQUETA,
        permiso: 'directorio.exponer',
        respuesta: {
            status: 200,
            descripcion: 'Credenciales',
            esquema: {
                type: 'object',
                required: ['data'],
                properties: { data: lista(e.CredencialDirectorio) },
            },
        },
        handler: () => listarCredencialesDirectorio(),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/exposicion/credenciales/:id/revocar',
        operacion: 'directorioRevocarCredencial',
        resumen: 'Revocar la credencial de un directorio (recibe 401 desde entonces)',
        etiqueta: ETIQUETA,
        permiso: 'directorio.exponer',
        respuesta: { status: 204, descripcion: 'Revocada' },
        handler: async (ctx, { params }) => {
            await new RevocarCredencialDirectorio().execute({ id: Number(params.id) }, ctx.contextoAccion())
        },
    }),

    /* ---------------------------------------------------------- servidor dueño: rutas de otro Argos */
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/conexion/canjear',
        operacion: 'directorioCanjear',
        resumen: 'Canje del código de conexión de directorio (de servidor a servidor, sin sesión)',
        descripcion:
            'Lo llama el Argos directorio con el código del enlace. `410 codigo_no_valido`, `403 ' +
            'directorio_no_expuesto`, `422 contrato_incompatible`, `503 uid_por_confirmar`.',
        etiqueta: ETIQUETA,
        seguridad: 'publico',
        permiso: null,
        cuerpo: v.canjearConexionValidator,
        respuesta: {
            status: 201,
            descripcion: 'Credencial y secreto (solo en esta respuesta)',
            esquema: e.CanjeDirectorio,
        },
        handler: async (ctx, { cuerpo }) => {
            await cabecerasDueno(ctx)
            return new CanjearConexionDirectorio().execute(
                { codigo_sha256: hashCodigoDirectorio(cuerpo.codigo), directorio: cuerpo.directorio },
                ctx.contextoAccion('directorio'),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/conexion/revocar',
        operacion: 'directorioRevocarConexion',
        resumen: 'El directorio da de baja su conexión (firmada; repetirla responde 401)',
        etiqueta: ETIQUETA,
        permiso: 'directorio.responder',
        respuesta: { status: 204, descripcion: 'Revocada' },
        handler: async (ctx) => {
            await cabecerasDueno(ctx)
            await new RevocarCredencialDirectorio().execute(
                { peticion: peticionFirmada(ctx) },
                ctx.contextoAccion('directorio'),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/directorio/servidor/version',
        operacion: 'directorioServidorVersion',
        resumen: 'Versión del dueño: servidor_uid, contrato_directorio, versión de Argos y si expone',
        etiqueta: ETIQUETA,
        permiso: 'directorio.responder',
        respuesta: { status: 200, descripcion: 'Versión', esquema: e.VersionDirectorio },
        handler: async (ctx) => {
            await cabecerasDueno(ctx)
            await exigirPeticionDirectorio(peticionFirmada(ctx), db.connection(), { exigirExpuesto: false })
            return versionDueno()
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/servidor/buscar',
        operacion: 'directorioServidorBuscar',
        resumen: 'Búsqueda que pide otro Argos (credencial del directorio y firma v2)',
        descripcion:
            'Filtra por las empresas de la credencial (`403 empresa_no_permitida`). `401 firma_invalida` / ' +
            '`firma_repetida`, `403 directorio_no_expuesto`, `422 contrato_incompatible`, `429 limite_busquedas`, ' +
            '`503 uid_por_confirmar`.',
        etiqueta: ETIQUETA,
        permiso: 'directorio.responder',
        validarEnHandler: true,
        cuerpo: v.buscarDuenoValidator,
        respuesta: { status: 200, descripcion: 'Filas', esquema: e.BusquedaDueno },
        handler: async (ctx, { cuerpo }) => {
            await cabecerasDueno(ctx)
            return new ResponderBusquedaDirectorio().execute(
                { peticion: peticionFirmada(ctx), cuerpo: cuerpo as unknown },
                ctx.contextoAccion('directorio'),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/directorio/servidor/clientes/leer',
        operacion: 'directorioServidorLeer',
        resumen: 'Ficha que pide otro Argos, recortada al nivel máximo de la credencial',
        descripcion:
            '`403 empresa_no_permitida`, `403 nivel_no_permitido`, `404 cliente_no_encontrado`, `404 ' +
            'cliente_fuera_de_empresa` (0.20.1) y los de la firma.',
        etiqueta: ETIQUETA,
        permiso: 'directorio.responder',
        validarEnHandler: true,
        cuerpo: v.leerDuenoValidator,
        respuesta: { status: 200, descripcion: 'Ficha', esquema: e.FichaDueno },
        handler: async (ctx, { cuerpo }) => {
            await cabecerasDueno(ctx)
            return new ResponderLecturaDirectorio().execute(
                { peticion: peticionFirmada(ctx), cuerpo: cuerpo as unknown },
                ctx.contextoAccion('directorio'),
            )
        },
    }),
]

export default directorio
