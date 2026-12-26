import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace directorio:servidor_uid --regenerar | --adoptar` (contrato Iris 0.20.0 §16.9): cuando la base
 * trae otro `servidor_uid` que la marca de esta máquina (una base restaurada en otra máquina), el
 * directorio no se expone (`503 uid_por_confirmar`) hasta que un admin elige:
 *
 * - `--regenerar`: es una copia (uid nuevo, se revocan las credenciales de directorio, se reescribe la marca).
 * - `--adoptar`: es el mismo servidor en otra máquina (la marca toma el uid de la base).
 *
 * Sin opción, muestra el uid de la base, el de la marca y su estado. Llama a la acción
 * `directorio.confirmar_servidor_uid` (actor `sistema`, canal `consola`). El restaurador (`argosisp
 * restaurar`, A6) pregunta lo mismo y llama a este comando.
 */
export default class DirectorioServidorUid extends BaseCommand {
    static commandName = 'directorio:servidor_uid'
    static description = 'Muestra o confirma el servidor_uid de esta instalación (--regenerar | --adoptar)'

    static options: CommandOptions = {
        startApp: true,
    }

    @flags.boolean({ description: 'Es una copia: uid nuevo y se revocan las credenciales de directorio' })
    declare regenerar?: boolean

    @flags.boolean({ description: 'Es el mismo servidor en otra máquina: la marca toma el uid de la base' })
    declare adoptar?: boolean

    async run() {
        const { estadoUidInstalacion, rutaMarcaInstalacion } = await import('#core/directorio/ajustes')
        if (this.regenerar && this.adoptar) {
            this.logger.error('Elige solo una: --regenerar o --adoptar')
            this.exitCode = 1
            return
        }
        if (!this.regenerar && !this.adoptar) {
            const estado = await estadoUidInstalacion()
            this.logger.info(`servidor_uid de la base: ${estado.uid}`)
            this.logger.info(
                `marca de la máquina (${rutaMarcaInstalacion()}): ${estado.marca ?? 'sin marca'}`,
            )
            this.logger.info(`estado: ${estado.estado}`)
            return
        }
        const { default: CambiarServidorUid } = await import('#core/directorio/actions/cambiar_servidor_uid')
        const { contextoSistema } = await import('#shared/contexto')
        const salida = await new CambiarServidorUid().execute(
            { modo: this.regenerar ? 'regenerar' : 'adoptar' },
            contextoSistema('consola'),
        )
        this.logger.success(
            `servidor_uid ${salida.servidor_uid} (antes ${salida.anterior}); marca escrita en ${salida.marca}` +
                (salida.credenciales_revocadas > 0
                    ? `; ${salida.credenciales_revocadas} credenciales revocadas`
                    : ''),
        )
    }
}
