import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import { filtrarPorAlcance, type Alcance } from '#core/acl'
import { Conflicto, NoEncontrado, ValidacionFallida } from '#shared/errores'
import { filtrarPorEmpresa } from '#shared/empresa_activa'
import { paginar, type OpcionesPaginacion, type Pagina } from '#shared/paginacion'
import type { Transaccion } from '#shared/domain_action'
import { sqlOcupacionRedV4, sumarOcupaciones, type Ocupacion } from '#network/ocupacion'
import type { PuntoIpam } from '#network/ipam_v4'
import { sinCampos } from '#network/consultas/ipv6'

/**
 * Puntos de acceso (`contratos/antenas.md`): el puerto PON y la antena son el mismo mecanismo de la red de
 * acceso, con `tipo`. Un punto se liga a sus VLAN (`vlans.puerto_pon_id`), tiene un rango opcional
 * (`redes_ipv4.punto_acceso_id`) y los servicios cuelgan de él (`servicios.punto_acceso_id`). La IPAM,
 * la ocupación, el evento `red_acceso.cambiada` y las pantallas usan este mismo código para los dos.
 *
 * Los puertos PON se siguen creando y editando con sus acciones de siempre (por la vista
 * `network.olt_puertos_pon`); lo común a los dos tipos (rango, router, activo, origen) vive aquí.
 */

export const TIPOS_PUNTO = ['pon', 'antena'] as const
export type TipoPunto = (typeof TIPOS_PUNTO)[number]
export const TIPOS_ANTENA = ['sectorial', 'ptmp', 'ptp', 'omni'] as const
export type TipoAntena = (typeof TIPOS_ANTENA)[number]

/**
 * Orígenes dueños del dato (`contratos/antenas.md` §5): un punto con uno de estos `origen` es de solo
 * lectura en Argos (lo escribe solo su sincronización). Vacío hoy: el inventario de red externo aún no
 * existe. `argos` y lo que trae SmartOLT (que no es dueño de la red) siempre se editan en Argos.
 */
export const ORIGENES_DUENOS: readonly string[] = []

export function esDeSistemaExterno(origen: string): boolean {
    return ORIGENES_DUENOS.includes(origen)
}

/** 409 `punto_de_sistema_externo` si el dueño del punto es otro sistema (salvo su sincronización). */
export function exigirEditableEnArgos(punto: { origen: string; etiqueta: string }, sincronizacion = false) {
    if (sincronizacion || !esDeSistemaExterno(punto.origen)) return
    throw new Conflicto(
        `«${punto.etiqueta}» lo administra ${punto.origen}: en Argos es de solo lectura`,
        'punto_de_sistema_externo',
        'Punto de acceso de otro sistema',
    )
}

export interface DatosAntena {
    tipo_antena: TipoAntena
    marca: string | null
    modelo: string | null
    ip_gestion: string | null
    frecuencia_mhz: number | null
    ancho_canal_mhz: number | null
    ssid: string | null
    coordenadas: string | null
    azimut_grados: number | null
    /** metros enteros */
    altura_m: number | null
    /** puerto de gestión del equipo (web, SSH o API) */
    puerto_gestion: number | null
    usuario_gestion: string | null
    /** hay contraseña guardada (cifrada); la contraseña nunca sale en la vista (`puntos_acceso.ver_clave`) */
    tiene_clave: boolean
}

export const CAMPOS_ANTENA = [
    'tipo_antena',
    'marca',
    'modelo',
    'ip_gestion',
    'frecuencia_mhz',
    'ancho_canal_mhz',
    'ssid',
    'coordenadas',
    'azimut_grados',
    'altura_m',
    'puerto_gestion',
    'usuario_gestion',
] as const satisfies ReadonlyArray<keyof DatosAntena>

export interface RedDelPunto {
    id: number
    cidr: string
    ocupacion: Ocupacion
}

export interface PuntoAccesoVista {
    id: number
    tipo: TipoPunto
    /** nombre para mostrar: el de la antena o «OLT · 0/1/3» en un puerto PON */
    etiqueta: string
    nombre: string | null
    olt_id: number | null
    olt_nombre: string | null
    identificador: string | null
    router_id: number | null
    router_nombre: string | null
    empresa_id: number | null
    zona_id: number | null
    zona_nombre: string | null
    activo: boolean
    descripcion: string | null
    origen: string
    id_externo: string | null
    /** `origen` es un sistema dueño del dato: solo lectura en Argos */
    solo_lectura: boolean
    antena: DatosAntena | null
    /** redes IPv4 reservadas al punto (su rango); vacío = sin rango (bridge) */
    redes_ipv4: RedDelPunto[]
    /** ocupación sumada del rango; null sin rango */
    ocupacion: Ocupacion | null
    vlans: Array<{ id: number; router_id: number; nombre: string; vlan_id: number }>
    /** servicios no retirados que cuelgan del punto */
    servicios: number
    /** de esos, los que tienen una IPv4 pública vigente (al mover, siguen la regla de §4) */
    servicios_ip_publica: number
    /** movimiento a otro router en curso, si hay */
    movimiento_en_curso_id: number | null
    version: number
    created_at: string
    updated_at: string
}

function columnas(c: QueryClientContract) {
    return [
        'p.id',
        'p.tipo',
        'p.nombre',
        'p.olt_id',
        'o.nombre as olt_nombre',
        'p.identificador',
        'p.router_id',
        'r.nombre as router_nombre',
        c.raw('COALESCE(p.empresa_id, o.empresa_id) AS empresa_id'),
        'p.zona_id',
        'z.nombre as zona_nombre',
        'p.activo',
        'p.descripcion',
        'p.origen',
        'p.id_externo',
        c.raw(`CASE WHEN p.tipo = 'antena' THEN json_build_object(
                'tipo_antena', an.tipo_antena, 'marca', an.marca, 'modelo', an.modelo,
                'ip_gestion', host(an.ip_gestion), 'frecuencia_mhz', an.frecuencia_mhz,
                'ancho_canal_mhz', an.ancho_canal_mhz, 'ssid', an.ssid, 'coordenadas', an.coordenadas,
                'azimut_grados', an.azimut_grados, 'altura_m', an.altura_m,
                'puerto_gestion', an.puerto_gestion, 'usuario_gestion', an.usuario_gestion,
                'tiene_clave', an.contrasena_gestion IS NOT NULL) END AS antena`),
        c.raw(`(SELECT coalesce(json_agg(json_build_object('id', ri.id, 'cidr', ri.cidr::text,
                    'ocupacion', ${sqlOcupacionRedV4('ri')}) ORDER BY ri.cidr), '[]'::json)
                   FROM network.redes_ipv4 ri WHERE ri.punto_acceso_id = p.id) AS redes_ipv4`),
        c.raw(`(SELECT coalesce(json_agg(json_build_object('id', v.id, 'router_id', v.router_id,
                    'nombre', v.nombre, 'vlan_id', v.vlan_id) ORDER BY v.vlan_id), '[]'::json)
                   FROM network.vlans v WHERE v.puerto_pon_id = p.id) AS vlans`),
        c.raw(`(SELECT count(*) FROM core.servicios s
                 WHERE s.punto_acceso_id = p.id AND s.estado <> 'retirado')::int AS servicios`),
        c.raw(`(SELECT count(DISTINCT s.id) FROM core.servicios s
                  JOIN network.ipv4_asignaciones a ON a.servicio_id = s.id AND a.fin IS NULL
                  JOIN network.redes_ipv4 rp ON rp.id = a.red_id AND rp.publica
                 WHERE s.punto_acceso_id = p.id AND s.estado <> 'retirado')::int AS servicios_ip_publica`),
        c.raw(`(SELECT m.id FROM network.puntos_acceso_movimientos m
                 WHERE m.punto_acceso_id = p.id AND m.estado = 'en_curso' LIMIT 1) AS movimiento_en_curso_id`),
        'p.version',
        'p.created_at',
        'p.updated_at',
    ]
}

function consulta(c: QueryClientContract) {
    return c
        .from('network.puntos_acceso as p')
        .leftJoin('network.olts as o', 'o.id', 'p.olt_id')
        .leftJoin('network.routers as r', 'r.id', 'p.router_id')
        .leftJoin('core.zonas as z', 'z.id', 'p.zona_id')
        .leftJoin('network.puntos_acceso_antena as an', 'an.punto_acceso_id', 'p.id')
        .select(columnas(c))
}

type Fila = Omit<PuntoAccesoVista, 'etiqueta' | 'solo_lectura' | 'ocupacion'>

const entero = (v: unknown) => (v === null || v === undefined ? null : Number(v))

function deFila(f: Fila): PuntoAccesoVista {
    const redes = (f.redes_ipv4 ?? []).map((r) => ({ ...r, id: Number(r.id) }))
    return {
        ...f,
        id: Number(f.id),
        olt_id: entero(f.olt_id),
        router_id: entero(f.router_id),
        empresa_id: entero(f.empresa_id),
        zona_id: entero(f.zona_id),
        movimiento_en_curso_id: entero(f.movimiento_en_curso_id),
        etiqueta: f.tipo === 'antena' ? f.nombre! : `${f.olt_nombre} · ${f.identificador}`,
        solo_lectura: esDeSistemaExterno(f.origen),
        redes_ipv4: redes,
        ocupacion: redes.length > 0 ? sumarOcupaciones(redes.map((r) => r.ocupacion)) : null,
        vlans: (f.vlans ?? []).map((v) => ({ ...v, id: Number(v.id), router_id: Number(v.router_id) })),
    }
}

export async function verPuntoAcceso(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<PuntoAccesoVista> {
    const fila = (await consulta(cliente).where('p.id', id).first()) as Fila | null
    if (!fila) throw new NoEncontrado(`El punto de acceso ${id} no existe`)
    return deFila(fila)
}

export interface FiltrosPuntosAcceso extends OpcionesPaginacion {
    tipo?: TipoPunto
    router_id?: number
    olt_id?: number
    zona_id?: number
    activo?: boolean
    /** nombre, identificador, marca, modelo, SSID, IP de gestión o id externo */
    q?: string
}

/** Lo compartido (empresa null) y lo de las empresas de la lista (la empresa de un PON es la de su OLT). */
function filtroEmpresa<Q>(q: Q, empresas: number[] | null): Q {
    return filtrarPorEmpresa(q, empresas, (c: any, ids) =>
        c.where((w: any) =>
            w
                .whereRaw('COALESCE(p.empresa_id, o.empresa_id) IS NULL')
                .orWhereRaw('COALESCE(p.empresa_id, o.empresa_id) = ANY(?::bigint[])', [ids]),
        ),
    )
}

export async function listarPuntosAcceso(
    filtros: FiltrosPuntosAcceso,
    empresas: number[] | null,
    alcance?: Alcance,
): Promise<Pagina<PuntoAccesoVista>> {
    const q = consulta(db.connection())
    if (filtros.tipo) q.where('p.tipo', filtros.tipo)
    if (filtros.router_id) q.where('p.router_id', filtros.router_id)
    if (filtros.olt_id) q.where('p.olt_id', filtros.olt_id)
    if (filtros.zona_id) q.where('p.zona_id', filtros.zona_id)
    if (filtros.activo !== undefined) q.where('p.activo', filtros.activo)
    if (filtros.q) {
        const texto = `%${filtros.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
        q.where((w) =>
            w
                .whereILike('p.nombre', texto)
                .orWhereILike('p.identificador', texto)
                .orWhereILike('p.id_externo', texto)
                .orWhereILike('an.marca', texto)
                .orWhereILike('an.modelo', texto)
                .orWhereILike('an.ssid', texto)
                .orWhereRaw('host(an.ip_gestion) ILIKE ?', [texto]),
        )
    }
    filtroEmpresa(q, empresas)
    // un punto sin router (PON) no lo restringe el alcance por router; la zona, si la tiene
    filtrarPorAlcance(q, alcance, {
        router: (c, ids) => c.where((w) => w.whereNull('p.router_id').orWhereIn('p.router_id', ids)),
        zona: (c, ids) => c.where((w) => w.whereNull('p.zona_id').orWhereIn('p.zona_id', ids)),
    })
    const pagina = await paginar<Fila>(q, filtros, { columna: 'p.id', direccion: 'asc' })
    return { data: pagina.data.map(deFila), nextCursor: pagina.nextCursor }
}

/** Antenas de un router (pestaña «Red de acceso», junto a las OLT). */
export async function antenasDelRouter(
    routerId: number,
    empresas: number[] | null,
): Promise<PuntoAccesoVista[]> {
    const q = consulta(db.connection()).where('p.router_id', routerId).where('p.tipo', 'antena')
    filtroEmpresa(q, empresas)
    const filas = (await q.orderBy('p.nombre')) as Fila[]
    return filas.map(deFila)
}

/** Fila para `audit.cambios`: sin lo calculado; el rango como ids de red y la antena aplanada. */
export function puntoParaAuditoria(p: PuntoAccesoVista): Record<string, unknown> {
    const resto = sinCampos(p, [
        'etiqueta',
        'olt_nombre',
        'router_nombre',
        'zona_nombre',
        'solo_lectura',
        'redes_ipv4',
        'ocupacion',
        'vlans',
        'servicios',
        'servicios_ip_publica',
        'movimiento_en_curso_id',
        'antena',
    ])
    return { ...resto, ...(p.antena ?? {}), redes_ipv4_ids: p.redes_ipv4.map((r) => r.id) }
}

/** `red_acceso.cambiada` de un punto de acceso (misma función para PON y antena). */
export async function emitirPuntoAcceso(
    t: Transaccion,
    punto: PuntoAccesoVista,
    accion: 'creada' | 'editada' | 'eliminada' | 'movida',
    campos: string[],
) {
    await t.emit('red_acceso.cambiada', {
        router_id: punto.router_id,
        empresa_id: punto.empresa_id,
        entidad: punto.tipo === 'pon' ? 'puerto_pon' : 'antena',
        entidad_id: punto.id,
        accion,
        estado: null,
        campos,
    })
}

/*
|--------------------------------------------------------------------------
| Rango del punto
|--------------------------------------------------------------------------
*/

/**
 * Deja el rango del punto en `redIds` (reemplazo completo), con diff por red. Cada red tiene que ser del
 * router del punto (422 `red`) y no ser de otro punto (409 `red_de_otro_punto`). Quitar una red no mueve
 * las IP vigentes. Devuelve si cambió algo.
 */
export async function fijarRangoPunto(
    t: Transaccion,
    punto: { id: number; router_id: number | null },
    redIds: number[],
): Promise<boolean> {
    const pedidas = [...new Set(redIds)]
    if (pedidas.length > 0 && punto.router_id === null) {
        throw new ValidacionFallida(
            [{ field: 'redes_ipv4_ids', message: 'Asigna primero el router del punto', rule: 'router' }],
            'Un punto de acceso sin router no puede tener rango',
        )
    }
    const filas = pedidas.length
        ? ((await t.trx
              .from('network.redes_ipv4')
              .whereIn('id', pedidas)
              .forUpdate()
              .select('id', 'router_id', 'punto_acceso_id', 'cidr')) as Array<{
              id: number
              router_id: number
              punto_acceso_id: number | null
              cidr: string
          }>)
        : []
    for (const id of pedidas) {
        const red = filas.find((f) => Number(f.id) === id)
        if (!red || Number(red.router_id) !== punto.router_id) {
            throw new ValidacionFallida(
                [
                    {
                        field: 'redes_ipv4_ids',
                        message: `La red ${id} no existe o no es del router del punto`,
                        rule: 'red',
                    },
                ],
                'Una red del rango no es del router del punto de acceso',
            )
        }
        if (red.punto_acceso_id !== null && Number(red.punto_acceso_id) !== punto.id) {
            throw new Conflicto(
                `La red ${red.cidr} ya es el rango de otro punto de acceso`,
                'red_de_otro_punto',
                'Red de otro punto de acceso',
            )
        }
    }
    const actuales = (
        (await t.trx.from('network.redes_ipv4').where('punto_acceso_id', punto.id).select('id')) as Array<{
            id: number
        }>
    ).map((f) => Number(f.id))
    const quitar = actuales.filter((id) => !pedidas.includes(id))
    const poner = pedidas.filter((id) => !actuales.includes(id))
    for (const id of quitar) {
        await t.trx.from('network.redes_ipv4').where('id', id).update({ punto_acceso_id: null })
        await t.registrarCambios(
            { tipo: 'red_ipv4', id },
            { punto_acceso_id: punto.id },
            { punto_acceso_id: null },
        )
    }
    for (const id of poner) {
        await t.trx.from('network.redes_ipv4').where('id', id).update({ punto_acceso_id: punto.id })
        await t.registrarCambios(
            { tipo: 'red_ipv4', id },
            { punto_acceso_id: null },
            { punto_acceso_id: punto.id },
        )
    }
    return quitar.length + poner.length > 0
}

/*
|--------------------------------------------------------------------------
| Punto de acceso de un servicio
|--------------------------------------------------------------------------
*/

/** Punto de acceso de un servicio para la IPAM (sin validar: el que ya tiene). */
export async function puntoIpam(
    trx: TransactionClientContract,
    puntoId: number | null,
    exigir: boolean,
): Promise<PuntoIpam | null> {
    if (puntoId === null) return null
    const fila = (await trx
        .from('network.puntos_acceso as p')
        .leftJoin('network.olts as o', 'o.id', 'p.olt_id')
        .where('p.id', puntoId)
        .select(
            'p.id',
            db.raw(`COALESCE(p.nombre, o.nombre || ' · ' || p.identificador) AS nombre`),
            db.raw('EXISTS (SELECT 1 FROM network.redes_ipv4 r WHERE r.punto_acceso_id = p.id) AS con_rango'),
        )
        .first()) as { id: number; nombre: string; con_rango: boolean } | null
    return fila ? { id: Number(fila.id), nombre: fila.nombre, con_rango: fila.con_rango, exigir } : null
}

const campoServicio = (message: string, rule: string) =>
    new ValidacionFallida([{ field: 'punto_acceso_id', message, rule }], message)

/**
 * Punto pedido para un servicio (`contratos/antenas.md` §1): debe existir, ser del router del servicio
 * si tiene router (422 `punto_de_otro_router`), compartido o de la empresa del servicio (422
 * `punto_de_otra_empresa`) y estar activo si es nuevo para el servicio (422 `punto_inactivo`).
 */
export async function exigirPuntoServicio(
    trx: TransactionClientContract,
    entrada: { puntoId: number; routerId: number; empresaId: number; actualId: number | null },
): Promise<void> {
    const fila = (await trx
        .from('network.puntos_acceso as p')
        .leftJoin('network.olts as o', 'o.id', 'p.olt_id')
        .where('p.id', entrada.puntoId)
        .select(
            'p.id',
            'p.router_id',
            'p.activo',
            db.raw('COALESCE(p.empresa_id, o.empresa_id) AS empresa_id'),
            db.raw(`COALESCE(p.nombre, o.nombre || ' · ' || p.identificador) AS nombre`),
        )
        .first()) as {
        id: number
        router_id: number | null
        activo: boolean
        empresa_id: number | null
        nombre: string
    } | null
    if (!fila) throw campoServicio('El punto de acceso no existe', 'exists')
    if (fila.router_id !== null && Number(fila.router_id) !== entrada.routerId) {
        throw campoServicio(`«${fila.nombre}» no es del router del servicio`, 'punto_de_otro_router')
    }
    if (fila.empresa_id !== null && Number(fila.empresa_id) !== entrada.empresaId) {
        throw campoServicio(`«${fila.nombre}» es de otra empresa`, 'punto_de_otra_empresa')
    }
    if (!fila.activo && Number(fila.id) !== entrada.actualId) {
        throw campoServicio(`«${fila.nombre}» está desactivado`, 'punto_inactivo')
    }
}
