/*
|--------------------------------------------------------------------------
| Conector Nodo (plataforma IPTV) por empresa (A6, N-A1)
|--------------------------------------------------------------------------
|
| `contratos/nodo-iptv.md` §3 y §4.1. La configuración es de la empresa activa (`X-Empresa-Id`). Las
| rutas `/iptv/*` que llama Nodo son de A1 (N-A4) y declaran `firmaNodo: true`.
|
*/
import db from '@adonisjs/lucid/services/db'
import { definirRuta, type Ruta } from '#shared/rutas'
import {
    booleano,
    definirEsquema,
    entero,
    enumerado,
    id as idEsquema,
    instante,
    jsonLibre,
    lista,
    nulable,
    objeto,
    pagina,
    texto,
} from '#shared/openapi/esquemas'
import { paginar } from '#shared/paginacion'
import { exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import * as v from '#integraciones/nodo/validators'
import ConfigurarNodo from '#integraciones/nodo/actions/configurar_nodo'
import ProbarNodo from '#integraciones/nodo/actions/probar_nodo'
import ReintentarEnvioNodo from '#integraciones/nodo/actions/reintentar_envio_nodo'
import {
    TABLA_CONCILIACIONES_NODO,
    conciliarEmpresaNodo,
    conNombresConciliaciones,
    vistaConciliacion,
    type FilaConciliacionNodo,
} from '#integraciones/nodo/conciliacion'
import { vistaConectorNodo } from '#integraciones/nodo/panel'
import { TABLA_ENVIOS_NODO, vistaEnvio, type FilaEnvioNodo } from '#integraciones/nodo/envios'
import { leerGruposCanalesNodo } from '#integraciones/nodo/cliente'
import { conNombres, filtroNombres } from '#integraciones/nodo/nombres'

const mascara = nulable(enumerado(['***']))

/** ◆2 del diseño «Configuración de TV»: nombres para no leer cada servicio aparte (opcionales). */
const camposNombres = {
    servicio_codigo: {
        ...nulable(texto),
        description: 'Código del servicio (`S-000412`); null si ya no existe',
    },
    servicio_nombre: { ...nulable(texto), description: 'Nombre del servicio («Casa»), si tiene' },
    cliente_id: nulable(idEsquema),
    cliente_nombre: { ...nulable(texto), description: 'Nombre del titular del servicio' },
    plan_nombre: {
        ...nulable(texto),
        description:
            'Nombre del plan: el de `plan_id` si la fila lo trae; si no, el plan actual del servicio',
    },
}
const nombresOpcionales = Object.keys(camposNombres)

const propiedadesConector = {
    empresa_id: idEsquema,
    activo: booleano,
    url_base: nulable(texto),
    token: mascara,
    secreto_salida: { ...mascara, description: 'Secreto de Nodo con el que Argos firma (`***` o null)' },
    secreto_entrada: {
        ...mascara,
        description: 'Secreto de Argos con el que valida las firmas de Nodo (`***` o null)',
    },
    operativo: { ...booleano, description: 'Encendido, con URL, token y secreto, y la última prueba en ok' },
    probado_en: nulable(instante),
    prueba_ok: nulable(booleano),
    prueba_error: nulable(texto),
    prueba_latencia_ms: nulable(entero),
    comparten: {
        ...lista(objeto({ empresa_id: idEsquema, nombre: texto })),
        description: 'Otras empresas que apuntan al mismo Nodo (misma URL) y el usuario puede ver',
    },
    comparten_total: { ...entero, description: 'Cuántas otras empresas comparten este Nodo (todas)' },
    envios: objeto({ pendientes: entero, rechazados: entero, fallidos: entero }),
    version: { ...entero, description: '0 = nunca guardado' },
}

const ConectorNodo = definirEsquema('ConectorNodo', objeto(propiedadesConector))

const ConectorNodoGuardado = definirEsquema(
    'ConectorNodoGuardado',
    objeto({
        ...propiedadesConector,
        secreto_entrada_nuevo: {
            ...nulable(texto),
            description:
                'Secreto para validar las firmas de Nodo, en claro solo cuando se acaba de generar (se copia a Nodo); después `***`',
        },
    }),
)

const PruebaNodo = definirEsquema(
    'PruebaNodo',
    objeto({
        ok: booleano,
        latencia_ms: nulable(entero),
        error: nulable(texto),
        grupos_canales: nulable(entero),
        config: ConectorNodo,
    }),
)

const EnvioNodo = definirEsquema(
    'EnvioNodo',
    objeto(
        {
            id: idEsquema,
            empresa_id: idEsquema,
            operacion: enumerado([
                'abonado_guardar',
                'abonado_estado',
                'abonado_credenciales',
                'abonado_eliminar',
                'paquete_guardar',
            ]),
            metodo: texto,
            ruta: texto,
            servicio_id: nulable(idEsquema),
            plan_id: nulable(idEsquema),
            version: nulable(entero),
            webhook_id: { ...texto, description: '`X-Webhook-Id` = `Idempotency-Key` de la llamada' },
            cuerpo: {
                ...nulable(jsonLibre),
                description: 'Lo que se manda, con la contraseña de TV como `***`',
            },
            estado: enumerado(v.ESTADOS_ENVIO_NODO),
            intentos: entero,
            proximo_intento_en: nulable(instante),
            ultimo_status: nulable(entero),
            ultimo_codigo: { ...nulable(texto), description: '`code` del problem+json de Nodo' },
            ultimo_error: nulable(texto),
            enviado_en: nulable(instante),
            reintentos_manuales: entero,
            reintentable: { ...booleano, description: 'Rechazada o fallida: se ofrece «Reintentar»' },
            created_at: instante,
            ...camposNombres,
        },
        nombresOpcionales,
    ),
)

const GrupoCanalesNodo = definirEsquema('GrupoCanalesNodo', {
    ...objeto(
        {
            id: { type: ['string', 'integer'] },
            nombre: texto,
            canales: {
                ...nulable(entero),
                description:
                    'Cuántos canales tiene el grupo, si Nodo lo informa en su catálogo (`canales` numérico o lista); ' +
                    'null si no lo trae',
            },
        },
        ['canales'],
    ),
    additionalProperties: true,
})

const contador = (descripcion: string) => ({ ...entero, description: descripcion })

const ConciliacionNodo = definirEsquema(
    'ConciliacionNodo',
    objeto(
        {
            id: idEsquema,
            empresa_id: idEsquema,
            origen: enumerado(['programado', 'manual']),
            estado: {
                ...enumerado(['en_curso', 'completa', 'con_fallos', 'interrumpida']),
                description:
                    '`en_curso` mientras recorre (los contadores suben lote a lote); `con_fallos`: Nodo no respondió o rechazó ' +
                    'la lectura de algún servicio; `interrumpida`: se cortó a media corrida (los lotes hechos quedan hechos)',
            },
            revisados: contador('Servicios con IPTV revisados'),
            iguales: contador('Nodo tenía lo mismo que Argos'),
            reenviados: contador('Se encoló otra vez su estado completo (incluye los `creados`)'),
            creados: contador('Servicios con IPTV sin credenciales de TV: se generaron y se dio el alta'),
            en_cola: contador('Tenían una llamada pendiente a Nodo: la cola los pone al día'),
            contrasena_en_nodo: contador(
                'Nodo no los tiene y la contraseña la puso Nodo: no se reenvían (hace falta «Restablecer»)',
            ),
            fallidos: contador('Nodo no respondió o rechazó la lectura'),
            solo_en_nodo: contador('Eliminados en Argos que Nodo aún tiene: no se tocan'),
            ejemplos: {
                ...lista(
                    objeto(
                        {
                            servicio_id: idEsquema,
                            resultado: enumerado([
                                'reenviado',
                                'creado',
                                'en_cola',
                                'contrasena_en_nodo',
                                'fallido',
                                'solo_en_nodo',
                            ]),
                            diferencias: {
                                ...lista(texto),
                                description:
                                    'Campos distintos: `estado`, `aviso_mora`, `plan_id`, `nombre`, `contacto`, `zona` o `no_existe`',
                            },
                            detalle: nulable(texto),
                            ...camposNombres,
                        },
                        nombresOpcionales,
                    ),
                ),
                description: 'Hasta 20 servicios con algo que contar (nunca los iguales)',
            },
            lotes: contador('Lotes ya aplicados, cada uno en su propia transacción'),
            total: {
                ...nulable(entero),
                description:
                    'Servicios con IPTV que la corrida va a revisar (avance = `revisados / total`); se fija al empezar a ' +
                    'recorrer. null en corridas anteriores o antes de contar',
            },
            lotes_total: {
                ...nulable(entero),
                description:
                    'Lotes que va a aplicar (avance = `lotes / lotes_total`); null igual que `total`',
            },
            error: { ...nulable(texto), description: 'Por qué se interrumpió (sin secretos)' },
            usuario_id: {
                ...nulable(idEsquema),
                description: 'Quien pulsó «Conciliar ahora»; null en el cron',
            },
            iniciada_en: instante,
            terminada_en: { ...nulable(instante), description: 'null mientras está en curso' },
        },
        ['total', 'lotes_total'],
    ),
)

const rutas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/nodo',
        operacion: 'nodoVer',
        resumen: 'Conector con Nodo (IPTV) de la empresa activa, sin secretos',
        descripcion:
            'Uno por empresa. Token y secretos como `***` (o null). `comparten`: otras empresas con la misma URL ' +
            '(comparten el espacio del usuario de TV). `envios`: llamadas pendientes, rechazadas y fallidas. `version` 0 = ' +
            'nunca guardado.',
        etiqueta: 'integraciones',
        permiso: 'nodo.ver',
        respuesta: { status: 200, descripcion: 'Conector', esquema: ConectorNodo },
        handler: async (ctx) => {
            const contexto = ctx.contextoAccion()
            return vistaConectorNodo(exigirEmpresaActivaDelContexto(contexto), contexto)
        },
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/integraciones/nodo',
        operacion: 'nodoConfigurar',
        resumen: 'Guardar el conector con Nodo (IPTV) de la empresa activa',
        descripcion:
            'Token y secreto de salida: omitido = se conserva, null = se borra, texto = se reemplaza; se guardan cifrados y ' +
            'nunca vuelven. El secreto de entrada lo genera Argos al primer guardado o con `regenerar_secreto_entrada` y ' +
            'vuelve una sola vez en `secreto_entrada_nuevo`. Cambiar URL, token o secreto de salida borra la última prueba. ' +
            '`activo: true` exige URL, token y secreto de salida (422). `version` 0 la primera vez; desactualizada: 409. ' +
            'Emite `nodo.config_cambiada`.',
        etiqueta: 'integraciones',
        permiso: 'nodo.configurar',
        cuerpo: v.configurarNodoValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Conector guardado', esquema: ConectorNodoGuardado },
        handler: async (ctx, { cuerpo }) => new ConfigurarNodo().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/nodo/probar',
        operacion: 'nodoProbar',
        resumen: 'Probar la conexión con Nodo (configuración guardada de la empresa activa)',
        descripcion:
            '`GET /integracion/grupos-canales` en Nodo con el token y la firma de Argos, aunque el conector esté apagado. ' +
            'Guarda el resultado y no falla si Nodo no responde: devuelve su error.',
        etiqueta: 'integraciones',
        permiso: 'nodo.probar',
        respuesta: { status: 200, descripcion: 'Resultado de la prueba', esquema: PruebaNodo },
        handler: async (ctx) => new ProbarNodo().execute({}, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/nodo/envios',
        operacion: 'nodoListarEnvios',
        resumen: 'Llamadas de Argos a Nodo de la empresa activa (las más nuevas primero)',
        descripcion:
            'Cola de §4.1: `pendiente` (sale o espera su reintento: 1 min, 5 min, 30 min, 2 h, 12 h), `enviado` (2xx), ' +
            '`rechazado` (4xx de Nodo, con su `code`), `fallido` (agotó los reintentos) o `descartado` (conector apagado al ' +
            'entregar). Las rechazadas y fallidas llevan `reintentable: true`. `estado` acepta varios separados por coma ' +
            '(`rechazado,fallido` = «Por revisar»); `q` busca por código o nombre del servicio, titular o plan. Cada fila trae el código y nombre del servicio, el titular y el plan. ' +
            'Nunca la contraseña de TV.',
        etiqueta: 'integraciones',
        permiso: 'nodo.ver',
        query: v.listarEnviosNodoValidator,
        respuesta: { status: 200, descripcion: 'Página de llamadas', esquema: pagina(EnvioNodo) },
        handler: async (ctx, { query }) => {
            const empresaId = exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            const consulta = db
                .from(TABLA_ENVIOS_NODO)
                .where('empresa_id', empresaId)
                .if(query.estado?.length, (q) => q.whereIn('estado', query.estado!))
                .if(query.servicio_id, (q) => q.where('servicio_id', query.servicio_id!))
                .if(query.plan_id, (q) => q.where('plan_id', query.plan_id!))
                .if(query.q, (q) => q.whereRaw(...filtroNombres(TABLA_ENVIOS_NODO, query.q!)))
                .select('*')
            const r = await paginar<FilaEnvioNodo>(consulta, query)
            return { data: await conNombres(r.data.map(vistaEnvio)), nextCursor: r.nextCursor }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/nodo/envios/:id/reintentar',
        operacion: 'nodoReintentarEnvio',
        resumen: 'Volver a mandar una llamada a Nodo rechazada o fallida',
        descripcion:
            'Vuelve a la cola desde cero con un `X-Webhook-Id` nuevo, el mismo cuerpo y la misma `version` (si ya llegó ' +
            'otra más nueva, Nodo la descarta sin cambiar nada). Pendiente, enviada o descartada: `422 envio_no_reintentable`.',
        etiqueta: 'integraciones',
        permiso: 'nodo.reintentar_envio',
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Llamada otra vez en la cola', esquema: EnvioNodo },
        handler: async (ctx, { params }) => {
            const envio = await new ReintentarEnvioNodo().execute(
                { id: Number(params.id) },
                ctx.contextoAccion(),
            )
            const [conNombre] = await conNombres([envio])
            return conNombre
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/nodo/grupos-canales',
        operacion: 'nodoGruposCanales',
        resumen: 'Catálogo de grupos de canales de Nodo (para armar un plan de IPTV, §5)',
        descripcion:
            'Lo lee en el momento de `GET /integracion/grupos-canales` del Nodo de la empresa activa. Conector apagado: ' +
            '`503 nodo_no_configurado`; Nodo sin respuesta, 5xx, 408 o 429: `502 nodo_no_disponible`; otro 4xx: ' +
            '`502 nodo_rechazo`.',
        etiqueta: 'integraciones',
        permiso: 'nodo.ver',
        respuesta: {
            status: 200,
            descripcion: 'Grupos de canales',
            esquema: objeto({ data: lista(GrupoCanalesNodo) }),
        },
        handler: async (ctx) => ({
            data: await leerGruposCanalesNodo(exigirEmpresaActivaDelContexto(ctx.contextoAccion())),
        }),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/nodo/conciliar',
        operacion: 'nodoConciliar',
        resumen: 'Conciliar ahora los servicios con IPTV de la empresa activa con Nodo (§8)',
        descripcion:
            'Por lotes (`NODO_CONCILIAR_LOTE`, 100): lee cada servicio con IPTV en Nodo (`GET /integracion/abonados/{servicio_id}`), lo compara con lo que Argos ' +
            'espera y, donde difiere, encola otra vez su estado completo. Un servicio que Nodo no tiene se da de alta con ' +
            'credenciales, salvo que la contraseña la haya puesto Nodo. Nunca borra nada en Nodo y no toca sus abonados ' +
            'propios. Responde la corrida. Conector apagado: `503 nodo_no_configurado`; otra corrida en curso: ' +
            '`409 conciliacion_en_curso`.',
        etiqueta: 'integraciones',
        permiso: 'nodo.conciliar',
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Corrida de conciliación', esquema: ConciliacionNodo },
        handler: async (ctx) => {
            const contexto = ctx.contextoAccion()
            return conciliarEmpresaNodo(
                { empresa_id: exigirEmpresaActivaDelContexto(contexto), origen: 'manual' },
                contexto,
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/nodo/conciliaciones',
        operacion: 'nodoListarConciliaciones',
        resumen: 'Corridas de conciliación con Nodo de la empresa activa (las más nuevas primero)',
        descripcion:
            'Cada corrida (cron nocturno o «Conciliar ahora») con sus contadores y hasta 20 ejemplos. Con `nodo.ver` o ' +
            '`nodo.conciliar`.',
        etiqueta: 'integraciones',
        permiso: 'nodo.ver',
        permisosAlternos: ['nodo.conciliar'],
        query: v.listarConciliacionesNodoValidator,
        respuesta: { status: 200, descripcion: 'Página de corridas', esquema: pagina(ConciliacionNodo) },
        handler: async (ctx, { query }) => {
            const empresaId = exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            const consulta = db.from(TABLA_CONCILIACIONES_NODO).where('empresa_id', empresaId).select('*')
            const r = await paginar<FilaConciliacionNodo>(consulta, query)
            return {
                data: await conNombresConciliaciones(r.data.map(vistaConciliacion)),
                nextCursor: r.nextCursor,
            }
        },
    }),
]

export default rutas
