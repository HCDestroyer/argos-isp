/*
|--------------------------------------------------------------------------
| De la venta a la instalación (A1): contrato Iris 0.10.0 §3.4
|--------------------------------------------------------------------------
|
| Rutas que Iris llama desde la orden de instalación (y el personal desde el panel). Con el token de
| Iris: `X-Iris-Actor` obligatoria y nunca el asistente (`403 actor_ia_no_permitido`); el alcance
| de servicios de Iris (`403 servicio_no_de_iris`) lo revisa cada acción con `desdeIris`.
|
*/
import type { HttpContext } from '@adonisjs/core/http'
import { definirRuta, type Ruta } from '#shared/rutas'
import { definirEsquema, nulable, objeto, pagina, texto, instante } from '#shared/openapi/esquemas'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import { exigirServicio } from '#core/acceso_empresa'
import { esTokenIris, exigirActorIris } from '#integraciones/iris/atencion'
import * as vi from '#core/validators_instalacion'
import ReservarIpServicio from '#core/actions/reservar_ip_servicio'
import CambiarPlanPendiente from '#core/actions/cambiar_plan_pendiente'
import CambiarTipoServicio from '#core/actions/cambiar_tipo_servicio'
import CompletarDatosServicio from '#core/actions/completar_datos_servicio'
import { listarCambiosTitularIris } from '#core/consultas/titulares_iris'
import { empresasDeLaLista } from '#shared/empresa_activa'
import CambiarTitularServicio, { EvidenciaRequerida } from '#core/actions/cambiar_titular_servicio'
import { Servicio } from '#core/esquemas'
import RegistrarIdentidadCliente from '#core/actions/registrar_identidad_cliente'
import VerIdentidadCliente from '#core/actions/ver_identidad_cliente'
import VerificarNitCliente from '#core/actions/verificar_nit_cliente'
import AprobarTitularEmpresa from '#core/actions/aprobar_titular_empresa'
import RechazarTitularEmpresa from '#core/actions/rechazar_titular_empresa'
import VerRevisionTitularEmpresa from '#core/actions/ver_revision_titular_empresa'
import { listarRevisionesTitularEmpresa } from '#core/consultas/titulares_empresa_revision'
import { leerFoto } from '#core/identidad'
import { exigirCliente } from '#core/acceso_empresa'
import { Prohibido, ValidacionFallida } from '#shared/errores'
import { booleano, entero, enumerado, id as idEsquema, lista } from '#shared/openapi/esquemas'

/** Con el token de Iris: `X-Iris-Actor` obligatoria y nunca el asistente de IA. */
export function desdeIris(ctx: HttpContext): boolean {
    exigirActorIris(ctx, { sinAsistente: true })
    return esTokenIris(ctx)
}

const ReservaIp = definirEsquema(
    'ReservaIp',
    objeto({
        ipv4: nulable(texto),
        prefijo_v6: { ...nulable(texto), description: 'Prefijo IPv6 delegado reservado (o null)' },
        prefijo_enlace_v6: nulable(texto),
        vence_en: {
            ...nulable(instante),
            description:
                'Si no se activa antes, la reserva se libera (30 días); null si la IP no es una reserva en sitio',
        },
    }),
)

const IdentidadRegistrada = definirEsquema(
    'IdentidadRegistrada',
    objeto({ identidad_id: idEsquema, version: entero }),
)

const IdentidadCliente = definirEsquema(
    'IdentidadCliente',
    objeto({
        identidad_id: idEsquema,
        version: entero,
        vigente: booleano,
        documento_tipo: enumerado(['dpi', 'pasaporte']),
        documento_numero: texto,
        nombre: { ...texto, description: 'Como aparece en el documento' },
        metodo: enumerado(['foto_documento', 'revision_panel']),
        confirmada: {
            ...booleano,
            description:
                'false: cliente con historial sin documento; no vale para verificar hasta que el titular la confirme',
        },
        verificado_en: instante,
        tiene_reverso: booleano,
        origen_tipo: nulable(texto),
        origen_id: nulable(texto),
        created_at: instante,
    }),
)

/** Una sola foto por parte (`frente`, `reverso`). */
export function archivoUnico(ctx: HttpContext, campo: string): MultipartFile | null {
    const archivos = ctx.request.files(campo)
    if (archivos.length > 1) {
        throw new ValidacionFallida([{ field: campo, rule: 'unico', message: 'Una sola foto por parte' }])
    }
    return archivos[0] ?? null
}

/** El token de Iris nunca lee la identidad (§3.4.3: Iris no la puede leer de vuelta). */
function exigirNoIris(ctx: HttpContext) {
    if (esTokenIris(ctx)) throw new Prohibido('Iris no lee la identidad del titular')
}

const TitularCambiado = definirEsquema(
    'TitularCambiado',
    objeto({
        servicio_id: idEsquema,
        titular: objeto({
            cliente_id: idEsquema,
            existente: { ...booleano, description: 'El titular ya era cliente (documento y nombre iguales)' },
        }),
        posible_duplicado: {
            ...booleano,
            description:
                'Otro cliente con el mismo nombre o teléfono y otro documento: lo revisa una persona de Argos',
        },
        identidad_id: idEsquema,
        de_cliente_id: idEsquema,
        de_cliente_eliminado: booleano,
    }),
)

const CambioTitularIris = definirEsquema(
    'CambioTitularIris',
    objeto({
        id: idEsquema,
        servicio_id: idEsquema,
        empresa_id: idEsquema,
        de_cliente_id: idEsquema,
        a_cliente_id: idEsquema,
        existente: booleano,
        posible_duplicado: booleano,
        de_cliente_eliminado: booleano,
        motivo_codigo: enumerado(['menor_de_edad', 'otro']),
        origen_tipo: nulable(texto),
        origen_id: nulable(texto),
        ocurrido_en: instante,
    }),
)

const NitVerificado = definirEsquema(
    'NitVerificado',
    objeto({
        cliente_id: idEsquema,
        nit_verificado_en: instante,
        nit_verificado_por: { ...idEsquema, description: 'Usuario de Argos que lo verificó' },
        version: entero,
    }),
)

const camposRevision = {
    id: idEsquema,
    empresa_id: idEsquema,
    servicio_id: idEsquema,
    de_cliente_id: { ...idEsquema, description: 'Titular del servicio al pedir el cambio' },
    candidatos: { ...lista(idEsquema), description: 'Clientes empresa con ese NIT verificado' },
    motivo_revision: enumerado(['representante_nuevo', 'varios_candidatos']),
    estado: enumerado(['pendiente', 'aprobada', 'rechazada', 'reemplazada']),
    razon_social: texto,
    nit: { ...texto, description: 'Normalizado: sin guiones ni espacios, en mayúsculas' },
    representante_documento_tipo: enumerado(['dpi', 'pasaporte']),
    motivo_codigo: texto,
    origen_tipo: nulable(texto),
    origen_id: nulable(texto),
    cliente_asignado_id: nulable(idEsquema),
    decidida_por: nulable(idEsquema),
    decidida_en: nulable(instante),
    version: entero,
    created_at: instante,
}

const RevisionTitularEmpresa = definirEsquema('RevisionTitularEmpresa', objeto(camposRevision))

const RevisionTitularEmpresaDetalle = definirEsquema(
    'RevisionTitularEmpresaDetalle',
    objeto({
        ...camposRevision,
        telefono: nulable(texto),
        email: nulable(texto),
        relacion: nulable(texto),
        motivo: { ...texto, description: 'El motivo que escribió quien pidió el cambio' },
        decision_motivo: nulable(texto),
        representante: objeto({
            documento_tipo: enumerado(['dpi', 'pasaporte']),
            documento_numero: { ...nulable(texto), description: 'null después de decidir (se borra)' },
            nombre: { ...nulable(texto), description: 'null después de decidir (se borra)' },
        }),
        tiene_frente: booleano,
        tiene_reverso: booleano,
    }),
)

const TitularEmpresaAprobado = definirEsquema(
    'TitularEmpresaAprobado',
    objeto({
        revision: RevisionTitularEmpresa,
        servicio_id: idEsquema,
        titular: objeto({ cliente_id: idEsquema, existente: booleano }),
        identidad_id: idEsquema,
        de_cliente_id: idEsquema,
        de_cliente_eliminado: booleano,
    }),
)

const instalacion: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/reportes/titulares-iris',
        operacion: 'reportesTitularesIris',
        resumen:
            'Cambios de titular que llegaron por Iris (para revisar los asignados a un cliente existente)',
        descripcion:
            'Contrato Iris 0.10.0 (ajuste aj, decisión 9 del PM): `existente=true` lista los servicios que Iris asignó al ' +
            'momento a un cliente que ya existía, para que caja o supervisión los revise. Filtrado por las empresas de la petición.',
        etiqueta: 'servicios',
        permiso: 'servicios.ver',
        query: vi.listarCambiosTitularValidator,
        respuesta: { status: 200, descripcion: 'Cambios de titular', esquema: pagina(CambioTitularIris) },
        handler: (ctx, { query }) => listarCambiosTitularIris(query, empresasDeLaLista(ctx.empresa)),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/reservar-ip',
        operacion: 'serviciosReservarIp',
        resumen: 'Reservar en sitio la IP de un servicio pendiente (contrato Iris 0.10.0 §3.4.1)',
        descripcion:
            'Para IP fija o amarre IP-MAC, cuando el equipo necesita la IP antes de activar (con PPPoE no hace ' +
            'falta). Solo en `pendiente_instalacion` (`422 servicio_no_pendiente`). Una segunda llamada devuelve ' +
            'la misma reserva. Sin IP libre: `422 sin_ip_disponible`. La activación la usa; se libera al retirar y ' +
            'vence a los 30 días sin activar. Iris: `Idempotency-Key = iris:reservar_ip:<orden_id>:<router_id>`, ' +
            '`X-Iris-Actor` y solo servicios de Iris (`403 servicio_no_de_iris`).',
        etiqueta: 'servicios',
        permiso: 'servicios.reservar_ip',
        cuerpo: vi.reservarIpValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Reserva', esquema: ReservaIp },
        handler: async (ctx, { cuerpo, params }) => {
            const iris = desdeIris(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new ReservarIpServicio().execute({ ...cuerpo, id, desdeIris: iris }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/cambiar-plan',
        operacion: 'serviciosCambiarPlanPendiente',
        resumen: 'Cambiar el plan de un servicio pendiente de instalación (contrato Iris 0.10.0 §3.4.5)',
        descripcion:
            'Solo en `pendiente_instalacion` (`422 servicio_no_pendiente`), a un plan de `GET /planes?router_id=&modo=` ' +
            '(activo, del mismo modo y asignado a todos los routers o al del servicio; si no, `422 plan_no_permitido`). ' +
            'Sin factura ni prorrateo. Desde 0.15.1 (§13.4) el plan puede ser de otro tipo de servicio: si agrega ' +
            'internet o IPTV a un servicio sin router, `router_id` es obligatorio (`422 router_requerido`); si quita ' +
            'internet, se libera la IP reservada. `version` opcional (`409 conflicto_version`). Emite `servicio.config_cambiada` con ' +
            '`plan` y `precio` y la orden en `origen_tipo`/`origen_id`. Iris: `Idempotency-Key = iris:plan:<orden_id>:<cambio_id>`, ' +
            '`X-Iris-Actor` y solo servicios de Iris.',
        etiqueta: 'servicios',
        permiso: 'servicios.cambiar_plan_pendiente',
        cuerpo: vi.cambiarPlanPendienteValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Servicio con el plan nuevo', esquema: Servicio },
        handler: async (ctx, { cuerpo, params }) => {
            const iris = desdeIris(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new CambiarPlanPendiente().execute(
                { ...cuerpo, id, desdeIris: iris },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/cambiar-tipo',
        operacion: 'serviciosCambiarTipo',
        resumen: 'Cambiar el tipo de un servicio activo desde una orden de Iris (contrato Iris 0.15.1 §13.4)',
        descripcion:
            'Al cerrar una orden `cambio_tipo` de Iris: el servicio `activo` (si no, `422 servicio_no_activo`) pasa a un ' +
            'plan de otro tipo (agregar o quitar internet o cable). `version` obligatoria (`409 conflicto_version`). Plan ' +
            'activo, del mismo modo y, si usa router, asignado al router (`422 plan_no_permitido`); agregar internet o IPTV ' +
            'a un servicio sin router pide `router_id` (`422 router_requerido`). Agregar internet asigna la IP y el PPPoE; ' +
            'quitarlo libera la IP, desconecta la sesión y borra el `/ppp secret`. Emite `servicio.config_cambiada` con ' +
            '`plan`, `tipo_servicio` y `router` y la orden en `origen_tipo`/`origen_id`. No cambia el estado. Iris: ' +
            '`Idempotency-Key = iris:tipo:<orden_id>:<cambio_id>` y `X-Iris-Actor` (nunca el asistente).',
        etiqueta: 'servicios',
        permiso: 'servicios.cambiar_tipo',
        cuerpo: vi.cambiarTipoServicioValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Servicio con el tipo nuevo', esquema: Servicio },
        handler: async (ctx, { cuerpo, params }) => {
            desdeIris(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new CambiarTipoServicio().execute({ ...cuerpo, id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/completar-datos',
        operacion: 'serviciosCompletarDatos',
        resumen: 'Completar los datos del titular y del lugar antes de activar (contrato Iris 0.10.0 §3.4.6)',
        descripcion:
            'Solo en `pendiente_instalacion` (`422 servicio_no_pendiente`) y para el cliente de ese servicio. Del cliente solo ' +
            'llena vacíos (`422 campo_ya_registrado`); el `nombre` se corrige solo con `identidad_id` de su identidad vigente. ' +
            'Cliente con historial: sin `telefono`, `movil`, `email`, `nombre`, `tipo_documento_fiscal` ni `nit_cui` ' +
            '(`422 cliente_con_historial`). Del servicio corrige dirección, referencia, coordenadas y `precision_m`. Teléfono y ' +
            'correo agregados no cuentan como registrados hasta que el titular los confirme. Emite `cliente.actualizado` y ' +
            '`servicio.datos_cambiados`. Iris: `Idempotency-Key = iris:datos:<orden_id>:<n>` y `X-Iris-Actor`.',
        etiqueta: 'servicios',
        permiso: 'servicios.completar_datos',
        cuerpo: vi.completarDatosValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Servicio', esquema: Servicio },
        handler: async (ctx, { cuerpo, params }) => {
            const iris = desdeIris(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new CompletarDatosServicio().execute(
                { ...cuerpo, id, desdeIris: iris },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/cambiar-titular',
        operacion: 'serviciosCambiarTitular',
        resumen: 'Cambiar el titular de un servicio pendiente (contrato Iris 0.10.0 §3.4.4; empresa 0.14.1)',
        descripcion:
            '`multipart/form-data`: la parte `datos` (JSON) y las fotos `frente` y `reverso?` de A41. Quién es el titular lo ' +
            'decide Argos (nunca se manda `cliente_id`): mismo documento y nombre normalizado en la empresa del servicio → ese ' +
            'cliente (`existente: true`, aviso informativo); mismo documento y otro nombre → `422 titular_no_coincide`; si no, ' +
            'un cliente nuevo. Solo en pendiente (`422 servicio_no_pendiente`); sin `frente` o sin `coincide`, ' +
            '`422 evidencia_requerida`; 2 cambios por servicio y 10 por empresa y actor al día (`429 demasiados_cambios_titular` ' +
            'con `Retry-After`). El cliente anterior sin servicios ni movimientos se elimina. Emite `servicio.titular_cambiado` y ' +
            '`cliente.identidad_registrada`. Iris: `Idempotency-Key = iris:titular:<orden_id>:<cambio_id>` y `X-Iris-Actor`. ' +
            'Titular empresa (0.14.1): `cliente.tipo: empresa` con NIT (`422 nit_requerido`) y `representante` (`422 ' +
            'representante_requerido`; con persona, `422 representante_no_permitido`); las fotos son del representante. Existente ' +
            'solo por NIT verificado en el panel y entre clientes empresa: misma razón social y representante ya registrado → ' +
            'al momento; representante nuevo o varios candidatos → `422 titular_empresa_en_revision` (no cambia nada; lo decide ' +
            'una persona en `/titulares-empresa/revisiones`); otra razón social → `422 titular_no_coincide`.',
        etiqueta: 'servicios',
        permiso: 'servicios.cambiar_titular',
        cuerpo: vi.cambiarTitularPartesValidator,
        multipart: {
            archivos: {
                frente: 'Foto del frente del documento del titular (JPEG o PNG, hasta 5 MB)',
                reverso: 'Foto del reverso (opcional)',
            },
            archivosOpcionales: ['frente', 'reverso'],
        },
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Titular cambiado', esquema: TitularCambiado },
        handler: async (ctx, { cuerpo, params }) => {
            const iris = desdeIris(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            let json: unknown
            try {
                json = JSON.parse(cuerpo.datos)
            } catch {
                throw new ValidacionFallida([
                    { field: 'datos', rule: 'json', message: 'datos debe ser un JSON' },
                ])
            }
            const datos = await vi.cambiarTitularDatosValidator.validate(json)
            const frente = await leerFoto(archivoUnico(ctx, 'frente'), 'frente')
            if (!frente) throw new EvidenciaRequerida()
            const reverso = await leerFoto(archivoUnico(ctx, 'reverso'), 'reverso')
            return new CambiarTitularServicio().execute(
                { ...datos, id, frente, reverso, desdeIris: iris },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/clientes/:id/identidad',
        operacion: 'clientesRegistrarIdentidad',
        resumen: 'Registrar la identidad del titular (contrato Iris 0.10.0 §3.4.3)',
        descripcion:
            '`multipart/form-data`: `frente` (obligatoria) y `reverso` (opcional), JPEG o PNG hasta 5 MB (`413 tamano_excedido`, ' +
            '`422 mime_no_permitido`), y los campos de texto. `mayor_de_edad` y `coincide` deben ser true. Se guarda cifrada en ' +
            'reposo como versión nueva (solo quedan la vigente y la anterior). Desde Iris: `X-Iris-Actor`, nunca el asistente, ' +
            'solo para el cliente de un servicio pendiente de Iris (`422 cliente_sin_instalacion`, `403 servicio_no_de_iris`), ' +
            '`Idempotency-Key = iris:identidad:<orden_id>:<toma>`. Cliente con historial: documento y nombre deben coincidir ' +
            '(`422 titular_no_coincide`). Nunca escribe `nit_cui`. Emite `cliente.identidad_registrada` sin número ni foto. ' +
            'El `detail` y los `errors[]` nunca repiten el valor recibido.',
        etiqueta: 'clientes',
        permiso: 'clientes.registrar_identidad',
        cuerpo: vi.registrarIdentidadValidator,
        multipart: {
            archivos: {
                frente: 'Foto del frente del documento (JPEG o PNG, hasta 5 MB)',
                reverso: 'Foto del reverso (opcional)',
            },
            archivosOpcionales: ['reverso'],
        },
        idempotente: true,
        respuesta: { status: 201, descripcion: 'Identidad registrada', esquema: IdentidadRegistrada },
        handler: async (ctx, { cuerpo, params }) => {
            const iris = desdeIris(ctx)
            const id = Number(params.id)
            await exigirCliente(ctx, id)
            const frente = await leerFoto(archivoUnico(ctx, 'frente'), 'frente')
            if (!frente) {
                throw new ValidacionFallida([
                    { field: 'frente', rule: 'required', message: 'La foto del frente es obligatoria' },
                ])
            }
            const reverso = await leerFoto(archivoUnico(ctx, 'reverso'), 'reverso')
            return new RegistrarIdentidadCliente().execute(
                { ...cuerpo, cliente_id: id, frente, reverso, desdeIris: iris },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/clientes/:id/identidad',
        operacion: 'clientesVerIdentidad',
        resumen: 'Ver la identidad del titular: vigente y anterior (cada vista queda auditada)',
        descripcion: 'Solo con `clientes.ver_identidad`; nunca con el token de Iris (403).',
        etiqueta: 'clientes',
        permiso: 'clientes.ver_identidad',
        respuesta: {
            status: 200,
            descripcion: 'Identidades',
            esquema: objeto({ data: lista(IdentidadCliente) }),
        },
        handler: async (ctx, { params }) => {
            exigirNoIris(ctx)
            const id = Number(params.id)
            await exigirCliente(ctx, id)
            const salida = await new VerIdentidadCliente().execute({ cliente_id: id }, ctx.contextoAccion())
            return { data: salida.tipo === 'datos' ? salida.identidades : [] }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/clientes/:id/identidad/:identidadId/:parte',
        operacion: 'clientesVerFotoIdentidad',
        resumen: 'Ver una foto del documento del titular (cada vista queda auditada)',
        descripcion:
            '`parte` = `frente` o `reverso`. Solo con `clientes.ver_identidad`; nunca con el token de Iris (403).',
        etiqueta: 'clientes',
        permiso: 'clientes.ver_identidad',
        parametros: { parte: enumerado(['frente', 'reverso']) },
        respuesta: { status: 200, descripcion: 'Foto (JPEG o PNG)', contenido: 'image/*' },
        handler: async (ctx, { params }) => {
            exigirNoIris(ctx)
            const id = Number(params.id)
            const parte = String(params.parte)
            if (parte !== 'frente' && parte !== 'reverso') {
                throw new ValidacionFallida([{ field: 'parte', rule: 'enum', message: 'frente o reverso' }])
            }
            await exigirCliente(ctx, id)
            const salida = await new VerIdentidadCliente().execute(
                { cliente_id: id, identidad_id: Number(params.identidadId), parte },
                ctx.contextoAccion(),
            )
            if (salida.tipo !== 'foto') throw new ValidacionFallida([])
            ctx.response.header('Content-Type', salida.mime)
            ctx.response.header('Cache-Control', 'private, no-store')
            ctx.response.header('X-Content-Type-Options', 'nosniff')
            return salida.contenido
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/clientes/:id/verificar-nit',
        operacion: 'clientesVerificarNit',
        resumen: 'Marcar el NIT del cliente como verificado (contrato Iris 0.14.1)',
        descripcion:
            'Una persona del panel confirma el NIT (con el documento o la consulta SAT/FEL) y queda `nit_verificado_en` y ' +
            '`nit_verificado_por`. Solo un cliente `tipo = empresa` con NIT verificado cuenta como titular existente por NIT en ' +
            '`cambiar-titular`. Nunca con un token de API, el de Iris o un agente (403). La marca se borra cuando cambia `nit_cui`. ' +
            '`422 nit_no_verificable` si el cliente no tiene un NIT válido; `409` si la `version` no coincide.',
        etiqueta: 'clientes',
        permiso: 'clientes.verificar_nit',
        cuerpo: vi.verificarNitValidator,
        respuesta: { status: 200, descripcion: 'NIT verificado', esquema: NitVerificado },
        handler: async (ctx, { cuerpo, params }) => {
            exigirNoIris(ctx)
            const id = Number(params.id)
            await exigirCliente(ctx, id)
            return new VerificarNitCliente().execute({ ...cuerpo, cliente_id: id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/titulares-empresa/revisiones',
        operacion: 'titularesEmpresaRevisiones',
        resumen: 'Cambios de titular a una empresa en revisión (contrato Iris 0.14.1)',
        descripcion:
            'Los que respondieron `422 titular_empresa_en_revision`: el representante no coincide con una identidad de la ' +
            'empresa del NIT o hay más de un candidato. Sin datos del representante (salvo el tipo de documento). Filtrado por ' +
            'las empresas de la petición. Nunca con el token de Iris (403).',
        etiqueta: 'servicios',
        permiso: 'clientes.ver_identidad',
        query: vi.listarRevisionesTitularEmpresaValidator,
        respuesta: { status: 200, descripcion: 'Revisiones', esquema: pagina(RevisionTitularEmpresa) },
        handler: (ctx, { query }) => {
            exigirNoIris(ctx)
            return listarRevisionesTitularEmpresa(query, empresasDeLaLista(ctx.empresa))
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/titulares-empresa/revisiones/:id',
        operacion: 'titularesEmpresaVerRevision',
        resumen:
            'Ver una revisión de titular empresa con el documento del representante (cada vista queda auditada)',
        descripcion: 'Solo con `clientes.ver_identidad`; nunca con el token de Iris (403).',
        etiqueta: 'servicios',
        permiso: 'clientes.ver_identidad',
        respuesta: { status: 200, descripcion: 'Revisión', esquema: RevisionTitularEmpresaDetalle },
        handler: async (ctx, { params }) => {
            exigirNoIris(ctx)
            const salida = await new VerRevisionTitularEmpresa().execute(
                { id: Number(params.id) },
                ctx.contextoAccion(),
            )
            if (salida.tipo !== 'datos') throw new ValidacionFallida([])
            return salida.revision
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/titulares-empresa/revisiones/:id/fotos/:parte',
        operacion: 'titularesEmpresaVerFotoRevision',
        resumen: 'Ver una foto del documento del representante en revisión (cada vista queda auditada)',
        descripcion:
            '`parte` = `frente` o `reverso`. Solo con `clientes.ver_identidad`; nunca con el token de Iris (403). Después ' +
            'de decidir, las fotos se borran (404).',
        etiqueta: 'servicios',
        permiso: 'clientes.ver_identidad',
        parametros: { parte: enumerado(['frente', 'reverso']) },
        respuesta: { status: 200, descripcion: 'Foto (JPEG o PNG)', contenido: 'image/*' },
        handler: async (ctx, { params }) => {
            exigirNoIris(ctx)
            const parte = String(params.parte)
            if (parte !== 'frente' && parte !== 'reverso') {
                throw new ValidacionFallida([{ field: 'parte', rule: 'enum', message: 'frente o reverso' }])
            }
            const salida = await new VerRevisionTitularEmpresa().execute(
                { id: Number(params.id), parte },
                ctx.contextoAccion(),
            )
            if (salida.tipo !== 'foto') throw new ValidacionFallida([])
            ctx.response.header('Content-Type', salida.mime)
            ctx.response.header('Cache-Control', 'private, no-store')
            ctx.response.header('X-Content-Type-Options', 'nosniff')
            return salida.contenido
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/titulares-empresa/revisiones/:id/aprobar',
        operacion: 'titularesEmpresaAprobar',
        resumen: 'Aprobar un cambio de titular a una empresa en revisión (contrato Iris 0.14.1)',
        descripcion:
            'Una persona del panel con `clientes.ver_identidad` aprueba al representante: el servicio pasa al cliente empresa ' +
            '(con varios candidatos, el `cliente_id` elegido) y su identidad queda registrada en la empresa. Emite ' +
            '`servicio.titular_cambiado` (`existente: true`, `tipo_titular: empresa`) y `cliente.identidad_registrada`. ' +
            '`422 servicio_no_pendiente`, `409 titular_ya_cambiado`, `422 candidato_no_valido`, `422 revision_no_pendiente`.',
        etiqueta: 'servicios',
        permiso: 'servicios.aprobar_titular_empresa',
        cuerpo: vi.aprobarTitularEmpresaValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Titular cambiado', esquema: TitularEmpresaAprobado },
        handler: async (ctx, { cuerpo, params }) => {
            exigirNoIris(ctx)
            return new AprobarTitularEmpresa().execute(
                { ...cuerpo, id: Number(params.id) },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/titulares-empresa/revisiones/:id/rechazar',
        operacion: 'titularesEmpresaRechazar',
        resumen: 'Rechazar un cambio de titular a una empresa en revisión (contrato Iris 0.14.1)',
        descripcion:
            'No cambia nada del servicio ni del cliente; se borran el documento y las fotos del representante. Persona del ' +
            'panel con `clientes.ver_identidad`.',
        etiqueta: 'servicios',
        permiso: 'servicios.rechazar_titular_empresa',
        cuerpo: vi.rechazarTitularEmpresaValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Revisión rechazada', esquema: RevisionTitularEmpresa },
        handler: async (ctx, { cuerpo, params }) => {
            exigirNoIris(ctx)
            return new RechazarTitularEmpresa().execute(
                { ...cuerpo, id: Number(params.id) },
                ctx.contextoAccion(),
            )
        },
    }),
]

export default instalacion
