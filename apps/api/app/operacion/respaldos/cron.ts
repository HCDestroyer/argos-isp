import type { Queue } from 'bullmq'
import { contextoSistema } from '#shared/contexto'
import SincronizarRespaldos, { type SalidaSincronizar } from '#operacion/actions/sincronizar_respaldos'

/**
 * Cron `sistema.sincronizar_respaldos` (fase E de respaldos): cada minuto en la cola de crons de notify
 * (`notify-cron`, `notify:worker`), como el del almacenamiento. Despacha el respaldo manual pedido y
 * registra lo que terminó el servicio `backup` (también el diario). BullMQ lo entrega a un solo worker y
 * la acción toma además un advisory lock: la lista del panel y el cron no se pisan.
 */
export const ID_RESPALDOS = 'respaldos'
export const CADA_MS_RESPALDOS = 60_000

export async function ejecutarSincronizarRespaldos(): Promise<SalidaSincronizar> {
    return new SincronizarRespaldos().execute({}, contextoSistema('cron'))
}

export async function programarCronRespaldos(cola: Queue, cadaMs = CADA_MS_RESPALDOS): Promise<void> {
    await cola.upsertJobScheduler(
        ID_RESPALDOS,
        { every: cadaMs },
        { name: ID_RESPALDOS, opts: { removeOnComplete: 24, removeOnFail: 100 } },
    )
}
