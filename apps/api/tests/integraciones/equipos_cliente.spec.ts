import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { cifrar, descifrar } from '#shared/cifrado'
import { contextoPrueba, estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearServicioFila } from '#tests/core/fabricas'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import { ROL_IRIS, usuarioIris } from '#core/integraciones_iris'
import { productoEn } from '#tests/inventario/ayudas_inventario'
import { ConsumidorEquiposCliente } from '#integraciones/equipos/consumidor_equipos_cliente'
import { PERMISOS_IRIS } from '#core/integraciones_iris'
import MigracionIris0160 from '#database/migrations/1796349773998_permisos_iris_0160'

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

/**
 * Token de Iris: desde la 0.16.0 (acordada) trae `equipos_cliente.fijar_clave` de fábrica. Para probar que
 * nunca ve la clave, se le da además `equipos_cliente.ver_clave` (que Argos nunca le da).
 */
async function tokenIrisConClave() {
    const { token } = await new GenerarTokenIris().execute({ nombre: unico('Iris') }, contextoPrueba())
    const id = (await usuarioIris())!
    await db.from('core.usuarios').where('id', id).update({ activo: true, alcance_global: true })
    await db.from('core.usuarios_empresas').where('usuario_id', id).delete()
    const fila = await db
        .from('core.tokens_api')
        .where('usuario_id', id)
        .whereNull('revocado_en')
        .orderBy('id', 'desc')
        .firstOrFail()
    if (!fila.alcances.permisos.includes('equipos_cliente.fijar_clave')) {
        throw new Error('el token de Iris debería traer equipos_cliente.fijar_clave (0.16.0)')
    }
    const rol = await db.from('core.roles').where('nombre', ROL_IRIS).firstOrFail()
    await db.rawQuery(
        `INSERT INTO core.roles_permisos (role_id, permiso_id)
         SELECT ?, id FROM core.permisos WHERE nombre = 'equipos_cliente.ver_clave'
         ON CONFLICT DO NOTHING`,
        [rol.id],
    )
    await db.rawQuery(
        `UPDATE core.tokens_api
            SET alcances = jsonb_set(alcances, '{permisos}', (alcances -> 'permisos') || '["equipos_cliente.ver_clave"]'::jsonb)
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

        // otra serie con el mismo rol: no pisa la clave de otro equipo; dice cuál es el actual (sin la clave)
        const otro = await estado(deIris({ rol: 'antena_cliente', serie: 'UBNT9999', clave: 'x' }), 409)
        assert.equal(otro.body().type, 'urn:argosisp:problema:equipo_cliente_distinto')
        assert.deepEqual(otro.body().extensions, {
            actual: { rol: 'antena_cliente', serie: 'UBNT0001', mac: null },
        })
        assert.notInclude(JSON.stringify(otro.body()), CLAVE)
        // reemplazo explícito que no coincide con el actual: 409 otra vez
        await estado(
            deIris({
                rol: 'antena_cliente',
                serie: 'UBNT9999',
                reemplaza: { serie: 'UBNT5555' },
                clave: 'x',
            }),
            409,
        )
        // reemplazo explícito del actual: el equipo pasa al aparato nuevo con su clave
        const nueva = 'Otra-Clave-2027'
        const reemplazo = await cuerpoDe(
            deIris({
                rol: 'antena_cliente',
                mac: 'f0-9f-c2-00-00-01',
                reemplaza: { serie: 'ubnt0001' },
                clave: nueva,
            }),
            200,
        )
        assert.deepInclude(reemplazo, {
            serie: null,
            mac: 'F0:9F:C2:00:00:01',
            tiene_clave: true,
            usuario: null,
        })
        const tras = await db.from('integraciones.equipos_cliente').where('id', r.id).firstOrFail()
        assert.equal(descifrar(tras.clave_cifrada), nueva)
        const reemplazado = await db
            .from('audit.outbox')
            .where('evento', 'servicio.equipos_cliente_cambiado')
            .whereRaw(`(payload->>'equipo_id')::bigint = ?`, [r.id])
            .whereRaw(`payload->>'accion' = 'reemplazado'`)
        assert.lengthOf(reemplazado, 1)
        assert.includeMembers(reemplazado[0].payload.campos, ['serie', 'mac', 'clave'])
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

    test('validación con códigos (§14), nunca con la clave en el error; idempotencia con otro cuerpo', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        const ruta = `/servicios/${s}/equipos-cliente/clave`
        const intento = async (cuerpo: object, codigo: string, campo: string) => {
            const r = await estado(post(client, ruta, cuerpo), 422)
            assert.equal(r.body().type, `urn:argosisp:problema:${codigo}`, JSON.stringify(cuerpo))
            assert.equal(r.body().errors[0].field, campo)
            assert.notInclude(JSON.stringify(r.body()), CLAVE)
            assert.notInclude(JSON.stringify(r.body()), 'Clave\nRota')
        }
        await intento({ rol: 'router_cliente', serie: 'R1', clave: '' }, 'clave_invalida', 'clave')
        await intento(
            { rol: 'router_cliente', serie: 'R1', clave: 'x'.repeat(129) },
            'clave_invalida',
            'clave',
        )
        await intento({ rol: 'router_cliente', serie: 'R1', clave: 'Clave\nRota' }, 'clave_invalida', 'clave')
        await intento(
            { rol: 'router_cliente', serie: 'R1', usuario: 'u'.repeat(65), clave: CLAVE },
            'usuario_invalido',
            'usuario',
        )
        await intento({ rol: 'router_cliente', clave: CLAVE }, 'identificador_requerido', 'serie')
        await intento(
            { rol: 'router_cliente', serie: 'R1', mac: 'AA:BB:CC:DD:EE:02', clave: CLAVE },
            'identificador_doble',
            'mac',
        )
        // 128 caracteres (con acentos) sí
        const larga = 'ñ'.repeat(128)
        const ok = await cuerpoDe(
            post(client, ruta, { rol: 'router_cliente', mac: 'aa-bb-cc-dd-ee-02', clave: larga }),
            200,
        )
        assert.equal(ok.mac, 'AA:BB:CC:DD:EE:02')
        assert.lengthOf(await db.from('audit.acciones').whereRaw('entrada::text LIKE ?', [`%${larga}%`]), 0)

        // misma Idempotency-Key con otro cuerpo: 422; la huella es un hash, nunca el cuerpo
        const clave = unico('idem')
        const pedir = (c: string) =>
            post(client, ruta, { rol: 'router_cliente', mac: 'AA:BB:CC:DD:EE:02', clave: c }).header(
                'Idempotency-Key',
                clave,
            )
        await cuerpoDe(pedir(CLAVE), 200)
        const otra = await estado(pedir('Distinta-123'), 422)
        assert.equal(otra.body().type, 'urn:argosisp:problema:idempotency_key_reutilizada')
        const fila = await db.from('core.idempotency_keys').where('clave', clave).firstOrFail()
        assert.match(fila.huella, /^[0-9a-f]{64}$/)
        assert.notInclude(JSON.stringify(fila), CLAVE)
        assert.notInclude(JSON.stringify(fila), 'Distinta-123')
    })

    test('comodato: un cambio de equipo pasa el rol a la unidad nueva y borra la clave; la asignación liga la unidad', async ({
        assert,
    }) => {
        const s = await servicio()
        const producto = await productoEn(1, contextoPrueba(), {
            nombre: 'Router del cliente',
            unidad: 'unidad',
            tipo: 'equipo',
            seguimiento: 'serie',
        })
        const unidad = async (serie: string, mac: string) => {
            const [u] = await db
                .table('inventario.unidades')
                .insert({
                    empresa_id: 1,
                    producto_id: producto.id,
                    serie,
                    mac,
                    estado: 'vendida',
                    costo: '0.00',
                })
                .returning('id')
            return Number(u.id)
        }
        const viejo = await unidad(unico('RV').toUpperCase(), 'AA:00:00:00:00:01')
        const nuevo = await unidad(unico('RN').toUpperCase(), 'AA:00:00:00:00:02')
        const vieja = await db.from('inventario.unidades').where('id', viejo).firstOrFail()
        const [equipo] = await db
            .table('integraciones.equipos_cliente')
            .insert({
                servicio_id: s,
                empresa_id: 1,
                rol: 'router_cliente',
                serie: vieja.serie,
                usuario: 'admin',
                clave_cifrada: cifrar(CLAVE),
                clave_cambiada_en: new Date(),
            })
            .returning('id')
        const consumidor = new ConsumidorEquiposCliente()
        // la asignación de la unidad vieja la liga por su serie, sin tocar la clave
        await consumidor.procesar({
            id: '1-0',
            evento: 'inventario.comodato_asignado',
            requestId: unico('req'),
            payload: { servicio_id: s, unidad_id: viejo, serie: vieja.serie },
        } as any)
        let fila = await db.from('integraciones.equipos_cliente').where('id', equipo.id).firstOrFail()
        assert.equal(Number(fila.unidad_id), viejo)
        assert.isNotNull(fila.clave_cifrada)
        // el cambio de equipo: otro aparato, sin clave
        const cambio = {
            id: '2-0',
            evento: 'inventario.equipo_cambiado',
            requestId: unico('req'),
            payload: {
                servicio_id: s,
                sale: { unidad_id: viejo, estado: 'revision' },
                entra: { unidad_id: nuevo, estado: 'en_comodato' },
            },
        } as any
        await consumidor.procesar(cambio)
        await consumidor.procesar(cambio)
        fila = await db.from('integraciones.equipos_cliente').where('id', equipo.id).firstOrFail()
        const nueva = await db.from('inventario.unidades').where('id', nuevo).firstOrFail()
        assert.equal(Number(fila.unidad_id), nuevo)
        assert.equal(fila.serie, nueva.serie)
        assert.equal(fila.mac, 'AA:00:00:00:00:02')
        assert.isNull(fila.clave_cifrada)
        const eventos = await db
            .from('audit.outbox')
            .where('evento', 'servicio.equipos_cliente_cambiado')
            .whereRaw(`(payload->>'equipo_id')::bigint = ?`, [equipo.id])
            .orderBy('id')
        assert.deepEqual(
            eventos.map((e) => [e.payload.accion, e.payload.clave_cambiada, e.payload.origen]),
            [
                ['editado', false, 'inventario'],
                ['reemplazado', true, 'inventario'],
            ],
        )
        // la clave que Iris manda después del cierre encuentra la serie nueva
        const delServicio = await db.from('integraciones.equipos_cliente').where('servicio_id', s)
        assert.lengthOf(delServicio, 1)
    })

    test('0.16.0 acordada: el token de Iris trae fijar_clave, nunca ver_clave; la migración la da a los vigentes', async ({
        assert,
    }) => {
        assert.include([...PERMISOS_IRIS], 'equipos_cliente.fijar_clave')
        assert.notInclude([...PERMISOS_IRIS], 'equipos_cliente.ver_clave')
        const { token } = await new GenerarTokenIris().execute({ nombre: unico('Iris') }, contextoPrueba())
        void token
        const id = (await usuarioIris())!
        const trx = await db.transaction()
        try {
            // un token y un rol de antes de la 0.16.0
            await trx.rawQuery(
                `UPDATE core.tokens_api
                    SET alcances = jsonb_set(alcances, '{permisos}', (alcances -> 'permisos') - 'equipos_cliente.fijar_clave')
                  WHERE usuario_id = ? AND revocado_en IS NULL`,
                [id],
            )
            const rol = await trx.from('core.roles').where('nombre', ROL_IRIS).firstOrFail()
            await trx.rawQuery(
                `DELETE FROM core.roles_permisos
                  WHERE role_id = ? AND permiso_id = (SELECT id FROM core.permisos WHERE nombre = 'equipos_cliente.fijar_clave')`,
                [rol.id],
            )
            const migracion = () =>
                new MigracionIris0160(trx, '1796349773998_permisos_iris_0160', false).execUp()
            await migracion()
            const tokens = await trx.from('core.tokens_api').where('usuario_id', id).whereNull('revocado_en')
            for (const t of tokens) assert.include(t.alcances.permisos, 'equipos_cliente.fijar_clave')
            const delRol = await trx
                .from('core.roles_permisos as rp')
                .join('core.permisos as p', 'p.id', 'rp.permiso_id')
                .where('rp.role_id', rol.id)
                .where('p.nombre', 'equipos_cliente.fijar_clave')
            assert.lengthOf(delRol, 1)
            const cambios = await trx
                .from('audit.cambios')
                .where('request_id', 'migracion:1796349773998_permisos_iris_0160')
            assert.isAtLeast(cambios.length, 2)
            // otra vez: no cambia nada ni deja otro diff
            await migracion()
            const otra = await trx
                .from('audit.cambios')
                .where('request_id', 'migracion:1796349773998_permisos_iris_0160')
            assert.lengthOf(otra, cambios.length)
        } finally {
            await trx.rollback()
        }
    })
})
