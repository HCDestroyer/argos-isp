import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
import { contextoSistema } from '#shared/contexto'
import { mensajeErrorSeguro } from '#shared/error_seguro'
import { Problema } from '#shared/errores'
import type { AbonadoCalculado } from '#core/iptv'
import type { AbonadoLeidoNodo } from '#integraciones/nodo/cliente'
import { NodoNoDisponible, NodoRechazo } from '#integraciones/nodo/http'
import { TABLA_CONECTOR_NODO } from '#integraciones/nodo/configuracion'

/**
 * Conciliación Argos → Nodo (`contratos/nodo-iptv.md` 0.4.5 §8): lo que no es la acción
 * (`actions/conciliar_nodo.ts`): la comparación de un abonado, la vista de una corrida y el cron
 * nocturno con su lock.
 */

export const TABLA_CONCILIACIONES_NODO = 'integraciones.nodo_conciliaciones'

/** Espacio de los advisory locks de la conciliación (`pg_try_advisory_xact_lock(4115, hashtext(…))`). */
export const LOCK_CONCILIAR_NODO = 4115
/** Nombre del lock de la corrida programada completa (todas las empresas). */
export const LOCK_CRON_CONCILIAR_NODO = 'conciliar'

/** Ejemplos que guarda una corrida (los primeros de cada resultado distinto de `igual`). */
export const EJEMPLOS_MAXIMOS = 20

export type ResultadoServicio =
    'igual' | 'reenviado' | 'creado' | 'en_cola' | 'contrasena_en_nodo' | 'fallido' | 'solo_en_nodo'

export interface EjemploConciliacion {
    servicio_id: number
    resultado: Exclude<ResultadoServicio, 'igual'>
    /** campos que difieren (`estado`, `aviso_mora`, `plan_id`, `nombre`, `contacto`, `zona`, `no_existe`) */
    diferencias: string[]
    /** `code` de Nodo o el error, sin secretos */
    detalle: string | null
}

export interface FilaConciliacionNodo {
    id: number
    empresa_id: number
    origen: 'programado' | 'manual'
    estado: 'completa' | 'con_fallos'
    revisados: number
    iguales: number
    reenviados: number
    creados: number
    en_cola: number
    contrasena_en_nodo: number
    fallidos: number
    solo_en_nodo: number
    ejemplos: EjemploConciliacion[] | string
    usuario_id: number | null
    request_id: string | null
    iniciada_en: Date
    terminada_en: Date
    created_at: Date
}

export interface VistaConciliacionNodo {
    id: number
    empresa_id: number
    origen: 'programado' | 'manual'
    /** `con_fallos`: Nodo no respondió o rechazó la lectura de algún servicio */
    estado: 'completa' | 'con_fallos'
    revisados: number
    iguales: number
    /** se volvió a encolar el estado completo (incluye los `creados`) */
    reenviados: number
    /** servicios con IPTV de antes de las credenciales de TV: se les crearon y se dieron de alta */
    creados: number
    /** tenían una llamada pendiente en la cola: la cola los pone al día */
    en_cola: number
    /** Nodo no los tiene y la contraseña la puso Nodo: no se reenvían (hace falta «Restablecer») */
    contrasena_en_nodo: number
    fallidos: number
    /** servicios eliminados en Argos que Nodo aún tiene: no se tocan */
    solo_en_nodo: number
    ejemplos: EjemploConciliacion[]
    usuario_id: number | null
    iniciada_en: string
    terminada_en: string
}

export function vistaConciliacion(f: FilaConciliacionNodo): VistaConciliacionNodo {
    const ejemplos = typeof f.ejemplos === 'string' ? JSON.parse(f.ejemplos) : f.ejemplos
    return {
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        origen: f.origen,
        estado: f.estado,
        revisados: Number(f.revisados),
        iguales: Number(f.iguales),
        reenviados: Number(f.reenviados),
        creados: Number(f.creados),
        en_cola: Number(f.en_cola),
        contrasena_en_nodo: Number(f.contrasena_en_nodo),
        fallidos: Number(f.fallidos),
        solo_en_nodo: Number(f.solo_en_nodo),
        ejemplos: (ejemplos ?? []) as EjemploConciliacion[],
        usuario_id: f.usuario_id === null ? null : Number(f.usuario_id),
        iniciada_en: new Date(f.iniciada_en).toISOString(),
        terminada_en: new Date(f.terminada_en).toISOString(),
    }
}

/** Plan con IPTV en SQL (igual que `conIptv`): tipo `iptv` o `mixto` con el componente `iptv`. */
export const SQL_PLAN_CON_IPTV = `(p.tipo_servicio = 'iptv' OR (p.tipo_servicio = 'mixto' AND 'iptv' = ANY(p.componentes)))`

/**
 * Servicios que se concilian en la empresa, en orden de id: los de plan con IPTV que no están
 * retirados, más los que tienen credenciales de TV (`core.servicios_iptv`) aunque estén retirados o
 * su plan ya no tenga IPTV (Nodo debe tenerlos en `baja`). Un retirado sin credenciales nunca llegó a
 * Nodo: no entra (no se le da de alta).
 */
export async function serviciosAConciliar(
    cliente: QueryClientContract,
    empresaId: number,
): Promise<Array<{ id: number; con_fila: boolean }>> {
    const filas = (await cliente
        .from('core.servicios as s')
        .join('network.planes as p', 'p.id', 's.plan_id')
        .leftJoin('core.servicios_iptv as si', 'si.servicio_id', 's.id')
        .where('s.empresa_id', empresaId)
        .where((q) =>
            q
                .whereNotNull('si.servicio_id')
                .orWhere((r) => r.whereRaw(SQL_PLAN_CON_IPTV).whereNot('s.estado', 'retirado')),
        )
        .orderBy('s.id')
        .select('s.id', cliente.raw('(si.servicio_id IS NOT NULL) AS con_fila'))) as Array<{
        id: number | string
        con_fila: boolean
    }>
    return filas.map((f) => ({ id: Number(f.id), con_fila: Boolean(f.con_fila) }))
}

/**
 * Servicios que alguna vez llegaron al Nodo de la empresa (tienen llamadas en la cola) y ya no existen
 * en Argos (eliminados sin historial: salió un `DELETE`). Si Nodo aún los tiene, son «solo en Nodo»:
 * se cuentan y no se tocan.
 */
export async function serviciosEliminadosConNodo(
    cliente: QueryClientContract,
    empresaId: number,
): Promise<number[]> {
    const filas = (await cliente
        .from('integraciones.nodo_envios as e')
        .where('e.empresa_id', empresaId)
        .whereNotNull('e.servicio_id')
        .whereNotExists((q) => q.from('core.servicios as s').whereRaw('s.id = e.servicio_id'))
        .distinct('e.servicio_id')
        .orderBy('e.servicio_id')) as Array<{ servicio_id: number | string }>
    return filas.map((f) => Number(f.servicio_id))
}

/** El servicio tiene una llamada a Nodo pendiente: la cola lo pondrá al día. */
export async function tieneEnvioPendiente(
    cliente: QueryClientContract,
    servicioId: number,
): Promise<boolean> {
    const fila = await cliente
        .from('integraciones.nodo_envios')
        .where({ servicio_id: servicioId, estado: 'pendiente' })
        .select('id')
        .first()
    return Boolean(fila)
}

const vacio = (v: unknown) => v === null || v === undefined || v === ''

/**
 * Campos en que Nodo difiere de lo que Argos espera. Solo se comparan los que Nodo devuelve (lo que no
 * trae no cuenta como diferencia). Con `baja` esperada solo importa el estado.
 */
export function diferenciasAbonado(esperado: AbonadoCalculado, enNodo: AbonadoLeidoNodo): string[] {
    const estado = esperado.con_iptv ? esperado.estado : 'baja'
    const mora = estado === 'baja' ? false : esperado.aviso_mora
    const diferencias: string[] = []
    if (enNodo.estado !== undefined && enNodo.estado !== estado) diferencias.push('estado')
    if (estado === 'baja') return diferencias
    if (enNodo.aviso_mora !== undefined && Boolean(enNodo.aviso_mora) !== mora) {
        diferencias.push('aviso_mora')
    }
    if (
        enNodo.plan_id !== undefined &&
        enNodo.plan_id !== null &&
        Number(enNodo.plan_id) !== esperado.datos.plan_id
    ) {
        diferencias.push('plan_id')
    }
    if (typeof enNodo.nombre === 'string' && enNodo.nombre !== esperado.datos.nombre) {
        diferencias.push('nombre')
    }
    const contacto = enNodo.contacto
    if (contacto && typeof contacto === 'object' && !Array.isArray(contacto)) {
        const c = contacto as Record<string, unknown>
        const esperadoContacto = esperado.datos.contacto as Record<string, string | null>
        const distinto = Object.keys(esperadoContacto).some(
            (k) => k in c && !(vacio(c[k]) && vacio(esperadoContacto[k])) && c[k] !== esperadoContacto[k],
        )
        if (distinto) diferencias.push('contacto')
    }
    if (enNodo.zona !== undefined) {
        const zona = enNodo.zona as { id?: unknown } | null
        const idNodo = zona && typeof zona === 'object' && 'id' in zona ? Number(zona.id) : null
        if (idNodo !== (esperado.datos.zona?.id ?? null)) diferencias.push('zona')
    }
    return diferencias
}

/** Texto corto de un error de lectura a Nodo, sin secretos. */
export function detalleError(error: unknown): string {
    if (error instanceof NodoRechazo) return `${error.codigoNodo ?? `HTTP ${error.statusNodo}`}`
    if (error instanceof NodoNoDisponible) return `nodo_no_disponible: ${error.message}`.slice(0, 300)
    if (error instanceof Problema) return error.message.slice(0, 300)
    return mensajeErrorSeguro(error).slice(0, 300)
}

/** Toma el lock de conciliación de `nombre` en la transacción, sin esperar. */
export async function tomarLockConciliacion(
    trx: TransactionClientContract,
    nombre: string,
): Promise<boolean> {
    const { rows } = (await trx.rawQuery('SELECT pg_try_advisory_xact_lock(?, hashtext(?)) AS ok', [
        LOCK_CONCILIAR_NODO,
        nombre,
    ])) as { rows: Array<{ ok: boolean }> }
    return Boolean(rows[0]?.ok)
}

/** Empresas con el conector encendido y completo, en orden de id. */
export async function empresasConConector(cliente: QueryClientContract = db.connection()): Promise<number[]> {
    const filas = (await cliente
        .from(TABLA_CONECTOR_NODO)
        .where('activo', true)
        .whereNotNull('url_base')
        .whereNotNull('token_cifrado')
        .whereNotNull('secreto_salida_cifrado')
        .orderBy('empresa_id')
        .select('empresa_id')) as Array<{ empresa_id: number | string }>
    return filas.map((f) => Number(f.empresa_id))
}

/**
 * Cron nocturno (`nodo.conciliar`, cola `nodo`): una corrida por empresa con el conector encendido.
 * Lock de toda la vuelta (regla 14): si otra instancia la corre, `{ omitido: true }`. Cada empresa
 * corre además con su propio lock (`ConciliarNodo`), por si alguien pulsó «Conciliar ahora».
 * Un error en una empresa no detiene a las demás.
 */
export async function conciliarNodoProgramado(
    datos: { origen?: 'programado' | 'manual'; usuario_id?: number | null; request_id?: string | null } = {},
): Promise<{
    omitido: boolean
    resultado?: Array<VistaConciliacionNodo | { empresa_id: number; error: string }>
}> {
    const { default: ConciliarNodo } = await import('#integraciones/nodo/actions/conciliar_nodo')
    const trx = await db.transaction()
    try {
        if (!(await tomarLockConciliacion(trx, LOCK_CRON_CONCILIAR_NODO))) {
            await trx.rollback()
            return { omitido: true }
        }
        const resultado: Array<VistaConciliacionNodo | { empresa_id: number; error: string }> = []
        for (const empresaId of await empresasConConector()) {
            try {
                const corrida = await new ConciliarNodo().execute(
                    { empresa_id: empresaId, origen: datos.origen ?? 'programado', programada: true },
                    contextoSistema('cron', datos.request_id ?? `nodo-conciliar-${Date.now()}-${empresaId}`),
                )
                if (corrida) resultado.push(corrida)
            } catch (error) {
                logger.warn(
                    { err: error, empresa_id: empresaId },
                    'nodo: la conciliación de una empresa falló',
                )
                resultado.push({ empresa_id: empresaId, error: detalleError(error) })
            }
        }
        await trx.commit()
        return { omitido: false, resultado }
    } catch (error) {
        if (!trx.isCompleted) await trx.rollback()
        throw error
    }
}
