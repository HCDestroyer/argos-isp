import { DETALLE_EMPRESA_DEMO, esEmpresaDemo } from '#shared/empresa_demo'
import { randomUUID } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import { cifrar, descifrar } from '#shared/cifrado'
import { MASCARA } from '#shared/enmascarar'
import { limpiarTextoError } from '#shared/error_seguro'
import { TABLA_CONECTOR_NODO, conectorListo, configNodo } from '#integraciones/nodo/configuracion'
import { codigoProblema, leerStatus, llamarNodo, resumenRespuesta } from '#integraciones/nodo/http'

/**
 * Cola persistente de llamadas Argos → Nodo que cambian algo (`contratos/nodo-iptv.md` §3 y §4.1).
 *
 * - Cada llamada es una fila de `integraciones.nodo_envios`, escrita en la **misma transacción** que el
 *   cambio de Argos que la origina (como el outbox): si la acción se revierte, no sale nada.
 * - `webhook_id` (`X-Webhook-Id` = `Idempotency-Key`) es estable en todos los reintentos automáticos.
 * - Orden por `clave_orden` (`servicio:<id>` o `plan:<id>`) dentro de la empresa del conector: una llamada
 *   no sale mientras haya otra anterior de la misma clave pendiente. Un advisory lock por clave impide
 *   que dos workers (regla 14) trabajen la misma clave a la vez; `FOR UPDATE` por fila.
 * - Respuesta (§3, 0.4.1): 2xx → `enviado`; 408, 429 (respetando `Retry-After`), 5xx o sin conexión →
 *   reintento a 1 min, 5 min, 30 min, 2 h y 12 h y después `fallido`; otro 4xx → `rechazado` (con el
 *   `code` de Nodo), sin reintento automático. Los dos últimos quedan a la vista con «Reintentar»
 *   (`nodo.reintentar_envio`). Conector apagado al entregar → `descartado` (Nodo conserva el último
 *   estado y la conciliación de §8 lo corrige).
 * - La contraseña de TV va cifrada en `contrasena_cifrada`; el `cuerpo` guardado la lleva como `***` y
 *   solo se rellena en memoria al enviar. Las respuestas de Nodo se guardan sin la contraseña.
 * - Es infraestructura, como el relay del outbox: no escribe `audit.acciones` por entrega (la tabla es
 *   su bitácora); la acción de A1 que encola queda auditada.
 */

export const TABLA_ENVIOS_NODO = 'integraciones.nodo_envios'
export const TABLA_VERSIONES_NODO = 'integraciones.nodo_versiones'

/** Esperas antes de cada reintento (§3): 1 min, 5 min, 30 min, 2 h, 12 h. */
export const REINTENTOS_NODO_S = [60, 300, 1800, 7200, 43200] as const
/** Intentos totales: el primero más los cinco reintentos. */
export const INTENTOS_MAXIMOS_NODO = REINTENTOS_NODO_S.length + 1
/** Tope de `Retry-After` (lo mismo que el último reintento). */
const RETRY_AFTER_MAXIMO_S = 43200

export type OperacionNodo =
    'abonado_guardar' | 'abonado_estado' | 'abonado_credenciales' | 'abonado_eliminar' | 'paquete_guardar'

export type EstadoEnvioNodo = 'pendiente' | 'enviado' | 'rechazado' | 'fallido' | 'descartado'

export interface FilaEnvioNodo {
    id: number
    empresa_id: number
    operacion: OperacionNodo
    metodo: 'PUT' | 'POST' | 'DELETE'
    ruta: string
    clave_orden: string
    servicio_id: number | null
    plan_id: number | null
    version: number | string | null
    webhook_id: string
    cuerpo: string | null
    contrasena_cifrada: string | null
    estado: EstadoEnvioNodo
    intentos: number
    proximo_intento_en: Date | null
    ultimo_status: number | null
    ultimo_codigo: string | null
    ultimo_error: string | null
    enviado_en: Date | null
    reintentos_manuales: number
    request_id: string | null
    created_at: Date
    updated_at: Date
}

/** Lo que devuelve encolar una llamada. */
export interface EnvioEncolado {
    envio_id: number
    empresa_id: number
    webhook_id: string
    version: number | null
}

/** Dónde va la contraseña dentro del cuerpo de cada operación. */
const RUTA_CONTRASENA: Partial<Record<OperacionNodo, string[]>> = {
    abonado_guardar: ['credenciales', 'contrasena'],
    abonado_credenciales: ['contrasena'],
}

/** Siguiente `version` (monótona) del servicio o del plan, en la transacción del cambio. */
export async function siguienteVersionNodo(
    cliente: QueryClientContract,
    tipo: 'servicio' | 'plan',
    entidadId: number,
): Promise<number> {
    const r = (await cliente.rawQuery(
        `INSERT INTO ${TABLA_VERSIONES_NODO} (tipo, entidad_id, version) VALUES (?, ?, 1)
         ON CONFLICT (tipo, entidad_id)
         DO UPDATE SET version = ${TABLA_VERSIONES_NODO}.version + 1, updated_at = now()
         RETURNING version`,
        [tipo, entidadId],
    )) as { rows: Array<{ version: string | number }> }
    return Number(r.rows[0]!.version)
}

/** Última `version` mandada (0 si nunca). */
export async function versionActualNodo(
    tipo: 'servicio' | 'plan',
    entidadId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<number> {
    const fila = (await cliente
        .from(TABLA_VERSIONES_NODO)
        .where({ tipo, entidad_id: entidadId })
        .select('version')
        .first()) as { version: string | number } | null
    return fila ? Number(fila.version) : 0
}

export interface NuevoEnvioNodo {
    empresaId: number
    operacion: OperacionNodo
    metodo: 'PUT' | 'POST' | 'DELETE'
    ruta: string
    claveOrden: string
    servicioId: number | null
    planId: number | null
    version: number | null
    /** cuerpo JSON; la contraseña, si la hay, va aparte en `contrasena` */
    cuerpo: Record<string, unknown> | null
    contrasena?: string | null
    requestId?: string | null
}

function fijarEn(objeto: Record<string, unknown>, ruta: string[], valor: unknown) {
    let actual = objeto
    for (const parte of ruta.slice(0, -1)) {
        const siguiente = actual[parte]
        if (!siguiente || typeof siguiente !== 'object') return
        actual = siguiente as Record<string, unknown>
    }
    actual[ruta.at(-1)!] = valor
}

/** Registra una llamada en la cola, en la transacción del llamador. */
export async function insertarEnvioNodo(
    trx: TransactionClientContract,
    e: NuevoEnvioNodo,
): Promise<EnvioEncolado> {
    const ruta = RUTA_CONTRASENA[e.operacion]
    let cuerpo: string | null = null
    if (e.cuerpo) {
        const copia = structuredClone(e.cuerpo)
        if (ruta && e.contrasena) fijarEn(copia, ruta, MASCARA)
        cuerpo = JSON.stringify(copia)
    }
    const webhookId = randomUUID()
    const [fila] = (await trx
        .table(TABLA_ENVIOS_NODO)
        .insert({
            empresa_id: e.empresaId,
            operacion: e.operacion,
            metodo: e.metodo,
            ruta: e.ruta,
            clave_orden: e.claveOrden,
            servicio_id: e.servicioId,
            plan_id: e.planId,
            version: e.version,
            webhook_id: webhookId,
            cuerpo,
            contrasena_cifrada: e.contrasena ? cifrar(e.contrasena) : null,
            request_id: e.requestId ?? null,
        })
        .returning('id')) as Array<{ id: number } | number>
    const id = typeof fila === 'object' ? fila.id : fila
    return { envio_id: Number(id), empresa_id: e.empresaId, webhook_id: webhookId, version: e.version }
}

/** Cuerpo listo para mandar (con la contraseña en claro) y la contraseña para ocultarla de respuestas. */
function cuerpoParaEnviar(envio: FilaEnvioNodo): { cuerpo: string | null; contrasena: string | null } {
    if (!envio.cuerpo) return { cuerpo: null, contrasena: null }
    const ruta = RUTA_CONTRASENA[envio.operacion]
    if (!ruta || !envio.contrasena_cifrada) return { cuerpo: envio.cuerpo, contrasena: null }
    const contrasena = descifrar(envio.contrasena_cifrada)
    const objeto = JSON.parse(envio.cuerpo) as Record<string, unknown>
    fijarEn(objeto, ruta, contrasena)
    return { cuerpo: JSON.stringify(objeto), contrasena }
}

export type ResultadoPaso = EstadoEnvioNodo | 'ocupado' | 'vacio' | 'espera'

export interface ResultadoClaveNodo {
    enviados: number
    rechazados: number
    fallidos: number
    descartados: number
    /** quedó esperando su reintento (o la clave la tenía otro worker) */
    detenida: 'reintento' | 'ocupada' | 'espera' | null
}

/**
 * Entrega en orden las llamadas pendientes de una clave (`servicio:<id>` o `plan:<id>`) de la empresa,
 * hasta que se vacía o una queda esperando su reintento. Cada paso es su propia transacción con el
 * advisory lock de la clave (si otro worker la tiene, se omite: ese worker la sigue).
 */
export async function procesarClaveNodo(
    empresaId: number,
    clave: string,
    opciones: { ahora?: Date } = {},
): Promise<ResultadoClaveNodo> {
    const resultado: ResultadoClaveNodo = {
        enviados: 0,
        rechazados: 0,
        fallidos: 0,
        descartados: 0,
        detenida: null,
    }
    for (let paso = 0; paso < 200; paso++) {
        const r = await pasoClave(empresaId, clave, opciones.ahora ?? new Date())
        if (r === 'enviado') resultado.enviados++
        else if (r === 'rechazado') resultado.rechazados++
        else if (r === 'fallido') resultado.fallidos++
        else if (r === 'descartado') resultado.descartados++
        else {
            if (r === 'pendiente') resultado.detenida = 'reintento'
            else if (r === 'ocupado') resultado.detenida = 'ocupada'
            else if (r === 'espera') resultado.detenida = 'espera'
            break
        }
    }
    return resultado
}

async function pasoClave(empresaId: number, clave: string, ahora: Date): Promise<ResultadoPaso> {
    return db.transaction(async (trx) => {
        const { rows } = (await trx.rawQuery('SELECT pg_try_advisory_xact_lock(hashtext(?)) AS ok', [
            `nodo:${empresaId}:${clave}`,
        ])) as { rows: Array<{ ok: boolean }> }
        if (!rows[0]?.ok) return 'ocupado'
        const envio = (await trx
            .from(TABLA_ENVIOS_NODO)
            .where({ empresa_id: empresaId, clave_orden: clave, estado: 'pendiente' })
            .orderBy('id')
            .forUpdate()
            .first()) as FilaEnvioNodo | null
        if (!envio) return 'vacio'
        if (envio.proximo_intento_en && new Date(envio.proximo_intento_en).getTime() > ahora.getTime()) {
            return 'espera'
        }
        return entregar(trx, envio, ahora)
    })
}

async function entregar(
    trx: TransactionClientContract,
    envio: FilaEnvioNodo,
    ahora: Date,
): Promise<EstadoEnvioNodo> {
    // empresa de demostración (`#shared/empresa_demo`): a Nodo no sale nada; queda `descartado`
    if (await esEmpresaDemo(envio.empresa_id, trx)) {
        await trx.from(TABLA_ENVIOS_NODO).where('id', envio.id).update({
            estado: 'descartado',
            proximo_intento_en: null,
            ultimo_error: DETALLE_EMPRESA_DEMO,
            updated_at: ahora,
        })
        return 'descartado'
    }
    const config = await configNodo(envio.empresa_id, trx)
    if (!conectorListo(config)) {
        await trx.from(TABLA_ENVIOS_NODO).where('id', envio.id).update({
            estado: 'descartado',
            proximo_intento_en: null,
            ultimo_error: 'Conector con Nodo apagado o incompleto al entregar',
            updated_at: ahora,
        })
        return 'descartado'
    }

    const { cuerpo, contrasena } = cuerpoParaEnviar(envio)
    const respuesta = await llamarNodo(config, {
        metodo: envio.metodo,
        ruta: envio.ruta,
        cuerpo,
        webhookId: envio.webhook_id,
    })
    const intentos = envio.intentos + 1
    const cambios: Record<string, unknown> = { intentos, updated_at: ahora }
    let lectura: 'entregado' | 'reintentar' | 'rechazado'
    let retryAfterS: number | null = null
    if (respuesta.tipo === 'sin_conexion') {
        lectura = 'reintentar'
        Object.assign(cambios, { ultimo_status: null, ultimo_codigo: null, ultimo_error: respuesta.error })
    } else {
        lectura = leerStatus(respuesta.status)
        retryAfterS = respuesta.retryAfterS
        Object.assign(cambios, {
            ultimo_status: respuesta.status,
            ultimo_codigo: lectura === 'entregado' ? null : codigoProblema(respuesta.json),
            ultimo_error:
                lectura === 'entregado'
                    ? null
                    : limpiarTextoError(resumenRespuesta(respuesta.status, respuesta.texto, [contrasena])),
        })
    }

    let estado: EstadoEnvioNodo
    if (lectura === 'entregado') {
        estado = 'enviado'
        Object.assign(cambios, { estado, enviado_en: ahora, proximo_intento_en: null })
    } else if (lectura === 'rechazado') {
        estado = 'rechazado'
        Object.assign(cambios, { estado, proximo_intento_en: null })
        logger.warn(
            {
                envio_id: envio.id,
                empresa_id: envio.empresa_id,
                operacion: envio.operacion,
                status: cambios.ultimo_status,
            },
            'nodo: llamada rechazada por Nodo',
        )
    } else if (intentos >= INTENTOS_MAXIMOS_NODO) {
        estado = 'fallido'
        Object.assign(cambios, { estado, proximo_intento_en: null })
        logger.warn(
            { envio_id: envio.id, empresa_id: envio.empresa_id, operacion: envio.operacion },
            'nodo: llamada fallida tras todos los reintentos',
        )
    } else {
        estado = 'pendiente'
        const espera =
            retryAfterS !== null
                ? Math.min(Math.max(retryAfterS, 1), RETRY_AFTER_MAXIMO_S)
                : REINTENTOS_NODO_S[intentos - 1]!
        cambios.proximo_intento_en = new Date(ahora.getTime() + espera * 1000)
    }
    await trx.from(TABLA_ENVIOS_NODO).where('id', envio.id).update(cambios)
    return estado
}

/**
 * «Todo lo pendiente hasta ahora» (regla 6): cada clave con alguna llamada pendiente vencida se
 * entrega en orden. Lo corre el job repetible `pendientes` de la cola `nodo` y las pruebas.
 */
export async function procesarPendientesNodo(
    opciones: { ahora?: Date; limite?: number } = {},
): Promise<{ claves: number } & Omit<ResultadoClaveNodo, 'detenida'>> {
    const ahora = opciones.ahora ?? new Date()
    const claves = (await db
        .from(TABLA_ENVIOS_NODO)
        .where('estado', 'pendiente')
        .whereRaw(`date_trunc('milliseconds', proximo_intento_en) <= ?`, [ahora])
        .groupBy('empresa_id', 'clave_orden')
        .orderByRaw('min(id)')
        .limit(opciones.limite ?? 200)
        .select('empresa_id', 'clave_orden')) as Array<{ empresa_id: number | string; clave_orden: string }>
    const total = { claves: claves.length, enviados: 0, rechazados: 0, fallidos: 0, descartados: 0 }
    for (const c of claves) {
        const r = await procesarClaveNodo(Number(c.empresa_id), c.clave_orden, { ahora })
        total.enviados += r.enviados
        total.rechazados += r.rechazados
        total.fallidos += r.fallidos
        total.descartados += r.descartados
    }
    return total
}

// ── Lectura para el panel ─────────────────────────────────────────────────────────────────────

export interface VistaEnvioNodo {
    id: number
    empresa_id: number
    operacion: OperacionNodo
    metodo: string
    ruta: string
    servicio_id: number | null
    plan_id: number | null
    version: number | null
    webhook_id: string
    /** el cuerpo mandado, con la contraseña como `***` */
    cuerpo: Record<string, unknown> | null
    estado: EstadoEnvioNodo
    intentos: number
    proximo_intento_en: string | null
    ultimo_status: number | null
    ultimo_codigo: string | null
    ultimo_error: string | null
    enviado_en: string | null
    reintentos_manuales: number
    /** se puede volver a mandar con «Reintentar» */
    reintentable: boolean
    created_at: string
}

const iso = (valor: Date | null) => (valor ? new Date(valor).toISOString() : null)

export function vistaEnvio(fila: FilaEnvioNodo): VistaEnvioNodo {
    let cuerpo: Record<string, unknown> | null = null
    try {
        cuerpo = fila.cuerpo ? (JSON.parse(fila.cuerpo) as Record<string, unknown>) : null
    } catch {
        cuerpo = null
    }
    return {
        id: Number(fila.id),
        empresa_id: Number(fila.empresa_id),
        operacion: fila.operacion,
        metodo: fila.metodo,
        ruta: fila.ruta,
        servicio_id: fila.servicio_id === null ? null : Number(fila.servicio_id),
        plan_id: fila.plan_id === null ? null : Number(fila.plan_id),
        version: fila.version === null ? null : Number(fila.version),
        webhook_id: fila.webhook_id,
        cuerpo,
        estado: fila.estado,
        intentos: fila.intentos,
        proximo_intento_en: iso(fila.proximo_intento_en),
        ultimo_status: fila.ultimo_status,
        ultimo_codigo: fila.ultimo_codigo,
        ultimo_error: fila.ultimo_error,
        enviado_en: iso(fila.enviado_en),
        reintentos_manuales: fila.reintentos_manuales,
        reintentable: fila.estado === 'rechazado' || fila.estado === 'fallido',
        created_at: new Date(fila.created_at).toISOString(),
    }
}

/** Cuántas llamadas hay pendientes, rechazadas y fallidas en la empresa (para el panel). */
export async function resumenEnviosNodo(
    empresaId: number,
    cliente: QueryClientContract = db.connection(),
): Promise<{ pendientes: number; rechazados: number; fallidos: number }> {
    const filas = (await cliente
        .from(TABLA_ENVIOS_NODO)
        .where('empresa_id', empresaId)
        .whereIn('estado', ['pendiente', 'rechazado', 'fallido'])
        .groupBy('estado')
        .select('estado')
        .count('* as total')) as Array<{ estado: EstadoEnvioNodo; total: string | number }>
    const de = (e: EstadoEnvioNodo) => Number(filas.find((f) => f.estado === e)?.total ?? 0)
    return { pendientes: de('pendiente'), rechazados: de('rechazado'), fallidos: de('fallido') }
}

/** Conectores listos por URL distinta (uno por Nodo, el de menor empresa): destino de un plan compartido. */
export async function conectoresPorNodo(cliente: QueryClientContract): Promise<number[]> {
    const filas = (await cliente
        .from(TABLA_CONECTOR_NODO)
        .where('activo', true)
        .whereNotNull('url_base')
        .whereNotNull('token_cifrado')
        .whereNotNull('secreto_salida_cifrado')
        .groupByRaw('lower(url_base)')
        .select(cliente.raw('min(empresa_id) AS empresa_id'))) as Array<{ empresa_id: number | string }>
    return filas.map((f) => Number(f.empresa_id)).toSorted((a, b) => a - b)
}
