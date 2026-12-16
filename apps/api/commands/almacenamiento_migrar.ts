import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace almacenamiento:migrar [--dry-run] [--verificar] [--desde=local|s3] [--hacia=local|s3]`
 * (`argosisp almacenamiento migrar` en producción): copia los archivos de un almacenamiento al otro
 * (`contratos/almacenamiento.md` §5). Por defecto, de la carpeta local (`COMPROBANTES_DIR`) al bucket
 * S3 configurado (`ALMACENAMIENTO_S3_*`). Idempotente: lo que ya está con el mismo tamaño se omite.
 * No toca la base (las filas guardan claves relativas, iguales en los dos) ni borra el origen.
 *
 * Sale con código 1 si algún archivo falló o es distinto en el destino.
 */
export default class AlmacenamientoMigrar extends BaseCommand {
    static commandName = 'almacenamiento:migrar'
    static description =
        'Copia los archivos subidos de la carpeta local al almacenamiento S3 (o al revés), sin duplicar'

    static options: CommandOptions = {
        startApp: true,
    }

    @flags.boolean({ description: 'Solo cuenta lo que copiaría', alias: 'n' })
    declare dryRun?: boolean

    @flags.boolean({ description: 'Compara también el sha256 de los archivos que ya estaban en el destino' })
    declare verificar?: boolean

    @flags.string({ description: 'Origen: local (por defecto) o s3', default: 'local' })
    declare desde: string

    @flags.string({ description: 'Destino: s3 (por defecto) o local', default: 's3' })
    declare hacia: string

    @flags.string({ description: 'Carpeta local en lugar de COMPROBANTES_DIR' })
    declare dir?: string

    @flags.string({ description: 'Solo las claves bajo este prefijo (logos, anuncios, 2026/12…)' })
    declare prefijo?: string

    async run() {
        const { AlmacenamientoLocal, crearS3DesdeEntorno, directorioLocal } =
            await import('#shared/almacenamiento/index')
        const { migrarArchivos } = await import('#shared/almacenamiento/migrar')
        const { resolve } = await import('node:path')
        const validos = ['local', 's3']
        if (!validos.includes(this.desde) || !validos.includes(this.hacia) || this.desde === this.hacia) {
            this.logger.error('--desde y --hacia deben ser local y s3 (uno de cada uno)')
            this.exitCode = 1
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
        const local = new AlmacenamientoLocal(this.dir ? resolve(this.dir) : directorioLocal())
        const origen = this.desde === 'local' ? local : s3
        const destino = this.hacia === 'local' ? local : s3
        this.logger.info(
            `${this.dryRun ? 'Simulacro: ' : ''}copiando de ${origen.describir()} a ${destino.describir()}`,
        )
        try {
            await destino.probar()
        } catch (error) {
            this.logger.error(`El destino no responde o no se puede escribir: ${(error as Error).message}`)
            this.exitCode = 1
            return
        }
        const r = await migrarArchivos(origen, destino, {
            simulacro: this.dryRun,
            verificar: this.verificar,
            prefijo: this.prefijo,
            alAvanzar: (p) => this.logger.info(`  ${p.revisados} revisados, ${p.copiados} copiados…`),
        })
        const mb = (r.bytes_copiados / 1024 / 1024).toFixed(1)
        this.logger.success(
            `${r.revisados} revisados · ${r.copiados} ${this.dryRun ? 'por copiar' : 'copiados'} (${mb} MB) · ${r.omitidos} ya estaban`,
        )
        for (const clave of r.distintos.slice(0, 50)) this.logger.warning(`distinto en el destino: ${clave}`)
        for (const f of r.fallidos.slice(0, 50)) this.logger.error(`falló ${f.clave}: ${f.error}`)
        if (r.distintos.length > 0 || r.fallidos.length > 0) {
            this.logger.error(
                `${r.distintos.length} distintos y ${r.fallidos.length} fallidos: revisa antes de cambiar`,
            )
            this.exitCode = 1
        }
    }
}
