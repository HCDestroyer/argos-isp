import { randomInt } from 'node:crypto'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { ReglaNegocio, ValidacionFallida } from '#shared/errores'
import { asignarIpv4, liberarIpv4, rangoDelPuntoAplica, type PuntoIpam } from '#network/ipam_v4'
import { asignarPrefijoEstatico, liberarPrefijos, prefijoVigente, reservarPrefijo } from '#network/ipam_v6'
import type { PlanEfectivo } from '#network/actions/obtener_implementacion_plan'
import type { ModoIpv6, TipoConexion } from '#core/consultas/servicios'

/**
 * Piezas comunes de `crearServicio`, `editarServicio` y `retirarServicio`: llevar las
 * asignaciones IPv4/IPv6 de un servicio al estado que piden su router, su plan y su modo IPv6.
 */

export interface Asignaciones {
    ipv4: string | null
    prefijo_enlace_v6: string | null
    prefijo_delegado_v6: string | null
    /** solo de `reconciliarAsignaciones`: requiere IP pública y el router no tenía libres (`publicaSinBloquear`) */
    ip_publica_pendiente?: boolean
}

export async function asignacionesVigentes(
    trx: TransactionClientContract,
    servicioId: number,
): Promise<Asignaciones> {
    const ipv4 = (await trx
        .from('network.ipv4_asignaciones')
        .where('servicio_id', servicioId)
        .whereNull('fin')
        .select(trx.raw('host(ip) AS ip'))
        .first()) as { ip: string } | null
    const enlace = await prefijoVigente(trx, servicioId, 'enlace')
    const delegado = await prefijoVigente(trx, servicioId, 'delegacion')
    return {
        ipv4: ipv4?.ip ?? null,
        prefijo_enlace_v6: enlace?.prefijo ?? null,
        prefijo_delegado_v6: delegado?.prefijo ?? null,
    }
}

/**
 * Modo IPv6 por defecto: sin IPv6 si el plan es solo v4 o el servicio no es PPPoE (los modos
 * `radius_*` necesitan RADIUS); si no, prefijos por servicio.
 */
export function modoIpv6PorDefecto(plan: PlanEfectivo, tipo: TipoConexion = 'pppoe'): ModoIpv6 {
    return plan.dual_stack === 'v4' || tipo !== 'pppoe' ? 'ninguno' : 'radius_servicio'
}

/** Los modos IPv6 que entrega RADIUS no aplican a un servicio sin PPPoE. */
export function modoIpv6PorRadius(modo: ModoIpv6): boolean {
    return modo === 'radius_servicio' || modo === 'radius_pool'
}

/**
 * Reglas del tipo de conexión (`contratos/routeros.md`), 422 por campo:
 * - fuera de `pppoe` no hay `user_ppp` ni `pass_ppp`, ni modos IPv6 por RADIUS, y el plan debe
 *   llevar IPv4 (la cola, la address-list y el lease se identifican por la IPv4);
 * - `dhcp_fija` exige `mac` (el lease se amarra a ella);
 * - `amarre_ip_mac` solo sin PPPoE y con `mac`.
 */
export function validarTipoConexion(
    plan: PlanEfectivo,
    datos: {
        tipo: TipoConexion
        modo: ModoIpv6
        mac: string | null | undefined
        amarre: boolean
        user_ppp?: string
        pass_ppp?: string
    },
) {
    const errores: Array<{ field: string; message: string; rule: string }> = []
    if (datos.tipo !== 'pppoe') {
        if (datos.user_ppp !== undefined) {
            errores.push({
                field: 'user_ppp',
                message: 'Solo los servicios pppoe tienen user_ppp',
                rule: 'tipo_conexion',
            })
        }
        if (datos.pass_ppp !== undefined) {
            errores.push({
                field: 'pass_ppp',
                message: 'Solo los servicios pppoe tienen pass_ppp',
                rule: 'tipo_conexion',
            })
        }
        if (modoIpv6PorRadius(datos.modo)) {
            errores.push({
                field: 'ipv6_modo',
                message: 'Sin PPPoE no hay RADIUS: el modo IPv6 debe ser duid, estatico o ninguno',
                rule: 'tipo_conexion',
            })
        }
        if (plan.dual_stack === 'v6') {
            errores.push({
                field: 'tipo_conexion',
                message: 'Un servicio sin PPPoE necesita IPv4 y el plan es solo IPv6',
                rule: 'plan',
            })
        }
    }
    if (datos.tipo === 'dhcp_fija' && !datos.mac) {
        errores.push({ field: 'mac', message: 'dhcp_fija requiere la MAC del equipo', rule: 'required' })
    }
    if (datos.amarre) {
        if (datos.tipo === 'pppoe') {
            errores.push({
                field: 'amarre_ip_mac',
                message: 'El amarre IP-MAC es solo para servicios sin PPPoE',
                rule: 'tipo_conexion',
            })
        } else if (!datos.mac) {
            errores.push({
                field: 'mac',
                message: 'El amarre IP-MAC requiere la MAC del equipo',
                rule: 'required',
            })
        }
    }
    if (errores.length > 0) throw new ValidacionFallida(errores, errores[0]!.message)
}

/** Reglas de combinación de plan, modo IPv6, DUID y prefijo manual (422). */
export function validarModoIpv6(
    plan: PlanEfectivo,
    modo: ModoIpv6,
    datos: { ipv6_duid?: string | null; prefijo_delegado_v6?: string | null },
) {
    if (plan.dual_stack === 'v4' && modo !== 'ninguno') {
        throw new ValidacionFallida(
            [
                {
                    field: 'ipv6_modo',
                    message: 'El plan es solo IPv4: el modo IPv6 debe ser ninguno',
                    rule: 'plan',
                },
            ],
            'El plan es solo IPv4',
        )
    }
    if (modo === 'duid' && !datos.ipv6_duid) {
        throw new ValidacionFallida(
            [{ field: 'ipv6_duid', message: 'El modo duid requiere el DUID del equipo', rule: 'required' }],
            'El modo duid requiere el DUID del equipo',
        )
    }
    if (datos.prefijo_delegado_v6 && modo !== 'estatico') {
        throw new ValidacionFallida(
            [
                {
                    field: 'prefijo_delegado_v6',
                    message: 'Solo se indica a mano en modo estatico',
                    rule: 'modo',
                },
            ],
            'El prefijo delegado solo se indica a mano en modo estatico',
        )
    }
}

/**
 * Asigna o libera IPv4 y prefijos IPv6 según el plan y el modo. Conserva lo vigente cuando sigue
 * siendo válido (mismo router, mismo tamaño), así editar datos no mueve IPs.
 */
export async function reconciliarAsignaciones(
    trx: TransactionClientContract,
    entrada: {
        servicioId: number
        routerId: number
        plan: PlanEfectivo
        modo: ModoIpv6
        /** sin PPPoE la IPv4 es obligatoria y sale de las redes del router (nunca de un pool) */
        tipoConexion?: TipoConexion
        ipv4?: string | null
        /**
         * Solo PPPoE: sin IPv4 fija, la entrega el pool (Framed-Pool o el perfil PPP del router); libera
         * la vigente y no asigna de las redes del router (`ipv4: null` en `PUT /servicios/:id`)
         */
        sinIpv4?: boolean
        /** red de la que tomar la IPv4 (debe ser del router) */
        redIpv4Id?: number | null
        prefijoEstatico?: string | null
        /** pools IPv6 del servidor PPPoE del servicio, preferidos al reservar (`contratos/red-acceso.md` §3) */
        poolsV6?: { enlace: number | null; delegacion: number | null }
        /**
         * IP pública (decisión del PM 30) en la asignación automática: `false` la devuelve a la red (vuelve a
         * una privada). Ausente: `true` si el plan la incluye o el servicio tiene el adicional «IP pública»
         * vigente; si no, conserva la que tenga.
         */
        ipPublica?: boolean
        /** punto de acceso del servicio (`contratos/antenas.md` §2): su rango gobierna la IPv4 privada */
        punto?: PuntoIpam | null
        /** cambio de router: sin IP pública libre no se bloquea (decisión del PM, 3 dic) */
        publicaSinBloquear?: boolean
    },
): Promise<Asignaciones> {
    const { servicioId, routerId, plan, modo } = entrada
    const publica =
        entrada.ipPublica ?? ((await requiereIpPublica(trx, servicioId, plan.id)) ? true : undefined)
    const punto = entrada.punto ?? null
    const rango = Boolean(punto?.con_rango) && rangoDelPuntoAplica(publica === true)
    let pendientePublica = false
    const asignar = async (extra: { ip?: string | null; redId?: number | null; publica?: boolean }) => {
        const r = await asignarIpv4(trx, {
            servicioId,
            routerId,
            punto,
            publicaSinBloquear: entrada.publicaSinBloquear,
            ...extra,
        })
        if (r.ip_publica_pendiente) pendientePublica = true
    }
    const redesPrivadas = () =>
        trx
            .from('network.redes_ipv4')
            .where('router_id', routerId)
            .where('publica', publica === true)
            .where('gestion', false)
            .first()

    const sinPppoe = (entrada.tipoConexion ?? 'pppoe') !== 'pppoe'
    if (plan.dual_stack === 'v6') {
        await liberarIpv4(trx, servicioId)
    } else if (sinPppoe) {
        const tieneRedes = await trx
            .from('network.redes_ipv4')
            .where('router_id', routerId)
            .where('gestion', false)
            .first()
        if (!tieneRedes && !entrada.ipv4 && !entrada.redIpv4Id) {
            throw new ReglaNegocio(
                'Un servicio sin PPPoE necesita una IPv4 de las redes del router y el router no tiene redes',
                'sin_ipv4',
            )
        }
        await asignar({ ip: entrada.ipv4, redId: entrada.redIpv4Id, publica })
    } else if (entrada.sinIpv4 && !entrada.ipv4 && !entrada.redIpv4Id) {
        await liberarIpv4(trx, servicioId)
    } else if (entrada.ipv4 || entrada.redIpv4Id) {
        await asignar({ ip: entrada.ipv4, redId: entrada.redIpv4Id })
    } else if (rango) {
        // PPPoE con punto con rango: la IPv4 sale del rango (nunca del pool del router)
        await asignar({})
    } else {
        const tieneRedes = await redesPrivadas()
        if (tieneRedes || publica === true) {
            await asignar({ publica })
        } else if (plan.pool_ipv4) {
            // sin redes registradas: el router asigna desde su pool (Framed-Pool)
            await liberarIpv4(trx, servicioId)
        } else {
            throw new ReglaNegocio(
                'El router no tiene redes IPv4 y el plan no indica un pool IPv4 para ese router: agrega una red al router o el pool en la implementación del plan',
                'sin_ipv4',
            )
        }
    }

    switch (modo) {
        case 'radius_servicio':
            await reservarPrefijo(trx, {
                servicioId,
                routerId,
                tipo: 'enlace',
                tamano: 64,
                poolPreferido: entrada.poolsV6?.enlace,
            })
            await reservarPrefijo(trx, {
                servicioId,
                routerId,
                tipo: 'delegacion',
                tamano: plan.tamano_prefijo_delegado,
                poolPreferido: entrada.poolsV6?.delegacion,
            })
            break
        case 'duid':
            await liberarPrefijos(trx, servicioId, 'enlace')
            await reservarPrefijo(trx, {
                servicioId,
                routerId,
                tipo: 'delegacion',
                tamano: plan.tamano_prefijo_delegado,
            })
            break
        case 'estatico': {
            await liberarPrefijos(trx, servicioId, 'enlace')
            if (entrada.prefijoEstatico) {
                await asignarPrefijoEstatico(trx, { servicioId, prefijo: entrada.prefijoEstatico })
            } else if (!(await prefijoVigente(trx, servicioId, 'delegacion'))) {
                throw new ValidacionFallida(
                    [
                        {
                            field: 'prefijo_delegado_v6',
                            message: 'El modo estatico requiere el prefijo delegado',
                            rule: 'required',
                        },
                    ],
                    'El modo estatico requiere el prefijo delegado',
                )
            }
            break
        }
        case 'radius_pool':
        case 'ninguno':
            await liberarPrefijos(trx, servicioId)
            break
    }
    const vigentes = await asignacionesVigentes(trx, servicioId)
    return pendientePublica ? { ...vigentes, ip_publica_pendiente: true } : vigentes
}

/**
 * ¿El servicio debe tener IP pública? (decisión del PM 30): su plan la incluye
 * (`network.planes.incluye_ip_publica`) o tiene el adicional «IP pública» vigente.
 */
export async function requiereIpPublica(
    trx: TransactionClientContract,
    servicioId: number,
    planId: number,
): Promise<boolean> {
    const { rows } = (await trx.rawQuery(
        `SELECT (SELECT incluye_ip_publica FROM network.planes WHERE id = ?)
             OR EXISTS (SELECT 1 FROM core.servicios_adicionales sa
                          JOIN core.adicionales a ON a.id = sa.adicional_id
                         WHERE sa.servicio_id = ? AND sa.estado = 'activo' AND a.tipo = 'ip_publica') AS requiere`,
        [planId, servicioId],
    )) as { rows: Array<{ requiere: boolean | null }> }
    return Boolean(rows[0]?.requiere)
}

/** Libera todo (retiro). */
export async function liberarAsignaciones(trx: TransactionClientContract, servicioId: number) {
    await liberarIpv4(trx, servicioId)
    await liberarPrefijos(trx, servicioId)
}

const ALFABETO = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Contraseña PPPoE aleatoria de 12 caracteres sin ambiguos (0/O, 1/l/I). */
export function generarPassPpp(): string {
    return Array.from({ length: 12 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('')
}

/** user_ppp legible y único: `<nombre>.<cliente_id>` y sufijo `-2`, `-3`… si ya existe. */
export async function generarUserPpp(
    trx: TransactionClientContract,
    clienteId: number,
    nombreCliente: string,
): Promise<string> {
    const base =
        nombreCliente
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .find((parte) => parte.length > 0)
            ?.slice(0, 16) ?? 'cliente'
    const raiz = `${base}.${clienteId}`
    // dos altas a la vez del mismo cliente: la segunda espera y ve el usuario de la primera
    await trx.rawQuery(`SELECT pg_advisory_xact_lock(hashtext('core:user_ppp_raiz:' || ?::text))`, [raiz])
    const existentes = new Set(
        (
            (await trx.from('core.servicios').whereLike('user_ppp', `${raiz}%`).select('user_ppp')) as Array<{
                user_ppp: string
            }>
        ).map((f) => f.user_ppp),
    )
    if (!existentes.has(raiz)) return raiz
    for (let n = 2; ; n++) {
        if (!existentes.has(`${raiz}-${n}`)) return `${raiz}-${n}`
    }
}
