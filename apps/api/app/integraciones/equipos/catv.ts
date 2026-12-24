import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { equipoGestionado } from '#integraciones/equipos/equipos'
import { instanciaParaServicio } from '#integraciones/equipos/smartolt_instancias'
import { acsDeEmpresa } from '#integraciones/equipos/acs'
import type { TipoValorTr069 } from '#integraciones/equipos/genieacs'
import {
    TABLA_CORTES_MANUALES,
    vistaCorteManual,
    servicioParaCorte,
    type CausaCorteManual,
    type FilaCorteManual,
    type VistaCorteManual,
} from '#integraciones/equipos/cortes_manuales'

/**
 * Corte y reconexión del CATV (lotes T3b y T3c, `contratos/tipos-servicio.md` §5 y §5 bis).
 *
 * Vía de cada servicio con el componente `cable` (`resolverViaCatv`), en este orden:
 *
 * 1. **SmartOLT**: la ONU está en SmartOLT (`smartolt_external_id`), su instancia está operativa y su CATV
 *    no es `no_soportado`.
 * 2. **ACS** (TR-069): el ACS de la empresa está operativo, conoce el equipo (`acs_device_id`) y el modelo
 *    de la ONU tiene su ruta en `integraciones.acs_modelos_catv` (nunca una ruta inventada).
 * 3. **Respaldo** a Iris (T3a) con la causa: `sin_onu`, `instancia_no_operativa` (SmartOLT o el ACS no
 *    operativos), `catv_no_soportado` o `acs_sin_parametro`.
 *
 * Las órdenes viven en `integraciones.catv_ordenes` y las ejecuta `catv.procesar_ordenes` desde la cola
 * `equipos` (`procesarCatv`, con lock). Lo último confirmado queda en `equipos_servicio.catv_estado`.
 */

export const TABLA_CATV_ORDENES = 'integraciones.catv_ordenes'
export const TABLA_MODELOS_CATV = 'integraciones.acs_modelos_catv'

export type AccionCatv = 'cortar' | 'reconectar'
export type ViaCatv = 'smartolt' | 'acs'
export type EstadoCatv = 'habilitado' | 'deshabilitado' | 'no_soportado'
export type EstadoOrdenCatv = 'pendiente' | 'en_curso' | 'aplicado' | 'fallido' | 'cancelada' | 'derivada'

export const TIPOS_VALOR_TR069: readonly TipoValorTr069[] = [
    'xsd:boolean',
    'xsd:unsignedInt',
    'xsd:int',
    'xsd:string',
]

/** Intentos de una orden antes de darla por fallida y pedir el respaldo a Iris. */
export const MAX_INTENTOS_CATV = Number(process.env.CATV_MAX_INTENTOS ?? 4)
/** Espera entre intentos (s): 1, 2 y 4 min. */
export const ESPERAS_CATV_S = [60, 120, 240]
/** Cada cuánto se confirma una orden `en_curso` en SmartOLT (s). */
export const CONFIRMAR_CADA_S = Number(process.env.CATV_CONFIRMAR_CADA_S ?? 30)
/** Sin confirmación pasado esto, la orden cuenta un intento fallido (min). */
export const CONFIRMAR_HASTA_MIN = 30

export interface FilaOrdenCatv {
    id: number
    empresa_id: number
    servicio_id: number
    via: ViaCatv
    smartolt_instancia_id: number | null
    onu_external_id: string | null
    acs_device_id: string | null
    acs_modelo_id: number | null
    accion: AccionCatv
    estado: EstadoOrdenCatv
    /** `cambio_tipo` (Iris 0.15.1 §13.4): orden explícita de `cambiar-tipo` al agregar o quitar el cable */
    origen: 'estado_cambiado' | 'reintento' | 'cambio_via' | 'cambio_tipo'
    origen_outbox_id: number | null
    intentos: number
    error: string | null
    tarea_smartolt: 'sincrona' | 'async' | 'lote' | null
    proximo_intento_en: Date
    enviado_en: Date | null
    aplicado_en: Date | null
    corte_manual_id: number | null
    version: number
    request_id: string | null
    created_at: Date
    updated_at: Date
}

export interface FilaModeloCatv {
    id: number
    empresa_id: number
    modelo: string
    ruta: string
    valor_encendido: string
    valor_apagado: string
    tipo_valor: TipoValorTr069
    nota: string | null
    probado_en: Date | null
    prueba_ok: boolean | null
    prueba_error: string | null
    prueba_valor: string | null
    prueba_dispositivo: string | null
    version: number
    created_at: Date
    updated_at: Date
}

/** `cortar` → `corte`, `reconectar` → `reconexion` (la acción del respaldo a Iris). */
export function accionRespaldo(accion: AccionCatv): 'corte' | 'reconexion' {
    return accion === 'cortar' ? 'corte' : 'reconexion'
}

/** El CATV que pide el estado del servicio: cortado en `suspendido`; encendido en `activo` o `limitado`. */
export function accionDeseada(estadoServicio: string): AccionCatv | null {
    if (estadoServicio === 'suspendido') return 'cortar'
    if (estadoServicio === 'activo' || estadoServicio === 'limitado') return 'reconectar'
    return null
}

/**
 * El CATV que pide el servicio para una orden ya creada: con el componente `cable`, el de su estado
 * (`accionDeseada`); sin él (lo perdió con `cambiar-tipo`, Iris 0.15.1 §13.4), cortado. Lo usan la
 * derivación y el respaldo de `catv.procesar_ordenes`; nunca crea órdenes por sí solo.
 */
export function accionDeseadaDeServicio(servicio: { estado: string; cable: boolean }): AccionCatv | null {
    return servicio.cable ? accionDeseada(servicio.estado) : 'cortar'
}

/** El modelo de la ONU del servicio: el tipo que dijo SmartOLT o el modelo guardado (clase del ACS). */
async function modeloDelServicio(servicioId: number, cliente: QueryClientContract) {
    const fila = (await cliente
        .from('integraciones.equipos_servicio')
        .where('servicio_id', servicioId)
        .select('smartolt_onu_tipo', 'modelo', 'catv_estado', 'catv_estado_en')
        .first()) as {
        smartolt_onu_tipo: string | null
        modelo: string | null
        catv_estado: EstadoCatv | null
        catv_estado_en: Date | null
    } | null
    return fila
}

/** La ruta TR-069 del CATV de `modelo` en la empresa (sin mayúsculas), o null. */
export async function modeloCatv(
    empresaId: number,
    modelo: string | null,
    cliente: QueryClientContract = db.connection(),
): Promise<FilaModeloCatv | null> {
    if (!modelo?.trim()) return null
    return ((await cliente
        .from(TABLA_MODELOS_CATV)
        .where('empresa_id', empresaId)
        .whereRaw('lower(modelo) = lower(?)', [modelo.trim()])
        .first()) ?? null) as FilaModeloCatv | null
}

export type ViaResuelta =
    | { via: 'smartolt'; instanciaId: number; externo: string }
    | { via: 'acs'; dispositivo: string; modelo: FilaModeloCatv }
    | { via: 'respaldo'; causa: CausaCorteManual }

/** Por dónde se corta el CATV del servicio ahora (§5 bis): SmartOLT, el ACS o el respaldo a Iris. */
export async function resolverViaCatv(
    servicio: { id: number; empresa_id: number },
    cliente: QueryClientContract = db.connection(),
): Promise<ViaResuelta> {
    const equipo = await equipoGestionado(servicio.id, servicio.empresa_id, cliente)
    if (!equipo) return { via: 'respaldo', causa: 'sin_onu' }
    const datos = await modeloDelServicio(servicio.id, cliente)
    let causa: CausaCorteManual | null = null
    if (equipo.smartolt_external_id) {
        if (datos?.catv_estado === 'no_soportado') {
            causa = 'catv_no_soportado'
        } else {
            // sin buscar en SmartOLT: la instancia guardada del equipo o la de su OLT (§4.2, pasos 1 y 2)
            const eleccion = await instanciaParaServicio(
                { id: servicio.id, empresa_id: servicio.empresa_id },
                null,
                { instanciaGuardada: equipo.smartolt_instancia_id, cliente },
            )
            const inst = eleccion.instancia
            if (inst?.operativa) {
                return { via: 'smartolt', instanciaId: inst.id, externo: equipo.smartolt_external_id }
            }
            causa = 'instancia_no_operativa'
        }
    }
    if (equipo.acs_device_id) {
        const acs = await acsDeEmpresa(servicio.empresa_id, cliente)
        if (acs.operativo) {
            const modelo = await modeloCatv(
                servicio.empresa_id,
                datos?.smartolt_onu_tipo ?? datos?.modelo ?? equipo.modelo,
                cliente,
            )
            if (modelo) return { via: 'acs', dispositivo: equipo.acs_device_id, modelo }
            // el ACS conoce el equipo pero su modelo no tiene la ruta: es la causa que se ve
            causa = causa === 'catv_no_soportado' ? causa : 'acs_sin_parametro'
        } else {
            causa ??= 'instancia_no_operativa'
        }
    }
    return { via: 'respaldo', causa: causa ?? 'sin_onu' }
}

// ── Vistas ────────────────────────────────────────────────────────────────────────────────────

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null)

export interface VistaOrdenCatv {
    orden_id: number
    via: ViaCatv
    accion: AccionCatv
    estado: EstadoOrdenCatv
    origen: FilaOrdenCatv['origen']
    intentos: number
    error: string | null
    proximo_intento_en: string | null
    enviado_en: string | null
    aplicado_en: string | null
    solicitud_respaldo_id: number | null
    creada_en: string
}

export function vistaOrdenCatv(f: FilaOrdenCatv): VistaOrdenCatv {
    const abierta = f.estado === 'pendiente' || f.estado === 'en_curso'
    return {
        orden_id: Number(f.id),
        via: f.via,
        accion: f.accion,
        estado: f.estado,
        origen: f.origen,
        intentos: Number(f.intentos),
        error: f.error,
        proximo_intento_en: abierta ? iso(f.proximo_intento_en) : null,
        enviado_en: iso(f.enviado_en),
        aplicado_en: iso(f.aplicado_en),
        solicitud_respaldo_id: f.corte_manual_id === null ? null : Number(f.corte_manual_id),
        creada_en: new Date(f.created_at).toISOString(),
    }
}

export interface VistaCatvServicio {
    servicio_id: number
    /** el servicio tiene el componente `cable` (en un `mixto`, solo esa parte se corta aquí) */
    cable: boolean
    /** lo último que confirmó SmartOLT o el ACS; null = no se sabe */
    estado: EstadoCatv | null
    estado_en: string | null
    /** por dónde se cortaría ahora; null sin cable */
    via: ViaCatv | 'respaldo' | null
    /** con `via: respaldo`, por qué no hay corte remoto */
    causa_respaldo: CausaCorteManual | null
    /** el modelo de la ONU y si tiene la ruta TR-069 del CATV en el ACS */
    modelo: string | null
    modelo_con_ruta_acs: boolean
    ultima_orden: VistaOrdenCatv | null
    /** la solicitud de respaldo a Iris más nueva (o null) */
    respaldo: VistaCorteManual | null
    /** la última orden está `fallido` o `derivada` y no hay otra abierta */
    puede_reintentar: boolean
}

/** `GET /servicios/:id/catv`: solo lee Argos (no llama a SmartOLT ni al ACS). */
export async function catvDeServicio(servicioId: number): Promise<VistaCatvServicio> {
    const cliente = db.connection()
    const servicio = await servicioParaCorte(cliente, servicioId)
    const datos = await modeloDelServicio(servicioId, cliente)
    const ultima = ((await cliente
        .from(TABLA_CATV_ORDENES)
        .where('servicio_id', servicioId)
        .orderBy('id', 'desc')
        .first()) ?? null) as FilaOrdenCatv | null
    const respaldo = ((await cliente
        .from(TABLA_CORTES_MANUALES)
        .where('servicio_id', servicioId)
        .orderBy('id', 'desc')
        .first()) ?? null) as FilaCorteManual | null
    const cable = Boolean(servicio?.cable)
    const via = servicio && cable ? await resolverViaCatv(servicio, cliente) : null
    const modelo = datos?.smartolt_onu_tipo ?? datos?.modelo ?? null
    const conRuta = servicio ? Boolean(await modeloCatv(servicio.empresa_id, modelo, cliente)) : false
    return {
        servicio_id: servicioId,
        cable,
        estado: datos?.catv_estado ?? null,
        estado_en: iso(datos?.catv_estado_en),
        via: via?.via ?? null,
        causa_respaldo: via?.via === 'respaldo' ? via.causa : null,
        modelo,
        modelo_con_ruta_acs: conRuta,
        ultima_orden: ultima ? vistaOrdenCatv(ultima) : null,
        respaldo: respaldo ? vistaCorteManual(respaldo) : null,
        puede_reintentar: cable && (ultima?.estado === 'fallido' || ultima?.estado === 'derivada'),
    }
}

export interface VistaModeloCatv {
    id: number
    empresa_id: number
    modelo: string
    ruta: string
    valor_encendido: string
    valor_apagado: string
    tipo_valor: TipoValorTr069
    nota: string | null
    probado_en: string | null
    prueba_ok: boolean | null
    prueba_error: string | null
    /** el valor que leyó la última prueba */
    prueba_valor: string | null
    version: number
}

export function vistaModeloCatv(f: FilaModeloCatv): VistaModeloCatv {
    return {
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        modelo: f.modelo,
        ruta: f.ruta,
        valor_encendido: f.valor_encendido,
        valor_apagado: f.valor_apagado,
        tipo_valor: f.tipo_valor,
        nota: f.nota,
        probado_en: iso(f.probado_en),
        prueba_ok: f.prueba_ok,
        prueba_error: f.prueba_error,
        prueba_valor: f.prueba_valor,
        version: Number(f.version),
    }
}

/**
 * Modelo de la ONU de un equipo en SQL (alias `e` de `integraciones.equipos_servicio`), en minúsculas:
 * el tipo que dijo SmartOLT o el modelo guardado (clase de producto del ACS), igual que `resolverViaCatv`.
 */
export const SQL_MODELO_EQUIPO = `lower(btrim(coalesce(e.smartolt_onu_tipo, e.modelo)))`

/** Plan con el componente `cable` en SQL (alias `p`): tipo `cable` o `mixto` con `cable` (`capacidadesDe`). */
export const SQL_PLAN_CON_CABLE = `(p.tipo_servicio = 'cable' OR (p.tipo_servicio = 'mixto' AND 'cable' = ANY(p.componentes)))`

/**
 * Servicios de cable (con el componente `cable`, no retirados) de la empresa por modelo de ONU, en
 * minúsculas (◆8 del diseño «Configuración de TV»: «lo usan N servicios»).
 */
export async function serviciosCablePorModelo(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<Map<string, number>> {
    const filas = (await cliente
        .from('integraciones.equipos_servicio as e')
        .join('core.servicios as s', 's.id', 'e.servicio_id')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .where('s.empresa_id', empresaId)
        .whereNot('s.estado', 'retirado')
        .whereRaw(SQL_PLAN_CON_CABLE)
        .whereRaw(`${SQL_MODELO_EQUIPO} <> ''`)
        .groupByRaw(SQL_MODELO_EQUIPO)
        .select(cliente.raw(`${SQL_MODELO_EQUIPO} AS modelo`))
        .count('* as total')) as Array<{ modelo: string; total: string | number }>
    return new Map(filas.map((f) => [f.modelo, Number(f.total)]))
}

export interface VistaModeloCatvConUso extends VistaModeloCatv {
    /** servicios de cable no retirados de la empresa con una ONU de este modelo (los que se cortan con la ruta) */
    servicios_cable: number
}

/** Los modelos con ruta TR-069 del CATV de la empresa, por nombre, con cuántos servicios de cable lo usan. */
export async function modelosCatvDeEmpresa(empresaId: number): Promise<VistaModeloCatvConUso[]> {
    const filas = (await db
        .from(TABLA_MODELOS_CATV)
        .where('empresa_id', empresaId)
        .orderByRaw('lower(modelo)')) as FilaModeloCatv[]
    const uso = await serviciosCablePorModelo(empresaId)
    return filas.map((f) => ({
        ...vistaModeloCatv(f),
        servicios_cable: uso.get(f.modelo.trim().toLowerCase()) ?? 0,
    }))
}

export interface ModeloVistoAcs {
    /** clase de producto (`_ProductClass`) tal como la informa el ACS */
    modelo: string
    fabricante: string | null
    /** equipos de esa clase en el ACS (de la muestra leída) */
    equipos: number
    /** servicios de cable no retirados de la empresa con una ONU de ese modelo */
    servicios_cable: number
}

/**
 * Modelos que el ACS conoce y aún no tienen ruta del CATV en la empresa (◆9, pregunta 12): las clases de
 * producto de los equipos del ACS menos las que ya están en `acs_modelos_catv` (sin mayúsculas). Los
 * que más servicios de cable tienen van primero. `truncado`: el ACS tiene más equipos que la muestra.
 */
export async function modelosVistosSinRuta(
    empresaId: number,
    clases: Array<{ modelo: string; fabricante: string | null; equipos: number }>,
): Promise<ModeloVistoAcs[]> {
    const conRuta = new Set(
        (
            (await db.from(TABLA_MODELOS_CATV).where('empresa_id', empresaId).select('modelo')) as Array<{
                modelo: string
            }>
        ).map((f) => f.modelo.trim().toLowerCase()),
    )
    const uso = await serviciosCablePorModelo(empresaId)
    return clases
        .filter((c) => !conRuta.has(c.modelo.trim().toLowerCase()))
        .map((c) => ({ ...c, servicios_cable: uso.get(c.modelo.trim().toLowerCase()) ?? 0 }))
        .toSorted(
            (a, b) =>
                b.servicios_cable - a.servicios_cable ||
                b.equipos - a.equipos ||
                a.modelo.localeCompare(b.modelo),
        )
}
