/*
|--------------------------------------------------------------------------
| Búsqueda avanzada de clientes (A1; diseño aprobado por el PM el 16 dic 2026)
|--------------------------------------------------------------------------
| Contar sin traer filas, exportar con los mismos filtros y búsquedas guardadas. `GET /clientes`
| sigue en `core.ts` y usa las mismas piezas de aquí (permisos y empresas de la búsqueda).
*/
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { definirRuta, type Ruta } from '#shared/rutas'
import { empresasDeLaLista } from '#shared/empresa_activa'
import { lista } from '#shared/openapi/esquemas'
import { Problema, Prohibido, ValidacionFallida } from '#shared/errores'
import { alcanceDePermiso, permisosDeUsuario } from '#core/acl'
import { alcancesDelToken } from '#middleware/autorizar_middleware'
import { esTokenIris } from '#integraciones/iris/atencion'
import { FORMATO_TELEFONO, normalizarTelefono } from '#core/telefonos'
import { contarClientes, type FiltrosClientes } from '#core/consultas/clientes'
import type { PermisosBusqueda } from '#core/consultas/busqueda_clientes'
import {
    PERMISO_LISTA,
    listarBusquedasGuardadas,
    type ListaBusqueda,
} from '#core/consultas/busquedas_guardadas'
import ExportarClientes from '#core/actions/exportar_clientes'
import GuardarBusqueda from '#core/actions/guardar_busqueda'
import RenombrarBusqueda from '#core/actions/renombrar_busqueda'
import CambiarCriteriosBusqueda from '#core/actions/cambiar_criterios_busqueda'
import CompartirBusqueda from '#core/actions/compartir_busqueda'
import EliminarBusqueda from '#core/actions/eliminar_busqueda'
import { BusquedaGuardada, ConteoClientes } from '#core/esquemas'
import * as v from '#core/validators'

/**
 * Permisos de quien busca para lo que no es del cliente: facturas y recibos por número, saldo y
 * deuda, «paga con». `undefined` con el token de Iris: la lista queda como en el contrato 0.8.1.
 */
export async function permisosBusqueda(ctx: HttpContext): Promise<PermisosBusqueda | undefined> {
    if (esTokenIris(ctx)) return undefined
    const usuario = ctx.auth.getUserOrFail()
    const token = alcancesDelToken(ctx)
    const [facturas, pagos, cuenta] = await Promise.all([
        alcanceDePermiso(usuario.id, 'facturas.ver', token),
        alcanceDePermiso(usuario.id, 'pagos.ver', token),
        alcanceDePermiso(usuario.id, 'clientes.estado_cuenta', token),
    ])
    return { facturas, pagos, estadoCuenta: cuenta !== null }
}

/**
 * Empresas de la búsqueda: las de la lista (empresa activa o `empresas=todas`) y, con `empresa_id`,
 * solo esas (403 `empresa_no_permitida` si pide una que no puede ver).
 */
export function empresasDeBusqueda(
    ctx: HttpContext,
    query: { empresas?: 'todas'; empresa_id?: number[] },
): number[] | null {
    const base = empresasDeLaLista(ctx.empresa, query.empresas)
    if (!query.empresa_id?.length) return base
    const pedidas = [...new Set(query.empresa_id)]
    if (base !== null && pedidas.some((id) => !base.includes(id))) {
        throw new Problema(
            403,
            'empresa_no_permitida',
            'Empresa no permitida',
            'Pediste una empresa fuera de las que puedes ver en esta lista',
        )
    }
    return pedidas
}

/** Filtros de la consulta listos para `buscarClientes`: sin empresas y con el teléfono normalizado. */
export function filtrosDeConsulta<Q extends FiltrosClientes & { empresas?: 'todas'; empresa_id?: number[] }>(
    query: Q,
): FiltrosClientes {
    const filtros: FiltrosClientes & { empresas?: 'todas'; empresa_id?: number[] } = { ...query }
    delete filtros.empresas
    delete filtros.empresa_id
    const telefono = filtros.telefono
    if (telefono === undefined) return filtros
    const normalizado = normalizarTelefono(telefono)
    if (normalizado === null) {
        throw new ValidacionFallida([
            { field: 'telefono', message: `Teléfono inválido: ${FORMATO_TELEFONO}`, rule: 'telefono' },
        ])
    }
    return { ...filtros, telefono: normalizado }
}

/** Exige ver la lista de la búsqueda guardada (`clientes.ver` para `clientes`). */
async function exigirVerLista(ctx: HttpContext, listaPedida: ListaBusqueda): Promise<Set<string>> {
    const permisos = new Set(await permisosDeUsuario(ctx.auth.getUserOrFail().id, alcancesDelToken(ctx)))
    if (!permisos.has(PERMISO_LISTA[listaPedida])) {
        throw new Prohibido(`Se requiere el permiso ${PERMISO_LISTA[listaPedida]}`)
    }
    return permisos
}

/** Exige ver la lista de una búsqueda guardada existente (si no existe, la acción responde 404). */
async function exigirVerListaDeBusqueda(ctx: HttpContext, id: number) {
    const fila = (await db.from('core.busquedas_guardadas').where('id', id).select('lista').first()) as {
        lista: ListaBusqueda
    } | null
    if (fila) await exigirVerLista(ctx, fila.lista)
}

const DESCRIPCION_FILTROS =
    'Mismos filtros que `GET /clientes` (empresa activa y alcance del usuario incluidos). Saldo y días de ' +
    'deuda piden `clientes.estado_cuenta`; «paga con», `pagos.ver` (403 sin ellos).'

const busquedaClientes: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/clientes/contar',
        operacion: 'clientesContar',
        resumen: 'Contar clientes sin traer filas («Ver 37 clientes»)',
        descripcion: DESCRIPCION_FILTROS,
        etiqueta: 'clientes',
        permiso: 'clientes.ver',
        query: v.contarClientesValidator,
        respuesta: { status: 200, descripcion: 'Total', esquema: ConteoClientes },
        handler: async (ctx, { query }) =>
            contarClientes(filtrosDeConsulta(query), ctx.alcance, empresasDeBusqueda(ctx, query), {
                sinDocumento: esTokenIris(ctx),
                permisos: await permisosBusqueda(ctx),
            }),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/clientes/exportar',
        operacion: 'clientesExportar',
        resumen: 'Exportar la lista de clientes (XLSX o CSV)',
        descripcion:
            DESCRIPCION_FILTROS +
            ' Columnas a elegir (nunca contraseñas PPPoE ni la identidad registrada); NIT/CUI solo si se pide. ' +
            'Queda en la bitácora con los criterios y el número de filas. Hasta 20,000 filas al momento; más: 422 ' +
            '`exportacion_muy_grande` (afinar los criterios).',
        etiqueta: 'clientes',
        permiso: 'clientes.exportar',
        query: v.exportarClientesValidator,
        respuesta: { status: 200, descripcion: 'Archivo', contenido: 'application/octet-stream' },
        handler: async (ctx, { query }) => {
            const permisos = await permisosBusqueda(ctx)
            const { formato, columnas, ...resto } = query
            const archivo = await new ExportarClientes().execute(
                {
                    filtros: filtrosDeConsulta(resto),
                    formato: formato ?? 'xlsx',
                    columnas: columnas ?? [...v.COLUMNAS_EXPORTAR_POR_DEFECTO],
                    empresas: empresasDeBusqueda(ctx, resto),
                    alcance: ctx.alcance,
                    sinDocumento: esTokenIris(ctx),
                    permisos: permisos ?? { facturas: null, pagos: null, estadoCuenta: false },
                },
                ctx.contextoAccion(),
            )
            ctx.response.header('Content-Type', archivo.tipo)
            ctx.response.header('Content-Disposition', `attachment; filename="${archivo.nombre}"`)
            ctx.response.header('Cache-Control', 'private, no-store')
            ctx.response.header('X-Filas', String(archivo.filas))
            ctx.response.send(archivo.archivo)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/busquedas-guardadas',
        operacion: 'busquedasGuardadasListar',
        resumen: 'Búsquedas guardadas: las mías y las compartidas por el equipo',
        descripcion:
            'De la lista pedida (por defecto clientes), en las empresas que puede ver. Primero las propias. ' +
            'Pide el permiso de ver esa lista (`clientes.ver`).',
        etiqueta: 'clientes',
        permiso: null,
        query: v.listarBusquedasGuardadasValidator,
        respuesta: { status: 200, descripcion: 'Búsquedas guardadas', esquema: lista(BusquedaGuardada) },
        handler: async (ctx, { query }) => {
            const listaPedida = query.lista ?? 'clientes'
            await exigirVerLista(ctx, listaPedida)
            return listarBusquedasGuardadas(
                ctx.auth.getUserOrFail().id,
                listaPedida,
                empresasDeLaLista(ctx.empresa, null),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/busquedas-guardadas',
        operacion: 'busquedasGuardadasCrear',
        resumen: 'Guardar una búsqueda (criterios con nombre)',
        descripcion:
            'Se guardan los criterios, nunca los resultados. Los criterios se validan con el validador de la lista ' +
            '(lo desconocido se descarta; sin cursor ni limit). Pide `busquedas.guardar` y ver la lista; ' +
            '`compartida: true` pide además `busquedas.compartir`. ' +
            '409 `busqueda_repetida` si ya tienes una con ese nombre.',
        etiqueta: 'clientes',
        permiso: 'busquedas.guardar',
        cuerpo: v.crearBusquedaGuardadaValidator,
        idempotente: true,
        respuesta: { status: 201, descripcion: 'Búsqueda guardada', esquema: BusquedaGuardada },
        handler: async (ctx, { cuerpo }) => {
            const permisos = await exigirVerLista(ctx, cuerpo.lista)
            return new GuardarBusqueda().execute(
                {
                    lista: cuerpo.lista,
                    nombre: cuerpo.nombre,
                    criterios: cuerpo.criterios,
                    compartida: cuerpo.compartida ?? false,
                    puedeCompartir: permisos.has('busquedas.compartir'),
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/busquedas-guardadas/:id/renombrar',
        operacion: 'busquedasGuardadasRenombrar',
        resumen: 'Renombrar una búsqueda guardada propia',
        etiqueta: 'clientes',
        permiso: 'busquedas.renombrar',
        cuerpo: v.renombrarBusquedaGuardadaValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Búsqueda guardada', esquema: BusquedaGuardada },
        handler: async (ctx, { cuerpo, params }) => {
            await exigirVerListaDeBusqueda(ctx, Number(params.id))
            return new RenombrarBusqueda().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/busquedas-guardadas/:id/criterios',
        operacion: 'busquedasGuardadasCambiarCriterios',
        resumen: 'Guardar criterios nuevos en una búsqueda guardada propia',
        etiqueta: 'clientes',
        permiso: 'busquedas.cambiar_criterios',
        cuerpo: v.criteriosBusquedaGuardadaValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Búsqueda guardada', esquema: BusquedaGuardada },
        handler: async (ctx, { cuerpo, params }) => {
            await exigirVerListaDeBusqueda(ctx, Number(params.id))
            return new CambiarCriteriosBusqueda().execute(
                { ...cuerpo, id: Number(params.id) },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/busquedas-guardadas/:id/compartir',
        operacion: 'busquedasGuardadasCompartir',
        resumen: 'Compartir (o dejar de compartir) con el equipo una búsqueda guardada propia',
        etiqueta: 'clientes',
        permiso: 'busquedas.compartir',
        cuerpo: v.compartirBusquedaGuardadaValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Búsqueda guardada', esquema: BusquedaGuardada },
        handler: async (ctx, { cuerpo, params }) => {
            await exigirVerListaDeBusqueda(ctx, Number(params.id))
            return new CompartirBusqueda().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'delete',
        ruta: '/busquedas-guardadas/:id',
        operacion: 'busquedasGuardadasEliminar',
        resumen: 'Borrar una búsqueda guardada propia',
        etiqueta: 'clientes',
        permiso: 'busquedas.eliminar',
        query: v.eliminarBusquedaGuardadaValidator,
        versionada: true,
        respuesta: { status: 204, descripcion: 'Búsqueda borrada' },
        handler: async (ctx, { query, params }) => {
            await exigirVerListaDeBusqueda(ctx, Number(params.id))
            await new EliminarBusqueda().execute(
                { id: Number(params.id), version: query.version },
                ctx.contextoAccion(),
            )
        },
    }),
]

export default busquedaClientes
