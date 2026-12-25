import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { NoEncontrado } from '#shared/errores'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'
import { filtrarPorAlcance, type Alcance } from '#core/acl'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import type { ControlVelocidad } from '#network/velocidad'
import { dimensionesServicio, servicioEnEmpresas, type TipoConexion } from '#core/consultas/servicios'
import { estrategiasDeFila, type EstrategiasRouter } from '#network/estrategia_velocidad'
import { sqlContactoRouter } from '#network/contacto_router'
import { sqlGatewayEfectivo, sqlOcupacionRedV4, type Ocupacion } from '#network/ocupacion'
import { sinCampos } from '#network/consultas/ipv6'
import {
    motivoSinCorteTunel,
    sqlTunelRegistrado,
    type MotivoSinCorteTunel,
} from '#network/conexion/tunel_corte'

/**
 * Lecturas de routers y redes IPv4. Las credenciales nunca salen: solo `tiene_api_password` y
 * `tiene_radius_secret`.
 */

export interface RouterVista {
    id: number
    nombre: string
    host: string
    api_usuario: string | null
    tiene_api_password: boolean
    tiene_radius_secret: boolean
    /** IP del NAS para RADIUS y CoA; null solo en un router sin RADIUS (`modo_seguridad = 'api'`) */
    nas_ip: string | null
    /** `radius`: PPPoE por RADIUS. `api`: router sin RADIUS, solo `ip_estatica`/`dhcp_fija` por la API REST */
    modo_seguridad: 'radius' | 'api'
    /**
     * Tipo de conexión de los servicios del router (decisión del PM, 5 nov): los nuevos lo toman de aquí;
     * se cambia con `routers.cambiar_tipo_conexion` (`contratos/tipo-conexion-router.md`)
     */
    tipo_conexion: TipoConexion
    /**
     * Cómo identifica el portal al suspendido (`contratos/corte-identificacion.md`): `ip` o `codigo`
     * (el proxy del router redirige a `/corte?c=`)
     */
    corte_identificacion: 'ip' | 'codigo'
    /** «No usar IPv6 en este router» (decisión del PM, 17 dic): sin avisos de IPv6 en el direccionamiento */
    ipv6_desactivado: boolean
    /** RADIUS-9: sus clientes pueden entrar por otro NAS registrado (por defecto false) */
    permitir_otros_nas: boolean
    /** cola simple por servicio o árbol con PCQ por plan (`contratos/velocidad.md`) */
    control_velocidad: ControlVelocidad
    /** estrategia de control de velocidad por tipo de conexión (`contratos/control-velocidad.md`) */
    estrategia_velocidad: EstrategiasRouter
    /** versión de RouterOS leída del router (`/system/resource`); null = no se sabe */
    routeros_version: string | null
    /** techo del padre global; null = sin techo */
    capacidad_bajada_kbps: number | null
    capacidad_subida_kbps: number | null
    /** `https://host:puerto` de la API REST; null = `https://<host>` */
    api_url: string | null
    /** verificar el certificado TLS del router */
    api_tls_verificar: boolean
    /** hay una CA propia cargada (el PEM nunca sale por la API) */
    tiene_api_ca: boolean
    /** `server` del lease DHCP de `dhcp_fija`; null = `ROUTEROS_DHCP_SERVIDOR` (o `all`) */
    dhcp_servidor: string | null
    /** interfaz del ARP estático del amarre IP-MAC; null = `ROUTEROS_INTERFAZ_CLIENTES` */
    interfaz_clientes: string | null
    /** @deprecated derivado de `control_velocidad` (`arbol_pcq` → `pcq`) */
    modo_velocidad: 'simple' | 'pcq'
    /** empresa por defecto de los servicios nuevos (multiempresa) */
    empresa_sugerida_id: number | null
    /** perfil de QoS por clases (`contratos/qos.md`); null = el predeterminado */
    qos_perfil_id: number | null
    /** zona del router (opcional; no cambia el alcance del ACL) */
    zona_id: number | null
    /** ubicación `"lat,lng"` (`network.routers.coordenadas`); null = sin ubicar */
    coordenadas: string | null
    activo: boolean
    /** serial-number (RouterBOARD) o software-id (CHR) leído por el sondeo; null = no se conoce */
    serial: string | null
    /** router que lo absorbió con `routers.unir` (queda inactivo); null = no está unido */
    unido_a_id: number | null
    /** null = ninguna fuente periódica lo mide (`app/network/contacto_router.ts`) */
    en_linea: boolean | null
    /** última vez que respondió o mandó accounting; null = nunca */
    ultimo_contacto: string | null
    /**
     * El dst-nat de sus suspendidos va al portal por el túnel WireGuard, sin NAT (`corteTunelDeRouter`,
     * `contratos/corte-identificacion.md` §5 ter.3). Solo lectura, derivado de la configuración.
     */
    corte_por_tunel: boolean
    /** por qué no va por el túnel; null si `corte_por_tunel` */
    corte_por_tunel_motivo: MotivoSinCorteTunel | null
    version: number
    created_at: string
    updated_at: string
}

export type UsoRedIpv4 = 'clientes' | 'publica' | 'gestion'

/**
 * Lo que agrega `GET /routers` (el listado) a cada router para el Inicio (Red y Salud de los routers):
 * servicios de la empresa activa y del alcance del usuario. No va en `verRouter` ni en las respuestas de
 * las acciones.
 */
export interface ServiciosRouter {
    /** servicios `activo` o `limitado` del router: los que se quedan sin navegar si no responde */
    servicios_activos: number
    /** de ellos, los PPPoE: los únicos que abren sesión (base del % de servicios en línea) */
    servicios_pppoe_activos: number
    /** servicios `activo` o `limitado` con una sesión abierta (`network.sesiones.fin IS NULL`) */
    servicios_conectados: number
}

export type RouterListado = RouterVista & ServiciosRouter

export interface RedIpv4Vista {
    id: number
    router_id: number
    nombre: string | null
    cidr: string
    gateway: string | null
    /** el gateway o, sin él, la primera IP utilizable: el local-address del PPPoE (`contratos/red-acceso.md` §2) */
    gateway_efectivo: string
    /** true = la red no tiene gateway y `gateway_efectivo` es su primera IP utilizable */
    gateway_derivado: boolean
    /** servicio que ya tenía asignado el gateway derivado (dato anterior a la regla); null si nadie */
    gateway_ocupado_por: number | null
    tipo: 'estatico' | 'pool'
    rango_inicio: string | null
    rango_fin: string | null
    dns_primario: string | null
    dns_secundario: string | null
    /** red de IPs públicas (decisión del PM 30) */
    publica: boolean
    /**
     * Para qué es la red (decisión del PM, 17 dic): `clientes`, `publica` (= `publica`) o `gestion`
     * (equipos propios: no se entrega a servicios ni suma en las cifras de clientes)
     */
    uso: UsoRedIpv4
    ocupacion: Ocupacion
    version: number
    created_at: string
    updated_at: string
}

function columnasRouter() {
    const contacto = sqlContactoRouter()
    return [
        ...COLUMNAS_ROUTER,
        db.raw(`${contacto.enLinea} AS en_linea`),
        db.raw(`${contacto.ultimoContacto} AS ultimo_contacto`),
        db.raw(`${sqlTunelRegistrado()} AS tunel_registrado`),
    ]
}

const COLUMNAS_ROUTER = [
    'id',
    'nombre',
    'host',
    'api_usuario',
    db.raw('(api_password IS NOT NULL) AS tiene_api_password'),
    db.raw('(radius_secret IS NOT NULL) AS tiene_radius_secret'),
    db.raw('host(nas_ip) AS nas_ip'),
    'modo_seguridad',
    'tipo_conexion',
    'corte_identificacion',
    'ipv6_desactivado',
    'permitir_otros_nas',
    'control_velocidad',
    'estrategia_velocidad',
    'routeros_version',
    'capacidad_bajada_kbps',
    'capacidad_subida_kbps',
    'api_url',
    'api_tls_verificar',
    db.raw('(api_ca IS NOT NULL) AS tiene_api_ca'),
    'dhcp_servidor',
    'interfaz_clientes',
    db.raw(`CASE control_velocidad WHEN 'arbol_pcq' THEN 'pcq' ELSE 'simple' END AS modo_velocidad`),
    'empresa_sugerida_id',
    'zona_id',
    'qos_perfil_id',
    'coordenadas',
    'activo',
    'serial',
    'unido_a_id',
    'version',
    'created_at',
    'updated_at',
]

/**
 * Multiempresa: un router es infraestructura compartida. Con `empresas` (filtro de
 * `empresasDeLaLista`) salen los routers sin empresa sugerida, los sugeridos para esas empresas y
 * los que tienen servicios de ellas. null = todos.
 */
export async function listarRouters(
    filtros: OpcionesPaginacion & { activo?: boolean },
    alcance?: Alcance,
    empresas: number[] | null = null,
): Promise<Pagina<RouterListado>> {
    const consulta = db.from('network.routers').select(columnasRouter())
    if (filtros.activo !== undefined) consulta.where('activo', filtros.activo)
    filtrarPorAlcance(consulta, alcance, { router: (q, ids) => q.whereIn('id', ids) })
    filtrarPorEmpresa(consulta, empresas, (q, ids) =>
        q.where((w) =>
            w
                .whereNull('network.routers.empresa_sugerida_id')
                .orWhereIn('network.routers.empresa_sugerida_id', ids)
                .orWhereExists((s) =>
                    s
                        .from('core.servicios as s_em')
                        .whereRaw('s_em.router_id = network.routers.id')
                        .whereIn('s_em.empresa_id', ids),
                ),
        ),
    )
    const pagina = await paginar<FilaRouter>(consulta, filtros)
    const conteos = await serviciosPorRouter(
        pagina.data.map((r) => r.id),
        alcance,
        empresas,
    )
    return {
        ...pagina,
        data: pagina.data.map((fila) => ({
            ...conEstrategia(fila),
            ...(conteos.get(Number(fila.id)) ?? SIN_SERVICIOS),
        })),
    }
}

const SIN_SERVICIOS: ServiciosRouter = {
    servicios_activos: 0,
    servicios_pppoe_activos: 0,
    servicios_conectados: 0,
}

/**
 * Conteos de `ServiciosRouter` de esos routers, con la empresa activa (`empresas`, null = todas) y el
 * alcance del usuario sobre los servicios (router o zona del cliente), igual que `GET /servicios`.
 * Lectura en vivo (índices `servicios(router_id)` y `sesiones_servicio_activa`): sin caché.
 */
export async function serviciosPorRouter(
    routers: number[],
    alcance?: Alcance,
    empresas: number[] | null = null,
): Promise<Map<number, ServiciosRouter>> {
    if (routers.length === 0) return new Map()
    const consulta = db
        .from('core.servicios as s')
        .whereIn('s.router_id', routers)
        .whereIn('s.estado', ['activo', 'limitado'])
        .groupBy('s.router_id')
        .select(
            's.router_id',
            db.raw('count(*)::int AS servicios_activos'),
            db.raw(`(count(*) FILTER (WHERE s.tipo_conexion = 'pppoe'))::int AS servicios_pppoe_activos`),
            db.raw(
                `(count(*) FILTER (WHERE EXISTS (
                    SELECT 1 FROM network.sesiones ses WHERE ses.servicio_id = s.id AND ses.fin IS NULL
                )))::int AS servicios_conectados`,
            ),
        )
    filtrarPorAlcance(consulta, alcance, dimensionesServicio)
    filtrarPorEmpresa(consulta, empresas, servicioEnEmpresas)
    const filas = (await consulta) as Array<ServiciosRouter & { router_id: number }>
    return new Map(
        filas.map((f) => [
            Number(f.router_id),
            {
                servicios_activos: Number(f.servicios_activos),
                servicios_pppoe_activos: Number(f.servicios_pppoe_activos),
                servicios_conectados: Number(f.servicios_conectados),
            },
        ]),
    )
}

type FilaRouter = Omit<RouterVista, 'corte_por_tunel' | 'corte_por_tunel_motivo'> & {
    tunel_registrado: boolean
}

/**
 * La estrategia de la vista con la misma regla que el dispatcher (`estrategiasDeFila`) y el corte por
 * el túnel con la misma regla que `corteTunelDeRouter` (`motivoSinCorteTunel`).
 */
function conEstrategia(fila: FilaRouter): RouterVista {
    const { tunel_registrado: tunelRegistrado, ...resto } = fila
    const motivo = motivoSinCorteTunel({ ...resto, tunel_registrado: tunelRegistrado })
    return {
        ...resto,
        estrategia_velocidad: estrategiasDeFila(fila.estrategia_velocidad, fila.control_velocidad),
        corte_por_tunel: motivo === null,
        corte_por_tunel_motivo: motivo,
    }
}

export async function verRouter(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<RouterVista> {
    const fila = (await cliente
        .from('network.routers')
        .where('id', id)
        .select(columnasRouter())
        .first()) as FilaRouter | null
    if (!fila) throw new NoEncontrado(`El router ${id} no existe`)
    return conEstrategia(fila)
}

const COLUMNAS_RED = [
    'r.id',
    'r.router_id',
    'r.nombre',
    db.raw('r.cidr::text AS cidr'),
    db.raw('host(r.gateway) AS gateway'),
    'r.tipo',
    db.raw('host(r.rango_inicio) AS rango_inicio'),
    db.raw('host(r.rango_fin) AS rango_fin'),
    db.raw('host(r.dns_primario) AS dns_primario'),
    db.raw('host(r.dns_secundario) AS dns_secundario'),
    'r.publica',
    db.raw(`CASE WHEN r.gestion THEN 'gestion' WHEN r.publica THEN 'publica' ELSE 'clientes' END AS uso`),
    db.raw(`host(${sqlGatewayEfectivo('r')}) AS gateway_efectivo`),
    db.raw('r.gateway IS NULL AS gateway_derivado'),
    db.raw(
        `(SELECT g.servicio_id FROM network.ipv4_asignaciones g
           WHERE g.red_id = r.id AND g.fin IS NULL AND g.ip = ${sqlGatewayEfectivo('r')} LIMIT 1) AS gateway_ocupado_por`,
    ),
    db.raw(`${sqlOcupacionRedV4('r')} AS ocupacion`),
    'r.version',
    'r.created_at',
    'r.updated_at',
]

export async function listarRedesIpv4(routerId: number): Promise<RedIpv4Vista[]> {
    await verRouter(routerId)
    return (await db
        .from('network.redes_ipv4 as r')
        .where('r.router_id', routerId)
        .orderBy('r.cidr')
        .select(COLUMNAS_RED)) as RedIpv4Vista[]
}

export async function verRedIpv4(id: number, cliente: QueryClientContract = db.connection()) {
    const fila = (await cliente
        .from('network.redes_ipv4 as r')
        .where('r.id', id)
        .select(COLUMNAS_RED)
        .first()) as RedIpv4Vista | null
    if (!fila) throw new NoEncontrado(`La red IPv4 ${id} no existe`)
    return fila
}

/** Campos de una red para `audit.cambios` (sin la ocupación, que es calculada). */
export function redParaAuditoria(red: RedIpv4Vista) {
    return sinCampos(red, ['ocupacion', 'gateway_efectivo', 'gateway_derivado', 'gateway_ocupado_por'])
}
