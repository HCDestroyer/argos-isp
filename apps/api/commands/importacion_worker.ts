import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace importacion:worker`: corridas del importador pedidas desde el panel (A6,
 * `contratos/importar-otros.md` §7). Cola BullMQ `importacion`: cada corrida con lock y, cada 30 s,
 * las que Redis perdió o cuyo worker murió. Lógica en `app/importacion/` (acciones e importador).
 */
export default class ImportacionWorker extends BaseCommand {
    static commandName = 'importacion:worker'
    static description = 'Worker de importación: corre las importaciones pedidas desde el panel'

    static options: CommandOptions = {
        startApp: true,
        staysAlive: true,
    }

    async run() {
        const { iniciarWorkerImportacion } = await import('#importacion/cola_corridas')
        const { cola, worker } = await iniciarWorkerImportacion()
        this.logger.info('importacion:worker escuchando la cola importacion')
        const terminar = async () => {
            await worker.close()
            await cola.close()
            await this.terminate()
        }
        process.once('SIGTERM', terminar)
        process.once('SIGINT', terminar)
    }
}
