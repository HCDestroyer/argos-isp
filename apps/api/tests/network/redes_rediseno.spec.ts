import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import {
    bloqueV6Unico,
    crearClienteFila,
    crearPlanFila,
    crearRouterFila,
    redUnica,
} from '#tests/core/fabricas'

/**
 * API del rediseño de Redes (decisión del PM, 17 dic 2026; `.claude/diseno/decisiones-pm.md`, ◆1 a ◆6):
 * nombre y siguiente red libre en los traslapes, servicios de una red, «No usar IPv6 en este router»,
 * redes de gestión y bloque IPv6 con sus pools sugeridos en un paso.
 */

type Cliente = any

/** /16 de esta suite (la base de pruebas se conserva entre corridas): se limpia antes de usarla. */
const RANGO = '172.29.0.0/16'

async function limpiarRango() {
    await db
        .from('network.redes_ipv4')
        .whereRaw('cidr <<= ?::cidr', [RANGO])
        .whereNotExists((q) =>
            q.from('network.ipv4_asignaciones as a').whereRaw('a.red_id = network.redes_ipv4.id'),
        )
        .delete()
}

async function crearServicio(client: Cliente, token: string, datos: Record<string, unknown>, status = 201) {
    return estado(
        client
            .post('/api/v1/servicios')
            .bearerToken(token)
            .json({ plantilla_facturacion_id: null, cliente_id: await crearClienteFila(), ...datos }),
        status,
    )
}

test.group('Redes · rediseño 17 dic · traslapes', (group) => {
    group.each.setup(limpiarRango)

    test('◆1: nombre de la otra red y la siguiente red libre, en la revisión y en el 409', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const nombreRouter = unico('MK Centro')
        const routerId = await crearRouterFila({ nombre: nombreRouter })
        const fibra = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: '172.29.4.0/22', tipo: 'estatico', nombre: 'Clientes fibra' }),
            201,
        )
        // la 172.29.8.0/24 está ocupada: la siguiente libre del mismo tamaño es la .9
        await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: '172.29.8.0/24', tipo: 'estatico' }),
            201,
        )

        const r = await estado(
            client.get('/api/v1/redes-ipv4/traslapes').qs({ cidr: '172.29.6.0/24' }).bearerToken(token),
            200,
        )
        assert.deepEqual(r.body(), [
            {
                red_id: fibra.body().id,
                cidr: '172.29.4.0/22',
                router_id: routerId,
                router_nombre: nombreRouter,
                nombre: 'Clientes fibra',
                relacion: 'contiene',
                siguiente_libre: '172.29.9.0/24',
                fuera_de_alcance: false,
            },
        ])

        // la misma red: «como «Clientes fibra»», y la siguiente /22 libre es la 172.29.12.0/22
        const igual = await estado(
            client.get('/api/v1/redes-ipv4/traslapes').qs({ cidr: '172.29.4.0/22' }).bearerToken(token),
            200,
        )
        assert.equal(igual.body()[0].siguiente_libre, '172.29.12.0/22')

        const guardar = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: '172.29.4.0/22', tipo: 'pool' }),
            409,
        )
        assert.equal(
            guardar.body().detail,
            `Esta red ya está agregada en el router «${nombreRouter}» como «Clientes fibra»`,
        )
        assert.containsSubset(guardar.body().traslape, {
            red_id: fibra.body().id,
            nombre: 'Clientes fibra',
            siguiente_libre: '172.29.12.0/22',
            fuera_de_alcance: false,
        })

        const dentro = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: '172.29.6.0/24', tipo: 'pool' }),
            409,
        )
        assert.equal(
            dentro.body().detail,
            `Se traslapa con 172.29.4.0/22 «Clientes fibra» del router «${nombreRouter}»`,
        )

        // editar la propia red: no choca consigo misma al buscar la siguiente libre
        const editando = await estado(
            client
                .get('/api/v1/redes-ipv4/traslapes')
                .qs({ cidr: '172.29.8.0/23', excluir_id: fibra.body().id })
                .bearerToken(token),
            200,
        )
        assert.equal(editando.body()[0].cidr, '172.29.8.0/24')
        assert.equal(editando.body()[0].siguiente_libre, '172.29.10.0/23')
    })

    test('◆1 fuera del alcance: sin nombre, con la siguiente libre', async ({ client, assert }) => {
        const admin = await usuarioConRoles(['admin'])
        const ajenoId = await crearRouterFila({ nombre: unico('MK Ajeno') })
        const propioId = await crearRouterFila()
        await estado(
            client
                .post(`/api/v1/routers/${ajenoId}/redes-ipv4`)
                .bearerToken(admin.token)
                .json({ cidr: '172.29.20.0/24', tipo: 'pool', nombre: 'Gestión ajena' }),
            201,
        )
        const rol = (await db.from('core.roles').where('nombre', 'tecnico').select('id').firstOrFail()) as {
            id: number
        }
        const acotado = await usuarioConRoles([])
        await db.table('core.usuarios_roles').insert({
            usuario_id: acotado.usuario.id,
            role_id: rol.id,
            alcance_tipo: 'router',
            alcance_id: propioId,
        })
        const r = await estado(
            client
                .get('/api/v1/redes-ipv4/traslapes')
                .qs({ cidr: '172.29.20.0/24' })
                .bearerToken(acotado.token),
            200,
        )
        assert.deepEqual(r.body(), [
            {
                red_id: null,
                cidr: '172.29.20.0/24',
                router_id: null,
                router_nombre: null,
                nombre: null,
                relacion: 'igual',
                siguiente_libre: '172.29.21.0/24',
                fuera_de_alcance: true,
            },
        ])
        const guardar = await estado(
            client
                .post(`/api/v1/routers/${propioId}/redes-ipv4`)
                .bearerToken(acotado.token)
                .json({ cidr: '172.29.20.0/24', tipo: 'pool' }),
            409,
        )
        assert.equal(guardar.body().traslape.nombre, null)
        assert.equal(guardar.body().traslape.siguiente_libre, '172.29.21.0/24')
    })

    test('◆1: sin espacio al final del rango privado, siguiente_libre es null', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        // 172.16.0.0/12 termina en 172.31.255.255: después de la última /24 no hay otra en el rango
        await db.from('network.redes_ipv4').whereRaw('cidr && ?::cidr', ['172.31.255.0/24']).delete()
        await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: '172.31.255.0/24', tipo: 'pool' }),
            201,
        )
        const r = await estado(
            client.get('/api/v1/redes-ipv4/traslapes').qs({ cidr: '172.31.255.0/24' }).bearerToken(token),
            200,
        )
        assert.isNull(r.body()[0].siguiente_libre)
        await db.from('network.redes_ipv4').whereRaw('cidr = ?::cidr', ['172.31.255.0/24']).delete()
    })
})

test.group('Redes · rediseño 17 dic · servicios de una red', () => {
    test('◆3: GET /servicios?red_ipv4_id= devuelve los servicios con IPv4 vigente de la red', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        const planId = await crearPlanFila({ dual_stack: 'v4' })
        const redA = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: redUnica(), tipo: 'estatico' }),
            201,
        )
        const redB = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: redUnica(), tipo: 'estatico' }),
            201,
        )
        const enA = await crearServicio(client, token, {
            router_id: routerId,
            plan_id: planId,
            red_ipv4_id: redA.body().id,
        })
        const enB = await crearServicio(client, token, {
            router_id: routerId,
            plan_id: planId,
            red_ipv4_id: redB.body().id,
        })

        const lista = await estado(
            client.get('/api/v1/servicios').qs({ red_ipv4_id: redA.body().id }).bearerToken(token),
            200,
        )
        assert.deepEqual(
            lista.body().data.map((s: { id: number }) => s.id),
            [enA.body().id],
        )
        const otra = await estado(
            client.get('/api/v1/servicios').qs({ red_ipv4_id: redB.body().id }).bearerToken(token),
            200,
        )
        assert.deepEqual(
            otra.body().data.map((s: { id: number }) => s.id),
            [enB.body().id],
        )

        // con alcance a otro router no ve los servicios de la red
        const rol = (await db.from('core.roles').where('nombre', 'tecnico').select('id').firstOrFail()) as {
            id: number
        }
        const acotado = await usuarioConRoles([])
        await db.table('core.usuarios_roles').insert({
            usuario_id: acotado.usuario.id,
            role_id: rol.id,
            alcance_tipo: 'router',
            alcance_id: await crearRouterFila(),
        })
        const ajena = await estado(
            client.get('/api/v1/servicios').qs({ red_ipv4_id: redA.body().id }).bearerToken(acotado.token),
            200,
        )
        assert.deepEqual(ajena.body().data, [])
    })
})

test.group('Redes · rediseño 17 dic · IPv6 desactivado', () => {
    test('◆4: «No usar IPv6» se edita con version, se audita y vacía los avisos de IPv6', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        const planId = await crearPlanFila({ dual_stack: 'ambos', tamano_prefijo_delegado: 56 })

        const antes = await estado(
            client.get(`/api/v1/routers/${routerId}/direccionamiento`).bearerToken(token),
            200,
        )
        assert.isFalse(antes.body().ipv6_desactivado)
        const planAntes = antes.body().planes.find((p: { plan_id: number }) => p.plan_id === planId)
        const codigos = (p: { avisos: Array<{ codigo: string }> }) => p.avisos.map((a) => a.codigo)
        assert.includeMembers(codigos(planAntes), ['sin_pool_enlace', 'sin_pool_delegacion'])

        const router = await estado(client.get(`/api/v1/routers/${routerId}`).bearerToken(token), 200)
        assert.isFalse(router.body().ipv6_desactivado)
        const editado = await estado(
            client
                .put(`/api/v1/routers/${routerId}`)
                .bearerToken(token)
                .json({ version: router.body().version, ipv6_desactivado: true }),
            200,
        )
        assert.isTrue(editado.body().ipv6_desactivado)
        assert.equal(editado.body().version, router.body().version + 1)

        // misma version otra vez: 409
        await estado(
            client
                .put(`/api/v1/routers/${routerId}`)
                .bearerToken(token)
                .json({ version: router.body().version, ipv6_desactivado: false }),
            409,
        )

        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'router', entidad_id: routerId, campo: 'ipv6_desactivado' })
            .first()
        assert.equal(JSON.parse(JSON.stringify(cambio.antes)), false)
        assert.equal(JSON.parse(JSON.stringify(cambio.despues)), true)

        const despues = await estado(
            client.get(`/api/v1/routers/${routerId}/direccionamiento`).bearerToken(token),
            200,
        )
        assert.isTrue(despues.body().ipv6_desactivado)
        const planDespues = despues.body().planes.find((p: { plan_id: number }) => p.plan_id === planId)
        assert.notIncludeMembers(codigos(planDespues), [
            'sin_pool_enlace',
            'sin_pool_delegacion',
            'sin_prefijos_enlace_libres',
            'sin_prefijos_delegados_libres',
        ])
        // la IPv4 sigue avisando: el router no tiene redes
        assert.include(codigos(planDespues), 'sin_ipv4')
    })
})

test.group('Redes · rediseño 17 dic · redes de gestión', (group) => {
    group.each.setup(limpiarRango)

    test('◆5: una red de gestión no se asigna a servicios ni suma en las cifras de clientes', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        const planId = await crearPlanFila({ dual_stack: 'v4' })
        const gestion = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: '172.29.30.0/24', tipo: 'estatico', uso: 'gestion', nombre: 'Antenas' }),
            201,
        )
        assert.equal(gestion.body().uso, 'gestion')
        assert.isFalse(gestion.body().publica)
        const cambios = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'red_ipv4', entidad_id: gestion.body().id, campo: 'uso' })
        assert.lengthOf(cambios, 1)

        // solo con la de gestión: el router no tiene de dónde dar IPv4
        const sinIp = await crearServicio(client, token, { router_id: routerId, plan_id: planId }, 422)
        assert.equal(sinIp.body().type, 'urn:argosisp:problema:sin_ipv4')
        const elegida = await crearServicio(
            client,
            token,
            { router_id: routerId, plan_id: planId, red_ipv4_id: gestion.body().id },
            422,
        )
        assert.equal(elegida.body().errors[0].field, 'red_ipv4_id')
        assert.equal(elegida.body().errors[0].rule, 'red_de_gestion')
        const fija = await crearServicio(
            client,
            token,
            { router_id: routerId, plan_id: planId, ipv4: '172.29.30.10' },
            422,
        )
        assert.equal(fija.body().errors[0].rule, 'red_de_gestion')

        const soloGestion = await estado(
            client.get(`/api/v1/routers/${routerId}/direccionamiento`).bearerToken(token),
            200,
        )
        assert.equal(soloGestion.body().ocupacion.ipv4.total, 0)
        const plan = soloGestion.body().planes.find((p: { plan_id: number }) => p.plan_id === planId)
        assert.equal(plan.ipv4.origen, 'ninguna')
        assert.equal(plan.avisos[0].codigo, 'sin_ipv4')
        assert.lengthOf(soloGestion.body().redes_ipv4, 1)

        // con una red de clientes: el servicio sale de ella
        const clientes = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: '172.29.31.0/29', tipo: 'pool' }),
            201,
        )
        assert.equal(clientes.body().uso, 'clientes')
        const servicio = await crearServicio(client, token, { router_id: routerId, plan_id: planId })
        assert.match(servicio.body().ipv4, /^172\.29\.31\./)
        const conAmbas = await estado(
            client.get(`/api/v1/routers/${routerId}/direccionamiento`).bearerToken(token),
            200,
        )
        assert.equal(conAmbas.body().ocupacion.ipv4.total, clientes.body().ocupacion.total)
        assert.equal(conAmbas.body().ocupacion.ipv4.asignadas, 1)

        // pasar a gestión una red con IPs asignadas: 422 con la lista
        const conServicios = await estado(
            client
                .put(`/api/v1/redes-ipv4/${clientes.body().id}`)
                .bearerToken(token)
                .json({ version: clientes.body().version, uso: 'gestion' }),
            422,
        )
        assert.equal(conServicios.body().type, 'urn:argosisp:problema:red_gestion_con_servicios')
        assert.include(conServicios.body().errors[0].message, `servicio ${servicio.body().id}`)

        // uso y publica que se contradicen: 422 en publica; uso publica = publica true
        const contradice = await estado(
            client
                .put(`/api/v1/redes-ipv4/${gestion.body().id}`)
                .bearerToken(token)
                .json({ version: gestion.body().version, uso: 'publica', publica: false }),
            422,
        )
        assert.equal(contradice.body().errors[0].field, 'publica')
        const publica = await estado(
            client
                .put(`/api/v1/redes-ipv4/${gestion.body().id}`)
                .bearerToken(token)
                .json({ version: gestion.body().version, uso: 'publica' }),
            200,
        )
        assert.equal(publica.body().uso, 'publica')
        assert.isTrue(publica.body().publica)
        // publica: false sola no la vuelve de gestión
        const privada = await estado(
            client
                .put(`/api/v1/redes-ipv4/${gestion.body().id}`)
                .bearerToken(token)
                .json({ version: publica.body().version, publica: false }),
            200,
        )
        assert.equal(privada.body().uso, 'clientes')
    })
})

test.group('Redes · rediseño 17 dic · bloque IPv6 con pools sugeridos', () => {
    test('◆6: crea el bloque y sus 2 pools sugeridos en una transacción', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        const prefijo = bloqueV6Unico()
        const previa = await estado(
            client
                .post('/api/v1/ipv6-bloques/vista-previa')
                .bearerToken(token)
                .json({ prefijo, tamano_delegado: 56 }),
            200,
        )

        const creado = await estado(
            client
                .post(`/api/v1/routers/${routerId}/ipv6-bloques`)
                .bearerToken(token)
                .header('X-Request-Id', unico('req'))
                .json({ prefijo, proveedor: 'Tigo', crear_pools_sugeridos: true, tamano_delegado: 56 }),
            201,
        )
        assert.equal(creado.body().prefijo, prefijo)
        assert.deepEqual(
            creado.body().pools.map((p: Record<string, unknown>) => ({
                tipo: p.tipo,
                prefijo: p.prefijo,
                tamano_entrega: p.tamano_entrega,
            })),
            previa.body().pools_sugeridos.map((p: Record<string, unknown>) => ({
                tipo: p.tipo,
                prefijo: p.prefijo,
                tamano_entrega: p.tamano_entrega,
            })),
        )
        for (const pool of creado.body().pools) assert.equal(pool.bloque_id, creado.body().id)

        // una fila de auditoría por bloque y por pool, y un solo `router.redes_cambiadas`
        const acciones = await db
            .from('audit.acciones')
            .where('accion', 'ipv6.crear')
            .where((q) =>
                q.where({ entidad_tipo: 'ipv6_bloque', entidad_id: creado.body().id }).orWhere((w) =>
                    w.where('entidad_tipo', 'ipv6_pool').whereIn(
                        'entidad_id',
                        creado.body().pools.map((p: { id: number }) => p.id),
                    ),
                ),
            )
        assert.lengthOf(acciones, 3)
        const eventos = await db
            .from('audit.outbox')
            .where('evento', 'router.redes_cambiadas')
            .whereRaw("(payload->>'router_id')::bigint = ?", [routerId])
        assert.lengthOf(eventos, 1)

        // la dirección del panel ya muestra el bloque con sus dos pools
        const dir = await estado(
            client.get(`/api/v1/routers/${routerId}/direccionamiento`).bearerToken(token),
            200,
        )
        assert.lengthOf(dir.body().bloques_ipv6[0].pools, 2)

        // sin crear_pools_sugeridos: pools vacío
        const solo = await estado(
            client
                .post(`/api/v1/routers/${routerId}/ipv6-bloques`)
                .bearerToken(token)
                .json({ prefijo: bloqueV6Unico() }),
            201,
        )
        assert.deepEqual(solo.body().pools, [])
    })

    test('◆6: si los pools no se pueden crear, no queda ni el bloque', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const routerId = await crearRouterFila()
        const raiz = bloqueV6Unico().replace('00::/40', '')
        const prefijo = `${raiz}00::/60`
        const r = await estado(
            client
                .post(`/api/v1/routers/${routerId}/ipv6-bloques`)
                .bearerToken(token)
                .json({ prefijo, crear_pools_sugeridos: true, tamano_delegado: 56 }),
            422,
        )
        assert.equal(r.body().errors[0].field, 'prefijo')
        const bloques = await db.from('network.ipv6_bloques').where('router_id', routerId)
        assert.lengthOf(bloques, 0)
    })
})
