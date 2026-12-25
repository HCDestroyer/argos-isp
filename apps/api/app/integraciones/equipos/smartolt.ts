import { createHash } from 'node:crypto'
import logger from '@adonisjs/core/services/logger'
import { ErrorEquipos, llamar, type RespuestaEquipos } from '#integraciones/equipos/http'
import type { ConfigSmartOlt } from '#integraciones/equipos/configuracion'
import { claveLimite, contarEnVentana } from '#core/limite_ventana'
import { redis } from '#shared/redis'

/**
 * Adaptador de la API REST de SmartOLT. Cada ruta sale de la especificación oficial
 * (`https://www.smartolt.com/openapi.json`, OpenAPI 3.0.3 «SmartOLT API 1.0», enlazada desde
 * `https://api.smartolt.com`): base `https://<subdominio>.smartolt.com`, cabecera `X-Token`, cuerpos
 * `application/x-www-form-urlencoded` y respuestas `{ status, response | error, error_code }`.
 *
 * | Uso en Argos | Ruta de SmartOLT |
 * | --- | --- |
 * | Probar conexión (manual, no como latido) | `GET /api/system/get_olts` |
 * | Buscar la ONU sin autorizar por serie | `GET /api/onu/unconfigured_onus?sn=` |
 * | ¿La serie ya está autorizada? (idempotencia, en uso) | `GET /api/onu/get_onus_details_by_sn/{sn}` |
 * | Autorizar con un perfil (preset) | `POST /api/onu/authorize_onu` |
 * | Estado en vivo (A33) | `GET /api/onu/get_onu_status/{onu_external_id}` |
 * | Señal (A33) | `GET /api/onu/get_onu_signal/{onu_external_id}` |
 * | Modelo y SSID (A33); ¿TR-069 activo? (`tr069`, `tr069_profile`, `tr069_device_id`) | `GET /api/onu/get_onu_details/{onu_external_id}` |
 * | Wi-Fi por TR-069 (SSID, banda, canal, ancho; nunca la clave) | `GET /api/onu/get_wifi_settings/{onu_external_id}[?live=1]` |
 * | Cambiar SSID o clave del SSID principal de una banda | `POST /api/onu/set_wifi_settings/{onu_external_id}` |
 * | Equipos conectados a la ONU (en vivo, uno a la vez) | `GET /api/onu/get_onu_router_hosts/{onu_external_id}` |
 * | Historial de estado (24 h, de la base de SmartOLT) | `GET /api/onu/get_onu_status_history/{onu_external_id}` |
 * | Reiniciar / restaurar de fábrica (por la OLT) | `POST /api/onu/reboot/{id}` / `POST /api/onu/restore_factory_defaults/{id}` |
 * | Volver a aplicar la configuración | `POST /api/onu/resync_config/{id}` |
 * | Activar TR-069 con el perfil de la cuenta | `POST /api/onu/enable_tr069/{id}` |
 * | PPPoE por TR-069 | `POST /api/onu/set_onu_wan_mode_pppoe/{id}` con `configuration_method=TR069` |
 * | Usuario y clave web de la ONU | `POST /api/onu/change_web_user_pass/{id}` |
 *
 * SmartOLT pide no usar las lecturas de una ONU en sondeos: Argos solo lee a pedido (A33, con la
 * lectura de menos de 60 s guardada) y al aprovisionar. Límite documentado: 1000 llamadas por hora y
 * 15 por segundo (429 con `retry_after`).
 *
 * **Presupuesto por cuenta** (`presupuesto()`): antes de cada llamada se cuenta en Redis por cuenta
 * (la URL) y por hora; pasado `SMARTOLT_PRESUPUESTO_HORA` (900 por defecto, por debajo de las 1,000 de
 * SmartOLT) Argos no llama y responde como un 429 propio (`presupuesto_argos`). Si SmartOLT responde
 * 429, la cuenta queda frenada los `retry_after` segundos que pide (`freno_smartolt`): ninguna copia
 * de la API ni del worker llama mientras tanto (regla 14). Si Redis no responde, se llama igual (se
 * deja el error en el log): el límite de SmartOLT sigue protegiendo.
 */

/** El id externo de la ONU que pone Argos: solo alfanumérico (lo exige SmartOLT). */
export function idExternoOnu(servicioId: number): string {
    return `argos${servicioId}`
}

/** Autorizar en línea tarda «decenas de segundos» según la documentación. */
export const TIMEOUT_AUTORIZAR_MS = Number(process.env.SMARTOLT_TIMEOUT_AUTORIZAR_MS ?? 120_000)
export const TIMEOUT_LECTURA_MS = Number(process.env.SMARTOLT_TIMEOUT_MS ?? 15_000)

interface RespuestaSmartOlt {
    status?: boolean
    response?: unknown
    error?: string
    error_code?: string
    [k: string]: unknown
}

export class ErrorSmartOlt extends Error {
    constructor(
        message: string,
        /** `error_code` de SmartOLT si vino */
        readonly codigo: string | null,
        readonly status: number | null,
        /** segundos que pide esperar SmartOLT en un 429 (`retry_after` o `Retry-After`) */
        readonly retryAfter: number | null = null,
    ) {
        super(message)
    }
}

/** Llamadas por hora y cuenta que Argos se permite (por debajo de las 1,000 de SmartOLT). */
export function presupuestoHora(): number {
    const n = Number(process.env.SMARTOLT_PRESUPUESTO_HORA ?? 900)
    return Number.isFinite(n) && n > 0 ? n : 900
}

function claveCuenta(config: ConfigSmartOlt): string {
    return createHash('sha256').update(config.url.toLowerCase()).digest('hex').slice(0, 20)
}

/** Cuenta la llamada en el presupuesto de la cuenta o lanza un 429 propio sin llamar. */
async function presupuesto(config: ConfigSmartOlt): Promise<void> {
    const cuenta = claveCuenta(config)
    let freno: number | null = null
    let r: { cuenta: number; reiniciaEnS: number } | null = null
    try {
        const pttl = await redis().pttl(claveLimite('smartolt', cuenta, 'freno'))
        freno = pttl > 0 ? Math.ceil(pttl / 1000) : null
        if (freno === null) r = await contarEnVentana(claveLimite('smartolt', cuenta, 'hora'), 3600)
    } catch (error) {
        logger.warn({ err: error }, 'smartolt: no se pudo contar el presupuesto en Redis; se llama igual')
        return
    }
    if (freno !== null) {
        throw new ErrorSmartOlt(
            'SmartOLT pidió esperar antes de volver a llamar a esta cuenta',
            'freno_smartolt',
            429,
            freno,
        )
    }
    const tope = presupuestoHora()
    if (r && r.cuenta > tope) {
        throw new ErrorSmartOlt(
            `Argos ya usó su presupuesto de ${tope} llamadas por hora a esta cuenta de SmartOLT`,
            'presupuesto_argos',
            429,
            r.reiniciaEnS,
        )
    }
}

/** Borra presupuestos y frenos de todas las cuentas (pruebas y soporte: «volver a intentar ya»). */
export async function limpiarPresupuestos(): Promise<void> {
    const claves = await redis().keys(claveLimite('smartolt', '*'))
    if (claves.length > 0) await redis().del(...claves)
}

/** SmartOLT respondió 429: la cuenta queda frenada lo que pidió (sin pasar de una hora). */
async function frenar(config: ConfigSmartOlt, segundos: number | null): Promise<void> {
    const s = Math.min(3600, Math.max(1, segundos ?? 60))
    try {
        await redis().set(claveLimite('smartolt', claveCuenta(config), 'freno'), '1', 'PX', s * 1000)
    } catch (error) {
        logger.warn({ err: error }, 'smartolt: no se pudo guardar el freno en Redis')
    }
}

async function pedir(
    config: ConfigSmartOlt,
    metodo: 'GET' | 'POST',
    ruta: string,
    opciones: {
        form?: Record<string, string>
        servicioId?: number | null
        timeoutMs?: number
        reintentos?: number
    } = {},
): Promise<RespuestaSmartOlt> {
    await presupuesto(config)
    let r: RespuestaEquipos<RespuestaSmartOlt>
    try {
        r = await llamar<RespuestaSmartOlt>({
            sistema: 'smartolt',
            metodo,
            base: config.url,
            ruta,
            cabeceras: {
                'X-Token': config.token,
                ...(opciones.form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
            },
            cuerpo: opciones.form ? new URLSearchParams(opciones.form).toString() : undefined,
            cuerpoAuditado: opciones.form,
            servicioId: opciones.servicioId,
            empresaId: config.empresaId ?? null,
            timeoutMs: opciones.timeoutMs ?? TIMEOUT_LECTURA_MS,
            reintentos: opciones.reintentos,
        })
    } catch (error) {
        if (
            error instanceof ErrorEquipos &&
            error.tipo === 'http' &&
            error.datos &&
            typeof error.datos === 'object'
        ) {
            const d = error.datos as RespuestaSmartOlt
            const espera = Number(d.retry_after)
            const texto =
                d.error ?? (typeof d.response === 'string' && d.response ? d.response : null) ?? null
            const codigo = d.error_code ?? (typeof d.response_code === 'string' ? d.response_code : null)
            // el límite de la cuenta (no el de una ruta o una ONU): se frena toda la cuenta
            if (error.status === 429 && (codigo === 'rate_limit_exceeded' || !d.error_code)) {
                await frenar(config, Number.isFinite(espera) && espera > 0 ? Math.ceil(espera) : null)
            }
            throw new ErrorSmartOlt(
                texto ? `SmartOLT: ${texto}` : error.message,
                d.error_code ?? (typeof d.response_code === 'string' ? d.response_code : null),
                error.status,
                Number.isFinite(espera) && espera > 0 ? Math.ceil(espera) : null,
            )
        }
        throw error
    }
    if (r.datos && typeof r.datos === 'object' && r.datos.status === false) {
        throw new ErrorSmartOlt(
            `SmartOLT: ${r.datos.error ?? 'respuesta con status false'}`,
            r.datos.error_code ?? null,
            r.status,
        )
    }
    return r.datos ?? {}
}

export interface OltSmartOlt {
    id: string
    name: string
    /** `olt_hardware_version` */
    hardware: string | null
    ip: string | null
    /** la suscripción de esa OLT en SmartOLT está vencida (pedido 5 del asistente) */
    subscription_expired: boolean
}

/** Las OLT de la cuenta (prueba y sincronización a la vez; nunca como latido). */
export async function listarOlts(config: ConfigSmartOlt): Promise<OltSmartOlt[]> {
    const d = await pedir(config, 'GET', '/api/system/get_olts', { reintentos: 0 })
    const lista = Array.isArray(d.response) ? (d.response as Array<Record<string, unknown>>) : []
    const texto = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : null)
    return lista.map((o) => ({
        id: String(o.id),
        name: String(o.name ?? ''),
        hardware: texto(o.olt_hardware_version),
        ip: texto(o.ip),
        subscription_expired: o.subscription_expired === true || o.subscription_expired === 1,
    }))
}

// ── Lectura de la configuración («Traer configuración de SmartOLT») ──────────────────────────
//
// Rutas de la especificación oficial: `GET /api/system/get_olt_pon_ports_details/{olt_id}`,
// `GET /api/olt/get_vlans/{olt_id}`, `GET /api/system/get_zones`, `GET /api/system/get_speed_profiles`
// y `GET /api/onu/get_authorization_presets?olt_id=`. Solo a pedido (nunca en sondeo) y sin reintentos
// automáticos: cada llamada cuenta para las 1,000 por hora de la cuenta.

const listaDe = (v: unknown) => (Array.isArray(v) ? (v as Array<Record<string, unknown>>) : [])
const textoONulo = (v: unknown) =>
    typeof v === 'string' && v.trim() !== '' ? v.trim() : typeof v === 'number' ? String(v) : null

export interface PuertoPonSmartOlt {
    board: string
    port: string
    pon_type: string | null
    descripcion: string | null
    admin_status: string | null
    onus: number
}

export async function puertosPon(config: ConfigSmartOlt, oltId: string): Promise<PuertoPonSmartOlt[]> {
    const d = await pedir(
        config,
        'GET',
        `/api/system/get_olt_pon_ports_details/${encodeURIComponent(oltId)}`,
        { reintentos: 0 },
    )
    return listaDe(d.response).map((p) => ({
        board: String(p.board ?? ''),
        port: String(p.pon_port ?? p.port ?? ''),
        pon_type: textoONulo(p.pon_type),
        descripcion: textoONulo(p.description),
        admin_status: textoONulo(p.admin_status),
        onus: Number.isFinite(Number(p.onus_count)) ? Number(p.onus_count) : 0,
    }))
}

export interface VlanSmartOlt {
    id: string
    vlan: number
    descripcion: string | null
    /** `internet`, `iptv`, `mgmt`… */
    scope: string | null
}

export async function vlansOlt(config: ConfigSmartOlt, oltId: string): Promise<VlanSmartOlt[]> {
    const d = await pedir(config, 'GET', `/api/olt/get_vlans/${encodeURIComponent(oltId)}`, {
        reintentos: 0,
    })
    return listaDe(d.response)
        .map((v) => ({
            id: String(v.id ?? v.vlan ?? ''),
            vlan: Number(v.vlan),
            descripcion: textoONulo(v.description),
            scope: textoONulo(v.scope),
        }))
        .filter((v) => Number.isInteger(v.vlan) && v.vlan >= 1 && v.vlan <= 4094)
}

export interface ZonaSmartOlt {
    id: string
    nombre: string
}

export async function zonas(config: ConfigSmartOlt): Promise<ZonaSmartOlt[]> {
    const d = await pedir(config, 'GET', '/api/system/get_zones', { reintentos: 0 })
    return listaDe(d.response).map((z) => ({ id: String(z.id), nombre: String(z.name ?? '').trim() }))
}

export interface PerfilVelocidadSmartOlt {
    id: string
    nombre: string
    kbps: number
    direccion: 'download' | 'upload'
    /** `internet` o `iptv` */
    tipo: string | null
}

/**
 * Velocidad de un perfil de SmartOLT en kbps. Acepta el número solo (kbps, como lo documenta
 * SmartOLT: `"10240"`) y también texto con unidad (`"100M"`, `"1 Gbps"`, `"512K"`), para que un perfil
 * con otro formato no desaparezca en silencio de la lista.
 */
export function kbpsDeVelocidad(valor: unknown): number {
    if (typeof valor === 'number') return valor
    const m = /^\s*(\d+(?:[.,]\d+)?)\s*([kmg])?(?:bps|b\/s|bit\/s)?\s*$/i.exec(String(valor ?? ''))
    if (!m) return Number.NaN
    const n = Number((m[1] ?? '').replace(',', '.'))
    const factor = { k: 1, m: 1000, g: 1_000_000 }[(m[2] ?? '').toLowerCase() as 'k' | 'm' | 'g'] ?? 1
    return Math.round(n * factor)
}

export async function perfilesVelocidad(config: ConfigSmartOlt): Promise<PerfilVelocidadSmartOlt[]> {
    const d = await pedir(config, 'GET', '/api/system/get_speed_profiles', { reintentos: 0 })
    return listaDe(d.response)
        .map((p) => ({
            id: String(p.id),
            nombre: String(p.name ?? ''),
            kbps: kbpsDeVelocidad(p.speed),
            direccion: (/up/i.test(String(p.direction ?? '')) ? 'upload' : 'download') as
                'download' | 'upload',
            tipo: textoONulo(p.type),
        }))
        .filter((p) => Number.isFinite(p.kbps) && p.kbps > 0)
}

export interface PresetSmartOlt {
    id: number
    nombre: string
    por_defecto: boolean
    pon_type: 'gpon' | 'epon'
    vlan: number | null
    zona: string | null
    /** nombres de los perfiles de velocidad (SmartOLT da nombres, no ids) */
    bajada: string | null
    subida: string | null
}

/**
 * Perfiles de autorización (presets) de una OLT. SmartOLT los filtra por las restricciones de zona y
 * VLAN del token. `null` si la cuenta no tiene presets habilitados (`authorization_presets_not_enabled`).
 */
export async function presetsAutorizacion(
    config: ConfigSmartOlt,
    oltId: string,
): Promise<PresetSmartOlt[] | null> {
    let d: RespuestaSmartOlt
    try {
        d = await pedir(
            config,
            'GET',
            `/api/onu/get_authorization_presets?olt_id=${encodeURIComponent(oltId)}`,
            { reintentos: 0 },
        )
    } catch (error) {
        if (error instanceof ErrorSmartOlt && error.codigo === 'authorization_presets_not_enabled') {
            return null
        }
        throw error
    }
    const r = d.response && typeof d.response === 'object' ? (d.response as Record<string, unknown>) : {}
    return listaDe(r.authorization_presets).map((p) => {
        const criterio = (p.criteria ?? {}) as Record<string, unknown>
        const aplica = (p.applies ?? {}) as Record<string, unknown>
        const vlan = Number(aplica.vlan)
        return {
            id: Number(p.id),
            nombre: String(p.name ?? ''),
            por_defecto: p.is_default === true,
            pon_type: criterio.pon_type === 'epon' ? 'epon' : 'gpon',
            vlan: Number.isInteger(vlan) ? vlan : null,
            zona: textoONulo(aplica.zone_name),
            bajada: textoONulo(aplica.download_speed_name),
            subida: textoONulo(aplica.upload_speed_name),
        }
    })
}

export interface OnuSinConfigurar {
    olt_id: string
    pon_type: 'gpon' | 'epon'
    board: string
    port: string
    sn: string
    onu_type_name: string | null
}

/** La ONU de esa serie en la lista de no configuradas (la búsqueda de SmartOLT es «contiene»). */
export async function buscarSinConfigurar(
    config: ConfigSmartOlt,
    serie: string,
    servicioId: number,
): Promise<OnuSinConfigurar | null> {
    const d = await pedir(config, 'GET', `/api/onu/unconfigured_onus?sn=${encodeURIComponent(serie)}`, {
        servicioId,
    })
    const lista = Array.isArray(d.response) ? (d.response as Array<Record<string, unknown>>) : []
    const fila = lista.find((o) => String(o.sn ?? '').toUpperCase() === serie.toUpperCase())
    if (!fila) return null
    return {
        olt_id: String(fila.olt_id),
        pon_type: fila.pon_type === 'epon' ? 'epon' : 'gpon',
        board: String(fila.board),
        port: String(fila.port),
        sn: String(fila.sn),
        onu_type_name: typeof fila.onu_type_name === 'string' ? fila.onu_type_name : null,
    }
}

export interface DetalleOnu {
    unique_external_id: string | null
    sn: string
    olt_id: string | null
    onu_type_name: string | null
    tr069: string | null
    /** nombre del perfil TR-069 de la ONU (`tr069_profile`) */
    tr069_profile: string | null
    /** se llena cuando la ONU ya se conectó al TR-069 de SmartOLT (`tr069_device_id`) */
    tr069_device_id: string | null
    wifi_ssid: string | null
    status: string | null
    last_status_change: string | null
    /** `Critical`, `Warning`, `Very good` (lo guardado por SmartOLT, sin ir a la OLT) */
    signal: string | null
    wan_mode: string | null
    mgmt_ip_mode: string | null
    administrative_status: string | null
    /** la última resincronización de configuración falló (`is_failed_resync_config`) */
    resync_fallido: boolean
    /** lo que recibe la ONU (`signal_1490`, dBm), lo guardado por SmartOLT */
    senal_1490_dbm: number | null
    /** lo que la OLT recibe de la ONU (`signal_1310`, dBm), lo guardado por SmartOLT */
    senal_1310_dbm: number | null
}

function detalleDe(o: Record<string, unknown>): DetalleOnu {
    const wifi = Array.isArray(o.wifi_ports) ? (o.wifi_ports as Array<Record<string, unknown>>) : []
    const ssid = wifi.map((w) => w.ssid ?? w.reported_ssid).find((s) => typeof s === 'string' && s)
    return {
        unique_external_id:
            typeof o.unique_external_id === 'string' && o.unique_external_id ? o.unique_external_id : null,
        sn: String(o.sn ?? ''),
        olt_id: o.olt_id === undefined || o.olt_id === null ? null : String(o.olt_id),
        onu_type_name: typeof o.onu_type_name === 'string' ? o.onu_type_name : null,
        tr069: typeof o.tr069 === 'string' ? o.tr069 : null,
        tr069_profile: textoONulo(o.tr069_profile),
        tr069_device_id: textoONulo(o.tr069_device_id),
        wifi_ssid: typeof ssid === 'string' ? ssid : null,
        status: typeof o.status === 'string' ? o.status : null,
        last_status_change: typeof o.last_status_change === 'string' ? o.last_status_change : null,
        signal: textoONulo(o.signal),
        wan_mode: textoONulo(o.wan_mode),
        mgmt_ip_mode: textoONulo(o.mgmt_ip_mode),
        administrative_status: textoONulo(o.administrative_status),
        resync_fallido: o.is_failed_resync_config === 1 || o.is_failed_resync_config === true,
        senal_1490_dbm: dbm(o.signal_1490),
        senal_1310_dbm: dbm(o.signal_1310),
    }
}

/** ONUs ya autorizadas con esa serie (vacío si ninguna). */
export async function detallesPorSerie(
    config: ConfigSmartOlt,
    serie: string,
    servicioId: number,
): Promise<DetalleOnu[]> {
    const d = await pedir(config, 'GET', `/api/onu/get_onus_details_by_sn/${encodeURIComponent(serie)}`, {
        servicioId,
    })
    const lista = Array.isArray(d.onus) ? (d.onus as Array<Record<string, unknown>>) : []
    return lista.map(detalleDe)
}

export async function detalles(
    config: ConfigSmartOlt,
    externo: string,
    servicioId: number,
): Promise<DetalleOnu | null> {
    const d = await pedir(config, 'GET', `/api/onu/get_onu_details/${encodeURIComponent(externo)}`, {
        servicioId,
    })
    return d.onu_details && typeof d.onu_details === 'object'
        ? detalleDe(d.onu_details as Record<string, unknown>)
        : null
}

export interface EntradaAutorizar {
    olt_id: string
    pon_type: 'gpon' | 'epon'
    sn: string
    board: string
    port: string
    authorization_preset_id: number
    onu_external_id: string
    onu_type?: string | null
}

/**
 * Autoriza en línea (con `board` y `port`) usando el perfil de autorización. Solo se mandan los
 * campos que el perfil nunca fija (SmartOLT responde 400 `authorization_preset_conflicting_parameter`
 * si se repite uno del perfil); `onu_type` solo cuando SmartOLT lo pide (`specify_onu_type`).
 * Sin reintentos automáticos: una repetición podría chocar con la autorización en curso.
 */
export async function autorizar(
    config: ConfigSmartOlt,
    e: EntradaAutorizar,
    servicioId: number,
): Promise<void> {
    const form: Record<string, string> = {
        olt_id: e.olt_id,
        pon_type: e.pon_type,
        sn: e.sn,
        authorization_preset_id: String(e.authorization_preset_id),
        board: e.board,
        port: e.port,
        onu_external_id: e.onu_external_id,
    }
    if (e.onu_type) form.onu_type = e.onu_type
    await pedir(config, 'POST', '/api/onu/authorize_onu', {
        form,
        servicioId,
        timeoutMs: TIMEOUT_AUTORIZAR_MS,
        reintentos: 0,
    })
}

/** `Online`, `Power fail`, `LOS` u `Offline`, con su último cambio. */
export async function estado(
    config: ConfigSmartOlt,
    externo: string,
    servicioId: number,
): Promise<{ estado: string | null; ultimo_cambio: string | null }> {
    const d = await pedir(config, 'GET', `/api/onu/get_onu_status/${encodeURIComponent(externo)}`, {
        servicioId,
        reintentos: 1,
    })
    return {
        estado: typeof d.onu_status === 'string' ? d.onu_status : null,
        ultimo_cambio: typeof d.last_status_change === 'string' ? d.last_status_change : null,
    }
}

/** `-19.80 dBm` → -19.8 */
function dbm(valor: unknown): number | null {
    if (typeof valor !== 'string') return null
    const m = /(-?\d+(?:\.\d+)?)/.exec(valor)
    return m ? Number(m[1]) : null
}

/**
 * Señal de la ONU. SmartOLT da `onu_signal_1490` (lo que recibe la ONU: rx) y `onu_signal_1310`
 * (lo que la OLT recibe de la ONU). El contrato pide `{ rx_dbm, tx_dbm }`: rx = 1490; `tx_dbm` sale
 * de 1310 (pendiente confirmar con el PM si prefiere la potencia de transmisión de la ONU, que la
 * API solo da en el texto de `get_onu_full_status_info`).
 */
export async function senal(
    config: ConfigSmartOlt,
    externo: string,
    servicioId: number,
): Promise<{ rx_dbm: number | null; tx_dbm: number | null } | null> {
    const d = await pedir(config, 'GET', `/api/onu/get_onu_signal/${encodeURIComponent(externo)}`, {
        servicioId,
        reintentos: 1,
    })
    const rx = dbm(d.onu_signal_1490)
    const tx = dbm(d.onu_signal_1310)
    return rx === null && tx === null ? null : { rx_dbm: rx, tx_dbm: tx }
}

/** `2025-12-30 12:00:00` (sin zona; SmartOLT no la documenta) → ISO UTC, o null. */
export function instanteSmartOlt(valor: string | null): string | null {
    if (!valor || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(valor)) return null
    const d = new Date(`${valor.replace(' ', 'T')}Z`)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

// ── TR-069 integrado de SmartOLT (decisión del PM, 3 dic 2026; contrato §10) ─────────────────────
//
// Sección «TR-069: change settings inside the ONU» de la especificación: con un perfil TR-069 **de
// SmartOLT** (integrado) en la ONU, la API lee y cambia el Wi-Fi, lista los equipos conectados y pone
// el WAN o la clave web. Firmware, port forwarding, DHCP de la LAN, firewall, prueba de velocidad y el
// reinicio o la restauración **por TR-069** solo están en la web de SmartOLT (no en la API).

/** Estado TR-069 de una ONU según SmartOLT. `no_integrado` solo se sabe por un 409 de una llamada TR-069. */
export type EstadoTr069 = 'activo' | 'sin_conexion' | 'apagado' | 'no_integrado'

/**
 * De `get_onu_details`: `tr069 = Enabled` y `tr069_device_id` lleno → `activo`; `Enabled` sin device
 * (la ONU aún no se conectó al ACS de SmartOLT) → `sin_conexion`; si no, `apagado`. Los detalles no
 * dicen si el perfil es integrado o de un ACS externo: eso lo dice el 409 `tr069_not_enabled_integrated`.
 */
export function estadoTr069(d: DetalleOnu): EstadoTr069 {
    if ((d.tr069 ?? '').toLowerCase() !== 'enabled') return 'apagado'
    return d.tr069_device_id ? 'activo' : 'sin_conexion'
}

/** Códigos de SmartOLT de las llamadas TR-069 que dicen que la ONU no usa el TR-069 integrado. */
export const CODIGOS_NO_INTEGRADO = ['tr069_not_enabled_integrated', 'tr069_not_enabled_on_onu']

export interface RedWifi {
    puerto: string
    banda: '2.4' | '5'
    principal: boolean
    habilitada: boolean
    ssid: string | null
    ssid_origen: 'smartolt' | 'onu' | null
    ssid_reportado: string | null
    /** hora de la cuenta de SmartOLT, sin zona (como la da SmartOLT) */
    ssid_reportado_en: string | null
    canal: number | null
    ancho_canal: string | null
    seguridad: string | null
}

export interface AjustesWifi {
    /** `live`: leído de la ONU en esta llamada; `cached`: lo que SmartOLT guardó (lo lee cada hora) */
    lectura: 'live' | 'cached'
    /** hora de la cuenta de SmartOLT, sin zona */
    leido_en: string | null
    /** un cambio hecho por SmartOLT aún no llega a la ONU (null: no se pudo saber) */
    pendiente: boolean | null
    /** por qué no se leyó en vivo (límite, ONU apagada, sin respuesta, cambio pendiente) */
    aviso: string | null
    redes: RedWifi[]
}

const numeroONulo = (v: unknown) => {
    const n = Number(v)
    return v === null || v === undefined || v === '' || !Number.isFinite(n) ? null : n
}

/**
 * `GET /api/onu/get_wifi_settings/{id}` (nunca trae la clave). Sin `vivo` responde lo guardado en
 * SmartOLT (no toca la ONU); con `vivo` pide `live=1`: una por ONU cada 60 s y 60 por minuto en la
 * cuenta (si no, SmartOLT responde lo guardado con `warning`). Sin reintentos.
 */
export async function ajustesWifi(
    config: ConfigSmartOlt,
    externo: string,
    servicioId: number,
    vivo = false,
): Promise<AjustesWifi> {
    const d = await pedir(
        config,
        'GET',
        `/api/onu/get_wifi_settings/${encodeURIComponent(externo)}${vivo ? '?live=1' : ''}`,
        { servicioId, reintentos: 0, timeoutMs: vivo ? 30_000 : TIMEOUT_LECTURA_MS },
    )
    const redes = listaDe(d.wifi_settings).map((w) => {
        const banda = String(w.band ?? '').startsWith('5') ? '5' : '2.4'
        const origen = w.ssid_source === 'smartolt' || w.ssid_source === 'onu' ? w.ssid_source : null
        return {
            puerto: String(w.port ?? ''),
            banda,
            principal: w.primary === true,
            habilitada: w.status === 'enabled',
            ssid: textoONulo(w.ssid),
            ssid_origen: origen,
            ssid_reportado: textoONulo(w.reported_ssid),
            ssid_reportado_en: textoONulo(w.ssid_reported_at),
            canal: numeroONulo(w.channel),
            ancho_canal: textoONulo(w.channel_width),
            seguridad: textoONulo(w.authentication_mode),
        } satisfies RedWifi
    })
    return {
        lectura: d.source === 'live' ? 'live' : 'cached',
        leido_en: textoONulo(d.read_at),
        pendiente: typeof d.pending === 'boolean' ? d.pending : null,
        aviso: textoONulo(d.warning),
        redes,
    }
}

export interface ResultadoCambioWifi {
    /** puertos que cambiaron (`wifi_0/1, wifi_0/5`); vacío si ya tenían esos valores */
    puertos: string[]
    sin_cambios: boolean
    aviso: string | null
}

/**
 * `POST /api/onu/set_wifi_settings/{id}`: cambia el SSID, la clave o los dos del SSID **principal**
 * de una banda. SmartOLT exige TR-069 integrado, la ONU ligada a su ACS y en línea; 5 cambios por ONU
 * y hora (429 `wifi_settings_onu_limit`). Un 200 no confirma que la ONU lo aplicó (lo aplica en
 * segundos). Sin reintentos: lo decide quien llama según el `error_code`.
 */
export async function cambiarWifi(
    config: ConfigSmartOlt,
    externo: string,
    cambio: { banda: '2.4' | '5'; ssid?: string | null; clave?: string | null },
    servicioId: number,
): Promise<ResultadoCambioWifi> {
    const form: Record<string, string> = { band: cambio.banda }
    if (cambio.ssid) form.ssid = cambio.ssid
    if (cambio.clave) form.password = cambio.clave
    const d = await pedir(config, 'POST', `/api/onu/set_wifi_settings/${encodeURIComponent(externo)}`, {
        form,
        servicioId,
        reintentos: 0,
        timeoutMs: 30_000,
    })
    const texto = typeof d.response === 'string' ? d.response : ''
    const m = /changed on (.+?) for ONU/i.exec(texto)
    return {
        puertos: m ? m[1]!.split(',').map((p) => p.trim()) : [],
        sin_cambios: /already match/i.test(texto),
        aviso: textoONulo(d.warning),
    }
}

/**
 * SSID de 1 a 32 (letras sin tilde, dígitos, espacio y los símbolos que acepta SmartOLT; sin `&`) y
 * clave de 8 a 32 ASCII imprimible: las reglas de `set_wifi_settings`, más estrictas que las de Argos.
 */
export function wifiValidoSmartOlt(wifi: { ssid?: string | null; clave?: string | null }): {
    ssid: boolean
    clave: boolean
} {
    const ssidOk =
        !wifi.ssid ||
        (/^[A-Za-z0-9 `~!@#$%^*()_+={}\[\];:'"\\,<.>/?|-]{1,32}$/.test(wifi.ssid) && wifi.ssid.trim() !== '')
    const claveOk = !wifi.clave || /^[\x20-\x7e]{8,32}$/.test(wifi.clave)
    return { ssid: ssidOk, clave: claveOk }
}

export interface HostLan {
    nombre: string | null
    ip: string | null
    mac: string | null
    activo: boolean | null
    interfaz: string | null
    origen_direccion: string | null
    /** señal Wi-Fi del equipo en dBm; null por cable o si la ONU no la da */
    senal_wifi_dbm: number | null
}

/**
 * `GET /api/onu/get_onu_router_hosts/{id}`: los equipos que ve el router de la ONU, leídos en vivo por
 * TR-069. Solo para diagnóstico de una ONU (SmartOLT pide no usarlo en sondeos ni al abrir pantallas);
 * una llamada a la vez en la cuenta (429 `already_a_request_in_progress`). Sin reintentos.
 */
export async function hostsRouter(
    config: ConfigSmartOlt,
    externo: string,
    servicioId: number,
): Promise<HostLan[]> {
    const d = await pedir(config, 'GET', `/api/onu/get_onu_router_hosts/${encodeURIComponent(externo)}`, {
        servicioId,
        reintentos: 0,
        timeoutMs: 45_000,
    })
    const r = d.response && typeof d.response === 'object' ? (d.response as Record<string, unknown>) : {}
    const lista = r.hostlist && typeof r.hostlist === 'object' ? Object.values(r.hostlist) : []
    return (lista as Array<Record<string, unknown>>).map((h) => ({
        nombre: textoONulo(h.HostName),
        ip: textoONulo(h.IPAddress),
        mac: textoONulo(h.MACAddress),
        activo:
            h.Active === undefined || h.Active === null
                ? null
                : h.Active === true ||
                  h.Active === 1 ||
                  String(h.Active).toLowerCase() === 'true' ||
                  h.Active === '1',
        interfaz: textoONulo(h.Layer2Interface ?? h.InterfaceType),
        origen_direccion: textoONulo(h.AddressSource),
        senal_wifi_dbm: numeroONulo(h.wifi_signal_dbm),
    }))
}

export interface HistorialEstado {
    porcentaje_en_linea: number | null
    interrupciones: number
    segundos: Record<string, number>
    periodos: Array<{
        estado: string
        desde: string | null
        hasta: string | null
        segundos: number
        causa: string | null
    }>
}

/**
 * `GET /api/onu/get_onu_status_history/{id}` de las últimas 24 h: sale de la base de SmartOLT, no
 * manda comandos a la OLT. Cuánto estuvo en línea, LOS, sin energía o apagada, y cuántas caídas.
 */
export async function historialEstado(
    config: ConfigSmartOlt,
    externo: string,
    servicioId: number,
): Promise<HistorialEstado> {
    const d = await pedir(config, 'GET', `/api/onu/get_onu_status_history/${encodeURIComponent(externo)}`, {
        servicioId,
        reintentos: 0,
    })
    const resumen = (d.summary && typeof d.summary === 'object' ? d.summary : {}) as Record<string, unknown>
    const seg = (resumen.seconds && typeof resumen.seconds === 'object' ? resumen.seconds : {}) as Record<
        string,
        unknown
    >
    return {
        porcentaje_en_linea: numeroONulo(resumen.online_percent),
        interrupciones: numeroONulo(resumen.interruptions) ?? 0,
        segundos: Object.fromEntries(Object.entries(seg).map(([k, v]) => [k, numeroONulo(v) ?? 0])),
        periodos: listaDe(d.periods).map((p) => ({
            estado: String(p.status ?? ''),
            desde: textoONulo(p.from),
            hasta: textoONulo(p.to),
            segundos: numeroONulo(p.seconds) ?? 0,
            causa: textoONulo(p.cause),
        })),
    }
}

/** Acción sobre la ONU por la OLT: `encolada` si SmartOLT la puso detrás de otras (`queued`). */
export interface ResultadoAccionOnu {
    encolada: boolean
    mensaje: string | null
}

async function accionOnu(
    config: ConfigSmartOlt,
    ruta: string,
    externo: string,
    servicioId: number,
): Promise<ResultadoAccionOnu> {
    const d = await pedir(config, 'POST', `${ruta}/${encodeURIComponent(externo)}`, {
        form: {},
        servicioId,
        reintentos: 0,
        timeoutMs: 60_000,
    })
    return { encolada: d.queued === true, mensaje: typeof d.response === 'string' ? d.response : null }
}

/** `POST /api/onu/reboot/{id}` (por la OLT; no necesita TR-069). */
export function reiniciar(config: ConfigSmartOlt, externo: string, servicioId: number) {
    return accionOnu(config, '/api/onu/reboot', externo, servicioId)
}

/** `POST /api/onu/restore_factory_defaults/{id}` (por la OLT). La ONU pierde lo configurado en ella. */
export function restaurarFabrica(config: ConfigSmartOlt, externo: string, servicioId: number) {
    return accionOnu(config, '/api/onu/restore_factory_defaults', externo, servicioId)
}

/** `POST /api/onu/resync_config/{id}`: vuelve a aplicar la configuración de SmartOLT en la ONU (por la OLT). */
export function resincronizar(config: ConfigSmartOlt, externo: string, servicioId: number) {
    return accionOnu(config, '/api/onu/resync_config', externo, servicioId)
}

/**
 * `POST /api/onu/enable_tr069/{id}` con el perfil TR-069 de la cuenta (nombre en SmartOLT) y, si se
 * da, la interfaz (`wan`, `mgmt`, `dhcp`). Si la ONU ya tiene ese perfil, SmartOLT solo cambia la
 * interfaz. Puede quedar en cola (`queued`). Sin reintentos.
 */
export async function activarTr069(
    config: ConfigSmartOlt,
    externo: string,
    perfil: string,
    interfaz: 'wan' | 'mgmt' | 'dhcp' | null,
    servicioId: number,
): Promise<ResultadoAccionOnu> {
    const form: Record<string, string> = { tr069_profile: perfil }
    if (interfaz) form.tr069_interface = interfaz
    const d = await pedir(config, 'POST', `/api/onu/enable_tr069/${encodeURIComponent(externo)}`, {
        form,
        servicioId,
        reintentos: 0,
        timeoutMs: 60_000,
    })
    return { encolada: d.queued === true, mensaje: typeof d.response === 'string' ? d.response : null }
}

/** Usuario y clave PPPoE que acepta SmartOLT: solo letras y dígitos, hasta 64. */
export function pppoeValidoSmartOlt(usuario: string, clave: string): boolean {
    return /^[A-Za-z0-9]{1,64}$/.test(usuario) && /^[A-Za-z0-9]{1,64}$/.test(clave)
}

/**
 * `POST /api/onu/set_onu_wan_mode_pppoe/{id}` con `configuration_method=TR069`: la ONU recibe el WAN
 * PPPoE por el TR-069 de SmartOLT (pide el perfil TR-069 de SmartOLT e IP de gestión u opción 43:
 * `tr069_mgmt_ip_required`). La clave va como `***` en `audit.red`. Sin reintentos.
 */
export async function pppoePorTr069(
    config: ConfigSmartOlt,
    externo: string,
    usuario: string,
    clave: string,
    servicioId: number,
): Promise<ResultadoAccionOnu> {
    const d = await pedir(config, 'POST', `/api/onu/set_onu_wan_mode_pppoe/${encodeURIComponent(externo)}`, {
        form: { username: usuario, password: clave, configuration_method: 'TR069' },
        servicioId,
        reintentos: 0,
        timeoutMs: 60_000,
    })
    return { encolada: d.queued === true, mensaje: typeof d.response === 'string' ? d.response : null }
}

/** Reglas de SmartOLT para el usuario (5 a 16) y la clave (8 a 16) web: solo letras y dígitos. */
export function claveWebValida(usuario: string | null | undefined, clave: string | null | undefined) {
    return {
        usuario: !usuario || /^[A-Za-z0-9]{5,16}$/.test(usuario),
        clave: !clave || /^[A-Za-z0-9]{8,16}$/.test(clave),
    }
}

/**
 * `POST /api/onu/change_web_user_pass/{id}` (`web_user`, `web_pass`): usuario y clave de la página web
 * de la ONU. Pide el TR-069 de SmartOLT (`tr069_not_enabled_on_onu`). `web_pass` va como `***` en
 * `audit.red`. Sin reintentos.
 */
export async function cambiarClaveWeb(
    config: ConfigSmartOlt,
    externo: string,
    datos: { usuario?: string | null; clave?: string | null },
    servicioId: number,
): Promise<void> {
    const form: Record<string, string> = {}
    if (datos.usuario) form.web_user = datos.usuario
    if (datos.clave) form.web_pass = datos.clave
    await pedir(config, 'POST', `/api/onu/change_web_user_pass/${encodeURIComponent(externo)}`, {
        form,
        servicioId,
        reintentos: 0,
        timeoutMs: 30_000,
    })
}

/** Enlace a la ONU en la web de la cuenta (`/onu/details/<id externo>`); nunca lleva el token. */
export function enlaceOnu(config: { url: string }, externo: string): string {
    return `${config.url}/onu/details/${encodeURIComponent(externo)}`
}

// ── Tipos de ONU (`GET /api/system/get_onu_types`; PM, 3 dic 2026) ──────────────────────────────

export interface TipoOnuSmartOlt {
    id: string
    nombre: string
    pon_type: string | null
    /** `Bridging` o `Bridging/Routing` */
    capacidad: string | null
    puertos_ethernet: number
    /** número de SSID (`wifi_ports`) */
    ssids_wifi: number
    puertos_voip: number
    catv: boolean
    /** admite perfiles propios (`allow_custom_profiles`) */
    perfiles_propios: boolean
    /** `1` una banda, `2` doble banda, null sin distribución puesta */
    wifi_radios: number | null
}

/**
 * Catálogo de tipos de ONU de la cuenta. La especificación da `id`, `name`, `pon_type`, `capability`,
 * `ethernet_ports`, `wifi_ports`, `voip_ports`, `catv` (`"0"`/`"1"`), `allow_custom_profiles` y la
 * distribución de bandas (`wifi_radios`…). **No** dice si un tipo es «genérico» ni si admite TR-069
 * (sin confirmar): Argos lo deduce (`tipos_onu.ts`). Una llamada, sin reintentos.
 */
export async function tiposOnu(config: ConfigSmartOlt): Promise<TipoOnuSmartOlt[]> {
    const d = await pedir(config, 'GET', '/api/system/get_onu_types', { reintentos: 0 })
    const entero = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
    const si = (v: unknown) => v === true || v === 1 || v === '1'
    return listaDe(d.response)
        .filter((t) => t.id !== undefined && t.name)
        .map((t) => ({
            id: String(t.id),
            nombre: String(t.name).trim(),
            pon_type: textoONulo(t.pon_type),
            capacidad: textoONulo(t.capability),
            puertos_ethernet: entero(t.ethernet_ports),
            ssids_wifi: entero(t.wifi_ports),
            puertos_voip: entero(t.voip_ports),
            catv: si(t.catv),
            perfiles_propios: si(t.allow_custom_profiles),
            wifi_radios: numeroONulo(t.wifi_radios),
        }))
}

// ── Niveles ópticos de la ONU (PM, 4 dic 2026: «el tx, rx, niveles de catv?») ─────────────────

/** `-23.37` / `-23.37 dBm` / `-` → número o null. */
function numeroDe(texto: string | undefined): number | null {
    if (!texto) return null
    const m = /(-?\d+(?:\.\d+)?)/.exec(texto)
    return m ? Number(m[1]) : null
}

export interface NivelesFullStatus {
    /** `Rx optical power(dBm)`: lo que recibe la ONU */
    rx_onu_dbm: number | null
    /** `Tx optical power(dBm)`: lo que transmite la ONU */
    tx_dbm: number | null
    /** `Temperature(C)` de la ONU */
    temperatura_c: number | null
    /** `OLT Rx ONT optical power(dBm)`: lo que la OLT recibe de la ONU */
    rx_olt_dbm: number | null
    /** `CATV Rx optical power(dBm)`: potencia **óptica** de CATV que recibe la ONU (no el nivel de RF) */
    catv_rx_dbm: number | null
}

/**
 * Lee los niveles del texto de `get_onu_full_status_info`. La especificación oficial solo trae un
 * ejemplo (OLT Huawei), y `full_status_info` es el texto de la consola de la OLT tal cual: se leen solo
 * las etiquetas de ese ejemplo; con otra marca (otro texto) lo que no se reconozca queda en null, nunca
 * se adivina. Sin voltaje ni nivel de RF de CATV: la especificación no los da para una ONU.
 */
export function nivelesDeFullStatus(texto: string): NivelesFullStatus {
    const valor = (etiqueta: RegExp) => {
        for (const linea of texto.split(/\r?\n/)) {
            const [clave, ...resto] = linea.split(':')
            if (clave && etiqueta.test(clave.trim()) && resto.length > 0) return numeroDe(resto.join(':'))
        }
        return null
    }
    return {
        rx_onu_dbm: valor(/^Rx optical power\(dBm\)$/i),
        tx_dbm: valor(/^Tx optical power\(dBm\)$/i),
        temperatura_c: valor(/^Temperature\(C\)$/i),
        rx_olt_dbm: valor(/^OLT Rx ONT optical power\(dBm\)$/i),
        catv_rx_dbm: valor(/^CATV Rx optical power\(dBm\)$/i),
    }
}

/**
 * `GET /api/onu/get_onu_full_status_info/{id}`: lectura en vivo desde la OLT (~5 s). SmartOLT pide
 * usarla solo para diagnosticar una ONU a pedido, nunca en sondeo. Devuelve los niveles reconocidos
 * (nunca el texto crudo: trae MAC e IP del cliente).
 */
export async function nivelesEnVivo(
    config: ConfigSmartOlt,
    externo: string,
    servicioId: number,
): Promise<NivelesFullStatus> {
    const d = await pedir(config, 'GET', `/api/onu/get_onu_full_status_info/${encodeURIComponent(externo)}`, {
        servicioId,
        reintentos: 0,
        timeoutMs: 30_000,
    })
    const texto = typeof d.full_status_info === 'string' ? d.full_status_info : ''
    return nivelesDeFullStatus(texto)
}

/** ¿El error de SmartOLT dice que la ONU no existe (`No ONU was found…`)? */
export function esOnuInexistente(error: unknown): boolean {
    return (
        error instanceof ErrorSmartOlt &&
        error.status === 400 &&
        (error.codigo === 'specify_valid_field' || /No ONU was found/i.test(error.message))
    )
}

/** `POST /api/onu/delete/{id}`: quita la ONU de SmartOLT (y de la OLT). El cliente se queda sin servicio. */
export async function borrarOnu(config: ConfigSmartOlt, externo: string, servicioId: number) {
    const d = await pedir(config, 'POST', `/api/onu/delete/${encodeURIComponent(externo)}`, {
        servicioId,
        reintentos: 0,
        timeoutMs: TIMEOUT_AUTORIZAR_MS,
    })
    return { mensaje: typeof d.response === 'string' ? d.response : null }
}

/** SmartOLT: «The SN field must contain 12 uppercase alphanumeric characters» (o una MAC en EPON). */
export function serieValidaSmartOlt(serie: string): boolean {
    return /^[A-Z0-9]{12}$/.test(serie) || /^([0-9A-F]{2}[:-]?){5}[0-9A-F]{2}$/.test(serie)
}

/**
 * `POST /api/onu/update_sn/{id}` (`new_sn`): la ONU autorizada pasa a otra serie (o MAC) con la misma
 * configuración. 400 si la serie ya es de otra ONU, tiene otro formato o la OLT no lo procesa.
 */
export async function cambiarSerie(
    config: ConfigSmartOlt,
    externo: string,
    serie: string,
    servicioId: number,
) {
    const d = await pedir(config, 'POST', `/api/onu/update_sn/${encodeURIComponent(externo)}`, {
        form: { new_sn: serie },
        servicioId,
        reintentos: 0,
        timeoutMs: TIMEOUT_AUTORIZAR_MS,
    })
    return { mensaje: typeof d.response === 'string' ? d.response : null }
}

// ── CATV de la ONU (lote T3b, `contratos/tipos-servicio.md` §5) ───────────────────────────────
//
// Especificación oficial (leída el 17 dic 2026): `POST /api/onu/disable_catv/{id}` y `enable_catv`
// (200 «CATV disabled»/«CATV enabled»; con `async=1` o con acciones ya en cola de la ONU, `queued: true`:
// aceptado, no hecho; 409 `onu_busy`; 400 sin ONU, «CATV not supported by ONU-Type» o la OLT no pudo).
// Lotes `bulk_disable_catv` / `bulk_enable_catv` (`onus_external_ids` por coma; hasta 10 000 con
// `async=1`; 400 si ya hay otra llamada al mismo método en curso; `response` = texto por ONU).
// `check_bulk_task_status` (la tarea más reciente por ONU) y `get_onus_catv_statuses`
// (`catv_status`: `Enabled`, `Disabled`, `CATV not supported by ONU-Type`). Nunca se repite el corte de
// la misma ONU varias veces por semana: Argos solo corta al pasar a `suspendido`.

export type AccionCatv = 'cortar' | 'reconectar'

const RUTA_CATV: Record<AccionCatv, string> = { cortar: 'disable_catv', reconectar: 'enable_catv' }

/** Tamaño de cada lote asíncrono (la especificación admite 10 000; Argos manda menos por llamada). */
export const LOTE_CATV = 1000

export interface ResultadoCatvOnu {
    /** `queued: true`: aceptado, aún no hecho (se confirma con `check_bulk_task_status`) */
    encolada: boolean
    mensaje: string | null
}

/** Corta o reconecta el CATV de una ONU en el acto (sin `async`). */
export async function cambiarCatv(
    config: ConfigSmartOlt,
    externo: string,
    accion: AccionCatv,
    servicioId: number,
): Promise<ResultadoCatvOnu> {
    const d = await pedir(config, 'POST', `/api/onu/${RUTA_CATV[accion]}/${encodeURIComponent(externo)}`, {
        form: {},
        servicioId,
        reintentos: 0,
        timeoutMs: 60_000,
    })
    return { encolada: d.queued === true, mensaje: typeof d.response === 'string' ? d.response : null }
}

/** `bulk_*_catv` con `async=1`: el texto que SmartOLT devolvió por cada id externo. */
export async function cambiarCatvLote(
    config: ConfigSmartOlt,
    externos: string[],
    accion: AccionCatv,
): Promise<Map<string, string>> {
    const d = await pedir(config, 'POST', `/api/onu/bulk_${RUTA_CATV[accion]}`, {
        form: { onus_external_ids: externos.join(','), async: '1' },
        reintentos: 0,
        timeoutMs: 60_000,
    })
    const salida = new Map<string, string>()
    const r = d.response
    if (r && typeof r === 'object' && !Array.isArray(r)) {
        for (const [k, v] of Object.entries(r as Record<string, unknown>)) salida.set(k, String(v ?? ''))
    }
    return salida
}

export interface TareaLoteOnu {
    /** `queued`, `in_progress`, `retrying`, `failed`, `succeeded`, `no_task`, `onu_not_found` */
    status: string
    action: string | null
    error_message: string | null
}

/** `check_bulk_task_status`: la tarea más reciente de cada ONU. */
export async function estadoTareasLote(
    config: ConfigSmartOlt,
    externos: string[],
): Promise<Map<string, TareaLoteOnu>> {
    const d = await pedir(config, 'POST', '/api/onu/check_bulk_task_status', {
        form: { onus_external_ids: externos.join(',') },
        reintentos: 1,
    })
    const salida = new Map<string, TareaLoteOnu>()
    const r = d.response
    if (r && typeof r === 'object' && !Array.isArray(r)) {
        for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
            const t = (v ?? {}) as Record<string, unknown>
            salida.set(k, {
                status: String(t.status ?? ''),
                action: typeof t.action === 'string' ? t.action : null,
                error_message: typeof t.error_message === 'string' ? t.error_message : null,
            })
        }
    }
    return salida
}

/** `get_onus_catv_statuses` (todas las OLT de la cuenta): `catv_status` por id externo. */
export async function estadosCatv(config: ConfigSmartOlt): Promise<Map<string, string>> {
    const d = await pedir(config, 'GET', '/api/onu/get_onus_catv_statuses', { reintentos: 1 })
    const salida = new Map<string, string>()
    for (const o of listaDe(d.response)) {
        if (typeof o.unique_external_id === 'string' && o.unique_external_id) {
            salida.set(o.unique_external_id, String(o.catv_status ?? ''))
        }
    }
    return salida
}
