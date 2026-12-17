import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { capacidadesDe, type ComponenteServicio, type TipoServicio } from '#core/tipos_servicio'
import { conectorAdmite, destinoWebhooksIris } from '#integraciones/iris/configuracion'
import { CONTRATO_MARCAS_0150, irisDeclara } from '#integraciones/iris/capacidades_iris'
import { resolverViaCatv } from '#integraciones/equipos/catv'

/**
 * Respaldo del corte de cable avisado a Iris (lote T3a, `contratos/tipos-servicio.md` §6; contrato Iris
 * 0.15.0 §13.2, bloque B). Argos **solo avisa**: no hay cola de cortes; guarda el estado que Iris
 * devuelve para mostrarlo en la ficha del servicio.
 *
 * - Acciones: `cortes_manuales.solicitar` y `cortes_manuales.cancelar` (anidadas, no por API) y
 *   `cortes_manuales.aplicar_estado` (webhook `corte_manual.estado_cambiado` de Iris).
 * - Eventos: `servicio.corte_manual_solicitado` / `_cancelado` (a Iris solo con contrato ≥ 0.15.0 y la
 *   marca `corte_manual`) y el interno `corte_manual.estado_aplicado`.
 * - `ConsumidorCortesManuales` (grupo `cortes_manuales` en `iris:worker`) mira el estado **actual** del
 *   servicio al llegar `servicio.estado_cambiado`: suspendido → corte; activo o limitado → cancela el
 *   corte pendiente o pide la reconexión del corte hecho.
 */

export const TABLA_CORTES_MANUALES = 'integraciones.cortes_manuales'

export const CAUSAS_CORTE_MANUAL = [
    'sin_onu',
    'instancia_no_operativa',
    'smartolt_fallo',
    'catv_no_soportado',
    // T3c (§5 bis): el ACS conoce el equipo pero su modelo no tiene la ruta TR-069 del CATV, o el ACS
    // agotó sus intentos. A Iris, tal cual con `corte_manual_causas_acs` (0.16.2) o degradadas (`causaParaIris`)
    'acs_sin_parametro',
    'acs_fallo',
] as const
export type CausaCorteManual = (typeof CAUSAS_CORTE_MANUAL)[number]

export type AccionCorteManual = 'corte' | 'reconexion'

export const ESTADOS_IRIS_CORTE = ['en_curso', 'resuelta', 'cancelada', 'no_realizada'] as const
export type EstadoIrisCorte = (typeof ESTADOS_IRIS_CORTE)[number]

export const MOTIVOS_NO_REALIZADA = ['sin_acceso', 'equipo_no_encontrado', 'otro'] as const

export const ESTADOS_TERMINALES_CORTE = ['resuelta', 'cancelada', 'no_realizada'] as const

/** Horas sin `en_curso` tras las que la ficha muestra `sin_respuesta` (B9). */
export const HORAS_SIN_RESPUESTA = 24

export interface FilaCorteManual {
    id: number
    empresa_id: number
    servicio_id: number
    cliente_id: number | null
    catv_orden_id: number | null
    componente: 'cable'
    accion: AccionCorteManual
    causa: CausaCorteManual
    estado: 'solicitada' | 'en_curso' | 'resuelta' | 'cancelada' | 'no_realizada' | 'sin_iris'
    motivo_codigo: (typeof MOTIVOS_NO_REALIZADA)[number] | null
    referencia: string | null
    referencia_tipo: 'orden' | 'ticket' | null
    solicitada_en: Date
    cancelada_en: Date | null
    resuelta_en: Date | null
    version: number
    version_iris: number
    estado_iris_en: Date | null
    created_at: Date
    updated_at: Date
}

/** ¿Hay un Iris que recibe la solicitud? Destino, contrato ≥ 0.15.0 y la marca `corte_manual` (§4.6). */
export async function irisRecibeCortes(cliente: QueryClientContract = db.connection()): Promise<boolean> {
    if (!(await destinoWebhooksIris(cliente))) return false
    if (!(await conectorAdmite(CONTRATO_MARCAS_0150, cliente))) return false
    return irisDeclara('corte_manual', cliente)
}

export interface DatosServicioCable {
    id: number
    empresa_id: number
    cliente_id: number | null
    estado: string
    /** tiene el componente `cable` (se corta por SmartOLT o, de respaldo, por Iris) */
    cable: boolean
}

export async function servicioParaCorte(
    cliente: QueryClientContract,
    servicioId: number,
    bloquear = false,
): Promise<DatosServicioCable | null> {
    const q = cliente
        .from('core.servicios as s')
        .leftJoin('network.planes as p', 'p.id', 's.plan_id')
        .where('s.id', servicioId)
        .select('s.id', 's.empresa_id', 's.cliente_id', 's.estado', 's.tipo_servicio', 'p.componentes')
    if (bloquear) q.forUpdate('s')
    const fila = (await q.first()) as {
        id: number
        empresa_id: number
        cliente_id: number | null
        estado: string
        tipo_servicio: TipoServicio
        componentes: ComponenteServicio[] | null
    } | null
    if (!fila) return null
    return {
        id: Number(fila.id),
        empresa_id: Number(fila.empresa_id),
        cliente_id: fila.cliente_id === null ? null : Number(fila.cliente_id),
        estado: fila.estado,
        cable: capacidadesDe(fila.tipo_servicio, fila.componentes).corteSmartolt,
    }
}

/**
 * Causa del respaldo cuando el CATV **no se puede cortar a distancia** (§5 bis): sin ONU (`sin_onu`),
 * SmartOLT o el ACS no operativos (`instancia_no_operativa`), CATV no soportado o el modelo sin ruta
 * TR-069 (`acs_sin_parametro`). null si lo hace SmartOLT (T3b) o el ACS (T3c), que piden el respaldo
 * con `smartolt_fallo`, `acs_fallo` o `catv_no_soportado` si fallan.
 */
export async function causaSinCatv(
    servicio: DatosServicioCable,
    cliente: QueryClientContract = db.connection(),
): Promise<CausaCorteManual | null> {
    const via = await resolverViaCatv(servicio, cliente)
    return via.via === 'respaldo' ? via.causa : null
}

/**
 * La causa que va a Iris (§13.2): tal cual si el conector declara `corte_manual_causas_acs` (0.16.2); si
 * no, las de T3c salen con su equivalente de 0.15.0 (`catv_no_soportado` y `smartolt_fallo`).
 */
export function causaParaIris(causa: CausaCorteManual, aceptaCausasAcs = false): CausaCorteManual {
    if (aceptaCausasAcs) return causa
    if (causa === 'acs_sin_parametro') return 'catv_no_soportado'
    if (causa === 'acs_fallo') return 'smartolt_fallo'
    return causa
}

/** Payload de `servicio.corte_manual_*` (§13.2) a partir de la fila. */
export function payloadCorteManual(fila: FilaCorteManual) {
    return {
        solicitud_id: Number(fila.id),
        version: Number(fila.version),
        solicitada_en: new Date(fila.solicitada_en).toISOString(),
        servicio_id: Number(fila.servicio_id),
        empresa_id: Number(fila.empresa_id),
        cliente_id: fila.cliente_id === null ? null : Number(fila.cliente_id),
        componente: 'cable' as const,
        accion: fila.accion,
        causa: fila.causa,
        estado_argos: (fila.estado === 'sin_iris' ? 'sin_iris' : 'solicitada') as 'sin_iris' | 'solicitada',
    }
}

/** Abierta = Iris (o nadie, `sin_iris`) aún no la cerró y Argos no pidió cancelarla. */
export function corteAbierto(fila: Pick<FilaCorteManual, 'estado' | 'cancelada_en'>): boolean {
    return ['solicitada', 'en_curso', 'sin_iris'].includes(fila.estado) && fila.cancelada_en === null
}

export type EstadoMostrado = FilaCorteManual['estado'] | 'sin_respuesta' | 'cancelacion_pedida'

/**
 * Estado para la ficha: el guardado, `cancelacion_pedida` mientras Iris no confirma una cancelación, y
 * `sin_respuesta` si a las 24 h de `solicitada_en` Iris no avisó `en_curso` (B9; no es terminal).
 */
export function estadoMostrado(fila: FilaCorteManual, ahora = new Date()): EstadoMostrado {
    if (fila.estado === 'solicitada') {
        if (fila.cancelada_en) return 'cancelacion_pedida'
        const vence = new Date(fila.solicitada_en).getTime() + HORAS_SIN_RESPUESTA * 3600 * 1000
        if (ahora.getTime() >= vence) return 'sin_respuesta'
    }
    if (fila.estado === 'en_curso' && fila.cancelada_en) return 'cancelacion_pedida'
    return fila.estado
}

export interface VistaCorteManual {
    solicitud_id: number
    servicio_id: number
    empresa_id: number
    accion: AccionCorteManual
    causa: CausaCorteManual
    estado: EstadoMostrado
    motivo_codigo: string | null
    referencia: string | null
    referencia_tipo: string | null
    solicitada_en: string
    cancelada_en: string | null
    resuelta_en: string | null
}

export function vistaCorteManual(fila: FilaCorteManual, ahora = new Date()): VistaCorteManual {
    const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)
    return {
        solicitud_id: Number(fila.id),
        servicio_id: Number(fila.servicio_id),
        empresa_id: Number(fila.empresa_id),
        accion: fila.accion,
        causa: fila.causa,
        estado: estadoMostrado(fila, ahora),
        motivo_codigo: fila.motivo_codigo,
        referencia: fila.referencia,
        referencia_tipo: fila.referencia_tipo,
        solicitada_en: new Date(fila.solicitada_en).toISOString(),
        cancelada_en: iso(fila.cancelada_en),
        resuelta_en: iso(fila.resuelta_en),
    }
}

/** Solicitudes de un servicio, de la más nueva a la más vieja (hasta 20). */
export async function cortesManualesDe(servicioId: number): Promise<VistaCorteManual[]> {
    const filas = (await db
        .from(TABLA_CORTES_MANUALES)
        .where('servicio_id', servicioId)
        .orderBy('id', 'desc')
        .limit(20)) as FilaCorteManual[]
    const ahora = new Date()
    return filas.map((f) => vistaCorteManual(f, ahora))
}
