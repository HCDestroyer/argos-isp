import { crearFetchSeguro } from '#integraciones/destino_seguro'
import logger from '@adonisjs/core/services/logger'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { configIris, contratoAdmite, leerFilaIris, permiteHttpIris } from '#integraciones/iris/configuracion'
import { mensajeriaIrisDe, type CanalMensajeriaIris } from '#integraciones/iris/capacidades_iris'
import { ConectorIrisNoDisponible, IrisRespondioError } from '#integraciones/iris/errores'
import { rutaPlantillaIrisValida } from '#integraciones/iris/actions/abrir_en_iris'
import { VARIABLES_IRIS } from '#notify/whatsapp'
import { Problema } from '#shared/errores'

/**
 * Plantillas de WhatsApp de Iris en el panel de Argos (contrato Iris 0.13.0 §6.7, A52).
 *
 * Las plantillas se editan y se aprueban **solo en Iris**; Argos las lee para mostrar qué avisos
 * (códigos de §6.3) tienen plantilla aprobada y, combinadas con `capacidades.mensajeria` (C1, C8, C12,
 * guardadas por `#integraciones/iris/capacidades_iris`), en qué canales sale cada código y si la
 * empresa tiene `entrega_auto`.
 *
 * - **Lectura:** `GET <iris>/api/v1/integraciones/argosisp/plantillas-whatsapp?empresa_id=` con el
 *   `iris_pat_` del panel (§1.2, permiso `plantillas_whatsapp.leer_integracion` en Iris). Solo con el
 *   conector activo, con URL y token, y contrato ≥ 0.13.0.
 * - **Sin caché** (regla 5): se lee en cada petición, con un plazo corto. Nada que invalidar.
 * - **Errores visibles, nunca datos inventados:** conector apagado → `422 iris_apagado`; contrato
 *   menor → `422 iris_contrato_anterior`; empresa fuera del alcance del conector (`403
 *   empresa_no_permitida` de Iris) → `422 iris_empresa_no_permitida`; timeout → `504 iris_sin_respuesta`;
 *   cualquier otro estado o un cuerpo inválido → `502 iris_error`. El panel muestra el error con
 *   «Reintentar» y no pinta la tabla de avisos.
 * - **Lista cerrada de campos:** de cada plantilla solo pasan `nombre`, `idioma`, `categoria`, `estado`,
 *   `codigos_aviso[]`, `vista_previa` y `ruta`. Si Iris mandara más (id de WABA, id de Meta, motivo de
 *   rechazo), se descarta.
 * - **`ruta` (0.16.1, A58):** la ficha de la plantilla en el panel de Iris, tal cual (Argos no la arma
 *   ni la modifica), para «Abrir en Iris» con autologin (`POST /integraciones/iris/abrir`, destino
 *   `plantilla_whatsapp`). Se valida con el patrón de §6.7 (`PATRON_RUTA_PLANTILLA_IRIS`); si no viene
 *   (Iris < 0.16.1) o no lo cumple, pasa `null` y el panel no muestra «Abrir en Iris».
 */

/** Versión del contrato desde la que Iris expone la lectura de plantillas (§6.7). */
export const CONTRATO_PLANTILLAS_WHATSAPP = '0.13.0'

export const RUTA_PLANTILLAS_WHATSAPP_IRIS = '/api/v1/integraciones/argosisp/plantillas-whatsapp'

/** Plazo de la lectura: la pide una persona desde el panel. */
const PLAZO_MS = 5_000

/**
 * Valores de `estado` que da Iris (los de Meta, en MAYÚSCULAS; confirmado por Iris el 12 dic 2026):
 * `APPROVED`, `FLAGGED`, `PENDING`, `REJECTED`, `PAUSED`, `DISABLED`, `IN_APPEAL`, `LIMIT_EXCEEDED`.
 */
export const ESTADOS_PLANTILLA_IRIS = [
    'APPROVED',
    'FLAGGED',
    'PENDING',
    'REJECTED',
    'PAUSED',
    'DISABLED',
    'IN_APPEAL',
    'LIMIT_EXCEEDED',
] as const

/**
 * Utilizables (`aprobada: true`): solo `APPROVED` y `FLAGGED` (Meta la marcó por calidad, pero sigue
 * enviando). Comparación exacta: un valor desconocido o en minúsculas no es utilizable. El `estado`
 * original viaja siempre tal cual al panel.
 */
const ESTADOS_UTILIZABLES: ReadonlySet<string> = new Set(['APPROVED', 'FLAGGED'])

/** Códigos de §6.3 que pide Argos (los que Iris pide por su cuenta no son pasos de Argos). */
export const CODIGOS_AVISO_ARGOS = Object.keys(VARIABLES_IRIS) as Array<keyof typeof VARIABLES_IRIS>

export interface PlantillaWhatsappIris {
    nombre: string
    idioma: string | null
    categoria: string | null
    estado: string
    aprobada: boolean
    codigos_aviso: string[]
    vista_previa: string | null
    /** Ficha de la plantilla en el panel de Iris (§6.7, 0.16.1), o `null` sin ella o fuera del patrón. */
    ruta: string | null
}

export interface AvisoWhatsappIris {
    codigo: string
    plantilla_aprobada: boolean
    plantillas: Array<{ nombre: string; idioma: string | null }>
    canales: CanalMensajeriaIris[]
    entrega_auto: boolean
}

export interface PlantillasWhatsappIris {
    empresa_id: number
    leido_en: string
    plantillas: PlantillaWhatsappIris[]
    mensajeria: {
        declarada: boolean
        entrega_auto: boolean
        canales: Array<{ canal: CanalMensajeriaIris; codigos: string[] }>
    }
    avisos: AvisoWhatsappIris[]
}

/** 422: el conector habla un contrato sin la lectura de plantillas. */
export class IrisContratoAnterior extends Problema {
    constructor(contrato: string | null) {
        super(
            422,
            'iris_contrato_anterior',
            'Iris no tiene la lectura de plantillas',
            `El conector con Iris habla el contrato ${contrato ?? '(sin informar)'}; la lectura de plantillas de WhatsApp existe desde ${CONTRATO_PLANTILLAS_WHATSAPP}`,
        )
    }
}

/** 422: Iris respondió `403 empresa_no_permitida` (la empresa no está en el alcance del conector). */
export class IrisEmpresaNoPermitida extends Problema {
    constructor(empresaId: number) {
        super(
            422,
            'iris_empresa_no_permitida',
            'Empresa fuera del conector con Iris',
            `La empresa ${empresaId} no está en el alcance del conector con Iris`,
        )
    }
}

/** 504: Iris no respondió dentro del plazo. */
export class IrisSinRespuesta extends Problema {
    constructor() {
        super(504, 'iris_sin_respuesta', 'Iris no respondió', `Iris no respondió en ${PLAZO_MS / 1000} s`)
    }
}

/** destino validado con DNS y conexión fijada (INF-16, `#integraciones/destino_seguro`) */
const fetchPlantillasSeguro = crearFetchSeguro(permiteHttpIris)
let fetchPlantillas: typeof fetch = fetchPlantillasSeguro

/** Las pruebas reemplazan `fetch` (Iris falso); sin argumento, el real. */
export function fijarFetchPlantillasWhatsappIris(fn?: typeof fetch): void {
    fetchPlantillas = fn ?? fetchPlantillasSeguro
}

function textoONull(valor: unknown, max: number): string | null {
    if (typeof valor !== 'string') return null
    const t = valor.trim()
    return t ? t.slice(0, max) : null
}

/** Normaliza una plantilla de Iris con la lista cerrada de campos; null si no trae nombre o estado. */
export function normalizarPlantillaIris(valor: unknown): PlantillaWhatsappIris | null {
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null
    const p = valor as Record<string, unknown>
    const nombre = textoONull(p.nombre, 512)
    const estado = textoONull(p.estado, 64)
    if (!nombre || !estado) return null
    const codigos = [
        ...new Set(
            (Array.isArray(p.codigos_aviso) ? p.codigos_aviso : []).filter(
                (x): x is string => typeof x === 'string' && /^[a-z0-9_]{1,64}$/.test(x),
            ),
        ),
    ]
    return {
        nombre,
        idioma: textoONull(p.idioma, 16),
        categoria: textoONull(p.categoria, 64),
        estado,
        aprobada: ESTADOS_UTILIZABLES.has(estado),
        codigos_aviso: codigos,
        vista_previa: typeof p.vista_previa === 'string' ? p.vista_previa.slice(0, 4096) : null,
        // tal cual, sin recortar: o cumple el patrón exacto o no pasa
        ruta: rutaPlantillaIrisValida(p.ruta) ? p.ruta : null,
    }
}

/** `GET <iris>/…/plantillas-whatsapp?empresa_id=` (§6.7). Lanza un `Problema` si no se pudo leer. */
export async function leerPlantillasDeIris(empresaId: number): Promise<PlantillaWhatsappIris[]> {
    const fila = await leerFilaIris()
    const config = await configIris()
    if (!config.activo || !config.urlBase || !config.token) throw new ConectorIrisNoDisponible()
    if (!contratoAdmite(fila?.contrato, CONTRATO_PLANTILLAS_WHATSAPP)) {
        throw new IrisContratoAnterior(fila?.contrato ?? null)
    }
    const q = new URLSearchParams({ empresa_id: String(empresaId) })
    let respuesta: Response
    try {
        respuesta = await fetchPlantillas(
            `${config.urlBase.replace(/\/+$/, '')}${RUTA_PLANTILLAS_WHATSAPP_IRIS}?${q.toString()}`,
            {
                method: 'GET',
                headers: { accept: 'application/json', authorization: `Bearer ${config.token}` },
                signal: AbortSignal.timeout(PLAZO_MS),
            },
        )
    } catch (error) {
        const nombre = (error as Error)?.name
        logger.warn({ err: error, empresaId }, 'iris: no respondió a la lectura de plantillas de WhatsApp')
        if (nombre === 'TimeoutError' || nombre === 'AbortError') throw new IrisSinRespuesta()
        throw new IrisRespondioError(`Iris no respondió: ${mensajeErrorSeguro(error)}`)
    }
    const texto = await respuesta.text().catch(() => '')
    let cuerpo: Record<string, unknown> | null = null
    try {
        cuerpo = texto ? (JSON.parse(texto) as Record<string, unknown>) : null
    } catch {
        cuerpo = null
    }
    if (respuesta.status === 403 && codigoProblema(cuerpo) === 'empresa_no_permitida') {
        throw new IrisEmpresaNoPermitida(empresaId)
    }
    if (respuesta.status === 404) {
        throw new IrisRespondioError('Iris respondió 404: aún no tiene la lectura de plantillas (§6.7, B32)')
    }
    if (!respuesta.ok) throw new IrisRespondioError(`Iris respondió ${respuesta.status}`)
    if (!cuerpo || !Array.isArray(cuerpo.data)) {
        throw new IrisRespondioError('Iris respondió sin la lista de plantillas (`data`)')
    }
    return cuerpo.data
        .map((p) => normalizarPlantillaIris(p))
        .filter((p): p is PlantillaWhatsappIris => p !== null)
}

/** Código de un problema de Iris: `code`, o el último segmento de `type`. */
function codigoProblema(cuerpo: Record<string, unknown> | null): string | null {
    if (!cuerpo) return null
    if (typeof cuerpo.code === 'string') return cuerpo.code
    if (typeof cuerpo.codigo === 'string') return cuerpo.codigo
    if (typeof cuerpo.type === 'string') {
        const partes = cuerpo.type.split(/[/#:]/).filter(Boolean)
        return partes.at(-1) ?? null
    }
    return null
}

/**
 * Plantillas de Iris para la empresa y, por cada código de §6.3 que pide Argos, si tiene plantilla
 * aprobada, en qué canales lo declara Iris (C8) y si sale con `entrega_auto` (C12). Lanza si no se
 * pudo leer (nunca devuelve una tabla calculada sobre datos vacíos).
 */
export async function plantillasWhatsappIris(empresaId: number): Promise<PlantillasWhatsappIris> {
    const plantillas = await leerPlantillasDeIris(empresaId)
    const mensajeria = await mensajeriaIrisDe(empresaId)
    const avisos: AvisoWhatsappIris[] = CODIGOS_AVISO_ARGOS.map((codigo) => {
        const aprobadas = plantillas.filter((p) => p.aprobada && p.codigos_aviso.includes(codigo))
        const canales = mensajeria.canales.filter((c) => c.codigos.includes(codigo)).map((c) => c.canal)
        return {
            codigo,
            plantilla_aprobada: aprobadas.length > 0,
            plantillas: aprobadas.map((p) => ({ nombre: p.nombre, idioma: p.idioma })),
            canales,
            entrega_auto: mensajeria.entrega_auto && canales.length > 0,
        }
    })
    return {
        empresa_id: empresaId,
        leido_en: new Date().toISOString(),
        plantillas,
        mensajeria: {
            declarada: mensajeria.declarada,
            entrega_auto: mensajeria.entrega_auto,
            canales: mensajeria.canales.map((c) => ({ canal: c.canal, codigos: [...c.codigos] })),
        },
        avisos,
    }
}
