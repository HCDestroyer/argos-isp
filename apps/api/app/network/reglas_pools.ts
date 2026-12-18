import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import { permite, type Alcance } from '#core/acl'
import {
    Conflicto,
    ReglaNegocio,
    ValidacionFallida,
    type ErrorCampo,
    type ProblemaJson,
} from '#shared/errores'

/**
 * Reglas comunes de crear y editar pools (`contratos/pools.md`): forma de una red IPv4 y qué
 * direcciones asignadas quedarían fuera al achicarla. Todo dentro de la transacción de la acción.
 */

/** Máximo de elementos que se listan en `errors[]` (el `detail` dice el total). */
export const MAXIMO_LISTA = 100

export interface DatosRedIpv4 {
    cidr: string
    gateway: string | null
    rango_inicio: string | null
    rango_fin: string | null
}

/**
 * 422 por campo si la red no viene normalizada, si el gateway no es de la red (o es la dirección
 * de red o el broadcast), o si el rango está incompleto, invertido o fuera de la red.
 * Devuelve el CIDR normalizado.
 */
export async function validarRedIpv4(trx: TransactionClientContract, datos: DatosRedIpv4): Promise<string> {
    const { rows } = (await trx.rawQuery(
        `SELECT network(?::inet)::text AS red,
                masklen(?::inet) < 31 AS con_broadcast,
                host(network(?::inet)) AS direccion_red,
                host(broadcast(?::inet)) AS broadcast`,
        [datos.cidr, datos.cidr, datos.cidr, datos.cidr],
    )) as { rows: Array<{ red: string; con_broadcast: boolean; direccion_red: string; broadcast: string }> }
    const red = rows[0]!
    if (red.red !== datos.cidr) {
        throw new ValidacionFallida([
            {
                field: 'cidr',
                message: `Escribe la red como ${red.red} (sin bits de host)`,
                rule: 'cidr',
            },
        ])
    }

    const errores: ErrorCampo[] = []
    const dentro = async (ip: string) => {
        const { rows: r } = (await trx.rawQuery(`SELECT ?::cidr >>= ?::inet AS dentro`, [red.red, ip])) as {
            rows: Array<{ dentro: boolean }>
        }
        return r[0]!.dentro
    }
    const esExtremo = (ip: string) => red.con_broadcast && (ip === red.direccion_red || ip === red.broadcast)

    if (datos.gateway) {
        if (!(await dentro(datos.gateway))) {
            errores.push({
                field: 'gateway',
                message: `El gateway debe ser una IP de la red ${red.red}`,
                rule: 'gateway',
            })
        } else if (esExtremo(datos.gateway)) {
            errores.push({
                field: 'gateway',
                message: 'El gateway no puede ser la dirección de red ni el broadcast',
                rule: 'gateway',
            })
        }
    }

    if ((datos.rango_inicio === null) !== (datos.rango_fin === null)) {
        const falta = datos.rango_inicio === null ? 'rango_inicio' : 'rango_fin'
        errores.push({
            field: falta,
            message: 'Indica el inicio y el fin del rango, o deja los dos vacíos para usar toda la red',
            rule: 'rango',
        })
    } else if (datos.rango_inicio && datos.rango_fin) {
        for (const campo of ['rango_inicio', 'rango_fin'] as const) {
            if (!(await dentro(datos[campo]!))) {
                errores.push({
                    field: campo,
                    message: `El rango debe estar dentro de la red ${red.red}`,
                    rule: 'rango',
                })
            }
        }
        const { rows: orden } = (await trx.rawQuery(`SELECT ?::inet <= ?::inet AS ordenado`, [
            datos.rango_inicio,
            datos.rango_fin,
        ])) as { rows: Array<{ ordenado: boolean }> }
        if (!orden[0]!.ordenado) {
            errores.push({
                field: 'rango_fin',
                message: 'El fin del rango debe ser igual o posterior al inicio',
                rule: 'rango',
            })
        }
    }
    if (errores.length > 0) throw new ValidacionFallida(errores, errores[0]!.message)
    return red.red
}

/** Red ya registrada que choca con la que se quiere agregar o editar. */
export interface TraslapeRedIpv4 {
    red_id: number
    cidr: string
    router_id: number
    router_nombre: string
    /** nombre de la red con la que choca («Clientes fibra»); null si no tiene */
    nombre: string | null
    /** `igual`: es la misma red; `contiene`: la red nueva cabe dentro de esta; `dentro`: esta cabe dentro de la nueva. */
    relacion: 'igual' | 'contiene' | 'dentro'
    /**
     * La siguiente red libre del mismo tamaño, después de la revisada, que no choca con ninguna red de
     * la instalación (para «Usar 10.20.12.0/24»); null si no hay. La misma en todos los choques.
     */
    siguiente_libre: string | null
}

/**
 * Redes IPv4 (de cualquier router) que se traslapan con `cidr`, sin contar `excluirId`. La misma red
 * primero y luego las más grandes. Hasta 20.
 */
export async function buscarTraslapesRedIpv4(
    cliente: QueryClientContract,
    cidr: string,
    excluirId?: number,
): Promise<TraslapeRedIpv4[]> {
    const consulta = cliente
        .from('network.redes_ipv4 as r')
        .join('network.routers as ro', 'ro.id', 'r.router_id')
        .whereRaw('r.cidr && network(?::inet)', [cidr])
        .select(
            'r.id as red_id',
            cliente.raw('r.cidr::text AS cidr'),
            'r.router_id',
            'ro.nombre as router_nombre',
            'r.nombre',
            cliente.raw(
                `CASE WHEN r.cidr = network(?::inet) THEN 'igual' WHEN r.cidr >> network(?::inet) THEN 'contiene' ELSE 'dentro' END AS relacion`,
                [cidr, cidr],
            ),
        )
        .orderByRaw('(r.cidr = network(?::inet)) DESC, masklen(r.cidr), r.cidr', [cidr])
        .limit(20)
    if (excluirId) consulta.whereNot('r.id', excluirId)
    const filas = (await consulta) as Array<Omit<TraslapeRedIpv4, 'siguiente_libre'>>
    if (filas.length === 0) return []
    const siguiente = await siguienteRedLibre(cliente, cidr, excluirId)
    return filas.map((f) => ({ ...f, siguiente_libre: siguiente }))
}

/** Rangos privados (RFC 1918 y CGNAT): la siguiente red libre no sale del rango de la revisada. */
const RANGOS_PRIVADOS: Array<[number, number]> = [
    [0x0a000000, 8],
    [0xac100000, 12],
    [0xc0a80000, 16],
    [0x64400000, 10],
]

/** Hasta cuántos huecos se prueban antes de rendirse (cada uno es una consulta indexada). */
const MAXIMO_INTENTOS_LIBRE = 1024

function ipv4Texto(n: number): string {
    return [24, 16, 8, 0].map((d) => Math.floor(n / 2 ** d) % 256).join('.')
}

/**
 * La siguiente red del mismo tamaño que `cidr`, alineada y después de ella, que no se traslapa con
 * ninguna red registrada (sin contar `excluirId`). Si la revisada es privada no sale de su rango
 * (10/8, 172.16/12, 192.168/16, 100.64/10). null si no queda.
 */
export async function siguienteRedLibre(
    cliente: QueryClientContract,
    cidr: string,
    excluirId?: number,
): Promise<string | null> {
    const { rows } = (await cliente.rawQuery(
        `SELECT (network(?::inet) - '0.0.0.0'::inet)::bigint AS inicio, masklen(?::inet) AS largo`,
        [cidr, cidr],
    )) as { rows: Array<{ inicio: string | number; largo: number }> }
    const largo = Number(rows[0]!.largo)
    const tamano = 2 ** (32 - largo)
    let inicio = Number(rows[0]!.inicio)
    let limite = 2 ** 32 - 1
    for (const [base, bits] of RANGOS_PRIVADOS) {
        const tam = 2 ** (32 - bits)
        if (bits <= largo && inicio >= base && inicio < base + tam) limite = base + tam - 1
    }
    for (let intento = 0; intento < MAXIMO_INTENTOS_LIBRE; intento++) {
        if (inicio + tamano - 1 > limite) return null
        const candidata = `${ipv4Texto(inicio)}/${largo}`
        const { rows: choque } = (await cliente.rawQuery(
            `SELECT max(broadcast(r.cidr) - '0.0.0.0'::inet)::bigint AS fin
               FROM network.redes_ipv4 r
              WHERE r.cidr && ?::cidr AND r.id <> ?::bigint`,
            [candidata, excluirId ?? 0],
        )) as { rows: Array<{ fin: string | number | null }> }
        const fin = choque[0]?.fin
        if (fin === null || fin === undefined) return candidata
        inicio = (Math.floor(Number(fin) / tamano) + 1) * tamano
    }
    return null
}

/** El choque como lo ve quien pregunta: sin la red ni el router si el router queda fuera de su alcance. */
export type TraslapeVisible =
    | (TraslapeRedIpv4 & { fuera_de_alcance: false })
    | {
          red_id: null
          cidr: string
          router_id: null
          router_nombre: null
          nombre: null
          relacion: TraslapeRedIpv4['relacion']
          siguiente_libre: string | null
          fuera_de_alcance: true
      }

export function traslapeVisible(traslape: TraslapeRedIpv4, alcance: Alcance | undefined): TraslapeVisible {
    return permite(alcance, { router: [traslape.router_id] })
        ? { ...traslape, fuera_de_alcance: false }
        : {
              red_id: null,
              cidr: traslape.cidr,
              router_id: null,
              router_nombre: null,
              nombre: null,
              relacion: traslape.relacion,
              siguiente_libre: traslape.siguiente_libre,
              fuera_de_alcance: true,
          }
}

/** El motivo en palabras simples: «Esta red ya está agregada en …» o «Se traslapa con … de …». */
export function textoTraslape(
    traslape: Pick<TraslapeVisible, 'cidr' | 'router_nombre' | 'relacion' | 'nombre'>,
): string {
    if (traslape.router_nombre === null) {
        return traslape.relacion === 'igual'
            ? 'Esta red ya está agregada en otro router, fuera de tu alcance'
            : `Se traslapa con ${traslape.cidr} de otro router, fuera de tu alcance`
    }
    const como = traslape.nombre ? ` como «${traslape.nombre}»` : ''
    const llamada = traslape.nombre ? ` «${traslape.nombre}»` : ''
    return traslape.relacion === 'igual'
        ? `Esta red ya está agregada en el router «${traslape.router_nombre}»${como}`
        : `Se traslapa con ${traslape.cidr}${llamada} del router «${traslape.router_nombre}»`
}

/**
 * 409 `red_traslapada`: el motivo va en `detail` y en `errors[]` (`field: 'cidr'`), y la red con la
 * que choca en la extensión `traslape` (RFC 9457 §3.2) para que el panel enlace a ella.
 */
export class RedTraslapada extends Conflicto {
    readonly traslape: TraslapeVisible

    constructor(
        readonly original: TraslapeRedIpv4,
        alcance?: Alcance,
    ) {
        const visible = traslapeVisible(original, alcance)
        super(textoTraslape(visible), 'red_traslapada', 'La red se traslapa con otra')
        this.traslape = visible
    }

    /** La misma respuesta para quien tiene `alcance` (las rutas la ajustan; la acción no conoce el alcance). */
    paraAlcance(alcance: Alcance | undefined): RedTraslapada {
        return new RedTraslapada(this.original, alcance)
    }

    override toJSON(): ProblemaJson & { traslape: TraslapeVisible } {
        return {
            ...super.toJSON(),
            errors: [{ field: 'cidr', message: textoTraslape(this.traslape), rule: 'red_traslapada' }],
            traslape: this.traslape,
        }
    }
}

/** En las rutas: un 409 `red_traslapada` sin datos de un router fuera del alcance de quien guarda. */
export function traslapeSegunAlcance(error: unknown, alcance: Alcance | undefined): unknown {
    return error instanceof RedTraslapada ? error.paraAlcance(alcance) : error
}

/** 409 `red_traslapada` si la red se traslapa con otra (de cualquier router), sin contar `excluirId`. */
export async function exigirRedSinTraslape(trx: TransactionClientContract, cidr: string, excluirId?: number) {
    const [traslape] = await buscarTraslapesRedIpv4(trx, cidr, excluirId)
    if (traslape) throw new RedTraslapada(traslape)
}

interface IpFuera {
    ip: string
    servicio_id: number
    user_ppp: string | null
    motivo: 'fuera_de_red' | 'extremo' | 'gateway' | 'fuera_de_rango'
}

const CAMPO_POR_MOTIVO: Record<IpFuera['motivo'], string> = {
    fuera_de_red: 'cidr',
    extremo: 'cidr',
    gateway: 'gateway',
    fuera_de_rango: 'rango_inicio',
}

const TEXTO_POR_MOTIVO: Record<IpFuera['motivo'], string> = {
    fuera_de_red: 'quedaría fuera de la red',
    extremo: 'sería la dirección de red o el broadcast',
    gateway: 'sería el gateway',
    fuera_de_rango: 'quedaría fuera del rango',
}

/**
 * 422 `ips_asignadas_fuera` con la lista (una entrada por IP: `field` = el campo que la deja
 * fuera) si alguna IP vigente de la red quedaría inválida con los datos nuevos.
 */
export async function exigirIpsAsignadasDentro(
    trx: TransactionClientContract,
    redId: number,
    datos: DatosRedIpv4,
) {
    const { rows } = (await trx.rawQuery(
        `SELECT host(a.ip) AS ip, a.servicio_id, s.user_ppp,
                CASE WHEN NOT (?::cidr >>= a.ip) THEN 'fuera_de_red'
                     WHEN masklen(?::cidr) < 31
                          AND a.ip IN (set_masklen(network(?::cidr)::inet, 32), set_masklen(broadcast(?::cidr), 32))
                          THEN 'extremo'
                     WHEN NULLIF(?, '')::inet IS NOT NULL AND host(a.ip) = host(NULLIF(?, '')::inet) THEN 'gateway'
                     WHEN NULLIF(?, '')::inet IS NOT NULL
                          AND NOT (a.ip BETWEEN NULLIF(?, '')::inet AND NULLIF(?, '')::inet) THEN 'fuera_de_rango'
                END AS motivo
           FROM network.ipv4_asignaciones a
           JOIN core.servicios s ON s.id = a.servicio_id
          WHERE a.red_id = ? AND a.fin IS NULL
          ORDER BY a.ip`,
        [
            datos.cidr,
            datos.cidr,
            datos.cidr,
            datos.cidr,
            // null viaja como '' (NULLIF lo vuelve NULL)
            datos.gateway ?? '',
            datos.gateway ?? '',
            datos.rango_inicio ?? '',
            datos.rango_inicio ?? '',
            datos.rango_fin ?? '',
            redId,
        ],
    )) as { rows: Array<IpFuera | (Omit<IpFuera, 'motivo'> & { motivo: null })> }
    const fuera = rows.filter((f): f is IpFuera => f.motivo !== null)
    if (fuera.length === 0) return
    throw new ReglaNegocio(
        `${fuera.length} IP asignadas quedarían fuera de la red con este cambio: libéralas o muévelas antes`,
        'ips_asignadas_fuera',
        fuera.slice(0, MAXIMO_LISTA).map((f) => ({
            field: CAMPO_POR_MOTIVO[f.motivo],
            message: `${f.ip} (servicio ${f.servicio_id}${f.user_ppp ? `, ${f.user_ppp}` : ''}) ${TEXTO_POR_MOTIVO[f.motivo]}`,
            rule: f.motivo,
        })),
    )
}

/**
 * Columnas `publica` y `gestion` a escribir según `uso` (decisión del PM, 17 dic) y el `publica` de
 * antes de `uso`. Con los dos, deben decir lo mismo (422 en `publica`). Sin `uso`, `publica: true`
 * deja de ser de gestión y `publica: false` no cambia `gestion`.
 */
export function columnasUsoRed(datos: { uso?: 'clientes' | 'publica' | 'gestion'; publica?: boolean }): {
    publica?: boolean
    gestion?: boolean
} {
    if (datos.uso === undefined) {
        if (datos.publica === undefined) return {}
        return datos.publica ? { publica: true, gestion: false } : { publica: false }
    }
    const publica = datos.uso === 'publica'
    if (datos.publica !== undefined && datos.publica !== publica) {
        throw new ValidacionFallida([
            {
                field: 'publica',
                message: `Una red de uso «${datos.uso}» ${publica ? 'es' : 'no es'} pública: quita publica o cámbialo`,
                rule: 'uso',
            },
        ])
    }
    return { publica, gestion: datos.uso === 'gestion' }
}

/**
 * 422 `red_gestion_con_servicios` con la lista si la red tiene IPs asignadas a servicios: una red de
 * gestión no se entrega a clientes (decisión del PM, 17 dic). Primero se mueven esos servicios.
 */
export async function exigirRedSinAsignaciones(trx: TransactionClientContract, redId: number) {
    const { rows } = (await trx.rawQuery(
        `SELECT host(a.ip) AS ip, a.servicio_id, s.user_ppp
           FROM network.ipv4_asignaciones a
           JOIN core.servicios s ON s.id = a.servicio_id
          WHERE a.red_id = ? AND a.fin IS NULL
          ORDER BY a.ip`,
        [redId],
    )) as { rows: Array<{ ip: string; servicio_id: number; user_ppp: string | null }> }
    if (rows.length === 0) return
    throw new ReglaNegocio(
        `La red tiene ${rows.length} IP asignadas a servicios: una red de gestión no se entrega a clientes. ` +
            'Mueve esos servicios a otra red antes',
        'red_gestion_con_servicios',
        rows.slice(0, MAXIMO_LISTA).map((f) => ({
            field: 'uso',
            message: `${f.ip} (servicio ${f.servicio_id}${f.user_ppp ? `, ${f.user_ppp}` : ''})`,
            rule: 'red_gestion_con_servicios',
        })),
    )
}
