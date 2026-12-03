import { randomUUID } from 'node:crypto'
import { Queue } from 'bullmq'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import type { Actor } from '#shared/contexto'
import { contextoMovimiento } from '#network/red_acceso/movimientos'
import MoverServicioPuntoAcceso from '#network/actions/mover_servicio_punto_acceso'
import CerrarMovimientoPuntoAcceso from '#network/actions/cerrar_movimiento_punto_acceso'

/**
 * Job de mover un punto de acceso a otro router (`contratos/antenas.md` §8). Corre en la cola del núcleo
 * (`core-cron`, `node ace eventos:relay`) como el cron `puntos_acceso_movimientos`: cada 30 s y, además,
 * en cuanto se acepta un movimiento (`encolarMovimientos`). Procesa «todo lo pendiente hasta ahora»:
 * cada movimiento `en_curso`, con un advisory lock por punto de acceso (otra instancia lo omite). Cada
 * servicio va en su propia transacción (`puntos_acceso.mover_servicio`): reanudable e idempotente, un
 * servicio ya movido no se vuelve a editar.
 */

export const NOMBRE_JOB_MOVIMIENTOS = 'puntos_acceso_movimientos'
const LOCK_MOVIMIENTO = 4171

let cola: Queue | null = null

/** Despierta al worker. Sin Redis (o en pruebas) no pasa nada: el cron lo toma igual. */
export async function encolarMovimientos(): Promise<void> {
    if (process.env.MOVIMIENTOS_SIN_COLA === 'true') return
    try {
        cola ??= new Queue('core-cron', {
            connection: {
                host: env.get('REDIS_HOST') ?? '127.0.0.1',
                port: env.get('REDIS_PORT') ?? 6379,
                password: env.get('REDIS_PASSWORD') || undefined,
                maxRetriesPerRequest: null,
            },
            prefix: env.get('COLAS_PREFIJO') ?? 'argosisp',
        })
        await cola.add(
            NOMBRE_JOB_MOVIMIENTOS,
            {},
            {
                jobId: `${NOMBRE_JOB_MOVIMIENTOS}-${randomUUID()}`,
                removeOnComplete: { count: 100 },
                removeOnFail: { count: 500 },
            },
        )
    } catch (error) {
        logger.warn({ err: error }, 'No se pudo encolar el movimiento de punto de acceso; lo toma el cron')
    }
}

/** Cierra la cola abierta por `encolarMovimientos` (al apagar o en pruebas). */
export async function cerrarColaMovimientos(): Promise<void> {
    if (cola) await cola.close()
    cola = null
}

export interface ResultadoMovimiento {
    movimiento_id: number
    estado: string
    movidos: number
    fallidos: number
}

/** Lleva un movimiento hasta el final (worker, cron y pruebas). null si otra instancia lo tiene. */
export async function procesarMovimiento(id: number): Promise<ResultadoMovimiento | null> {
    const mov = (await db
        .from('network.puntos_acceso_movimientos')
        .where('id', id)
        .select('id', 'punto_acceso_id', 'estado', 'actor', 'request_id', 'empresa_activa_id')
        .first()) as {
        id: number
        punto_acceso_id: number
        estado: string
        actor: Actor
        request_id: string | null
        empresa_activa_id: number | null
    } | null
    if (!mov) return null
    return db.transaction(async (trx) => {
        const { rows } = (await trx.rawQuery('SELECT pg_try_advisory_xact_lock(?, ?) AS ok', [
            LOCK_MOVIMIENTO,
            Number(mov.punto_acceso_id),
        ])) as { rows: Array<{ ok: boolean }> }
        if (!rows[0]?.ok) return null
        const ctx = contextoMovimiento({ ...mov, id: Number(mov.id) })
        let movidos = 0
        let fallidos = 0
        if (mov.estado === 'en_curso') {
            const pendientes = (await db
                .from('network.puntos_acceso_movimientos_servicios')
                .where('movimiento_id', id)
                .where('resultado', 'pendiente')
                .orderBy('servicio_id')
                .select('servicio_id')) as Array<{ servicio_id: number }>
            for (const p of pendientes) {
                const r = await new MoverServicioPuntoAcceso().execute(
                    { movimiento_id: id, servicio_id: Number(p.servicio_id) },
                    ctx,
                )
                if (r.resultado === 'movido') movidos += 1
                else fallidos += 1
            }
        }
        const cierre = await new CerrarMovimientoPuntoAcceso().execute({ id }, ctx)
        return { movimiento_id: id, estado: cierre.estado, movidos, fallidos }
    })
}

/** «Todo lo pendiente hasta ahora» (regla 6): cada movimiento `en_curso`. */
export async function procesarMovimientosPuntos(): Promise<{
    movimientos: number
    movidos: number
    fallidos: number
}> {
    const abiertos = (await db
        .from('network.puntos_acceso_movimientos')
        .where('estado', 'en_curso')
        .orderBy('id')
        .limit(20)
        .select('id')) as Array<{ id: number }>
    let movidos = 0
    let fallidos = 0
    for (const m of abiertos) {
        const r = await procesarMovimiento(Number(m.id))
        movidos += r?.movidos ?? 0
        fallidos += r?.fallidos ?? 0
    }
    return { movimientos: abiertos.length, movidos, fallidos }
}
