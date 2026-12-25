import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { unico } from '#tests/ayudas'
import { crearRouterFila } from '#tests/core/fabricas'
import { chequeoProxiesConfiables, saludSistema } from '#monitoreo/salud'

/**
 * Auditoría de seguridad 2026-12, pedido PORTAL-8 de A5: la salud avisa si `PORTAL_PROXIES_CONFIABLES`
 * se solapa con una red de clientes de un router (un cliente de esa red podría suplantar otra IP con
 * `X-Forwarded-For`).
 */

// Rango de documentación que ninguna otra prueba usa para redes de clientes
const RED = '203.0.113.0/26'
const POOL_V6 = '2001:db8:fe00::/44'

test.group('monitoreo · proxies de confianza contra redes de clientes', (group) => {
    let redId = 0
    let poolId = 0
    let bloqueId = 0
    const previo = process.env.PORTAL_PROXIES_CONFIABLES
    group.setup(async () => {
        const routerId = await crearRouterFila({ nombre: unico('Torre proxies') })
        const [red] = (await db
            .table('network.redes_ipv4')
            .insert({ router_id: routerId, cidr: RED, gateway: '203.0.113.1', tipo: 'estatico' })
            .returning('id')) as Array<{ id: number }>
        redId = Number(red!.id)
        const [bloque] = (await db
            .table('network.ipv6_bloques')
            .insert({ router_id: routerId, prefijo: '2001:db8:fe00::/40', nombre: unico('Bloque proxies') })
            .returning('id')) as Array<{ id: number }>
        bloqueId = Number(bloque!.id)
        if (bloqueId) {
            const [pool] = (await db
                .table('network.ipv6_pools')
                .insert({ bloque_id: bloqueId, prefijo: POOL_V6, tipo: 'delegacion', tamano_entrega: 56 })
                .returning('id')) as Array<{ id: number }>
            poolId = Number(pool!.id)
        }
        return async () => {
            if (previo === undefined) delete process.env.PORTAL_PROXIES_CONFIABLES
            else process.env.PORTAL_PROXIES_CONFIABLES = previo
            await db.from('network.redes_ipv4').where('id', redId).delete()
            if (poolId) await db.from('network.ipv6_pools').where('id', poolId).delete()
            if (bloqueId) await db.from('network.ipv6_bloques').where('id', bloqueId).delete()
        }
    })

    test('sin la variable no hay componente; entradas inválidas se ignoran', async ({ assert }) => {
        assert.isNull(await chequeoProxiesConfiables(''))
        assert.isNull(await chequeoProxiesConfiables('no-es-ip, 10.0.0.0/99, 1.2.3.4/8/1'))
    })

    test('una red de proxies que no toca redes de clientes queda ok', async ({ assert }) => {
        const c = await chequeoProxiesConfiables('198.51.100.250/32')
        assert.equal(c!.id, 'proxies_confiables')
        assert.equal(c!.estado, 'ok')
        assert.equal(c!.metricas.solapes, 0)
    })

    test('si se solapa con una red de clientes sale degradado con la red y el router', async ({ assert }) => {
        const c = await chequeoProxiesConfiables('172.30.0.0/24, 203.0.113.32/27')
        assert.equal(c!.estado, 'degradado')
        assert.include(c!.detalle, RED)
        assert.include(c!.detalle, 'Torre proxies')
        assert.include(c!.detalle, 'X-Forwarded-For')
        // también una IP suelta dentro de la red
        const ip = await chequeoProxiesConfiables('203.0.113.5')
        assert.equal(ip!.estado, 'degradado')
    })

    test('IPv6: un pool de delegación dentro de la lista también cuenta', async ({ assert }) => {
        const c = await chequeoProxiesConfiables('2001:db8:fe00::/48')
        assert.equal(c!.estado, 'degradado')
        assert.include(c!.detalle, POOL_V6)
        assert.include(c!.detalle, 'Torre proxies')
    })

    test('la salud del sistema lo incluye con la variable puesta', async ({ assert }) => {
        process.env.PORTAL_PROXIES_CONFIABLES = '203.0.113.0/24'
        const salud = await saludSistema()
        const c = salud.componentes.find((x) => x.id === 'proxies_confiables')
        assert.equal(c?.estado, 'degradado')
    })
})
