/*
|--------------------------------------------------------------------------
| Respaldos desde el panel (A6, fase E de `contratos/respaldos-y-migracion.md`)
|--------------------------------------------------------------------------
|
| La API no tiene pg_dump ni ve la carpeta de respaldos: el trabajo lo hace el servicio `backup` y la API
| se lo pide a su agente (`infra/backups/agente.mjs`) por BACKUP_AGENTE_URL con BACKUP_AGENTE_TOKEN.
| Runbook: docs/runbooks/respaldos.md.
*/
import { Readable } from 'node:stream'
import type { ReadableStream as ReadableStreamWeb } from 'node:stream/web'
import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { definirRuta, type Ruta } from '#shared/rutas'
import { contextoSistema } from '#shared/contexto'
import { NoEncontrado } from '#shared/errores'
import { ipDelCliente } from '#core/auth/limite_login'
import { Respaldo, RespaldosPagina } from '#operacion/respaldos/esquemas'
import {
    borrarRespaldoValidator,
    listarRespaldosValidator,
    parteRespaldoValidator,
} from '#operacion/respaldos/validators'
import { listarRespaldos, verRespaldo } from '#operacion/respaldos/registro'
import { agenteConfigurado, horaGuatemala } from '#operacion/respaldos/agente'
import SincronizarRespaldos, { type SalidaSincronizar } from '#operacion/actions/sincronizar_respaldos'
import SolicitarRespaldo from '#operacion/actions/solicitar_respaldo'
import DescargarRespaldo from '#operacion/actions/descargar_respaldo'
import BorrarRespaldo from '#operacion/actions/borrar_respaldo'

/** Sincroniza con el agente sin romper la petición: lo que falle queda en `servicio.error`. */
async function sincronizar(ctx: HttpContext, despachar: boolean): Promise<SalidaSincronizar | null> {
    if (!agenteConfigurado()) return null
    try {
        return await new SincronizarRespaldos().execute(
            { despachar },
            contextoSistema('worker', ctx.contextoAccion().requestId),
        )
    } catch (error) {
        logger.warn({ err: error }, 'No se pudieron sincronizar los respaldos')
        return null
    }
}

function servicio(s: SalidaSincronizar | null) {
    const configurado = agenteConfigurado() !== null
    return {
        configurado,
        disponible: s?.disponible ?? false,
        error: !configurado
            ? 'Falta BACKUP_AGENTE_URL o BACKUP_AGENTE_TOKEN en la API'
            : s?.omitido
              ? null
              : (s?.error ?? (s ? null : 'No se pudo sincronizar con el servicio de respaldos')),
        cifrado: s?.salud?.cifrado ?? null,
        remoto: s?.salud?.remoto ?? null,
        // INF-7: con destino remoto y sin clave age no sale nada del servidor
        remoto_sin_cifrar: s?.salud ? s.salud.remoto && !s.salud.cifrado : null,
        retencion_dias: s?.salud?.retencion_dias ?? null,
        hora_diaria: horaGuatemala(s?.salud?.hora_diaria_utc),
        en_curso: s?.salud ? s.salud.en_curso !== null : null,
    }
}

const respaldos: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/respaldos',
        operacion: 'respaldosListar',
        resumen: 'Respaldos de la base: fecha, tamaño, cifrado, verificación y dónde están',
        descripcion:
            'Antes de leer se sincroniza con el servicio de respaldos (lo mismo que ve `respaldar.sh`); si no ' +
            'responde, `servicio.disponible` es false con su `error` y la lista es la última conocida. Sin ' +
            'filtro muestra solicitado, en_curso, listo y fallido, del más nuevo al más viejo.',
        etiqueta: 'sistema',
        permiso: 'respaldos.ver',
        query: listarRespaldosValidator,
        respuesta: { status: 200, descripcion: 'Página de respaldos', esquema: RespaldosPagina },
        handler: async (ctx, { query }) => {
            const s = await sincronizar(ctx, true)
            return { ...(await listarRespaldos(query)), servicio: servicio(s) }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/respaldos',
        operacion: 'respaldosCrear',
        resumen: 'Respaldar ahora (lo hace el servicio de respaldos)',
        descripcion:
            'Encola un respaldo manual y lo despacha al servicio `backup`; responde 202 con su estado ' +
            '(`en_curso`, o `solicitado` con `aviso` si el respaldo diario está corriendo: empieza al terminar). ' +
            'Al terminar sale `respaldo.creado` o `respaldo.fallido` y aparece en la lista. 409 ' +
            '`respaldo_en_curso` si ya hay uno manual pedido o corriendo; 503 `respaldos_no_configurado` o ' +
            '`respaldos_servicio_no_responde` (no queda nada pedido).',
        etiqueta: 'sistema',
        permiso: 'respaldos.crear',
        idempotente: true,
        respuesta: { status: 202, descripcion: 'Respaldo pedido', esquema: Respaldo },
        handler: async (ctx) => {
            const { id } = await new SolicitarRespaldo().execute({}, ctx.contextoAccion())
            await sincronizar(ctx, true)
            return verRespaldo(id)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/respaldos/:id',
        operacion: 'respaldosVer',
        resumen: 'Un respaldo (para seguir uno pedido)',
        descripcion:
            'Lee el registro sin preguntar al servicio; el estado lo actualiza el cron cada minuto o la lista.',
        etiqueta: 'sistema',
        permiso: 'respaldos.ver',
        respuesta: { status: 200, descripcion: 'Respaldo', esquema: Respaldo },
        handler: (_ctx, { params }) => verRespaldo(Number(params.id)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/respaldos/:id/descarga',
        operacion: 'respaldosDescargar',
        resumen: 'Descargar un respaldo cifrado con age',
        descripcion:
            'El archivo en flujo desde el servicio de respaldos (nunca entero en memoria), con `Content-Length`, ' +
            '`Accept-Ranges` y `X-Sha256`; con `Range: bytes=N-` responde 206 (descarga reanudable). Solo ' +
            'respaldos cifrados con age: 409 `respaldo_sin_cifrar`, o `respaldo_sin_destinatarios` si el servicio ' +
            'no tiene BACKUP_AGE_RECIPIENTS. Cada petición queda en la bitácora con quién, IP y navegador; ' +
            '`respaldo.descargado` cuando empieza desde el byte 0. Sin `AAA_PPP_KEY` el respaldo no sirve para ' +
            'leer contraseñas (no lleva el .env).',
        etiqueta: 'sistema',
        permiso: 'respaldos.descargar',
        query: parteRespaldoValidator,
        respuesta: { status: 200, descripcion: 'Archivo .age', contenido: 'application/octet-stream' },
        handler: async (ctx, { params, query }) => {
            const salida = await new DescargarRespaldo().execute(
                {
                    respaldo_id: Number(params.id),
                    parte: query.parte ?? 'dump',
                    ip: ipDelCliente(ctx),
                    user_agent: ctx.request.header('user-agent')?.slice(0, 300) ?? null,
                    rango: ctx.request.header('range') ?? null,
                },
                ctx.contextoAccion(),
            )
            const { respuesta } = salida
            if (!respuesta.body) throw new NoEncontrado('El servicio de respaldos no envió el archivo')
            const nombre = salida.archivo.replace(/[^A-Za-z0-9._-]/g, '_')
            ctx.response.header('Content-Type', 'application/octet-stream')
            ctx.response.header('Content-Disposition', `attachment; filename="${nombre}"`)
            ctx.response.header('Cache-Control', 'private, no-store')
            ctx.response.header('X-Content-Type-Options', 'nosniff')
            ctx.response.header('Accept-Ranges', 'bytes')
            for (const cabecera of ['content-length', 'content-range']) {
                const valor = respuesta.headers.get(cabecera)
                if (valor) ctx.response.header(cabecera, valor)
            }
            if (salida.sha256) ctx.response.header('X-Sha256', salida.sha256)
            ctx.response.status(respuesta.status)
            ctx.response.stream(Readable.fromWeb(respuesta.body as unknown as ReadableStreamWeb<Uint8Array>))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/respaldos/:id/sha256',
        operacion: 'respaldosSha256',
        resumen: 'Suma SHA-256 de un respaldo (formato de sha256sum)',
        descripcion:
            '`<sha256>  <archivo>` como el `.sha256` del servicio: `sha256sum -c` verifica la descarga. 404 si no ' +
            'está listo o no tiene esa parte.',
        etiqueta: 'sistema',
        permiso: 'respaldos.ver',
        query: parteRespaldoValidator,
        respuesta: { status: 200, descripcion: 'Suma', contenido: 'text/plain' },
        handler: async (ctx, { params, query }) => {
            const r = await verRespaldo(Number(params.id))
            const parte = query.parte ?? 'dump'
            const archivo = parte === 'dump' ? r.archivo : (r.comprobantes?.archivo ?? null)
            const sha = parte === 'dump' ? r.sha256 : (r.comprobantes?.sha256 ?? null)
            if (r.estado !== 'listo' || !archivo || !sha) {
                throw new NoEncontrado('El respaldo no tiene esa suma')
            }
            ctx.response.header('Content-Type', 'text/plain; charset=utf-8')
            ctx.response.header('Content-Disposition', `attachment; filename="${archivo}.sha256"`)
            return `${sha}  ${archivo}\n`
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/respaldos/:id/borrar',
        operacion: 'respaldosBorrar',
        resumen: 'Borrar un respaldo manual',
        descripcion:
            'Solo manuales y listos (409 `respaldo_automatico` o `respaldo_no_disponible`): los automáticos los ' +
            'borra la retención. `confirmacion` debe ser la `clave` del respaldo (422 si no) y `motivo` (5 a 500 ' +
            'caracteres) queda en la auditoría y en el evento. Borra el archivo ' +
            'local y la copia remota; si la remota falla, queda en `aviso`. Emite `respaldo.borrado`.',
        etiqueta: 'sistema',
        permiso: 'respaldos.borrar',
        cuerpo: borrarRespaldoValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Respaldo borrado', esquema: Respaldo },
        handler: async (ctx, { params, cuerpo }) => {
            const { id } = await new BorrarRespaldo().execute(
                { respaldo_id: Number(params.id), confirmacion: cuerpo.confirmacion, motivo: cuerpo.motivo },
                ctx.contextoAccion(),
            )
            return verRespaldo(id)
        },
    }),
]

export default respaldos
