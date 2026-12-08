import vine from '@vinejs/vine'
import { reglasPaginacion } from '#shared/paginacion'
import { coordenadasEnRango, empresasConsulta, idEntidad, versionEsperada } from '#shared/validadores'
import { AUTENTICACIONES_PPPOE } from '#network/actions/crear_servidor_pppoe'

/** Validadores de la red de acceso (`contratos/red-acceso.md` §4). */

const texto = (max: number) => vine.string().trim().minLength(1).maxLength(max)
const nota = () => vine.string().trim().maxLength(500).nullable().optional()
const empresa = () =>
    idEntidad().nullable().optional().meta({ description: 'Empresa dueña; null = compartida entre empresas' })
/** Nombre de interfaz de RouterOS (sin espacios). */
const interfaz = () =>
    vine
        .string()
        .trim()
        .regex(/^[A-Za-z0-9._-]{1,64}$/)

/*
| OLT y puertos PON
*/

const camposOlt = {
    marca: texto(100).nullable().optional(),
    modelo: texto(100).nullable().optional(),
    empresa_id: empresa(),
    descripcion: nota(),
}

export const listarOltsValidator = vine.compile(
    vine.object({ ...reglasPaginacion, activo: vine.boolean().optional(), empresas: empresasConsulta() }),
)

export const crearOltValidator = vine.compile(vine.object({ nombre: texto(100), ...camposOlt }))

export const editarOltValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        nombre: texto(100).optional(),
        ...camposOlt,
        activo: vine.boolean().optional(),
    }),
)

const identificadorPon = () =>
    vine
        .string()
        .trim()
        .regex(/^[0-9]{1,3}(\/[0-9]{1,3}){1,3}$/)
        .meta({ description: 'marco/slot/puerto como lo escribe la OLT, p. ej. 0/1/3' })

export const crearPuertoPonValidator = vine.compile(
    vine.object({ identificador: identificadorPon(), descripcion: nota() }),
)

/** Lo común de un punto de acceso (`contratos/antenas.md`): PON y antena. */
const redesRango = () =>
    vine.array(idEntidad()).maxLength(50).optional().meta({
        description: 'Rango del punto: reemplazo completo (redes IPv4 de su router, libres de otro punto)',
    })
const camposPunto = {
    zona_id: idEntidad().nullable().optional().meta({ description: 'Área geográfica (sin rango)' }),
    descripcion: nota(),
    origen: vine
        .string()
        .trim()
        .regex(/^[a-z0-9_:-]{1,40}$/)
        .optional()
        .meta({ description: 'argos (por defecto) o el sistema dueño del dato' }),
    id_externo: vine.string().trim().minLength(1).maxLength(100).nullable().optional(),
    redes_ipv4_ids: redesRango(),
}

export const editarPuertoPonValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        identificador: identificadorPon().optional(),
        router_id: idEntidad().optional().meta({
            description:
                'Router del puerto (solo si aún no tiene; cambiarlo es mover-router). Necesario para el rango',
        }),
        activo: vine.boolean().optional(),
        ...camposPunto,
    }),
)

const camposAntena = {
    marca: texto(100).nullable().optional(),
    modelo: texto(100).nullable().optional(),
    ip_gestion: vine.string().trim().ipAddress().nullable().optional(),
    frecuencia_mhz: vine.number().withoutDecimals().min(1).max(100000).nullable().optional(),
    ancho_canal_mhz: vine.number().withoutDecimals().min(1).max(1000).nullable().optional(),
    ssid: texto(64).nullable().optional(),
    coordenadas: coordenadasEnRango().nullable().optional(),
    azimut_grados: vine.number().withoutDecimals().min(0).max(359).nullable().optional(),
    altura_m: vine
        .number()
        .withoutDecimals()
        .min(0)
        .max(1000)
        .nullable()
        .optional()
        .meta({ description: 'Metros' }),
    puerto_gestion: vine
        .number()
        .withoutDecimals()
        .range([1, 65535])
        .nullable()
        .optional()
        .meta({ description: 'Puerto de gestión del equipo (web, SSH o API)' }),
    usuario_gestion: texto(100).nullable().optional().meta({
        description: 'Usuario de gestión; la contraseña se fija con POST /puntos-acceso/:id/fijar-clave',
    }),
}

export const listarPuntosAccesoValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        tipo: vine.enum(['pon', 'antena'] as const).optional(),
        router_id: idEntidad().optional(),
        olt_id: idEntidad().optional(),
        zona_id: idEntidad().optional(),
        activo: vine.boolean().optional(),
        q: vine.string().trim().minLength(1).maxLength(100).optional(),
        empresas: empresasConsulta(),
    }),
)

/** `GET /puntos-acceso/:id/movimientos`: el más reciente primero. */
export const listarMovimientosPuntoValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        estado: vine.enum(['en_curso', 'terminado', 'con_fallos'] as const).optional(),
    }),
)

/** `GET /puntos-acceso/:id/destinos`. */
export const destinosPuntoValidator = vine.compile(vine.object({ empresas: empresasConsulta() }))

/** `POST /puntos-acceso/:id/fijar-clave` (decisión del PM, 4 dic 2026). */
export const fijarClavePuntoValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        clave: vine
            .string()
            .minLength(1)
            .maxLength(200)
            .nullable()
            .meta({ description: 'Contraseña de gestión del equipo; null la borra. Se guarda cifrada' }),
    }),
)

export const listarAntenasValidator = vine.compile(
    vine.object({
        ...reglasPaginacion,
        router_id: idEntidad().optional(),
        zona_id: idEntidad().optional(),
        activo: vine.boolean().optional(),
        q: vine.string().trim().minLength(1).maxLength(100).optional(),
        empresas: empresasConsulta(),
    }),
)

export const crearAntenaValidator = vine.compile(
    vine.object({
        router_id: idEntidad(),
        nombre: texto(100),
        tipo_antena: vine.enum(['sectorial', 'ptmp', 'ptp', 'omni'] as const),
        empresa_id: empresa(),
        activo: vine.boolean().optional(),
        ...camposPunto,
        ...camposAntena,
    }),
)

export const editarAntenaValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        nombre: texto(100).optional(),
        tipo_antena: vine.enum(['sectorial', 'ptmp', 'ptp', 'omni'] as const).optional(),
        empresa_id: empresa(),
        ...camposPunto,
        ...camposAntena,
    }),
)

export const versionPuntoValidator = vine.compile(vine.object({ version: versionEsperada() }))

export const moverRouterPuntoValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        router_id: idEntidad(),
        rango: vine
            .enum(['automatico', 'red', 'mover_red'] as const)
            .optional()
            .meta({
                description:
                    'Rango en el router nuevo (solo si el punto tiene rango): automatico (por defecto, la primera red libre que alcance), red (la de red_id) o mover_red (las redes del rango pasan al router nuevo)',
            }),
        red_id: idEntidad().optional().meta({ description: 'Con rango = red: red del router nuevo' }),
        motivo: vine.string().trim().minLength(3).maxLength(300),
    }),
)

/*
| VLAN
*/

export const listarVlansValidator = vine.compile(
    vine.object({
        olt_id: idEntidad().optional(),
        puerto_pon_id: idEntidad().optional(),
        punto_acceso_id: idEntidad().optional().meta({ description: 'VLAN de ese puerto PON o antena' }),
        empresas: empresasConsulta(),
    }),
)

const camposVlan = {
    nombre: interfaz()
        .optional()
        .meta({ description: 'name de la interfaz en RouterOS; por defecto vlan<vlan_id>' }),
    puerto_pon_id: idEntidad().nullable().optional().meta({ description: 'Máximo 2 VLAN por puerto PON' }),
    punto_acceso_id: idEntidad().nullable().optional().meta({
        description: 'Punto de acceso del que cuelga: puerto PON (máximo 2 VLAN) o antena del mismo router',
    }),
    mtu: vine.number().withoutDecimals().min(576).max(9216).nullable().optional(),
    empresa_id: empresa(),
    descripcion: nota(),
}

export const crearVlanValidator = vine.compile(
    vine.object({
        interfaz_padre: interfaz(),
        vlan_id: vine.number().withoutDecimals().min(1).max(4094),
        ...camposVlan,
    }),
)

export const editarVlanValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        interfaz_padre: interfaz().optional(),
        vlan_id: vine.number().withoutDecimals().min(1).max(4094).optional(),
        ...camposVlan,
    }),
)

/*
| Servidores PPPoE
*/

const camposServidor = {
    vlan_id: idEntidad().nullable().optional().meta({ description: 'VLAN del router; un servidor por VLAN' }),
    interfaz: interfaz()
        .optional()
        .meta({ description: 'Sin VLAN: interfaz física o bridge. Con VLAN se deriva de ella' }),
    service_name: texto(64).optional().meta({ description: 'service-name; por defecto el nombre' }),
    red_ipv4_id: idEntidad()
        .nullable()
        .optional()
        .meta({ description: 'Red del router con gateway: su gateway es el local-address' }),
    ipv6_pool_enlace_id: idEntidad().nullable().optional(),
    ipv6_pool_delegacion_id: idEntidad().nullable().optional(),
    perfil_base: texto(64)
        .optional()
        .meta({ description: 'Perfil del que se copian las propiedades que no son direcciones (default)' }),
    max_mtu: vine.number().withoutDecimals().min(576).max(9000).optional(),
    max_mru: vine.number().withoutDecimals().min(576).max(9000).optional(),
    mrru: vine.number().withoutDecimals().min(1500).max(65535).nullable().optional(),
    autenticacion: vine.array(vine.enum(AUTENTICACIONES_PPPOE)).minLength(1).distinct().optional(),
    keepalive_timeout: vine.number().withoutDecimals().min(0).max(3600).optional(),
    una_sesion_por_host: vine.boolean().optional(),
    max_sesiones: vine.number().withoutDecimals().min(1).max(100000).nullable().optional(),
    empresa_id: empresa(),
    descripcion: nota(),
}

export const crearServidorPppoeValidator = vine.compile(vine.object({ nombre: texto(64), ...camposServidor }))

export const editarServidorPppoeValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        nombre: texto(64).optional(),
        ...camposServidor,
        activo: vine.boolean().optional(),
    }),
)

/*
| Adoptar
*/

const rosId = () => vine.string().trim().minLength(1).maxLength(32).meta({ description: '.id de RouterOS' })

export const adoptarRedAccesoValidator = vine.compile(
    vine.object({
        vlans: vine
            .array(
                vine.object({
                    ros_id: rosId(),
                    puerto_pon_id: idEntidad().nullable().optional(),
                    empresa_id: empresa(),
                    descripcion: nota(),
                }),
            )
            .maxLength(500)
            .optional(),
        servidores_pppoe: vine
            .array(
                vine.object({
                    ros_id: rosId(),
                    nombre: texto(64).optional(),
                    red_ipv4_id: idEntidad().nullable().optional(),
                    ipv6_pool_enlace_id: idEntidad().nullable().optional(),
                    ipv6_pool_delegacion_id: idEntidad().nullable().optional(),
                    empresa_id: empresa(),
                    descripcion: nota(),
                }),
            )
            .maxLength(500)
            .optional(),
    }),
)

export const tomarControlValidator = vine.compile(
    vine.object({
        version: versionEsperada(),
        huella: vine.string().trim().minLength(1).maxLength(128).meta({
            description: 'huella de la vista previa (409 router_cambio si el router cambió)',
        }),
    }),
)
