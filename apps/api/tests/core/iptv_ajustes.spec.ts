import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearEmpresaFila } from '#tests/core/fabricas'
import { entregaCredencialesIptv } from '#core/iptv_ajustes'
import { capacidadesIris } from '#integraciones/equipos/equipos'

/**
 * Ajuste por empresa `iptv.entrega_credenciales` (diseño «Configuración de TV» del 18 dic, ◆1;
 * `contratos/nodo-iptv.md` §7): `GET/PUT /empresas/:id/iptv` con `version`, auditoría, evento sin
 * valores, `entregaCredencialesIptv` para A6 y `capacidades.iptv` hacia Iris. Postgres real.
 */

test.group('Empresas · ajustes de la TV (entrega de la clave)', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('de fábrica ninguno; guardar con version, auditar y emitir sin valores; 409 con version vieja', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const empresa = await crearEmpresaFila()
        const ruta = `/api/v1/empresas/${empresa}/iptv`
        const leido = await estado(client.get(ruta).bearerToken(token), 200)
        assert.deepEqual(leido.body(), {
            empresa_id: empresa,
            entrega_credenciales: 'ninguno',
            version: 0,
            actualizado_por: null,
            actualizado_en: null,
        })
        assert.equal(await entregaCredencialesIptv(db.connection(), empresa), 'ninguno')

        const guardado = await estado(
            client
                .put(ruta)
                .bearerToken(token)
                .header('Idempotency-Key', unico('k'))
                .json({ version: 0, entrega_credenciales: 'argos' }),
            200,
        )
        assert.containsSubset(guardado.body(), { entrega_credenciales: 'argos', version: 1 })
        assert.isNotNull(guardado.body().actualizado_por)
        assert.equal(await entregaCredencialesIptv(db.connection(), empresa), 'argos')
        const requestId = guardado.header('x-request-id')!
        const evento = await db
            .from('audit.outbox')
            .where({ evento: 'iptv.config_cambiada', request_id: requestId })
            .firstOrFail()
        assert.deepEqual(evento.payload, { empresa_id: empresa, campos: ['entrega_credenciales'] })
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'iptv_ajustes', entidad_id: empresa, campo: 'entrega' })
            .firstOrFail()
        assert.deepEqual([cambio.antes, cambio.despues], ['ninguno', 'argos'])
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'empresas.configurar_iptv', request_id: requestId })
            .firstOrFail()
        assert.equal(accion.resultado, 'ok')

        // otra sesión con la version vieja
        const viejo = await estado(
            client
                .put(ruta)
                .bearerToken(token)
                .header('Idempotency-Key', unico('k'))
                .json({ version: 0, entrega_credenciales: 'iris' }),
            409,
        )
        assert.equal(viejo.body().type, 'urn:argosisp:problema:conflicto_version')

        // lo mismo que ya tiene: sin cambio ni evento
        const igual = await estado(
            client
                .put(ruta)
                .bearerToken(token)
                .header('Idempotency-Key', unico('k'))
                .json({ version: 1, entrega_credenciales: 'argos' }),
            200,
        )
        assert.equal(igual.body().version, 1)
        const otros = await db
            .from('audit.outbox')
            .where({ evento: 'iptv.config_cambiada', request_id: igual.header('x-request-id')! })
            .count('* as n')
        assert.equal(Number(otros[0]!.n), 0)

        // valor fuera de la lista: 422
        await estado(
            client
                .put(ruta)
                .bearerToken(token)
                .header('Idempotency-Key', unico('k'))
                .json({ version: 1, entrega_credenciales: 'correo' }),
            422,
        )
    })

    test('permiso: lectura lee pero no cambia (403)', async ({ client }) => {
        const { token } = await usuarioConRoles(['lectura'])
        await estado(client.get('/api/v1/empresas/1/iptv').bearerToken(token), 200)
        await estado(
            client
                .put('/api/v1/empresas/1/iptv')
                .bearerToken(token)
                .header('Idempotency-Key', unico('k'))
                .json({ version: 0, entrega_credenciales: 'iris' }),
            403,
        )
    })

    test('capacidades hacia Iris: iptv[] por empresa del token', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const empresa = await crearEmpresaFila()
        await estado(
            client
                .put(`/api/v1/empresas/${empresa}/iptv`)
                .bearerToken(token)
                .header('Idempotency-Key', unico('k'))
                .json({ version: 0, entrega_credenciales: 'iris' }),
            200,
        )
        const capacidades = await capacidadesIris(db.connection(), {
            empresas: [1, empresa],
            contratoIris: null,
        })
        assert.deepEqual(capacidades.iptv, [
            { empresa_id: 1, entrega_credenciales: 'ninguno' },
            { empresa_id: empresa, entrega_credenciales: 'iris' },
        ])
    })
})
