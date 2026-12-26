import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { crearEmpresaFila } from '#tests/core/fabricas'
import { usuarioIris } from '#core/integraciones_iris'
import { CONTRATO_IRIS } from '#integraciones/iris/configuracion'

/**
 * Contrato Iris §1.3 y §15: cada empresa de `empresas[]` del canje lleva `es_demo` (la misma forma que
 * `GET /integraciones/iris/empresas`, sin `activa`). La vista previa de la autorización (§1.4) da las
 * mismas empresas. Campo aditivo: `contrato` del canje no cambia.
 */

const BASE_IRIS = '/api/v1/integraciones/iris'
const IRIS = 'https://iris.isp.example'

function canje(codigo: string) {
    return {
        codigo,
        sistema: 'iris',
        base_url: IRIS,
        token: `iris_pat_${'Zx9Yw8Vu'.repeat(5)}`,
        webhook: {
            url: `${IRIS}/api/v1/integraciones/argosisp/webhook/c-1`,
            secreto: 'secreto-del-receptor-de-iris-0123456789',
        },
    }
}

async function limpiarIris() {
    await db.from('integraciones.iris_enlaces').delete()
    await db.from('integraciones.iris_conector').delete()
}

test.group('Iris §15 · es_demo en empresas[] del canje', (group) => {
    group.each.setup(async () => {
        process.env.API_PUBLIC_URL = 'https://argos.isp.example'
        await limpiarIris()
        return async () => {
            await limpiarIris()
            delete process.env.API_PUBLIC_URL
            delete process.env.ARGOSISP_IRIS_ORIGENES
            const usuario = await usuarioIris()
            if (usuario !== null) {
                await db.from('core.usuarios_empresas').where('usuario_id', usuario).delete()
                await db.from('core.usuarios').where('id', usuario).update({ alcance_global: true })
            }
            await soloEmpresaPrincipal()
        }
    })

    test('el canje marca la empresa demo con es_demo: true y las demás con false', async ({
        client,
        assert,
    }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const demo = await crearEmpresaFila({ es_demo: true })
        const real = await crearEmpresaFila()

        const e = await estado(client.post(`${BASE_IRIS}/enlace`).bearerToken(admin), 201)
        const codigo = (e.body().enlace as string).split('#')[1]!
        const r = await estado(client.post(`${BASE_IRIS}/conexion/canjear`).json(canje(codigo)), 200)
        const empresas = r.body().empresas as Array<{
            id: number
            nombre: string
            nit: string | null
            es_demo: boolean
        }>

        for (const empresa of empresas) {
            assert.sameMembers(Object.keys(empresa), ['id', 'nombre', 'nit', 'es_demo'])
        }
        assert.isTrue(empresas.find((x) => x.id === demo)!.es_demo)
        assert.isFalse(empresas.find((x) => x.id === real)!.es_demo)
        assert.isFalse(empresas.find((x) => x.id === 1)!.es_demo)
        // aditivo: el canje anuncia el contrato que habla Argos
        assert.equal(r.body().contrato, CONTRATO_IRIS)

        // la vista previa de la autorización (§1.4) da las mismas empresas, con es_demo
        process.env.ARGOSISP_IRIS_ORIGENES = IRIS
        const vista = await estado(
            client.get(`${BASE_IRIS}/autorizar/vista-previa`).bearerToken(admin).qs({ iris: IRIS }),
            200,
        )
        assert.deepEqual(vista.body().empresas, empresas)

        // acotado a la empresa demo: el canje siguiente solo la informa, marcada
        const usuario = (await usuarioIris())!
        await db.from('core.usuarios').where('id', usuario).update({ alcance_global: false })
        await db.table('core.usuarios_empresas').insert({ usuario_id: usuario, empresa_id: demo })
        const e2 = await estado(client.post(`${BASE_IRIS}/enlace`).bearerToken(admin), 201)
        const r2 = await estado(
            client
                .post(`${BASE_IRIS}/conexion/canjear`)
                .json(canje((e2.body().enlace as string).split('#')[1]!)),
            200,
        )
        const fila = await db.from('core.empresas').where('id', demo).firstOrFail()
        assert.deepEqual(r2.body().empresas, [
            { id: demo, nombre: fila.nombre_comercial, nit: fila.nit, es_demo: true },
        ])
    })
})
