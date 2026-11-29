import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * `node ace iris:worker`: webhooks Argos → Iris (A6, `contratos/iris.md` §2.3). Consume el grupo
 * `iris` del bus (`argos:eventos`) y registra los webhooks de los eventos de §2.3; cada pocos
 * segundos entrega los pendientes, firmados, con reintentos a 1 min, 5 min, 30 min, 2 h y 12 h.
 * Sin conector activo con receptor no envía nada. Lógica en `app/integraciones/iris/envios.ts`
 * (motor común con Horus: `app/integraciones/webhooks_salientes.ts`).
 *
 * Contrato 0.6.0 (§6): en la misma vuelta entrega los permisos de contacto por WhatsApp pendientes
 * (`#notify/consentimientos`) y, cada hora, concilia los avisos de WhatsApp que esperan acuse de
 * Iris hace más de 24 h (`ConciliarAvisosIris`).
 *
 * Contrato 0.14.0 (A3, §3.10 y §6.6): en cada vuelta verifica con Iris los intentos de recuperación y los
 * cambios con cobro propuesto cuyo reintento ya toca, y concilia los vínculos de técnicos rechazados por
 * unicidad cuyo `id_externo` se liberó (`#inventario/verificacion_iris`). Cada fila se toma con una
 * actualización condicional: varias copias del worker no la consultan dos veces.
 *
 * Contrato 0.15.0 (§4.6, G3): relee las `capacidades` de Iris (`#integraciones/iris/capacidades_iris`)
 * cuando Iris acaba de informar un contrato ≥ 0.15.0 (como mucho una vez por minuto mientras Iris no
 * responda) y cada hora. Solo guarda si cambiaron; con varias copias, la acción compara con la fila
 * bloqueada.
 *
 * Lote T3a (0.15.0 §13.2): el grupo `cortes_manuales` (`ConsumidorCortesManuales`) pide a Iris el corte o
 * la reconexión del cable cuando SmartOLT no puede.
 */
export default class IrisWorker extends BaseCommand {
    static commandName = 'iris:worker'
    static description = 'Worker del conector Iris: webhooks firmados hacia Iris con reintentos'

    static options: CommandOptions = {
        startApp: true,
        staysAlive: true,
    }

    @flags.number({ description: 'Cada cuántos ms se buscan envíos pendientes', default: 5000 })
    declare cadaMs: number

    async run() {
        const { EjecutorGrupo } = await import('#shared/eventos_bus')
        const { ConsumidorIris, GRUPO_IRIS } = await import('#integraciones/iris/consumidor')
        const { entregarPendientesIris } = await import('#integraciones/iris/envios')
        const { entregarConsentimientosIris } = await import('#notify/consentimientos')
        const { entregarProspectosIris } = await import('#integraciones/iris/prospectos')
        const { verificarPendientes, reevaluarVinculos } = await import('#inventario/verificacion_iris')
        const { default: ConciliarAvisosIris } = await import('#notify/actions/conciliar_avisos_iris')
        const { contextoSistema } = await import('#shared/contexto')
        const { capacidadesIrisPendientes, releerCapacidadesIris } =
            await import('#integraciones/iris/capacidades_iris')
        const CADA_CONCILIACION_MS = 3600 * 1000
        const CADA_CAPACIDADES_MS = 3600 * 1000
        const REINTENTO_CAPACIDADES_MS = 60 * 1000
        let ultimaConciliacion = 0
        let ultimasCapacidades = 0
        let ultimoIntentoCapacidades = 0

        const { ConsumidorCortesManuales, GRUPO_CORTES_MANUALES } =
            await import('#integraciones/equipos/consumidor_cortes')
        const grupo = new EjecutorGrupo({ grupo: GRUPO_IRIS, consumidores: [new ConsumidorIris()] })
        grupo.iniciar()
        // 0.15.0 §13.2 (T3a): respaldo del corte de cable por Iris, por `servicio.estado_cambiado`
        const cortes = new EjecutorGrupo({
            grupo: GRUPO_CORTES_MANUALES,
            consumidores: [new ConsumidorCortesManuales()],
        })
        cortes.iniciar()
        this.logger.info(`iris:worker consumiendo el grupo ${grupo.grupo} de ${grupo.stream}`)

        let activo = true
        const ciclo = async () => {
            while (activo) {
                try {
                    // vacía lo que toca ahora, de 50 en 50
                    for (;;) {
                        const r = await entregarPendientesIris({ limite: 50 })
                        const total = r.enviados + r.reintentar + r.fallidos + r.descartados
                        if (total < 50 || !activo) break
                    }
                } catch (error) {
                    this.logger.error(`iris:worker: error entregando webhooks: ${(error as Error).message}`)
                }
                try {
                    await entregarConsentimientosIris({ limite: 50 })
                } catch (error) {
                    this.logger.error(
                        `iris:worker: error entregando consentimientos: ${(error as Error).message}`,
                    )
                }
                try {
                    await entregarProspectosIris({ limite: 50 })
                } catch (error) {
                    this.logger.error(`iris:worker: error entregando prospectos: ${(error as Error).message}`)
                }
                try {
                    await verificarPendientes({ limite: 50 })
                    await reevaluarVinculos({ limite: 50 })
                } catch (error) {
                    this.logger.error(
                        `iris:worker: error verificando el inventario con Iris: ${(error as Error).message}`,
                    )
                }
                try {
                    const ahora = Date.now()
                    if (ahora - ultimasCapacidades >= CADA_CAPACIDADES_MS) {
                        ultimasCapacidades = ahora
                        ultimoIntentoCapacidades = ahora
                        await releerCapacidadesIris('periodica')
                    } else if (
                        ahora - ultimoIntentoCapacidades >= REINTENTO_CAPACIDADES_MS &&
                        (await capacidadesIrisPendientes())
                    ) {
                        ultimoIntentoCapacidades = ahora
                        await releerCapacidadesIris('activacion')
                    }
                } catch (error) {
                    this.logger.error(
                        `iris:worker: error releyendo las capacidades de Iris: ${(error as Error).message}`,
                    )
                }
                if (Date.now() - ultimaConciliacion >= CADA_CONCILIACION_MS) {
                    ultimaConciliacion = Date.now()
                    try {
                        const r = await new ConciliarAvisosIris().execute(
                            {},
                            contextoSistema('worker', `iris-conciliar-${ultimaConciliacion}`),
                        )
                        // 0.15.0 (C12): respaldo por los canales de Argos y relectura de capacidades
                        if (r.encolar.length > 0) {
                            const { ColaEnviosBullmq } = await import('#notify/cola')
                            const cola = new ColaEnviosBullmq()
                            await cola.encolar(r.encolar)
                            await cola.cerrar()
                        }
                        if (r.releer) await releerCapacidadesIris('canal_no_disponible')
                    } catch (error) {
                        this.logger.error(
                            `iris:worker: error conciliando avisos: ${(error as Error).message}`,
                        )
                    }
                }
                await new Promise((r) => setTimeout(r, this.cadaMs))
            }
        }
        const vuelta = ciclo()

        const terminar = async () => {
            activo = false
            await grupo.detener()
            await cortes.detener()
            await vuelta
            await this.terminate()
        }
        process.once('SIGTERM', terminar)
        process.once('SIGINT', terminar)
    }
}
