import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import GenerarTokenHorus from '#core/actions/generar_token_horus'
import { crearEmpresaFila } from '#tests/core/fabricas'
import { tokenIris } from '#tests/core/ayudas_iris_0100'
import { usuarioIris } from '#core/integraciones_iris'

/**
 * Contrato Iris 0.18.0 (§2.5 y §15): `GET /integraciones/iris/empresas`. Iris relee las empresas de su
 * alcance, inactivas incluidas (`activa: false`) y con `es_demo`. Solo el token de Iris.
 */

const RUTA = '/api/v1/integraciones/iris/empresas'

test.group('Iris 0.18.0 · GET /integraciones/iris/empresas', (group) => {
    group.each.setup(() => {
        return async () => {
            const usuario = await usuarioIris()
            if (usuario !== null) {
                await db.from('core.usuarios_empresas').where('usuario_id', usuario).delete()
                await db.from('core.usuarios').where('id', usuario).update({ alcance_global: true })
            }
            await soloEmpresaPrincipal()
        }
    })

    test('alcance acotado: solo sus dos empresas (una demo, una inactiva) con es_demo y activa', async ({
        client,
        assert,
    }) => {
        const demo = await crearEmpresaFila({ es_demo: true, nit: null })
        const inactiva = await crearEmpresaFila({ activa: false })
        const ajena = await crearEmpresaFila()
        const token = await tokenIris([inactiva, demo])

        const r = await estado(client.get(RUTA).bearerToken(token), 200)
        const filas = (await db
            .from('core.empresas')
            .whereIn('id', [demo, inactiva])
            .orderBy('id')
            .select('id', 'nombre_comercial', 'nit')) as Array<{
            id: number
            nombre_comercial: string
            nit: string
        }>
        const porId = new Map(filas.map((f) => [Number(f.id), f]))
        assert.deepEqual(r.body(), {
            data: [demo, inactiva]
                .sort((a, b) => a - b)
                .map((id) => ({
                    id,
                    nombre: porId.get(id)!.nombre_comercial,
                    nit: porId.get(id)!.nit,
                    activa: id !== inactiva,
                    es_demo: id === demo,
                })),
        })
        assert.notInclude(
            r.body().data.map((e: { id: number }) => e.id),
            ajena,
        )
        assert.isNull(r.body().data.find((e: { id: number }) => e.id === demo).nit)
    })

    test('alcance global: todas las empresas, inactivas incluidas, en orden de id', async ({
        client,
        assert,
    }) => {
        const demo = await crearEmpresaFila({ es_demo: true })
        const inactiva = await crearEmpresaFila({ activa: false })
        const token = await tokenIris(null)

        const r = await estado(client.get(RUTA).bearerToken(token), 200)
        const todas = (await db
            .from('core.empresas')
            .orderBy('id')
            .select('id', 'activa', 'es_demo')) as Array<{
            id: number
            activa: boolean
            es_demo: boolean
        }>
        assert.deepEqual(
            r
                .body()
                .data.map((e: { id: number; activa: boolean; es_demo: boolean }) => [
                    e.id,
                    e.activa,
                    e.es_demo,
                ]),
            todas.map((e) => [Number(e.id), e.activa, e.es_demo]),
        )
        const ids = r.body().data.map((e: { id: number }) => e.id)
        assert.includeMembers(ids, [demo, inactiva])
        assert.isFalse(r.body().data.find((e: { id: number }) => e.id === inactiva).activa)
        assert.isTrue(r.body().data.find((e: { id: number }) => e.id === demo).es_demo)
    })

    test('una sesión del panel (aunque sea admin) o el token de otro usuario: 403', async ({
        client,
        assert,
    }) => {
        await tokenIris(null)
        const admin = await usuarioConRoles(['admin'])
        const r1 = await estado(client.get(RUTA).bearerToken(admin.token), 403)
        assert.equal(r1.body().type, 'urn:argosisp:problema:prohibido')

        // token `atk_` (guard `tokens`) de otro usuario técnico: el de Horus
        const horus = await new GenerarTokenHorus().execute({}, contextoPrueba())
        await estado(client.get(RUTA).bearerToken(horus.token), 403)
    })
})
