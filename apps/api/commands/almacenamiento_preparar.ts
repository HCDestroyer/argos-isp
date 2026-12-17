import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace almacenamiento:preparar [--esperar=60]`: lo corre el servicio `migrate` de producción
 * antes de levantar la API (`contratos/almacenamiento.md` §4). Con el controlador `local` no hace
 * nada. Con `s3`: espera a que el bucket responda (el MinIO incluido puede tardar en arrancar), lo
 * crea si falta y `ALMACENAMIENTO_S3_CREAR_BUCKET=true`, y prueba escribir y borrar una marca. Si no
 * lo logra sale con 1 y la API no arranca: sin almacenamiento no se pueden recibir comprobantes.
 */
export default class AlmacenamientoPreparar extends BaseCommand {
    static commandName = 'almacenamiento:preparar'
    static description =
        'Comprueba (y con MinIO crea) el bucket del almacenamiento de archivos antes de arrancar'

    static options: CommandOptions = {
        startApp: true,
    }

    @flags.number({ description: 'Segundos que espera a que el almacenamiento responda', default: 60 })
    declare esperar: number

    async run() {
        const { controladorConfigurado, crearS3DesdeEntorno } = await import('#shared/almacenamiento/index')
        const { default: env } = await import('#start/env')
        if (controladorConfigurado() !== 's3') {
            this.logger.info('almacenamiento local (COMPROBANTES_DIR): nada que preparar')
            return
        }
        let s3
        try {
            s3 = crearS3DesdeEntorno()
        } catch (error) {
            this.logger.error((error as Error).message)
            this.exitCode = 1
            return
        }
        const limite = Date.now() + Math.max(0, this.esperar) * 1000
        let ultimo: unknown
        do {
            try {
                const r = await s3.asegurarBucket(env.get('ALMACENAMIENTO_S3_CREAR_BUCKET') ?? false)
                await s3.probar()
                this.logger.success(
                    `almacenamiento ${s3.describir()} listo${r === 'creado' ? ' (bucket creado)' : ''}`,
                )
                return
            } catch (error) {
                ultimo = error
                await new Promise((r) => setTimeout(r, 2000))
            }
        } while (Date.now() < limite)
        const e = ultimo as { name?: string; message?: string }
        this.logger.error(
            `el almacenamiento ${s3.describir()} no responde: ${e?.name ?? ''} ${e?.message ?? ''}`,
        )
        this.exitCode = 1
    }
}
