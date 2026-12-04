/*
|--------------------------------------------------------------------------
| Puntos de acceso (A1): puertos PON y antenas, rango, mover de router
|--------------------------------------------------------------------------
|
| `.claude/integration/contratos/antenas.md` §4 y §8. Se suman a las de `network.ts`. Los puertos PON
| se siguen creando y editando en `red_acceso.ts` (`/olts/:id/puertos-pon`, `/puertos-pon/:id`).
*/
import { definirRuta, type Ruta } from '#shared/rutas'
import { lista, pagina } from '#shared/openapi/esquemas'
import { exigirAlcance } from '#core/acl'
import { NoEncontrado, Prohibido } from '#shared/errores'
import { esTokenIris } from '#integraciones/iris/atencion'
import { empresasDeLaLista } from '#shared/empresa_activa'
import * as v from '#network/red_acceso/validators'
import {
    ClavePuntoAcceso,
    DestinosPuntoAcceso,
    MovimientoPuntoAcceso,
    MovimientoPuntoAccesoResumen,
    PuntoAcceso,
    TramoRouterPunto,
} from '#network/red_acceso/esquemas'
import { listarPuntosAcceso, verPuntoAcceso, type PuntoAccesoVista } from '#network/red_acceso/puntos_acceso'
import {
    destinosPunto,
    historialRoutersPunto,
    listarMovimientosPunto,
    verMovimiento,
} from '#network/red_acceso/movimientos'
import { exigirVisible } from '#network/red_acceso/reglas'
import CrearAntena from '#network/actions/crear_antena'
import EditarAntena from '#network/actions/editar_antena'
import DesactivarAntena from '#network/actions/desactivar_antena'
import ActivarAntena from '#network/actions/activar_antena'
import EliminarAntena from '#network/actions/eliminar_antena'
import MoverRouterPuntoAcceso from '#network/actions/mover_router_punto_acceso'
import FijarClavePuntoAcceso from '#network/actions/fijar_clave_punto_acceso'
import VerClavePuntoAcceso from '#network/actions/ver_clave_punto_acceso'
import ReintentarMovimientoPuntoAcceso from '#network/actions/reintentar_movimiento_punto_acceso'
import type { ContextoAccion } from '#shared/contexto'
import type { Alcance } from '#core/acl'

const ETIQUETA = 'red_acceso'

/** Lee un punto visible para el actor (empresa y alcance por router); con `tipo`, 404 si es de otro tipo. */
async function puntoVisible(
    ctx: { contextoAccion(): ContextoAccion; alcance?: Alcance },
    id: number,
    tipo?: 'pon' | 'antena',
): Promise<PuntoAccesoVista> {
    const punto = await verPuntoAcceso(id)
    if (tipo && punto.tipo !== tipo) throw new NoEncontrado(`La antena ${id} no existe`)
    exigirVisible(ctx.contextoAccion(), punto.empresa_id)
    if (punto.router_id !== null) exigirAlcance(ctx.alcance, { router: [punto.router_id] })
    return punto
}

const puntosAcceso: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/puntos-acceso',
        operacion: 'puntosAccesoListar',
        resumen: 'Listar puntos de acceso: puertos PON y antenas, con su rango y su ocupación',
        etiqueta: ETIQUETA,
        permiso: 'red_acceso.ver',
        query: v.listarPuntosAccesoValidator,
        respuesta: { status: 200, descripcion: 'Página de puntos de acceso', esquema: pagina(PuntoAcceso) },
        handler: (ctx, { query }) =>
            listarPuntosAcceso(query, empresasDeLaLista(ctx.empresa, query.empresas), ctx.alcance),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/puntos-acceso/:id',
        operacion: 'puntosAccesoVer',
        resumen: 'Ver un punto de acceso (puerto PON o antena)',
        etiqueta: ETIQUETA,
        permiso: 'red_acceso.ver',
        respuesta: { status: 200, descripcion: 'Punto de acceso', esquema: PuntoAcceso },
        handler: (ctx, { params }) => puntoVisible(ctx, Number(params.id)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/puntos-acceso/:id/historial',
        operacion: 'puntosAccesoHistorial',
        resumen: 'Historial de routers del punto de acceso (cada tramo con su movimiento)',
        etiqueta: ETIQUETA,
        permiso: 'red_acceso.ver',
        respuesta: {
            status: 200,
            descripcion: 'Tramos, el más reciente primero',
            esquema: lista(TramoRouterPunto),
        },
        handler: async (ctx, { params }) => {
            const punto = await puntoVisible(ctx, Number(params.id))
            return historialRoutersPunto(punto.id)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/puntos-acceso/:id/movimientos',
        operacion: 'puntosAccesoMovimientos',
        resumen: 'Movimientos del punto de acceso a otro router, el más reciente primero',
        descripcion:
            'Cada movimiento con sus cuentas (movidos, fallidos, pendientes, IP pública pendiente) y los nombres ' +
            'de los routers y de quien lo pidió, sin la lista de servicios: el detalle es ' +
            '`GET /puntos-acceso/movimientos/:id`. Paginado por cursor; `estado` filtra.',
        etiqueta: ETIQUETA,
        permiso: 'red_acceso.ver',
        query: v.listarMovimientosPuntoValidator,
        respuesta: {
            status: 200,
            descripcion: 'Página de movimientos',
            esquema: pagina(MovimientoPuntoAccesoResumen),
        },
        handler: async (ctx, { params, query }) => {
            const punto = await puntoVisible(ctx, Number(params.id))
            return listarMovimientosPunto(punto.id, query)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/puntos-acceso/:id/destinos',
        operacion: 'puntosAccesoDestinos',
        resumen: 'Routers a los que se puede mover el punto, con su contacto y sus IPv4 libres',
        descripcion:
            'Para el selector de «Mover a otro router» («en línea · N IP libres»): routers activos, sin el ' +
            'actual, en el alcance y la empresa del usuario. `necesitan` y `cabe` siguen la misma regla que ' +
            '`mover-router` (422 `rango_insuficiente`), pero solo orientan: la acción vuelve a comprobarlo.',
        etiqueta: ETIQUETA,
        permiso: 'red_acceso.ver',
        query: v.destinosPuntoValidator,
        respuesta: { status: 200, descripcion: 'Destinos', esquema: DestinosPuntoAcceso },
        handler: async (ctx, { params, query }) => {
            const punto = await puntoVisible(ctx, Number(params.id))
            return destinosPunto(punto, ctx.alcance, empresasDeLaLista(ctx.empresa, query.empresas))
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/puntos-acceso/:id/fijar-clave',
        operacion: 'puntosAccesoFijarClave',
        resumen: 'Guardar o borrar la contraseña de gestión de una antena de la torre',
        descripcion:
            'Decisión del PM (4 dic 2026). Se guarda cifrada; la vista solo dice `antena.tiene_clave`. Queda ' +
            'en `audit.cambios` como `***`. 422 `punto_sin_gestion` en un puerto PON; 409 `conflicto_version`. ' +
            'El token de Iris recibe 403. La IP, el puerto y el usuario se editan con `PUT /antenas/:id`.',
        etiqueta: ETIQUETA,
        permiso: 'puntos_acceso.fijar_clave',
        cuerpo: v.fijarClavePuntoValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Punto de acceso', esquema: PuntoAcceso },
        handler: async (ctx, { cuerpo, params }) => {
            if (esTokenIris(ctx)) throw new Prohibido('Iris no guarda claves de las antenas de la torre')
            const punto = await puntoVisible(ctx, Number(params.id))
            return new FijarClavePuntoAcceso().execute({ ...cuerpo, id: punto.id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/puntos-acceso/:id/ver-clave',
        operacion: 'puntosAccesoVerClave',
        resumen: 'Ver la contraseña de gestión de una antena de la torre (cada lectura queda auditada)',
        descripcion:
            'Decisión del PM (4 dic 2026): depende del permiso `puntos_acceso.ver_clave` (de fábrica admin y ' +
            'técnico; se puede dar a otros roles). Cada lectura queda en la auditoría (quién, cuándo, de qué ' +
            'antena), nunca la clave. 422 `punto_sin_gestion` en un puerto PON. El token de Iris recibe 403.',
        etiqueta: ETIQUETA,
        permiso: 'puntos_acceso.ver_clave',
        respuesta: { status: 200, descripcion: 'Datos de gestión con la clave', esquema: ClavePuntoAcceso },
        handler: async (ctx, { params }) => {
            if (esTokenIris(ctx)) throw new Prohibido('Iris no lee claves de las antenas de la torre')
            const punto = await puntoVisible(ctx, Number(params.id))
            return new VerClavePuntoAcceso().execute({ id: punto.id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/puntos-acceso/:id/mover-router',
        operacion: 'puntosAccesoMoverRouter',
        resumen: 'Mover un puerto PON o una antena a otro router con todos sus clientes',
        descripcion:
            'Responde 202 con el movimiento; un job pasa cada servicio al router nuevo (`servicios.editar`, ' +
            'con su diff y `servicio.config_cambiada` con `router` e `ips`). Nada lo limita: el router anterior ' +
            'puede estar caído (`routeros` lo limpia al volver). 422 `rango_insuficiente` con los números si ' +
            'los servicios no caben (no cambia nada); 422 `red_en_uso` con `rango: mover_red` si otra cosa usa ' +
            'el rango; 409 `movimiento_en_curso`. Una IP pública sin lugar en el router nuevo nunca lo detiene.',
        etiqueta: ETIQUETA,
        permiso: 'puntos_acceso.mover_router',
        cuerpo: v.moverRouterPuntoValidator,
        versionada: true,
        idempotente: true,
        respuesta: { status: 202, descripcion: 'Movimiento aceptado', esquema: MovimientoPuntoAcceso },
        handler: async (ctx, { cuerpo, params }) => {
            const punto = await puntoVisible(ctx, Number(params.id))
            exigirAlcance(ctx.alcance, { router: [cuerpo.router_id] })
            const r = await new MoverRouterPuntoAcceso().execute(
                { ...cuerpo, id: punto.id },
                ctx.contextoAccion(),
            )
            return verMovimiento(r.movimiento_id)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/puntos-acceso/movimientos/:id',
        operacion: 'puntosAccesoMovimientoVer',
        resumen: 'Progreso y resumen de un movimiento de punto de acceso (isla dinámica)',
        etiqueta: ETIQUETA,
        permiso: 'red_acceso.ver',
        respuesta: { status: 200, descripcion: 'Movimiento', esquema: MovimientoPuntoAcceso },
        handler: async (ctx, { params }) => {
            const mov = await verMovimiento(Number(params.id))
            await puntoVisible(ctx, mov.punto_acceso_id)
            return mov
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/puntos-acceso/movimientos/:id/reintentar',
        operacion: 'puntosAccesoMovimientoReintentar',
        resumen: 'Reintentar los servicios que fallaron en un movimiento',
        etiqueta: ETIQUETA,
        permiso: 'puntos_acceso.mover_router',
        respuesta: {
            status: 200,
            descripcion: 'Movimiento otra vez en curso',
            esquema: MovimientoPuntoAcceso,
        },
        handler: async (ctx, { params }) => {
            const mov = await verMovimiento(Number(params.id))
            await puntoVisible(ctx, mov.punto_acceso_id)
            return new ReintentarMovimientoPuntoAcceso().execute({ id: mov.id }, ctx.contextoAccion())
        },
    }),

    /*
    | Antenas (alias de los puntos de tipo antena)
    */
    definirRuta({
        metodo: 'get',
        ruta: '/antenas',
        operacion: 'antenasListar',
        resumen: 'Listar antenas (puntos de acceso inalámbricos) con su rango y su ocupación',
        etiqueta: ETIQUETA,
        permiso: 'red_acceso.ver',
        query: v.listarAntenasValidator,
        respuesta: { status: 200, descripcion: 'Página de antenas', esquema: pagina(PuntoAcceso) },
        handler: (ctx, { query }) =>
            listarPuntosAcceso(
                { ...query, tipo: 'antena' },
                empresasDeLaLista(ctx.empresa, query.empresas),
                ctx.alcance,
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/antenas/:id',
        operacion: 'antenasVer',
        resumen: 'Ver una antena',
        etiqueta: ETIQUETA,
        permiso: 'red_acceso.ver',
        respuesta: { status: 200, descripcion: 'Antena', esquema: PuntoAcceso },
        handler: (ctx, { params }) => puntoVisible(ctx, Number(params.id), 'antena'),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/antenas',
        operacion: 'antenasCrear',
        resumen: 'Registrar una antena (AP o sector) con su rango opcional',
        descripcion:
            '409 `punto_duplicado` (nombre en el router), `red_de_otro_punto` o `externo_duplicado`; 422 si una ' +
            'red del rango no es del router. La contraseña de gestión se fija aparte (`fijar-clave`).',
        etiqueta: ETIQUETA,
        permiso: 'antenas.crear',
        cuerpo: v.crearAntenaValidator,
        respuesta: { status: 201, descripcion: 'Antena creada', esquema: PuntoAcceso },
        handler: (ctx, { cuerpo }) => {
            exigirAlcance(ctx.alcance, { router: [cuerpo.router_id] })
            return new CrearAntena().execute(cuerpo, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/antenas/:id',
        operacion: 'antenasEditar',
        resumen: 'Editar una antena y su rango (el router se cambia con mover-router)',
        descripcion:
            '409 `conflicto_version` o `punto_de_sistema_externo` (el dueño del dato es otro sistema).',
        etiqueta: ETIQUETA,
        permiso: 'antenas.editar',
        cuerpo: v.editarAntenaValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Antena', esquema: PuntoAcceso },
        handler: async (ctx, { cuerpo, params }) => {
            const punto = await puntoVisible(ctx, Number(params.id), 'antena')
            return new EditarAntena().execute({ ...cuerpo, id: punto.id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/antenas/:id/desactivar',
        operacion: 'antenasDesactivar',
        resumen: 'Desactivar una antena (los servicios que ya cuelgan de ella la conservan)',
        etiqueta: ETIQUETA,
        permiso: 'antenas.desactivar',
        cuerpo: v.versionPuntoValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Antena', esquema: PuntoAcceso },
        handler: async (ctx, { cuerpo, params }) => {
            const punto = await puntoVisible(ctx, Number(params.id), 'antena')
            return new DesactivarAntena().execute({ ...cuerpo, id: punto.id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/antenas/:id/activar',
        operacion: 'antenasActivar',
        resumen: 'Volver a activar una antena',
        etiqueta: ETIQUETA,
        permiso: 'antenas.activar',
        cuerpo: v.versionPuntoValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Antena', esquema: PuntoAcceso },
        handler: async (ctx, { cuerpo, params }) => {
            const punto = await puntoVisible(ctx, Number(params.id), 'antena')
            return new ActivarAntena().execute({ ...cuerpo, id: punto.id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'delete',
        ruta: '/antenas/:id',
        operacion: 'antenasEliminar',
        resumen: 'Eliminar una antena que nunca tuvo servicios',
        descripcion:
            '422 `punto_con_historial` (servicios, también retirados, o movimientos); 409 `punto_con_vlans`.',
        etiqueta: ETIQUETA,
        permiso: 'antenas.eliminar',
        respuesta: { status: 204, descripcion: 'Antena eliminada' },
        handler: async (ctx, { params }) => {
            const punto = await puntoVisible(ctx, Number(params.id), 'antena')
            await new EliminarAntena().execute({ id: punto.id }, ctx.contextoAccion())
        },
    }),
]

export default puntosAcceso
