/*
|--------------------------------------------------------------------------
| Equipos en casa del cliente y sus claves (A6, `contratos/equipos-olt-acs.md` §10.15)
|--------------------------------------------------------------------------
|
| Decisión del PM del 4 dic 2026: antena y router del cliente (o ONU y router), con su clave cifrada.
| Ver la clave es una acción con permiso propio, siempre auditada; el token de Iris puede anotarla y
| nunca verla.
|
*/
import type { HttpContext } from '@adonisjs/core/http'
import { definirRuta, type Ruta } from '#shared/rutas'
import {
    booleano,
    definirEsquema,
    enumerado,
    id,
    instante,
    lista,
    nulable,
    objeto,
    texto,
    entero,
} from '#shared/openapi/esquemas'
import { Problema } from '#shared/errores'
import { exigirServicio } from '#core/acceso_empresa'
import { esTokenIris } from '#integraciones/iris/atencion'
import { equiposClienteDelServicio, ROLES_EQUIPO } from '#integraciones/equipos/equipos_cliente'
import * as v from '#integraciones/equipos/validators_equipos_cliente'
import AgregarEquipoCliente from '#integraciones/equipos/actions/agregar_equipo_cliente'
import EditarEquipoCliente from '#integraciones/equipos/actions/editar_equipo_cliente'
import FijarClaveEquipoCliente from '#integraciones/equipos/actions/fijar_clave_equipo_cliente'
import VerClaveEquipoCliente from '#integraciones/equipos/actions/ver_clave_equipo_cliente'

const EquipoCliente = definirEsquema(
    'EquipoCliente',
    objeto(
        {
            id,
            servicio_id: id,
            rol: enumerado(ROLES_EQUIPO),
            marca: nulable(texto),
            modelo: nulable(texto),
            serie: nulable(texto),
            mac: nulable(texto),
            ip_gestion: nulable(texto),
            puerto: nulable(entero),
            usuario: nulable(texto),
            tiene_clave: { ...booleano, description: 'Hay clave guardada; nunca se devuelve aquí' },
            clave_cambiada_en: nulable(instante),
            unidad_id: { ...nulable(id), description: 'Unidad en comodato (inventario)' },
            nodo: {
                ...nulable(
                    objeto({
                        equipo_id: {
                            ...texto,
                            description: '`equipo_id` de Nodo (la llave del decodificador)',
                        },
                        modo: nulable(enumerado(['stb', 'app'])),
                        tipo: {
                            ...nulable(texto),
                            description: 'android_tv, fire_tv, webos, tizen, roku, ios, android_movil u otro',
                        },
                        estado: enumerado(['habilitado', 'configurado', 'revocado']),
                        habilitado_en: nulable(instante),
                        ultima_conexion: nulable(instante),
                        revocado_en: nulable(instante),
                    }),
                ),
                description:
                    'Solo en un `decodificador` (decodificador o app de TV que reporta Nodo, `contratos/nodo-iptv.md` §4.2); null en los demás',
            },
            version: entero,
            actualizado_en: instante,
        },
        ['nodo'],
    ),
)

const ClaveEquipoCliente = definirEsquema(
    'ClaveEquipoCliente',
    objeto({
        equipo_id: id,
        rol: enumerado(ROLES_EQUIPO),
        usuario: nulable(texto),
        clave: {
            ...texto,
            description: 'En claro. No se guarda en la respuesta idempotente ni en la auditoría',
        },
    }),
)

function soloPanel(ctx: HttpContext, que: string) {
    if (esTokenIris(ctx)) throw new Problema(403, 'solo_panel', 'Solo para el panel', que)
}

const rutas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/equipos-cliente',
        operacion: 'serviciosEquiposCliente',
        resumen: 'Equipos en casa del cliente (antena, router, ONU), sin sus claves',
        descripcion:
            'Contrato equipos-olt-acs §10.15. `tiene_clave` y `clave_cambiada_en`; la clave nunca sale aquí (se ve con ver-clave).',
        etiqueta: 'servicios',
        permiso: 'equipos_cliente.ver',
        respuesta: {
            status: 200,
            descripcion: 'Equipos del cliente',
            esquema: objeto({ data: lista(EquipoCliente), nextCursor: nulable(texto) }),
        },
        handler: async (ctx, { params }) => {
            const servicioId = Number(params.id)
            await exigirServicio(ctx, servicioId)
            return { data: await equiposClienteDelServicio(servicioId), nextCursor: null }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipos-cliente',
        operacion: 'serviciosAgregarEquipoCliente',
        resumen: 'Agregar un equipo en casa del cliente (sin la clave)',
        descripcion:
            'Uno por rol y servicio (`409 equipo_cliente_repetido`). `unidad_id` debe estar en comodato en el servicio (422). ' +
            'Diff en `audit.cambios` y `servicio.equipos_cliente_cambiado`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'equipos_cliente.agregar',
        cuerpo: v.agregarEquipoClienteValidator,
        idempotente: true,
        respuesta: { status: 201, descripcion: 'Equipo agregado', esquema: EquipoCliente },
        handler: async (ctx, { params, cuerpo }) => {
            soloPanel(ctx, 'Iris anota los equipos con su clave (POST …/equipos-cliente/clave)')
            const servicioId = Number(params.id)
            await exigirServicio(ctx, servicioId)
            return new AgregarEquipoCliente().execute(
                { ...cuerpo, servicio_id: servicioId },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/servicios/:id/equipos-cliente/:equipoId',
        operacion: 'serviciosEditarEquipoCliente',
        resumen: 'Editar los datos de un equipo del cliente (no la clave)',
        descripcion:
            'Con `version` (409). Diff en `audit.cambios` y `servicio.equipos_cliente_cambiado`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'equipos_cliente.editar',
        cuerpo: v.editarEquipoClienteValidator,
        idempotente: true,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Equipo editado', esquema: EquipoCliente },
        handler: async (ctx, { params, cuerpo }) => {
            soloPanel(ctx, 'Solo el panel edita los equipos del cliente')
            const servicioId = Number(params.id)
            await exigirServicio(ctx, servicioId)
            return new EditarEquipoCliente().execute(
                { ...cuerpo, servicio_id: servicioId, equipo_id: Number(params.equipoId) },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipos-cliente/clave',
        operacion: 'serviciosFijarClaveEquipoCliente',
        resumen: 'Anotar o cambiar el usuario y la clave de un equipo del cliente (sin verla)',
        descripcion:
            'Contrato equipos-olt-acs §10.15. Panel: `equipo_id` + `version` (409). Iris (propuesta de contrato, `contratos/iris.md`): ' +
            '`rol` + `serie` o `mac`, sin id ni versión y con `Idempotency-Key` obligatoria; si el servicio no tiene equipo con ese rol, ' +
            'se crea; con otra serie o MAC, `409 equipo_cliente_distinto`. La clave se guarda cifrada, nunca vuelve y se audita como `***`. ' +
            'Emite `servicio.equipos_cliente_cambiado` (`clave_cambiada: true`).',
        etiqueta: 'servicios',
        permiso: 'equipos_cliente.fijar_clave',
        cuerpo: v.fijarClaveEquipoClienteValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Clave anotada', esquema: EquipoCliente },
        handler: async (ctx, { params, cuerpo }) => {
            const servicioId = Number(params.id)
            await exigirServicio(ctx, servicioId)
            const iris = esTokenIris(ctx)
            if (iris) {
                if (!ctx.request.header('idempotency-key')) {
                    throw new Problema(
                        400,
                        'idempotency_key_requerida',
                        'Falta Idempotency-Key',
                        'Iris manda Idempotency-Key',
                    )
                }
                if (cuerpo.equipo_id) {
                    throw new Problema(
                        422,
                        'validacion',
                        'Datos inválidos',
                        'Iris identifica el equipo por rol y serie o MAC',
                        [{ field: 'equipo_id', rule: 'iris', message: 'Iris no manda equipo_id' }],
                    )
                }
            }
            return new FijarClaveEquipoCliente().execute(
                { ...cuerpo, servicio_id: servicioId, origen: iris ? 'iris' : null },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipos-cliente/:equipoId/ver-clave',
        operacion: 'serviciosVerClaveEquipoCliente',
        resumen: 'Ver la clave de un equipo del cliente (queda en la auditoría)',
        descripcion:
            'Contrato equipos-olt-acs §10.15. Devuelve la clave en claro. Siempre queda en `audit.acciones` quién, cuándo y qué equipo ' +
            '(nunca la clave). Sin `Idempotency-Key` (la respuesta no se guarda). Nunca con el token de Iris (403) ni en el portal. ' +
            '404 si no hay clave.',
        etiqueta: 'servicios',
        permiso: 'equipos_cliente.ver_clave',
        respuesta: { status: 200, descripcion: 'Clave del equipo', esquema: ClaveEquipoCliente },
        handler: async (ctx, { params }) => {
            soloPanel(ctx, 'Iris anota claves de equipos pero nunca las lee')
            const servicioId = Number(params.id)
            await exigirServicio(ctx, servicioId)
            ctx.response.header('Cache-Control', 'no-store')
            return new VerClaveEquipoCliente().execute(
                { servicio_id: servicioId, equipo_id: Number(params.equipoId) },
                ctx.contextoAccion(),
            )
        },
    }),
]

export default rutas
