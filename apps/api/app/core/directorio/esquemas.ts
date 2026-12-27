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
    type EsquemaJson,
} from '#shared/openapi/esquemas'
import {
    ESTADOS_SERVIDOR,
    MOTIVOS_SERVIDOR,
    NIVELES,
    ORIGENES_INTENTO,
    RESULTADOS_INTENTO,
} from '#core/directorio/errores'

/** Esquemas de respuesta del directorio de clientes (contrato Iris 0.20.0 §16). */

const uid: EsquemaJson = {
    type: 'string',
    format: 'uuid',
    description: 'UUID estable de esa instalación de Argos',
}

const EmpresaDirectorio = objeto({
    id: { ...id, description: 'Id de la empresa en ese servidor' },
    nombre: texto,
    es_demo: booleano,
})

const ZonaDirectorio = nulable(objeto({ id, nombre: texto }))

const camposResultado = {
    servidor_id: { ...id, description: 'Id de la conexión en el Argos directorio: vale solo en la sesión' },
    servidor_uid: uid,
    empresa: EmpresaDirectorio,
    cliente_id: {
        ...id,
        description: 'Id del cliente en ese servidor (la clave es el trío con servidor_uid y empresa.id)',
    },
    codigo: texto,
    nombre: texto,
    tipo: enumerado(['persona', 'empresa']),
    estado_general: enumerado([
        'suspendido',
        'limitado',
        'pendiente_instalacion',
        'activo',
        'retirado',
        'sin_servicios',
    ]),
    servicios_total: { ...entero, description: 'Servicios no retirados del cliente en esa empresa' },
    servicios_total_cliente: {
        ...entero,
        description:
            'Servicios no retirados del cliente en las empresas del alcance de la persona en ese servidor',
    },
    zona: ZonaDirectorio,
    municipio: {
        ...nulable(texto),
        description: 'El de la zona del cliente; nunca se deduce de la dirección',
    },
}

export const FilaDirectorio = definirEsquema('FilaDirectorio', {
    ...objeto({
        ...camposResultado,
        telefono_final: {
            ...nulable(texto),
            description: 'Últimos 4 dígitos del primer teléfono normalizado',
        },
        coincidencia: enumerado(['nombre', 'telefono', 'codigo']),
        grupo: { ...nulable(entero), description: 'Número de grupo válido solo en esta respuesta' },
        grupo_tipo: nulable(enumerado(['misma_ficha', 'misma_persona', 'misma_empresa', 'posible'])),
    }),
    additionalProperties: false,
})

const EstadoServidor = enumerado(ESTADOS_SERVIDOR)
const MotivoServidor = nulable(enumerado(MOTIVOS_SERVIDOR))

export const BusquedaDirectorio = definirEsquema(
    'BusquedaDirectorio',
    objeto({
        data: lista(FilaDirectorio),
        servidores: lista({
            ...objeto({
                id,
                servidor_uid: nulable(uid),
                nombre: texto,
                propio: booleano,
                estado: EstadoServidor,
                motivo: MotivoServidor,
                resultados: nulable(entero),
                truncado: booleano,
            }),
            additionalProperties: false,
        }),
        completa: { ...booleano, description: 'true solo si todos los servidores consultados están en ok' },
    }),
)

const ServicioDirectorio = objeto({
    id,
    codigo: texto,
    tipo_servicio: texto,
    estado: texto,
    plan: objeto({ id, nombre: texto }),
    direccion: nulable(texto),
    desde: { type: 'string', format: 'date' },
})

export const FichaDirectorio = definirEsquema(
    'FichaDirectorio',
    objeto(
        {
            servidor_id: id,
            servidor_uid: uid,
            empresa: EmpresaDirectorio,
            nivel: enumerado(['basica', 'servicios']),
            cliente: {
                ...objeto({
                    id,
                    codigo: texto,
                    nombre: texto,
                    tipo: enumerado(['persona', 'empresa']),
                    estado_general: texto,
                    servicios_total: entero,
                    servicios_total_cliente: entero,
                    zona: ZonaDirectorio,
                    municipio: nulable(texto),
                    telefono: nulable(texto),
                    movil: nulable(texto),
                    email: nulable(texto),
                    direccion: nulable(texto),
                    referencia: nulable(texto),
                }),
                additionalProperties: false,
            },
            servicios: {
                ...lista(ServicioDirectorio),
                description: 'Solo con nivel servicios (retirados incluidos)',
            },
            leido_en: instante,
        },
        ['servicios'],
    ),
)

export const ServidoresDirectorio = definirEsquema(
    'ServidoresDirectorio',
    objeto({
        data: lista(
            objeto({
                id,
                servidor_uid: nulable(uid),
                nombre: texto,
                propio: booleano,
                nivel_maximo: enumerado(NIVELES),
                estado: {
                    ...nulable(EstadoServidor),
                    description: 'Último estado conocido, sin consultar al dueño',
                },
            }),
        ),
    }),
)

const UltimoEstadoConexion = definirEsquema(
    'UltimoEstadoConexionDirectorio',
    objeto({
        estado: {
            ...EstadoServidor,
            description:
                'Estado efectivo ahora, igual que `GET /directorio/servidores`: las marcas `sin_acceso` e ' +
                'incompatible mandan; con el circuito abierto, `en_pausa`; un `error_negocio` cuenta como `ok`',
        },
        resultado: {
            ...enumerado(RESULTADOS_INTENTO),
            description:
                'Resultado del último intento real contra el dueño. `error_negocio`: respondió con un 4xx de ' +
                'negocio (cliente que no existe…), así que la conexión funciona',
        },
        motivo: MotivoServidor,
        problema: {
            ...nulable(texto),
            description: 'Código del problema del dueño en un `error_negocio` (`cliente_no_encontrado`…)',
        },
        origen: {
            ...enumerado(ORIGENES_INTENTO),
            description: 'Qué hizo el último intento: «Probar», una búsqueda o una lectura',
        },
        contrato_directorio: {
            ...nulable(texto),
            description: 'Versión del contrato del directorio que dijo hablar el dueño (la última conocida)',
        },
        ultimo_intento_en: instante,
        ultimo_exito_en: {
            ...nulable(instante),
            description: 'Última vez que el dueño respondió (`ok` o `error_negocio`); null si nunca',
        },
        circuito: {
            ...enumerado(['cerrado', 'abierto', 'medio_abierto']),
            description:
                '§16.9: `abierto` = en pausa tras 3 `sin_respuesta` seguidos; `medio_abierto` = la pausa ' +
                'terminó y la próxima consulta es la de prueba',
        },
        fallos_seguidos: entero,
        pausa_hasta: nulable(instante),
    }),
)

export const ConexionDirectorio = definirEsquema(
    'ConexionDirectorio',
    objeto(
        {
            id,
            propio: booleano,
            nombre: texto,
            url_base: nulable(texto),
            servidor_uid: nulable(uid),
            credencial: nulable(enumerado(['***'])),
            secreto_firma: nulable(enumerado(['***'])),
            version_argos: nulable(texto),
            contrato_directorio: nulable(texto),
            empresas: lista(EmpresaDirectorio),
            nivel_maximo: enumerado(NIVELES),
            limite_por_minuto: nulable(entero),
            sin_acceso_motivo: nulable(enumerado(['credencial_revocada', 'no_expuesto', 'uid_cambiado'])),
            sin_acceso_desde: nulable(instante),
            incompatible_desde: {
                ...nulable(instante),
                description:
                    'Desde cuándo el dueño habla otra versión mayor del contrato («Versión incompatible»)',
            },
            uid_rechazado: {
                ...nulable(texto),
                description: 'Uid con que respondió el dueño cuando no era el guardado',
            },
            dado_de_baja_en: nulable(instante),
            version: entero,
            created_at: instante,
            ultimo_estado: {
                ...nulable(UltimoEstadoConexion),
                description:
                    'Último estado conocido de la conexión, sin consultar al dueño; lo reemplaza cada intento ' +
                    '(«Probar», búsqueda, lectura). null = nunca se intentó desde que se conectó (el propio ' +
                    'sin búsquedas todavía). La API siempre lo envía; opcional en el esquema hasta que el panel ' +
                    'lo tenga en sus fixtures',
            },
        },
        ['ultimo_estado'],
    ),
)

export const AvisoDirectorio = definirEsquema(
    'AvisoDirectorio',
    objeto({
        id: {
            ...texto,
            description:
                'Estable mientras dure el mismo estado: `directorio:<servidor_id>:<estado>:<motivo>:<desde>`. ' +
                'Un cambio de estado da otro id; cuando el servidor vuelve a responder, el aviso desaparece',
        },
        servidor_id: id,
        servidor_nombre: texto,
        estado: enumerado(['sin_acceso', 'incompatible']),
        motivo: enumerado(['credencial_revocada', 'no_expuesto', 'uid_cambiado', 'version']),
        contrato_directorio: {
            ...nulable(texto),
            description: 'Versión del contrato que informó el dueño (solo con `incompatible`)',
        },
        desde: instante,
    }),
)

export const PruebaConexionDirectorio = definirEsquema(
    'PruebaConexionDirectorio',
    objeto({ estado: EstadoServidor, motivo: MotivoServidor, servidor: ConexionDirectorio }),
)

export const AjustesDirectorio = definirEsquema(
    'AjustesDirectorio',
    objeto(
        {
            activo: {
                ...booleano,
                description: 'Rol de directorio encendido (capacidades.directorio_clientes)',
            },
            expone: { ...booleano, description: 'Servidor dueño: expone su directorio a otros Argos' },
            nombre_servidor: texto,
            busquedas_persona_minuto: entero,
            busquedas_persona_dia: entero,
            lecturas_persona_minuto: entero,
            busquedas_conector_minuto: entero,
            version: entero,
            servidor_uid: uid,
            uid_estado: enumerado(['sin_marca', 'confirmado', 'por_confirmar']),
            contrato_directorio: texto,
        },
        ['servidor_uid', 'uid_estado', 'contrato_directorio'],
    ),
)

export const AlcanceDirectorio = definirEsquema(
    'AlcanceDirectorio',
    objeto({
        sujeto_tipo: enumerado(['rol', 'usuario']),
        sujeto_id: id,
        excluir_propio: nulable(booleano),
        pares: lista(objeto({ servidor_id: id, empresa_id: id, nivel: enumerado([...NIVELES, 'ninguno']) })),
        version: entero,
    }),
)

export const CodigoDirectorio = definirEsquema(
    'CodigoDirectorio',
    objeto({
        enlace: { ...texto, description: '`https://<dueño>/conectar#<codigo>`; se muestra una sola vez' },
        vence_en: instante,
    }),
)

export const CredencialDirectorio = definirEsquema(
    'CredencialDirectorio',
    objeto({
        id,
        usuario_id: id,
        directorio_nombre: texto,
        directorio_url_base: texto,
        directorio_version_argos: nulable(texto),
        directorio_contrato: nulable(texto),
        empresas: {
            ...lista(EmpresaDirectorio),
            description: 'Empresas que comparte la credencial, con el nombre que tienen en este servidor',
        },
        nivel_maximo: enumerado(NIVELES),
        limite_por_minuto: entero,
        credencial: enumerado(['***']),
        secreto_firma: enumerado(['***']),
        revocada_en: nulable(instante),
        motivo_revocacion: nulable(enumerado(['dueno', 'directorio', 'uid_regenerado'])),
        created_at: instante,
    }),
)

export const CanjeDirectorio = definirEsquema(
    'CanjeDirectorio',
    objeto({
        credencial: { ...texto, description: '`atk_` del usuario técnico «Directorio · …»; solo aquí' },
        secreto_firma: { ...texto, description: 'Secreto de la firma v2; solo aquí' },
        conexion_id: id,
        servidor: objeto({
            servidor_uid: uid,
            nombre: texto,
            version_argos: texto,
            contrato_directorio: texto,
        }),
        empresas: lista(EmpresaDirectorio),
        nivel_maximo: enumerado(NIVELES),
        limite_por_minuto: entero,
    }),
)

export const VersionDirectorio = definirEsquema(
    'VersionDirectorio',
    objeto({
        servidor_uid: uid,
        contrato_directorio: texto,
        version_argos: texto,
        expone: booleano,
        huella_versiones: lista(entero),
    }),
)

export const BusquedaDueno = definirEsquema(
    'BusquedaDueno',
    objeto({
        servidor_uid: uid,
        data: lista(
            objeto({
                ...Object.fromEntries(
                    Object.entries(camposResultado).filter(
                        ([k]) => k !== 'servidor_id' && k !== 'servidor_uid',
                    ),
                ),
                telefono_final: nulable(texto),
                coincidencia: enumerado(['nombre', 'telefono', 'codigo']),
                huellas: { ...nulable(objeto({})), description: 'Fase F3; null en esta versión' },
            }),
        ),
        truncado: booleano,
    }),
)

export const FichaDueno = definirEsquema(
    'FichaDueno',
    objeto(
        {
            servidor_uid: uid,
            empresa: EmpresaDirectorio,
            nivel: enumerado(['basica', 'servicios']),
            cliente: { type: 'object', additionalProperties: true },
            servicios: lista(ServicioDirectorio),
            leido_en: instante,
        },
        ['servicios'],
    ),
)
