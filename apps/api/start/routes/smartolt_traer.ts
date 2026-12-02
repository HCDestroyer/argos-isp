/*
|--------------------------------------------------------------------------
| «Traer configuración de SmartOLT» (A6; v2 aprobada por el PM el 1 dic 2026)
|--------------------------------------------------------------------------
|
| Lectura comparada, simular, traer (202 + seguimiento + reintentar), borrador, omitidos, historial
| y deshacer (`.claude/diseno/decisiones-pm.md`, pedidos 1 a 12). Solo a pedido: nada periódico.
|
*/
import { definirRuta, type Ruta } from '#shared/rutas'
import {
    Dinero,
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
import type { EsquemaJson } from '#shared/openapi/esquemas'
import * as v from '#integraciones/equipos/validators'
import { leerConfiguracion, listarOmitidos, verBorrador } from '#integraciones/equipos/smartolt_configuracion'
import { listarTraidas, verTraida } from '#integraciones/equipos/smartolt_traidas'
import { resumenDeshacer, simularDeshacer, simularTraida } from '#integraciones/equipos/smartolt_simular'
import AceptarTraidaSmartOlt from '#integraciones/equipos/actions/aceptar_traida_smartolt'
import ReintentarTraidaSmartOlt from '#integraciones/equipos/actions/reintentar_traida_smartolt'
import DeshacerTraidaSmartOlt from '#integraciones/equipos/actions/deshacer_traida_smartolt'
import GuardarBorradorSmartOlt, {
    DescartarBorradorSmartOlt,
} from '#integraciones/equipos/actions/guardar_borrador_smartolt'
import OmitirSiempreSmartOlt, { VolverASugerirSmartOlt } from '#integraciones/equipos/actions/omitir_smartolt'
import { leerInterfacesRouter } from '#integraciones/equipos/router_interfaces'
import { exigirAlcance } from '#core/acl'
import { verRouter } from '#network/consultas/routers'

const TIPOS_LECTURA = ['olt', 'puerto_pon', 'vlan', 'zona', 'plan']
const TIPOS_TRAIDA = ['olt', 'puerto_pon', 'vlan', 'zona', 'plan_perfil', 'plan_nuevo']
const ACCIONES = ['ligar', 'crear', 'adoptar', 'omitir']
const persona = nulable(objeto({ id: idEsquema, nombre: nulable(texto) }))
const conDescripcion = (e: EsquemaJson, description: string): EsquemaJson => ({ ...e, description })

const ElementoSmartOlt = definirEsquema(
    'ElementoConfiguracionSmartOlt',
    objeto({
        tipo: enumerado(TIPOS_LECTURA),
        smartolt_id: conDescripcion(
            texto,
            'OLT `id`; puerto `olt:board/port`; VLAN `olt:id`; zona `id`; plan `bajadaId:subidaId`',
        ),
        nombre: texto,
        huella: texto,
        smartolt: conDescripcion(
            jsonLibre,
            'Lo de SmartOLT. OLT: nombre, hardware, marca, modelo, ip, subscription_expired, onus. Puerto: olt_id, board, ' +
                'port, pon_type, descripcion, onus, identificador_argos (con el marco de la OLT). VLAN: olt_id, vlan, descripcion, ' +
                'scope. Zona: nombre. Plan: bajada y subida `{ id, nombre, kbps }`, presets[] `{ olt_id, olt_nombre, preset_id, ' +
                'preset_nombre, pon_type }`, olts_con_preset, olts_total',
        ),
        argos: objeto({
            estado: enumerado(['coincide', 'solo_smartolt', 'distinto', 'no_aplica']),
            id: nulable(idEsquema),
            nombre: nulable(texto),
            ligado: booleano,
            diferencias: lista(objeto({ campo: texto, smartolt: nulable(texto), argos: nulable(texto) })),
        }),
        recomendado: objeto({
            accion: enumerado(['ligar', 'crear', 'omitir', 'nada']),
            destino_id: nulable(idEsquema),
            motivo: texto,
            requiere_dato: nulable(enumerado(['precio', 'router', 'destino'])),
        }),
        plan: nulable(
            objeto({
                confianza: enumerado(['exacto', 'parecido', 'sin_pareja']),
                diferencia_pct: nulable({ type: 'number' }),
                precio_sugerido: nulable(
                    objeto({
                        monto: Dinero,
                        desde_planes: lista(
                            objeto({ id: idEsquema, nombre: texto, precio: Dinero, bajada_kbps: entero }),
                        ),
                    }),
                ),
                plan_sugerido: nulable(
                    objeto({
                        nombre: texto,
                        bajada_kbps: entero,
                        subida_kbps: entero,
                        bajada_limitada_kbps: entero,
                        subida_limitada_kbps: entero,
                    }),
                ),
            }),
        ),
        cambio_desde_borrador: nulable(enumerado(['nuevo', 'cambiado'])),
    }),
)

const ResumenCategoria = definirEsquema(
    'ResumenCategoriaSmartOlt',
    objeto({
        total: entero,
        ya: entero,
        nuevas: entero,
        distintas: entero,
        no_aplica: entero,
        ocultos: entero,
        frase: texto,
        recomendado: texto,
    }),
)

const BorradorSmartOlt = definirEsquema(
    'BorradorSmartOlt',
    objeto({
        instancia_id: idEsquema,
        paso: enumerado(['comparar', 'red', 'planes', 'revisar']),
        elecciones: lista(jsonLibre),
        empresa_id: nulable(idEsquema),
        lectura_id: nulable(idEsquema),
        huella: nulable(texto),
        guardado_por: persona,
        guardado_en: instante,
        version: entero,
    }),
)

const OmitidoSmartOlt = definirEsquema(
    'OmitidoSmartOlt',
    objeto({
        tipo: enumerado(TIPOS_LECTURA),
        smartolt_id: texto,
        nombre: nulable(texto),
        omitido_por: nulable(texto),
        omitido_en: instante,
    }),
)

const ConfiguracionSmartOlt = definirEsquema(
    'ConfiguracionSmartOlt',
    objeto({
        lectura_id: idEsquema,
        huella: conDescripcion(
            texto,
            'Se manda igual a traer y simular; si algo cambió en SmartOLT o en Argos: 409 `smartolt_cambio`. ' +
                'No cuenta los ocultos: «Omitir siempre» y «Volver a sugerir» no la cambian (la traída a medias ' +
                'sigue valiendo sin leer SmartOLT otra vez)',
        ),
        leido_en: instante,
        leido_por: conDescripcion(
            persona,
            'Quién pidió la lectura (para «Hoy 09:12 · Ana Castillo»); null si la leyó el sistema',
        ),
        llamadas: conDescripcion(
            entero,
            'Llamadas a SmartOLT de esta lectura (3 + 3 por OLT, de las 1,000 por hora)',
        ),
        instancia: objeto({
            id: idEsquema,
            nombre: texto,
            compartida: booleano,
            empresa_id: nulable(idEsquema),
        }),
        empresa_id: idEsquema,
        token_restringido: booleano,
        token_restringido_origen: nulable(enumerado(['cuenta', 'deteccion'])),
        presets_no_habilitados: lista(texto),
        categorias: objeto(Object.fromEntries(TIPOS_LECTURA.map((t) => [t, ResumenCategoria]))),
        olts: lista(ElementoSmartOlt),
        puertos_pon: lista(ElementoSmartOlt),
        vlans: lista(ElementoSmartOlt),
        zonas: lista(ElementoSmartOlt),
        planes: lista(ElementoSmartOlt),
        ocultos: lista(OmitidoSmartOlt),
        solo_argos: objeto({
            olts: lista(objeto({ id: idEsquema, nombre: texto })),
            puertos_pon: lista(objeto({ id: idEsquema, nombre: texto, olt_id: idEsquema })),
            planes: lista(objeto({ id: idEsquema, nombre: texto })),
        }),
        onus: objeto({
            total: entero,
            por_olt: lista(objeto({ smartolt_olt_id: texto, nombre: texto, onus: entero })),
        }),
        borrador: nulable(
            objeto({
                instancia_id: idEsquema,
                paso: enumerado(['comparar', 'red', 'planes', 'revisar']),
                elecciones: lista(jsonLibre),
                empresa_id: nulable(idEsquema),
                lectura_id: nulable(idEsquema),
                huella: nulable(texto),
                guardado_por: persona,
                guardado_en: instante,
                version: entero,
                desde_lectura: objeto({
                    nuevos: entero,
                    cambiados: entero,
                    quitados: entero,
                    frase: nulable(texto),
                }),
                elecciones_vigentes: entero,
                elecciones_descartadas: lista(objeto({ tipo: texto, smartolt_id: texto, motivo: texto })),
            }),
        ),
    }),
)

const LineaSimulada = objeto({
    tipo: enumerado(TIPOS_TRAIDA),
    smartolt_id: texto,
    nombre: texto,
    accion: enumerado(ACCIONES),
    destino: nulable(objeto({ id: idEsquema, nombre: nulable(texto) })),
    motivo: texto,
})

const ProblemaJsonEsquema = objeto(
    { type: texto, title: texto, status: entero, detail: texto, errors: lista(jsonLibre) },
    ['detail', 'errors'],
)

const SimulacionTraida = definirEsquema(
    'SimulacionTraidaSmartOlt',
    objeto({
        se_crea: lista(LineaSimulada),
        se_liga: lista(LineaSimulada),
        se_omite: lista(LineaSimulada),
        fallaria: lista({
            ...LineaSimulada,
            required: [...(LineaSimulada.required as string[]), 'causa', 'problema'],
            properties: {
                ...(LineaSimulada.properties as Record<string, EsquemaJson>),
                causa: nulable(texto),
                problema: nulable(ProblemaJsonEsquema),
            },
        }),
        falta_decidir: lista(
            objeto({ tipo: texto, smartolt_id: texto, nombre: texto, requiere_dato: texto, motivo: texto }),
        ),
        escribe_en_router: lista(
            objeto({ smartolt_id: texto, router_id: idEsquema, interfaz_padre: texto, vlan: entero }),
        ),
        por_olt: lista(
            objeto({
                smartolt_olt_id: texto,
                nombre: texto,
                hoy: objeto({
                    olt: nulable(objeto({ id: idEsquema, nombre: texto })),
                    puertos: entero,
                    vlans: entero,
                }),
                al_terminar: objeto({
                    olt: nulable(objeto({ id: nulable(idEsquema), nombre: texto })),
                    puertos: entero,
                    puertos_nuevos: entero,
                    vlans: entero,
                    vlans_nuevas: entero,
                }),
                onus_esperan: entero,
            }),
        ),
        total_cambios: entero,
        boton: conDescripcion(texto, 'El verbo y el número: «Traer 20 cambios»'),
    }),
)

const TraidaAceptada = definirEsquema(
    'TraidaSmartOltAceptada',
    objeto({ traida_id: idEsquema, estado: enumerado(['en_proceso']) }),
)

const ElementoTraida = objeto({
    elemento_id: idEsquema,
    tipo: enumerado(TIPOS_TRAIDA),
    smartolt_id: texto,
    nombre: nulable(texto),
    accion: enumerado(ACCIONES),
    estado: enumerado(['pendiente', 'hecho', 'fallido', 'omitido', 'deshecho']),
    resultado: nulable(
        objeto(
            {
                entidad_tipo: enumerado(['olt', 'puerto_pon', 'vlan', 'zona', 'plan']),
                entidad_id: entero,
                creado: booleano,
                ligado: booleano,
                externo_id: nulable(entero),
                smartolt_olt_ref_id: nulable(entero),
                perfiles_creados: lista(entero),
                plan_perfil: booleano,
                nota: nulable(texto),
            },
            ['smartolt_olt_ref_id', 'perfiles_creados', 'plan_perfil', 'nota'],
        ),
    ),
    causa: nulable(texto),
    reintentable: nulable(booleano),
    problema: nulable(ProblemaJsonEsquema),
    intentos: entero,
    conservado_motivo: nulable(texto),
})

const totales = objeto(
    Object.fromEntries(['pendiente', 'hecho', 'fallido', 'omitido', 'deshecho'].map((k) => [k, entero])),
)

const TraidaSmartOlt = definirEsquema(
    'TraidaSmartOlt',
    objeto({
        id: idEsquema,
        instancia_id: idEsquema,
        empresa_id: nulable(idEsquema),
        estado: enumerado(['en_proceso', 'terminada', 'con_fallos']),
        creada_por: persona,
        creada_en: instante,
        terminada_en: nulable(instante),
        deshecha_en: nulable(instante),
        deshecha_por: persona,
        totales,
        hecho: lista(ElementoTraida),
        fallido: lista(ElementoTraida),
        omitido: lista(ElementoTraida),
        pendiente: lista(ElementoTraida),
        deshecho: lista(ElementoTraida),
    }),
)

const ResumenTraida = definirEsquema(
    'ResumenTraidaSmartOlt',
    objeto({
        id: idEsquema,
        estado: enumerado(['en_proceso', 'terminada', 'con_fallos']),
        creada_por: persona,
        creada_en: instante,
        terminada_en: nulable(instante),
        deshecha_en: nulable(instante),
        deshecha_por: persona,
        totales,
        deshacer: objeto({
            posible: booleano,
            motivo_codigo: nulable(
                enumerado(['no_es_la_ultima', 'ya_deshecha', 'en_curso', 'nada_que_deshacer', 'en_uso']),
            ),
            motivo: nulable(texto),
            deshacibles: entero,
            conservados: entero,
        }),
    }),
)

const LineaDeshacer = objeto({
    elemento_id: idEsquema,
    tipo: enumerado(TIPOS_TRAIDA),
    smartolt_id: texto,
    nombre: nulable(texto),
    accion: enumerado(['eliminar', 'soltar']),
    entidad_tipo: texto,
    entidad_id: entero,
    motivo: nulable(texto),
})

const DeshacerTraida = definirEsquema(
    'DeshacerTraidaSmartOlt',
    objeto(
        {
            traida_id: idEsquema,
            deshechos: lista(LineaDeshacer),
            conservados: lista(LineaDeshacer),
            boton: texto,
        },
        ['boton'],
    ),
)

const InterfacesRouter = definirEsquema(
    'InterfacesRouter',
    objeto({
        router_id: idEsquema,
        interfaces: lista(
            objeto({
                nombre: texto,
                tipo: conDescripcion(texto, 'Tipo de RouterOS: `ether`, `sfp`, `vlan`, `bridge`, `bond`…'),
                deshabilitada: booleano,
                activa: conDescripcion(nulable(booleano), '`running` de RouterOS; null si no lo dice'),
                comentario: nulable(texto),
            }),
        ),
    }),
)

const etiqueta = 'integraciones'

const rutas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/routers/:id/interfaces',
        operacion: 'routersInterfacesLeer',
        resumen:
            'Interfaces del router, leídas ahora por su API REST (desplegable «Interfaz» de una VLAN nueva)',
        descripcion:
            'Un solo `GET /rest/interface` al router (no escribe nada), con su fila en `audit.red` ' +
            '(`operacion: interfaces_router`). Sin objetos dinámicos (sesiones `<pppoe-…>`), ordenadas por nombre. ' +
            'Router sin credenciales de la API REST o que no responde: `502 router_no_responde`. Mismo permiso que ' +
            'descubrir la red de acceso (`red_acceso.descubrir`: leer del router, no escribe).',
        etiqueta,
        permiso: 'red_acceso.descubrir',
        respuesta: { status: 200, descripcion: 'Interfaces del router', esquema: InterfacesRouter },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            exigirAlcance(ctx.alcance, { router: [id] })
            await verRouter(id)
            return leerInterfacesRouter(id, ctx.contextoAccion().requestId)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/instancias/:id/configuracion',
        operacion: 'smartoltConfiguracionLeer',
        resumen: 'Leer la configuración de SmartOLT y compararla con Argos (paso 1 del asistente)',
        descripcion:
            'Llama a SmartOLT ahora (solo a pedido; 3 + 3 por OLT llamadas: `get_olts`, `get_zones`, `get_speed_profiles` y, ' +
            'por OLT, puertos PON, VLAN y presets) y guarda la lectura (`lectura_id`, `huella`). Por elemento: lo de SmartOLT, ' +
            '`argos { estado, id, ligado, diferencias[] }`, `recomendado { accion, destino_id, motivo, requiere_dato }` y, en ' +
            'planes, `confianza`, `diferencia_pct` y `precio_sugerido`. Por categoría `{ total, ya, nuevas, distintas, no_aplica, ' +
            'ocultos, frase, recomendado }`. Los omitidos siempre van en `ocultos`. Con borrador, `cambio_desde_borrador` por ' +
            'elemento y `borrador.desde_lectura`. SmartOLT `403` → `403 smartolt_acceso_negado`; `429` → `429 smartolt_limite` ' +
            'con `retry_after` y `Retry-After`; sin respuesta → `502 smartolt_no_responde`; nunca datos a medias.',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        respuesta: { status: 200, descripcion: 'Configuración comparada', esquema: ConfiguracionSmartOlt },
        handler: async (ctx, { params }) => leerConfiguracion(ctx.contextoAccion(), Number(params.id)),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/instancias/:id/traer/simular',
        operacion: 'smartoltTraerSimular',
        resumen: 'Simular la traída: qué se crea, se liga y se omite, y cómo queda cada OLT (no guarda)',
        descripcion:
            'Mismo cuerpo que traer. Corre las acciones reales en una transacción que se revierte: «Se crea · Se liga · Se ' +
            'omite», lo que fallaría, lo que falta decidir (precio, router), las VLAN que se escriben en el MikroTik y la vista ' +
            'por OLT (hoy → al terminar, ONU que esperan la etapa 2). Mismos 409 y 422 que traer. No llama a SmartOLT ni al router.',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        cuerpo: v.traerConfiguracionValidator,
        respuesta: { status: 200, descripcion: 'Simulación', esquema: SimulacionTraida },
        handler: async (ctx, { cuerpo, params }) =>
            simularTraida(ctx.contextoAccion(), { ...cuerpo, instancia_id: Number(params.id) }),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/instancias/:id/traer',
        operacion: 'smartoltTraer',
        resumen: 'Traer la configuración elegida de SmartOLT a Argos (asíncrono)',
        descripcion:
            '`202 { traida_id, estado: en_proceso }`; el avance en `GET /integraciones/smartolt/traidas/:id`. Cada elemento pasa ' +
            'por su acción de dominio (`olts.crear`, puertos PON, `vlans.crear`, `red_acceso.adoptar`, `zonas.crear`, ' +
            '`planes.crear`, `smartolt.vincular_olt`, perfiles del plan) con su auditoría y su evento; un fallo no deshace lo ' +
            'demás. `409 smartolt_cambio` si la huella ya no coincide (nada se guardó: leer otra vez), `409 traida_en_curso`. ' +
            'Una VLAN nueva se escribe en el MikroTik solo con `router_id` e `interfaz_padre`. Lo no enviado se omite esta vez. ' +
            'Ids de SmartOLT en `core.ids_externos` (`smartolt:<instancia_id>`): repetir no duplica. Nunca escribe en SmartOLT.',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        cuerpo: v.traerConfiguracionValidator,
        idempotente: 'obligatoria',
        respuesta: { status: 202, descripcion: 'Traída aceptada', esquema: TraidaAceptada },
        handler: async (ctx, { cuerpo, params }) =>
            new AceptarTraidaSmartOlt().execute(
                { ...cuerpo, instancia_id: Number(params.id) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/traidas/:id',
        operacion: 'smartoltTraidasVer',
        resumen: 'Seguimiento de una traída: hecho, fallido (con causa y arreglo) y omitido',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        respuesta: { status: 200, descripcion: 'Traída', esquema: TraidaSmartOlt },
        handler: async (ctx, { params }) => verTraida(ctx.contextoAccion(), Number(params.id)),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/traidas/:id/reintentar',
        operacion: 'smartoltTraidasReintentar',
        resumen:
            'Reintentar lo que falló, todo o solo los elementos elegidos (opcional: otro nombre para lo que chocó)',
        descripcion:
            'Sin `elementos`, todo lo fallido («Reintentar lo que falló»); con `elementos` (ids de `fallido[].elemento_id`), ' +
            'solo esos (el «Reintentar» de cada fila): lo demás fallido se queda como está. `cambios` solo de los que se ' +
            'reintentan. `202`; 422 si un elemento no es de la traída o no falló; `409 traida_en_curso`, ' +
            '`traida_ya_deshecha` o `nada_que_reintentar`.',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        cuerpo: v.reintentarTraidaValidator,
        idempotente: true,
        respuesta: {
            status: 202,
            descripcion: 'Reintento aceptado',
            esquema: objeto({ traida_id: idEsquema, estado: enumerado(['en_proceso']), elementos: entero }),
        },
        handler: async (ctx, { cuerpo, params }) =>
            new ReintentarTraidaSmartOlt().execute(
                { ...cuerpo, traida_id: Number(params.id) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/instancias/:id/traidas',
        operacion: 'smartoltTraidasListar',
        resumen: 'Historial de traídas de la cuenta, con si la última aún se puede deshacer y por qué no',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        query: v.listarTraidasValidator,
        respuesta: { status: 200, descripcion: 'Página de traídas', esquema: pagina(ResumenTraida) },
        handler: async (ctx, { params, query }) => {
            const c = ctx.contextoAccion()
            return listarTraidas(c, Number(params.id), query, (t) => resumenDeshacer(c, t))
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/traidas/:id/deshacer/simular',
        operacion: 'smartoltTraidasDeshacerSimular',
        resumen: 'Qué se desharía de la última traída y qué se queda porque ya se usa (no guarda)',
        etiqueta,
        permiso: 'smartolt.deshacer_traida',
        respuesta: { status: 200, descripcion: 'Simulación del deshacer', esquema: DeshacerTraida },
        handler: async (ctx, { params }) => simularDeshacer(ctx.contextoAccion(), Number(params.id)),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/traidas/:id/deshacer',
        operacion: 'smartoltTraidasDeshacer',
        resumen: 'Deshacer la última traída mientras nada de lo creado se use',
        descripcion:
            'Elimina lo creado que nadie usa (una VLAN creada en el router se quita del router si ningún PPPoE la usa) y suelta ' +
            'lo ligado; lo que ya se usa se queda (`conservados[].motivo`). Nunca toca SmartOLT ni lo que ya estaba en Argos; ' +
            'la auditoría queda. `409 traida_no_es_la_ultima`, `traida_en_curso`, `traida_ya_deshecha`, `nada_que_deshacer`.',
        etiqueta,
        permiso: 'smartolt.deshacer_traida',
        idempotente: 'obligatoria',
        respuesta: { status: 200, descripcion: 'Traída deshecha', esquema: DeshacerTraida },
        handler: async (ctx, { params }) =>
            new DeshacerTraidaSmartOlt().execute({ traida_id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/instancias/:id/borrador',
        operacion: 'smartoltBorradorVer',
        resumen: 'La traída a medias de la cuenta (una por cuenta, con quién la guardó); 404 si no hay',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        respuesta: { status: 200, descripcion: 'Borrador', esquema: BorradorSmartOlt },
        handler: async (ctx, { params }) => verBorrador(ctx.contextoAccion(), Number(params.id)),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/integraciones/smartolt/instancias/:id/borrador',
        operacion: 'smartoltBorradorGuardar',
        resumen: 'Guardar y salir: la traída a medias (`version` 0 la primera vez; 409 si otro la guardó)',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        cuerpo: v.borradorSmartOltValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Borrador guardado', esquema: BorradorSmartOlt },
        handler: async (ctx, { cuerpo, params }) =>
            new GuardarBorradorSmartOlt().execute(
                {
                    ...cuerpo,
                    elecciones: cuerpo.elecciones as Array<Record<string, unknown>>,
                    instancia_id: Number(params.id),
                },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'delete',
        ruta: '/integraciones/smartolt/instancias/:id/borrador',
        operacion: 'smartoltBorradorDescartar',
        resumen: 'Descartar la traída a medias',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        respuesta: { status: 204, descripcion: 'Borrador descartado' },
        handler: async (ctx, { params }) => {
            await new DescartarBorradorSmartOlt().execute(
                { instancia_id: Number(params.id) },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/instancias/:id/omitidos',
        operacion: 'smartoltOmitidosListar',
        resumen: 'Lo que se omitió siempre en esta cuenta (no se vuelve a sugerir)',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        respuesta: { status: 200, descripcion: 'Omitidos', esquema: lista(OmitidoSmartOlt) },
        handler: async (ctx, { params }) => listarOmitidos(ctx.contextoAccion(), Number(params.id)),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/instancias/:id/omitidos',
        operacion: 'smartoltOmitidosAgregar',
        resumen: '«Omitir siempre» un elemento de SmartOLT (idempotente)',
        descripcion:
            'La lectura deja de sugerirlo y lo cuenta en `ocultos`. No cambia la `huella`: la lectura y el borrador ' +
            'siguen valiendo, así que el panel lo mueve a `ocultos` sin volver a leer SmartOLT; traer o simular con ' +
            'ese elemento elegido responde 422 (ya está oculto).',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        cuerpo: v.omitirSmartOltValidator,
        respuesta: { status: 200, descripcion: 'Omitido', esquema: objeto({ creado: booleano }) },
        handler: async (ctx, { cuerpo, params }) =>
            new OmitirSiempreSmartOlt().execute(
                { ...cuerpo, instancia_id: Number(params.id) },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'delete',
        ruta: '/integraciones/smartolt/instancias/:id/omitidos',
        operacion: 'smartoltOmitidosQuitar',
        resumen: '«Volver a sugerir» un elemento omitido siempre (`?tipo=&smartolt_id=`)',
        descripcion:
            'No cambia la `huella`: el elemento vuelve a la lectura que el panel ya tiene (con su `recomendado`, que no ' +
            'depende de los ocultos) sin leer SmartOLT otra vez.',
        etiqueta,
        permiso: 'smartolt.traer_configuracion',
        query: v.volverASugerirValidator,
        respuesta: { status: 200, descripcion: 'Resultado', esquema: objeto({ quitado: booleano }) },
        handler: async (ctx, { query, params }) =>
            new VolverASugerirSmartOlt().execute(
                { ...query, instancia_id: Number(params.id) },
                ctx.contextoAccion(),
            ),
    }),
]

export default rutas
