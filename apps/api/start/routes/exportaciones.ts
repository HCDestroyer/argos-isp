/*
|--------------------------------------------------------------------------
| Exportación portable (A6, fase X de `contratos/respaldos-y-migracion.md` §5.2)
|--------------------------------------------------------------------------
|
| Los datos de la empresa activa en el formato canónico del importador (un CSV por entidad + LEEME +
| manifiesto, en un .zip), sin contraseñas ni secretos. La genera `importacion-worker` (cola
| `importacion`) y queda en el almacenamiento compartido. Solo admin (`exportar.datos`).
*/
import { ipDelCliente } from '#core/auth/limite_login'
import { definirRuta, type Ruta } from '#shared/rutas'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { encolarExportacion } from '#importacion/cola_corridas'
import { abrirArchivo, listarExportaciones, verExportacion } from '#importacion/exportacion/registro'
import { Exportacion, ExportacionesPagina } from '#importacion/exportacion/esquemas'
import {
    listarExportacionesValidator,
    solicitarExportacionValidator,
} from '#importacion/exportacion/validators'
import SolicitarExportacion from '#importacion/actions/solicitar_exportacion'
import DescargarExportacion from '#importacion/actions/descargar_exportacion'

const exportaciones: Ruta[] = [
    definirRuta({
        metodo: 'post',
        ruta: '/exportaciones',
        operacion: 'exportacionesCrear',
        resumen: 'Exportar los datos de la empresa activa en formato portable',
        descripcion:
            'Encola la exportación de la empresa activa (`X-Empresa-Id`) y responde 202 `en_cola`; la genera ' +
            '`importacion-worker` y se sigue con `GET /exportaciones/:id`. El archivo es un .zip con un CSV por ' +
            'entidad en el formato del importador (routers, redes, planes, clientes, servicios, facturas, ' +
            'saldos, pagos y promesas), LEEME.md y manifiesto.json; contraseñas PPPoE, claves de la API de ' +
            'RouterOS y secretos RADIUS salen vacíos y no lleva tokens ni credenciales. Al terminar sale ' +
            '`exportacion.generada`. Una a la vez por empresa: 409 `exportacion_en_curso`. Solo admin.',
        etiqueta: 'sistema',
        permiso: 'exportar.datos',
        cuerpo: solicitarExportacionValidator,
        idempotente: true,
        respuesta: { status: 202, descripcion: 'Exportación en cola', esquema: Exportacion },
        handler: async (ctx, { cuerpo }) => {
            const contexto = ctx.contextoAccion()
            const { id } = await new SolicitarExportacion().execute({ formato: cuerpo.formato }, contexto)
            await encolarExportacion(id)
            return verExportacion(id, exigirEmpresaActivaDelContexto(contexto))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/exportaciones',
        operacion: 'exportacionesListar',
        resumen: 'Exportaciones de la empresa activa',
        descripcion: 'De la más nueva a la más vieja, con su estado, tamaño, filas por archivo y totales.',
        etiqueta: 'sistema',
        permiso: 'exportar.datos',
        query: listarExportacionesValidator,
        respuesta: { status: 200, descripcion: 'Página de exportaciones', esquema: ExportacionesPagina },
        handler: async (ctx, { query }) =>
            listarExportaciones(exigirEmpresaActivaDelContexto(ctx.contextoAccion()), query),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/exportaciones/:id',
        operacion: 'exportacionesVer',
        resumen: 'Una exportación (para seguir una pedida)',
        descripcion: '404 si es de otra empresa.',
        etiqueta: 'sistema',
        permiso: 'exportar.datos',
        respuesta: { status: 200, descripcion: 'Exportación', esquema: Exportacion },
        handler: async (ctx, { params }) =>
            verExportacion(Number(params.id), exigirEmpresaActivaDelContexto(ctx.contextoAccion())),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/exportaciones/:id/descarga',
        operacion: 'exportacionesDescargar',
        resumen: 'Descargar el .zip de una exportación lista',
        descripcion:
            'En flujo desde el almacenamiento compartido, con `Content-Length` y `X-Sha256`. Cada descarga queda ' +
            'en la bitácora (`exportaciones.descargar`: quién, IP y navegador). 404 si es de otra empresa o el ' +
            'archivo ya no está; 409 `exportacion_no_disponible` si no está lista (en cola, generándose, fallida ' +
            'o expirada).',
        etiqueta: 'sistema',
        permiso: 'exportar.datos',
        respuesta: { status: 200, descripcion: 'Archivo .zip', contenido: 'application/zip' },
        handler: async (ctx, { params }) => {
            const fila = await new DescargarExportacion().execute(
                {
                    exportacion_id: Number(params.id),
                    ip: ipDelCliente(ctx),
                    user_agent: ctx.request.header('user-agent')?.slice(0, 300) ?? null,
                },
                ctx.contextoAccion(),
            )
            const { flujo, tamano } = await abrirArchivo(fila.ruta!)
            const nombre = (fila.archivo ?? `exportacion-${fila.id}.zip`).replace(/[^A-Za-z0-9._-]/g, '_')
            ctx.response.header('Content-Type', 'application/zip')
            ctx.response.header('Content-Disposition', `attachment; filename="${nombre}"`)
            ctx.response.header('Content-Length', String(tamano))
            ctx.response.header('Cache-Control', 'private, no-store')
            ctx.response.header('X-Content-Type-Options', 'nosniff')
            if (fila.sha256) ctx.response.header('X-Sha256', fila.sha256)
            ctx.response.stream(flujo)
        },
    }),
]

export default exportaciones
