import db from '@adonisjs/lucid/services/db'
import { ConsumidorIris } from '#integraciones/iris/consumidor'
import { unico } from '#tests/ayudas'
import { crearClienteFila, crearPlanFila } from '#tests/core/fabricas'

/** Ayudas de las pruebas del contrato Iris 0.15.0 (§4.6 y §13). */

const consumidor = new ConsumidorIris()

/** Capacidades de Iris (forma de `GET …/argosisp/capacidades`), con las marcas de 0.15.0. */
export function capacidades(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        portal_argos: false,
        solicitudes_servicio: false,
        adjuntos_ticket: false,
        tipo_servicio: false,
        corte_manual: false,
        mensajeria: [],
        ...extra,
    }
}

/**
 * Deja guardadas las capacidades como si el worker las hubiera leído con el contrato actual del
 * conector (fila directa: la lectura se prueba aparte en `iris_tipo_servicio_0150.spec.ts`).
 */
export async function fijarCapacidadesIris(c: Record<string, unknown>) {
    const fila = await db.from('integraciones.iris_conector').where('id', 1).firstOrFail()
    await db
        .from('integraciones.iris_conector')
        .where('id', 1)
        .update({
            capacidades_iris: JSON.stringify({
                contrato_conector: fila.contrato,
                contrato_iris: fila.contrato,
                capacidades: capacidades(c),
            }),
            capacidades_iris_en: new Date(),
        })
}

/** Pasa el evento del outbox por el consumidor de Iris y devuelve el payload del webhook (o null). */
export async function reenviarAIris(outboxId: number) {
    const fila = await db.from('audit.outbox').where('id', outboxId).first()
    const payload = typeof fila.payload === 'string' ? JSON.parse(fila.payload) : fila.payload
    await consumidor.procesar({ id: outboxId, evento: fila.evento, payload })
    const envio = await db
        .from('integraciones.iris_envios')
        .where('evento_id', `argos-evt-${outboxId}`)
        .first()
    return envio ? (JSON.parse(envio.cuerpo).payload as Record<string, unknown>) : null
}

/**
 * Servicio de cable sin router (fila directa: el alta de cable por la API llega en T2; conserva las
 * credenciales porque el CHECK `servicios_credenciales_por_tipo` todavía las pide).
 */
export async function servicioCable(datos: Record<string, unknown> = {}) {
    const planCable = await crearPlanFila({
        tipo_servicio: 'cable',
        componentes: '{cable}',
        bajada_kbps: null,
        subida_kbps: null,
    })
    const clienteId = (datos.cliente_id as number | undefined) ?? (await crearClienteFila())
    const [fila] = (await db
        .table('core.servicios')
        .insert({
            cliente_id: clienteId,
            router_id: null,
            plan_id: planCable,
            tipo_servicio: 'cable',
            user_ppp: unico('cable'),
            pass_ppp: 'cifrada',
            estado: 'activo',
            ...datos,
        })
        .returning('id')) as Array<{ id: number }>
    return { id: Number(fila!.id), planCable, clienteId }
}
