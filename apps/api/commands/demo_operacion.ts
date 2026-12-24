import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import type { AceptacionIntegracionesReales, ModoRevision } from '#operacion/demo/integraciones_reales'
import type { ResumenDemo } from '#operacion/demo/operacion'

/** Código de salida cuando la demo se detiene por integraciones reales (FEL, correo, Iris…). */
export const SALIDA_INTEGRACIONES_REALES = 4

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
 *
 * Antes de tocar nada revisa las integraciones reales (FEL que no sea el certificador falso,
 * correo, Telegram, Iris, Horus, routers en la red de la demo) y se detiene con código 4 si hay
 * alguna. Solo sigue con `--acepto-integraciones-reales` y el nombre de la instalación escrito al
 * preguntar (sin terminal, `--confirmar-instalacion "<nombre>"`). Ver «Demo e integraciones reales»
 * en `app/operacion/README.md`.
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

    @flags.boolean({
        description:
            'Al terminar, crear el usuario técnico «Iris» y un token para conectar Iris (se imprime una sola vez)',
        default: false,
    })
    declare conectorIris: boolean

    @flags.boolean({
        description:
            'Demo para Iris: --conector-iris, sin envíos y se detiene ante cualquier integración real (ni aceptándola)',
        default: false,
    })
    declare demoIris: boolean

    @flags.string({ description: 'Guardar el resumen en JSON en este archivo' })
    declare resumen?: string

    @flags.boolean({
        description:
            'Agregar 1 o 2 empresas DEMO (es_demo) a una instalación real sin tocar las existentes; en producción pide el nombre de la instalación',
        default: false,
    })
    declare empresaDemo: boolean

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

    @flags.boolean({
        description:
            'Seguir aunque la instalación tenga integraciones REALES (FEL, correo, Telegram, Iris, Horus): pide escribir el nombre de la instalación',
        default: false,
    })
    declare aceptoIntegracionesReales: boolean

    @flags.string({
        description:
            'Con --acepto-integraciones-reales y sin terminal: el nombre de la instalación (el que muestra el aviso)',
    })
    declare confirmarInstalacion?: string

    /**
     * Revisa las integraciones reales. Devuelve null si no hay ninguna, la aceptación escrita si se
     * pasó la opción, o false (con el mensaje ya impreso y el código 4) si hay que detenerse. La
     * acción vuelve a revisar y compara el nombre: esto solo pregunta.
     */
    private async aceptacion(modo: ModoRevision): Promise<AceptacionIntegracionesReales | null | false> {
        const {
            revisarIntegracionesReales,
            nombreInstalacion,
            mensajeIntegracionesReales,
            OPCION_CONFIRMAR,
        } = await import('#operacion/demo/integraciones_reales')
        const hallazgos = await revisarIntegracionesReales(modo)
        if (hallazgos.length === 0) return null
        const nombre = await nombreInstalacion()
        if (!this.aceptoIntegracionesReales) {
            this.logger.error(mensajeIntegracionesReales(hallazgos, nombre, { modo }))
            this.exitCode = SALIDA_INTEGRACIONES_REALES
            return false
        }
        this.logger.warning(
            [
                'ATENCIÓN: va a cargar la demo con integraciones REALES encendidas:',
                ...hallazgos.map((h) => `  • ${h.titulo}: ${h.riesgo}`),
            ].join('\n'),
        )
        let confirmacion = this.confirmarInstalacion
        if (confirmacion === undefined) {
            if (!process.stdin.isTTY) {
                this.logger.error(
                    `Sin terminal para preguntar: agregue ${OPCION_CONFIRMAR} "${nombre}" para confirmar. No se cargó nada.`,
                )
                this.exitCode = SALIDA_INTEGRACIONES_REALES
                return false
            }
            confirmacion = await this.prompt.ask(
                `Para seguir, escriba el nombre de la instalación («${nombre}»); cualquier otra cosa cancela`,
            )
        }
        return { confirmacion: confirmacion ?? '' }
    }

    /** Errores de la revisión de integraciones reales: mensaje y código 4. */
    private async detenidaPorIntegraciones(error: unknown): Promise<boolean> {
        const { IntegracionesReales, FelRealEnEmpresaDemo } =
            await import('#operacion/demo/integraciones_reales')
        if (error instanceof IntegracionesReales || error instanceof FelRealEnEmpresaDemo) {
            this.logger.error(error.message)
            this.exitCode = SALIDA_INTEGRACIONES_REALES
            return true
        }
        return false
    }

    async run() {
        if (this.router !== undefined || this.agregar) return this.enRouter()
        const { cargarOperacionDemo, BaseConDatos, EntornoProduccion, EmpresaDemoInterrumpida } =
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
        if (this.demoIris && this.aceptoIntegracionesReales) {
            this.logger.error(
                '--demo-iris no admite --acepto-integraciones-reales: nada puede salir de Argos',
            )
            this.exitCode = 1
            return
        }
        if (this.empresaDemo && (this.aceptoIntegracionesReales || this.conectorIris || this.demoIris)) {
            this.logger.error(
                '--empresa-demo no admite --acepto-integraciones-reales, --conector-iris ni --demo-iris: la empresa demo nunca sale de Argos y entra al alcance del conector de Iris que ya existe',
            )
            this.exitCode = 1
            return
        }
        const aceptar = this.empresaDemo ? null : await this.aceptacion('operacion')
        if (aceptar === false) return
        let confirmacionInstalacion: string | null = this.confirmarInstalacion ?? null
        if (this.empresaDemo && confirmacionInstalacion === null) {
            const { enProduccion } = await import('#operacion/demo/operacion')
            if (enProduccion()) {
                const { nombreInstalacion, OPCION_CONFIRMAR } =
                    await import('#operacion/demo/integraciones_reales')
                const nombre = await nombreInstalacion()
                if (!process.stdin.isTTY) {
                    this.logger.error(
                        `Producción sin terminal: agregue ${OPCION_CONFIRMAR} "${nombre}" para confirmar. No se cargó nada.`,
                    )
                    this.exitCode = 1
                    return
                }
                confirmacionInstalacion =
                    (await this.prompt.ask(
                        `Va a agregar empresas DEMO a la instalación de producción «${nombre}». Escriba su nombre para seguir`,
                    )) ?? ''
            }
        }
        // el token de Iris solo vive en esta variable hasta imprimirlo
        let tokenIris: string | null = null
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
                aceptarIntegracionesReales: aceptar,
                conectorIris: this.conectorIris,
                demoIris: this.demoIris,
                empresaDemo: this.empresaDemo,
                confirmacionInstalacion,
                alTokenIris: (token) => {
                    tokenIris = token
                },
                log: (mensaje) => this.logger.info(mensaje),
            })
            this.logger.info(JSON.stringify(resumen, null, 2))
            if (resumen.empresa_demo) this.imprimirEmpresasDemo(resumen.empresa_demo)
            if (tokenIris) {
                this.imprimirTokenIris(tokenIris)
                tokenIris = null
            }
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
            if (await this.detenidaPorIntegraciones(error)) return
            if (
                error instanceof BaseConDatos ||
                error instanceof EntornoProduccion ||
                error instanceof EmpresaDemoInterrumpida
            ) {
                this.logger.error(error.message)
                this.exitCode = 1
                return
            }
            throw error
        }
    }

    /**
     * El token de Iris, una sola vez y solo en la consola (nunca en el log, el resumen ni un
     * archivo). Con lo que Iris necesita para conectarse a mano.
     */
    private imprimirTokenIris(token: string) {
        const api = process.env.API_PUBLIC_URL || process.env.NOTIFY_API_URL || '(la URL pública de la API)'
        const lineas = [
            '',
            'Conector de Iris listo (usuario técnico «Iris», rol integracion_iris).',
            'Token de Argos para Iris (se muestra UNA SOLA VEZ; Argos solo guarda su huella):',
            '',
            `    ${token}`,
            '',
            `En Iris → Administración → Integraciones → Argos: URL ${api} y este token.`,
            'Argos no le manda nada a Iris hasta que se configure su URL. Antes de conectar Iris, deje que el',
            'relay publique el outbox de la demo (o Iris recibirá como webhooks los 6 meses de eventos).',
            '',
        ]
        for (const l of lineas) console.log(l)
    }

    /** Ids de las empresas demo, al final y a la vista (también van en el resumen JSON). */
    private imprimirEmpresasDemo(demo: NonNullable<ResumenDemo['empresa_demo']>) {
        const lineas = [
            '',
            demo.ya_cargada ? 'Empresas demo (ya estaban cargadas):' : 'Empresas demo cargadas:',
            ...demo.empresas.map(
                (x) => `    id ${x.id}  ${x.nombre}  (fin de la carga: ${x.demo_cargada_en ?? '-'})`,
            ),
            `Iris: ${demo.alcance_iris.resultado}${demo.alcance_iris.usuario_id ? ` (usuario técnico ${demo.alcance_iris.usuario_id})` : ''}`,
            'Nada de estas empresas sale a personas ni a equipos reales. Se pueden desactivar, no borrar.',
            '',
        ]
        for (const l of lineas) console.log(l)
    }

    /** `--router`: operación de prueba sobre un router ya agregado (`argosisp demo`). */
    private async enRouter() {
        const { cargarDemoEnRouter, RouterNoElegido, RouterSinRed } = await import('#operacion/demo/router')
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
        const aceptar = await this.aceptacion('router')
        if (aceptar === false) return
        try {
            const r = await cargarDemoEnRouter({
                router: this.router ?? null,
                clientes,
                meses,
                agregar: this.agregar,
                permitirProduccion: this.permitirProduccion,
                concurrencia: Math.max(1, this.concurrencia ?? 8),
                semilla: this.semilla ?? 20261212,
                aceptarIntegracionesReales: aceptar,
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
            if (await this.detenidaPorIntegraciones(error)) return
            if (error instanceof RouterNoElegido) {
                this.logger.error(error.message)
                for (const x of error.routers) this.logger.log(`  ${x.id}\t${x.nombre}\t${x.host}`)
                this.exitCode = 3
                return
            }
            if (
                error instanceof BaseConDatos ||
                error instanceof EntornoProduccion ||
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
