import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { crearEmpresaFila } from '#tests/core/fabricas'

/**
 * `GET /me` trae `es_demo` en cada `EmpresaResumen` (PR #493 de A6, pedido de A4): el selector de
 * empresa marca «Demo» también a quien no tiene `empresas.ver` (no puede leer `GET /empresas`).
 */

interface EmpresaMe {
    id: number
    nombre_comercial: string
    nit: string | null
    logo_url: string | null
    es_demo: boolean
}

/** Usuario con esos roles acotado a esas empresas (sin alcance global). */
async function usuarioEnEmpresas(roles: string[], empresas: number[]) {
    const datos = await usuarioConRoles(roles)
    await db.from('core.usuarios').where('id', datos.usuario.id).update({ alcance_global: false })
    await db
        .table('core.usuarios_empresas')
        .multiInsert(empresas.map((empresaId) => ({ usuario_id: datos.usuario.id, empresa_id: empresaId })))
    return datos
}

test.group('GET /me: es_demo de las empresas', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('con empresa demo: solo ella viene con es_demo true, también para el cajero', async ({
        client,
        assert,
    }) => {
        const demo = await crearEmpresaFila({ es_demo: true })
        const { token } = await usuarioEnEmpresas(['cajero'], [1, demo])

        const respuesta = await estado(client.get('/api/v1/me').bearerToken(token), 200)
        const empresas = respuesta.body().empresas as EmpresaMe[]
        assert.sameMembers(
            empresas.map((e) => e.id),
            [1, demo],
        )
        assert.isTrue(empresas.find((e) => e.id === demo)!.es_demo)
        assert.isFalse(empresas.find((e) => e.id === 1)!.es_demo)
        for (const empresa of empresas) {
            assert.properties(empresa, ['id', 'nombre_comercial', 'nit', 'logo_url', 'es_demo'])
        }
    })

    test('sin empresa demo: todas con es_demo false (alcance global incluido)', async ({
        client,
        assert,
    }) => {
        const otra = await crearEmpresaFila()
        const { token } = await usuarioConRoles(['admin'])

        const respuesta = await estado(client.get('/api/v1/me').bearerToken(token), 200)
        const empresas = respuesta.body().empresas as EmpresaMe[]
        assert.includeMembers(
            empresas.map((e) => e.id),
            [1, otra],
        )
        assert.isTrue(empresas.every((e) => e.es_demo === false))
    })
})
