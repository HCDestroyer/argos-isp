import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEscenarioRouter, crearPlanFila } from '#tests/core/fabricas'

/**
 * Contrato Iris 0.15.1 §13.4 (A56): `cambiar-plan` de un pendiente cruza tipos de servicio. Agregar
 * internet a un cable pide `router_id` (`422 router_requerido`); quitar internet libera la IP reservada.
 */

const PLAN_CABLE = { tipo_servicio: 'cable', componentes: '{cable}', bajada_kbps: null, subida_kbps: null }

async function pendiente(client: any, token: string, planId: number, routerId: number | null) {
    const r = await estado(
        client
            .post('/api/v1/servicios')
            .bearerToken(token)
            .json({
                plantilla_facturacion_id: null,
                cliente_id: await crearClienteFila({ codigo_externo: `iris:prospecto:${randomUUID()}` }),
                ...(routerId === null ? { tipo_servicio: 'cable' } : { router_id: routerId }),
                plan_id: planId,
                estado_inicial: 'pendiente_instalacion',
            }),
        201,
    )
    return r.body() as Record<string, any>
}

function cambiar(client: any, token: string, id: number, cuerpo: Record<string, unknown>) {
    return client
        .post(`/api/v1/servicios/${id}/cambiar-plan`)
        .bearerToken(token)
        .header('Idempotency-Key', `iris:plan:${randomUUID()}`)
        .json({
            motivo: 'otro',
            motivo_texto: 'cambio de tipo',
            origen_tipo: 'iris_orden',
            origen_id: '77',
            ...cuerpo,
        })
}

async function configCambiada(servicioId: number) {
    return db
        .from('audit.outbox')
        .where('evento', 'servicio.config_cambiada')
        .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [servicioId])
        .orderBy('id', 'desc')
        .first()
}

test.group('Cambio de plan de un pendiente entre tipos (Iris 0.15.1 §13.4)', () => {
    test('de cable a internet: router_requerido sin router; con router, queda con router y sin IP', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { routerId } = await crearEscenarioRouter()
        const planCable = await crearPlanFila(PLAN_CABLE)
        const planInternet = await crearPlanFila()
        const s = await pendiente(client, token, planCable, null)
        assert.isNull(s.router_id)

        const sinRouter = await cambiar(client, token, s.id, { plan_id: planInternet })
        sinRouter.assertStatus(422)
        assert.equal(sinRouter.body().type, 'urn:argosisp:problema:router_requerido')

        const r = await estado(
            cambiar(client, token, s.id, { plan_id: planInternet, router_id: routerId }),
            200,
        )
        assert.containsSubset(r.body(), {
            plan_id: planInternet,
            router_id: routerId,
            tipo_servicio: 'internet',
            estado: 'pendiente_instalacion',
        })
        // A38: un pendiente sin IP sigue sin IP (la asigna la activación)
        assert.isNull(r.body().ipv4)
        const evento = await configCambiada(s.id)
        assert.includeMembers(evento.payload.campos, ['plan', 'tipo_servicio', 'router'])
        assert.include(evento.payload, { origen_tipo: 'iris_orden', origen_id: '77' })
        assert.lengthOf(await db.from('billing.facturas').where('servicio_id', s.id), 0)
    })

    test('de internet con IP reservada a cable: libera la IP y queda sin router', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { routerId } = await crearEscenarioRouter()
        const planInternet = await crearPlanFila()
        const planCable = await crearPlanFila(PLAN_CABLE)
        const s = await pendiente(client, token, planInternet, routerId)
        await estado(
            client
                .post(`/api/v1/servicios/${s.id}/reservar-ip`)
                .bearerToken(token)
                .header('Idempotency-Key', `iris:reservar_ip:${randomUUID()}`)
                .json({ origen_tipo: 'iris_orden', origen_id: '78' }),
            200,
        )
        const vigentes = () =>
            db.from('network.ipv4_asignaciones').where('servicio_id', s.id).whereNull('fin')
        assert.isNotEmpty(await vigentes())

        const r = await estado(cambiar(client, token, s.id, { plan_id: planCable }), 200)
        assert.containsSubset(r.body(), { plan_id: planCable, router_id: null, tipo_servicio: 'cable' })
        assert.lengthOf(await vigentes(), 0)
        const evento = await configCambiada(s.id)
        assert.includeMembers(evento.payload.campos, ['plan', 'tipo_servicio'])
    })

    test('plan de otro modo o inactivo: plan_no_permitido; un cable pasa a otro cable', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const planCable = await crearPlanFila(PLAN_CABLE)
        const otroCable = await crearPlanFila(PLAN_CABLE)
        const inactivo = await crearPlanFila({ ...PLAN_CABLE, activo: false })
        const empresarial = await crearPlanFila({ ...PLAN_CABLE, tipo: 'empresarial' })
        const s = await pendiente(client, token, planCable, null)

        for (const plan of [inactivo, empresarial]) {
            const r = await cambiar(client, token, s.id, { plan_id: plan })
            r.assertStatus(422)
            assert.equal(r.body().type, 'urn:argosisp:problema:plan_no_permitido')
        }
        const r = await estado(cambiar(client, token, s.id, { plan_id: otroCable }), 200)
        assert.containsSubset(r.body(), { plan_id: otroCable, tipo_servicio: 'cable', router_id: null })
    })
})
