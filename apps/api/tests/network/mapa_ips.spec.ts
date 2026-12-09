import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, usuarioConRoles, soloEmpresaPrincipal } from '#tests/ayudas'
import {
    crearClienteFila,
    crearEmpresaFila,
    crearPlanFila,
    crearServicioFila,
    crearRouterFila,
    redUnica,
    bloqueV6Unico,
} from '#tests/core/fabricas'

/**
 * Mapa IP por IP de una red IPv4 y prefijos IPv6 de un pool (`GET /redes-ipv4/:id/mapa`,
 * `GET /ipv6-pools/:id/mapa`): paginación estable, cuentas iguales a `ocupacion`, alcance.
 */

async function redConAsignaciones(opciones: {
    rango?: [number, number]
    asignar: number[]
    empresaId?: number
}) {
    const routerId = await crearRouterFila()
    const cidr = redUnica()
    const base = cidr.replace('.0/24', '')
    const [red] = (await db
        .table('network.redes_ipv4')
        .insert({
            router_id: routerId,
            cidr,
            gateway: `${base}.1`,
            tipo: 'estatico',
            rango_inicio: opciones.rango ? `${base}.${opciones.rango[0]}` : null,
            rango_fin: opciones.rango ? `${base}.${opciones.rango[1]}` : null,
        })
        .returning('id')) as Array<{ id: number }>
    const planId = await crearPlanFila()
    const servicios: Record<number, number> = {}
    for (const n of opciones.asignar) {
        const clienteId = await crearClienteFila()
        const servicioId = await crearServicioFila({
            cliente_id: clienteId,
            router_id: routerId,
            plan_id: planId,
            ...(opciones.empresaId ? { empresa_id: opciones.empresaId } : {}),
        })
        await db.table('network.ipv4_asignaciones').insert({
            servicio_id: servicioId,
            red_id: red!.id,
            ip: `${base}.${n}`,
        })
        servicios[n] = servicioId
    }
    return { routerId, redId: red!.id, base, servicios }
}

async function todas(client: any, token: string, redId: number, query = '', limit = 50) {
    const filas: Array<Record<string, any>> = []
    let cursor: string | null = null
    let paginas = 0
    do {
        const url: string =
            `/api/v1/redes-ipv4/${redId}/mapa?limit=${limit}${query}` + (cursor ? `&cursor=${cursor}` : '')
        const r = await estado(client.get(url).bearerToken(token), 200)
        filas.push(...r.body().data)
        cursor = r.body().nextCursor
        paginas++
    } while (cursor)
    return { filas, paginas }
}

test.group('Red · mapa de IPs IPv4', () => {
    test('pagina por cursor sin repetir ni saltar, en orden, y las cuentas cuadran con ocupacion', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { redId, base } = await redConAsignaciones({ rango: [10, 200], asignar: [10, 11, 50, 250] })
        const respuestaRed = await estado(client.get(`/api/v1/redes-ipv4/${redId}`).bearerToken(token), 200)
        const red = respuestaRed.body()
        const { filas, paginas } = await todas(client, token, redId)
        assert.isAbove(paginas, 1)
        // .1 a .254: las utilizables de un /24
        assert.lengthOf(filas, 254)
        assert.equal(filas[0]!.ip, `${base}.1`)
        assert.equal(filas[253]!.ip, `${base}.254`)
        assert.lengthOf(new Set(filas.map((f) => f.ip)), 254)
        const cuenta = (e: string) => filas.filter((f) => f.estado === e).length
        assert.equal(cuenta('asignada'), red.ocupacion.asignadas)
        assert.equal(cuenta('libre'), red.ocupacion.libres)
        assert.equal(cuenta('reservada') + cuenta('gateway'), red.ocupacion.reservadas)
        assert.equal(cuenta('gateway'), 1)
        assert.equal(filas[0]!.estado, 'gateway')
        // .250 está asignada aunque quede fuera del rango; .2 fuera de rango y libre de nadie: reservada
        assert.equal(filas.find((f) => f.ip === `${base}.250`)!.estado, 'asignada')
        assert.equal(filas.find((f) => f.ip === `${base}.2`)!.estado, 'reservada')
        assert.equal(filas.find((f) => f.ip === `${base}.12`)!.estado, 'libre')
    })

    test('asignada trae servicio, cliente, user_ppp, plan y desde; la libre no trae nada', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { redId, base, servicios } = await redConAsignaciones({ asignar: [18] })
        const r = await estado(
            client.get(`/api/v1/redes-ipv4/${redId}/mapa?desde=${base}.17&limit=3`).bearerToken(token),
            200,
        )
        const [a, b, c] = r.body().data
        assert.equal(a.ip, `${base}.17`)
        assert.equal(a.estado, 'libre')
        assert.isNull(a.servicio_id)
        assert.equal(b.ip, `${base}.18`)
        assert.equal(b.estado, 'asignada')
        assert.equal(b.servicio_id, servicios[18])
        assert.isString(b.cliente_nombre)
        assert.isString(b.user_ppp)
        assert.isString(b.plan_nombre)
        assert.isString(b.desde)
        assert.isFalse(b.restringida)
        assert.equal(c.ip, `${base}.19`)
        assert.isNotNull(r.body().nextCursor)
    })

    test('filtros por estado, suspendido y búsqueda', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { redId, base, servicios } = await redConAsignaciones({ asignar: [20, 21, 22] })
        await db.from('core.servicios').where('id', servicios[21]!).update({ estado: 'suspendido' })
        const asignadas = await todas(client, token, redId, '&estado=asignada')
        assert.deepEqual(
            asignadas.filas.map((f) => f.ip),
            [`${base}.20`, `${base}.21`, `${base}.22`],
        )
        const susp = await todas(client, token, redId, '&estado=suspendido')
        assert.deepEqual(
            susp.filas.map((f) => f.ip),
            [`${base}.21`],
        )
        const gw = await todas(client, token, redId, '&estado=gateway')
        assert.deepEqual(
            gw.filas.map((f) => f.ip),
            [`${base}.1`],
        )
        const filaPpp = await db.from('core.servicios').where('id', servicios[22]!).first()
        const ppp = filaPpp.user_ppp as string
        const q = await todas(client, token, redId, `&q=${encodeURIComponent(ppp)}`)
        assert.deepEqual(
            q.filas.map((f) => f.ip),
            [`${base}.22`],
        )
        const ip = await todas(client, token, redId, `&q=${encodeURIComponent(`${base}.20`)}`)
        // texto parcial de la IP: .20, .200 a .209
        assert.deepEqual(
            ip.filas.map((f) => f.ip),
            [`${base}.20`, ...Array.from({ length: 10 }, (_, i) => `${base}.20${i}`)],
        )
    })

    test('permisos, red inexistente y validación', async ({ client }) => {
        const { redId } = await redConAsignaciones({ asignar: [] })
        const sinPermiso = await usuarioConRoles(['cajero'])
        await estado(client.get(`/api/v1/redes-ipv4/${redId}/mapa`).bearerToken(sinPermiso.token), 403)
        const { token } = await usuarioConRoles(['lectura'])
        await estado(client.get(`/api/v1/redes-ipv4/${redId}/mapa`).bearerToken(token), 200)
        await estado(client.get(`/api/v1/redes-ipv4/999999999/mapa`).bearerToken(token), 404)
        await estado(client.get(`/api/v1/redes-ipv4/${redId}/mapa?estado=roto`).bearerToken(token), 422)
        await estado(client.get(`/api/v1/redes-ipv4/${redId}/mapa?cursor=zzz`).bearerToken(token), 422)
        await estado(client.get(`/api/v1/redes-ipv4/${redId}/mapa`), 401)
    })

    test('multiempresa: la IP de un servicio de otra empresa sale ocupada pero sin sus datos', async ({
        client,
        assert,
        cleanup,
    }) => {
        cleanup(() => soloEmpresaPrincipal())
        const otra = await crearEmpresaFila()
        const { token } = await usuarioConRoles(['admin'])
        const { redId, base } = await redConAsignaciones({ asignar: [30], empresaId: otra })
        const propia = await estado(
            client
                .get(`/api/v1/redes-ipv4/${redId}/mapa?desde=${base}.30&limit=1`)
                .bearerToken(token)
                .header('X-Empresa-Id', String(otra)),
            200,
        )
        assert.isString(propia.body().data[0].cliente_nombre)
        assert.isFalse(propia.body().data[0].restringida)
        const ajena = await estado(
            client
                .get(`/api/v1/redes-ipv4/${redId}/mapa?desde=${base}.30&limit=1`)
                .bearerToken(token)
                .header('X-Empresa-Id', '1'),
            200,
        )
        const fila = ajena.body().data[0]
        assert.equal(fila.estado, 'asignada')
        assert.isTrue(fila.restringida)
        assert.isNull(fila.cliente_nombre)
        assert.isNull(fila.servicio_id)
        assert.isNull(fila.user_ppp)
        // el filtro por texto tampoco la encuentra por el nombre del cliente ajeno
        const filaCliente = await db.from('core.clientes').orderBy('id', 'desc').first()
        const nombre = filaCliente.nombre as string
        const buscada = await estado(
            client
                .get(`/api/v1/redes-ipv4/${redId}/mapa?q=${encodeURIComponent(nombre)}`)
                .bearerToken(token)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.lengthOf(buscada.body().data, 0)
    })
})

test.group('Red · mapa de prefijos IPv6 de un pool', () => {
    test('lista los prefijos vigentes del pool con su servicio y pagina por cursor', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        const bloqueV6 = bloqueV6Unico()
        const raiz = bloqueV6.replace('00::/40', '')
        const [bloque] = (await db
            .table('network.ipv6_bloques')
            .insert({ router_id: routerId, prefijo: bloqueV6 })
            .returning('id')) as Array<{ id: number }>
        const [pool] = (await db
            .table('network.ipv6_pools')
            .insert({ bloque_id: bloque!.id, prefijo: `${raiz}00::/48`, tipo: 'enlace', tamano_entrega: 64 })
            .returning('id')) as Array<{ id: number }>
        for (let i = 0; i < 3; i++) {
            const servicioId = await crearServicioFila({
                cliente_id: await crearClienteFila(),
                router_id: routerId,
            })
            await db.table('network.ipv6_asignaciones').insert({
                servicio_id: servicioId,
                pool_id: pool!.id,
                prefijo: `${raiz}00:${i}::/64`,
                tipo: 'enlace',
            })
        }
        const pagina1 = await estado(
            client.get(`/api/v1/ipv6-pools/${pool!.id}/mapa?limit=2`).bearerToken(token),
            200,
        )
        assert.lengthOf(pagina1.body().data, 2)
        assert.isNotNull(pagina1.body().nextCursor)
        const pagina2 = await estado(
            client
                .get(`/api/v1/ipv6-pools/${pool!.id}/mapa?limit=2&cursor=${pagina1.body().nextCursor}`)
                .bearerToken(token),
            200,
        )
        assert.lengthOf(pagina2.body().data, 1)
        assert.isNull(pagina2.body().nextCursor)
        assert.isString(pagina1.body().data[0].cliente_nombre)
        const pool404 = await client.get('/api/v1/ipv6-pools/999999999/mapa').bearerToken(token)
        assert.equal(pool404.status(), 404)
        const filaTotal = await db
            .from('network.ipv6_asignaciones')
            .where('pool_id', pool!.id)
            .count('* as n')
            .first()
        assert.equal(Number(filaTotal.n), 3)
    })
})
