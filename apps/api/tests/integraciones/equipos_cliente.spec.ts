import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { descifrar } from '#shared/cifrado'
import { contextoPrueba, estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearServicioFila } from '#tests/core/fabricas'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import { ROL_IRIS, usuarioIris } from '#core/integraciones_iris'

/**
 * Equipos en casa del cliente y sus claves (PM, 4 dic 2026; contrato `equipos-olt-acs.md` §10.15): la
 * clave se guarda cifrada, nunca sale en listas, eventos ni auditoría; verla es una acción con permiso
 * propio y siempre auditada; Iris la anota por rol y serie o MAC y nunca la lee.
 */

const CLAVE = 'Wifi-Router-2026!'

async function cuerpoDe(peticion: PromiseLike<any>, status: number) {
    const r = await estado(peticion, status)
    return r.body()
}

async function servicio() {
    const clienteId = await crearClienteFila()
    return crearServicioFila({ cliente_id: clienteId, empresa_id: 1 })
}

/** Token de Iris con `equipos_cliente.fijar_clave` (la propuesta de contrato lo suma a sus alcances). */
async function tokenIrisConClave() {
    const { token } = await new GenerarTokenIris().execute({ nombre: unico('Iris') }, contextoPrueba())
    const id = (await usuarioIris())!
    await db.from('core.usuarios').where('id', id).update({ activo: true, alcance_global: true })
    await db.from('core.usuarios_empresas').where('usuario_id', id).delete()
    const rol = await db.from('core.roles').where('nombre', ROL_IRIS).firstOrFail()
    await db.rawQuery(
        `INSERT INTO core.roles_permisos (role_id, permiso_id)
         SELECT ?, id FROM core.permisos WHERE nombre IN ('equipos_cliente.fijar_clave', 'equipos_cliente.ver_clave')
         ON CONFLICT DO NOTHING`,
        [rol.id],
    )
    await db.rawQuery(
        `UPDATE core.tokens_api
            SET alcances = jsonb_set(alcances, '{permisos}',
                (alcances -> 'permisos') || '["equipos_cliente.fijar_clave", "equipos_cliente.ver_clave"]'::jsonb)
          WHERE usuario_id = ? AND revocado_en IS NULL`,
        [id],
    )
    return token
}

test.group('Equipos del cliente y sus claves (§10.15)', (group) => {
    let admin: string

    group.setup(async () => {
        const u = await usuarioConRoles(['admin'])
        admin = u.token
    })

    const get = (client: any, ruta: string, token = admin) =>
        client.get(`/api/v1${ruta}`).bearerToken(token).header('X-Empresa-Id', '1')
    const post = (client: any, ruta: string, cuerpo: object = {}, token = admin) =>
        client.post(`/api/v1${ruta}`).bearerToken(token).header('X-Empresa-Id', '1').json(cuerpo)

    test('agregar, editar y listar sin la clave; uno por rol; permisos', async ({ client, assert }) => {
        const s = await servicio()
        const ruta = `/servicios/${s}/equipos-cliente`
        const soporte = await usuarioConRoles(['soporte'])
        await estado(post(client, ruta, { rol: 'router_cliente' }, soporte.token), 403)

        const r = await cuerpoDe(
            post(client, ruta, {
                rol: 'router_cliente',
                marca: 'TP-Link',
                modelo: 'Archer C6',
                serie: 'abc123',
                mac: 'aa-bb-cc-dd-ee-01',
                ip_gestion: '192.168.0.1',
                puerto: 80,
                usuario: 'admin',
            }),
            201,
        )
        assert.deepInclude(r, {
            rol: 'router_cliente',
            serie: 'ABC123',
            mac: 'AA:BB:CC:DD:EE:01',
            tiene_clave: false,
            version: 1,
        })
        await cuerpoDe(post(client, ruta, { rol: 'antena_cliente', marca: 'Ubiquiti' }), 201)
        const repetido = await estado(post(client, ruta, { rol: 'router_cliente' }), 409)
        assert.equal(repetido.body().type, 'urn:argosisp:problema:equipo_cliente_repetido')
        const comodato = await estado(
            post(client, `/servicios/${s}/equipos-cliente`, { rol: 'onu', unidad_id: 999999 }),
            422,
        )
        assert.equal(comodato.body().errors[0].field, 'unidad_id')

        const editado = await cuerpoDe(
            client
                .put(`/api/v1${ruta}/${r.id}`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json({ version: 1, modelo: 'Archer C80' }),
            200,
        )
        assert.equal(editado.version, 2)
        const viejo = await estado(
            client
                .put(`/api/v1${ruta}/${r.id}`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json({ version: 1, modelo: 'X' }),
            409,
        )
        assert.equal(viejo.body().type, 'urn:argosisp:problema:conflicto_version')

        const lista = await cuerpoDe(get(client, ruta, soporte.token), 200)
        assert.deepEqual(
            lista.data.map((e: any) => [e.rol, e.modelo ?? null]),
            [
                ['antena_cliente', null],
                ['router_cliente', 'Archer C80'],
            ],
        )
        const eventos = await db
            .from('audit.outbox')
            .where('evento', 'servicio.equipos_cliente_cambiado')
            .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [s])
        assert.lengthOf(eventos, 3)
        assert.deepInclude(eventos[2].payload, {
            accion: 'editado',
            campos: ['modelo'],
            clave_cambiada: false,
        })
    })

    test('fijar la clave: cifrada, nunca vuelve ni se audita; ver la clave por permiso y siempre auditado', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        const equipo = await cuerpoDe(
            post(client, `/servicios/${s}/equipos-cliente`, { rol: 'router_cliente' }),
            201,
        )
        const fijar = `/servicios/${s}/equipos-cliente/clave`
        const soporte = await usuarioConRoles(['soporte'])
        await estado(
            post(client, fijar, { equipo_id: equipo.id, version: 1, clave: CLAVE }, soporte.token),
            403,
        )
        await estado(post(client, fijar, { equipo_id: equipo.id, version: 9, clave: CLAVE }), 409)

        const tecnico = await usuarioConRoles(['tecnico'])
        const clave = unico('fijar')
        const pedir = () =>
            post(
                client,
                fijar,
                { equipo_id: equipo.id, version: 1, usuario: 'admin', clave: CLAVE },
                tecnico.token,
            ).header('Idempotency-Key', clave)
        const r = await cuerpoDe(pedir(), 200)
        await cuerpoDe(pedir(), 200)
        assert.deepInclude(r, { tiene_clave: true, usuario: 'admin', version: 2 })
        assert.isNotNull(r.clave_cambiada_en)
        assert.notInclude(JSON.stringify(r), CLAVE)

        const fila = await db.from('integraciones.equipos_cliente').where('id', equipo.id).firstOrFail()
        assert.match(fila.clave_cifrada, /^v1\./)
        assert.equal(descifrar(fila.clave_cifrada), CLAVE)
        const rastro = JSON.stringify([
            await db.from('audit.acciones').whereRaw(`entrada::text LIKE ?`, [`%${equipo.id}%`]),
            await db.from('audit.cambios').where({ entidad_tipo: 'equipo_cliente', entidad_id: equipo.id }),
            await db.from('audit.outbox').where('evento', 'servicio.equipos_cliente_cambiado'),
            await db.from('core.idempotency_keys').where('clave', clave),
        ])
        assert.notInclude(rastro, CLAVE)
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'equipo_cliente', entidad_id: equipo.id, campo: 'password' })
            .firstOrFail()
        assert.equal(cambio.despues, '***')
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'servicio.equipos_cliente_cambiado')
            .whereRaw(`(payload->>'equipo_id')::bigint = ?`, [equipo.id])
            .whereRaw(`payload->>'accion' = 'clave'`)
        assert.lengthOf(evento, 1)
        assert.deepInclude(evento[0].payload, { clave_cambiada: true, origen: null })

        // ver: técnico sí, soporte no; cada vez queda en la auditoría sin la clave
        const ver = `/servicios/${s}/equipos-cliente/${equipo.id}/ver-clave`
        await estado(post(client, ver, {}, soporte.token), 403)
        const vista = await estado(post(client, ver, {}, tecnico.token), 200)
        assert.deepEqual(vista.body(), {
            equipo_id: equipo.id,
            rol: 'router_cliente',
            usuario: 'admin',
            clave: CLAVE,
        })
        assert.equal(vista.header('cache-control'), 'no-store')
        await estado(post(client, ver, {}, tecnico.token), 200)
        const vistas = await db
            .from('audit.acciones')
            .where({ accion: 'equipos_cliente.ver_clave', entidad_id: equipo.id, resultado: 'ok' })
        assert.lengthOf(vistas, 2)
        assert.equal(Number(vistas[0].actor_id), Number(tecnico.usuario.id))
        assert.notInclude(JSON.stringify(vistas), CLAVE)

        // el permiso se puede dar a cualquier rol
        const [rol] = await db
            .table('core.roles')
            .insert({ nombre: unico('it'), descripcion: 'IT' })
            .returning('id')
        await db.rawQuery(
            `INSERT INTO core.roles_permisos (role_id, permiso_id)
             SELECT ?, id FROM core.permisos WHERE nombre IN ('equipos_cliente.ver_clave', 'servicios.ver')`,
            [rol.id],
        )
        const filaRol = await db.from('core.roles').where('id', rol.id).firstOrFail()
        const nombreRol = filaRol.nombre as string
        const it = await usuarioConRoles([nombreRol])
        await estado(post(client, ver, {}, it.token), 200)
    })

    test('Iris: anota la clave por rol y serie, idempotente; nunca la ve', async ({ client, assert }) => {
        const s = await servicio()
        const iris = await tokenIrisConClave()
        const ruta = `/servicios/${s}/equipos-cliente/clave`
        const deIris = (cuerpo: object, clave: string | null = unico('iris')) => {
            const p = client
                .post(`/api/v1${ruta}`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .json(cuerpo)
            return clave ? p.header('Idempotency-Key', clave) : p
        }
        await estado(deIris({ rol: 'antena_cliente', serie: 'UBNT0001', clave: CLAVE }, null), 400)
        const clave = `iris:clave-equipo:9:${unico('op')}`
        const r = await cuerpoDe(
            deIris({ rol: 'antena_cliente', serie: 'ubnt0001', usuario: 'ubnt', clave: CLAVE }, clave),
            200,
        )
        await cuerpoDe(
            deIris({ rol: 'antena_cliente', serie: 'ubnt0001', usuario: 'ubnt', clave: CLAVE }, clave),
            200,
        )
        assert.deepInclude(r, {
            rol: 'antena_cliente',
            serie: 'UBNT0001',
            usuario: 'ubnt',
            tiene_clave: true,
        })
        const filas = await db.from('integraciones.equipos_cliente').where('servicio_id', s)
        assert.lengthOf(filas, 1)
        assert.equal(descifrar(filas[0].clave_cifrada), CLAVE)
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'servicio.equipos_cliente_cambiado')
            .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [s])
            .firstOrFail()
        assert.deepInclude(evento.payload, { accion: 'agregado', clave_cambiada: true, origen: 'iris' })

        // otra serie con el mismo rol: no pisa la clave de otro equipo
        const otro = await estado(deIris({ rol: 'antena_cliente', serie: 'UBNT9999', clave: 'x' }), 409)
        assert.equal(otro.body().type, 'urn:argosisp:problema:equipo_cliente_distinto')
        const conId = await estado(deIris({ equipo_id: r.id, version: r.version, clave: 'x' }), 422)
        assert.equal(conId.body().errors[0].field, 'equipo_id')

        // nunca la ve, aunque alguien le dé el permiso
        const ver = await estado(
            client
                .post(`/api/v1/servicios/${s}/equipos-cliente/${r.id}/ver-clave`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .json({}),
            403,
        )
        assert.equal(ver.body().type, 'urn:argosisp:problema:solo_panel')
        // y en la lista del panel no está la clave
        const lista = await cuerpoDe(get(client, `/servicios/${s}/equipos-cliente`), 200)
        assert.notInclude(JSON.stringify(lista), CLAVE)
    })
})
