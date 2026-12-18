/*
|--------------------------------------------------------------------------
| IPTV con Nodo, lado de A1 (N-A2, N-A4, N-A5)
|--------------------------------------------------------------------------
|
| `contratos/nodo-iptv.md` 0.4.4. Las rutas `/iptv/*` las llama Nodo con el token de su usuario de
| integración, `X-Empresa-Id` y firma v1 (`firmaNodo: true`); las demás son del panel (credenciales de
| TV del servicio, usuario sugerido y tokens del usuario de integración).
|
| `GET /iptv/abonados/{servicio_id}/estado-cuenta` (§4.2, 0.4.3) es de A3 y no se declara aquí
| (`.claude/integration/a1.md`).
|
*/
import { definirRuta, type Ruta } from '#shared/rutas'
import {
    booleano,
    definirEsquema,
    entero,
    enumerado,
    id,
    instante,
    lista,
    nulable,
    objeto,
    texto,
} from '#shared/openapi/esquemas'
import { NoEncontrado, SolicitudInvalida } from '#shared/errores'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { TokenApi, TokenHorusCreado } from '#core/esquemas'
import * as v from '#core/validators_iptv'
import { exigirServicio } from '#core/acceso_empresa'
import {
    listarAbonadosIptv,
    servicioConUsuarioIptv,
    sugerirUsuarioIptv,
    vistaIptvServicio,
    ServicioNoCoincide,
} from '#core/iptv'
import { listarTokensNodo } from '#core/integraciones_nodo'
import { REGEX_USUARIO_IPTV } from '#integraciones/nodo/cliente'
import ReportarEquipoIptv from '#core/actions/reportar_equipo_iptv'
import RegistrarPrimerIngresoIptv from '#core/actions/registrar_primer_ingreso_iptv'
import SolicitarRestablecimientoIptv from '#core/actions/solicitar_restablecimiento_iptv'
import VincularAbonadoIptv from '#core/actions/vincular_abonado_iptv'
import RestablecerCredencialesIptv from '#core/actions/restablecer_credenciales_iptv'
import VerCredencialesIptv from '#core/actions/ver_credenciales_iptv'
import GenerarTokenNodo from '#core/actions/generar_token_nodo'
import RevocarTokenNodo from '#core/actions/revocar_token_nodo'
import db from '@adonisjs/lucid/services/db'

const estadoNodo = enumerado(['pendiente', 'activo', 'corte', 'baja'])

const contactoAbonado = objeto({
    telefono: nulable(texto),
    movil: nulable(texto),
    email: nulable(texto),
    direccion: nulable(texto),
})

const propiedadesAbonado = {
    servicio_id: id,
    cliente_id: id,
    empresa_id: id,
    nombre: { ...texto, description: 'Nombre del cliente' },
    contacto: contactoAbonado,
    zona: nulable(objeto({ id, nombre: texto })),
    plan_id: { ...id, description: 'El plan de Argos (= paquete en Nodo, §5)' },
    estado: { ...estadoNodo, description: 'Estado hacia Nodo (§6)' },
    aviso_mora: {
        ...booleano,
        description: 'Activo con alguna factura vencida y sin promesa activa (recordatorio en la TV)',
    },
    version: {
        ...entero,
        description: 'Versión de Argos por servicio (solo sube); 0 si nunca se le mandó nada a Nodo',
    },
}

const AbonadoIptv = definirEsquema(
    'AbonadoIptv',
    objeto({
        ...propiedadesAbonado,
        usuario: { ...texto, description: 'Usuario de TV (nunca la contraseña)' },
        abonado_id: {
            ...nulable(texto),
            description: 'Id en Nodo, o null si aún no se dio de alta o no se ligó',
        },
        plan_sincronizado: { ...booleano, description: 'El plan ya está en este Nodo' },
        actualizado_en: {
            ...instante,
            description: 'Último cambio de lo que Nodo debe tener (filtro actualizado_desde)',
        },
    }),
)

const AbonadoVinculado = definirEsquema(
    'AbonadoVinculado',
    objeto({
        ...propiedadesAbonado,
        coincide_nombre: {
            ...booleano,
            description:
                'El nombre que mandó Nodo coincide con el de Argos (sin acentos ni mayúsculas); Argos no rechaza por eso',
        },
    }),
)

const DecodificadorIptv = definirEsquema(
    'DecodificadorIptv',
    objeto({
        id: { ...id, description: 'Id del equipo del cliente en Argos' },
        equipo_id: { ...texto, description: '`equipo_id` de Nodo' },
        mac: { ...nulable(texto), description: 'null en teléfonos («sin MAC»)' },
        serie: nulable(texto),
        modo: nulable(enumerado(['stb', 'app'])),
        tipo: nulable(texto),
        estado: enumerado(['habilitado', 'configurado', 'revocado']),
        habilitado_en: nulable(instante),
        ultima_conexion: nulable(instante),
        revocado_en: nulable(instante),
    }),
)

const IptvServicio = definirEsquema(
    'IptvServicio',
    objeto({
        servicio_id: id,
        usuario: { ...texto, description: 'Usuario de TV' },
        abonado_id: { ...nulable(texto), description: 'Id del abonado en Nodo (al ligarlo desde Nodo)' },
        origen_contrasena: {
            ...enumerado(['argos', 'nodo', 'iris']),
            description:
                '`argos`: Argos la conoce («Ver contraseña» con iptv.ver_credenciales); `iris`: la escribió el técnico en Iris (Argos también la conoce; Iris 0.17.0); `nodo`: se ligó desde Nodo («Contraseña puesta en Nodo»)',
        },
        vinculado_en: nulable(instante),
        primer_ingreso_en: nulable(instante),
        credenciales_cambiadas_en: instante,
        estado_nodo: { ...nulable(estadoNodo), description: 'Lo último calculado para Nodo (§6)' },
        aviso_mora: booleano,
        pantallas: { ...nulable(entero), description: 'Del plan: reproducciones a la vez' },
        equipos_max: {
            ...nulable(entero),
            description: 'Del plan: equipos a la vez (null = Nodo usa pantallas + 2)',
        },
        equipos: {
            ...lista(DecodificadorIptv),
            description: 'Decodificadores y apps activos que reportó Nodo',
        },
    }),
)

const CredencialesIptv = definirEsquema(
    'CredencialesIptv',
    objeto({
        servicio_id: id,
        usuario: texto,
        contrasena: {
            ...nulable(texto),
            description: 'En claro; null si se puso en Nodo (Argos no la conoce)',
        },
        origen_contrasena: enumerado(['argos', 'nodo', 'iris']),
    }),
)

const errores404410 =
    'Errores definitivos (RFC 9457 con `code`): 404 `servicio_desconocido` (no existe o es de otra empresa), 410 ' +
    '`servicio_retirado`, 422 `servicio_sin_iptv` o `servicio_no_coincide` (`cliente_id` o `empresa_id` del cuerpo).'

const rutas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/iptv/abonados',
        operacion: 'iptvAbonados',
        resumen: 'Nodo: servicios con IPTV de la empresa para conciliar (0.4.4)',
        descripcion:
            'Firmada v1 con cuerpo vacío, Bearer del usuario de integración y `X-Empresa-Id` (la empresa). `empresa=` en la ' +
            'consulta, si viene y no coincide: 422 `servicio_no_coincide`. `limit` 1 a 200 (100 por defecto). Con ' +
            '`actualizado_desde` (RFC 3339) solo lo que cambió desde entonces (los retirados vienen con `estado: baja`); sin él, ' +
            'el barrido completo. Los eliminados sin historial no vienen (ya salió `DELETE`).',
        etiqueta: 'iptv',
        permiso: 'iptv.ver',
        firmaNodo: true,
        query: v.listarAbonadosIptvValidator,
        respuesta: {
            status: 200,
            descripcion: 'Página de abonados',
            esquema: objeto({ data: lista(AbonadoIptv), nextCursor: nulable(texto) }),
        },
        handler: async (ctx, { query }) => {
            const empresaId = exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            if (query.empresa !== undefined && query.empresa !== empresaId) {
                throw new ServicioNoCoincide('`empresa` no es la de X-Empresa-Id', [
                    {
                        field: 'empresa',
                        rule: 'servicio_no_coincide',
                        message: 'No es la empresa de X-Empresa-Id',
                    },
                ])
            }
            return listarAbonadosIptv(empresaId, query)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/iptv/abonados/:id/equipos',
        operacion: 'iptvReportarEquipo',
        resumen: 'Nodo: decodificador o app habilitado, configurado o revocado',
        descripcion:
            'Queda como equipo del cliente con rol `decodificador` y el `equipo_id` de Nodo como llave. Si el equipo pasa a otro ' +
            'abonado, se revoca en el anterior aunque su `revocado` llegue después; un aviso más viejo que el último del mismo ' +
            'equipo se ignora (`resultado: ignorado`). ' +
            errores404410,
        etiqueta: 'iptv',
        permiso: 'iptv.reportar',
        firmaNodo: true,
        idempotente: true,
        cuerpo: v.reportarEquipoIptvValidator,
        respuesta: {
            status: 200,
            descripcion: 'Aviso aplicado o ignorado',
            esquema: objeto({
                servicio_id: id,
                resultado: enumerado(['aplicado', 'ignorado']),
                equipo: nulable(DecodificadorIptv),
                revocado_en_servicios: lista(id),
            }),
        },
        handler: (ctx, { cuerpo, params }) => {
            if (
                cuerpo.equipo_id === null ||
                cuerpo.equipo_id === undefined ||
                String(cuerpo.equipo_id).trim() === ''
            ) {
                throw new SolicitudInvalida('equipo_id es obligatorio', [
                    {
                        field: 'equipo_id',
                        rule: 'required',
                        message: 'El id del equipo en Nodo es obligatorio',
                    },
                ])
            }
            return new ReportarEquipoIptv().execute(
                {
                    ...cuerpo,
                    equipo_id: String(cuerpo.equipo_id),
                    servicio_id: Number(params.id),
                    ocurrido_en: cuerpo.ocurrido_en.toISOString(),
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/iptv/abonados/:id/primer-ingreso',
        operacion: 'iptvPrimerIngreso',
        resumen: 'Nodo: primer ingreso a la TV (una sola vez)',
        descripcion: 'Idempotente: repetirlo responde 200 con el primero (`nuevo: false`). ' + errores404410,
        etiqueta: 'iptv',
        permiso: 'iptv.reportar',
        firmaNodo: true,
        idempotente: true,
        cuerpo: v.primerIngresoIptvValidator,
        respuesta: {
            status: 200,
            descripcion: 'Primer ingreso registrado',
            esquema: objeto({ servicio_id: id, primer_ingreso_en: instante, nuevo: booleano }),
        },
        handler: (ctx, { cuerpo, params }) =>
            new RegistrarPrimerIngresoIptv().execute(
                { ...cuerpo, servicio_id: Number(params.id), ocurrido_en: cuerpo.ocurrido_en.toISOString() },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/iptv/abonados/:id/restablecer-credenciales',
        operacion: 'iptvSolicitarRestablecimiento',
        resumen: 'Nodo: pedir una contraseña de TV nueva (202)',
        descripcion:
            'Sin contraseña en el cuerpo. Argos genera una y la manda por `POST /integracion/abonados/{id}/credenciales` ' +
            '(cola de §4.1). ' +
            errores404410,
        etiqueta: 'iptv',
        permiso: 'iptv.solicitar',
        firmaNodo: true,
        idempotente: true,
        cuerpo: v.solicitarRestablecimientoIptvValidator,
        respuesta: {
            status: 202,
            descripcion: 'Pedido aceptado; la contraseña sale por la cola',
            esquema: objeto({ servicio_id: id, estado: enumerado(['en_cola']) }),
        },
        handler: (ctx, { cuerpo, params }) =>
            new SolicitarRestablecimientoIptv().execute(
                {
                    servicio_id: Number(params.id),
                    solicitado_en: cuerpo.solicitado_en?.toISOString(),
                    solicitado_por: cuerpo.solicitado_por,
                    cliente_id: cuerpo.cliente_id,
                    empresa_id: cuerpo.empresa_id,
                },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/iptv/vincular',
        operacion: 'iptvVincular',
        resumen: 'Nodo: ligar un abonado propio de Nodo a un servicio de Argos (0.4.2)',
        descripcion:
            'Síncrona, firmada, con `Idempotency-Key` (misma clave y cuerpo: la misma respuesta; otro cuerpo: 409 ' +
            '`clave_reutilizada`). Guarda `usuario` y `abonado_id` sin contraseña («Contraseña puesta en Nodo»). Errores ' +
            'definitivos: 404 `servicio_desconocido`, 409 `servicio_ya_vinculado` e `iptv_usuario_ocupado`, 410 ' +
            '`servicio_retirado`, 422 `servicio_sin_iptv`, `servicio_no_coincide`, `credenciales_invalidas` e ' +
            '`iptv_plan_sin_sincronizar`. No rechaza por el nombre: `coincide_nombre`.',
        etiqueta: 'iptv',
        permiso: 'iptv.solicitar',
        firmaNodo: true,
        idempotente: true,
        cuerpo: v.vincularAbonadoIptvValidator,
        respuesta: { status: 200, descripcion: 'Servicio ligado', esquema: AbonadoVinculado },
        handler: (ctx, { cuerpo }) =>
            new VincularAbonadoIptv().execute(
                {
                    servicio_id: cuerpo.servicio_id,
                    usuario: cuerpo.usuario,
                    abonado_id: String(cuerpo.abonado_id ?? ''),
                    nombre: cuerpo.nombre,
                    cliente_id: cuerpo.cliente_id,
                    empresa_id: cuerpo.empresa_id,
                },
                ctx.contextoAccion(),
            ),
    }),

    // ---- panel ------------------------------------------------------------------------------------
    definirRuta({
        metodo: 'get',
        ruta: '/iptv/usuario-sugerido',
        operacion: 'iptvUsuarioSugerido',
        resumen: 'Usuario de TV libre en el Nodo de la empresa («Generar»), o si uno está libre',
        descripcion:
            'Sin `usuario`: propone uno libre a partir del nombre del cliente («Ana Morales» → `amorales`, `amorales2`…) en ' +
            'todas las empresas que comparten el Nodo. Con `usuario`: dice si tiene formato válido y está libre. No reserva ' +
            'nada: el alta lo vuelve a revisar.',
        etiqueta: 'iptv',
        permiso: 'servicios.crear',
        query: v.usuarioSugeridoIptvValidator,
        respuesta: {
            status: 200,
            descripcion: 'Usuario',
            esquema: objeto({
                usuario: texto,
                libre: booleano,
                formato_valido: booleano,
                empresa_id: id,
            }),
        },
        handler: async (ctx, { query }) => {
            const empresaId = query.empresa_id ?? exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            if (query.usuario !== undefined) {
                const formato = REGEX_USUARIO_IPTV.test(query.usuario)
                const ocupado = formato
                    ? await servicioConUsuarioIptv(db.connection(), empresaId, query.usuario, null)
                    : null
                return {
                    usuario: query.usuario,
                    libre: formato && ocupado === null,
                    formato_valido: formato,
                    empresa_id: empresaId,
                }
            }
            let nombre = query.nombre ?? 'tv'
            let clienteId = 0
            if (query.cliente_id !== undefined) {
                const cliente = (await db
                    .from('core.clientes')
                    .where('id', query.cliente_id)
                    .select('nombre')
                    .first()) as {
                    nombre: string
                } | null
                if (!cliente) throw new NoEncontrado(`El cliente ${query.cliente_id} no existe`)
                nombre = cliente.nombre
                clienteId = query.cliente_id
            }
            const usuario = await sugerirUsuarioIptv(db.connection(), empresaId, nombre, clienteId)
            return { usuario, libre: true, formato_valido: true, empresa_id: empresaId }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/iptv',
        operacion: 'serviciosIptv',
        resumen:
            'Acceso a la TV del servicio: usuario, abonado en Nodo y decodificadores (sin la contraseña)',
        descripcion: 'Servicio sin IPTV (o sin credenciales): 422 `servicio_sin_iptv`.',
        etiqueta: 'servicios',
        permiso: 'servicios.ver',
        respuesta: { status: 200, descripcion: 'Bloque IPTV', esquema: IptvServicio },
        handler: async (ctx, { params }) => {
            const servicioId = Number(params.id)
            await exigirServicio(ctx, servicioId)
            return vistaIptvServicio(servicioId)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/iptv/ver-credenciales',
        operacion: 'serviciosIptvVerCredenciales',
        resumen: 'Ver la contraseña de TV (queda en la bitácora)',
        descripcion:
            'Devuelve la contraseña en claro; cada consulta queda auditada (`iptv.ver_credenciales`). Con la contraseña puesta ' +
            'en Nodo (abonado ligado) viene null.',
        etiqueta: 'servicios',
        permiso: 'iptv.ver_credenciales',
        respuesta: { status: 200, descripcion: 'Credenciales de TV', esquema: CredencialesIptv },
        handler: async (ctx, { params }) => {
            const servicioId = Number(params.id)
            await exigirServicio(ctx, servicioId)
            return new VerCredencialesIptv().execute({ id: servicioId }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/iptv/restablecer-credenciales',
        operacion: 'serviciosIptvRestablecerCredenciales',
        resumen: 'Restablecer la contraseña de TV y mandarla a Nodo',
        descripcion:
            'Genera una contraseña (o toma `contrasena`: 422 `credenciales_invalidas`) y la manda a Nodo por la cola en la misma ' +
            'transacción. Emite `servicio.config_cambiada` con `credenciales_iptv`. Nunca devuelve la contraseña (verla: ' +
            '`ver-credenciales`). 422 `servicio_sin_iptv` o `servicio_retirado`.',
        etiqueta: 'servicios',
        permiso: 'iptv.restablecer_credenciales',
        idempotente: true,
        cuerpo: v.restablecerCredencialesIptvValidator,
        respuesta: { status: 200, descripcion: 'Bloque IPTV', esquema: IptvServicio },
        handler: async (ctx, { cuerpo, params }) => {
            const servicioId = Number(params.id)
            await exigirServicio(ctx, servicioId)
            return new RestablecerCredencialesIptv().execute(
                { ...cuerpo, id: servicioId },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/nodo/tokens',
        operacion: 'nodoTokens',
        resumen: 'Tokens del usuario de integración de Nodo (sin su valor)',
        etiqueta: 'integraciones',
        permiso: 'nodo.ver',
        respuesta: { status: 200, descripcion: 'Tokens, los más nuevos primero', esquema: lista(TokenApi) },
        handler: () => listarTokensNodo(),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/nodo/tokens',
        operacion: 'nodoGenerarToken',
        resumen: 'Generar el token atk_ del usuario de integración de Nodo (se muestra una sola vez)',
        descripcion:
            'Crea, la primera vez, el usuario técnico "Nodo" y su rol `integracion_nodo`. El token solo lleva `iptv.ver`, ' +
            '`iptv.reportar` e `iptv.solicitar`. No revoca los anteriores. Sus empresas se ajustan con `PUT /usuarios/:id/empresas`.',
        etiqueta: 'integraciones',
        permiso: 'nodo.generar_token',
        cuerpo: v.generarTokenNodoValidator,
        respuesta: { status: 201, descripcion: 'Token generado', esquema: TokenHorusCreado },
        handler: (ctx, { cuerpo }) => new GenerarTokenNodo().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/nodo/tokens/:id/revocar',
        operacion: 'nodoRevocarToken',
        resumen: 'Revocar un token del usuario de integración de Nodo',
        descripcion:
            '`motivo` obligatorio (5 a 500 caracteres; 422 si falta), guardado en la auditoría de ' +
            '`nodo.revocar_token` (diseño «Configuración de TV» ◆4).',
        etiqueta: 'integraciones',
        permiso: 'nodo.revocar_token',
        cuerpo: v.revocarTokenNodoValidator,
        respuesta: { status: 200, descripcion: 'Token revocado', esquema: TokenApi },
        handler: (ctx, { cuerpo, params }) =>
            new RevocarTokenNodo().execute(
                { id: Number(params.id), motivo: cuerpo.motivo },
                ctx.contextoAccion(),
            ),
    }),
]

export default rutas
