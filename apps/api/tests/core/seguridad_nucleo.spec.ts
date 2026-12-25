import { readdir, readFile } from 'node:fs/promises'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import Usuario from '#core/models/usuario'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearEmpresaFila } from '#tests/core/fabricas'
import { generarTokenApi } from '#core/auth/token_api_guard'

/**
 * Auditoría de seguridad 2026-12, área núcleo (`docs/seguridad/auditoria-2026-12/nucleo.md`).
 *
 * - NUC-1: un usuario acotado a una empresa no edita, desactiva, cambia el logo ni el país de otra.
 * - NUC-2: un usuario acotado no ve usuarios ni tokens de empresas que no son suyas.
 * - NUC-4: cabeceras de seguridad en todas las respuestas.
 */

const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
)

/** Usuario con los roles dados, acotado a `empresas` (sin alcance global). */
async function usuarioAcotado(roles: string[], empresas: number[]) {
    const creado = await usuarioConRoles(roles)
    await db.from('core.usuarios').where('id', creado.usuario.id).update({ alcance_global: false })
    await db
        .table('core.usuarios_empresas')
        .multiInsert(empresas.map((empresa_id) => ({ usuario_id: creado.usuario.id, empresa_id })))
    return creado
}

async function versionEmpresa(id: number): Promise<number> {
    const fila = (await db.from('core.empresas').where('id', id).select('version').firstOrFail()) as {
        version: number
    }
    return Number(fila.version)
}

test.group('Seguridad núcleo: empresas de otro alcance (NUC-1)', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('admin acotado a una empresa: 403 al editar, desactivar o cambiar el logo de otra', async ({
        client,
        assert,
    }) => {
        const norte = await crearEmpresaFila()
        const sur = await crearEmpresaFila()
        const { token } = await usuarioAcotado(['admin'], [norte])
        const versionSur = await versionEmpresa(sur)

        const editar = await estado(
            client
                .put(`/api/v1/empresas/${sur}`)
                .bearerToken(token)
                .json({ version: versionSur, nombre_comercial: 'Tomada' }),
            403,
        )
        assert.include(editar.body().type, 'empresa_no_permitida')

        await estado(
            client
                .post(`/api/v1/empresas/${sur}/desactivar`)
                .bearerToken(token)
                .json({ version: versionSur, motivo: 'Intento desde otra empresa' }),
            403,
        )
        await estado(
            client
                .post(`/api/v1/empresas/${sur}/logo`)
                .bearerToken(token)
                .field('version', String(versionSur))
                .file('logo', PNG, { filename: 'logo.png' }),
            403,
        )

        // la empresa de otro alcance quedó igual
        const fila = await db.from('core.empresas').where('id', sur).firstOrFail()
        assert.isTrue(fila.activa)
        assert.notEqual(fila.nombre_comercial, 'Tomada')
        assert.isNull(fila.logo)

        // su propia empresa sí la edita
        const propia = await estado(
            client
                .put(`/api/v1/empresas/${norte}`)
                .bearerToken(token)
                .json({ version: await versionEmpresa(norte), nombre_comercial: unico('Norte') }),
            200,
        )
        assert.equal(propia.body().id, norte)
    })

    test('el admin global sigue editando cualquier empresa', async ({ client }) => {
        await crearEmpresaFila()
        const sur = await crearEmpresaFila()
        const { token } = await usuarioConRoles(['admin'])
        await estado(
            client
                .put(`/api/v1/empresas/${sur}`)
                .bearerToken(token)
                .json({ version: await versionEmpresa(sur), nombre_comercial: unico('Sur') }),
            200,
        )
    })
})

test.group('Seguridad núcleo: usuarios y tokens de otra empresa (NUC-2)', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('un admin acotado no ve usuarios ni tokens acotados solo a otra empresa', async ({
        client,
        assert,
    }) => {
        const norte = await crearEmpresaFila()
        const sur = await crearEmpresaFila()
        const { token, usuario: actor } = await usuarioAcotado(['admin'], [norte])
        const { usuario: deSur } = await usuarioAcotado(['cajero'], [sur])
        const { usuario: deNorte } = await usuarioAcotado(['cajero'], [norte])
        const { usuario: global } = await usuarioConRoles(['lectura'])

        const { hash } = generarTokenApi()
        const [tokenSur] = (await db
            .table('core.tokens_api')
            .insert({ usuario_id: deSur.id, nombre: unico('tok-sur'), hash, alcances: '{}' })
            .returning('id')) as Array<{ id: number }>

        const ids: number[] = []
        let cursor: string | null = null
        do {
            const pagina = await estado(
                client
                    .get('/api/v1/usuarios')
                    .qs(cursor ? { limit: 200, cursor } : { limit: 200 })
                    .bearerToken(token),
                200,
            )
            ids.push(...pagina.body().data.map((u: { id: number }) => u.id))
            cursor = pagina.body().nextCursor
        } while (cursor)
        assert.notInclude(ids, deSur.id)
        assert.includeMembers(ids, [actor.id, deNorte.id, global.id])

        await estado(client.get(`/api/v1/usuarios/${deSur.id}`).bearerToken(token), 404)
        await estado(client.get(`/api/v1/usuarios/${deNorte.id}`).bearerToken(token), 200)

        const tokens: number[] = []
        cursor = null
        do {
            const pagina = await estado(
                client
                    .get('/api/v1/tokens')
                    .qs(cursor ? { limit: 200, cursor } : { limit: 200 })
                    .bearerToken(token),
                200,
            )
            tokens.push(...pagina.body().data.map((t: { id: number }) => t.id))
            cursor = pagina.body().nextCursor
        } while (cursor)
        assert.notInclude(tokens, tokenSur!.id)

        // el admin global los ve
        const { token: tokenGlobal } = await usuarioConRoles(['admin'])
        await estado(client.get(`/api/v1/usuarios/${deSur.id}`).bearerToken(tokenGlobal), 200)
    })

    test('con una sola empresa nada cambia: el acotado a la única empresa ve a todos', async ({ client }) => {
        const { token } = await usuarioAcotado(['admin'], [1])
        const otro = await Usuario.create({
            nombre: unico('Usuario'),
            email: `${unico('u')}@prueba.local`,
            password: 'clave-de-prueba',
            activo: true,
        })
        await db.from('core.usuarios').where('id', otro.id).update({ alcance_global: false })
        await estado(client.get(`/api/v1/usuarios/${otro.id}`).bearerToken(token), 200)
    })
})

test.group('Seguridad núcleo: cabeceras (NUC-4)', () => {
    test('nosniff y Referrer-Policy siempre; no-store con credenciales', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['lectura'])
        const me = await estado(client.get('/api/v1/me').bearerToken(token), 200)
        assert.equal(me.header('x-content-type-options'), 'nosniff')
        assert.equal(me.header('referrer-policy'), 'no-referrer')
        assert.equal(me.header('cache-control'), 'no-store')

        // sin credenciales: 401 problem+json, también con nosniff
        const anonimo = await estado(client.get('/api/v1/me'), 401)
        assert.equal(anonimo.header('x-content-type-options'), 'nosniff')

        // una ruta sin ruta (404) también
        const nada = await client.get('/api/v1/no-existe-esta-ruta')
        assert.equal(nada.header('x-content-type-options'), 'nosniff')
    })

    test('el Cache-Control propio del handler (logo con ETag) no se pisa', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const id = await crearEmpresaFila()
        await estado(
            client
                .post(`/api/v1/empresas/${id}/logo`)
                .bearerToken(token)
                .field('version', String(await versionEmpresa(id)))
                .file('logo', PNG, { filename: 'logo.png' }),
            200,
        )
        const logo = await estado(client.get(`/api/v1/empresas/${id}/logo`).bearerToken(token), 200)
        assert.notEqual(logo.header('cache-control'), 'no-store')
        await soloEmpresaPrincipal()
    })
})

test.group('Seguridad núcleo: verificación permanente (NUC-1)', () => {
    test('toda acción `empresas.*` sobre una empresa existente exige el alcance de empresa', async ({
        assert,
    }) => {
        const dir = new URL('../../app/core/actions/', import.meta.url)
        const sinControl: string[] = []
        for (const archivo of await readdir(dir)) {
            if (!archivo.endsWith('.ts')) continue
            const fuente = await readFile(new URL(archivo, dir), 'utf8')
            const nombre = fuente.match(/readonly nombre = '(empresas\.[a-z_]+)'/)?.[1]
            // crear no tiene empresa previa; las demás reciben el id de una empresa
            if (!nombre || nombre === 'empresas.crear') continue
            if (!fuente.includes('exigirAccesoEmpresa(')) sinControl.push(`${archivo} (${nombre})`)
        }
        assert.deepEqual(sinControl, [], 'Acciones empresas.* sin exigirAccesoEmpresa')
    })
})
