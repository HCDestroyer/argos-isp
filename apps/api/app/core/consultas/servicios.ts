import { sqlLocalAddress, sqlLocalAddressDerivado } from '#network/red_acceso/local_address'
import { isIP } from 'node:net'
import { sqlExterno, type IdExterno } from '#core/ids_externos'
import type { TipoPlan } from '#network/tipos_plan'
import type { ComponenteServicio, TipoServicio } from '#core/tipos_servicio'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { DatabaseQueryBuilderContract } from '@adonisjs/lucid/types/querybuilder'
import { NoEncontrado } from '#shared/errores'
import { precioEfectivoSql } from '#billing/configuracion'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'
import type { EstadoServicioConPendiente } from '#shared/eventos'
import type { PlantaServicio } from '#core/instalacion'
import { filtrarPorAlcance, type Alcance, type DimensionesRecurso, type FiltrosDimension } from '#core/acl'
import { filtrarPorEmpresa } from '#shared/empresa_activa'

/**
 * Lecturas de servicios. La vista incluye la IPv4 y los prefijos IPv6 vigentes y la bandera
 * `promesa_activa`. `pass_ppp` nunca sale (ver `VerCredencialesServicio`).
 */

export type ModoIpv6 = 'radius_servicio' | 'radius_pool' | 'duid' | 'estatico' | 'ninguno'

/**
 * Cómo se conecta el servicio (`.claude/integration/contratos/routeros.md`): `pppoe` por RADIUS;
 * `ip_estatica` y `dhcp_fija` sin credenciales, controlados por la API REST de RouterOS (A2).
 */
export const TIPOS_CONEXION = ['pppoe', 'ip_estatica', 'dhcp_fija'] as const
export type TipoConexion = (typeof TIPOS_CONEXION)[number]

export interface ServicioVista {
    id: number
    /** `S-000412`: automático, único e inmutable (contrato Iris 0.10.0 §3.7, A45) */
    codigo: string
    /** opcional, hasta 60 («Casa», «Negocio»); texto del cliente, nunca a logs (A45) */
    nombre: string | null
    cliente_id: number
    /** empresa (NIT) que factura el servicio (`core.empresas`) */
    empresa_id: number
    /** null solo en un servicio de `cable` (no usa router) */
    router_id: number | null
    plan_id: number
    /** `internet` (por defecto), `cable`, `iptv` o `mixto`; siempre el del plan (`contratos/tipos-servicio.md`) */
    tipo_servicio: TipoServicio
    /** componentes del plan del servicio (el propio tipo en los simples); no se duplican en el servicio */
    componentes: ComponenteServicio[]
    /** televisores o decodificadores (informativo) o null */
    puntos: number | null
    plantilla_facturacion_id: number | null
    estado: EstadoServicioConPendiente
    promesa_activa: boolean
    suspension_manual: boolean
    suspension_manual_motivo: string | null
    tipo_conexion: TipoConexion
    /** null fuera de `pppoe` */
    user_ppp: string | null
    /** ARP estático IP-MAC en el router (solo sin PPPoE) */
    amarre_ip_mac: boolean
    mac: string | null
    direccion: string | null
    /** cómo llegar, texto libre (pedido A12 de Iris) */
    referencia: string | null
    /** contacto en sitio (pedido A13 de Iris): quien recibe al técnico y su teléfono normalizado */
    contacto_nombre: string | null
    contacto_telefono: string | null
    coordenadas: string | null
    /** precisión del GPS de las coordenadas, en metros (Iris 0.10.0 §3.4.6), o null */
    precision_m: number | null
    fecha_instalacion: string | null
    /** activación de la instalación (inicio de facturación); null mientras está pendiente */
    instalado_en: string | null
    /** referencia de planta de la instalación (pedido A9 de Iris) o null */
    planta: PlantaServicio | null
    costo_override: string | null
    /**
     * Precio mensual efectivo (contrato Iris 0.8.0): `costo_override` o el precio del plan vigente,
     * IVA incluido, 2 decimales (`precioMensualSql`)
     */
    precio_mensual: string
    /** siempre `GTQ` */
    moneda: 'GTQ'
    excluir_firewall: boolean
    ipv4: string | null
    prefijo_enlace_v6: string | null
    prefijo_delegado_v6: string | null
    ipv6_modo: ModoIpv6
    ipv6_duid: string | null
    /** servidor PPPoE del router (`contratos/red-acceso.md` §3); null fuera de PPPoE o sin servidores */
    servidor_pppoe_id: number | null
    /** punto de acceso: puerto PON o antena (`contratos/antenas.md`); null sin punto */
    punto_acceso_id: number | null
    punto_acceso: { id: number; tipo: 'pon' | 'antena'; nombre: string } | null
    /** cambió de router y el nuevo no tenía IP pública libre: pendiente de decidir (decisión del PM, 3 dic) */
    ip_publica_pendiente_desde: string | null
    /** `local-address` del PPPoE: gateway de la red de su IPv4 o de su servidor (calculado, §2) */
    local_address: string | null
    /** true = la red no tiene gateway: el local-address es su primera IP utilizable */
    local_address_derivado: boolean
    cliente_nombre: string
    plan_nombre: string
    /** tipo del plan del servicio (solo lectura, derivado de `network.planes.tipo`) */
    plan_tipo: TipoPlan
    router_nombre: string
    zona_nombre: string | null
    /** excepciones a la plantilla de facturación `{ campo: valor }` (tarea 11) */
    excepciones: Record<string, unknown>
    /**
     * Plan temporal `programado` o `activo` (lealtad, `core.servicios_planes_temporales`), o null.
     * Activo: `plan_id` ya es el temporal y `plan_original_id` es el plan base al que vuelve.
     */
    plan_temporal: PlanTemporalResumen | null
    /** id en el sistema de origen (`core.ids_externos`, importador) o null */
    externo: IdExterno | null
    /**
     * Acceso a la TV de un servicio con IPTV (`contratos/nodo-iptv.md` §7) o null: el usuario de TV, el id
     * del abonado en Nodo y de dónde es la contraseña. Nunca la contraseña.
     */
    iptv: ServicioIptvResumen | null
    /** adicionales activos del servicio, resumidos (diseño «Servicios del cliente» ◆2); nunca la credencial */
    adicionales: AdicionalServicioResumen[]
    /**
     * Estado de la cola hacia Nodo del servicio (◆3): solo en `GET /servicios`, `GET /servicios/:id` y
     * `GET /clientes/:id/servicios`, con `nodo.ver`; null sin el permiso, sin conector o sin envíos
     */
    nodo?: EstadoNodoServicio | null
    version: number
    created_at: string
    updated_at: string
}

export interface ServicioIptvResumen {
    usuario: string
    abonado_id: string | null
    /** `argos`: la generó o la recibió Argos; `nodo`: se ligó un abonado de Nodo y la contraseña se puso allí */
    origen_contrasena: 'argos' | 'nodo' | 'iris'
    vinculado_en: string | null
    primer_ingreso_en: string | null
}

export interface AdicionalServicioResumen {
    /** id de la asignación (`/servicios/:id/adicionales/:asignacion_id`) */
    id: number
    adicional_id: number
    nombre: string
    modalidad: string
    estado: string
    /** precio cobrado (texto con 2 decimales) o null (incluido o cortesía) */
    precio: string | null
    bloqueo: string | null
}

export interface EstadoNodoServicio {
    /**
     * estado del último envío del servicio a Nodo (`pendiente`, `enviado`, `rechazado`, `fallido`,
     * `descartado`), o `sin_conector` (la empresa no tiene el conector encendido y configurado) o
     * `sin_envios` (todavía no se mandó nada)
     */
    estado: string
    /** null en `sin_conector` y `sin_envios` */
    envio_id: number | null
    intentos: number
    proximo_intento_en: string | null
    /** `code` del problem+json de Nodo (rechazado) */
    code: string | null
    detail: string | null
    /** null en `sin_conector` y `sin_envios` */
    actualizado_en: string | null
}

export interface PlanTemporalResumen {
    id: number
    plan_id: number
    plan_original_id: number
    inicio: string
    fin: string
    estado: 'programado' | 'activo'
    origen: 'lealtad' | 'manual'
    origen_id: number | null
    version: number
}

/** Moneda de `precio_mensual` (contrato Iris 0.8.0): los planes no tienen moneda. */
export const MONEDA_SERVICIO = 'GTQ'

/**
 * Precio mensual efectivo del servicio `alias` (fila de `core.servicios`), como texto con 2
 * decimales: el precio con el que Argos lo factura, `costo_override ?? precio del plan vigente`, IVA
 * incluido. Un plan temporal activo cuenta, porque `plan_id` ya es el temporal. No incluye
 * adicionales, descuentos, mora, prorrateo ni cargos únicos. Es la misma regla de `leerServicio`
 * (`#billing/configuracion`, `precio`).
 */
export function precioMensualSql(alias = 's'): string {
    // Un solo cálculo de precio en todo Argos: el de facturación (`precioEfectivoSql`).
    return `(${precioEfectivoSql(alias)}::text)`
}

function columnas(cliente: QueryClientContract) {
    return [
        's.id',
        's.codigo',
        's.nombre',
        's.cliente_id',
        's.empresa_id',
        's.router_id',
        's.plan_id',
        's.tipo_servicio',
        cliente.raw(
            `(SELECT p_c.componentes FROM network.planes p_c WHERE p_c.id = s.plan_id) AS componentes`,
        ),
        's.puntos',
        's.plantilla_facturacion_id',
        's.estado',
        's.suspension_manual',
        's.suspension_manual_motivo',
        cliente.raw(
            `EXISTS (SELECT 1 FROM billing.promesas p WHERE p.servicio_id = s.id AND p.estado = 'activa') AS promesa_activa`,
        ),
        's.tipo_conexion',
        's.user_ppp',
        's.amarre_ip_mac',
        cliente.raw('s.mac::text AS mac'),
        's.direccion',
        's.referencia',
        's.contacto_nombre',
        's.contacto_telefono',
        's.coordenadas',
        's.precision_m',
        cliente.raw(`to_char(s.fecha_instalacion, 'YYYY-MM-DD') AS fecha_instalacion`),
        's.instalado_en',
        's.planta',
        's.costo_override',
        cliente.raw(`${precioMensualSql('s')} AS precio_mensual`),
        cliente.raw(`'${MONEDA_SERVICIO}'::text AS moneda`),
        's.excluir_firewall',
        cliente.raw(
            `(SELECT host(a.ip) FROM network.ipv4_asignaciones a WHERE a.servicio_id = s.id AND a.fin IS NULL LIMIT 1) AS ipv4`,
        ),
        cliente.raw(
            `(SELECT a.prefijo::text FROM network.ipv6_asignaciones a WHERE a.servicio_id = s.id AND a.fin IS NULL AND a.tipo = 'enlace' LIMIT 1) AS prefijo_enlace_v6`,
        ),
        cliente.raw(
            `(SELECT a.prefijo::text FROM network.ipv6_asignaciones a WHERE a.servicio_id = s.id AND a.fin IS NULL AND a.tipo = 'delegacion' LIMIT 1) AS prefijo_delegado_v6`,
        ),
        's.ipv6_modo',
        's.ipv6_duid',
        's.servidor_pppoe_id',
        's.punto_acceso_id',
        cliente.raw(
            `(SELECT json_build_object('id', pa.id, 'tipo', pa.tipo, 'nombre', COALESCE(pa.nombre, o_pa.nombre || ' · ' || pa.identificador)) FROM network.puntos_acceso pa LEFT JOIN network.olts o_pa ON o_pa.id = pa.olt_id WHERE pa.id = s.punto_acceso_id) AS punto_acceso`,
        ),
        's.ip_publica_pendiente_desde',
        cliente.raw(`${sqlLocalAddress('s')} AS local_address`),
        cliente.raw(`${sqlLocalAddressDerivado('s')} AS local_address_derivado`),
        // nombres para pantallas sin permiso de ver routers, planes o zonas
        cliente.raw(
            `(SELECT c_n.nombre FROM core.clientes c_n WHERE c_n.id = s.cliente_id) AS cliente_nombre`,
        ),
        cliente.raw(`(SELECT p_n.nombre FROM network.planes p_n WHERE p_n.id = s.plan_id) AS plan_nombre`),
        cliente.raw(`(SELECT p_t.tipo FROM network.planes p_t WHERE p_t.id = s.plan_id) AS plan_tipo`),
        cliente.raw(
            `(SELECT r_n.nombre FROM network.routers r_n WHERE r_n.id = s.router_id) AS router_nombre`,
        ),
        cliente.raw(
            `(SELECT z_n.nombre FROM core.clientes c_z JOIN core.zonas z_n ON z_n.id = c_z.zona_id WHERE c_z.id = s.cliente_id) AS zona_nombre`,
        ),
        cliente.raw(
            `(SELECT coalesce(jsonb_object_agg(e.campo, e.valor ORDER BY e.campo), '{}'::jsonb) FROM core.servicios_excepciones e WHERE e.servicio_id = s.id) AS excepciones`,
        ),
        cliente.raw(
            `(SELECT jsonb_build_object('id', pt.id, 'plan_id', pt.plan_id, 'plan_original_id', pt.plan_original_id, 'inicio', pt.inicio, 'fin', pt.fin, 'estado', pt.estado, 'origen', pt.origen, 'origen_id', pt.origen_id, 'version', pt.version) FROM core.servicios_planes_temporales pt WHERE pt.servicio_id = s.id AND pt.estado IN ('programado', 'activo') LIMIT 1) AS plan_temporal`,
        ),
        cliente.raw(sqlExterno('servicio', 's.id')),
        cliente.raw(
            `(SELECT jsonb_build_object('usuario', si.usuario, 'abonado_id', si.abonado_id, 'origen_contrasena', si.origen_contrasena, 'vinculado_en', si.vinculado_en, 'primer_ingreso_en', si.primer_ingreso_en) FROM core.servicios_iptv si WHERE si.servicio_id = s.id) AS iptv`,
        ),
        cliente.raw(
            `(SELECT coalesce(jsonb_agg(jsonb_build_object('id', sa_r.id, 'adicional_id', sa_r.adicional_id, 'nombre', a_r.nombre, 'modalidad', sa_r.modalidad, 'estado', sa_r.estado, 'precio', sa_r.precio::text, 'bloqueo', sa_r.bloqueo) ORDER BY sa_r.id), '[]'::jsonb) FROM core.servicios_adicionales sa_r JOIN core.adicionales a_r ON a_r.id = sa_r.adicional_id WHERE sa_r.servicio_id = s.id AND sa_r.estado = 'activo') AS adicionales`,
        ),
        's.version',
        's.created_at',
        's.updated_at',
    ]
}

/** Cómo se filtra `core.servicios as s` por alcance. */
export const dimensionesServicio: FiltrosDimension = {
    router: (q, ids) => q.whereIn('s.router_id', ids),
    zona: (q, ids) =>
        q.whereExists((c) =>
            c.from('core.clientes as c_al').whereRaw('c_al.id = s.cliente_id').whereIn('c_al.zona_id', ids),
        ),
}

export async function verServicio(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<ServicioVista> {
    const fila = (await cliente
        .from('core.servicios as s')
        .where('s.id', id)
        .select(columnas(cliente))
        .first()) as ServicioVista | null
    if (!fila) throw new NoEncontrado(`El servicio ${id} no existe`)
    return fila
}

export interface FiltrosServicios extends OpcionesPaginacion {
    q?: string
    cliente_id?: number
    router_id?: number
    plan_id?: number
    /** puerto PON o antena del servicio (`contratos/antenas.md`) */
    punto_acceso_id?: number
    /** con una IPv4 vigente de esa red (Redes › «Ver sus servicios», decisión del PM 17 dic) */
    red_ipv4_id?: number
    estado?: EstadoServicioConPendiente
    tipo_conexion?: TipoConexion
    /** zona del cliente del servicio */
    zona_id?: number
    /** alguna factura del servicio en estado `vencida` (true) o ninguna (false) */
    con_deuda_vencida?: boolean
    /** tipo del plan del servicio */
    tipo?: TipoPlan
    /** tipo de servicio: `internet`, `cable`, `iptv` o `mixto` */
    tipo_servicio?: TipoServicio
    /** sin los servicios `retirado` (contrato Iris 0.8.0) */
    excluir_retirados?: boolean
    /** modelo de la ONU (tipo de SmartOLT o clase del ACS), sin mayúsculas (A6, ◆8 de «Configuración de TV») */
    modelo_onu?: string
    /**
     * true: no retirados con `ip_publica_pendiente_desde` (cambio de router sin IP pública libre,
     * `contratos/antenas.md` §4); false: sin la marca
     */
    ip_publica_pendiente?: boolean
    /**
     * false: `q` busca solo por el nombre del cliente, sin IPv4, prefijo IPv6 ni user_ppp. Por
     * defecto true (contrato Iris 0.8.1).
     */
    buscar_red?: boolean
}

/**
 * `empresas`: filtro de `empresasDeLaLista` (multiempresa); null o ausente = todas.
 */
export async function listarServicios(
    filtros: FiltrosServicios,
    alcance?: Alcance,
    empresas: number[] | null = null,
): Promise<Pagina<ServicioVista>> {
    const cliente = db.connection()
    const consulta = cliente.from('core.servicios as s').select(columnas(cliente))
    if (filtros.cliente_id) consulta.where('s.cliente_id', filtros.cliente_id)
    if (filtros.router_id) consulta.where('s.router_id', filtros.router_id)
    if (filtros.plan_id) consulta.where('s.plan_id', filtros.plan_id)
    if (filtros.punto_acceso_id) consulta.where('s.punto_acceso_id', filtros.punto_acceso_id)
    if (filtros.red_ipv4_id) {
        consulta.whereExists((a) =>
            a
                .from('network.ipv4_asignaciones as a_red')
                .whereRaw('a_red.servicio_id = s.id')
                .whereNull('a_red.fin')
                .where('a_red.red_id', filtros.red_ipv4_id!),
        )
    }
    if (filtros.estado) consulta.where('s.estado', filtros.estado)
    if (filtros.excluir_retirados) consulta.whereNot('s.estado', 'retirado')
    if (filtros.ip_publica_pendiente === true) {
        consulta.whereNotNull('s.ip_publica_pendiente_desde').whereNot('s.estado', 'retirado')
    } else if (filtros.ip_publica_pendiente === false) {
        consulta.whereNull('s.ip_publica_pendiente_desde')
    }
    if (filtros.tipo_conexion) consulta.where('s.tipo_conexion', filtros.tipo_conexion)
    if (filtros.tipo_servicio) consulta.where('s.tipo_servicio', filtros.tipo_servicio)
    if (filtros.modelo_onu) {
        consulta.whereExists((c) =>
            c
                .from('integraciones.equipos_servicio as e_mo')
                .whereRaw('e_mo.servicio_id = s.id')
                .whereRaw('lower(btrim(coalesce(e_mo.smartolt_onu_tipo, e_mo.modelo))) = lower(?)', [
                    filtros.modelo_onu!.trim(),
                ]),
        )
    }
    if (filtros.tipo) {
        consulta.whereExists((c) =>
            c
                .from('network.planes as p_tf')
                .whereRaw('p_tf.id = s.plan_id')
                .where('p_tf.tipo', filtros.tipo!),
        )
    }
    if (filtros.zona_id) {
        consulta.whereExists((c) =>
            c
                .from('core.clientes as c_zf')
                .whereRaw('c_zf.id = s.cliente_id')
                .where('c_zf.zona_id', filtros.zona_id!),
        )
    }
    if (filtros.con_deuda_vencida !== undefined) {
        const deuda = (f: DatabaseQueryBuilderContract<any>) =>
            f
                .from('billing.facturas as f_v')
                .whereRaw('f_v.servicio_id = s.id')
                .where('f_v.estado', 'vencida')
        if (filtros.con_deuda_vencida) consulta.whereExists(deuda)
        else consulta.whereNotExists(deuda)
    }
    if (filtros.q) {
        const texto = filtros.q.trim()
        const buscarRed = filtros.buscar_red ?? true
        if (buscarRed && isIP(texto)) {
            consulta.where((w) =>
                w
                    .whereExists((a) =>
                        a
                            .from('network.ipv4_asignaciones as a4')
                            .whereRaw('a4.servicio_id = s.id')
                            .whereNull('a4.fin')
                            .whereRaw('a4.ip = ?::inet', [texto]),
                    )
                    .orWhereExists((a) =>
                        a
                            .from('network.ipv6_asignaciones as a6')
                            .whereRaw('a6.servicio_id = s.id')
                            .whereNull('a6.fin')
                            .whereRaw('a6.prefijo >>= ?::inet', [texto]),
                    ),
            )
        } else {
            const patron = `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
            consulta.where((w) => {
                if (buscarRed) w.orWhereILike('s.user_ppp', patron)
                w.orWhereExists((c) =>
                    c
                        .from('core.clientes as c_q')
                        .whereRaw('c_q.id = s.cliente_id')
                        .whereILike('c_q.nombre', patron),
                )
            })
        }
    }
    filtrarPorAlcance(consulta, alcance, dimensionesServicio)
    filtrarPorEmpresa(consulta, empresas, servicioEnEmpresas)
    return paginar<ServicioVista>(consulta, filtros, { columna: 's.id' })
}

/** `GET /servicios/ip-publica-pendiente/resumen`: el contador de Red › Direcciones IP. */
export interface ResumenIpPublicaPendiente {
    /** servicios no retirados con la IP pública pendiente */
    total: number
    /** el más antiguo: desde cuándo hay alguno pendiente */
    desde: string | null
    por_router: Array<{ router_id: number; router_nombre: string; total: number }>
}

/**
 * Servicios no retirados con `ip_publica_pendiente_desde` (decisión del PM, 3 dic 2026, respuesta 11), por
 * router. Mismo alcance y empresa que `listarServicios`; la lista es `GET /servicios?ip_publica_pendiente=true`.
 */
export async function resumenIpPublicaPendiente(
    filtros: { router_id?: number },
    alcance?: Alcance,
    empresas: number[] | null = null,
): Promise<ResumenIpPublicaPendiente> {
    const consulta = db
        .from('core.servicios as s')
        .join('network.routers as r', 'r.id', 's.router_id')
        .whereNotNull('s.ip_publica_pendiente_desde')
        .whereNot('s.estado', 'retirado')
        .groupBy('s.router_id', 'r.nombre')
        .orderBy('r.nombre')
        .orderBy('s.router_id')
        .select(
            's.router_id',
            'r.nombre as router_nombre',
            db.raw('count(*)::int AS total'),
            db.raw('min(s.ip_publica_pendiente_desde) AS desde'),
        )
    if (filtros.router_id) consulta.where('s.router_id', filtros.router_id)
    filtrarPorAlcance(consulta, alcance, dimensionesServicio)
    filtrarPorEmpresa(consulta, empresas, servicioEnEmpresas)
    const filas = (await consulta) as Array<{
        router_id: number
        router_nombre: string
        total: number
        desde: Date | string
    }>
    const fechas = filas.map((f) => new Date(f.desde).getTime())
    return {
        total: filas.reduce((suma, f) => suma + Number(f.total), 0),
        desde: fechas.length ? new Date(Math.min(...fechas)).toISOString() : null,
        por_router: filas.map((f) => ({
            router_id: Number(f.router_id),
            router_nombre: f.router_nombre,
            total: Number(f.total),
        })),
    }
}

/** Dimensiones de alcance de un servicio: su router y la zona de su cliente. */
export async function dimensionesDeServicio(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<DimensionesRecurso> {
    const fila = (await cliente
        .from('core.servicios as s')
        .join('core.clientes as c', 'c.id', 's.cliente_id')
        .where('s.id', id)
        .select('s.router_id', 'c.zona_id')
        .first()) as { router_id: number | null; zona_id: number | null } | null
    if (!fila) throw new NoEncontrado(`El servicio ${id} no existe`)
    // un servicio de cable no tiene router: el alcance por router no lo ve (por zona y empresa sí)
    return { router: fila.router_id === null ? [] : [fila.router_id], zona: [fila.zona_id] }
}

/**
 * `GET /servicios/por-estado`: la tarjeta de servicios del Inicio para quien tiene `servicios.ver` sin
 * `reportes.ver` (soporte, técnico). Mismos nombres que `servicios` y `clientes` de
 * `GET /dashboard/resumen`, más `pendientes_instalacion`; solo conteos, nunca montos.
 */
export interface ServiciosPorEstado {
    servicios: {
        pendientes_instalacion: number
        activos: number
        limitados: number
        suspendidos: number
        retirados: number
    }
    /** clientes con al menos un servicio en ese estado */
    clientes: { activos: number; limitados: number; cortados: number }
}

/**
 * Conteo en vivo de `core.servicios` por estado, con la empresa activa y el alcance del usuario (router
 * o zona del cliente) igual que `listarServicios`. A diferencia de `resumen_servicios` (vista por
 * empresa, sin alcance), respeta el alcance; es un `count` agrupado y no se guarda en ninguna caché.
 */
export async function serviciosPorEstado(
    alcance?: Alcance,
    empresas: number[] | null = null,
): Promise<ServiciosPorEstado> {
    const consulta = db
        .from('core.servicios as s')
        .groupBy('s.estado')
        .select(
            's.estado',
            db.raw('count(*)::int AS servicios'),
            db.raw('count(DISTINCT s.cliente_id)::int AS clientes'),
        )
    filtrarPorAlcance(consulta, alcance, dimensionesServicio)
    filtrarPorEmpresa(consulta, empresas, servicioEnEmpresas)
    const filas = (await consulta) as Array<{ estado: string; servicios: number; clientes: number }>
    const de = (estado: string) => filas.find((f) => f.estado === estado)
    const servicios = (estado: string) => Number(de(estado)?.servicios ?? 0)
    const clientes = (estado: string) => Number(de(estado)?.clientes ?? 0)
    return {
        servicios: {
            pendientes_instalacion: servicios('pendiente_instalacion'),
            activos: servicios('activo'),
            limitados: servicios('limitado'),
            suspendidos: servicios('suspendido'),
            retirados: servicios('retirado'),
        },
        clientes: {
            activos: clientes('activo'),
            limitados: clientes('limitado'),
            cortados: clientes('suspendido'),
        },
    }
}

/** `core.servicios as s` en alguna de esas empresas. */
export function servicioEnEmpresas(q: DatabaseQueryBuilderContract<any>, ids: number[]) {
    q.whereIn('s.empresa_id', ids)
}
