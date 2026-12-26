import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace notify:worker`: procesa la cola de envíos de notificaciones (BullMQ), el cron de
 * recordatorios de pago, el cron mensual de particiones de `audit` y la vigilancia de crons de
 * billing, los códigos de acceso del portal (`portal-codigos`), y consume el grupo `notify` del bus de eventos (avisos a clientes y alertas internas). Corre como proceso aparte (servicio `worker` del docker-compose).
 * Lógica en `app/notify`.
 */
export default class NotifyWorker extends BaseCommand {
    static commandName = 'notify:worker'
    static description =
        'Worker de notificaciones: entrega envíos (correo, Telegram), recordatorios y particiones de audit'

    static options: CommandOptions = {
        startApp: true,
        staysAlive: true,
    }

    @flags.number({ description: 'Envíos en paralelo', default: 5 })
    declare concurrencia: number

    @flags.boolean({
        description: 'No correr los crons (recordatorios, particiones) en este proceso',
        default: false,
    })
    declare sinCron: boolean

    @flags.boolean({ description: 'No consumir el grupo notify del bus de eventos', default: false })
    declare sinEventos: boolean

    async run() {
        const { ColaEnviosBullmq, crearWorkerEnvios } = await import('#notify/cola')
        const { crearWorkerCron, programarCronRecordatorios } = await import('#notify/recordatorios')
        const { programarCronParticiones } = await import('#notify/particiones')
        const { programarCronVigilancia } = await import('#notify/vigilancia')
        const { programarCronAlmacenamiento } = await import('#monitoreo/cron_almacenamiento')
        const { programarCronRespaldos } = await import('#operacion/respaldos/cron')

        // Configuración de canales del panel: siembra desde el entorno (una vez), carga y escucha
        // invalidaciones de otros procesos.
        const { prepararConfiguracionNotify } = await import('#notify/arranque')
        await prepararConfiguracionNotify()

        const cola = new ColaEnviosBullmq()
        const workers = [crearWorkerEnvios(cola, { concurrencia: this.concurrencia })]
        this.logger.info(`notify:worker escuchando la cola ${cola.cola.name}`)

        // Códigos de acceso del portal pedidos por identificador (PORTAL-6, A5): se envían aquí, con la
        // configuración de canales ya cargada, y no dentro de la petición.
        const { crearWorkerCodigosPortal, NOMBRE_COLA_CODIGOS } = await import('#portal/cola_codigos')
        workers.push(crearWorkerCodigosPortal())
        this.logger.info(`notify:worker escuchando la cola ${NOMBRE_COLA_CODIGOS}`)

        const colaCron = this.sinCron ? null : await programarCronRecordatorios()
        if (colaCron) {
            await programarCronParticiones(colaCron)
            await programarCronVigilancia(colaCron)
            await programarCronAlmacenamiento(colaCron)
            await programarCronRespaldos(colaCron)
            workers.push(crearWorkerCron(cola))
            this.logger.info(
                `notify:worker con crons de recordatorios, particiones, vigilancia, almacenamiento y respaldos (${colaCron.name})`,
            )
        }

        // Grupo `notify` del bus de eventos (contrato en .claude/integration/contratos/eventos.md, A1)
        const { EjecutorGrupo } = await import('#shared/eventos_bus')
        const { ConsumidorNotify } = await import('#notify/consumidor')
        const { ConsumidorAlertas } = await import('#notify/consumidor_alertas')
        const { ConsumidorConfigNotify } = await import('#notify/consumidor_config')
        const grupo = this.sinEventos
            ? null
            : new EjecutorGrupo({
                  grupo: 'notify',
                  consumidores: [
                      new ConsumidorConfigNotify(),
                      new ConsumidorNotify(cola),
                      new ConsumidorAlertas(cola),
                  ],
              })
        if (grupo) {
            grupo.iniciar()
            this.logger.info(`notify:worker consumiendo el grupo ${grupo.grupo} de ${grupo.stream}`)
        }

        const terminar = async () => {
            await grupo?.detener()
            const { dejarDeEscuchar } = await import('#notify/configuracion')
            await dejarDeEscuchar()
            await Promise.all(workers.map((w) => w.close()))
            await colaCron?.close()
            await cola.cerrar()
            await this.terminate()
        }
        process.once('SIGTERM', terminar)
        process.once('SIGINT', terminar)
    }
}
