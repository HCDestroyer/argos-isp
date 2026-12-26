import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { ApiClient } from '@japa/api-client'
import { estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import {
    DuenoSimulado,
    adminDirectorio,
    darAlcance,
    encenderDirectorio,
    irisDirectorio,
    limpiarDirectorio,
    modoLaboratorio,
    operadorIris,
} from '#tests/core/ayudas_directorio'

/**
 * Aviso en la campana del directorio (diseño aprobado el 26 dic 2026, ◆ 1): `GET /directorio/avisos` para
 * quien tiene `directorio.conexiones`. Un aviso por servidor y por cambio de estado (sin acceso, incluido
 * `uid_cambiado`, o versión incompatible), nunca uno por búsqueda; se cierra cuando el servidor vuelve a
 * responder, con `directorio.conexion_cambiada` `recuperada` por outbox.
 */

let admin: { token: string; usuario: { id: number } }
let iris: string
const duenos: DuenoSimulado[] = []

async function dueno(nombre: string): Promise<DuenoSimulado> {
    const d = new DuenoSimulado(nombre)
    await d.iniciar()
    duenos.push(d)
    return d
}

async function conectar(client: ApiClient, d: DuenoSimulado): Promise<number> {
    const r = await estado(
        client.post('/api/v1/directorio/conexiones').bearerToken(admin.token).json({ enlace: d.enlace() }),
        201,
    )
    return Number(r.body().id)
}

function buscar(client: ApiClient, actor: string) {
    return estado(
        client
            .post('/api/v1/directorio/buscar')
            .bearerToken(iris)
            .header('X-Iris-Actor', actor)
            .header('X-Iris-Conversacion', 'wa:conv-avisos')
            .json({ q: 'Ana' }),
        200,
    )
}

async function avisos(client: ApiClient, token = admin.token) {
    const r = await estado(client.get('/api/v1/directorio/avisos').bearerToken(token), 200)
    return r.body().data as Array<Record<string, any>>
}

async function eventos(servidorId: number): Promise<string[]> {
    const filas = (await db
        .from('audit.outbox')
        .where('evento', 'directorio.conexion_cambiada')
        .whereRaw(`(payload->>'servidor_id')::bigint = ?`, [servidorId])
        .orderBy('id')
        .select('payload')) as Array<{ payload: { accion: string } }>
    return filas.map((f) => f.payload.accion)
}

function probar(client: ApiClient, id: number) {
    return estado(client.post(`/api/v1/directorio/conexiones/${id}/probar`).bearerToken(admin.token), 200)
}

test.group('Directorio · aviso en la campana (◆ 1)', (group) => {
    group.each.setup(async () => {
        modoLaboratorio()
        await limpiarDirectorio()
        await encenderDirectorio()
        admin = await adminDirectorio()
        iris = await irisDirectorio()
    })
    group.each.teardown(async () => {
        for (const d of duenos.splice(0)) await d.detener()
    })
    group.teardown(async () => {
        await limpiarDirectorio()
        await soloEmpresaPrincipal()
    })

    test('sin acceso: un aviso y un evento aunque se busque varias veces; «Probar» con respuesta lo cierra (recuperada)', async ({
        client,
        assert,
    }) => {
        const d = await dueno('Norte')
        const id = await conectar(client, d)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: id, empresa_id: 1 }])
        assert.deepEqual(await avisos(client), [])

        d.modo = 'revocada'
        await buscar(client, op.actor)
        const [aviso] = await avisos(client)
        assert.include(aviso, {
            servidor_id: id,
            servidor_nombre: 'Norte',
            estado: 'sin_acceso',
            motivo: 'credencial_revocada',
            contrato_directorio: null,
        })
        assert.match(aviso!.id, new RegExp(`^directorio:${id}:sin_acceso:credencial_revocada:`))

        // otras búsquedas no repiten el aviso ni el evento
        await buscar(client, op.actor)
        await buscar(client, op.actor)
        const despues = await avisos(client)
        assert.lengthOf(despues, 1)
        assert.equal(despues[0]!.id, aviso!.id)
        assert.deepEqual(await eventos(id), ['conectada', 'sin_acceso'])

        // vuelve a responder: el aviso se cierra y sale `recuperada`
        d.modo = 'ok'
        const prueba = await probar(client, id)
        assert.equal(prueba.body().estado, 'ok')
        assert.deepEqual(await avisos(client), [])
        assert.deepEqual(await eventos(id), ['conectada', 'sin_acceso', 'recuperada'])

        // un segundo corte es otro cambio de estado: otro aviso con otro id
        d.modo = 'no_expuesto'
        await probar(client, id)
        const [otro] = await avisos(client)
        assert.include(otro, { estado: 'sin_acceso', motivo: 'no_expuesto' })
        assert.notEqual(otro!.id, aviso!.id)
        assert.deepEqual(await eventos(id), ['conectada', 'sin_acceso', 'recuperada', 'sin_acceso'])
    })

    test('identificador cambiado: el aviso sigue aunque «Probar» responda; solo un enlace nuevo lo quita', async ({
        client,
        assert,
    }) => {
        const d = await dueno('Sur')
        const id = await conectar(client, d)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: id, empresa_id: 1 }])
        d.modo = 'uid_cambiado'
        await buscar(client, op.actor)
        const [aviso] = await avisos(client)
        assert.include(aviso, { servidor_id: id, estado: 'sin_acceso', motivo: 'uid_cambiado' })

        d.modo = 'ok'
        await probar(client, id)
        const despues = await avisos(client)
        assert.lengthOf(despues, 1)
        assert.equal(despues[0]!.id, aviso!.id)
        assert.notInclude(await eventos(id), 'recuperada')

        // dar de baja la conexión quita el aviso
        await estado(client.post(`/api/v1/directorio/conexiones/${id}/baja`).bearerToken(admin.token), 200)
        assert.deepEqual(await avisos(client), [])
    })

    test('versión incompatible: un aviso con la versión del dueño, desde cuándo; vuelve a 1.x y se cierra', async ({
        client,
        assert,
    }) => {
        const d = await dueno('Oriente')
        const id = await conectar(client, d)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: id, empresa_id: 1 }])
        d.modo = 'otra_version'
        await buscar(client, op.actor)
        await buscar(client, op.actor)
        const [aviso] = await avisos(client)
        assert.include(aviso, {
            servidor_id: id,
            estado: 'incompatible',
            motivo: 'version',
            contrato_directorio: '2.0.0',
        })
        const fila = await db.from('core.directorio_servidores').where('id', id).firstOrFail()
        assert.equal(new Date(fila.incompatible_desde).toISOString(), aviso!.desde)
        assert.deepEqual(await eventos(id), ['conectada', 'incompatible'])

        d.modo = 'ok'
        await probar(client, id)
        assert.deepEqual(await avisos(client), [])
        const final = await db.from('core.directorio_servidores').where('id', id).firstOrFail()
        assert.isNull(final.incompatible_desde)
        assert.deepEqual(await eventos(id), ['conectada', 'incompatible', 'recuperada'])
    })

    test('solo con directorio.conexiones (403 para lectura y cajero) y vacío con el directorio apagado', async ({
        client,
        assert,
    }) => {
        const d = await dueno('Altiplano')
        const id = await conectar(client, d)
        d.modo = 'revocada'
        await probar(client, id)
        assert.lengthOf(await avisos(client), 1)

        for (const rol of ['lectura', 'cajero']) {
            const sin = await usuarioConRoles([rol])
            await estado(client.get('/api/v1/directorio/avisos').bearerToken(sin.token), 403)
        }

        await db.from('core.directorio_ajustes').where('id', 1).update({ activo: false })
        assert.deepEqual(await avisos(client), [])
    })
})
