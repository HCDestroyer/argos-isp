import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEscenarioRouter, crearPlanFila } from '#tests/core/fabricas'
import { conActor, tokenIris } from '#tests/core/ayudas_iris_0100'
import { PERMISOS_IRIS_CONTRATO } from '#core/integraciones_iris'

/**
 * Contrato Iris 0.15.1 §13.4 (A56): `POST /servicios/:id/cambiar-tipo` con el servicio activo, desde una
 * orden de Iris. La red la hace la edición del plan; el CATV y el prorrateo quedan fuera por ahora
 * (`.claude/integration/a6.md`).
 */

const PLAN_CABLE = { tipo_servicio: 'cable', componentes: '{cable}', bajada_kbps: null, subida_kbps: null }

async function activo(client: any, token: string, planId: number, routerId: number | null) {
    const r = await estado(
        client
            .post('/api/v1/servicios')
            .bearerToken(token)
            .json({
                plantilla_facturacion_id: null,
                cliente_id: await crearClienteFila(),
                ...(routerId === null ? { tipo_servicio: 'cable' } : { router_id: routerId }),
                plan_id: planId,
            }),
        201,
    )
    return r.body() as Record<string, any>
}

function cambiarTipo(client: any, token: string, id: number, cuerpo: Record<string, unknown>) {
    return client
        .post(`/api/v1/servicios/${id}/cambiar-tipo`)
        .bearerToken(token)
        .header('Idempotency-Key', `iris:tipo:${randomUUID()}`)
        .json({ origen_tipo: 'iris_orden', origen_id: '91', ...cuerpo })
}

async function eventosDe(servicioId: number, evento: string) {
    return db
        .from('audit.outbox')
        .where('evento', evento)
        .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [servicioId])
        .orderBy('id')
}

const vigentes = (servicioId: number) =>
    db.from('network.ipv4_asignaciones').where('servicio_id', servicioId).whereNull('fin')

test.group('Cambiar el tipo de un servicio activo (Iris 0.15.1 §13.4)', () => {
    test('de internet a cable: libera la IP, queda sin router, mismo estado y config_cambiada con la orden', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { routerId } = await crearEscenarioRouter()
        const s = await activo(client, token, await crearPlanFila(), routerId)
        assert.equal(s.estado, 'activo')
        assert.isNotEmpty(await vigentes(s.id))
        const planCable = await crearPlanFila(PLAN_CABLE)

        const r = await estado(
            cambiarTipo(client, token, s.id, {
                plan_id: planCable,
                motivo: 'quitar_internet',
                version: s.version,
            }),
            200,
        )
        assert.containsSubset(r.body(), {
            plan_id: planCable,
            router_id: null,
            tipo_servicio: 'cable',
            estado: 'activo',
        })
        assert.lengthOf(await vigentes(s.id), 0)
        const [config] = await eventosDe(s.id, 'servicio.config_cambiada')
        assert.includeMembers(config.payload.campos, ['plan', 'tipo_servicio'])
        assert.include(config.payload, { origen_tipo: 'iris_orden', origen_id: '91' })
        assert.lengthOf(await eventosDe(s.id, 'servicio.estado_cambiado'), 0)
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'servicios.cambiar_tipo', entidad_tipo: 'servicio', entidad_id: s.id })
            .first()
        assert.isNotNull(accion)
    })

    test('de cable a cable con internet: router_requerido sin router; con router asigna IP y PPPoE', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { routerId } = await crearEscenarioRouter()
        const s = await activo(client, token, await crearPlanFila(PLAN_CABLE), null)
        const mixto = await crearPlanFila({ tipo_servicio: 'mixto', componentes: '{cable,internet}' })

        const sinRouter = await cambiarTipo(client, token, s.id, {
            plan_id: mixto,
            motivo: 'agregar_internet',
            version: s.version,
        })
        sinRouter.assertStatus(422)
        assert.equal(sinRouter.body().type, 'urn:argosisp:problema:router_requerido')

        const r = await estado(
            cambiarTipo(client, token, s.id, {
                plan_id: mixto,
                router_id: routerId,
                motivo: 'agregar_internet',
                version: s.version,
            }),
            200,
        )
        assert.containsSubset(r.body(), {
            plan_id: mixto,
            router_id: routerId,
            tipo_servicio: 'mixto',
            componentes: ['cable', 'internet'],
            estado: 'activo',
        })
        assert.isNotNull(r.body().user_ppp)
        assert.isNotEmpty(await vigentes(s.id))
        const [config] = await eventosDe(s.id, 'servicio.config_cambiada')
        assert.includeMembers(config.payload.campos, ['plan', 'tipo_servicio', 'router'])
        assert.isNotEmpty(await eventosDe(s.id, 'asignacion.cambiada'))
    })

    test('errores: no activo, versión vieja, plan no aplicable, otro sin texto y origen que no es Iris', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { routerId } = await crearEscenarioRouter()
        const planCable = await crearPlanFila(PLAN_CABLE)
        const s = await activo(client, token, await crearPlanFila(), routerId)

        const viejo = await cambiarTipo(client, token, s.id, {
            plan_id: planCable,
            motivo: 'quitar_internet',
            version: s.version + 3,
        })
        viejo.assertStatus(409)
        const empresarial = await crearPlanFila({ ...PLAN_CABLE, tipo: 'empresarial' })
        const otroModo = await cambiarTipo(client, token, s.id, {
            plan_id: empresarial,
            motivo: 'quitar_internet',
            version: s.version,
        })
        otroModo.assertStatus(422)
        assert.equal(otroModo.body().type, 'urn:argosisp:problema:plan_no_permitido')
        const deOtroRouter = await crearPlanFila({ global: false })
        const otro = await crearEscenarioRouter()
        await db.table('network.planes_routers').insert({ plan_id: deOtroRouter, router_id: otro.routerId })
        const fueraDelRouter = await cambiarTipo(client, token, s.id, {
            plan_id: deOtroRouter,
            motivo: 'otro',
            motivo_texto: 'cambio de plan',
            version: s.version,
        })
        fueraDelRouter.assertStatus(422)
        assert.equal(fueraDelRouter.body().type, 'urn:argosisp:problema:plan_no_permitido')
        const sinTexto = await cambiarTipo(client, token, s.id, {
            plan_id: planCable,
            motivo: 'otro',
            version: s.version,
        })
        sinTexto.assertStatus(422)
        const panel = await cambiarTipo(client, token, s.id, {
            plan_id: planCable,
            motivo: 'quitar_internet',
            version: s.version,
            origen_tipo: 'panel',
        })
        panel.assertStatus(422)

        // en pendiente_instalacion se usa cambiar-plan
        await db
            .from('core.servicios')
            .where('id', s.id)
            .update({ estado: 'pendiente_instalacion', instalado_en: null })
        const pendiente = await cambiarTipo(client, token, s.id, {
            plan_id: planCable,
            motivo: 'quitar_internet',
            version: s.version,
        })
        pendiente.assertStatus(422)
        assert.equal(pendiente.body().type, 'urn:argosisp:problema:servicio_no_activo')
        const fila = await db.from('core.servicios').where('id', s.id).firstOrFail()
        assert.equal(Number(fila.router_id), routerId)
        assert.equal(fila.version, s.version)
    })

    test('token de Iris: tiene el permiso; el asistente de IA nunca', async ({ client, assert }) => {
        assert.include([...PERMISOS_IRIS_CONTRATO], 'servicios.cambiar_tipo')
        const { token } = await usuarioConRoles(['admin'])
        const { routerId } = await crearEscenarioRouter()
        const s = await activo(client, token, await crearPlanFila(), routerId)
        const iris = await tokenIris()
        const cuerpo = {
            plan_id: await crearPlanFila(PLAN_CABLE),
            motivo: 'quitar_internet',
            version: s.version,
            origen_tipo: 'iris_orden',
            origen_id: '92',
        }
        const ia = await conActor(
            client
                .post(`/api/v1/servicios/${s.id}/cambiar-tipo`)
                .bearerToken(iris)
                .header('Idempotency-Key', `iris:tipo:${randomUUID()}`),
            'asistente_ia',
        ).json(cuerpo)
        ia.assertStatus(403)
        assert.equal(ia.body().type, 'urn:argosisp:problema:actor_ia_no_permitido')
        const ok = await conActor(
            client
                .post(`/api/v1/servicios/${s.id}/cambiar-tipo`)
                .bearerToken(iris)
                .header('Idempotency-Key', `iris:tipo:${randomUUID()}`),
        ).json(cuerpo)
        ok.assertStatus(200)
        assert.equal(ok.body().tipo_servicio, 'cable')
    })
})
