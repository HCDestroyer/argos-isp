import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace equipos:worker`: equipos del cliente con SmartOLT y GenieACS (A6, contrato Iris 0.9.0
 * §12). Cola BullMQ `equipos`: aprovisionamientos (A32), cambios de Wi-Fi (A35) y, cada 30 s, todo
 * lo `en_proceso` con su reintento vencido. Lógica en `app/integraciones/equipos/` (acciones).
 */
export default class EquiposWorker extends BaseCommand {
    static commandName = 'equipos:worker'
    static description = 'Worker de equipos: aprovisiona ONT (SmartOLT) y configura routers (GenieACS)'

    static options: CommandOptions = {
        startApp: true,
        staysAlive: true,
    }

    async run() {
        const { iniciarWorkerEquipos } = await import('#integraciones/equipos/cola')
        const { cola, worker } = await iniciarWorkerEquipos()
        this.logger.info('equipos:worker escuchando la cola equipos')
        // equipos del cliente al día con el comodato (§10.15): grupo `equipos_cliente` del outbox
        const { EjecutorGrupo } = await import('#shared/eventos_bus')
        const { ConsumidorEquiposCliente, GRUPO_EQUIPOS_CLIENTE } =
            await import('#integraciones/equipos/consumidor_equipos_cliente')
        const equiposCliente = new EjecutorGrupo({
            grupo: GRUPO_EQUIPOS_CLIENTE,
            consumidores: [new ConsumidorEquiposCliente()],
        })
        equiposCliente.iniciar()
        const terminar = async () => {
            await equiposCliente.detener()
            await worker.close()
            await cola.close()
            await this.terminate()
        }
        process.once('SIGTERM', terminar)
        process.once('SIGINT', terminar)
    }
}
