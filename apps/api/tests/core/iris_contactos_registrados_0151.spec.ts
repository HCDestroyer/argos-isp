import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { cifrar } from '#shared/cifrado'
import { contextoPrueba, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { crearCliente, crearServicio, eventoOutbox } from '#tests/notify/ayudas_notify'
import EditarCliente from '#core/actions/editar_cliente'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import { usuarioIris } from '#core/integraciones_iris'
import { verCliente } from '#core/consultas/clientes'
import { ConsumidorIris } from '#integraciones/iris/consumidor'
import { capacidades } from '#tests/integraciones/ayudas_iris_0150'

/**
 * Contrato Iris 0.15.1 (A57, §3.4.6 y §7.5): `contactos_registrados` en `GET /clientes/:id` y el nombre
 * `contactos_registrados` en `campos[]` de `cliente.actualizado`, que solo sale a un Iris ≥ 0.15.1.
 */

const RECEPTOR = '/api/v1/integraciones/argosisp/webhook/c-1'

async function fijarConector(contrato: string) {
    await db.from('integraciones.iris_conector').delete()
    await db.table('integraciones.iris_conector').insert({
        id: 1,
        activo: true,
        url_base: 'http://iris.prueba.local',
        token_cifrado: cifrar(`iris_pat_${'C0ntAct0'.repeat(5)}`),
        webhook_salida_url: `http://iris.prueba.local${RECEPTOR}`,
        webhook_salida_secreto_cifrado: cifrar('secreto-del-receptor-de-iris-0151-contactos'),
        contrato,
    })
}

async function usuarioTecnicoGlobal() {
    let id = await usuarioIris()
    if (id === null) {
        await new GenerarTokenIris().execute({}, contextoPrueba())
        id = (await usuarioIris())!
    }
    await db.from('core.usuarios').where('id', id).update({ activo: true, alcance_global: true })
}

/** Cliente con teléfono y correo; `sinConfirmar` simula lo que dejó A43 desde Iris. */
async function clienteCon(sinConfirmar: string[] = []) {
    const id = await crearCliente({ email: `reg-${Date.now()}-${Math.random()}@prueba.local` })
    await db
        .from('core.clientes')
        .where('id', id)
        .update({
            telefono: '+50255551234',
            movil: null,
            campos_sin_confirmar: `{${sinConfirmar.join(',')}}`,
        })
    return id
}

async function limpiar() {
    await db.from('integraciones.iris_envios').delete()
    await db.from('integraciones.iris_conector').delete()
}

test.group('core · contactos registrados (Iris 0.15.1, A57)', (group) => {
    group.each.setup(async () => {
        await limpiar()
        return async () => {
            await limpiar()
            await soloEmpresaPrincipal()
        }
    })

    test('GET /clientes/:id: true si tiene valor y no quedó sin confirmar; vacío, false; nunca el valor', async ({
        assert,
        client,
    }) => {
        const confirmado = await clienteCon()
        const pendiente = await clienteCon(['telefono', 'email'])
        const { token } = await usuarioConRoles(['admin'])

        const r1 = await client.get(`/api/v1/clientes/${confirmado}`).bearerToken(token)
        r1.assertStatus(200)
        assert.deepEqual(r1.body().contactos_registrados, { telefono: true, movil: false, email: true })

        const r2 = await client.get(`/api/v1/clientes/${pendiente}`).bearerToken(token)
        r2.assertStatus(200)
        assert.deepEqual(r2.body().contactos_registrados, { telefono: false, movil: false, email: false })
        assert.notInclude(JSON.stringify(r2.body().contactos_registrados), '5555')
    })

    test('el personal cambia un número sin confirmar: pasa a registrado y cliente.actualizado lo nombra', async ({
        assert,
    }) => {
        const id = await clienteCon(['telefono'])
        const antes = await verCliente(id)
        assert.isFalse(antes.contactos_registrados.telefono)
        await new EditarCliente().execute(
            { id, version: antes.version, telefono: '+50255559876' },
            contextoPrueba(),
        )
        const despues = await verCliente(id)
        assert.isTrue(despues.contactos_registrados.telefono)
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'cliente.actualizado')
            .whereRaw(`(payload->>'cliente_id')::bigint = ?`, [id])
            .orderBy('id', 'desc')
            .firstOrFail()
        assert.includeMembers(evento.payload.campos, ['telefono', 'contactos_registrados'])
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'cliente', entidad_id: id, campo: 'contactos_registrados' })
            .first()
        // valor derivado: el diff queda en `telefono`, no en una fila propia
        assert.isNull(cambio)
    })

    test('webhook a Iris: contactos_registrados solo con contrato ≥ 0.15.1; si era lo único, no sale', async ({
        assert,
    }) => {
        await usuarioTecnicoGlobal()
        const clienteId = await crearCliente()
        await crearServicio(clienteId)
        const consumidor = new ConsumidorIris()
        const emitir = async (campos: string[]) => {
            const payload = { cliente_id: clienteId, campos }
            const id = await eventoOutbox('cliente.actualizado', payload)
            await consumidor.procesar({ id, evento: 'cliente.actualizado', payload })
        }

        await fijarConector('0.15.0')
        await emitir(['contactos_registrados'])
        assert.lengthOf(await db.from('integraciones.iris_envios'), 0)
        await emitir(['telefono', 'contactos_registrados'])
        const [anterior] = await db.from('integraciones.iris_envios')
        assert.deepEqual(JSON.parse(anterior!.cuerpo).payload.campos, ['telefono'])

        await db.from('integraciones.iris_envios').delete()
        await fijarConector('0.15.1')
        await emitir(['telefono', 'contactos_registrados'])
        const [nuevo] = await db.from('integraciones.iris_envios')
        assert.deepEqual(JSON.parse(nuevo!.cuerpo).payload.campos, ['telefono', 'contactos_registrados'])
    })
    test('servicio.config_cambiada con tipo_servicio: un Iris ≥ 0.15.1 recibe también componentes (§13.4)', async ({
        assert,
    }) => {
        await usuarioTecnicoGlobal()
        const servicioId = await crearServicio(await crearCliente())
        const consumidor = new ConsumidorIris()
        const emitir = async () => {
            const payload = { servicio_id: servicioId, empresa_id: 1, campos: ['plan', 'tipo_servicio'] }
            const id = await eventoOutbox('servicio.config_cambiada', payload)
            await consumidor.procesar({ id, evento: 'servicio.config_cambiada', payload })
            const [envio] = await db.from('integraciones.iris_envios').orderBy('id', 'desc')
            await db.from('integraciones.iris_envios').delete()
            return envio ? JSON.parse(envio.cuerpo).payload.campos : null
        }
        await fijarConector('0.15.1')
        await db.from('integraciones.iris_conector').update({
            capacidades_iris: JSON.stringify({
                contrato_conector: '0.15.1',
                contrato_iris: '0.15.1',
                capacidades: capacidades({ tipo_servicio: true }),
            }),
        })
        assert.deepEqual(await emitir(), ['plan', 'tipo_servicio', 'componentes'])
    })
})
