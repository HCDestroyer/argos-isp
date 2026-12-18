import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { Conflicto, Problema, ReglaNegocio, ValidacionFallida } from '#shared/errores'
import { sqlGatewayEfectivo, sqlLimitesRedV4 } from '#network/ocupacion'

/**
 * IPAM IPv4: asignación de IPs de las redes de un router a servicios, con historial en
 * `network.ipv4_asignaciones` (`inicio`/`fin`; vigente = `fin IS NULL`). Una IP vigente pertenece
 * a un solo servicio (índice único) y un servicio tiene a lo sumo una IPv4 vigente.
 *
 * Se usa dentro de las acciones de servicios (misma transacción). La asignación automática toma
 * la primera IP libre del router, primero en redes `estatico` y luego en `pool`, dentro del rango
 * de la red (`rango_inicio`–`rango_fin`; sin rango, toda la red) y sin la dirección de red,
 * broadcast ni gateway (sin gateway, la primera IP utilizable: es el local-address). Una IP pedida a mano también debe caer dentro del rango. Un advisory lock
 * por router serializa asignaciones concurrentes; los índices únicos de IP vigente y de servicio
 * vigente lo respaldan en la base (`ipv4_asignaciones_ip_vigente`, `ipv4_asignaciones_servicio_vigente`).
 * Una IP liberada no se entrega mientras una sesión abierta la use (`sesionConIp`).
 */

export interface Ipv4Asignada {
    ip: string
    red_id: number
    /**
     * Se pidió IP pública y el router no tiene libres, pero no se debía bloquear (`publicaSinBloquear`):
     * el servicio conserva su IP pública anterior, o toma una privada si no tenía (decisión del PM, 3 dic)
     */
    ip_publica_pendiente?: boolean
}

/**
 * Punto de acceso del servicio para la IPAM (`contratos/antenas.md` §2). `con_rango`: tiene redes
 * propias (y la regla de la IP pública deja usarlas, `rangoDelPuntoAplica`): la IPv4 sale solo de ahí.
 * Sin rango: de las redes del router que no son de ningún punto. `exigir`: la IP vigente también debe
 * cumplir la regla (alta, cambio de punto o de router); si no, se conserva aunque no la cumpla.
 */
export interface PuntoIpam {
    id: number
    nombre: string
    con_rango: boolean
    exigir: boolean
}

/** 409 cuando el rango del punto no tiene IPv4 libres: nunca se toma otra red en silencio. */
export class PuntoSinIpv4 extends Problema {
    constructor(punto: { nombre: string }) {
        super(
            409,
            'punto_sin_ipv4',
            'Punto de acceso sin IPv4 libres',
            `El rango de «${punto.nombre}» no tiene IPv4 libres: amplíalo o asigna otra red al punto de acceso`,
            [
                {
                    field: 'punto_acceso_id',
                    message: `El rango de «${punto.nombre}» está lleno`,
                    rule: 'llena',
                },
            ],
        )
    }
}

/**
 * Regla única IP pública ↔ rango del punto (decisión del PM, 3 dic 2026): un plan con IP pública siempre
 * conserva una IP pública; el rango (privado) del punto de acceso solo gobierna las IP privadas. Si el PM
 * decide otra cosa, se cambia aquí.
 */
export function rangoDelPuntoAplica(requierePublica: boolean): boolean {
    return !requierePublica
}

/** ¿La red (`punto_acceso_id` de la red) sirve a un servicio con este punto? */
function redSirvePunto(redPunto: number | null, punto: PuntoIpam | null | undefined): boolean {
    if (punto?.con_rango) return redPunto === punto.id
    return redPunto === null || (punto !== null && punto !== undefined && redPunto === punto.id)
}

function exigirRedDelPunto(redPunto: number | null, punto: PuntoIpam | null | undefined, field: string) {
    if (redSirvePunto(redPunto, punto)) return
    const mensaje = punto?.con_rango
        ? `La IP no es del rango de «${punto.nombre}»`
        : 'La red está reservada para otro punto de acceso'
    throw new ValidacionFallida(
        [{ field, message: mensaje, rule: punto?.con_rango ? 'ip_fuera_del_punto' : 'red_de_otro_punto' }],
        mensaje,
    )
}

async function bloquearRouter(trx: TransactionClientContract, routerId: number) {
    await trx.rawQuery(`SELECT pg_advisory_xact_lock(hashtext('ipam:v4:router:' || ?::text))`, [routerId])
}

export async function ipv4Vigente(
    trx: TransactionClientContract,
    servicioId: number,
): Promise<Ipv4Asignada | null> {
    const fila = (await trx
        .from('network.ipv4_asignaciones')
        .where('servicio_id', servicioId)
        .whereNull('fin')
        .select(trx.raw('host(ip) AS ip'), 'red_id')
        .first()) as Ipv4Asignada | null
    return fila
}

/** Cierra la asignación vigente del servicio (si hay). Devuelve la IP liberada. */
export async function liberarIpv4(
    trx: TransactionClientContract,
    servicioId: number,
): Promise<string | null> {
    const filas = (await trx
        .from('network.ipv4_asignaciones')
        .where('servicio_id', servicioId)
        .whereNull('fin')
        // inet de host (/32) sale sin máscara: "10.0.0.5"
        .update({ fin: trx.knexRawQuery('now()') } as Record<string, unknown>, ['ip'])) as Array<{
        ip: string
    }>
    return filas[0]?.ip ?? null
}

/**
 * Cuarentena de una IP liberada (decisión del 5 nov): no se entrega a otro servicio mientras haya una
 * sesión abierta con ella (el NAS todavía no cerró la sesión vieja: dos clientes con la misma IP).
 * Explícita y sin TTL: la IP queda libre en cuanto la sesión se cierra (Stop, Disconnect o
 * `sesiones.cerrar_colgadas`). Las sesiones del propio servicio no cuentan.
 */
async function sesionConIp(trx: TransactionClientContract, ip: string, servicioId: number) {
    return (await trx
        .from('network.sesiones')
        .whereNull('fin')
        .whereRaw('ipv4 = ?::inet', [ip])
        .whereRaw('servicio_id IS DISTINCT FROM ?::bigint', [servicioId])
        .select('id', 'servicio_id')
        .first()) as { id: number; servicio_id: number | null } | null
}

/** 422 en `red_ipv4_id` si la red no existe o no es del router. */
async function exigirRedDelRouter(trx: TransactionClientContract, redId: number, routerId: number) {
    const red = (await trx.from('network.redes_ipv4').where('id', redId).select('router_id').first()) as {
        router_id: number
    } | null
    if (!red || Number(red.router_id) !== routerId) {
        const mensaje = red ? 'La red IPv4 no es del router del servicio' : 'La red IPv4 no existe'
        throw new ValidacionFallida([{ field: 'red_ipv4_id', message: mensaje, rule: 'red' }], mensaje)
    }
}

/**
 * Asigna una IPv4 al servicio en el router: la pedida (`ip`) o la primera libre (de `redId` si
 * viene; si no, de cualquier red del router). Si el servicio ya tiene esa misma IP vigente en el
 * router (o una de `redId`), la conserva. Lanza 422 si no hay IPs, si la IP no es de una red del
 * router (o de `redId`) o si `redId` no es del router, y 409 si la IP está ocupada por otro servicio.
 */
/** 422 `red_de_gestion`: una red de gestión no se entrega a servicios (decisión del PM, 17 dic). */
function redDeGestion(campo: string) {
    const mensaje = 'La red es de gestión (equipos propios): no se asigna a servicios de clientes'
    return new ValidacionFallida([{ field: campo, message: mensaje, rule: 'red_de_gestion' }], mensaje)
}

export async function asignarIpv4(
    trx: TransactionClientContract,
    entrada: {
        servicioId: number
        routerId: number
        ip?: string | null
        redId?: number | null
        /**
         * IP pública (decisión del PM 30). Solo cuenta en la asignación automática (sin `ip` ni `redId`):
         * `true` toma de las redes `publica` del router (422 `sin_ip_publica` si no hay libres) y deja de
         * servir una privada vigente; `false` deja una pública vigente y toma de las privadas; ausente
         * conserva la vigente y, si hay que tomar otra, nunca toma de una red `publica`.
         */
        publica?: boolean
        /** punto de acceso del servicio (`contratos/antenas.md` §2); ausente = como antes, sin punto */
        punto?: PuntoIpam | null
        /**
         * Con `publica: true` y sin IPs públicas libres: no lanza `sin_ip_publica`. Conserva la IP pública
         * vigente (o toma una privada) y devuelve `ip_publica_pendiente` (cambio de router, decisión del PM)
         */
        publicaSinBloquear?: boolean
    },
): Promise<Ipv4Asignada> {
    await bloquearRouter(trx, entrada.routerId)
    const punto = rangoDelPuntoAplica(entrada.publica === true) ? entrada.punto : null
    if (entrada.redId) {
        await exigirRedDelRouter(trx, entrada.redId, entrada.routerId)
        const red = (await trx
            .from('network.redes_ipv4')
            .where('id', entrada.redId)
            .select('punto_acceso_id', 'gestion')
            .first()) as {
            punto_acceso_id: number | null
            gestion: boolean
        }
        if (red.gestion) throw redDeGestion('red_ipv4_id')
        exigirRedDelPunto(
            red.punto_acceso_id === null ? null : Number(red.punto_acceso_id),
            punto,
            'red_ipv4_id',
        )
    }
    const actual = await ipv4Vigente(trx, entrada.servicioId)

    if (entrada.ip) {
        const { rows } = (await trx.rawQuery(
            `SELECT r.id, masklen(r.cidr) < 31 AND host(network(r.cidr)) = host(?::inet) AS es_red,
                    masklen(r.cidr) < 31 AND host(broadcast(r.cidr)) = host(?::inet) AS es_broadcast,
                    r.gateway IS NOT NULL AND host(r.gateway) = host(?::inet) AS es_gateway,
                    r.gateway IS NULL AND host(${sqlGatewayEfectivo('r')}) = host(?::inet) AS es_gateway_derivado,
                    r.rango_inicio IS NOT NULL
                        AND NOT (?::inet BETWEEN r.rango_inicio AND r.rango_fin) AS fuera_de_rango,
                    host(r.rango_inicio) AS rango_inicio, host(r.rango_fin) AS rango_fin,
                    r.punto_acceso_id, r.gestion
               FROM network.redes_ipv4 r
              WHERE r.router_id = ? AND r.cidr >>= ?::inet`,
            [entrada.ip, entrada.ip, entrada.ip, entrada.ip, entrada.ip, entrada.routerId, entrada.ip],
        )) as {
            rows: Array<{
                id: number
                es_red: boolean
                es_broadcast: boolean
                es_gateway: boolean
                es_gateway_derivado: boolean
                fuera_de_rango: boolean
                rango_inicio: string | null
                rango_fin: string | null
                punto_acceso_id: number | null
                gestion: boolean
            }>
        }
        const red = rows[0]
        if (!red) {
            throw new ValidacionFallida(
                [{ field: 'ipv4', message: 'La IP no pertenece a ninguna red IPv4 del router', rule: 'red' }],
                'La IP no pertenece a ninguna red IPv4 del router',
            )
        }
        if (entrada.redId && red.id !== entrada.redId) {
            throw new ValidacionFallida(
                [
                    {
                        field: 'ipv4',
                        message: 'La IP no pertenece a la red IPv4 elegida',
                        rule: 'red',
                    },
                ],
                'La IP no pertenece a la red IPv4 elegida',
            )
        }
        if (red.gestion) throw redDeGestion('ipv4')
        // la primera IP utilizable de una red sin gateway es el local-address (`contratos/red-acceso.md`
        // §2): no se entrega, salvo al servicio que ya la tenía de antes
        const yaLaTiene = actual !== null && actual.ip === entrada.ip
        const reservada =
            red.es_red || red.es_broadcast || red.es_gateway || (red.es_gateway_derivado && !yaLaTiene)
        if (reservada) {
            throw new ValidacionFallida(
                [
                    {
                        field: 'ipv4',
                        message: 'Es la dirección de red, broadcast o gateway',
                        rule: 'reservada',
                    },
                ],
                'La IP es la dirección de red, broadcast o gateway',
            )
        }
        if (red.fuera_de_rango) {
            const mensaje = `La IP está fuera del rango que entrega la red (${red.rango_inicio} – ${red.rango_fin})`
            throw new ValidacionFallida([{ field: 'ipv4', message: mensaje, rule: 'rango' }], mensaje)
        }
        if (actual && actual.ip === entrada.ip && actual.red_id === red.id) return actual
        exigirRedDelPunto(red.punto_acceso_id === null ? null : Number(red.punto_acceso_id), punto, 'ipv4')

        const ocupada = (await trx
            .from('network.ipv4_asignaciones')
            .whereRaw('ip = ?::inet', [entrada.ip])
            .whereNull('fin')
            .select('servicio_id')
            .first()) as { servicio_id: number } | null
        if (ocupada) {
            throw new Conflicto(
                `La IP ${entrada.ip} ya está asignada al servicio ${ocupada.servicio_id}`,
                'ip_ocupada',
            )
        }
        const sesion = await sesionConIp(trx, entrada.ip, entrada.servicioId)
        if (sesion) {
            throw new Conflicto(
                `La IP ${entrada.ip} la usa todavía una sesión abierta` +
                    (sesion.servicio_id ? ` del servicio ${sesion.servicio_id}` : '') +
                    ': se puede asignar cuando el router la cierre',
                'ip_en_sesion',
                'IP en uso por una sesión',
            )
        }
        if (actual) await liberarIpv4(trx, entrada.servicioId)
        await trx
            .insertQuery()
            .table('network.ipv4_asignaciones')
            .insert({ servicio_id: entrada.servicioId, red_id: red.id, ip: entrada.ip })
        return { ip: entrada.ip, red_id: red.id }
    }

    const automatica = !entrada.redId
    let actualPublica = false
    if (actual) {
        const redActual = (await trx
            .from('network.redes_ipv4')
            .where('id', actual.red_id)
            .select('publica', 'router_id', 'punto_acceso_id')
            .first()) as { publica: boolean; router_id: number; punto_acceso_id: number | null } | null
        actualPublica = Boolean(redActual?.publica)
        const enRouter = redActual !== null && Number(redActual.router_id) === entrada.routerId
        const mismaClase =
            !automatica || entrada.publica === undefined || Boolean(redActual?.publica) === entrada.publica
        const sirvePunto =
            !punto?.exigir ||
            redSirvePunto(
                (redActual?.punto_acceso_id ?? null) === null ? null : Number(redActual!.punto_acceso_id),
                punto,
            )
        if (
            enRouter &&
            mismaClase &&
            sirvePunto &&
            (!entrada.redId || Number(actual.red_id) === entrada.redId)
        ) {
            return actual
        }
    }
    const soloPublicas = automatica && entrada.publica === true
    // con punto: solo su rango; sin rango (o sin punto), las redes que no son de ningún punto
    const conRango = Boolean(punto?.con_rango) && !soloPublicas
    const filtroPunto = soloPublicas
        ? 'TRUE'
        : conRango
          ? 'r.punto_acceso_id = ?::bigint'
          : 'r.punto_acceso_id IS NULL'
    const valoresPunto = conRango ? [punto!.id] : []

    const { rows } = (await trx.rawQuery(
        `SELECT r.id AS red_id, host(k.base + g.n) AS ip
           FROM network.redes_ipv4 r
           CROSS JOIN LATERAL ${sqlLimitesRedV4('r')} k
           CROSS JOIN LATERAL generate_series(k.ini, k.fin) AS g(n)
          WHERE r.router_id = ?
            AND (?::bigint = 0 OR r.id = ?::bigint)
            AND (?::bigint <> 0 OR ?::boolean OR r.publica = ?::boolean)
            AND NOT r.gestion
            AND ${filtroPunto}
            AND k.base + g.n <> ${sqlGatewayEfectivo('r')}
            AND NOT EXISTS (
                SELECT 1 FROM network.ipv4_asignaciones a
                 WHERE a.fin IS NULL AND a.ip = k.base + g.n
            )
            AND NOT EXISTS (
                SELECT 1 FROM network.sesiones se
                 WHERE se.fin IS NULL AND se.ipv4 = k.base + g.n
                   AND se.servicio_id IS DISTINCT FROM ?::bigint
            )
          ORDER BY (r.tipo = 'estatico') DESC, r.id, g.n
          LIMIT 1`,
        [
            entrada.routerId,
            entrada.redId ?? 0,
            entrada.redId ?? 0,
            entrada.redId ?? 0,
            // en el rango del punto la clase de la red no filtra (el rango ya es la regla)
            conRango,
            soloPublicas,
            ...valoresPunto,
            entrada.servicioId,
        ],
    )) as { rows: Array<{ red_id: number; ip: string }> }
    const libre = rows[0]
    if (!libre && soloPublicas && entrada.publicaSinBloquear) {
        // decisión del PM (3 dic): no se detiene; conserva la pública que tenía o toma una privada
        if (actual && actualPublica) return { ...actual, ip_publica_pendiente: true }
        try {
            const privada = await asignarIpv4(trx, {
                servicioId: entrada.servicioId,
                routerId: entrada.routerId,
                publica: false,
                punto: entrada.punto,
            })
            return { ...privada, ip_publica_pendiente: true }
        } catch (error) {
            // tampoco hay privada: se conserva lo que tenía (si tenía) y queda pendiente igual
            if (actual) return { ...actual, ip_publica_pendiente: true }
            throw error
        }
    }
    if (!libre && soloPublicas) {
        throw new ReglaNegocio(
            'El router no tiene IPs públicas libres: agrega una red IPv4 marcada como pública',
            'sin_ip_publica',
        )
    }
    if (!libre && conRango && !entrada.redId) throw new PuntoSinIpv4(punto!)
    if (!libre && entrada.redId) {
        throw new ValidacionFallida(
            [{ field: 'red_ipv4_id', message: 'La red IPv4 no tiene IPs libres', rule: 'llena' }],
            'La red IPv4 indicada está llena',
        )
    }
    if (!libre) {
        throw new ReglaNegocio('El router no tiene IPv4 libres en sus redes', 'sin_ipv4_libres')
    }
    if (actual) await liberarIpv4(trx, entrada.servicioId)
    await trx
        .insertQuery()
        .table('network.ipv4_asignaciones')
        .insert({ servicio_id: entrada.servicioId, red_id: libre.red_id, ip: libre.ip })
    return libre
}
