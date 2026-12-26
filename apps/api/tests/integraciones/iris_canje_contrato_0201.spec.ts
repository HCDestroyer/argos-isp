import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { usuarioIris } from '#core/integraciones_iris'
import { CONTRATO_IRIS } from '#integraciones/iris/configuracion'

/**
 * Contrato Iris 0.20.1: negociación hacia abajo en el canje. Un Iris que informa una versión mayor que la
 * de Argos se conecta y queda en la de Argos (`CONTRATO_IRIS`), sin 422 ni 409 después.
 */

const BASE_IRIS = '/api/v1/integraciones/iris'
const IRIS = 'https://iris.isp.example'

function canje(codigo: string, contrato: string) {
    return {
        codigo,
        sistema: 'iris',
        base_url: IRIS,
        token: `iris_pat_${'Qa7Rb6Sc'.repeat(5)}`,
        webhook: {
            url: `${IRIS}/api/v1/integraciones/argosisp/webhook/c-1`,
            secreto: 'secreto-del-receptor-de-iris-0123456789',
        },
        contrato,
    }
}

async function limpiarIris() {
    await db.from('integraciones.iris_enlaces').delete()
    await db.from('integraciones.iris_conector').delete()
}

test.group('Iris 0.20.1 · canje con un Iris más nuevo', (group) => {
    group.each.setup(async () => {
        process.env.API_PUBLIC_URL = 'https://argos.isp.example'
        await limpiarIris()
        return async () => {
            await limpiarIris()
            delete process.env.API_PUBLIC_URL
            const usuario = await usuarioIris()
            if (usuario !== null) {
                await db.from('core.usuarios').where('id', usuario).update({ alcance_global: true })
            }
            await soloEmpresaPrincipal()
        }
    })

    test('un Iris que informa 0.21.0 se conecta y queda en 0.20.1, sin errores', async ({
        client,
        assert,
    }) => {
        assert.equal(CONTRATO_IRIS, '0.20.1')
        const { token: admin } = await usuarioConRoles(['admin'])
        const e = await estado(client.post(`${BASE_IRIS}/enlace`).bearerToken(admin), 201)
        const codigo = (e.body().enlace as string).split('#')[1]!
        const r = await estado(
            client.post(`${BASE_IRIS}/conexion/canjear`).json(canje(codigo, '0.21.0')),
            200,
        )
        assert.equal(r.body().contrato, '0.20.1')
        assert.isBoolean(r.body().capacidades.directorio_clientes)
        assert.isTrue(r.body().capacidades.firma_v2)
        const fila = await db.from('integraciones.iris_conector').firstOrFail()
        assert.equal(fila.contrato, '0.20.1')

        // la repetición del mismo canje (misma petición) responde igual
        const otra = await estado(
            client.post(`${BASE_IRIS}/conexion/canjear`).json(canje(codigo, '0.21.0')),
            200,
        )
        assert.equal(otra.body().contrato, '0.20.1')

        // el token nuevo funciona: estado e informar la versión negociada, sin 422 ni 409
        const token = r.body().token as string
        const estadoIris = await estado(client.get(`${BASE_IRIS}/estado`).bearerToken(token), 200)
        assert.equal(estadoIris.body().contrato, '0.20.1')
        const informado = await estado(
            client
                .put(`${BASE_IRIS}/contrato`)
                .bearerToken(token)
                .json({ contrato: '0.20.1', vinculos_cargados: 0 }),
            200,
        )
        assert.include(informado.body(), { contrato_iris: '0.20.1', contrato: '0.20.1' })
    })

    test('un Iris que informa una versión menor la conserva', async ({ client, assert }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const e = await estado(client.post(`${BASE_IRIS}/enlace`).bearerToken(admin), 201)
        const codigo = (e.body().enlace as string).split('#')[1]!
        const r = await estado(
            client.post(`${BASE_IRIS}/conexion/canjear`).json(canje(codigo, '0.19.0')),
            200,
        )
        assert.equal(r.body().contrato, '0.20.1')
        const fila = await db.from('integraciones.iris_conector').firstOrFail()
        assert.equal(fila.contrato, '0.19.0')
    })
})
