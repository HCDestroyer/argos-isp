import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { descifrar } from '#shared/cifrado'
import { estado, unico, usuarioConRoles, contextoPrueba } from '#tests/ayudas'
import { ipUnica } from '#tests/core/fabricas'
import CrearRouter from '#network/actions/crear_router'
import { ValidacionFallida } from '#shared/errores'

/**
 * Auditoría de seguridad 2026-12, NUC-7 (pedido de A2, RADIUS-4): un `radius_secret` con `${`,
 * `$ENV{` o caracteres de control haría que FreeRADIUS no arranque. Se rechaza al guardar (422).
 */

const MALOS = ['abc${HOME}', 'x$ENV{PATH}y', 'linea\nnueva', 'tab\tulador', 'nulo\u0000', 'del\u007f']

test.group('Routers: secreto RADIUS que FreeRADIUS expande (NUC-7)', () => {
    test('alta y edición: 422 secreto_radius; el valor guardado no cambia', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['tecnico'])
        for (const malo of MALOS) {
            const r = await estado(
                client
                    .post('/api/v1/routers')
                    .bearerToken(token)
                    .json({
                        nombre: unico('MK'),
                        host: `${unico('mk')}.lab`,
                        radius_secret: malo,
                        nas_ip: ipUnica(),
                    }),
                422,
            )
            const error = r.body().errors.find((e: { field: string }) => e.field === 'radius_secret')
            assert.equal(error?.rule, 'secreto_radius', `alta con ${JSON.stringify(malo)}`)
        }

        // un secreto normal (con $ y llaves sueltas) sí pasa
        const creado = await estado(
            client
                .post('/api/v1/routers')
                .bearerToken(token)
                .json({
                    nombre: unico('MK'),
                    host: `${unico('mk')}.lab`,
                    radius_secret: 'pa$$w{rd}-ok',
                    nas_ip: ipUnica(),
                }),
            201,
        )
        const id = creado.body().id

        for (const malo of MALOS) {
            const r = await estado(
                client
                    .put(`/api/v1/routers/${id}`)
                    .bearerToken(token)
                    .json({ version: 1, radius_secret: malo }),
                422,
            )
            const error = r.body().errors.find((e: { field: string }) => e.field === 'radius_secret')
            assert.equal(error?.rule, 'secreto_radius', `edición con ${JSON.stringify(malo)}`)
        }
        const fila = await db.from('network.routers').where('id', id).firstOrFail()
        assert.equal(descifrar(fila.radius_secret), 'pa$$w{rd}-ok')
        assert.equal(Number(fila.version), 1)
    })

    test('la acción lo rechaza también fuera de HTTP (importación, consola)', async ({ assert }) => {
        try {
            await new CrearRouter().execute(
                {
                    nombre: unico('MK'),
                    host: `${unico('mk')}.lab`,
                    nas_ip: ipUnica(),
                    radius_secret: 'a${x}',
                },
                contextoPrueba(),
            )
            assert.fail('debía rechazarse')
        } catch (error) {
            assert.instanceOf(error, ValidacionFallida)
        }
    })
})
