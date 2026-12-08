import {
    auditable,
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

import { OcupacionPool } from '#network/esquemas'

/** Esquemas de respuesta de la red de acceso (`contratos/red-acceso.md` §4). */

const estado = {
    ...enumerado(['administrado', 'adoptado']),
    description:
        'administrado: Argos lo escribe en el router (comment argosisp:…); adoptado: existía, Argos no lo toca',
}
const empresa = { ...nulable(id), description: 'Empresa dueña; null = compartida' }

export const PuertoPon = definirEsquema(
    'PuertoPon',
    objeto({
        id,
        olt_id: id,
        identificador: { ...texto, description: 'marco/slot/puerto, p. ej. 0/1/3' },
        descripcion: nulable(texto),
        vlans: { ...entero, description: 'VLAN asignadas (máximo 2)' },
        ...auditable,
    }),
)

export const Olt = definirEsquema(
    'Olt',
    objeto({
        id,
        nombre: texto,
        marca: nulable(texto),
        modelo: nulable(texto),
        empresa_id: empresa,
        descripcion: nulable(texto),
        activo: booleano,
        puertos: lista(PuertoPon),
        ...auditable,
    }),
)

export const Vlan = definirEsquema(
    'Vlan',
    objeto(
        {
            id,
            router_id: id,
            empresa_id: empresa,
            interfaz_padre: texto,
            vlan_id: { ...entero, minimum: 1, maximum: 4094 },
            nombre: { ...texto, description: 'name de la interfaz VLAN en RouterOS' },
            puerto_pon_id: nulable(id),
            puerto_pon: nulable(objeto({ id, identificador: texto, olt_id: id, olt_nombre: texto })),
            punto_acceso_id: {
                ...nulable(id),
                description: 'Punto de acceso del que cuelga: puerto PON o antena',
            },
            punto_acceso: nulable(objeto({ id, tipo: enumerado(['pon', 'antena']), nombre: texto })),
            mtu: nulable(entero),
            estado,
            ros_id: { ...nulable(texto), description: '.id en RouterOS' },
            comment: { ...nulable(texto), description: 'argosisp:vlan:<id> si es administrada' },
            descripcion: nulable(texto),
            ...auditable,
        },
        ['punto_acceso_id', 'punto_acceso'],
    ),
)

export const ServidorPppoe = definirEsquema(
    'ServidorPppoe',
    objeto({
        id,
        router_id: id,
        empresa_id: empresa,
        nombre: texto,
        vlan_id: nulable(id),
        vlan: nulable(objeto({ id, nombre: texto, vlan_id: entero })),
        interfaz: texto,
        service_name: texto,
        red_ipv4_id: nulable(id),
        ipv6_pool_enlace_id: nulable(id),
        ipv6_pool_delegacion_id: nulable(id),
        perfil_base: {
            ...texto,
            description: 'Perfil del que se copian las propiedades que no son direcciones',
        },
        perfil: {
            ...nulable(texto),
            description:
                'Perfil PPP del servidor: argosisp-pppoe-<id> si es administrado; el leído si es adoptado',
        },
        local_address: {
            ...nulable(texto),
            description:
                'Gateway de su red IPv4 o, sin gateway, su primera IP utilizable (calculado; nunca se teclea ni se copia del perfil default)',
        },
        local_address_derivado: {
            ...booleano,
            description: 'true: la red no tiene gateway y el local-address es su primera IP utilizable',
        },
        max_mtu: entero,
        max_mru: entero,
        mrru: nulable(entero),
        autenticacion: lista(enumerado(['pap', 'chap', 'mschap1', 'mschap2'])),
        keepalive_timeout: entero,
        una_sesion_por_host: booleano,
        max_sesiones: nulable(entero),
        estado,
        ros_id: nulable(texto),
        comment: { ...nulable(texto), description: 'argosisp:pppoe:<id> si es administrado' },
        activo: booleano,
        servicios: { ...entero, description: 'Servicios no retirados en este servidor' },
        descripcion: nulable(texto),
        ...auditable,
    }),
)

/*
| Puntos de acceso (`contratos/antenas.md`)
*/

const ocupacion = OcupacionPool

export const DatosAntena = definirEsquema(
    'DatosAntena',
    objeto({
        tipo_antena: enumerado(['sectorial', 'ptmp', 'ptp', 'omni']),
        marca: nulable(texto),
        modelo: nulable(texto),
        ip_gestion: { ...nulable(texto), description: 'IP de gestión del equipo' },
        frecuencia_mhz: nulable(entero),
        ancho_canal_mhz: nulable(entero),
        ssid: nulable(texto),
        coordenadas: { ...nulable(texto), description: '"lat,lng"' },
        azimut_grados: nulable(entero),
        altura_m: { ...nulable(entero), description: 'Altura en metros (entera)' },
        puerto_gestion: { ...nulable(entero), description: 'Puerto de gestión (web, SSH o API)' },
        usuario_gestion: nulable(texto),
        tiene_clave: {
            ...booleano,
            description:
                'Hay contraseña de gestión guardada (cifrada). La contraseña nunca sale aquí: ' +
                '`POST /puntos-acceso/:id/ver-clave` (`puntos_acceso.ver_clave`, auditado)',
        },
    }),
)

export const ClavePuntoAcceso = definirEsquema(
    'ClavePuntoAcceso',
    objeto({
        punto_acceso_id: id,
        ip_gestion: nulable(texto),
        puerto_gestion: nulable(entero),
        usuario_gestion: nulable(texto),
        clave: { ...nulable(texto), description: 'Contraseña de gestión en claro; null si no hay' },
    }),
)

export const PuntoAcceso = definirEsquema(
    'PuntoAcceso',
    objeto({
        id,
        tipo: { ...enumerado(['pon', 'antena']), description: 'pon: puerto de una OLT; antena: AP o sector' },
        etiqueta: { ...texto, description: 'Para mostrar: el nombre de la antena u «OLT · 0/1/3»' },
        nombre: nulable(texto),
        olt_id: nulable(id),
        olt_nombre: nulable(texto),
        identificador: nulable(texto),
        router_id: {
            ...nulable(id),
            description: 'Obligatorio en antena; en PON, opcional (necesario para tener rango)',
        },
        router_nombre: nulable(texto),
        empresa_id: empresa,
        zona_id: { ...nulable(id), description: 'Solo un área geográfica: nunca lleva rango' },
        zona_nombre: nulable(texto),
        activo: booleano,
        descripcion: nulable(texto),
        origen: { ...texto, description: 'argos o el sistema dueño del dato' },
        id_externo: nulable(texto),
        solo_lectura: {
            ...booleano,
            description: 'El dueño es otro sistema: en Argos no se edita (contratos/antenas.md §5)',
        },
        antena: nulable(DatosAntena),
        redes_ipv4: {
            ...lista(objeto({ id, cidr: texto, ocupacion })),
            description: 'Rango del punto: redes IPv4 reservadas para él (vacío = sin rango, bridge)',
        },
        ocupacion: { ...nulable(ocupacion), description: 'Ocupación sumada del rango; null sin rango' },
        vlans: lista(objeto({ id, router_id: id, nombre: texto, vlan_id: entero })),
        servicios: { ...entero, description: 'Servicios no retirados que cuelgan del punto' },
        servicios_ip_publica: {
            ...entero,
            description: 'De esos, los que tienen una IPv4 pública (al mover de router conservan su regla)',
        },
        movimiento_en_curso_id: { ...nulable(id), description: 'Movimiento a otro router en curso' },
        ...auditable,
    }),
)

const resultadoServicio = enumerado(['pendiente', 'movido', 'fallido'])

export const MovimientoPuntoAcceso = definirEsquema(
    'MovimientoPuntoAcceso',
    objeto({
        id,
        punto_acceso_id: id,
        de_router_id: nulable(id),
        a_router_id: id,
        rango: {
            type: 'object',
            description:
                'Rango en el router nuevo: modo red, automatico, mover_red o sin_rango; con red, las redes en red_ids[]',
        },
        motivo: texto,
        estado: enumerado(['en_curso', 'terminado', 'con_fallos']),
        total: entero,
        movidos: entero,
        fallidos: entero,
        pendientes: entero,
        ip_publica_pendiente: {
            ...entero,
            description: 'Servicios que quedaron con la IP pública pendiente',
        },
        limpieza_pendiente: {
            ...lista(id),
            description: 'Routers anteriores que no respondieron: routeros los limpia al volver',
        },
        servicios: lista(
            objeto({
                servicio_id: id,
                codigo: nulable(texto),
                cliente_id: id,
                cliente_nombre: texto,
                de_router_id: nulable(id),
                resultado: resultadoServicio,
                motivo: nulable(texto),
                ipv4_anterior: { ...nulable(texto), description: 'IPv4 al crearse el movimiento' },
                ipv4_nueva: {
                    ...nulable(texto),
                    description: 'IPv4 con la que quedó en el router nuevo; null si no se movió',
                },
                ip_publica_pendiente: booleano,
            }),
        ),
        iniciado_por: nulable(id),
        created_at: instante,
        terminado_en: nulable(instante),
    }),
)

export const MovimientoPuntoAccesoResumen = definirEsquema(
    'MovimientoPuntoAccesoResumen',
    objeto({
        id,
        punto_acceso_id: id,
        de_router_id: nulable(id),
        de_router_nombre: nulable(texto),
        a_router_id: id,
        a_router_nombre: nulable(texto),
        motivo: texto,
        estado: enumerado(['en_curso', 'terminado', 'con_fallos']),
        total: entero,
        movidos: entero,
        fallidos: entero,
        pendientes: entero,
        ip_publica_pendiente: {
            ...entero,
            description: 'Servicios movidos que siguen con la IP pública pendiente',
        },
        iniciado_por: nulable(id),
        iniciado_por_nombre: nulable(texto),
        created_at: instante,
        terminado_en: nulable(instante),
    }),
)

export const DestinosPuntoAcceso = definirEsquema(
    'DestinosPuntoAcceso',
    objeto({
        necesitan: {
            ...entero,
            description: 'Servicios del punto con IPv4 privada: los que necesitan lugar en el router nuevo',
        },
        routers: lista(
            objeto({
                router_id: id,
                nombre: texto,
                en_linea: {
                    ...nulable(booleano),
                    description: 'Como Router.en_linea: true responde, false no, null no se sabe',
                },
                ultimo_contacto: nulable(instante),
                ipv4_libres: {
                    ...entero,
                    description: 'IPv4 privadas libres fuera de los rangos de los puntos',
                },
                ipv4_libres_mejor_red: {
                    ...entero,
                    description:
                        'La red privada sin punto con más libres (la que usaría el rango «Automático»)',
                },
                ipv4_publicas_libres: entero,
                cabe: {
                    ...booleano,
                    description: 'Con el rango «Automático» (o en bridge) los servicios caben; solo orienta',
                },
            }),
        ),
    }),
)

export const TramoRouterPunto = definirEsquema(
    'TramoRouterPunto',
    objeto({
        id,
        router_id: nulable(id),
        router_nombre: nulable(texto),
        desde: instante,
        hasta: nulable(instante),
        movido_por: nulable(id),
        movido_por_nombre: { ...nulable(texto), description: 'Nombre de quien lo movió (o lo creó)' },
        motivo: nulable(texto),
        movimiento_id: nulable(id),
    }),
)

export const RedAccesoRouter = definirEsquema(
    'RedAccesoRouter',
    objeto(
        {
            router_id: id,
            vlans: lista(Vlan),
            servidores_pppoe: lista(ServidorPppoe),
            olts: lista(objeto({ id, nombre: texto, puertos: lista(objeto({ id, identificador: texto })) })),
            antenas: {
                ...lista(PuntoAcceso),
                description: 'Antenas del router (puntos de acceso inalámbricos)',
            },
            servicios_sin_servidor: {
                ...entero,
                description: 'Servicios PPPoE del router sin servidor asignado',
            },
        },
        ['antenas'],
    ),
)

/** IPv4 estática del router (`/ip/address`). */
const direccionRouter = objeto({
    ros_id: texto,
    direccion: { ...texto, description: 'IP del router con su máscara, p. ej. 10.20.0.1/24' },
    red: { ...nulable(texto), description: 'Base de la red (`network` de RouterOS)' },
    interfaz: texto,
    deshabilitada: booleano,
    comment: nulable(texto),
})

const marca = objeto({
    estado: enumerado(['nuevo', 'adoptado', 'administrado']),
    id: nulable(id),
    diferencias: lista(objeto({ campo: texto, argos: {}, router: {} })),
})

export const DescubrimientoRedAcceso = definirEsquema(
    'DescubrimientoRedAcceso',
    objeto(
        {
            router_id: id,
            leido_en: instante,
            interfaces: lista(objeto({ nombre: texto, tipo: texto, deshabilitada: booleano })),
            vlans: lista(
                objeto(
                    {
                        ros_id: texto,
                        nombre: texto,
                        interfaz_padre: texto,
                        vlan_id: entero,
                        mtu: nulable(entero),
                        deshabilitada: booleano,
                        comment: nulable(texto),
                        argos: marca,
                        direcciones_ipv4: {
                            ...lista(texto),
                            description: 'IPv4 (con máscara) que el router tiene en esta VLAN',
                        },
                    },
                    ['direcciones_ipv4'],
                ),
            ),
            servidores_pppoe: lista(
                objeto(
                    {
                        ros_id: texto,
                        service_name: texto,
                        interfaz: texto,
                        perfil: texto,
                        max_mtu: nulable(entero),
                        max_mru: nulable(entero),
                        mrru: nulable(entero),
                        autenticacion: lista(texto),
                        keepalive_timeout: nulable(entero),
                        una_sesion_por_host: booleano,
                        max_sesiones: nulable(entero),
                        deshabilitado: booleano,
                        comment: nulable(texto),
                        red_ipv4_sugerida_id: {
                            ...nulable(id),
                            description:
                                'Red de Argos cuyo gateway es el local-address de su perfil (o que lo contiene); si no ' +
                                'hay, la de la IPv4 de su interfaz',
                        },
                        red_ipv4_sugerida_origen: {
                            ...nulable(enumerado(['perfil', 'interfaz'])),
                            description:
                                'De dónde salió la red sugerida: el local-address del perfil o la IPv4 de la interfaz',
                        },
                        direccion_interfaz: {
                            ...nulable(texto),
                            description: 'Primera IPv4 (con máscara) del router en la interfaz del servidor',
                        },
                        argos: marca,
                    },
                    ['red_ipv4_sugerida_origen', 'direccion_interfaz'],
                ),
            ),
            perfiles: lista(
                objeto({
                    ros_id: texto,
                    nombre: texto,
                    local_address: nulable(texto),
                    remote_address: nulable(texto),
                    comment: nulable(texto),
                }),
            ),
            pools_ipv4: lista(objeto({ ros_id: texto, nombre: texto, rangos: texto })),
            pools_ipv6: lista(
                objeto({ ros_id: texto, nombre: texto, prefijo: texto, tamano_prefijo: entero }),
            ),
            direcciones_ipv4: {
                ...lista(direccionRouter),
                description: 'IPv4 estáticas del router (`/ip/address`, sin las de las sesiones)',
            },
            sin_router: {
                ...lista(objeto({ entidad: enumerado(['vlan', 'servidor_pppoe']), id, nombre: texto })),
                description: 'Registrados en Argos que el router ya no tiene (deriva)',
            },
        },
        ['direcciones_ipv4'],
    ),
)

export const ResultadoAdopcion = definirEsquema(
    'ResultadoAdopcion',
    objeto({ vlans: lista(Vlan), servidores_pppoe: lista(ServidorPppoe) }),
)

export const VistaPreviaTomarControl = definirEsquema(
    'VistaPreviaTomarControl',
    objeto({
        entidad: enumerado(['vlan', 'servidor_pppoe']),
        id,
        router_id: id,
        version: { ...entero, description: 'version de la fila en Argos (envíala al tomar control)' },
        estado,
        huella: {
            ...texto,
            description: 'Huella de lo leído del router: envíala al tomar control (409 si cambió)',
        },
        cambios: lista(
            objeto({
                ruta: { ...texto, description: 'Menú de RouterOS' },
                ros_id: nulable(texto),
                nombre: texto,
                accion: enumerado(['crear', 'actualizar']),
                propiedades: lista(
                    objeto({ propiedad: texto, actual: nulable(texto), deseado: nulable(texto) }),
                ),
            }),
        ),
        sesiones: {
            ...entero,
            description: 'Sesiones PPPoE abiertas en el servidor (un cambio de perfil no las corta)',
        },
        advertencias: lista(texto),
        faltan: {
            ...lista(objeto({ field: texto, rule: texto, message: texto })),
            description:
                'Requisitos de Argos que faltan (p. ej. red_requerida); con alguno, tomar control da 422',
        },
    }),
)
