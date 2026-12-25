import { isIP } from 'node:net'

/**
 * Job de la cola `aaa-accounting` tal como lo encola `services/aaa` (`src/accounting.ts`).
 * Contrato: `.claude/integration/contratos/accounting.md`. Se vuelve a validar aquí porque llega por
 * Redis: un job mal formado no debe romper el worker ni meter basura en `network.sesiones`.
 */

export const NOMBRE_COLA_ACCOUNTING = 'aaa-accounting'

export const TIPOS_ACCOUNTING = [
    'Start',
    'Interim-Update',
    'Stop',
    'Accounting-On',
    'Accounting-Off',
] as const
export type TipoAccounting = (typeof TIPOS_ACCOUNTING)[number]

export interface RegistroAccounting {
    tipo: TipoAccounting
    nas_ip: string
    acct_session_id: string
    user_ppp: string
    ipv4: string | null
    prefijo_enlace_v6: string | null
    prefijo_delegado_v6: string | null
    /** octetos como texto decimal (pueden superar 2^53) */
    bytes_in: string
    bytes_out: string
    duracion_s: number | null
    causa_fin: string | null
    /** ISO 8601 UTC */
    evento_en: string
    /** RADIUS-9: router del cliente RADIUS que mandó el paquete (`aaa`, `X-Argos-Nas`); ausente = no se compara */
    nas_router_id?: number
}

/** Job `nas_distinto` de la misma cola (`services/aaa/src/accounting.ts`, `RechazoNas`). */
export const NOMBRE_JOB_NAS_DISTINTO = 'nas_distinto'

export interface RechazoNas {
    user_ppp: string
    nas_ip: string | null
    nas_router_id: number
    /** `RADIUS_NAS_MODO` de `aaa` al decidir: `rechazar` (Access-Reject) o `registrar`; jobs viejos = rechazar */
    modo: 'registrar' | 'rechazar'
}

export class RegistroInvalido extends Error {}

type Obj = Record<string, unknown>

/** Largo máximo de un atributo RADIUS (RFC 2865 §5). Más largo no viene de un NAS y no cabe en el índice. */
export const MAXIMO_ATRIBUTO = 253
/** Acct-Session-Time es un entero de 32 bits sin signo. */
export const MAXIMA_DURACION_S = 4_294_967_295

function texto(o: Obj, campo: string, vacio = false): string {
    const v = o[campo]
    if (typeof v !== 'string' || (!vacio && v === '')) throw new RegistroInvalido(`${campo} inválido`)
    // eslint-disable-next-line no-control-regex
    if (Buffer.byteLength(v, 'utf8') > MAXIMO_ATRIBUTO || /[\x00-\x1f\x7f]/.test(v)) {
        throw new RegistroInvalido(`${campo} inválido`)
    }
    return v
}

function opcional(o: Obj, campo: string, valido: (v: string) => boolean): string | null {
    const v = o[campo]
    if (v === null || v === undefined) return null
    if (typeof v !== 'string' || !valido(v)) throw new RegistroInvalido(`${campo} inválido`)
    return v
}

function esPrefijoV6(v: string): boolean {
    const [direccion, largo, ...resto] = v.split('/')
    const n = Number(largo)
    return resto.length === 0 && isIP(direccion ?? '') === 6 && Number.isInteger(n) && n >= 1 && n <= 128
}

function octetos(o: Obj, campo: string): string {
    const v = o[campo]
    if (typeof v !== 'string' || !/^\d{1,19}$/.test(v)) throw new RegistroInvalido(`${campo} inválido`)
    // bigint de Postgres: máximo 2^63 − 1
    if (BigInt(v) > 9_223_372_036_854_775_807n) throw new RegistroInvalido(`${campo} fuera de rango`)
    return v
}

export function parsearRegistro(dato: unknown): RegistroAccounting {
    if (typeof dato !== 'object' || dato === null) throw new RegistroInvalido('job sin datos')
    const o = dato as Obj
    const tipo = texto(o, 'tipo')
    if (!(TIPOS_ACCOUNTING as readonly string[]).includes(tipo)) {
        throw new RegistroInvalido(`tipo desconocido: ${tipo}`)
    }
    const general = tipo === 'Accounting-On' || tipo === 'Accounting-Off'
    const nasIp = texto(o, 'nas_ip')
    if (isIP(nasIp) === 0) throw new RegistroInvalido('nas_ip inválida')
    const eventoEn = texto(o, 'evento_en')
    if (eventoEn.length > 64 || Number.isNaN(new Date(eventoEn).getTime())) {
        throw new RegistroInvalido('evento_en inválido')
    }
    const duracion = o.duracion_s
    if (
        duracion !== null &&
        duracion !== undefined &&
        (!Number.isInteger(duracion) || (duracion as number) < 0 || (duracion as number) > MAXIMA_DURACION_S)
    ) {
        throw new RegistroInvalido('duracion_s inválida')
    }
    return {
        tipo: tipo as TipoAccounting,
        nas_ip: nasIp,
        acct_session_id: texto(o, 'acct_session_id', general),
        user_ppp: texto(o, 'user_ppp', general),
        ipv4: opcional(o, 'ipv4', (v) => isIP(v) === 4),
        prefijo_enlace_v6: opcional(o, 'prefijo_enlace_v6', esPrefijoV6),
        prefijo_delegado_v6: opcional(o, 'prefijo_delegado_v6', esPrefijoV6),
        bytes_in: octetos(o, 'bytes_in'),
        bytes_out: octetos(o, 'bytes_out'),
        duracion_s: (duracion as number | null | undefined) ?? null,
        causa_fin: opcional(o, 'causa_fin', (v) => v.length <= 64),
        evento_en: new Date(eventoEn).toISOString(),
        ...(idRouter(o.nas_router_id) !== null ? { nas_router_id: idRouter(o.nas_router_id)! } : {}),
    }
}

function idRouter(v: unknown): number | null {
    if (v === undefined || v === null) return null
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) {
        throw new RegistroInvalido('nas_router_id inválido')
    }
    return v
}

/** Job `nas_distinto`: solo lo que hace falta para volver a comprobarlo contra Postgres. */
export function parsearRechazoNas(dato: unknown): RechazoNas {
    if (typeof dato !== 'object' || dato === null) throw new RegistroInvalido('job sin datos')
    const o = dato as Obj
    const nasIp = opcional(o, 'nas_ip', (v) => isIP(v) !== 0)
    const nasRouterId = idRouter(o.nas_router_id)
    if (nasRouterId === null) throw new RegistroInvalido('nas_router_id inválido')
    return {
        user_ppp: texto(o, 'user_ppp'),
        nas_ip: nasIp,
        nas_router_id: nasRouterId,
        modo: o.modo === 'registrar' ? 'registrar' : 'rechazar',
    }
}
