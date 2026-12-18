import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace nodo:worker`: llamadas Argos → Nodo (plataforma IPTV, `contratos/nodo-iptv.md` §4.1).
 * Cola BullMQ `nodo`: cada clave (servicio o plan) al confirmarse lo que la encoló y, cada 30 s, todo
 * lo pendiente con su reintento vencido. Puede correr en varias instancias. Lógica en
 * `app/integraciones/nodo/`.
 */
export default class NodoWorker extends BaseCommand {
    static commandName = 'nodo:worker'
    static description = 'Worker de Nodo (IPTV): entrega en orden y con reintentos las llamadas a Nodo'

    static options: CommandOptions = {
        startApp: true,
        staysAlive: true,
    }

    async run() {
        const { iniciarWorkerNodo } = await import('#integraciones/nodo/cola')
        const { cola, worker } = await iniciarWorkerNodo()
        this.logger.info('nodo:worker escuchando la cola nodo')
        const terminar = async () => {
            await worker.close()
            await cola.close()
            await this.terminate()
        }
        process.once('SIGTERM', terminar)
        process.once('SIGINT', terminar)
    }
}
