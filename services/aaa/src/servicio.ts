/**
 * Forma del servicio que `aaa` necesita para autorizar. Es el contrato con A1: el mismo JSON se
 * guarda en Redis (`aaa:user:<user_ppp>`) y lo devuelve `GET /internal/aaa/servicio?user_ppp=`.
 * Detalle y ejemplos en `.claude/integration/contratos/aaa.md` y `services/aaa/README.md`.
 */

/**
 * `pendiente_instalacion` (vendido desde Iris, aún sin instalar; `contratos/instalacion.md` §3):
 * registro completo, no lápida, y `aaa` lo rechaza como a un retirado hasta que se activa.
 */
export const ESTADOS = ['pendiente_instalacion', 'activo', 'limitado', 'suspendido', 'retirado'] as const
/** Estados que reciben Access-Reject aunque el registro exista. */
export const ESTADOS_RECHAZADOS: readonly EstadoServicio[] = ['retirado', 'pendiente_instalacion']
export type EstadoServicio = (typeof ESTADOS)[number]

export interface PlanAaa {
    id: number
    subida_kbps: number
    bajada_kbps: number
    subida_limitada_kbps: number
    bajada_limitada_kbps: number
    /** `planes_routers.rate_limit_override`: cadena RouterOS completa (con burst) o null. */
    rate_limit_override: string | null
    /** `planes_routers.profile_ppp`: perfil PPP del router para este plan (→ `Mikrotik-Group`) o null. */
    profile_ppp: string | null
    /**
     * `Mikrotik-Rate-Limit` completo en activo y en limitado, calculado por A1 con la función única
     * de velocidad (`apps/api/app/network/velocidad.ts`, `contratos/aaa.md`). null en registros de
     * antes de la semana 2: `aaa` arma `subida/bajada` como antes.
     */
    rate_limit: string | null
    rate_limit_limitado: string | null
    /** Reuso efectivo en el router (`1:N`); 1 si el registro no lo trae. */
    reuso: number
}

/** `network.routers.control_velocidad` (`contratos/velocidad.md`); `simple` si el registro no lo trae. */
export type ControlVelocidad = 'simple' | 'arbol_pcq'

/**
 * Cómo se limita el servicio según la estrategia por capas (`contratos/control-velocidad.md` §7).
 * null en registros anteriores: `aaa` decide como antes, por `control_velocidad` y `reuso`.
 */
export interface VelocidadAaa {
    aplicacion: 'radius_rate_limit' | 'perfil_ppp' | 'cola_simple' | 'pcq_plan' | 'arbol_pcq'
    /** `Mikrotik-Group` en activo y limitado (null = ninguno) */
    grupo: string | null
    /** ¿Manda `Mikrotik-Rate-Limit` en activo? ¿y en limitado? */
    rate_limit: boolean
    rate_limit_limitado: boolean
}

const APLICACIONES = ['radius_rate_limit', 'perfil_ppp', 'cola_simple', 'pcq_plan', 'arbol_pcq'] as const

function velocidad(v: unknown): VelocidadAaa | null {
    if (v === null || v === undefined) return null
    if (!esObj(v)) throw new ErrorContrato('velocidad debe ser objeto o null')
    if (typeof v.aplicacion !== 'string' || !(APLICACIONES as readonly string[]).includes(v.aplicacion)) {
        throw new ErrorContrato(`velocidad.aplicacion debe ser una de ${APLICACIONES.join(', ')}`)
    }
    if (typeof v.rate_limit !== 'boolean' || typeof v.rate_limit_limitado !== 'boolean') {
        throw new ErrorContrato('velocidad.rate_limit y velocidad.rate_limit_limitado deben ser boolean')
    }
    return {
        aplicacion: v.aplicacion as VelocidadAaa['aplicacion'],
        grupo: textoONulo(v, 'grupo', 'velocidad.'),
        rate_limit: v.rate_limit,
        rate_limit_limitado: v.rate_limit_limitado,
    }
}

export type Ipv4Aaa = { modo: 'estatico'; ip: string } | { modo: 'pool'; pool: string } | null

export type Ipv6Aaa =
    | { modo: 'radius_servicio'; prefijo_enlace: string | null; prefijo_delegado: string | null }
    | { modo: 'radius_pool'; pool_enlace: string | null; pool_delegacion: string | null }
    | { modo: 'duid' | 'estatico' | 'ninguno' }

export interface ServicioAaa {
    servicio_id: number
    /** `core.servicios.version`; solo diagnóstico. */
    version: number
    user_ppp: string
    /** Cifrada con el formato `v1` de `cifrado.ts`. Nunca en claro. */
    pass_ppp: string
    estado: EstadoServicio
    router_id: number
    /**
     * RADIUS-9: el router del servicio deja que sus clientes entren por otro NAS registrado. Ausente en
     * registros anteriores = false (solo desde su router, `nas.ts`).
     */
    permitir_otros_nas: boolean
    control_velocidad: ControlVelocidad
    /** Estrategia por capas; null en registros anteriores */
    velocidad: VelocidadAaa | null
    plan: PlanAaa
    ipv4: Ipv4Aaa
    ipv6: Ipv6Aaa
    /**
     * Servidor PPPoE y `local-address` (`contratos/red-acceso.md` §3); ausente en registros viejos.
     * `perfil_por_servidor`: el router tiene servidores con gateways distintos y Argos mantiene
     * `plan-<id>-s<srv>` (A2, `routeros/red_acceso.ts`); ausente = false.
     */
    red_acceso?: {
        servidor_pppoe_id: number | null
        local_address: string | null
        perfil_por_servidor?: boolean
    } | null
}

/**
 * Lápida: A1 la escribe en `aaa:user:<user_ppp>` cuando el servicio se borra o cambia de
 * `user_ppp`, para que ningún nodo vuelva a cachear el usuario viejo. Se trata como inexistente.
 */
export interface LapidaAaa {
    eliminado: true
    user_ppp: string
}

export type RegistroAaa = ServicioAaa | LapidaAaa

export class ErrorContrato extends Error {}

type Obj = Record<string, unknown>

function esObj(v: unknown): v is Obj {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function entero(o: Obj, campo: string, ruta: string): number {
    const v = o[campo]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0)
        throw new ErrorContrato(`${ruta}${campo} debe ser entero >= 0`)
    return v
}

function texto(o: Obj, campo: string, ruta: string): string {
    const v = o[campo]
    if (typeof v !== 'string' || v === '') throw new ErrorContrato(`${ruta}${campo} debe ser texto no vacío`)
    return v
}

function textoONulo(o: Obj, campo: string, ruta: string): string | null {
    const v = o[campo]
    if (v === null || v === undefined || v === '') return null
    if (typeof v !== 'string') throw new ErrorContrato(`${ruta}${campo} debe ser texto o null`)
    return v
}

function ipv4(v: unknown): Ipv4Aaa {
    if (v === null || v === undefined) return null
    if (!esObj(v)) throw new ErrorContrato('ipv4 debe ser objeto o null')
    if (v.modo === 'estatico') return { modo: 'estatico', ip: texto(v, 'ip', 'ipv4.') }
    if (v.modo === 'pool') return { modo: 'pool', pool: texto(v, 'pool', 'ipv4.') }
    throw new ErrorContrato('ipv4.modo debe ser estatico o pool')
}

function ipv6(v: unknown): Ipv6Aaa {
    if (v === null || v === undefined) return { modo: 'ninguno' }
    if (!esObj(v)) throw new ErrorContrato('ipv6 debe ser objeto o null')
    switch (v.modo) {
        case 'radius_servicio':
            return {
                modo: 'radius_servicio',
                prefijo_enlace: textoONulo(v, 'prefijo_enlace', 'ipv6.'),
                prefijo_delegado: textoONulo(v, 'prefijo_delegado', 'ipv6.'),
            }
        case 'radius_pool':
            return {
                modo: 'radius_pool',
                pool_enlace: textoONulo(v, 'pool_enlace', 'ipv6.'),
                pool_delegacion: textoONulo(v, 'pool_delegacion', 'ipv6.'),
            }
        case 'duid':
        case 'estatico':
        case 'ninguno':
            return { modo: v.modo }
        default:
            throw new ErrorContrato('ipv6.modo inválido')
    }
}

/** Valida el JSON que llega de Redis o de la API. Lanza `ErrorContrato` si no cumple. */
export function parsearRegistro(v: unknown): RegistroAaa {
    if (!esObj(v)) throw new ErrorContrato('el registro debe ser un objeto')
    if (v.eliminado === true) return { eliminado: true, user_ppp: texto(v, 'user_ppp', '') }

    const estado = v.estado
    if (typeof estado !== 'string' || !(ESTADOS as readonly string[]).includes(estado)) {
        throw new ErrorContrato(`estado debe ser uno de ${ESTADOS.join(', ')}`)
    }
    const plan = v.plan
    if (!esObj(plan)) throw new ErrorContrato('plan debe ser objeto')

    return {
        servicio_id: entero(v, 'servicio_id', ''),
        version: entero(v, 'version', ''),
        user_ppp: texto(v, 'user_ppp', ''),
        pass_ppp: texto(v, 'pass_ppp', ''),
        estado: estado as EstadoServicio,
        router_id: entero(v, 'router_id', ''),
        permitir_otros_nas: v.permitir_otros_nas === true,
        control_velocidad: v.control_velocidad === 'arbol_pcq' ? 'arbol_pcq' : 'simple',
        velocidad: velocidad(v.velocidad),
        plan: {
            id: entero(plan, 'id', 'plan.'),
            subida_kbps: entero(plan, 'subida_kbps', 'plan.'),
            bajada_kbps: entero(plan, 'bajada_kbps', 'plan.'),
            subida_limitada_kbps: entero(plan, 'subida_limitada_kbps', 'plan.'),
            bajada_limitada_kbps: entero(plan, 'bajada_limitada_kbps', 'plan.'),
            rate_limit_override: textoONulo(plan, 'rate_limit_override', 'plan.'),
            rate_limit: textoONulo(plan, 'rate_limit', 'plan.'),
            rate_limit_limitado: textoONulo(plan, 'rate_limit_limitado', 'plan.'),
            profile_ppp: textoONulo(plan, 'profile_ppp', 'plan.'),
            reuso:
                typeof plan.reuso === 'number' && Number.isInteger(plan.reuso) && plan.reuso >= 1
                    ? plan.reuso
                    : 1,
        },
        ipv4: ipv4(v.ipv4),
        ipv6: ipv6(v.ipv6),
        ...(v.red_acceso !== undefined ? { red_acceso: redAcceso(v.red_acceso) } : {}),
    }
}

/** `red_acceso` (aditivo, `contratos/red-acceso.md` §3): ausente o mal formado = null (lo de antes). */
function redAcceso(v: unknown): ServicioAaa['red_acceso'] {
    if (!esObj(v)) return null
    const id = v.servidor_pppoe_id
    return {
        servidor_pppoe_id: typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null,
        local_address: typeof v.local_address === 'string' && v.local_address !== '' ? v.local_address : null,
        perfil_por_servidor: v.perfil_por_servidor === true,
    }
}

export function esLapida(r: RegistroAaa): r is LapidaAaa {
    return 'eliminado' in r
}
