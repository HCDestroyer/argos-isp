import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearRouterFila, redUnica } from '#tests/core/fabricas'

/**
 * Red repetida o traslapada (reporte del PM, 16 dic): el 409 `red_traslapada` dice en palabras
 * simples con qué red y de qué router choca (`detail`, `errors[]` con `field: cidr` y la extensión
 * `traslape`), y `GET /redes-ipv4/traslapes` lo revisa antes de guardar.
 */
test.group('Redes IPv4 · traslape', () => {
    test('guardar la misma red: 409 con el motivo, el campo y la red con la que choca', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['tecnico'])
        const nombre = unico('MK Norte')
        const routerId = await crearRouterFila({ nombre })
        const cidr = redUnica()
        const creada = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr, tipo: 'pool' }),
            201,
        )

        const repetida = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr, tipo: 'pool' }),
            409,
        )
        const cuerpo = repetida.body()
        assert.equal(cuerpo.type, 'urn:argosisp:problema:red_traslapada')
        assert.equal(cuerpo.detail, `Esta red ya está agregada en el router «${nombre}»`)
        assert.deepEqual(cuerpo.errors, [
            {
                field: 'cidr',
                message: `Esta red ya está agregada en el router «${nombre}»`,
                rule: 'red_traslapada',
            },
        ])
        assert.containsSubset(cuerpo.traslape, {
            nombre: null,
            red_id: creada.body().id,
            cidr,
            router_id: routerId,
            router_nombre: nombre,
            relacion: 'igual',
            fuera_de_alcance: false,
        })

        // Una red más chica dentro de la registrada, desde otro router.
        const base = cidr.replace('.0/24', '')
        const otroRouter = await crearRouterFila()
        const dentro = await estado(
            client
                .post(`/api/v1/routers/${otroRouter}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: `${base}.128/25`, tipo: 'pool' }),
            409,
        )
        assert.equal(dentro.body().detail, `Se traslapa con ${cidr} del router «${nombre}»`)
        assert.equal(dentro.body().errors[0].field, 'cidr')
        assert.equal(dentro.body().traslape.relacion, 'contiene')

        // Al editar otra red hacia la misma: también dice con cuál choca.
        const otra = await estado(
            client
                .post(`/api/v1/routers/${otroRouter}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: redUnica(), tipo: 'pool' }),
            201,
        )
        const editada = await estado(
            client
                .put(`/api/v1/redes-ipv4/${otra.body().id}`)
                .bearerToken(token)
                .json({ version: otra.body().version, cidr }),
            409,
        )
        assert.equal(editada.body().detail, `Esta red ya está agregada en el router «${nombre}»`)
        assert.equal(editada.body().errors[0].field, 'cidr')

        // Nada quedó guardado: la red sigue una sola vez.
        const filas = await db.from('network.redes_ipv4').whereRaw('cidr = ?::cidr', [cidr]).count('* as n')
        assert.equal(Number(filas[0].n), 1)
    })

    test('GET /redes-ipv4/traslapes: la misma red primero, la que la contiene y la que cabe dentro', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['tecnico'])
        const nombre = unico('MK Sur')
        const routerId = await crearRouterFila({ nombre })
        const cidr = redUnica()
        const base = cidr.replace('.0/24', '')
        const red = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr, tipo: 'pool' }),
            201,
        )

        const igual = await estado(
            client.get('/api/v1/redes-ipv4/traslapes').qs({ cidr }).bearerToken(token),
            200,
        )
        assert.containsSubset(igual.body(), [
            {
                nombre: null,
                red_id: red.body().id,
                cidr,
                router_id: routerId,
                router_nombre: nombre,
                relacion: 'igual',
                fuera_de_alcance: false,
            },
        ])

        // Con bits de host se revisa su red; una /25 de adentro choca con la /24.
        const conHost = await estado(
            client
                .get('/api/v1/redes-ipv4/traslapes')
                .qs({ cidr: `${base}.200/25` })
                .bearerToken(token),
            200,
        )
        assert.equal(conHost.body()[0].relacion, 'contiene')
        assert.equal(conHost.body()[0].cidr, cidr)

        // La red que se edita no choca consigo misma.
        const editando = await estado(
            client
                .get('/api/v1/redes-ipv4/traslapes')
                .qs({ cidr, excluir_id: red.body().id })
                .bearerToken(token),
            200,
        )
        assert.deepEqual(editando.body(), [])

        // Una red libre: lista vacía. Un CIDR mal escrito: 422 en `cidr`.
        await estado(
            client.get('/api/v1/redes-ipv4/traslapes').qs({ cidr: '198.51.100.0/24' }).bearerToken(token),
            200,
        )
        const malo = await estado(
            client.get('/api/v1/redes-ipv4/traslapes').qs({ cidr: '999.1.1.0/24' }).bearerToken(token),
            422,
        )
        assert.equal(malo.body().errors[0].field, 'cidr')
    })

    test('traslapes con un router fuera del alcance: sale el choque, sin la red ni el router', async ({
        client,
        assert,
    }) => {
        const admin = await usuarioConRoles(['tecnico'])
        const ajenoId = await crearRouterFila({ nombre: unico('MK Ajeno') })
        const propioId = await crearRouterFila()
        const cidr = redUnica()
        await estado(
            client
                .post(`/api/v1/routers/${ajenoId}/redes-ipv4`)
                .bearerToken(admin.token)
                .json({ cidr, tipo: 'pool' }),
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
            client.get('/api/v1/redes-ipv4/traslapes').qs({ cidr }).bearerToken(acotado.token),
            200,
        )
        assert.containsSubset(r.body(), [
            {
                nombre: null,
                red_id: null,
                cidr,
                router_id: null,
                router_nombre: null,
                relacion: 'igual',
                fuera_de_alcance: true,
            },
        ])

        // Al guardar la misma red en su router: 409 sin el nombre ni el id del router ajeno.
        const guardar = await estado(
            client
                .post(`/api/v1/routers/${propioId}/redes-ipv4`)
                .bearerToken(acotado.token)
                .json({ cidr, tipo: 'pool' }),
            409,
        )
        assert.equal(guardar.body().detail, 'Esta red ya está agregada en otro router, fuera de tu alcance')
        assert.equal(guardar.body().errors[0].field, 'cidr')
        assert.containsSubset(guardar.body().traslape, {
            nombre: null,
            red_id: null,
            cidr,
            router_id: null,
            router_nombre: null,
            relacion: 'igual',
            fuera_de_alcance: true,
        })
    })

    test('999.1.1.0/24 al agregar: 422 en `cidr`, no un error interno', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['tecnico'])
        const routerId = await crearRouterFila()
        const r = await estado(
            client
                .post(`/api/v1/routers/${routerId}/redes-ipv4`)
                .bearerToken(token)
                .json({ cidr: '999.1.1.0/24', tipo: 'pool' }),
            422,
        )
        assert.equal(r.body().errors[0].field, 'cidr')
    })
})
