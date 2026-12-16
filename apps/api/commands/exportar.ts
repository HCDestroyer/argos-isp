import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { resolve } from 'node:path'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `pnpm exportar --empresa=<id|nit> [--formato=csv] [--salida=<archivo.zip>]` (desde la raíz) o
 * `node ace exportar ...`: exportación portable de una empresa (fase X de
 * `contratos/respaldos-y-migracion.md` §5.2). Pasa por la acción `exportar.datos` (auditoría con canal
 * `consola`) y la genera aquí mismo, sin esperar al worker; el .zip queda en el almacenamiento
 * compartido (y en el panel) y, con `--salida`, también se copia a ese archivo. Sin `--empresa`, la única
 * empresa activa. Detalle en `app/importacion/README.md`.
 */
export default class Exportar extends BaseCommand {
    static commandName = 'exportar'
    static description =
        'Exporta los datos de una empresa en formato portable (CSV del importador, sin contraseñas ni secretos)'

    static options: CommandOptions = {
        startApp: true,
    }

    @flags.string({ description: 'Empresa a exportar: id o NIT (obligatoria con varias empresas activas)' })
    declare empresa?: string

    @flags.string({ description: 'Formato: csv (el único por ahora)', default: 'csv' })
    declare formato: string

    @flags.string({ description: 'Copiar el .zip a este archivo (no se sobrescribe uno existente)' })
    declare salida?: string

    async run() {
        if (this.formato !== 'csv') {
            this.logger.error('--formato debe ser csv')
            this.exitCode = 1
            return
        }
        const { default: db } = await import('@adonisjs/lucid/services/db')
        const { resolverEmpresaImportacion } = await import('#importacion/importador')
        const { default: SolicitarExportacion } = await import('#importacion/actions/solicitar_exportacion')
        const { procesarExportacion } = await import('#importacion/exportacion/procesar')
        const { leerExportacion, abrirArchivo, archivosExportacion } =
            await import('#importacion/exportacion/registro')

        let empresa
        try {
            empresa = await db.transaction((trx) => resolverEmpresaImportacion(trx, this.empresa))
        } catch (error) {
            this.logger.error((error as Error).message.replaceAll('lo importado', 'la exportación'))
            this.exitCode = 1
            return
        }
        let id: number
        try {
            ;({ id } = await new SolicitarExportacion().execute(
                { formato: 'csv' },
                {
                    actor: { tipo: 'sistema', id: null },
                    canal: 'consola',
                    requestId: `exportar-${randomUUID()}`,
                    empresaId: empresa.id,
                    empresasPermitidas: null,
                },
            ))
        } catch (error) {
            this.logger.error((error as Error).message)
            this.exitCode = 1
            return
        }
        this.logger.info(`Exportando ${empresa.nombre} (empresa ${empresa.id}), exportación ${id}…`)
        const estado = await procesarExportacion(id)
        const fila = await leerExportacion(id)
        if (estado !== 'lista' || !fila?.ruta) {
            this.logger.error(
                `La exportación ${id} terminó ${estado ?? 'tomada por otro proceso'}: ${fila?.error ?? ''}`,
            )
            this.exitCode = 1
            return
        }
        const origen = `${archivosExportacion.controlador.describir()} ${archivosExportacion.clave(fila.ruta)}`
        this.logger.success(`Lista: ${origen} (${fila.tamano_bytes} bytes, sha256 ${fila.sha256})`)
        const { ENTIDADES } = await import('#importacion/canonico')
        for (const entidad of ENTIDADES) this.logger.log(`  ${entidad}: ${fila.filas?.[entidad] ?? 0}`)
        if (fila.totales) {
            this.logger.log(
                `  saldo total ${fila.totales.saldo_total} · facturado ${fila.totales.facturado} · pagos ${fila.totales.pagos}`,
            )
        }
        if (this.salida) {
            const destino = resolve(this.salida)
            try {
                const { flujo } = await abrirArchivo(fila.ruta)
                await pipeline(flujo, createWriteStream(destino, { flags: 'wx' }))
                this.logger.success(`Copiada a ${destino}`)
            } catch (error) {
                this.logger.error(`No se pudo copiar a ${destino}: ${(error as Error).message}`)
                this.exitCode = 1
            }
        }
    }
}
