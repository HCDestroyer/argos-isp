import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `pnpm demo:operacion` (desde la raíz) o `node ace demo:operacion`: carga una operación de ISP
 * realista en la base (empresa grande con routers, planes, clientes, servicios y 6 meses de
 * facturación, cobros, cajas y cortes), todo por las acciones de dominio con el actor «sistema»
 * (canal consola) y los cajeros y la tesorería de la demo. Nunca con `NODE_ENV=production`; se
 * niega sobre una base con clientes salvo `--forzar`. Detalle en `app/operacion/README.md`.
 *
 * Con `--router <id|nombre>` carga en cambio una operación de prueba sobre ese router ya agregado
 * (`app/operacion/demo/router.ts`; en un servidor instalado, `sudo argosisp demo`): 50 clientes y 3
 * meses por defecto, `--agregar` para sumar escalones y `--permitir-produccion` (lo pone `argosisp`).
 */
export default class DemoOperacion extends BaseCommand {
    static commandName = 'demo:operacion'
    static description =
        'Carga una operación de ISP realista (clientes, servicios, 6 meses de historia) por las acciones'

    static options: CommandOptions = {
        startApp: true,
    }

    @flags.number({ description: 'Clientes (DEMO_CLIENTES; por defecto 2500)' })
    declare clientes?: number

    @flags.number({ description: 'Empresas: 1 (por defecto) o 2 (suma una empresa pequeña en Alta Verapaz)' })
    declare empresas?: number

    @flags.number({
        description: 'Semilla del azar (DEMO_SEMILLA; por defecto 20261203): misma semilla, misma operación',
    })
    declare semilla?: number

    @flags.number({ description: 'Meses de historia (por defecto 6)' })
    declare meses?: number

    @flags.number({ description: 'Acciones en paralelo (DEMO_CONCURRENCIA; por defecto 8)' })
    declare concurrencia?: number

    @flags.boolean({ description: 'Cargar aunque la base ya tenga clientes o servicios', default: false })
    declare forzar: boolean

    @flags.boolean({
        description: 'Seguir una corrida interrumpida desde el último día terminado',
        default: false,
    })
    declare reanudar: boolean

    @flags.boolean({
        description: 'No enviar las notificaciones de muestra (solo programarlas)',
        default: false,
    })
    declare sinEnvios: boolean

    @flags.string({ description: 'Guardar el resumen en JSON en este archivo' })
    declare resumen?: string

    @flags.string({
        description: 'Cargar sobre este router ya agregado (id o nombre): 50 clientes y 3 meses por defecto',
    })
    declare router?: string

    @flags.boolean({
        description: 'Con --router: sumar --clientes más a una carga anterior de la demo (escalones)',
        default: false,
    })
    declare agregar: boolean

    @flags.boolean({
        description: 'Con --router: permitir NODE_ENV=production (lo pone `argosisp demo`)',
        default: false,
    })
    declare permitirProduccion: boolean

    async run() {
        if (this.router !== undefined || this.agregar) return this.enRouter()
        const { cargarOperacionDemo, BaseConDatos, EntornoProduccion } =
            await import('#operacion/demo/operacion')
        const numero = (valor: number | undefined, variable: string, defecto: number) => {
            if (valor !== undefined) return valor
            const texto = process.env[variable]
            return texto ? Number(texto) : defecto
        }
        const clientes = numero(this.clientes, 'DEMO_CLIENTES', 2500)
        const empresas = this.empresas ?? 1
        const meses = this.meses ?? 6
        if (!Number.isInteger(clientes) || clientes < 5 || clientes > 50_000) {
            this.logger.error('--clientes debe ser un entero entre 5 y 50000')
            this.exitCode = 1
            return
        }
        if (empresas !== 1 && empresas !== 2) {
            this.logger.error('--empresas debe ser 1 o 2')
            this.exitCode = 1
            return
        }
        if (!Number.isInteger(meses) || meses < 2 || meses > 24) {
            this.logger.error('--meses debe ser un entero entre 2 y 24')
            this.exitCode = 1
            return
        }
        try {
            const resumen = await cargarOperacionDemo({
                clientes,
                empresas,
                meses,
                semilla: numero(this.semilla, 'DEMO_SEMILLA', 20261203),
                concurrencia: Math.max(1, numero(this.concurrencia, 'DEMO_CONCURRENCIA', 8)),
                forzar: this.forzar,
                reanudar: this.reanudar,
                enviar: !this.sinEnvios,
                log: (mensaje) => this.logger.info(mensaje),
            })
            this.logger.info(JSON.stringify(resumen, null, 2))
            if (this.resumen) {
                const ruta = resolve(process.env.INIT_CWD ?? process.cwd(), this.resumen)
                await writeFile(ruta, JSON.stringify(resumen, null, 2))
                this.logger.info(`resumen en ${ruta}`)
            }
            const descuadrado = resumen.libro.some((l) => l.debe !== l.haber || l.descuadrados > 0)
            if (descuadrado) {
                this.logger.error('El libro no cuadra: revisa el resumen')
                this.exitCode = 1
            }
        } catch (error) {
            if (error instanceof BaseConDatos || error instanceof EntornoProduccion) {
                this.logger.error(error.message)
                this.exitCode = 1
                return
            }
            throw error
        }
    }

    /** `--router`: operación de prueba sobre un router ya agregado (`argosisp demo`). */
    private async enRouter() {
        const { cargarDemoEnRouter, RouterNoElegido, FelEnProduccion, RouterSinRed } =
            await import('#operacion/demo/router')
        const { BaseConDatos, EntornoProduccion } = await import('#operacion/demo/operacion')
        const clientes = this.clientes ?? 50
        const meses = this.meses ?? 3
        if (!Number.isInteger(clientes) || clientes < 1 || clientes > 50_000) {
            this.logger.error('--clientes debe ser un entero entre 1 y 50000')
            this.exitCode = 1
            return
        }
        if (!Number.isInteger(meses) || meses < 1 || meses > 24) {
            this.logger.error('--meses debe ser un entero entre 1 y 24')
            this.exitCode = 1
            return
        }
        try {
            const r = await cargarDemoEnRouter({
                router: this.router ?? null,
                clientes,
                meses,
                agregar: this.agregar,
                permitirProduccion: this.permitirProduccion,
                concurrencia: Math.max(1, this.concurrencia ?? 8),
                semilla: this.semilla ?? 20261212,
                log: (mensaje) => this.logger.info(mensaje),
            })
            if (this.resumen) {
                const ruta = resolve(process.env.INIT_CWD ?? process.cwd(), this.resumen)
                await writeFile(ruta, JSON.stringify(r, null, 2))
            }
            const estados = Object.entries(r.estados)
                .map(([estado, n]) => `${n} ${estado}`)
                .join(', ')
            const lineas = [
                '',
                `Demo cargada en el router ${r.router.nombre} (id ${r.router.id}) en ${r.duracion_s} s`,
                `  clientes nuevos:   ${r.creados.clientes}`,
                `  servicios nuevos:  ${r.creados.servicios}${r.usuarios_ppp.primero ? ` (PPPoE ${r.usuarios_ppp.primero} a ${r.usuarios_ppp.ultimo})` : ''}`,
                `  facturas:          ${r.creados.facturas}`,
                `  pagos:             ${r.creados.pagos}`,
                `  estados:           ${estados || '-'}`,
                `  planes:            ${r.planes.join(', ')}`,
                `  TOTAL de servicios demo en este router: ${r.total_en_router}`,
                '',
                'Siguiente escalón: sudo argosisp demo --agregar <N>. Para vaciar la base: sudo argosisp limpiar',
            ]
            for (const l of lineas) this.logger.log(l)
            if (r.errores.total > 0) {
                this.logger.warning(
                    `${r.errores.total} acciones fallaron: ${JSON.stringify(r.errores.por_accion)}\n  ${r.errores.ejemplos.slice(0, 5).join('\n  ')}`,
                )
                this.exitCode = 2
            }
        } catch (error) {
            if (error instanceof RouterNoElegido) {
                this.logger.error(error.message)
                for (const x of error.routers) this.logger.log(`  ${x.id}\t${x.nombre}\t${x.host}`)
                this.exitCode = 3
                return
            }
            if (
                error instanceof BaseConDatos ||
                error instanceof EntornoProduccion ||
                error instanceof FelEnProduccion ||
                error instanceof RouterSinRed
            ) {
                this.logger.error(error.message)
                this.exitCode = 1
                return
            }
            throw error
        }
    }
}
