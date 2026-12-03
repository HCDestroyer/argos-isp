/*
|--------------------------------------------------------------------------
| Conexiones para importar desde otro sistema (A6, `contratos/importar-otros.md` §6)
|--------------------------------------------------------------------------
|
| La URL y la clave de API de WispHub de la empresa activa, cifrada; el comando `importar` la usa.
|
*/
import { definirRuta, type Ruta } from '#shared/rutas'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { listarConexiones, SISTEMAS_CONEXION } from '#importacion/conexiones'
import { guardarConexionValidator } from '#importacion/validators_conexiones'
import {
    ConexionOrigen,
    PaginaConexionesOrigen,
    PruebaConexionOrigen,
} from '#importacion/esquemas_conexiones'
import GuardarConexion from '#importacion/actions/guardar_conexion'
import ProbarConexion from '#importacion/actions/probar_conexion'

const sistema = { type: 'string', enum: [...SISTEMAS_CONEXION] } as const

const rutas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/importacion/conexiones',
        operacion: 'importacionListarConexiones',
        resumen: 'Conexiones de la empresa activa a la API de otro sistema para importar',
        etiqueta: 'importacion',
        permiso: 'importacion.ver_conexiones',
        descripcion: 'Sin la clave de API (solo tiene_clave). Una por sistema (hoy wisphub).',
        respuesta: { status: 200, descripcion: 'Conexiones', esquema: PaginaConexionesOrigen },
        handler: async (ctx) => ({
            data: await listarConexiones(exigirEmpresaActivaDelContexto(ctx.contextoAccion())),
            nextCursor: null,
        }),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/importacion/conexiones/:sistema',
        operacion: 'importacionGuardarConexion',
        resumen: 'Crear o editar la conexión de la empresa activa a la API de otro sistema',
        etiqueta: 'importacion',
        permiso: 'importacion.guardar_conexion',
        parametros: { sistema },
        cuerpo: guardarConexionValidator,
        versionada: true,
        descripcion:
            'La clave de API se guarda cifrada y nunca vuelve; omitida al editar, se conserva. Al editar, version es obligatoria (409 conflicto_version). Cambiar URL o clave borra la última prueba. 422 url (https obligatorio), api_key. ' +
            'Ayuda para el panel (WispHub): cree en WispHub un usuario de personal solo para ArgosIsp con los permisos «Lista de Clientes», «Lista de Facturas», «Formas de Pagos Facturas», «Planes de Internet» y «Agregar Registros» (WispHub lo exige para el detalle de los planes) y genere con él la clave («Generar Mi APIKey»). Una sola clave por empresa; WispHub la muestra una vez. ArgosIsp solo lee.',
        respuesta: { status: 200, descripcion: 'Conexión guardada', esquema: ConexionOrigen },
        handler: async (ctx, { params, cuerpo }) =>
            new GuardarConexion().execute(
                {
                    sistema: String(params.sistema) as (typeof SISTEMAS_CONEXION)[number],
                    url: cuerpo.url,
                    api_key: cuerpo.api_key,
                    version: cuerpo.version,
                },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/importacion/conexiones/:sistema/probar',
        operacion: 'importacionProbarConexion',
        resumen: 'Probar la conexión guardada con la API de otro sistema',
        etiqueta: 'importacion',
        permiso: 'importacion.probar_conexion',
        parametros: { sistema },
        descripcion:
            'Pide una página de un elemento de /clientes/ con la clave guardada (solo lectura). Un fallo del origen vuelve 200 con ok: false, codigo y error, y queda en la conexión. 404 sin conexión guardada.',
        respuesta: { status: 200, descripcion: 'Resultado de la prueba', esquema: PruebaConexionOrigen },
        handler: async (ctx, { params }) =>
            new ProbarConexion().execute(
                { sistema: String(params.sistema) as (typeof SISTEMAS_CONEXION)[number] },
                ctx.contextoAccion(),
            ),
    }),
]

export default rutas
