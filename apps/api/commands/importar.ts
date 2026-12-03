import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `pnpm importar --origen=<mikrowisp|smartisp|csv> --fuente=<ruta> [--dry-run]` (desde la raíz) o
 * `pnpm importar --origen=wisphub [--desde=AAAA-MM-DD] [--inferir-redes=24] [--dry-run]` (API, con
 * la conexión guardada de la empresa: `contratos/importar-otros.md`) o
 * `node ace importar ...`: importa desde otro sistema. El adaptador del origen
 * (`app/importacion/origenes/`) traduce la fuente al formato canónico y el núcleo
 * (`app/importacion/importador.ts`) crea todo por las acciones de dominio. En seco no guarda nada
 * y produce el reporte de diferencias (texto en pantalla; con `--salida`, también Markdown, CSV y
 * JSON). `--empresa=<id|nit>` asigna todo a esa empresa (obligatoria con varias activas) y
 * `--excluir-tablas=radacct,logs` deja esas tablas fuera del archivo del origen. Detalle en `app/importacion/README.md` y `docs/runbooks/importacion.md`.
 */
export default class Importar extends BaseCommand {
    static commandName = 'importar'
    static description =
        'Importa clientes, routers, planes, servicios, facturas, saldos y pagos desde Mikrowisp, SmartISP, WispHub o CSV'

    static options: CommandOptions = {
        startApp: true,
    }

    @flags.string({
        description:
            'Sistema de origen: mikrowisp (volcado .sql), smartisp (volcado .sql), wisphub (API, conexión guardada en el panel) o csv (directorio con un CSV por entidad)',
        required: true,
    })
    declare origen: string

    @flags.string({ description: 'Archivo (.sql) o directorio (csv) a importar; no aplica a wisphub' })
    declare fuente?: string

    @flags.string({
        description:
            'Solo con --origen=wisphub: primer día de facturas (AAAA-MM-DD); por defecto la instalación más antigua',
    })
    declare desde?: string

    @flags.number({
        description:
            'Solo con --origen=wisphub: inferir las redes IPv4 de cada router con este prefijo (p. ej. 24) a partir de las IPs de sus servicios',
    })
    declare inferirRedes?: number

    @flags.string({
        description:
            'Solo con --origen=wisphub: CSV de saldos a favor que sube el ISP (cliente_id = id_servicio, saldo_a_favor); entran como saldo inicial a favor',
    })
    declare saldosAFavor?: string

    @flags.boolean({
        description:
            'Importación real aunque haya routers no agregados (o que no responden) con servicios sin clave PPPoE utilizable: ArgosIsp les genera una clave nueva',
        default: false,
    })
    declare aceptarClavesNuevas: boolean

    @flags.string({
        description:
            'Solo con --origen=csv: nombre del sistema que exportó los CSV (clave de idempotencia; por defecto csv). Ej.: --sistema=wisphub',
    })
    declare sistema?: string

    @flags.boolean({ description: 'En seco: todo en una transacción que se revierte', default: false })
    declare dryRun: boolean

    @flags.string({
        description:
            'Directorio donde guardar reporte.md, diferencias.csv y reporte.json (se crea si no existe)',
    })
    declare salida?: string

    @flags.string({ description: 'Guardar el reporte completo en JSON en este archivo' })
    declare reporte?: string

    @flags.string({
        description: 'Modo IPv6 de los servicios: ninguno (por defecto) o plan',
        default: 'ninguno',
    })
    declare ipv6: string

    @flags.boolean({ description: 'No crear planes: solo mapear a planes que ya existen', default: false })
    declare soloPlanesExistentes: boolean

    @flags.number({
        description: 'Plantilla de facturación de los servicios nuevos (por defecto la única que exista)',
    })
    declare plantilla?: number

    @flags.string({
        description:
            'Empresa (id o NIT) a la que se asigna todo lo importado. Obligatoria si hay varias empresas activas; con una sola, esa',
    })
    declare empresa?: string

    @flags.string({
        description:
            'Solo con --origen=csv: separador decimal de los montos. punto (por defecto), coma, o por archivo: facturas.csv:coma,pagos.csv:coma',
    })
    declare decimal?: string

    @flags.string({
        description:
            'Tablas del volcado que no se guardan en el archivo del origen, separadas por coma (p. ej. radacct,logs). Por defecto se archiva todo',
    })
    declare excluirTablas?: string

    async run() {
        const { esOrigen, leerOrigen, ORIGENES } = await import('#importacion/origenes/index')
        const { parsearFormatoDecimal } = await import('#importacion/montos')
        const { reporteCsv, reporteMarkdown } = await import('#importacion/reporte_salidas')
        const { importar } = await import('#importacion/importador')
        const { formatearReporte } = await import('#importacion/reporte')

        if (!esOrigen(this.origen)) {
            this.logger.error(`--origen debe ser ${ORIGENES.join(', ')}`)
            this.exitCode = 1
            return
        }
        if (this.sistema && this.origen !== 'csv') {
            this.logger.error('--sistema solo aplica a --origen=csv (los demás orígenes usan su nombre)')
            this.exitCode = 1
            return
        }
        if (this.ipv6 !== 'ninguno' && this.ipv6 !== 'plan') {
            this.logger.error('--ipv6 debe ser ninguno o plan')
            this.exitCode = 1
            return
        }
        const porApi = this.origen === 'wisphub'
        if (porApi === !!this.fuente) {
            this.logger.error(
                porApi ? '--fuente no aplica a --origen=wisphub (se lee de su API)' : 'Falta --fuente',
            )
            this.exitCode = 1
            return
        }
        if (!porApi && (this.desde || this.inferirRedes !== undefined || this.saldosAFavor)) {
            this.logger.error('--desde, --inferir-redes y --saldos-a-favor solo aplican a --origen=wisphub')
            this.exitCode = 1
            return
        }
        if (this.desde && !/^\d{4}-\d{2}-\d{2}$/.test(this.desde)) {
            this.logger.error('--desde debe ser AAAA-MM-DD')
            this.exitCode = 1
            return
        }
        if (this.inferirRedes !== undefined && !(this.inferirRedes >= 16 && this.inferirRedes <= 30)) {
            this.logger.error('--inferir-redes debe ser un prefijo entre 16 y 30')
            this.exitCode = 1
            return
        }
        // pnpm corre el script en apps/api: las rutas relativas son respecto de donde se llamó.
        const base = process.env.INIT_CWD ?? process.cwd()
        const ruta = porApi ? `${this.origen}-api` : resolve(base, this.fuente!)

        let fuente
        try {
            const api = porApi ? await this.conexionApi(base) : undefined
            fuente = await leerOrigen(this.origen, ruta, {
                decimal: parsearFormatoDecimal(this.decimal),
                api,
            })
        } catch (error) {
            this.logger.error((error as Error).message)
            this.exitCode = 1
            return
        }
        let reporte
        try {
            reporte = await importar(fuente, {
                sistema: this.sistema ?? this.origen,
                dryRun: this.dryRun,
                ipv6: this.ipv6,
                soloPlanesExistentes: this.soloPlanesExistentes,
                plantillaId: this.plantilla,
                fuente: ruta,
                aceptarClavesNuevas: this.aceptarClavesNuevas,
                empresa: this.empresa ?? null,
                excluirTablas: (this.excluirTablas ?? '')
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean),
            })
        } catch (error) {
            // p. ej. FilasSinContar: el cuadre por tabla no cerró y no se guardó nada
            this.logger.error((error as Error).message)
            this.exitCode = 1
            return
        }
        this.logger.log(formatearReporte(reporte))
        if (this.reporte) {
            const archivo = resolve(base, this.reporte)
            await writeFile(archivo, JSON.stringify(reporte, null, 2) + '\n')
            this.logger.info(`Reporte JSON en ${archivo}`)
        }
        if (this.salida) {
            const dir = resolve(base, this.salida)
            await mkdir(dir, { recursive: true })
            await writeFile(resolve(dir, 'reporte.md'), reporteMarkdown(reporte))
            await writeFile(resolve(dir, 'diferencias.csv'), reporteCsv(reporte))
            await writeFile(resolve(dir, 'reporte.json'), JSON.stringify(reporte, null, 2) + '\n')
            this.logger.info(`Reporte en ${dir}: reporte.md, diferencias.csv y reporte.json`)
        }
    }

    /** Cliente de la API del origen con la conexión guardada de la empresa de la corrida. */
    private async conexionApi(base: string) {
        const { default: db } = await import('@adonisjs/lucid/services/db')
        const { resolverEmpresaImportacion } = await import('#importacion/importador')
        const { clienteDeConexion, leerConexion } = await import('#importacion/conexiones')
        const { ErrorWisphub } = await import('#importacion/origenes/wisphub_api')
        const empresa = await db.transaction((trx) => resolverEmpresaImportacion(trx, this.empresa ?? null))
        const fila = await leerConexion(db, empresa.id, 'wisphub')
        if (!fila) {
            throw new ErrorWisphub(
                'wisphub_sin_conexion',
                `La empresa ${empresa.nombre} no tiene conexión a WispHub: guarde la URL y la clave de API en el panel (Configuración › Importar)`,
            )
        }
        const { leerSaldosAFavor } = await import('#importacion/origenes/wisphub')
        const saldosAFavor = this.saldosAFavor
            ? leerSaldosAFavor(await readFile(resolve(base, this.saldosAFavor), 'utf8'))
            : undefined
        return {
            saldosAFavor,
            cliente: clienteDeConexion(fila),
            desde: this.desde ?? null,
            inferirRedes: this.inferirRedes ?? null,
            alAvanzar: (m: string) => this.logger.info(m),
        }
    }
}
