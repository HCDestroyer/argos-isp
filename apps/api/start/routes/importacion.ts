/*
|--------------------------------------------------------------------------
| Conexiones para importar desde otro sistema (A6, `contratos/importar-otros.md` §6)
|--------------------------------------------------------------------------
|
| La URL y la clave de API de WispHub de la empresa activa, cifrada; el comando `importar` la usa.
| Importar desde el panel (§7): archivos subidos al almacenamiento compartido y corridas en BullMQ.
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
import SubirArchivo from '#importacion/actions/subir_archivo'
import CorrerImportacion from '#importacion/actions/correr_importacion'
import { encolarCorrida } from '#importacion/cola_corridas'
import {
    borrarDelAlmacenamiento,
    guardarEnAlmacenamiento,
    leerArchivo,
    leerArchivoCsv,
    listarCorridas,
    listarSistemas,
    revision,
    tamanoMaximo,
    verCorrida,
    vistaArchivo,
    type ArchivoGuardado,
} from '#importacion/corridas'
import {
    correrImportacionValidator,
    listarCorridasValidator,
    revisarArchivoQueryValidator,
    subirArchivoCuerpoValidator,
    subirArchivoQueryValidator,
} from '#importacion/validators_corridas'
import {
    ArchivoImportacionRevisado,
    CorridaEncolada,
    CorridaImportacionDetalle,
    PaginaCorridasImportacion,
    PaginaSistemasImportacion,
} from '#importacion/esquemas_corridas'
import { zipPlantillas } from '#importacion/origenes/csv'
import { ErrorCsv } from '#importacion/csv'
import { NoEncontrado, Problema, ValidacionFallida } from '#shared/errores'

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
    definirRuta({
        metodo: 'post',
        ruta: '/importacion/archivos',
        operacion: 'importacionSubirArchivo',
        resumen:
            'Subir el volcado SQL, el CSV de saldos a favor o el archivo de una entidad (CSV o Excel) para importar',
        etiqueta: 'importacion',
        permiso: 'importacion.subir_archivo',
        query: subirArchivoQueryValidator,
        cuerpo: subirArchivoCuerpoValidator,
        multipart: {
            archivos: {
                archivo:
                    'El volcado .sql (Mikrowisp, SmartISP), el CSV de saldos a favor (WispHub) o, con tipo=csv, el archivo .csv o .xlsx de la entidad',
            },
        },
        descripcion:
            'Se escribe en el almacenamiento compartido mientras llega (nunca en la base) y sirve para la vista previa y para la importación real. ' +
            'Volcado hasta IMPORTACION_VOLCADO_MAX_MB (2048 por defecto), saldos a favor hasta 5 MB, tipo=csv hasta 50 MB (413 archivo_muy_grande). ' +
            'Saldos a favor: sin las columnas cliente_id (o id_servicio) y saldo_a_favor (o saldo), o sin filas, 422 en archivo. ' +
            'tipo=csv (con entidad; «Otro sistema · Excel o CSV»): .csv (UTF-8 o Windows-1252, coma o punto y coma) o .xlsx (la hoja con el nombre de la entidad o la primera con datos); ' +
            'ilegible, .xls, sin encabezado o sin filas: 422 en archivo. Vuelve con revision: filas, columnas obligatorias que faltan (no impide subirlo; impide la corrida), ' +
            'columnas desconocidas y filas con problemas con el separador decimal de la query. Solo admin.',
        respuesta: { status: 201, descripcion: 'Archivo guardado', esquema: ArchivoImportacionRevisado },
        handler: async (ctx, { query }) => {
            const empresaId = exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            let guardado: (ArchivoGuardado & { nombre: string }) | null = null
            let fallo: unknown = null
            ctx.request.multipart.onFile('archivo', {}, async (parte) => {
                try {
                    const extension =
                        query.tipo === 'volcado'
                            ? 'sql'
                            : query.tipo === 'csv' && /\.xlsx$/i.test(parte.filename ?? '')
                              ? 'xlsx'
                              : 'csv'
                    const g = await guardarEnAlmacenamiento(
                        parte,
                        empresaId,
                        query.tipo,
                        tamanoMaximo(query.tipo),
                        extension,
                    )
                    guardado = { ...g, nombre: parte.filename ?? `${query.tipo}` }
                } catch (error) {
                    fallo = error
                    parte.resume()
                }
                return {}
            })
            await ctx.request.multipart.process({ limit: tamanoMaximo(query.tipo) + 1024 * 1024 })
            if (fallo) throw fallo
            const archivo = guardado as (ArchivoGuardado & { nombre: string }) | null
            if (!archivo) {
                throw new Problema(422, 'validacion', 'Datos inválidos', 'Falta el archivo', [
                    { field: 'archivo', rule: 'required', message: 'Adjunta el archivo en el campo archivo' },
                ])
            }
            try {
                return await new SubirArchivo().execute(
                    { tipo: query.tipo, entidad: query.entidad, decimal: query.decimal, ...archivo },
                    ctx.contextoAccion(),
                )
            } catch (error) {
                await borrarDelAlmacenamiento(archivo.ruta)
                throw error
            }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/importacion/archivos/:id/revision',
        operacion: 'importacionRevisarArchivo',
        resumen: 'Revisar otra vez el archivo de una entidad con otro separador decimal',
        etiqueta: 'importacion',
        permiso: 'importacion.subir_archivo',
        query: revisarArchivoQueryValidator,
        descripcion:
            'Lo mismo que devuelve la subida en revision, con el decimal pedido (p. ej. al marcar facturas.csv con coma). Solo lee. ' +
            '404 si no es un archivo tipo csv de la empresa activa. Solo admin.',
        respuesta: { status: 200, descripcion: 'Archivo y revisión', esquema: ArchivoImportacionRevisado },
        handler: async (ctx, { params, query }) => {
            const empresaId = exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            const fila = await leerArchivo(Number(params.id))
            if (!fila || Number(fila.empresa_id) !== empresaId || fila.tipo !== 'csv' || !fila.entidad) {
                throw new NoEncontrado(`El archivo ${params.id} no existe`)
            }
            const decimal = query.decimal ?? 'punto'
            let leido
            try {
                leido = await leerArchivoCsv(
                    { ruta: fila.ruta, nombre: fila.nombre, entidad: fila.entidad },
                    decimal,
                )
            } catch (error) {
                if (!(error instanceof ErrorCsv)) throw error
                throw new ValidacionFallida([{ field: 'archivo', rule: 'csv', message: error.message }])
            }
            return { ...vistaArchivo(fila), revision: revision(fila.entidad, leido, decimal) }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/importacion/plantillas',
        operacion: 'importacionPlantillas',
        resumen: 'Plantillas para importar desde otro sistema por Excel o CSV (.zip)',
        etiqueta: 'importacion',
        permiso: 'importacion.subir_archivo',
        descripcion:
            'Un .zip con un CSV por entidad (routers, redes, planes, clientes, servicios, facturas, saldos, pagos y promesas), cada uno con su encabezado y una fila de ejemplo, ' +
            'y LEEME.md con cada columna (lo mismo que pnpm importar:plantillas, generado de la definición que valida). Solo admin.',
        respuesta: { status: 200, descripcion: 'Plantillas', contenido: 'application/zip' },
        handler: async (ctx) => {
            ctx.response.header('Content-Type', 'application/zip')
            ctx.response.header('Content-Disposition', 'attachment; filename="plantillas-importacion.zip"')
            ctx.response.header('Cache-Control', 'private, no-store')
            ctx.response.send(zipPlantillas())
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/importacion/sistemas',
        operacion: 'importacionListarSistemas',
        resumen: 'Sistemas de origen ya usados en la empresa activa (aviso «Ya importaste de…»)',
        etiqueta: 'importacion',
        permiso: 'importacion.ver_corridas',
        descripcion:
            'Los de las corridas del panel (con la última importación real y la última vista previa terminadas) y los que ya dejaron filas en el archivo del origen ' +
            '(también por consola), por orden alfabético. Una sola página (nextCursor siempre null). Solo admin.',
        respuesta: { status: 200, descripcion: 'Sistemas', esquema: PaginaSistemasImportacion },
        handler: async (ctx) => ({
            data: await listarSistemas(exigirEmpresaActivaDelContexto(ctx.contextoAccion())),
            nextCursor: null,
        }),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/importacion/corridas',
        operacion: 'importacionCorrer',
        resumen: 'Correr una importación desde otro sistema (vista previa o real)',
        etiqueta: 'importacion',
        permiso: 'importacion.correr',
        cuerpo: correrImportacionValidator,
        idempotente: true,
        descripcion:
            'Queda en_cola y la corre importacion-worker (BullMQ, con lock); se sigue con GET /importacion/corridas/:id (estado, fase, hechos, total). ' +
            'Mikrowisp y SmartISP piden volcado_id; WispHub la conexión guardada (409 wisphub_sin_conexion) y admite desde, inferir_redes y saldos_a_favor_id. ' +
            'csv pide sistema (clave de idempotencia) y archivos { entidad: archivo_id } (subidos con tipo=csv), y admite sistema_nombre y decimal { general, archivos: { "facturas.csv": "coma" } }; ' +
            'si falta routers, planes, clientes o servicios, o una columna obligatoria, 422 importacion_incompleta (errors[] en archivos.<entidad>) y no se guarda nada. Las filas con problemas no entran y el resto sí (resultado.problemas_formato). ' +
            'Una sola corrida activa por empresa (409 importacion_en_curso). Una real con routers que dejarían servicios sin clave PPPoE termina fallida ' +
            '(claves_pendientes, nada se guarda) salvo aceptar_claves_nuevas. Nunca cambia el modo del router. Solo admin.',
        respuesta: { status: 202, descripcion: 'Corrida en cola', esquema: CorridaEncolada },
        handler: async (ctx, { cuerpo }) => {
            const r = await new CorrerImportacion().execute(cuerpo, ctx.contextoAccion())
            await encolarCorrida(r.id)
            return r
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/importacion/corridas',
        operacion: 'importacionListarCorridas',
        resumen: 'Importaciones corridas desde el panel en la empresa activa (filtro opcional por sistema)',
        etiqueta: 'importacion',
        permiso: 'importacion.ver_corridas',
        query: listarCorridasValidator,
        descripcion:
            'La más nueva primero, con su avance y lo que pinta el panel del reporte (sin el reporte completo).',
        respuesta: { status: 200, descripcion: 'Página de corridas', esquema: PaginaCorridasImportacion },
        handler: async (ctx, { query }) =>
            listarCorridas(exigirEmpresaActivaDelContexto(ctx.contextoAccion()), query),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/importacion/corridas/:id',
        operacion: 'importacionVerCorrida',
        resumen: 'Una importación: estado, fase en curso con hechos y total, resultado y reporte',
        etiqueta: 'importacion',
        permiso: 'importacion.ver_corridas',
        descripcion:
            'Para la isla del panel: fase, hechos y total de la fase en curso (total null = barra indeterminada). resultado trae claves_routers, ' +
            'claves_nuevas, mismo_documento (mismo DPI o NIT) y errores_csv; reporte, el JSON completo. 404 si es de otra empresa.',
        respuesta: { status: 200, descripcion: 'Corrida', esquema: CorridaImportacionDetalle },
        handler: async (ctx, { params }) =>
            verCorrida(Number(params.id), exigirEmpresaActivaDelContexto(ctx.contextoAccion())),
    }),
]

export default rutas
