import { crearFetchSeguro } from '#integraciones/destino_seguro'
import db from '@adonisjs/lucid/services/db'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import logger from '@adonisjs/core/services/logger'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import {
    configIris,
    contratoAdmite,
    contratoArgos,
    leerFilaIris,
    permiteHttpIris,
} from '#integraciones/iris/configuracion'
import type { ModoFirma } from '#integraciones/horus/firma'
import { contextoSistema } from '#shared/contexto'

/**
 * Marcas que Iris declara en sus `capacidades` (contrato Iris 0.15.0 §4.6 y §13, G1 a G3):
 * `tipo_servicio` (bloque A), `corte_manual` (bloque B) y `mensajeria[]` (bloque C), dentro del mismo
 * objeto `capacidades` de §4.3 (junto a `portal_argos`, `solicitudes_servicio`, `adjuntos_ticket`).
 *
 * - **Fuente única:** `GET <iris>/api/v1/integraciones/argosisp/capacidades` con el token del panel
 *   (§1.2, permiso `integraciones.ver_capacidades` en Iris). Nunca `…/estado`.
 * - **Cuándo se relee** (G3): al activar la integración (Iris informa un contrato ≥ 0.15.0 distinto del
 *   de la última lectura: el worker lo ve en su vuelta siguiente), en la revisión periódica (cada hora,
 *   `iris:worker`) y ante un `422 canal_no_permitido` o un aviso `auto` `bloqueado` con
 *   `canal_no_disponible` (`releerCapacidadesIris` desde notify).
 * - **Se guardan** en `integraciones.iris_conector.capacidades_iris` solo si cambiaron, con la acción
 *   `iris.registrar_capacidades` (diff en `audit.cambios`). Una lectura igual a la guardada no escribe
 *   ni audita: no es una acción de nadie (como la conciliación de avisos). No es una caché con TTL: es
 *   la última declaración de Iris, reemplazada por la siguiente (regla 5).
 * - **Valen solo con contrato ≥ 0.15.0** del conector (`conectorAdmite`). Con un contrato menor, sin
 *   lectura, o si Iris no responde la primera vez, todas las marcas cuentan como `false` (§4.6: «Sin la
 *   marca, Argos entiende `entrega_auto = false`»). Si Iris no responde en una relectura, queda lo
 *   último que declaró.
 */

/** Versión del contrato desde la que existen las marcas de 0.15.0. */
export const CONTRATO_MARCAS_0150 = '0.15.0'

const RUTA_CAPACIDADES = '/api/v1/integraciones/argosisp/capacidades'
const PLAZO_MS = 10_000

/** Canales que Argos reconoce en `mensajeria[].canales[]` (§13.3; hoy Iris declara solo WhatsApp). */
export const CANALES_MENSAJERIA_IRIS = ['whatsapp', 'correo', 'telegram'] as const
export type CanalMensajeriaIris = (typeof CANALES_MENSAJERIA_IRIS)[number]

export interface CanalDeclaradoIris {
    canal: CanalMensajeriaIris
    codigos: string[]
}

export interface MensajeriaEmpresaIris {
    empresa_id: number
    entrega_auto: boolean
    canales: CanalDeclaradoIris[]
}

export interface MarcasIris0150 {
    tipo_servicio: boolean
    corte_manual: boolean
    /** 0.16.2: Iris acepta las causas `acs_sin_parametro` y `acs_fallo` en `servicio.corte_manual_*` */
    corte_manual_causas_acs: boolean
    /** 0.19.0: Iris acepta la firma v2 en los webhooks Argos → Iris (`modoFirmaIris`) */
    firma_v2: boolean
    mensajeria: MensajeriaEmpresaIris[]
}

/** Lo que se guarda: el contrato que Iris dijo en esa lectura y las marcas normalizadas. */
export interface CapacidadesIrisGuardadas {
    /** el contrato del conector en Argos cuando se leyó (si cambia, se relee) */
    contrato_conector: string | null
    /** el `contrato_iris` que respondió Iris */
    contrato_iris: string | null
    capacidades: MarcasIris0150
}

const SIN_MARCAS: MarcasIris0150 = {
    tipo_servicio: false,
    corte_manual: false,
    corte_manual_causas_acs: false,
    firma_v2: false,
    mensajeria: [],
}

function entero(valor: unknown): number | null {
    const n = Number(valor)
    return valor !== null && valor !== undefined && valor !== '' && Number.isSafeInteger(n) && n > 0
        ? n
        : null
}

/**
 * Normaliza las `capacidades` de Iris: solo las tres marcas de 0.15.0, booleanos estrictos, canales
 * conocidos sin repetir, códigos de texto sin repetir (orden de Iris: es el orden de la empresa, C2) y
 * `entrega_auto` en `true` solo con algún canal declarado (C12). Las demás claves (`portal_argos`…)
 * las lee el portal en cada consulta; aquí no se guardan.
 */
export function normalizarCapacidadesIris(valor: unknown): MarcasIris0150 {
    if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return { ...SIN_MARCAS }
    const c = valor as Record<string, unknown>
    const mensajeria: MensajeriaEmpresaIris[] = []
    const vistas = new Set<number>()
    for (const fila of Array.isArray(c.mensajeria) ? c.mensajeria : []) {
        if (!fila || typeof fila !== 'object') continue
        const f = fila as Record<string, unknown>
        const empresaId = entero(f.empresa_id)
        if (!empresaId || vistas.has(empresaId)) continue
        vistas.add(empresaId)
        const canales: CanalDeclaradoIris[] = []
        for (const canal of Array.isArray(f.canales) ? f.canales : []) {
            if (!canal || typeof canal !== 'object') continue
            const k = canal as Record<string, unknown>
            const nombre = k.canal
            if (
                typeof nombre !== 'string' ||
                !(CANALES_MENSAJERIA_IRIS as readonly string[]).includes(nombre) ||
                canales.some((x) => x.canal === nombre)
            ) {
                continue
            }
            const codigos = [
                ...new Set(
                    (Array.isArray(k.codigos) ? k.codigos : []).filter(
                        (x): x is string => typeof x === 'string' && /^[a-z0-9_]{1,64}$/.test(x),
                    ),
                ),
            ]
            canales.push({ canal: nombre as CanalMensajeriaIris, codigos })
        }
        mensajeria.push({
            empresa_id: empresaId,
            entrega_auto: f.entrega_auto === true && canales.length > 0,
            canales,
        })
    }
    mensajeria.sort((a, b) => a.empresa_id - b.empresa_id)
    return {
        tipo_servicio: c.tipo_servicio === true,
        corte_manual: c.corte_manual === true,
        corte_manual_causas_acs: c.corte_manual_causas_acs === true,
        firma_v2: c.firma_v2 === true,
        mensajeria,
    }
}

function guardadasDe(valor: unknown): CapacidadesIrisGuardadas | null {
    if (!valor) return null
    const v = (typeof valor === 'string' ? JSON.parse(valor) : valor) as Record<string, unknown>
    return {
        contrato_conector: typeof v.contrato_conector === 'string' ? v.contrato_conector : null,
        contrato_iris: typeof v.contrato_iris === 'string' ? v.contrato_iris : null,
        capacidades: normalizarCapacidadesIris(v.capacidades),
    }
}

/** Lo último que declaró Iris (o null), sin mirar el contrato. */
export async function capacidadesIrisGuardadas(
    cliente: QueryClientContract = db.connection(),
): Promise<CapacidadesIrisGuardadas | null> {
    const fila = (await cliente
        .from('integraciones.iris_conector')
        .where('id', 1)
        .select('capacidades_iris')
        .first()) as { capacidades_iris: unknown } | null
    return guardadasDe(fila?.capacidades_iris)
}

/**
 * Marcas vigentes: las guardadas, solo si el conector habla un contrato ≥ 0.15.0; si no, todas en
 * false. Se lee de la base en cada llamada (sin caché).
 */
export async function marcasIris(cliente: QueryClientContract = db.connection()): Promise<MarcasIris0150> {
    const fila = await leerFilaIris(cliente)
    if (!contratoAdmite(fila?.contrato, CONTRATO_MARCAS_0150)) return { ...SIN_MARCAS }
    const guardadas = guardadasDe(
        (fila as unknown as { capacidades_iris?: unknown } | null)?.capacidades_iris,
    )
    return guardadas?.capacidades ?? { ...SIN_MARCAS }
}

/** ¿El Iris conectado declara la marca de ese bloque (y habla ≥ 0.15.0)? */
export async function irisDeclara(
    marca: 'tipo_servicio' | 'corte_manual' | 'corte_manual_causas_acs' | 'firma_v2',
    cliente: QueryClientContract = db.connection(),
): Promise<boolean> {
    const marcas = await marcasIris(cliente)
    return marcas[marca]
}

/**
 * Versión del contrato desde la que el emisor deja de mandar `v1` a un receptor que declara `firma_v2`.
 * Ninguna todavía: en la 0.19.0 Argos manda `v1` y `v2` juntas. La versión sola nunca basta: hace falta
 * además la marca `firma_v2` del otro lado (contrato Iris §1.3).
 */
export const CONTRATO_SOLO_FIRMA_V2: string | null = null

/**
 * Firmas de los webhooks Argos → Iris (contrato 0.19.0, §1.3): `v1+v2` si Iris declara `firma_v2` en
 * sus `capacidades` (leídas con `GET …/argosisp/capacidades`, que solo valen con contrato ≥ 0.15.0);
 * si no, solo `v1`, como siempre. Solo `v2` cuando el contrato acordado lo diga (`CONTRATO_SOLO_FIRMA_V2`,
 * hablado por los dos lados) **y** Iris declare la marca.
 */
export async function modoFirmaIris(cliente: QueryClientContract = db.connection()): Promise<ModoFirma> {
    const fila = await leerFilaIris(cliente)
    if (!contratoAdmite(fila?.contrato, CONTRATO_MARCAS_0150)) return 'v1'
    const guardadas = guardadasDe(
        (fila as unknown as { capacidades_iris?: unknown } | null)?.capacidades_iris,
    )
    if (!guardadas?.capacidades.firma_v2) return 'v1'
    if (
        CONTRATO_SOLO_FIRMA_V2 !== null &&
        contratoAdmite(fila?.contrato, CONTRATO_SOLO_FIRMA_V2) &&
        contratoAdmite(contratoArgos(), CONTRATO_SOLO_FIRMA_V2)
    ) {
        return 'v2'
    }
    return 'v1+v2'
}

/**
 * Mensajería que Iris declara para una empresa (C1, C8, C12). `declarada: false` sin la marca o sin
 * fila para la empresa (Argos entiende `entrega_auto = false`, §4.6).
 */
export async function mensajeriaIrisDe(
    empresaId: number | null,
    cliente: QueryClientContract = db.connection(),
): Promise<{ declarada: boolean; entrega_auto: boolean; canales: CanalDeclaradoIris[] }> {
    const vacia = { declarada: false, entrega_auto: false, canales: [] }
    if (empresaId === null) return vacia
    const marcas = await marcasIris(cliente)
    const fila = marcas.mensajeria.find((m) => m.empresa_id === empresaId)
    return fila ? { declarada: true, entrega_auto: fila.entrega_auto, canales: fila.canales } : vacia
}

// ── Lectura de Iris ──────────────────────────────────────────────────────────────────────────

/** destino validado con DNS y conexión fijada (INF-16, `#integraciones/destino_seguro`) */
const fetchCapacidadesSeguro = crearFetchSeguro(permiteHttpIris)
let fetchCapacidades: typeof fetch = fetchCapacidadesSeguro

/** Las pruebas reemplazan `fetch` (Iris falso). */
export function fijarFetchCapacidadesIris(fn?: typeof fetch): void {
    fetchCapacidades = fn ?? fetchCapacidadesSeguro
}

/** Error de lectura: Iris no respondió, respondió un estado no 2xx o un cuerpo sin `capacidades`. */
export class CapacidadesIrisNoDisponibles extends Error {}

/** `GET <iris>/api/v1/integraciones/argosisp/capacidades` (§4.3), con el token del panel. */
export async function leerCapacidadesDeIris(): Promise<Omit<CapacidadesIrisGuardadas, 'contrato_conector'>> {
    const config = await configIris()
    if (!config.urlBase || !config.token) {
        throw new CapacidadesIrisNoDisponibles('conector Iris sin URL o sin token')
    }
    let respuesta: Response
    try {
        respuesta = await fetchCapacidades(`${config.urlBase.replace(/\/+$/, '')}${RUTA_CAPACIDADES}`, {
            headers: { accept: 'application/json', authorization: `Bearer ${config.token}` },
            signal: AbortSignal.timeout(PLAZO_MS),
        })
    } catch (error) {
        throw new CapacidadesIrisNoDisponibles(`Iris no respondió: ${mensajeErrorSeguro(error)}`)
    }
    if (!respuesta.ok) throw new CapacidadesIrisNoDisponibles(`Iris respondió ${respuesta.status}`)
    let cuerpo: Record<string, unknown>
    try {
        cuerpo = (await respuesta.json()) as Record<string, unknown>
    } catch {
        throw new CapacidadesIrisNoDisponibles('respuesta que no es JSON')
    }
    if (!cuerpo || typeof cuerpo.capacidades !== 'object' || cuerpo.capacidades === null) {
        throw new CapacidadesIrisNoDisponibles('respuesta sin capacidades')
    }
    return {
        contrato_iris: typeof cuerpo.contrato_iris === 'string' ? cuerpo.contrato_iris : null,
        capacidades: normalizarCapacidadesIris(cuerpo.capacidades),
    }
}

/** Motivo de una relectura (queda en la auditoría cuando cambia algo). */
export type MotivoRelecturaIris = 'activacion' | 'periodica' | 'canal_no_permitido' | 'canal_no_disponible'

export type ResultadoRelecturaIris = 'no_aplica' | 'sin_cambio' | 'actualizadas' | 'sin_respuesta'

/**
 * Relee las capacidades si el conector está activo y habla ≥ 0.15.0, y las guarda solo si cambiaron
 * (`iris.registrar_capacidades`). Nunca lanza: un fallo de lectura queda en el log y conserva lo
 * último declarado. Seguro con varias copias del worker: la acción compara con la fila bloqueada.
 */
export async function releerCapacidadesIris(motivo: MotivoRelecturaIris): Promise<ResultadoRelecturaIris> {
    const fila = await leerFilaIris()
    if (!fila?.activo || !contratoAdmite(fila.contrato, CONTRATO_MARCAS_0150)) return 'no_aplica'
    let leidas: CapacidadesIrisGuardadas
    try {
        leidas = { contrato_conector: fila.contrato, ...(await leerCapacidadesDeIris()) }
    } catch (error) {
        logger.warn({ err: error, motivo }, 'iris: no se pudieron leer las capacidades de Iris')
        return 'sin_respuesta'
    }
    const guardadas = guardadasDe((fila as unknown as { capacidades_iris?: unknown }).capacidades_iris)
    if (guardadas && JSON.stringify(guardadas) === JSON.stringify(leidas)) return 'sin_cambio'
    const { default: RegistrarCapacidadesIris } =
        await import('#integraciones/iris/actions/registrar_capacidades_iris')
    const r = await new RegistrarCapacidadesIris().execute(
        { ...leidas, motivo },
        contextoSistema('worker', `iris-capacidades-${motivo}-${Date.now()}`),
    )
    return r.cambio ? 'actualizadas' : 'sin_cambio'
}

/**
 * ¿Hace falta leer ya? Contrato ≥ 0.15.0 activo y la última lectura guardada es de otro contrato o no
 * existe (Iris acaba de informar 0.15.0 o se reconectó). Lo mira `iris:worker` en cada vuelta.
 */
export async function capacidadesIrisPendientes(): Promise<boolean> {
    const fila = await leerFilaIris()
    if (!fila?.activo || !contratoAdmite(fila.contrato, CONTRATO_MARCAS_0150)) return false
    const guardadas = guardadasDe((fila as unknown as { capacidades_iris?: unknown }).capacidades_iris)
    return !guardadas || guardadas.contrato_conector !== fila.contrato
}
