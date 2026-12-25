import { randomBytes, randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import Usuario from '#core/models/usuario'
import RestablecerContrasena from '#core/actions/restablecer_contrasena'
import { hashTokenRecuperacion } from '#core/auth/recuperacion'
import { generarTokenApi } from '#core/auth/token_api_guard'
import { EMAIL_USUARIO_HORUS } from '#core/usuarios_tecnicos'
import { estado, usuarioConRoles } from '#tests/ayudas'

/**
 * Auditoría de seguridad 2026-12, NUC-3 (`docs/seguridad/auditoria-2026-12/nucleo.md`).
 *
 * - Restablecer o cambiar la contraseña revoca los tokens `atk_` del usuario y cierra sus sesiones
 *   (al cambiársela uno mismo, conserva la sesión con la que lo hizo). Los tokens del usuario técnico
 *   de una integración no se tocan.
 * - `vence_en` opcional al crear un token; vencido responde 401 `token_vencido`.
 * - `ultimo_uso` se actualiza como mucho una vez por minuto y no deja auditoría.
 */

async function tokenApiDe(usuarioId: number, extra: Record<string, unknown> = {}) {
    const { valor, hash } = generarTokenApi()
    const [fila] = (await db
        .table('core.tokens_api')
        .insert({ usuario_id: usuarioId, nombre: 'Prueba NUC-3', hash, alcances: '{}', ...extra })
        .returning('id')) as Array<{ id: number }>
    return { id: Number(fila!.id), valor }
}

async function token(id: number) {
    return (await db.from('core.tokens_api').where('id', id).firstOrFail()) as {
        revocado_en: Date | null
        ultimo_uso: Date | null
        vence_en: Date | null
    }
}

async function campoToken(id: number, campo: 'revocado_en' | 'ultimo_uso' | 'vence_en') {
    const fila = await token(id)
    return fila[campo]
}

async function msToken(id: number, campo: 'revocado_en' | 'ultimo_uso'): Promise<number> {
    const fecha = await campoToken(id, campo)
    return fecha!.getTime()
}

async function versionUsuario(id: number): Promise<number> {
    const fila = (await db.from('core.usuarios').where('id', id).select('version').firstOrFail()) as {
        version: number
    }
    return Number(fila.version)
}

async function sesionesDe(usuarioId: number): Promise<number[]> {
    const filas = (await db
        .from('core.auth_access_tokens')
        .where('tokenable_id', usuarioId)
        .select('id')) as Array<{ id: number }>
    return filas.map((f) => Number(f.id)).sort()
}

/** Usuario técnico de Horus (el existente, o uno nuevo con su correo) y un token suyo. */
async function usuarioTecnicoHorus(): Promise<number> {
    const existente = (await db
        .from('core.usuarios')
        .whereRaw('lower(email) = ?', [EMAIL_USUARIO_HORUS])
        .select('id')
        .first()) as { id: number } | null
    if (existente) return Number(existente.id)
    const usuario = await Usuario.create({
        nombre: 'Horus',
        email: EMAIL_USUARIO_HORUS,
        password: randomBytes(24).toString('base64url'),
        activo: true,
    })
    return usuario.id
}

test.group('Seguridad núcleo: el cambio de contraseña revoca credenciales (NUC-3)', () => {
    test('restablecer por enlace revoca los atk_, cierra las sesiones, audita y emite el evento', async ({
        client,
        assert,
    }) => {
        const { usuario, token: sesion } = await usuarioConRoles(['soporte'])
        const vigente = await tokenApiDe(usuario.id)
        const yaRevocado = await tokenApiDe(usuario.id, { revocado_en: new Date('2026-01-01T00:00:00Z') })
        const otro = await usuarioConRoles(['soporte'])
        const ajeno = await tokenApiDe(otro.usuario.id)
        await estado(client.get('/api/v1/me').bearerToken(vigente.valor), 200)

        const enlace = randomBytes(32).toString('base64url')
        await db.table('core.recuperaciones_contrasena').insert({
            usuario_id: usuario.id,
            token_hash: hashTokenRecuperacion(enlace),
            expira_en: new Date(Date.now() + 10 * 60_000),
        })
        const requestId = randomUUID()
        const salida = await new RestablecerContrasena().execute(
            { token: enlace, password: 'clave-nueva-nuc3' },
            { actor: { tipo: 'sistema', id: null }, canal: 'portal', requestId },
        )
        assert.deepEqual(salida, {
            usuario_id: usuario.id,
            sesiones_cerradas: 1,
            tokens_revocados: 1,
            tokens_conservados: 0,
        })

        await estado(client.get('/api/v1/me').bearerToken(vigente.valor), 401)
        await estado(client.get('/api/v1/me').bearerToken(sesion), 401)
        await estado(client.get('/api/v1/me').bearerToken(ajeno.valor), 200)
        assert.equal(
            await msToken(yaRevocado.id, 'revocado_en'),
            Date.parse('2026-01-01T00:00:00Z'),
            'un token ya revocado conserva su fecha',
        )

        const cambio = (await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'token_api', entidad_id: vigente.id, request_id: requestId })
            .select('campo', 'despues')) as Array<{ campo: string; despues: unknown }>
        assert.sameMembers(
            cambio.map((c) => c.campo),
            ['motivo', 'revocado_en'],
        )
        assert.deepInclude(cambio, { campo: 'motivo', despues: 'contrasena_cambiada' })
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'auth.restablecer_contrasena', request_id: requestId })
            .firstOrFail()
        assert.equal(accion.actor_id, usuario.id)
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'usuario.contrasena_restablecida')
            .whereRaw(`(payload->>'usuario_id')::bigint = ?`, [usuario.id])
            .firstOrFail()
        assert.containsSubset(evento.payload, { tokens_revocados: 1, tokens_conservados: 0 })
    })

    test('un admin cambia la contraseña de otro: se revocan sus atk_ y se cierran todas sus sesiones', async ({
        client,
        assert,
    }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const { usuario, token: sesion } = await usuarioConRoles(['soporte'])
        const atk = await tokenApiDe(usuario.id)

        await estado(
            client
                .put(`/api/v1/usuarios/${usuario.id}`)
                .bearerToken(admin)
                .json({ version: await versionUsuario(usuario.id), password: 'clave-nueva-nuc3' }),
            200,
        )
        await estado(client.get('/api/v1/me').bearerToken(atk.valor), 401)
        await estado(client.get('/api/v1/me').bearerToken(sesion), 401)
        assert.isNotNull(await campoToken(atk.id, 'revocado_en'))
        assert.deepEqual(await sesionesDe(usuario.id), [])
        // el admin sigue con su sesión
        await estado(client.get('/api/v1/me').bearerToken(admin), 200)
    })

    test('cambiar la propia contraseña conserva la sesión actual y cierra las otras', async ({
        client,
        assert,
    }) => {
        const { usuario, token: actual } = await usuarioConRoles(['admin'])
        const creada = await Usuario.accessTokens.create(usuario)
        const otra = creada.value!.release()
        const atk = await tokenApiDe(usuario.id)

        await estado(
            client
                .put(`/api/v1/usuarios/${usuario.id}`)
                .bearerToken(actual)
                .json({ version: await versionUsuario(usuario.id), password: 'clave-nueva-nuc3' }),
            200,
        )
        await estado(client.get('/api/v1/me').bearerToken(actual), 200)
        await estado(client.get('/api/v1/me').bearerToken(otra), 401)
        await estado(client.get('/api/v1/me').bearerToken(atk.valor), 401)
        assert.lengthOf(await sesionesDe(usuario.id), 1)
    })

    test('cambiar otro dato (no la contraseña) no toca los tokens ni las sesiones', async ({ client }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const { usuario, token: sesion } = await usuarioConRoles(['soporte'])
        const atk = await tokenApiDe(usuario.id)
        await estado(
            client
                .put(`/api/v1/usuarios/${usuario.id}`)
                .bearerToken(admin)
                .json({ version: await versionUsuario(usuario.id), nombre: 'Otro nombre NUC-3' }),
            200,
        )
        await estado(client.get('/api/v1/me').bearerToken(atk.valor), 200)
        await estado(client.get('/api/v1/me').bearerToken(sesion), 200)
    })

    test('el usuario técnico de una integración conserva sus tokens aunque le cambien la contraseña', async ({
        client,
        assert,
    }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const horus = await usuarioTecnicoHorus()
        const atk = await tokenApiDe(horus)
        await estado(
            client
                .put(`/api/v1/usuarios/${horus}`)
                .bearerToken(admin)
                .json({ version: await versionUsuario(horus), password: 'clave-nueva-nuc3' }),
            200,
        )
        assert.isNull(await campoToken(atk.id, 'revocado_en'))
        await estado(client.get('/api/v1/me').bearerToken(atk.valor), 200)
        await db.from('core.tokens_api').where('id', atk.id).update({ revocado_en: new Date() })
    })
})

test.group('Seguridad núcleo: vencimiento y último uso de los tokens (NUC-3)', () => {
    test('vence_en se fija al crear; vencido responde 401 token_vencido; sin él no vence', async ({
        client,
        assert,
    }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const { usuario } = await usuarioConRoles(['soporte'])
        const vence = new Date(Date.now() + 24 * 3_600_000)

        const creado = await estado(
            client
                .post('/api/v1/tokens')
                .bearerToken(admin)
                .json({ usuario_id: usuario.id, nombre: 'Con vencimiento', vence_en: vence.toISOString() }),
            201,
        )
        assert.equal(new Date(creado.body().datos.vence_en).getTime(), Math.floor(vence.getTime()))
        await estado(client.get('/api/v1/me').bearerToken(creado.body().token), 200)

        // al pasar la fecha, 401 token_vencido (no el genérico no_autenticado)
        await db
            .from('core.tokens_api')
            .where('id', creado.body().datos.id)
            .update({ vence_en: new Date(Date.now() - 1000) })
        const vencido = await estado(client.get('/api/v1/me').bearerToken(creado.body().token), 401)
        assert.equal(vencido.body().type, 'urn:argosisp:problema:token_vencido')

        const sinVencimiento = await estado(
            client
                .post('/api/v1/tokens')
                .bearerToken(admin)
                .json({ usuario_id: usuario.id, nombre: 'Sin vencimiento' }),
            201,
        )
        assert.isNull(sinVencimiento.body().datos.vence_en)
        await estado(client.get('/api/v1/me').bearerToken(sinVencimiento.body().token), 200)

        // un token cualquiera inválido sigue siendo no_autenticado
        const invalido = await estado(client.get('/api/v1/me').bearerToken('atk_no-existe'), 401)
        assert.equal(invalido.body().type, 'urn:argosisp:problema:no_autenticado')
    })

    test('vence_en en el pasado o mal formado: 422', async ({ client, assert }) => {
        const { token: admin } = await usuarioConRoles(['admin'])
        const { usuario } = await usuarioConRoles(['soporte'])
        const pasado = await estado(
            client
                .post('/api/v1/tokens')
                .bearerToken(admin)
                .json({ usuario_id: usuario.id, nombre: 'Pasado', vence_en: '2020-01-01T00:00:00Z' }),
            422,
        )
        assert.equal(pasado.body().errors[0].rule, 'vence_en_pasado')
        await estado(
            client
                .post('/api/v1/tokens')
                .bearerToken(admin)
                .json({ usuario_id: usuario.id, nombre: 'Mal', vence_en: 'mañana' }),
            422,
        )
        const n = await db.from('core.tokens_api').where('usuario_id', usuario.id).count('* as n').first()
        assert.equal(Number(n.n), 0)
    })

    test('ultimo_uso: se registra al usarlo, como mucho una vez por minuto y sin auditoría', async ({
        client,
        assert,
    }) => {
        const { usuario } = await usuarioConRoles(['soporte'])
        const atk = await tokenApiDe(usuario.id)
        assert.isNull(await campoToken(atk.id, 'ultimo_uso'))
        const accionesAntes = await db
            .from('audit.acciones')
            .where('actor_id', usuario.id)
            .count('* as n')
            .first()

        await estado(client.get('/api/v1/me').bearerToken(atk.valor), 200)
        const primero = await campoToken(atk.id, 'ultimo_uso')
        assert.isNotNull(primero)
        await estado(client.get('/api/v1/me').bearerToken(atk.valor), 200)
        assert.equal(await msToken(atk.id, 'ultimo_uso'), primero!.getTime(), 'no se reescribe en el minuto')

        // pasado el minuto se actualiza
        await db
            .from('core.tokens_api')
            .where('id', atk.id)
            .update({ ultimo_uso: new Date(Date.now() - 2 * 60_000) })
        await estado(client.get('/api/v1/me').bearerToken(atk.valor), 200)
        assert.isAbove(await msToken(atk.id, 'ultimo_uso'), Date.now() - 60_000)

        const accionesDespues = await db
            .from('audit.acciones')
            .where('actor_id', usuario.id)
            .count('* as n')
            .first()
        assert.equal(Number(accionesDespues.n), Number(accionesAntes.n))
        const cambios = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'token_api', entidad_id: atk.id })
            .count('* as n')
            .first()
        assert.equal(Number(cambios.n), 0)
    })
})
