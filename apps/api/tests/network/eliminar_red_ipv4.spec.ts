import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearPlanFila, crearRouterFila, redUnica } from '#tests/core/fabricas'

/**
 * `DELETE /redes-ipv4/:id` (`redes.eliminar`, diseño de Redes del 17 dic): solo sin IPs vigentes
 * (422 `red_con_ips` con la lista), sin servidor PPPoE que la use (409 `red_con_servidor`); conserva
 * el historial, audita y emite `router.redes_cambiadas`. Postgres real.
 */

async function crearRed(routerId: number) {
    const [fila] = (await db
        .table('network.redes_ipv4')
        .insert({ router_id: routerId, tipo: 'estatico', cidr: redUnica() })
        .returning('id')) as Array<{ id: number }>
    return fila!.id
}

async function crearServicio(client: any, token: string, routerId: number, planId: number) {
    const r = await estado(
        client
            .post('/api/v1/servicios')
            .bearerToken(token)
            .json({
                plantilla_facturacion_id: null,
                cliente_id: await crearClienteFila(),
                router_id: routerId,
                plan_id: planId,
            }),
        201,
    )
    return r.body() as Record<string, any>
}

test.group('Redes IPv4 · eliminar', () => {
    test('con IPs vigentes: 422 red_con_ips con la lista y no cambia nada', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        const redId = await crearRed(routerId)
        const planId = await crearPlanFila({ dual_stack: 'v4' })
        const a = await crearServicio(client, token, routerId, planId)
        const b = await crearServicio(client, token, routerId, planId)

        const r = await estado(client.delete(`/api/v1/redes-ipv4/${redId}`).bearerToken(token), 422)
        assert.equal(r.body().type, 'urn:argosisp:problema:red_con_ips')
        assert.lengthOf(r.body().errors, 2)
        assert.include(r.body().errors[0].message, String(a.ipv4))
        assert.include(r.body().errors[1].message, String(b.ipv4))
        assert.include(r.body().detail, '2 IPs asignadas')
        assert.isNotNull(await db.from('network.redes_ipv4').where('id', redId).first())
    })

    test('sin IPs vigentes: borra, conserva el historial, audita y emite router.redes_cambiadas', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        const redId = await crearRed(routerId)
        const planId = await crearPlanFila({ dual_stack: 'v4' })
        const servicio = await crearServicio(client, token, routerId, planId)
        await estado(
            client
                .post(`/api/v1/servicios/${servicio.id}/retirar`)
                .bearerToken(token)
                .json({ motivo: 'baja' }),
            200,
        )

        const r = await estado(client.delete(`/api/v1/redes-ipv4/${redId}`).bearerToken(token), 204)
        const requestId = r.header('x-request-id')
        assert.isNull(await db.from('network.redes_ipv4').where('id', redId).first())

        const historial = (await db
            .from('network.ipv4_asignaciones')
            .where('servicio_id', servicio.id)
            .select('red_id', db.raw('host(ip) AS ip'), 'fin')) as Array<{
            red_id: number | null
            ip: string
            fin: Date
        }>
        assert.lengthOf(historial, 1)
        assert.isNull(historial[0]!.red_id)
        assert.equal(historial[0]!.ip, servicio.ipv4)
        assert.isNotNull(historial[0]!.fin)

        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'redes.eliminar', entidad_tipo: 'red_ipv4', entidad_id: redId })
            .first()
        assert.equal(accion.resultado, 'ok')
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'red_ipv4', entidad_id: redId, campo: 'cidr' })
            .orderBy('id', 'desc')
            .first()
        assert.isNull(cambio.despues)

        const eventos = await db
            .from('audit.outbox')
            .where({ evento: 'router.redes_cambiadas', request_id: requestId })
            .select('payload')
        assert.deepEqual(
            eventos.map((e: any) => Number(e.payload.router_id)),
            [routerId],
        )

        await estado(client.get(`/api/v1/redes-ipv4/${redId}`).bearerToken(token), 404)
    })

    test('con servidor PPPoE que la usa: 409 red_con_servidor', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        const redId = await crearRed(routerId)
        await db.table('network.servidores_pppoe').insert({
            router_id: routerId,
            nombre: 'pppoe-prueba',
            interfaz: 'ether2',
            service_name: 'pppoe-prueba',
            red_ipv4_id: redId,
            estado: 'adoptado',
        })
        const r = await estado(client.delete(`/api/v1/redes-ipv4/${redId}`).bearerToken(token), 409)
        assert.equal(r.body().type, 'urn:argosisp:problema:red_con_servidor')
    })

    test('permiso: técnico sí; cajero y soporte 403', async ({ client }) => {
        const routerId = await crearRouterFila()
        for (const rol of ['cajero', 'soporte']) {
            const { token } = await usuarioConRoles([rol])
            const redId = await crearRed(routerId)
            await estado(client.delete(`/api/v1/redes-ipv4/${redId}`).bearerToken(token), 403)
        }
        const { token } = await usuarioConRoles(['tecnico'])
        await estado(client.delete(`/api/v1/redes-ipv4/${await crearRed(routerId)}`).bearerToken(token), 204)
        await estado(client.delete('/api/v1/redes-ipv4/999999999').bearerToken(token), 404)
    })
})
