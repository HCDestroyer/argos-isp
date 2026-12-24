/*
|--------------------------------------------------------------------------
| Equipos del cliente y bienvenida (A6): contrato Iris 0.9.0 §12
|--------------------------------------------------------------------------
|
| A32 (aprovisionar), A33 (estado del equipo), A35 (Wi-Fi) y A37 (reenviar la bienvenida), con
| SmartOLT (varias instancias) y el ACS (GenieACS, uno por empresa) (`#integraciones/equipos`), y la
| configuración de cada uno por separado (`/integraciones/smartolt/*`, `/integraciones/acs`).
|
*/
import type { HttpContext } from '@adonisjs/core/http'
import { definirRuta, type Ruta } from '#shared/rutas'
import {
    definirEsquema,
    pagina,
    enumerado,
    id as idEsquema,
    instante,
    lista,
    nulable,
    objeto,
    texto,
    booleano,
    entero,
} from '#shared/openapi/esquemas'
import { NoEncontrado, Problema } from '#shared/errores'

const numero = { type: 'number' }
import { exigirAccesoEmpresa, exigirEmpresaActivaDelContexto } from '#shared/empresa_activa'
import { CabeceraIrisRequerida, exigirActorIris } from '#integraciones/iris/atencion'
import * as v from '#integraciones/equipos/validators'
import { estadoEquipo, gestionEquipoServicio } from '#integraciones/equipos/equipos'
import { exigirServicio } from '#core/acceso_empresa'
import AprovisionarServicio from '#integraciones/equipos/actions/aprovisionar_servicio'
import ReintentarPasoIptv from '#integraciones/equipos/actions/reintentar_paso_iptv'
import { conIptvEnCuerpo } from '#core/iptv_aprovisionamiento'
import CambiarWifiServicio from '#integraciones/equipos/actions/cambiar_wifi_servicio'
import ConfigurarAcs from '#integraciones/equipos/actions/configurar_acs'
import ProbarAcs from '#integraciones/equipos/actions/probar_acs'
import { vistaAcs } from '#integraciones/equipos/acs'
import CrearInstanciaSmartOlt from '#integraciones/equipos/actions/crear_instancia_smartolt'
import EditarInstanciaSmartOlt from '#integraciones/equipos/actions/editar_instancia_smartolt'
import EliminarInstanciaSmartOlt from '#integraciones/equipos/actions/eliminar_instancia_smartolt'
import ProbarInstanciaSmartOlt from '#integraciones/equipos/actions/probar_instancia_smartolt'
import VincularOltSmartOlt from '#integraciones/equipos/actions/vincular_olt_smartolt'
import {
    instanciaVisible,
    leerFilaInstancia,
    listarInstancias,
    verInstancia,
} from '#integraciones/equipos/smartolt_instancias'
import {
    iniciadoPor,
    leerAprovisionamiento,
    vistaAprovisionamiento,
    vistaAprovisionamientoAjeno,
} from '#integraciones/equipos/aprovisionamientos'
import { exigeCapacidades, exigirCapacidad, exigirServicioIris } from '#integraciones/equipos/capacidades'
import { esTokenIris } from '#integraciones/iris/atencion'
import ReenviarBienvenida from '#notify/actions/reenviar_bienvenida'
import { cortesManualesDe } from '#integraciones/equipos/cortes_manuales'
import { diagnosticoTr069, hostsDelEquipo } from '#integraciones/equipos/tr069'
import { presetsDeOlt } from '#integraciones/equipos/smartolt_configuracion'
import CambiarWifiEquipo from '#integraciones/equipos/actions/cambiar_wifi_equipo'
import ReiniciarEquipo from '#integraciones/equipos/actions/reiniciar_equipo'
import RestaurarEquipo from '#integraciones/equipos/actions/restaurar_equipo'
import ReaplicarEquipo from '#integraciones/equipos/actions/reaplicar_equipo'
import CambiarClaveOnu from '#integraciones/equipos/actions/cambiar_clave_onu'
import ReaprovisionarEquipo from '#integraciones/equipos/actions/reaprovisionar_equipo'
import DesaprovisionarEquipo from '#integraciones/equipos/actions/desaprovisionar_equipo'
import CambiarLimitesSenal from '#integraciones/equipos/actions/cambiar_limites_senal'
import RestablecerLimitesSenal from '#integraciones/equipos/actions/restablecer_limites_senal'
import { limitesDeEmpresa, TECNOLOGIAS_SENAL } from '#integraciones/equipos/limites_senal'
import { diagnosticoInalambrico } from '#integraciones/equipos/inalambrico'
import SincronizarTiposOnuSmartOlt from '#integraciones/equipos/actions/sincronizar_tipos_onu_smartolt'
import { listarEquiposOnu, tiposDeInstancia } from '#integraciones/equipos/tipos_onu'
import { exigirBajoLimite, claveLimite } from '#core/limite_ventana'
import { catvDeServicio, modelosCatvDeEmpresa, modelosVistosSinRuta } from '#integraciones/equipos/catv'
import { acsDeEmpresa } from '#integraciones/equipos/acs'
import { clasesDeProducto } from '#integraciones/equipos/genieacs'
import { ErrorEquipos } from '#integraciones/equipos/http'
import ReintentarCatv from '#integraciones/equipos/actions/reintentar_catv'
import GuardarModeloCatvAcs from '#integraciones/equipos/actions/guardar_modelo_catv_acs'
import EliminarModeloCatvAcs from '#integraciones/equipos/actions/eliminar_modelo_catv_acs'
import ProbarModeloCatvAcs from '#integraciones/equipos/actions/probar_modelo_catv_acs'

/** Respaldo del corte de cable avisado a Iris (lote T3a, contrato Iris 0.15.0 §13.2). */
const CorteManual = definirEsquema(
    'CorteManual',
    objeto({
        solicitud_id: idEsquema,
        servicio_id: idEsquema,
        empresa_id: idEsquema,
        accion: enumerado(['corte', 'reconexion']),
        causa: {
            ...enumerado([
                'sin_onu',
                'instancia_no_operativa',
                'smartolt_fallo',
                'catv_no_soportado',
                'acs_sin_parametro',
                'acs_fallo',
            ]),
            description:
                '`acs_sin_parametro` (el ACS conoce el equipo pero su modelo no tiene la ruta TR-069 del CATV) y `acs_fallo` ' +
                '(el ACS agotó sus intentos) son de T3c; a Iris salen tal cual con su marca `corte_manual_causas_acs` (0.16.2) y, sin ella, como ' +
                '`catv_no_soportado` y `smartolt_fallo`',
        },
        estado: {
            ...enumerado([
                'solicitada',
                'en_curso',
                'resuelta',
                'cancelada',
                'no_realizada',
                'sin_iris',
                'sin_respuesta',
                'cancelacion_pedida',
            ]),
            description:
                'Lo último que dijo Iris; `sin_iris` sin un Iris ≥ 0.15.0 con la marca `corte_manual`; `sin_respuesta` ' +
                'a las 24 h sin `en_curso` (no es terminal); `cancelacion_pedida` mientras Iris no confirma la cancelación',
        },
        motivo_codigo: nulable(enumerado(['sin_acceso', 'equipo_no_encontrado', 'otro'])),
        referencia: { ...nulable(texto), description: 'Número de la orden (o ticket) en Iris' },
        referencia_tipo: nulable(enumerado(['orden', 'ticket'])),
        solicitada_en: instante,
        cancelada_en: nulable(instante),
        resuelta_en: nulable(instante),
    }),
)

/** Una orden de corte o reconexión del CATV (lotes T3b y T3c). */
const OrdenCatv = definirEsquema(
    'OrdenCatv',
    objeto({
        orden_id: idEsquema,
        via: enumerado(['smartolt', 'acs']),
        accion: enumerado(['cortar', 'reconectar']),
        estado: {
            ...enumerado(['pendiente', 'en_curso', 'aplicado', 'fallido', 'cancelada', 'derivada']),
            description:
                '`en_curso`: SmartOLT la aceptó y falta confirmarla; `derivada`: no se pudo por esa vía y pasó a la ' +
                'siguiente o al respaldo a Iris; `fallido`: intentos agotados (también pide el respaldo)',
        },
        origen: enumerado(['estado_cambiado', 'reintento', 'cambio_via', 'cambio_tipo']),
        intentos: entero,
        error: nulable(texto),
        proximo_intento_en: nulable(instante),
        enviado_en: nulable(instante),
        aplicado_en: nulable(instante),
        solicitud_respaldo_id: nulable(idEsquema),
        creada_en: instante,
    }),
)

const CatvServicio = definirEsquema(
    'CatvServicio',
    objeto({
        servicio_id: idEsquema,
        cable: {
            ...booleano,
            description: 'El servicio tiene el componente cable (en un mixto, solo esa parte)',
        },
        estado: {
            ...nulable(enumerado(['habilitado', 'deshabilitado', 'no_soportado'])),
            description: 'Lo último que confirmó SmartOLT o el ACS; null = no se sabe',
        },
        estado_en: nulable(instante),
        via: {
            ...nulable(enumerado(['smartolt', 'acs', 'respaldo'])),
            description:
                'Por dónde se cortaría ahora (SmartOLT, el ACS o el respaldo a Iris); null sin cable',
        },
        causa_respaldo: nulable(
            enumerado([
                'sin_onu',
                'instancia_no_operativa',
                'smartolt_fallo',
                'catv_no_soportado',
                'acs_sin_parametro',
                'acs_fallo',
            ]),
        ),
        modelo: nulable(texto),
        modelo_con_ruta_acs: booleano,
        ultima_orden: nulable(OrdenCatv),
        respaldo: nulable(CorteManual),
        puede_reintentar: booleano,
    }),
)

const ModeloCatvAcs = definirEsquema(
    'ModeloCatvAcs',
    objeto(
        {
            id: idEsquema,
            empresa_id: idEsquema,
            modelo: texto,
            ruta: texto,
            valor_encendido: texto,
            valor_apagado: texto,
            tipo_valor: enumerado(['xsd:boolean', 'xsd:unsignedInt', 'xsd:int', 'xsd:string']),
            nota: nulable(texto),
            probado_en: nulable(instante),
            prueba_ok: nulable(booleano),
            prueba_error: nulable(texto),
            prueba_valor: nulable(texto),
            version: entero,
            servicios_cable: {
                ...entero,
                description:
                    'Servicios de cable (con el componente `cable`, no retirados) de la empresa con una ONU de este modelo: ' +
                    'los que dejan de cortarse solos si se quita la ruta. Solo en la lista',
            },
        },
        ['servicios_cable'],
    ),
)

const camposPruebaCatv = {
    ok: booleano,
    dispositivo: nulable(texto),
    valor: nulable(texto),
    estado: nulable(enumerado(['encendido', 'apagado', 'otro'])),
    escribible: nulable(booleano),
    en_vivo: booleano,
    error: nulable(texto),
    clase_producto: {
        ...nulable(texto),
        description: 'Clase de producto del equipo leído en el ACS (para ver si coincide con el modelo)',
    },
}

const PruebaModeloCatv = definirEsquema(
    'PruebaModeloCatv',
    objeto({ ...camposPruebaCatv, modelo: ModeloCatvAcs }, ['clase_producto']),
)

const PruebaRutaCatv = definirEsquema('PruebaRutaCatv', objeto(camposPruebaCatv, ['clase_producto']))

const ModeloVistoAcs = definirEsquema(
    'ModeloVistoAcs',
    objeto({
        modelo: { ...texto, description: 'Clase de producto (`_ProductClass`) tal como la informa el ACS' },
        fabricante: nulable(texto),
        equipos: { ...entero, description: 'Equipos de esa clase en el ACS (de la muestra leída)' },
        servicios_cable: {
            ...entero,
            description: 'Servicios de cable no retirados de la empresa con una ONU de ese modelo',
        },
    }),
)

const EstadoEquipo = definirEsquema(
    'EstadoEquipo',
    objeto(
        {
            servicio_id: idEsquema,
            tecnologia: enumerado(['ftth', 'wireless']),
            tipo: enumerado(['ont', 'cpe_wireless', 'router_tr069']),
            serie: nulable(texto),
            mac: nulable(texto),
            modelo: nulable(texto),
            en_linea: booleano,
            senal: nulable({ type: 'object', additionalProperties: { type: 'number' } }),
            firmware: nulable(texto),
            ultimo_contacto: nulable(instante),
            fuente: enumerado(['smartolt', 'acs']),
            ssid: nulable(texto),
            leido_en: instante,
        },
        ['tipo', 'serie', 'mac', 'modelo', 'firmware', 'fuente', 'ssid'],
    ),
)

const AprovisionamientoAceptado = definirEsquema(
    'AprovisionamientoAceptado',
    objeto({ aprovisionamiento_id: idEsquema, estado: enumerado(['en_proceso', 'listo', 'fallido']) }),
)

const Aprovisionamiento = definirEsquema(
    'Aprovisionamiento',
    objeto(
        {
            aprovisionamiento_id: idEsquema,
            servicio_id: idEsquema,
            empresa_id: idEsquema,
            origen_tipo: nulable(texto),
            origen_id: nulable(texto),
            iniciado_por: enumerado(['argos', 'iris']),
            estado: enumerado(['en_proceso', 'listo', 'fallido']),
            pasos: lista(
                objeto({
                    paso: enumerado(['ip', 'equipo', 'wifi', 'activacion', 'iptv']),
                    estado: enumerado(['pendiente', 'hecho', 'fallido', 'no_aplica']),
                    en: nulable(instante),
                }),
            ),
            causa: nulable(texto),
            reintentable: booleano,
            detalle: nulable(texto),
            servicio_estado: texto,
            equipo: objeto({
                tipo: {
                    ...nulable(enumerado(['ont', 'cpe_wireless', 'router_tr069'])),
                    description:
                        'null solo en el paso Nodo de `activar-instalacion` (0.17.0) cuando Argos no conoce el equipo del servicio',
                },
                serie: nulable(texto),
                mac: nulable(texto),
                unidad_id: nulable(idEsquema),
                modelo: nulable(texto),
                gestionado: booleano,
            }),
            senal: nulable(
                objeto({ rx_dbm: nulable({ type: 'number' }), tx_dbm: nulable({ type: 'number' }) }),
            ),
            tipo: {
                ...enumerado(['instalacion', 'iptv']),
                description:
                    '0.17.0: `iptv` = reintento solo del paso Nodo (sin ONU, comodato ni activación)',
            },
            iptv: {
                ...nulable(
                    objeto({
                        usuario: nulable(texto),
                        estado: nulable(texto),
                        equipos: lista(
                            objeto({
                                equipo_id: texto,
                                mac: nulable(texto),
                                serie: nulable(texto),
                                modo: nulable(enumerado(['stb', 'app'])),
                                tipo: nulable(texto),
                            }),
                        ),
                    }),
                ),
                description:
                    '0.17.0 (paso Nodo): usuario de TV, estado del abonado en Nodo y decodificadores; nunca la contraseña. null sin paso Nodo',
            },
            codigo_nodo: {
                ...nulable(texto),
                description: '0.17.0: el `code` del problema de Nodo con la causa `nodo_rechazo`',
            },
            creado_en: instante,
            actualizado_en: instante,
        },
        // 0.14.3: para un aprovisionamiento que no inició ese conector la respuesta se recorta
        [
            'pasos',
            'reintentable',
            'detalle',
            'servicio_estado',
            'equipo',
            'senal',
            'tipo',
            'iptv',
            'codigo_nodo',
            'creado_en',
        ],
    ),
)

const WifiAceptado = definirEsquema(
    'WifiAceptado',
    objeto({ solicitud_id: idEsquema, estado: enumerado(['en_proceso']) }),
)

const BienvenidaEnCola = definirEsquema(
    'BienvenidaEnCola',
    objeto({ estado: enumerado(['en_cola']), bienvenida_id: idEsquema }),
)

/** Con el token de Iris, `X-Iris-Actor` obligatoria; true si habla el asistente de IA. */
function esAsistente(ctx: HttpContext): boolean {
    return exigirActorIris(ctx)?.actor === 'asistente_ia'
}

const ConfigAcs = definirEsquema(
    'ConfigAcs',
    objeto({
        empresa_id: idEsquema,
        activo: booleano,
        operativo: booleano,
        url: nulable(texto),
        usuario: nulable(texto),
        clave: nulable(enumerado(['***'])),
        ca: booleano,
        probado_en: nulable(instante),
        prueba_ok: nulable(booleano),
        prueba_error: nulable(texto),
        prueba_latencia_ms: nulable({ type: 'integer' }),
        probado_por: nulable(texto),
        pppoe_por_acs: booleano,
        version: { type: 'integer' },
    }),
)

const PruebaAcs = definirEsquema(
    'PruebaAcs',
    objeto({
        ok: booleano,
        latencia_ms: nulable({ type: 'integer' }),
        error: nulable(texto),
        config: ConfigAcs,
    }),
)

const OltSmartOlt = definirEsquema(
    'OltSmartOlt',
    objeto(
        {
            id: idEsquema,
            smartolt_olt_id: texto,
            nombre: nulable(texto),
            hardware: nulable(texto),
            ip: nulable(texto),
            presente: booleano,
            origen: enumerado(['sincronizada', 'manual']),
            subscription_expired: {
                ...booleano,
                description: 'La suscripción de la OLT en SmartOLT está vencida (última sincronización)',
            },
            olt: nulable(objeto({ id: idEsquema, nombre: texto })),
            perfiles: lista(
                objeto(
                    {
                        plan_id: nulable(idEsquema),
                        authorization_preset_id: { type: 'integer' },
                        authorization_preset_nombre: {
                            ...nulable(texto),
                            description: 'P4: nombre del preset en SmartOLT si se eligió por nombre',
                        },
                        pon_type: enumerado(['gpon', 'epon']),
                    },
                    ['authorization_preset_nombre'],
                ),
            ),
        },
        ['subscription_expired'],
    ),
)

const InstanciaSmartOlt = definirEsquema(
    'InstanciaSmartOlt',
    objeto(
        {
            id: idEsquema,
            empresa_id: nulable(idEsquema),
            compartida: booleano,
            nombre: texto,
            nota: nulable(texto),
            url: texto,
            token: enumerado(['***']),
            activo: booleano,
            operativa: booleano,
            probado_en: nulable(instante),
            prueba_ok: nulable(booleano),
            prueba_error: nulable(texto),
            prueba_latencia_ms: nulable({ type: 'integer' }),
            probado_por: nulable(texto),
            olts_sincronizadas_en: nulable(instante),
            token_restringido: {
                ...booleano,
                description: 'Marcado a mano: el token tiene restricciones de zona o VLAN en SmartOLT',
            },
            tr069: {
                ...booleano,
                description:
                    'La cuenta usa el TR-069 integrado de SmartOLT (Wi-Fi y diagnóstico de sus ONU por SmartOLT). Se ' +
                    'enciende sola cuando una ONU de la cuenta responde por él, salvo `tr069_bloqueado`',
            },
            tr069_bloqueado: {
                ...booleano,
                description: '`tr069` se apagó a mano: la detección automática no la vuelve a encender',
            },
            tr069_perfil: {
                ...nulable(texto),
                description: 'Perfil TR-069 de la cuenta para `enable_tr069`',
            },
            tr069_interfaz: nulable(enumerado(['wan', 'mgmt', 'dhcp'])),
            pppoe_por_tr069: {
                ...booleano,
                description: 'PPPoE de la ONU por el TR-069 de SmartOLT al aprovisionar (empresas sin ACS)',
            },
            version: { type: 'integer' },
            olts: lista(OltSmartOlt),
        },
        [
            'token_restringido',
            'tr069',
            'tr069_bloqueado',
            'tr069_perfil',
            'tr069_interfaz',
            'pppoe_por_tr069',
        ],
    ),
)

const PruebaInstanciaSmartOlt = definirEsquema(
    'PruebaInstanciaSmartOlt',
    objeto({
        ok: booleano,
        latencia_ms: nulable({ type: 'integer' }),
        error: nulable(texto),
        instancia: InstanciaSmartOlt,
        vinculadas_por_nombre: lista(objeto({ id: idEsquema, smartolt_olt_id: texto, olt_id: idEsquema })),
    }),
)

const CapacidadesOnu = definirEsquema(
    'CapacidadesOnu',
    objeto({
        conocido: { ...booleano, description: 'El modelo está en el catálogo de su cuenta de SmartOLT' },
        modelo: { ...nulable(texto), description: 'Tipo de ONU en SmartOLT (`onu_type_name`)' },
        generica: {
            ...nulable(booleano),
            description: 'Tipo genérico (deducido del nombre: la API de SmartOLT no lo marca)',
        },
        catv: nulable(booleano),
        wifi: { ...nulable(booleano), description: 'Tiene SSID y no es genérica' },
        tr069: { ...nulable(booleano), description: 'Deducido: modelo con ruteo y no genérico' },
        pppoe: { ...nulable(booleano), description: 'WAN PPPoE en la ONU; deducido como `tr069`' },
        voip: nulable(booleano),
        puertos_ethernet: nulable(entero),
        ssids_wifi: nulable(entero),
        puertos_voip: nulable(entero),
        capacidad: { ...nulable(texto), description: '`Bridging` o `Bridging/Routing`' },
    }),
)

const TipoOnu = definirEsquema(
    'TipoOnuSmartOlt',
    objeto({
        smartolt_id: texto,
        nombre: texto,
        pon_type: nulable(texto),
        presente: booleano,
        perfiles_propios: booleano,
        conocido: booleano,
        modelo: nulable(texto),
        generica: nulable(booleano),
        catv: nulable(booleano),
        wifi: nulable(booleano),
        tr069: nulable(booleano),
        pppoe: nulable(booleano),
        voip: nulable(booleano),
        puertos_ethernet: nulable(entero),
        ssids_wifi: nulable(entero),
        puertos_voip: nulable(entero),
        capacidad: nulable(texto),
    }),
)

const EquipoOnu = definirEsquema(
    'EquipoOnu',
    objeto({
        servicio_id: idEsquema,
        cliente_id: idEsquema,
        estado: texto,
        onu_external_id: texto,
        serie: nulable(texto),
        instancia: nulable(objeto({ id: idEsquema, nombre: texto })),
        capacidades: CapacidadesOnu,
    }),
)

const GestionEquipo = definirEsquema(
    'GestionEquipo',
    objeto(
        {
            servicio_id: idEsquema,
            empresa_id: idEsquema,
            smartolt: objeto(
                {
                    disponible: booleano,
                    origen: enumerado(['guardada', 'olt', 'unica', 'sin_buscar', 'ninguna']),
                    instancia: nulable(
                        objeto({
                            id: idEsquema,
                            nombre: texto,
                            url: texto,
                            operativa: booleano,
                            compartida: booleano,
                        }),
                    ),
                    cuentas: lista(objeto({ id: idEsquema, nombre: texto })),
                    olt_argos: nulable(objeto({ id: idEsquema, nombre: texto })),
                    olt_smartolt: nulable(
                        objeto({ id: idEsquema, smartolt_olt_id: texto, nombre: nulable(texto) }),
                    ),
                    puerto_pon: nulable(texto),
                    enlace_onu: {
                        ...nulable(texto),
                        description:
                            'Enlace a la ONU en la web de su cuenta de SmartOLT (`…/onu/details/<id externo>`); nunca el token',
                    },
                    perfil: nulable(
                        objeto({
                            authorization_preset_id: { type: 'integer' },
                            pon_type: enumerado(['gpon', 'epon']),
                        }),
                    ),
                },
                ['enlace_onu'],
            ),
            acs: objeto({
                configurado: booleano,
                activo: booleano,
                operativo: booleano,
                pppoe_por_acs: booleano,
            }),
            equipo: nulable(
                objeto(
                    {
                        tipo: enumerado(['ont', 'cpe_wireless', 'router_tr069']),
                        serie: nulable(texto),
                        mac: nulable(texto),
                        modelo: nulable(texto),
                        onu_external_id: nulable(texto),
                        en_acs: booleano,
                        capacidades: CapacidadesOnu,
                    },
                    ['capacidades'],
                ),
            ),
            fuente: {
                ...nulable(enumerado(['smartolt_tr069', 'acs', 'smartolt_omci'])),
                description:
                    'De dónde salen el Wi-Fi y el diagnóstico de este equipo (contrato equipos-olt-acs §10.2): ONU con el TR-069 ' +
                    'de SmartOLT, el ACS de la empresa, o una ONU sin TR-069 (estado, señal y reinicio por la OLT). Con lo último leído',
            },
            tr069: objeto({
                smartolt: { ...booleano, description: 'La cuenta de SmartOLT del equipo usa su TR-069' },
                estado_onu: nulable(enumerado(['activo', 'sin_conexion', 'apagado', 'no_integrado'])),
                leido_en: nulable(instante),
            }),
        },
        // siempre vienen; opcionales en el esquema para no romper los fixtures del panel hasta que A4 los sume
        ['fuente', 'tr069'],
    ),
)

const RedWifi = definirEsquema(
    'RedWifi',
    objeto({
        puerto: texto,
        banda: enumerado(['2.4', '5']),
        principal: booleano,
        habilitada: booleano,
        ssid: nulable(texto),
        ssid_origen: nulable(enumerado(['smartolt', 'onu'])),
        ssid_reportado: nulable(texto),
        ssid_reportado_en: { ...nulable(texto), description: 'Hora de la cuenta de SmartOLT, sin zona' },
        canal: nulable(entero),
        ancho_canal: nulable(texto),
        seguridad: nulable(texto),
    }),
)

const EstadoNivel = nulable(enumerado(['bien', 'aviso', 'mal', 'saturada']))
const Recepcion = objeto({ min: numero, max: numero, aviso_margen: numero })
const Umbral = objeto({ bien: numero, mal: numero })

const ValoresLimitesSenal = definirEsquema('ValoresLimitesSenal', {
    ...objeto(
        {
            rx_onu: {
                ...Recepcion,
                description:
                    'Fibra: recepción en la ONU (dBm). Bajo `min` mal; hasta `min + aviso_margen` aviso; sobre `max` saturada',
            },
            rx_olt: { ...Recepcion, description: 'Fibra: recepción en la OLT (dBm)' },
            tx: {
                ...objeto({ min: numero, max: numero }),
                description: 'Fibra: transmisión de la ONU (dBm); fuera de rango, aviso',
            },
            temperatura: {
                ...objeto({ aviso: numero, critico: numero }),
                description: 'Fibra: temperatura de la ONU (°C)',
            },
            catv_rx: { ...Recepcion, description: 'Fibra: potencia óptica de CATV (dBm)' },
            rssi: {
                ...Umbral,
                description:
                    'Inalámbrico: señal del cliente (dBm). Desde `bien` bien; desde `mal` aviso; bajo `mal` mal',
            },
            snr: { ...Umbral, description: 'Inalámbrico: relación señal a ruido (dB)' },
            ccq: { ...Umbral, description: 'Inalámbrico: calidad del enlace (CCQ o equivalente, %)' },
        },
        ['rx_onu', 'rx_olt', 'tx', 'temperatura', 'catv_rx', 'rssi', 'snr', 'ccq'],
    ),
    description: 'Fibra trae rx_onu, rx_olt, tx, temperatura y catv_rx; inalámbrico, rssi, snr y ccq',
})

const LimitesSenalEfectivos = definirEsquema(
    'LimitesSenal',
    objeto({
        tecnologia: enumerado(['fibra', 'inalambrico']),
        perfil: enumerado(['clase_b_plus', 'clase_c_plus', 'estandar', 'personalizado']),
        origen: {
            ...enumerado(['empresa', 'global', 'fabrica']),
            description: 'De dónde vienen: los de la empresa, los globales o los de fábrica',
        },
        version: { ...entero, description: '0 = la empresa no tiene los suyos' },
        valores: ValoresLimitesSenal,
        actualizado_en: nulable(instante),
    }),
)

const LimitesUsados = {
    ...objeto({
        tecnologia: enumerado(['fibra', 'inalambrico']),
        perfil: enumerado(['clase_b_plus', 'clase_c_plus', 'estandar', 'personalizado']),
        origen: enumerado(['empresa', 'global', 'fabrica']),
        valores: ValoresLimitesSenal,
    }),
    description: 'Los límites con que el servidor evaluó (perfil y de dónde vienen)',
}

const DiagnosticoInalambrico = definirEsquema(
    'DiagnosticoInalambrico',
    objeto({
        servicio_id: idEsquema,
        tecnologia: enumerado(['inalambrico']),
        senal: objeto({
            rssi_dbm: { ...nulable(numero), description: 'Señal del cliente (dBm)' },
            snr_db: { ...nulable(numero), description: 'Relación señal a ruido (dB)' },
            ccq_pct: { ...nulable(numero), description: 'Calidad del enlace (CCQ o equivalente, %)' },
            ruido_dbm: { ...nulable(numero), description: 'Piso de ruido (dBm): informativo, sin estado' },
            estados: objeto({ rssi: EstadoNivel, snr: EstadoNivel, ccq: EstadoNivel }),
            limites: LimitesUsados,
            lectura: nulable(enumerado(['guardada', 'vivo'])),
            leido_en: nulable(instante),
            aviso: { ...nulable(texto), description: 'Hoy siempre «Sin fuente de lectura para esta antena»' },
        }),
        problemas: lista(
            objeto({ codigo: texto, severidad: enumerado(['critico', 'aviso', 'info']), mensaje: texto }),
        ),
        leido_en: instante,
    }),
)

const DiagnosticoTr069 = definirEsquema(
    'DiagnosticoTr069',
    objeto({
        servicio_id: idEsquema,
        fuente: nulable(enumerado(['smartolt_tr069', 'acs', 'smartolt_omci'])),
        instancia: nulable(objeto({ id: idEsquema, nombre: texto, tr069: booleano })),
        onu: nulable(
            objeto({
                onu_external_id: texto,
                modelo: {
                    ...nulable(texto),
                    description: 'Tipo de ONU según SmartOLT (`onu_type_name`)',
                },
                generica: {
                    ...nulable(booleano),
                    description:
                        'true: SmartOLT no reconoce el modelo (tipo genérico; la tarjeta dice «Genérica» en ámbar). null: no se sabe',
                },
                estado: {
                    ...nulable(texto),
                    description: '`Online`, `LOS`, `Power fail` u `Offline` (SmartOLT)',
                },
                senal: { ...nulable(texto), description: '`Very good`, `Warning` o `Critical` (SmartOLT)' },
                tr069: nulable(enumerado(['activo', 'sin_conexion', 'apagado', 'no_integrado'])),
                perfil_tr069: nulable(texto),
                wan: nulable(texto),
            }),
        ),
        capacidades: {
            ...objeto({
                wifi: nulable(booleano),
                bandas: lista(enumerado(['2.4', '5'])),
                puertos_lan: nulable(entero),
                catv: nulable(booleano),
                telefono: nulable(booleano),
            }),
            description:
                'Lo que puede el modelo según el catálogo de tipos de su cuenta (`get_onu_types`). `null` = no se sabe: ' +
                'modelo genérico o que la cuenta no conoce (Q7: nunca un Wi-Fi inventado). `bandas` vacía = sin Wi-Fi ' +
                'o no se sabe; lo leído del Wi-Fi de la ONU manda sobre el catálogo. `telefono` = puertos VoIP',
        },
        senal: {
            ...nulable(
                objeto({
                    calidad: {
                        ...nulable(texto),
                        description: '`Very good`, `Warning` o `Critical` (SmartOLT)',
                    },
                    rx_onu_dbm: { ...nulable(numero), description: 'Recepción en la ONU (1490 nm, dBm)' },
                    rx_olt_dbm: {
                        ...nulable(numero),
                        description: 'Recepción en la OLT de lo que manda la ONU (1310 nm, dBm)',
                    },
                    tx_dbm: {
                        ...nulable(numero),
                        description: 'Transmisión de la ONU (dBm). Solo en vivo y si la OLT lo informa',
                    },
                    temperatura_c: {
                        ...nulable(numero),
                        description: 'Temperatura de la ONU (°C). Solo en vivo y si la OLT lo informa',
                    },
                    catv_rx_dbm: {
                        ...nulable(numero),
                        description:
                            'Potencia óptica de CATV que recibe la ONU (dBm, no RF). Solo en vivo y si la OLT lo informa',
                    },
                    estados: {
                        ...objeto({
                            rx_onu: EstadoNivel,
                            rx_olt: EstadoNivel,
                            tx: EstadoNivel,
                            temperatura: EstadoNivel,
                            catv_rx: EstadoNivel,
                        }),
                        description:
                            'Cada nivel evaluado por el servidor con los límites de fibra de la empresa (§10.14): `bien`, `aviso`, `mal`, `saturada` (recepción sobre el máximo) o null sin valor. El panel no lleva límites propios',
                    },
                    limites: LimitesUsados,
                    lectura: enumerado(['guardada', 'vivo']),
                    leido_en: instante,
                    aviso: {
                        ...nulable(texto),
                        description:
                            'Por qué no hay lectura en vivo (una por minuto o SmartOLT no respondió)',
                    },
                }),
            ),
            description:
                'Niveles de la ONU (§10.13). Sin `vivo`, los guardados por SmartOLT en `get_onu_details` (rx en la ONU y en la OLT). ' +
                'Con `vivo=true`, además `get_onu_full_status_info` desde la OLT (tx, temperatura, CATV óptico), uno por servicio y minuto; nunca en sondeo. ' +
                'Voltaje y RF de CATV: SmartOLT no los da (no van en el contrato). Cada nivel trae su `estado` con los límites de fibra de la empresa. Null sin ONU',
        },
        url_smartolt: {
            ...nulable(texto),
            description:
                'La ONU en la web de su cuenta de SmartOLT («Abrir en SmartOLT», Q7); nunca lleva el token. Null sin ONU',
        },
        wifi: nulable(
            objeto({
                lectura: enumerado(['live', 'cached']),
                leido_en: { ...nulable(texto), description: 'Hora de la cuenta de SmartOLT, sin zona' },
                pendiente: nulable(booleano),
                aviso: nulable(texto),
                redes: lista(RedWifi),
            }),
        ),
        historial: nulable(
            objeto({
                porcentaje_en_linea: nulable({ type: 'number' }),
                interrupciones: entero,
                segundos: { type: 'object', additionalProperties: { type: 'integer' } },
                periodos: lista(
                    objeto({
                        estado: texto,
                        desde: nulable(texto),
                        hasta: nulable(texto),
                        segundos: entero,
                        causa: nulable(texto),
                    }),
                ),
            }),
        ),
        problemas: lista(
            objeto({
                codigo: texto,
                severidad: enumerado(['critico', 'aviso', 'info']),
                mensaje: texto,
            }),
        ),
        leido_en: instante,
    }),
)

const HostEquipo = definirEsquema(
    'HostEquipo',
    objeto({
        nombre: nulable(texto),
        ip: nulable(texto),
        mac: nulable(texto),
        activo: nulable(booleano),
        interfaz: nulable(texto),
        origen_direccion: nulable(texto),
        senal_wifi_dbm: nulable(entero),
    }),
)

const WifiEquipoCambiado = definirEsquema(
    'WifiEquipoCambiado',
    objeto({
        fuente: enumerado(['smartolt_tr069', 'acs', 'smartolt_omci']),
        puertos: lista(texto),
        sin_cambios: booleano,
        aviso: nulable(texto),
    }),
)

const AccionEquipo = definirEsquema(
    'AccionEquipo',
    objeto({
        accion: enumerado(['reiniciar', 'restaurar', 'reaplicar']),
        encolada: booleano,
        mensaje: nulable(texto),
    }),
)

const ComodatoOnu = nulable(
    objeto({
        unidad_id: idEsquema,
        serie: nulable(texto),
        estado: texto,
        coincide: {
            ...booleano,
            description:
                'La unidad en comodato es la ONU que quedó en SmartOLT; si no, falta «Cambiar el equipo en comodato»',
        },
    }),
)

const ReaprovisionarEquipoSalida = definirEsquema(
    'ReaprovisionarEquipo',
    objeto({
        accion: enumerado(['reaprovisionar']),
        modo: enumerado(['cambiar_onu', 'autorizar']),
        serie: texto,
        serie_anterior: nulable(texto),
        mensaje: nulable(texto),
        comodato: ComodatoOnu,
    }),
)

const DesaprovisionarEquipoSalida = definirEsquema(
    'DesaprovisionarEquipo',
    objeto({
        accion: enumerado(['desaprovisionar']),
        ya_no_estaba: {
            ...booleano,
            description: 'SmartOLT ya no tenía la ONU: Argos solo dejó de apuntarla',
        },
        mensaje: nulable(texto),
        comodato: ComodatoOnu,
    }),
)

const PresetsOlt = definirEsquema(
    'PresetsOltSmartOlt',
    objeto({
        olt: objeto({ id: idEsquema, smartolt_olt_id: texto, nombre: nulable(texto) }),
        habilitados: {
            ...booleano,
            description: 'false si la cuenta no tiene perfiles de autorización habilitados en SmartOLT',
        },
        data: lista(
            objeto({
                id: entero,
                nombre: texto,
                por_defecto: booleano,
                pon_type: enumerado(['gpon', 'epon']),
                vlan: nulable(entero),
                zona: nulable(texto),
                bajada: { ...nulable(texto), description: 'Nombre del perfil de velocidad de bajada' },
                subida: { ...nulable(texto), description: 'Nombre del perfil de velocidad de subida' },
            }),
        ),
    }),
)

/** Solo el panel: el token de Iris usa sus rutas del contrato (§12). */
function soloPanel(ctx: HttpContext) {
    if (esTokenIris(ctx)) {
        throw new Problema(403, 'solo_panel', 'Solo para el panel', 'Esta ruta es del panel de Argos')
    }
}

/** Segundos entre dos lecturas en vivo de los equipos conectados de un servicio (SmartOLT pide no repetir). */
const HOSTS_CADA_S = 60

const rutas: Ruta[] = [
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/equipo/tr069',
        operacion: 'serviciosDiagnosticoTr069',
        resumen: 'Wi-Fi y problemas del equipo por su fuente (TR-069 de SmartOLT o ACS)',
        descripcion:
            'Contrato equipos-olt-acs §10.5. Fuente por equipo: ONU con el TR-069 de SmartOLT activo → `smartolt_tr069`; si no, ' +
            'el ACS si lo conoce; si no, `smartolt_omci`. Con una ONU llama a SmartOLT (`get_onu_details`; con TR-069 activo ' +
            'además `get_wifi_settings` y `get_onu_status_history`), cada llamada en `audit.red`. `vivo=true` lee el Wi-Fi de ' +
            'la ONU ahora (SmartOLT: una por ONU cada 60 s). Nunca la clave Wi-Fi. `problemas` los deriva Argos de lo que da ' +
            'SmartOLT. `onu.modelo`, `onu.generica`, `capacidades` (catálogo `get_onu_types`) y `url_smartolt` para la ' +
            'tarjeta «Equipo» (§10.12). Sin equipo gestionado: `409 equipo_sin_gestion`. Solo el panel (token de Iris: 403).',
        etiqueta: 'servicios',
        permiso: 'servicios.ver_equipo',
        query: v.diagnosticoTr069Validator,
        respuesta: { status: 200, descripcion: 'Diagnóstico del equipo', esquema: DiagnosticoTr069 },
        handler: async (ctx, { params, query }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            const empresaId = await exigirServicioIris(ctx, id, false)
            return diagnosticoTr069(id, empresaId, { vivo: query.vivo === true })
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/equipo/hosts',
        operacion: 'serviciosHostsEquipo',
        resumen: 'Equipos conectados a la ONU, en vivo por el TR-069 de SmartOLT (diagnóstico)',
        descripcion:
            '`get_onu_router_hosts` de SmartOLT: solo con la ONU en `smartolt_tr069` y TR-069 activo (si no, `409 ' +
            'equipo_sin_gestion` o `409 equipo_fuera_de_linea`). SmartOLT pide usarlo solo para diagnosticar una ONU: una ' +
            'lectura por servicio cada 60 s (`429 lectura_reciente`) y una a la vez en la cuenta (`409 equipo_ocupado`).',
        etiqueta: 'servicios',
        permiso: 'servicios.ver_equipo',
        respuesta: {
            status: 200,
            descripcion: 'Equipos conectados',
            esquema: objeto({ data: lista(HostEquipo) }),
        },
        handler: async (ctx, { params }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            const empresaId = await exigirServicioIris(ctx, id, false)
            await exigirBajoLimite(
                [{ clave: claveLimite('equipo_hosts', id), tope: 1, ventanaS: HOSTS_CADA_S }],
                {
                    codigo: 'lectura_reciente',
                    titulo: 'Lectura reciente',
                    detalle: `Los equipos conectados se leen una vez cada ${HOSTS_CADA_S} s por servicio`,
                },
                ctx,
            )
            return { data: await hostsDelEquipo(id, empresaId) }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipo/wifi',
        operacion: 'serviciosCambiarWifiEquipo',
        resumen: 'Cambiar el SSID o la clave del Wi-Fi del equipo desde el panel (TR-069 de SmartOLT o ACS)',
        descripcion:
            'En el acto, por la fuente del equipo (§10.2). SmartOLT: SSID principal de la banda (o de las dos), la ONU en ' +
            'línea y ligada a su ACS (`409 equipo_fuera_de_linea`), 5 cambios por ONU y hora (`429 ' +
            'demasiados_cambios_wifi`), SSID sin tildes ni «&» y clave de 8 a 32 (`422 wifi_invalido`). El 200 dice que ' +
            'SmartOLT lo mandó a la ONU, no que ya lo aplicó. ACS: SSID 1 por `setParameterValues`. Sin fuente: `409 ' +
            'equipo_sin_gestion`. La clave nunca vuelve ni se audita. Emite `equipo.accion_realizada`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'servicios.cambiar_wifi_equipo',
        cuerpo: v.cambiarWifiEquipoValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Wi-Fi cambiado', esquema: WifiEquipoCambiado },
        handler: async (ctx, { params, cuerpo }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new CambiarWifiEquipo().execute({ ...cuerpo, servicio_id: id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipo/reiniciar',
        operacion: 'serviciosReiniciarEquipo',
        resumen: 'Reiniciar la ONU del servicio por SmartOLT',
        descripcion:
            '`POST /api/onu/reboot` de SmartOLT (por la OLT; no necesita TR-069). Solo ONU de una instancia operativa (si ' +
            'no, `409 equipo_sin_gestion`). `encolada: true` si SmartOLT la puso detrás de otras acciones de la ONU. El ' +
            'reinicio por TR-069 solo existe en la web de SmartOLT. Emite `equipo.accion_realizada`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'servicios.reiniciar_equipo',
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Reinicio enviado', esquema: AccionEquipo },
        handler: async (ctx, { params }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new ReiniciarEquipo().execute({ servicio_id: id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipo/restaurar',
        operacion: 'serviciosRestaurarEquipo',
        resumen: 'Restaurar la ONU del servicio a valores de fábrica por SmartOLT',
        descripcion:
            '`POST /api/onu/restore_factory_defaults` de SmartOLT (por la OLT). Borra lo configurado dentro de la ONU. ' +
            'Solo admin y técnico (Q8). Exige `confirmar: true` (`422 confirmacion_requerida`) y `motivo` (queda en la ' +
            'auditoría). Solo ONU de una instancia operativa. Emite `equipo.accion_realizada`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'servicios.restaurar_equipo',
        cuerpo: v.restaurarEquipoValidator,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Restauración enviada', esquema: AccionEquipo },
        handler: async (ctx, { params, cuerpo }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new RestaurarEquipo().execute(
                { servicio_id: id, confirmar: cuerpo.confirmar, motivo: cuerpo.motivo },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipo/reaplicar',
        operacion: 'serviciosReaplicarEquipo',
        resumen: 'Volver a aplicar la configuración de SmartOLT en la ONU del servicio (resync)',
        descripcion:
            '`POST /api/onu/resync_config` de SmartOLT (por la OLT). El panel lo ofrece cuando el diagnóstico trae ' +
            '`resync_fallido`. Solo ONU de una instancia operativa (`409 equipo_sin_gestion`). Emite ' +
            '`equipo.accion_realizada`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'servicios.reaplicar_equipo',
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Configuración enviada otra vez', esquema: AccionEquipo },
        handler: async (ctx, { params }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new ReaplicarEquipo().execute({ servicio_id: id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipo/clave-web',
        operacion: 'serviciosCambiarClaveOnu',
        resumen: 'Cambiar el usuario y la clave de la página web de la ONU (solo personal)',
        descripcion:
            '`change_web_user_pass` de SmartOLT por su TR-069 (la ONU con TR-069 activo: si no, `409 equipo_sin_gestion` ' +
            'o `409 equipo_fuera_de_linea`). Usuario de 5 a 16 y clave de 8 a 16, solo letras y dígitos (`422`). Solo ' +
            'personal (admin y técnico); nunca el portal ni Iris (`403 solo_panel`). La clave nunca vuelve, no se guarda y ' +
            'se audita como `***`. Emite `equipo.accion_realizada`.',
        etiqueta: 'servicios',
        permiso: 'servicios.cambiar_clave_onu',
        cuerpo: v.claveWebEquipoValidator,
        idempotente: true,
        respuesta: {
            status: 200,
            descripcion: 'Clave web cambiada',
            esquema: objeto({ cambiado: booleano }),
        },
        handler: async (ctx, { params, cuerpo }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new CambiarClaveOnu().execute({ ...cuerpo, servicio_id: id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipo/reaprovisionar',
        operacion: 'serviciosReaprovisionarEquipo',
        resumen:
            'Volver a aprovisionar la ONU de un servicio instalado: cambiar la ONU o repetir la autorización',
        descripcion:
            'Contrato equipos-olt-acs §10.13. ONU aún autorizada y otra `serie` → `update_sn` de SmartOLT (`modo: cambiar_onu`, misma configuración). ' +
            'ONU que ya no está en SmartOLT → la busca entre las no configuradas y la autoriza con el perfil de su OLT y el plan (`modo: autorizar`). ' +
            '409 `equipo_ya_autorizado` (misma serie y autorizada: usa reaplicar), `equipo_no_encontrado`, `equipo_en_uso`, `perfil_sin_mapear`, ' +
            '`equipo_sin_gestion`; 422 `serie` o `onu_sin_capacidad` (cable sin CATV). No mueve el comodato: `comodato.coincide` dice si falta ' +
            '«Cambiar el equipo en comodato». Admin y técnico. Emite `equipo.accion_realizada`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'servicios.reaprovisionar_equipo',
        cuerpo: v.reaprovisionarEquipoValidator,
        idempotente: true,
        respuesta: {
            status: 200,
            descripcion: 'ONU aprovisionada otra vez',
            esquema: ReaprovisionarEquipoSalida,
        },
        handler: async (ctx, { params, cuerpo }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new ReaprovisionarEquipo().execute({ ...cuerpo, servicio_id: id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/equipo/desaprovisionar',
        operacion: 'serviciosDesaprovisionarEquipo',
        resumen: 'Desaprovisionar: quitar la ONU del servicio de SmartOLT (el cliente se queda sin internet)',
        descripcion:
            'Contrato equipos-olt-acs §10.13. `POST /api/onu/delete` de SmartOLT. Exige `confirmar: true` (422 `confirmacion_requerida`) y ' +
            '`motivo` (en la auditoría). Argos guarda la serie y la cuenta para volver a aprovisionar; no toca el estado del servicio ni el ' +
            'comodato. Sin ONU en SmartOLT: 409 `equipo_sin_gestion`. Admin y técnico. Emite `equipo.accion_realizada`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'servicios.desaprovisionar_equipo',
        cuerpo: v.desaprovisionarEquipoValidator,
        idempotente: true,
        respuesta: {
            status: 200,
            descripcion: 'ONU quitada de SmartOLT',
            esquema: DesaprovisionarEquipoSalida,
        },
        handler: async (ctx, { params, cuerpo }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return new DesaprovisionarEquipo().execute(
                { servicio_id: id, confirmar: cuerpo.confirmar, motivo: cuerpo.motivo },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/equipo/inalambrico',
        operacion: 'serviciosDiagnosticoInalambrico',
        resumen: 'Señal del equipo inalámbrico (antena) del servicio',
        descripcion:
            'Contrato equipos-olt-acs §10.14. Hoy sin fuente de lectura (el PM elige las marcas): los niveles van en null con ' +
            '`aviso` «Sin fuente de lectura para esta antena»; los límites de `inalambrico` de la empresa ya vienen. Un servicio sin ' +
            'equipo inalámbrico: `409 equipo_sin_gestion`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'servicios.ver_equipo',
        respuesta: { status: 200, descripcion: 'Diagnóstico inalámbrico', esquema: DiagnosticoInalambrico },
        handler: async (ctx, { params }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            const empresaId = await exigirServicioIris(ctx, id, false)
            return diagnosticoInalambrico(id, empresaId)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/equipos/limites-senal',
        operacion: 'equiposLimitesSenal',
        resumen: 'Límites de la señal del equipo en la empresa activa, por tecnología, y de dónde vienen',
        descripcion:
            'Contrato equipos-olt-acs §10.14. Uno por tecnología (`fibra`, `inalambrico`): los de la empresa, si no los globales y si no ' +
            'los de fábrica (`origen`). `version` 0 = la empresa no tiene los suyos.',
        etiqueta: 'integraciones',
        permiso: 'servicios.ver_equipo',
        query: v.listarLimitesSenalValidator,
        respuesta: {
            status: 200,
            descripcion: 'Límites efectivos',
            esquema: objeto({ data: lista(LimitesSenalEfectivos), nextCursor: nulable(texto) }),
        },
        handler: async (ctx, { query }) => {
            const empresaId = exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            const tecnologias = query.tecnologia ? [query.tecnologia] : TECNOLOGIAS_SENAL
            const data = []
            for (const tecnologia of tecnologias) data.push(await limitesDeEmpresa(empresaId, tecnologia))
            return { data, nextCursor: null }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/equipos/limites-senal',
        operacion: 'equiposCambiarLimitesSenal',
        resumen: 'Cambiar los límites de la señal de una tecnología en la empresa activa',
        descripcion:
            'Contrato equipos-olt-acs §10.14. Fibra: `clase_b_plus` (de fábrica), `clase_c_plus` o `personalizado`; inalámbrico: ' +
            '`estandar` o `personalizado`. Con `version` (409 `conflicto_version`); 422 por nivel ajeno a la tecnología, nivel fijo del ' +
            'perfil o rangos sin sentido. Diff en `audit.cambios` y `equipos.config_cambiada` (`campos: [limites_senal, …]`). Solo admin.',
        etiqueta: 'integraciones',
        permiso: 'limites_senal.cambiar',
        cuerpo: v.cambiarLimitesSenalValidator,
        idempotente: true,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Límites guardados', esquema: LimitesSenalEfectivos },
        handler: async (ctx, { cuerpo }) =>
            new CambiarLimitesSenal().execute(
                {
                    tecnologia: cuerpo.tecnologia,
                    version: cuerpo.version,
                    perfil: cuerpo.perfil,
                    valores: cuerpo.valores as Record<string, unknown> | undefined,
                },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/equipos/limites-senal/restablecer',
        operacion: 'equiposRestablecerLimitesSenal',
        resumen: 'Volver a los límites de fábrica (el estándar) de una tecnología en la empresa activa',
        descripcion:
            'Contrato equipos-olt-acs §10.14. Fibra: clase B+ de ITU-T G.984.2 con temperatura y CATV de fábrica; inalámbrico: los ' +
            'umbrales de uso común. Con `version` (409). Diff y `equipos.config_cambiada`. Solo admin.',
        etiqueta: 'integraciones',
        permiso: 'limites_senal.restablecer',
        cuerpo: v.restablecerLimitesSenalValidator,
        idempotente: true,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Límites de fábrica', esquema: LimitesSenalEfectivos },
        handler: async (ctx, { cuerpo }) =>
            new RestablecerLimitesSenal().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/equipo/gestion',
        operacion: 'serviciosGestionEquipo',
        resumen: 'Qué cuenta y OLT de SmartOLT usa el servicio y qué hace el ACS con él (ficha del servicio)',
        descripcion:
            'Solo lee Argos: no llama a SmartOLT ni al ACS (el estado en vivo es `GET /servicios/:id/equipo`). `origen` dice ' +
            'cómo se elige la cuenta: la guardada, la de la OLT ligada, la única operativa o `sin_buscar` (se busca la ' +
            'serie en `cuentas` al aprovisionar). Para el panel: con el token de Iris, 403.',
        etiqueta: 'servicios',
        permiso: 'servicios.ver_equipo',
        respuesta: { status: 200, descripcion: 'Gestión del equipo', esquema: GestionEquipo },
        handler: async (ctx, { params }) => {
            if (esTokenIris(ctx)) {
                throw new Problema(
                    403,
                    'solo_panel',
                    'Solo para el panel',
                    'Esta lectura es del panel de Argos',
                )
            }
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return gestionEquipoServicio(id)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/instancias',
        operacion: 'smartoltInstanciasListar',
        resumen: 'Instancias (cuentas, subdominios) de SmartOLT de la empresa activa y las compartidas',
        descripcion:
            'Cada instancia con sus OLT (las de `get_olts`), su vínculo con la OLT de Argos y sus perfiles por plan. El token ' +
            'nunca sale (`***`). `operativa` = encendida y con la última prueba en ok. En una compartida, quien no tiene ' +
            'alcance global solo ve las OLT sin vínculo o ligadas a OLT de Argos suyas o compartidas.',
        etiqueta: 'integraciones',
        permiso: 'smartolt.ver',
        query: v.listarInstanciasSmartOltValidator,
        respuesta: { status: 200, descripcion: 'Página de instancias', esquema: pagina(InstanciaSmartOlt) },
        handler: async (ctx, { query }) => listarInstancias(ctx.contextoAccion(), query),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/instancias/:id',
        operacion: 'smartoltInstanciasVer',
        resumen: 'Una instancia de SmartOLT con sus OLT (sin el token)',
        etiqueta: 'integraciones',
        permiso: 'smartolt.ver',
        respuesta: { status: 200, descripcion: 'Instancia', esquema: InstanciaSmartOlt },
        handler: async (ctx, { params }) => verInstancia(ctx.contextoAccion(), Number(params.id)),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/instancias',
        operacion: 'smartoltInstanciasCrear',
        resumen: 'Registrar una instancia de SmartOLT (de la empresa activa o compartida)',
        descripcion:
            '`409 subdominio_duplicado` si esa cuenta ya está registrada en la instalación; `409 instancia_duplicada` si ' +
            'el nombre ya existe en la empresa. `compartida: true` solo con alcance global (`403 empresa_no_permitida`). ' +
            'Nace sin probar. Emite `equipos.config_cambiada`.',
        etiqueta: 'integraciones',
        permiso: 'smartolt.crear_instancia',
        cuerpo: v.crearInstanciaSmartOltValidator,
        respuesta: { status: 201, descripcion: 'Instancia registrada', esquema: InstanciaSmartOlt },
        handler: async (ctx, { cuerpo }) =>
            new CrearInstanciaSmartOlt().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/integraciones/smartolt/instancias/:id',
        operacion: 'smartoltInstanciasEditar',
        resumen: 'Editar una instancia de SmartOLT (nombre, URL, token, encendido, nota y perfiles)',
        descripcion:
            'Token omitido = se conserva. Cambiar URL o token borra la última prueba. `perfiles` reemplaza los perfiles de ' +
            'las OLT de esta instancia. Una compartida solo con alcance global. `version` desactualizada: 409.',
        etiqueta: 'integraciones',
        permiso: 'smartolt.editar_instancia',
        cuerpo: v.editarInstanciaSmartOltValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Instancia guardada', esquema: InstanciaSmartOlt },
        handler: async (ctx, { cuerpo, params }) =>
            new EditarInstanciaSmartOlt().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'delete',
        ruta: '/integraciones/smartolt/instancias/:id',
        operacion: 'smartoltInstanciasEliminar',
        resumen: 'Eliminar una instancia de SmartOLT sin uso (`409 instancia_en_uso`)',
        etiqueta: 'integraciones',
        permiso: 'smartolt.eliminar_instancia',
        respuesta: { status: 204, descripcion: 'Instancia eliminada' },
        handler: async (ctx, { params }) => {
            await new EliminarInstanciaSmartOlt().execute({ id: Number(params.id) }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/instancias/:id/probar',
        operacion: 'smartoltInstanciasProbar',
        resumen: 'Probar una instancia de SmartOLT y sincronizar sus OLT (una sola llamada a `get_olts`)',
        descripcion:
            'Con lo guardado. No llama a otras instancias. Guarda la prueba y, si responde, la lista de OLT; las nuevas ' +
            'con el mismo nombre que una sola OLT de Argos libre se vinculan solas (`vinculadas_por_nombre`). No falla si ' +
            'SmartOLT no responde: devuelve su error.',
        etiqueta: 'integraciones',
        permiso: 'smartolt.probar_instancia',
        respuesta: { status: 200, descripcion: 'Resultado de la prueba', esquema: PruebaInstanciaSmartOlt },
        handler: async (ctx, { params }) =>
            new ProbarInstanciaSmartOlt().execute({ id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/instancias/:id/olts/:olt_id/perfiles',
        operacion: 'smartoltPerfilesOlt',
        resumen:
            'Perfiles de autorización (presets) de una OLT, leídos de SmartOLT para elegirlos por nombre (P4)',
        descripcion:
            '`GET /api/onu/get_authorization_presets?olt_id=` de SmartOLT: una llamada a pedido, en el presupuesto de la ' +
            'cuenta (contrato equipos-olt-acs §10.7), sin guardar nada. `olt_id` es el id de Argos de la OLT de SmartOLT ' +
            '(`OltSmartOlt.id`). Con el nombre elegido, `PUT …/instancias/:id` acepta `perfiles[].authorization_preset_nombre`. ' +
            '`habilitados: false` si la cuenta no tiene presets. Errores de SmartOLT: `429 smartolt_limite`, `403 ' +
            'smartolt_acceso_negado`, `502 smartolt_no_responde`.',
        etiqueta: 'integraciones',
        permiso: 'smartolt.ver',
        respuesta: { status: 200, descripcion: 'Perfiles de la OLT', esquema: PresetsOlt },
        handler: async (ctx, { params }) =>
            presetsDeOlt(ctx.contextoAccion(), Number(params.id), Number(params.olt_id)),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/instancias/:id/tipos-onu',
        operacion: 'smartoltTiposOnu',
        resumen: 'Tipos de ONU (modelos) de una cuenta de SmartOLT y lo que puede cada uno',
        descripcion:
            'Lo guardado de `get_onu_types` (al probar la cuenta o con `…/tipos-onu/sincronizar`); no llama a SmartOLT. ' +
            '`generica`, `tr069` y `pppoe` los deduce Argos (contrato equipos-olt-acs §10.10).',
        etiqueta: 'integraciones',
        permiso: 'smartolt.ver',
        respuesta: { status: 200, descripcion: 'Tipos de ONU', esquema: objeto({ data: lista(TipoOnu) }) },
        handler: async (ctx, { params }) => {
            const empresaId = exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            const id = Number(params.id)
            const fila = await leerFilaInstancia(id)
            if (!fila || !instanciaVisible(fila, empresaId)) {
                throw new NoEncontrado(`La instancia ${id} de SmartOLT no existe`)
            }
            return { data: await tiposDeInstancia(id) }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/instancias/:id/tipos-onu/sincronizar',
        operacion: 'smartoltTiposOnuSincronizar',
        resumen: 'Leer de SmartOLT los tipos de ONU de la cuenta (`get_onu_types`, una llamada)',
        descripcion:
            'A pedido, en el presupuesto de la cuenta; nunca por sondeo. Lo mismo se hace al probar la cuenta. Errores de ' +
            'SmartOLT: `429 smartolt_limite`, `403 smartolt_acceso_negado`, `502 smartolt_no_responde`.',
        etiqueta: 'integraciones',
        permiso: 'smartolt.sincronizar_tipos_onu',
        respuesta: {
            status: 200,
            descripcion: 'Tipos leídos',
            esquema: objeto({ tipos: entero, data: lista(TipoOnu) }),
        },
        handler: async (ctx, { params }) =>
            new SincronizarTiposOnuSmartOlt().execute({ id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/smartolt/equipos',
        operacion: 'smartoltEquipos',
        resumen:
            'ONU gestionadas de la empresa con su modelo y lo que puede cada una (filtros: modelo, genérica, sin CATV)',
        descripcion:
            'Solo lee Argos. `capacidades` sale del catálogo de tipos de su cuenta (§10.10); un modelo desconocido trae ' +
            '`conocido: false` y todo null. Paginación por cursor (`servicio_id` descendente).',
        etiqueta: 'integraciones',
        permiso: 'servicios.ver_equipo',
        query: v.listarEquiposOnuValidator,
        respuesta: { status: 200, descripcion: 'Página de equipos', esquema: pagina(EquipoOnu) },
        handler: async (ctx, { query }) => {
            soloPanel(ctx)
            return listarEquiposOnu(exigirEmpresaActivaDelContexto(ctx.contextoAccion()), query)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/smartolt/olts/:id/vincular',
        operacion: 'smartoltOltsVincular',
        resumen: 'Ligar una OLT de SmartOLT con la OLT de la red de acceso de Argos (null la desliga)',
        descripcion:
            '`409 olt_ya_vinculada` si esa OLT de Argos ya está ligada a otra; `422 olt_de_otra_empresa` si es de otra ' +
            'empresa que la instancia. De este vínculo sale la instancia de un servicio (por su servidor PPPoE → VLAN → ' +
            'puerto PON → OLT).',
        etiqueta: 'integraciones',
        permiso: 'smartolt.vincular_olt',
        cuerpo: v.vincularOltSmartOltValidator,
        respuesta: { status: 200, descripcion: 'OLT ligada', esquema: OltSmartOlt },
        handler: async (ctx, { cuerpo, params }) =>
            new VincularOltSmartOlt().execute(
                { id: Number(params.id), olt_id: cuerpo.olt_id },
                ctx.contextoAccion(),
            ),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/acs',
        operacion: 'acsVer',
        resumen: 'ACS (GenieACS) de la empresa activa, sin la clave',
        descripcion:
            'Un ACS por empresa, independiente de SmartOLT. `clave` como `***` (o null). `operativo` = encendido, con URL y ' +
            'la última prueba en ok: de ahí sale `tr069` de `capacidades.aprovisionamiento`. `version` 0 = nunca guardado.',
        etiqueta: 'integraciones',
        permiso: 'acs.ver',
        respuesta: { status: 200, descripcion: 'ACS', esquema: ConfigAcs },
        handler: async (ctx) => vistaAcs(exigirEmpresaActivaDelContexto(ctx.contextoAccion())),
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/integraciones/acs',
        operacion: 'acsConfigurar',
        resumen: 'Guardar el ACS (GenieACS) de la empresa activa',
        descripcion:
            'Clave: omitida = se conserva, null = se borra, texto = se reemplaza; se guarda cifrada y nunca vuelve. Cambiar ' +
            'URL, usuario, clave o certificado borra la última prueba. `activo: true` exige URL (422). `version` 0 la ' +
            'primera vez; desactualizada: 409. Emite `equipos.config_cambiada`.',
        etiqueta: 'integraciones',
        permiso: 'acs.configurar',
        cuerpo: v.configurarAcsValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'ACS guardado', esquema: ConfigAcs },
        handler: async (ctx, { cuerpo }) => new ConfigurarAcs().execute(cuerpo, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/acs/probar',
        operacion: 'acsProbar',
        resumen: 'Probar la conexión con el ACS de la empresa activa (configuración guardada)',
        descripcion:
            'Una búsqueda de un dispositivo en el NBI con la autenticación guardada. No llama a SmartOLT. Guarda el ' +
            'resultado y no falla si el ACS no responde: devuelve su error.',
        etiqueta: 'integraciones',
        permiso: 'acs.probar',
        respuesta: { status: 200, descripcion: 'Resultado de la prueba', esquema: PruebaAcs },
        handler: async (ctx) => new ProbarAcs().execute({}, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/equipo',
        operacion: 'serviciosVerEquipo',
        resumen: 'Estado del equipo del cliente: en línea, señal y firmware (contrato Iris 0.9.0 §12.3, A33)',
        descripcion:
            'Lee SmartOLT (estado y señal de la ONU) y GenieACS (último contacto, firmware, modelo y SSID). Responde la ' +
            'lectura guardada si tiene menos de 60 s (`leido_en`). Sin equipo gestionado (la empresa sin SmartOLT ni ACS ' +
            'probados, o el equipo sin registro en ninguno): `409 equipo_sin_gestion` con `extensions.equipos[]` (los ' +
            'equipos en comodato del inventario), sin `extensions` para el asistente de IA. Si ningún sistema responde: ' +
            '`503 equipo_sin_respuesta`. `ssid` es una extensión de Argos (no está en el contrato). Con el token de Iris, ' +
            '`X-Iris-Actor` obligatoria; con ' +
            '`asistente_ia` la respuesta 200 solo trae `servicio_id`, `tecnologia`, `en_linea`, `senal`, `ultimo_contacto` ' +
            'y `leido_en`. Nunca la clave Wi-Fi ni credenciales del equipo. Con el token de Iris ≥ 0.14.3, alcance ' +
            'primero (servicio de otra empresa: 404) y sin la marca `estado_equipo`, `422 capacidad_no_disponible`.',
        etiqueta: 'servicios',
        permiso: 'servicios.ver_equipo',
        respuesta: { status: 200, descripcion: 'Estado del equipo', esquema: EstadoEquipo },
        handler: async (ctx, { params }) => {
            const asistente = esAsistente(ctx)
            const id = Number(params.id)
            // 0.14.3 §4.3: alcance, después la marca `estado_equipo`, después `equipo_sin_gestion`
            const reglas = await exigeCapacidades(ctx)
            const empresaId = await exigirServicioIris(ctx, id, reglas)
            if (reglas) await exigirCapacidad(empresaId, 'estado_equipo')
            return estadoEquipo(id, { asistente })
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/aprovisionar',
        operacion: 'serviciosAprovisionar',
        resumen: 'Aprovisionar y activar desde la orden de Iris (contrato Iris 0.9.0 §12.2, A32)',
        descripcion:
            'Asíncrono (`202 { aprovisionamiento_id, estado: en_proceso }`): el worker autoriza la ONT en SmartOLT con el ' +
            'perfil de su OLT y plan, configura PPPoE (si la empresa lo pide) y el Wi-Fi inicial por GenieACS, asigna IP, ' +
            'hace el comodato y activa el servicio; el resultado llega por `instalacion.aprovisionada` o ' +
            '`instalacion.fallida` y por `GET /aprovisionamientos/:id`. Repetir la misma `Idempotency-Key` ' +
            '(`iris:aprovisionar:<orden_id>:<intento>`) devuelve `200` con el estado final si ya terminó. Errores: ' +
            '`409 servicio_no_pendiente`, `409 aprovisionamiento_en_curso` (`extensions.aprovisionamiento_id` e ' +
            '`iniciado_por`: `argos` | `iris`), ' +
            '`409 unidad_en_otra_bodega`, `422 equipo_invalido`, `422 wifi_invalido`, `422 wifi_no_disponible`, ' +
            '`422 aprovisionamiento_no_disponible` y `422 plan_no_permitido`. Con el token de Iris, `X-Iris-Actor` de una ' +
            'persona (el asistente nunca aprovisiona). La clave Wi-Fi se guarda cifrada solo hasta terminar y nunca se audita. ' +
            'Contrato Iris 0.14.3 (token de Iris ≥ 0.14.3): servicio fuera del token 404; `wifi` sin la marca `wifi` ' +
            '`422 capacidad_no_disponible`; la unidad se busca por `unidad_id`, `serie` o `mac` en todo el inventario: ' +
            'con `tecnico` (vínculo I1 en la empresa, si no `403 actor_desconocido`) en su bodega personal o de cuadrilla, ' +
            'o ya asignada al servicio; sin `tecnico`, ya asignada; en otro lugar `409 unidad_en_otra_bodega` sin decir ' +
            'dónde. Desde el panel de Argos: `origen_tipo: argos_panel`, `origen_id: null` y sin `instalacion.*` a Iris. ' +
            'Contrato Iris 0.17.0 (paso Nodo, `contratos/nodo-iptv.md` §7): en un servicio con IPTV (con el token de Iris, ' +
            'si manda `iptv` o habla ≥ 0.17.0) se suma el paso `iptv`: alta del abonado en Nodo con `iptv { usuario?, contrasena? }` ' +
            '(sin ellos, los de Argos). `422 credenciales_invalidas` o `iptv_usuario_ocupado` en `iptv.usuario` / `iptv.contrasena`; ' +
            '`422 servicio_sin_iptv` en `iptv`; con `iptv` en el cuerpo, la misma clave con otro cuerpo es `409 clave_reutilizada`. ' +
            'Causas nuevas `nodo_no_disponible` (reintentable: `POST /aprovisionamientos/:id/reintentar-iptv`) y `nodo_rechazo` ' +
            '(con `codigo_nodo`). La contraseña nunca vuelve ni se audita.',
        etiqueta: 'servicios',
        permiso: 'servicios.aprovisionar',
        cuerpo: v.aprovisionarValidator,
        idempotente: 'obligatoria',
        reutilizada409Si: conIptvEnCuerpo,
        respuesta: {
            status: 202,
            descripcion: 'Aprovisionamiento aceptado',
            esquema: AprovisionamientoAceptado,
        },
        releerRepeticion: async (guardada) => {
            const id = Number(
                (guardada.body as { aprovisionamiento_id?: unknown } | null)?.aprovisionamiento_id,
            )
            const fila = Number.isSafeInteger(id) && id > 0 ? await leerAprovisionamiento(id) : null
            if (!fila || fila.estado === 'en_proceso') return null
            return { status: 200, body: await vistaAprovisionamiento(fila) }
        },
        handler: async (ctx, { cuerpo, params }) => {
            exigirActorIris(ctx, { sinAsistente: true })
            const id = Number(params.id)
            const reglas = await exigeCapacidades(ctx)
            const empresaId = await exigirServicioIris(ctx, id, reglas)
            // 0.14.3: `wifi` sin la marca → 422 capacidad_no_disponible (no wifi_no_disponible)
            if (reglas && cuerpo.wifi) await exigirCapacidad(empresaId, 'wifi')
            return new AprovisionarServicio().execute(
                {
                    ...cuerpo,
                    servicio_id: id,
                    idempotency_key: ctx.request.header('idempotency-key') ?? null,
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/aprovisionamientos/:id',
        operacion: 'aprovisionamientosVer',
        resumen: 'Estado de un aprovisionamiento (contrato Iris 0.9.0 §12.2)',
        descripcion:
            '`estado` `en_proceso`, `listo` o `fallido`; `pasos[]` (`ip`, `equipo`, `wifi`, `activacion`) con su estado; ' +
            '`causa`, `reintentable` y `detalle` con `fallido`; `equipo { tipo, serie, mac, unidad_id, modelo, gestionado }`. ' +
            'Nunca el SSID ni la clave del Wi-Fi inicial. De otra empresa o inexistente: `404`. `iniciado_por` ' +
            '(0.14.3): `argos` (panel, `origen_tipo: argos_panel`) o `iris`. Al token de Iris, uno que no inició Iris ' +
            'se le responde recortado: `aprovisionamiento_id`, `servicio_id`, `empresa_id`, `origen_tipo`, `origen_id: null`, ' +
            '`iniciado_por`, `estado`, `causa` y `actualizado_en`.',
        etiqueta: 'servicios',
        permiso: 'servicios.aprovisionar',
        respuesta: { status: 200, descripcion: 'Aprovisionamiento', esquema: Aprovisionamiento },
        handler: async (ctx, { params }) => {
            const fila = await leerAprovisionamiento(Number(params.id))
            const contexto = ctx.contextoAccion()
            // 0.14.3: fuera de las empresas del token, el mismo 404 que uno que no existe
            if (
                !fila ||
                (contexto.empresasPermitidas && !contexto.empresasPermitidas.includes(fila.empresa_id))
            ) {
                throw new NoEncontrado(`El aprovisionamiento ${String(params.id)} no existe`)
            }
            exigirAccesoEmpresa(contexto, fila.empresa_id)
            // 0.14.3: al token de Iris, uno que no inició Iris (el panel de Argos) se le responde recortado
            if (esTokenIris(ctx) && iniciadoPor(fila.origen_tipo) !== 'iris') {
                return vistaAprovisionamientoAjeno(fila)
            }
            return vistaAprovisionamiento(fila)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/aprovisionamientos/:id/reintentar-iptv',
        operacion: 'aprovisionamientosReintentarIptv',
        resumen: 'Reintentar solo el paso Nodo de un aprovisionamiento (contrato Iris 0.17.0 §12.2)',
        descripcion:
            'Para un aprovisionamiento `fallido` con `nodo_no_disponible` o `nodo_rechazo` (si no, `409 reintento_iptv_no_aplica`): ' +
            'vuelve a dar de alta el abonado en Nodo **sin** repetir la ONU, el comodato ni la activación. Crea otro ' +
            'aprovisionamiento (`tipo: iptv`, con su propio `instalacion.aprovisionada` / `.fallida`) y responde `202 { ' +
            'aprovisionamiento_id, estado }`. `iptv { usuario?, contrasena? }` opcional, con las reglas de `aprovisionar` ' +
            '(`422 credenciales_invalidas`, `iptv_usuario_ocupado`; la misma clave con otras credenciales, `409 clave_reutilizada`). ' +
            '`Idempotency-Key` obligatoria (`iris:aprovisionar-iptv:<orden_id>:<intento>`). Otro en curso: `409 aprovisionamiento_en_curso`. ' +
            'Fuera de las empresas del token o iniciado por el panel de Argos (token de Iris): `404`.',
        etiqueta: 'servicios',
        permiso: 'servicios.aprovisionar',
        cuerpo: v.reintentarPasoIptvValidator,
        idempotente: 'obligatoria',
        reutilizada409Si: () => true,
        respuesta: {
            status: 202,
            descripcion: 'Reintento del paso Nodo aceptado',
            esquema: AprovisionamientoAceptado,
        },
        releerRepeticion: async (guardada) => {
            const id = Number(
                (guardada.body as { aprovisionamiento_id?: unknown } | null)?.aprovisionamiento_id,
            )
            const fila = Number.isSafeInteger(id) && id > 0 ? await leerAprovisionamiento(id) : null
            if (!fila || fila.estado === 'en_proceso') return null
            return { status: 200, body: await vistaAprovisionamiento(fila) }
        },
        handler: async (ctx, { cuerpo, params }) => {
            exigirActorIris(ctx, { sinAsistente: true })
            const fila = await leerAprovisionamiento(Number(params.id))
            const contexto = ctx.contextoAccion()
            if (
                !fila ||
                (contexto.empresasPermitidas && !contexto.empresasPermitidas.includes(fila.empresa_id)) ||
                (esTokenIris(ctx) && iniciadoPor(fila.origen_tipo) !== 'iris')
            ) {
                throw new NoEncontrado(`El aprovisionamiento ${String(params.id)} no existe`)
            }
            exigirAccesoEmpresa(contexto, fila.empresa_id)
            return new ReintentarPasoIptv().execute(
                {
                    aprovisionamiento_id: fila.id,
                    iptv: cuerpo.iptv ?? null,
                    idempotency_key: ctx.request.header('idempotency-key') ?? null,
                },
                contexto,
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/wifi',
        operacion: 'serviciosCambiarWifi',
        resumen: 'Cambiar el Wi-Fi pedido desde Iris (contrato Iris 0.9.0 §12.4, A35)',
        descripcion:
            'Asíncrono (`202 { solicitud_id, estado: en_proceso }` y webhook `equipo.wifi_resuelto`): el worker lo aplica ' +
            'por GenieACS (`setParameterValues` en TR-098 o TR-181). `409 equipo_sin_gestion` si el equipo no está en el ' +
            'ACS de la empresa; `429 demasiados_cambios_wifi` (con `Retry-After`) después de 3 cambios por servicio en el ' +
            'día de Guatemala. Con `aplicado` se avisa al titular. Valida `422 wifi_invalido` (al menos SSID o clave; SSID de ' +
            '1 a 32, clave de 8 a 63) y `422 verificacion_requerida` (`verificacion { metodo, verificado_en, cliente_id }` ' +
            'del titular del servicio; el asistente de IA solo `codigo_telefono`, `codigo_correo` o `datos_titular` y de ' +
            'menos de 10 min; una persona además `presencial` o `llamada_verificada`). Con el token de Iris, `X-Iris-Actor` ' +
            'obligatoria y, con el asistente, `X-Iris-Conversacion`. `Idempotency-Key` obligatoria. La clave nunca se ' +
            'guarda, se audita ni vuelve. Con el token de Iris ≥ 0.14.3: servicio de otra empresa 404 y sin la marca ' +
            '`wifi`, `422 capacidad_no_disponible` (antes que `equipo_sin_gestion`).',
        etiqueta: 'servicios',
        permiso: 'servicios.cambiar_wifi',
        cuerpo: v.cambiarWifiValidator,
        idempotente: 'obligatoria',
        respuesta: { status: 202, descripcion: 'Cambio aceptado', esquema: WifiAceptado },
        limitada: true,
        handler: async (ctx, { cuerpo, params }) => {
            const origen = exigirActorIris(ctx)
            if (origen?.actor === 'asistente_ia' && !origen.conversacion) {
                throw new CabeceraIrisRequerida(
                    'X-Iris-Conversacion es obligatoria cuando el asistente de IA pide el cambio',
                )
            }
            const id = Number(params.id)
            const reglas = await exigeCapacidades(ctx)
            const empresaId = await exigirServicioIris(ctx, id, reglas)
            if (reglas) await exigirCapacidad(empresaId, 'wifi')
            return new CambiarWifiServicio().execute(
                {
                    ...cuerpo,
                    servicio_id: id,
                    idempotency_key: ctx.request.header('idempotency-key') ?? null,
                },
                ctx.contextoAccion(),
            )
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/bienvenida/reenviar',
        operacion: 'serviciosReenviarBienvenida',
        resumen: 'Reenviar la bienvenida del servicio (contrato Iris 0.9.0 §12.5, A37)',
        descripcion:
            'Vuelve a mandar la bienvenida por los canales pedidos (`canales`; sin él, todos los configurados), con las ' +
            'mismas reglas que la primera. `202 { estado: en_cola }`; el resultado de cada canal llega con el webhook ' +
            '`servicio.bienvenida_cambiada` (`reenvio: true`). Errores: `409 servicio_no_activo`, `429 bienvenida_reciente` ' +
            '(antes de 10 min de la última) y `429 demasiados_reenvios` (más de 3 reenvíos por servicio en el día), los dos ' +
            'con `Retry-After`. `Idempotency-Key` obligatoria (`iris:bienvenida:<orden_id>:<n>`). Con el token de Iris ' +
            '≥ 0.14.3: servicio de otra empresa 404 y sin la marca `bienvenida`, `422 capacidad_no_disponible`.',
        etiqueta: 'servicios',
        permiso: 'servicios.reenviar_bienvenida',
        cuerpo: v.reenviarBienvenidaValidator,
        idempotente: 'obligatoria',
        respuesta: { status: 202, descripcion: 'Bienvenida en cola', esquema: BienvenidaEnCola },
        handler: async (ctx, { cuerpo, params }) => {
            exigirActorIris(ctx)
            const id = Number(params.id)
            const reglas = await exigeCapacidades(ctx)
            const empresaId = await exigirServicioIris(ctx, id, reglas)
            if (reglas) await exigirCapacidad(empresaId, 'bienvenida')
            return new ReenviarBienvenida().execute({ ...cuerpo, servicio_id: id }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/cortes-manuales',
        operacion: 'serviciosCortesManuales',
        resumen: 'Solicitudes de corte o reconexión manual del cable avisadas a Iris (lote T3a)',
        descripcion:
            'Respaldo cuando SmartOLT no puede cortar o reconectar el CATV (sin ONU registrada o instancia no ' +
            'operativa): Argos solo avisa a Iris y muestra el estado que Iris devuelve (contrato Iris 0.15.0 ' +
            '§13.2). Las 20 más nuevas, de la más reciente a la más vieja. Sin cola de cortes en Argos.',
        etiqueta: 'servicios',
        permiso: 'servicios.ver',
        respuesta: {
            status: 200,
            descripcion: 'Solicitudes del servicio',
            esquema: objeto({ data: lista(CorteManual) }),
        },
        handler: async (ctx, { params }) => {
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return { data: await cortesManualesDe(id) }
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/servicios/:id/catv',
        operacion: 'serviciosCatv',
        resumen: 'CATV del servicio: estado confirmado, vía, última orden y respaldo (lotes T3b y T3c)',
        descripcion:
            'Solo lee Argos (no llama a SmartOLT ni al ACS). `via` por preferencia: SmartOLT si la ONU está ahí y su ' +
            'instancia está operativa; si no, el ACS si el modelo tiene su ruta TR-069; si no, el respaldo a Iris ' +
            '(`causa_respaldo`). `puede_reintentar` con la última orden `fallido` o `derivada`. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'servicios.ver_equipo',
        respuesta: { status: 200, descripcion: 'CATV del servicio', esquema: CatvServicio },
        handler: async (ctx, { params }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            return catvDeServicio(id)
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/servicios/:id/catv/reintentar',
        operacion: 'serviciosCatvReintentar',
        resumen: 'Volver a intentar el corte o la reconexión del CATV (SmartOLT o ACS)',
        descripcion:
            'Según el estado actual del servicio (`suspendido` corta; `activo` o `limitado` reconecta) y por la vía de ahora. ' +
            'Solo tras una orden `fallido` o `derivada`. Errores: `422 servicio_sin_cable`, `409 catv_orden_en_curso`, ' +
            '`409 catv_sin_fallo`, `409 catv_sin_accion` y `409 catv_sin_via` (`extensions.causa`: queda el respaldo a ' +
            'Iris). Responde la vista del CATV con la orden nueva. Solo el panel.',
        etiqueta: 'servicios',
        permiso: 'catv.reintentar',
        idempotente: true,
        respuesta: { status: 200, descripcion: 'Orden creada', esquema: CatvServicio },
        handler: async (ctx, { params }) => {
            soloPanel(ctx)
            const id = Number(params.id)
            await exigirServicio(ctx, id)
            await new ReintentarCatv().execute({ servicio_id: id }, ctx.contextoAccion())
            return catvDeServicio(id)
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/acs/modelos-catv',
        operacion: 'acsModelosCatv',
        resumen: 'Modelos de ONU con la ruta TR-069 del CATV en el ACS de la empresa activa (T3c)',
        descripcion:
            'La ruta que apaga el RF de CATV depende del fabricante: cada modelo se carga a mano y se prueba en un equipo ' +
            'real. Un modelo sin fila no se corta por el ACS (respaldo a Iris con `acs_sin_parametro`). Cada modelo trae ' +
            '`servicios_cable`: cuántos servicios de cable lo usan (la lista de ellos: `GET /servicios?modelo_onu=`).',
        etiqueta: 'integraciones',
        permiso: 'acs.ver',
        respuesta: { status: 200, descripcion: 'Modelos', esquema: objeto({ data: lista(ModeloCatvAcs) }) },
        handler: async (ctx) => ({
            data: await modelosCatvDeEmpresa(exigirEmpresaActivaDelContexto(ctx.contextoAccion())),
        }),
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/acs/modelos-catv',
        operacion: 'acsModelosCatvCrear',
        resumen: 'Cargar la ruta TR-069 del CATV de un modelo de ONU',
        descripcion:
            '`409 modelo_catv_repetido` si el modelo (sin mayúsculas) ya tiene ruta en la empresa; `422` en `ruta` si no es ' +
            'un parámetro TR-098 o TR-181 sin comodines, o en `valor_apagado` si es igual al de encendido. Emite ' +
            '`equipos.config_cambiada` (`accion: modelo_catv`).',
        etiqueta: 'integraciones',
        permiso: 'acs.guardar_modelo_catv',
        cuerpo: v.crearModeloCatvValidator,
        respuesta: { status: 201, descripcion: 'Modelo guardado', esquema: ModeloCatvAcs },
        handler: async (ctx, { cuerpo }) => {
            ctx.response.status(201)
            return new GuardarModeloCatvAcs().execute(cuerpo, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'put',
        ruta: '/integraciones/acs/modelos-catv/:id',
        operacion: 'acsModelosCatvEditar',
        resumen: 'Editar la ruta TR-069 del CATV de un modelo de ONU',
        descripcion:
            'Con `version` (409 si cambió). Cambiar la ruta, los valores o el tipo borra la última prueba. Mismos errores ' +
            'que al crear.',
        etiqueta: 'integraciones',
        permiso: 'acs.guardar_modelo_catv',
        cuerpo: v.editarModeloCatvValidator,
        versionada: true,
        respuesta: { status: 200, descripcion: 'Modelo guardado', esquema: ModeloCatvAcs },
        handler: async (ctx, { cuerpo, params }) =>
            new GuardarModeloCatvAcs().execute({ ...cuerpo, id: Number(params.id) }, ctx.contextoAccion()),
    }),
    definirRuta({
        metodo: 'delete',
        ruta: '/integraciones/acs/modelos-catv/:id',
        operacion: 'acsModelosCatvEliminar',
        resumen: 'Quitar la ruta TR-069 del CATV de un modelo (deja de cortarse por el ACS)',
        etiqueta: 'integraciones',
        permiso: 'acs.eliminar_modelo_catv',
        respuesta: { status: 204, descripcion: 'Modelo quitado' },
        handler: async (ctx, { params }) => {
            await new EliminarModeloCatvAcs().execute({ id: Number(params.id) }, ctx.contextoAccion())
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/acs/modelos-catv/probar',
        operacion: 'acsModelosCatvProbarSinGuardar',
        resumen: 'Probar una ruta TR-069 del CATV antes de guardarla, sin cambiar nada',
        descripcion:
            'Lo mismo que `…/:id/probar` con la ruta del cuerpo (modelo, ruta, valores y tipo): con `servicio_id`, ' +
            '`getParameterValues` al equipo de ese servicio y lectura; sin él, lo que el ACS guarda de un equipo de ' +
            'la clase `modelo`. **No guarda nada** ni escribe en el equipo. Mismos `422` que al crear (`ruta`, ' +
            '`valor_apagado`), `409 acs_no_operativo` y `422 equipo_sin_acs`. Auditada como `acs.probar_modelo_catv`.',
        etiqueta: 'integraciones',
        permiso: 'acs.probar_modelo_catv',
        cuerpo: v.probarRutaCatvValidator,
        respuesta: { status: 200, descripcion: 'Resultado de la prueba', esquema: PruebaRutaCatv },
        handler: async (ctx, { cuerpo }) => {
            if (cuerpo.servicio_id) await exigirServicio(ctx, cuerpo.servicio_id)
            const { servicio_id: servicioId, ...sinGuardar } = cuerpo
            const prueba: Partial<Awaited<ReturnType<ProbarModeloCatvAcs['execute']>>> =
                await new ProbarModeloCatvAcs().execute(
                    { sin_guardar: sinGuardar, servicio_id: servicioId ?? null },
                    ctx.contextoAccion(),
                )
            delete prueba.modelo
            return prueba
        },
    }),
    definirRuta({
        metodo: 'get',
        ruta: '/integraciones/acs/modelos-vistos',
        operacion: 'acsModelosVistos',
        resumen: 'Modelos de ONU que el ACS conoce y aún no tienen la ruta del CATV',
        descripcion:
            'Lee en el momento las clases de producto de los equipos del ACS de la empresa activa (hasta ' +
            '`GENIEACS_MUESTRA_CLASES` equipos, 5000; `truncado` si hay más) y quita las que ya tienen ruta (sin ' +
            'mayúsculas). Con cuántos servicios de cable de la empresa tienen ese modelo; los que más, primero. ' +
            '`409 acs_no_operativo`; el ACS no respondió: `502 acs_no_responde`. Solo lee.',
        etiqueta: 'integraciones',
        permiso: 'acs.ver',
        respuesta: {
            status: 200,
            descripcion: 'Modelos sin ruta',
            esquema: objeto({
                data: lista(ModeloVistoAcs),
                leidos: { ...entero, description: 'Equipos del ACS leídos' },
                truncado: { ...booleano, description: 'El ACS tiene más equipos que la muestra' },
            }),
        },
        handler: async (ctx) => {
            const empresaId = exigirEmpresaActivaDelContexto(ctx.contextoAccion())
            const acs = await acsDeEmpresa(empresaId)
            if (!acs.operativo || !acs.genieacs) {
                throw new Problema(
                    409,
                    'acs_no_operativo',
                    'ACS no operativo',
                    'El ACS de la empresa está apagado o sin probar',
                )
            }
            try {
                const r = await clasesDeProducto(acs.genieacs)
                return {
                    data: await modelosVistosSinRuta(empresaId, r.clases),
                    leidos: r.leidos,
                    truncado: r.truncado,
                }
            } catch (error) {
                if (error instanceof ErrorEquipos) {
                    throw new Problema(502, 'acs_no_responde', 'El ACS no respondió', error.message)
                }
                throw error
            }
        },
    }),
    definirRuta({
        metodo: 'post',
        ruta: '/integraciones/acs/modelos-catv/:id/probar',
        operacion: 'acsModelosCatvProbar',
        resumen: 'Probar la ruta TR-069 del CATV de un modelo en un equipo real, sin cambiar nada',
        descripcion:
            'Con `servicio_id`, pide el valor al equipo de ese servicio (`getParameterValues` con connection request) y lo ' +
            'lee; sin él, lee lo que el ACS guarda de un equipo de esa clase de producto. `ok` si el parámetro existe, se ' +
            'puede escribir y vale el de encendido o el de apagado. Guarda el resultado. `409 acs_no_operativo`, ' +
            '`422 equipo_sin_acs`. No falla si el ACS no responde: devuelve su error.',
        etiqueta: 'integraciones',
        permiso: 'acs.probar_modelo_catv',
        cuerpo: v.probarModeloCatvValidator,
        respuesta: { status: 200, descripcion: 'Resultado de la prueba', esquema: PruebaModeloCatv },
        handler: async (ctx, { cuerpo, params }) => {
            if (cuerpo.servicio_id) await exigirServicio(ctx, cuerpo.servicio_id)
            return new ProbarModeloCatvAcs().execute(
                { id: Number(params.id), servicio_id: cuerpo.servicio_id ?? null },
                ctx.contextoAccion(),
            )
        },
    }),
]

export default rutas
