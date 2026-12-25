import { Problema } from '#shared/errores'

/**
 * Cliente del agente del servicio `backup` (`infra/backups/agente.mjs`, fase E de
 * `contratos/respaldos-y-migracion.md`).
 *
 * La API no tiene `pg_dump` ni ve la carpeta de respaldos: puede correr en otra máquina y en varias
 * copias (regla 14). Todo lo que toca archivos lo hace el agente, al que se llega por
 * `BACKUP_AGENTE_URL` con `Authorization: Bearer <BACKUP_AGENTE_TOKEN>`. Las variables se leen en cada
 * llamada (las pruebas apuntan a un agente simulado).
 */

export type OrigenRespaldo = 'manual' | 'programado'
export type UbicacionRespaldo = 'local' | 'local_y_remoto' | 'solo_local'
/**
 * Por qué un respaldo quedó `solo_local` (INF-7): `sin_cifrar` nunca se sube (falta la clave age);
 * `copia_pendiente` está cifrado y la copia falló (se reintenta). null en los demás casos.
 */
export type MotivoUbicacionRespaldo = 'sin_cifrar' | 'copia_pendiente'

export interface ComprobantesAgente {
    archivo: string
    tamano_bytes: number | null
    cifrado: boolean
    sha256: string | null
    archivos: number | null
}

/** Un respaldo completo en la carpeta (lo que ve `respaldar.sh`). */
export interface RespaldoAgente {
    clave: string
    origen: OrigenRespaldo
    fecha: string
    archivo: string
    tamano_bytes: number | null
    cifrado: boolean
    sha256: string | null
    verificado: boolean
    ubicacion: UbicacionRespaldo
    /** ausente en agentes anteriores a la auditoría 2026-12 */
    ubicacion_motivo?: MotivoUbicacionRespaldo | null
    version: string | null
    ultima_migracion: string | null
    filas_total: number | null
    trabajo: string | null
    comprobantes: ComprobantesAgente | null
}

export interface TrabajoAgente {
    id: string
    origen: OrigenRespaldo
    estado: 'en_curso' | 'listo' | 'fallido'
    inicio: string | null
    fin: string | null
    clave: string | null
    causa: string | null
    aviso: string | null
}

export interface SaludAgente {
    version: string
    /** hay destinatarios age (BACKUP_AGE_RECIPIENTS): sin ellos no se descarga nada */
    cifrado: boolean
    remoto: boolean
    /** hay destino remoto y no hay clave age: no se sube nada (INF-7); ausente en agentes anteriores */
    remoto_sin_cifrar?: boolean
    retencion_dias: number
    /** BACKUP_HORA del servicio (HH:MM UTC); null si no es válida; ausente en agentes anteriores a 1.40 */
    hora_diaria_utc?: string | null
    /** id del trabajo manual en curso, `otro` (respaldo diario o de consola) o null */
    en_curso: string | null
}

/**
 * `HH:MM` UTC del respaldo diario → `HH:MM` en hora de Guatemala (UTC−6 todo el año, sin horario de verano),
 * como lo muestra el panel. null si no viene o no es una hora válida.
 */
export function horaGuatemala(utc: string | null | undefined): string | null {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(utc ?? '')
    if (!m) return null
    const instante = new Date(Date.UTC(2026, 0, 1, Number(m[1]), Number(m[2])))
    return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'America/Guatemala',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).format(instante)
}

/** Tiempo para que el agente conteste (el cuerpo de una descarga no tiene límite). */
const ESPERA_MS = 5000

export class RespaldosNoConfigurados extends Problema {
    constructor() {
        super(
            503,
            'respaldos_no_configurado',
            'Respaldos desde el panel no configurados',
            'Falta BACKUP_AGENTE_URL o BACKUP_AGENTE_TOKEN en la API (y el mismo token en el servicio backup). ' +
                'Ver docs/runbooks/respaldos.md',
        )
    }
}

export class AgenteNoResponde extends Problema {
    constructor(detalle: string) {
        super(503, 'respaldos_servicio_no_responde', 'El servicio de respaldos no responde', detalle)
    }
}

export function agenteConfigurado(): { url: string; token: string } | null {
    const url = process.env.BACKUP_AGENTE_URL?.trim().replace(/\/+$/, '')
    const token = process.env.BACKUP_AGENTE_TOKEN?.trim()
    return url && token ? { url, token } : null
}

function exigirConfig(): { url: string; token: string } {
    const cfg = agenteConfigurado()
    if (!cfg) throw new RespaldosNoConfigurados()
    return cfg
}

/**
 * Petición al agente. Lanza 503 si no está configurado, no contesta en `ESPERA_MS` o rechaza el
 * token; cualquier otra respuesta se devuelve tal cual (el llamador decide por el status).
 */
async function pedir(ruta: string, init: RequestInit = {}): Promise<Response> {
    const cfg = exigirConfig()
    const control = new AbortController()
    const reloj = setTimeout(() => control.abort(), ESPERA_MS)
    let respuesta: Response
    try {
        respuesta = await fetch(cfg.url + ruta, {
            ...init,
            signal: control.signal,
            headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${cfg.token}` },
        })
    } catch (error) {
        const causa = control.signal.aborted
            ? `no contestó en ${ESPERA_MS / 1000} s`
            : ((error as { cause?: { code?: string } }).cause?.code ?? 'sin conexión')
        throw new AgenteNoResponde(`El agente del servicio backup (${cfg.url}) ${causa}`)
    } finally {
        // con las cabeceras ya recibidas, el cuerpo (una descarga) puede tardar lo que haga falta
        clearTimeout(reloj)
    }
    if (respuesta.status === 401) {
        await respuesta.body?.cancel()
        throw new AgenteNoResponde(
            'El agente rechazó el token: BACKUP_AGENTE_TOKEN debe ser el mismo en la API y en el servicio backup',
        )
    }
    return respuesta
}

async function leerJson<T>(ruta: string): Promise<T> {
    const r = await pedir(ruta)
    if (!r.ok) {
        await r.body?.cancel()
        throw new AgenteNoResponde(`El agente respondió ${r.status} en ${ruta}`)
    }
    return (await r.json()) as T
}

export const agente = {
    salud: () => leerJson<SaludAgente>('/salud'),
    respaldos: async () => {
        const { data } = await leerJson<{ data: RespaldoAgente[] }>('/respaldos')
        return data
    },
    trabajos: async () => {
        const { data } = await leerJson<{ data: TrabajoAgente[] }>('/trabajos')
        return data
    },

    /** Arranca el respaldo manual `id`: `aceptado` (202), `existente` (ya lo tenía) u `ocupado`. */
    async iniciar(
        id: string,
    ): Promise<{ resultado: 'aceptado' | 'existente' | 'ocupado'; trabajo: TrabajoAgente | null }> {
        const r = await pedir('/trabajos', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id }),
        })
        const cuerpo = (await r.json().catch(() => ({}))) as { trabajo?: TrabajoAgente; detalle?: string }
        if (r.status === 202) return { resultado: 'aceptado', trabajo: cuerpo.trabajo ?? null }
        if (r.status === 200) return { resultado: 'existente', trabajo: cuerpo.trabajo ?? null }
        if (r.status === 409) return { resultado: 'ocupado', trabajo: null }
        throw new AgenteNoResponde(`El agente no aceptó el respaldo (${r.status}): ${cuerpo.detalle ?? ''}`)
    },

    /** El archivo en flujo (con `Range` si viene). El llamador consume o cancela el cuerpo. */
    archivo(clave: string, parte: 'dump' | 'comprobantes', rango: string | null): Promise<Response> {
        return pedir(`/respaldos/${encodeURIComponent(clave)}/archivo?parte=${parte}`, {
            headers: rango ? { range: rango } : {},
        })
    },

    /** Borra un respaldo manual. `no_existe` si ya no estaba. */
    async borrar(
        clave: string,
    ): Promise<{ resultado: 'borrado' | 'no_existe'; borrados: string[]; remoto: string }> {
        const r = await pedir(`/respaldos/${encodeURIComponent(clave)}`, { method: 'DELETE' })
        const cuerpo = (await r.json().catch(() => ({}))) as {
            borrados?: string[]
            remoto?: string
            detalle?: string
        }
        if (r.status === 200) {
            return {
                resultado: 'borrado',
                borrados: cuerpo.borrados ?? [],
                remoto: cuerpo.remoto ?? 'sin_remoto',
            }
        }
        if (r.status === 404) return { resultado: 'no_existe', borrados: [], remoto: 'sin_remoto' }
        throw new AgenteNoResponde(`El agente no borró el respaldo (${r.status}): ${cuerpo.detalle ?? ''}`)
    },
}
