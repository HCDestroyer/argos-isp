import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal } from '#tests/ayudas'
import { conectorIris, tokenIris } from '#tests/core/ayudas_iris_0100'
import { eventoOutbox } from '#tests/notify/ayudas_notify'
import { fijarCapacidadesIris, reenviarAIris, servicioCable } from '#tests/integraciones/ayudas_iris_0150'
import { CONTRATO_IRIS, contratoArgos } from '#integraciones/iris/configuracion'
import { marcasIris } from '#integraciones/iris/capacidades_iris'

/**
 * Contrato Iris 0.15.0 anunciado (`CONTRATO_IRIS`): Iris puede informar 0.15.0; un Iris 0.14.3 sigue
 * funcionando igual y las marcas de 0.15.0 solo valen con un contrato informado ≥ 0.15.0.
 */

test.group('Iris 0.15.0 · versión anunciada', (group) => {
    group.each.teardown(async () => {
        await db.from('integraciones.iris_envios').delete()
        await db.from('integraciones.iris_conector').delete()
        await soloEmpresaPrincipal()
    })

    test('Argos habla 0.20.1: Iris informa 0.15.0 y cada versión intermedia; 0.20.2 es 422 contrato_no_soportado', async ({
        client,
        assert,
    }) => {
        assert.equal(CONTRATO_IRIS, '0.20.1')
        assert.equal(contratoArgos(), '0.20.1')
        const token = await tokenIris()
        await conectorIris('0.14.3')
        const poner = (contrato: string) =>
            client
                .put('/api/v1/integraciones/iris/contrato')
                .bearerToken(token)
                .json({ contrato, vinculos_cargados: 0 })
        const mayor = await estado(poner('0.20.2'), 422)
        assert.match(mayor.body().type, /contrato_no_soportado$/)
        const r = await estado(poner('0.15.0'), 200)
        assert.include(r.body(), { contrato_iris: '0.15.0', contrato: '0.20.1' })
        const estadoIris = await estado(
            client.get('/api/v1/integraciones/iris/estado').bearerToken(token),
            200,
        )
        assert.equal(estadoIris.body().contrato, '0.20.1')
        // las versiones intermedias se aceptan una a una, como antes (Iris sube sin canje nuevo)
        for (const v of [
            '0.15.1',
            '0.16.0',
            '0.16.1',
            '0.16.2',
            '0.17.0',
            '0.18.0',
            '0.19.0',
            '0.20.0',
            '0.20.1',
        ]) {
            const paso = await estado(poner(v), 200)
            assert.include(paso.body(), { contrato_iris: v, contrato: '0.20.1' })
        }
        // sin retroceso desde 0.14.0: volver a 0.14.3 sin canje nuevo es 409
        await estado(poner('0.14.3'), 409)
    })

    test('compatibilidad: con un Iris 0.14.3 nada de 0.15.0 sale, aunque haya marcas guardadas', async ({
        assert,
    }) => {
        await tokenIris()
        await conectorIris('0.14.3')
        await fijarCapacidadesIris({
            tipo_servicio: true,
            corte_manual: true,
            mensajeria: [
                {
                    empresa_id: 1,
                    entrega_auto: true,
                    canales: [{ canal: 'whatsapp', codigos: ['factura_vencida'] }],
                },
            ],
        })
        assert.deepEqual(await marcasIris(), {
            tipo_servicio: false,
            corte_manual: false,
            corte_manual_causas_acs: false,
            firma_v2: false,
            mensajeria: [],
        })
        const cable = await servicioCable()
        const creado = await reenviarAIris(
            await eventoOutbox('servicio.creado', {
                servicio_id: cable.id,
                empresa_id: 1,
                cliente_id: cable.clienteId,
                router_id: null,
                plan_id: cable.planCable,
                tipo_servicio: 'cable',
                componentes: ['cable'],
            }),
        )
        assert.notProperty(creado!, 'tipo_servicio')
        const corte = await reenviarAIris(
            await eventoOutbox('servicio.corte_manual_solicitado', {
                solicitud_id: 1,
                version: 1,
                solicitada_en: new Date().toISOString(),
                servicio_id: cable.id,
                empresa_id: 1,
                cliente_id: cable.clienteId,
                componente: 'cable',
                accion: 'corte',
                causa: 'sin_onu',
                estado_argos: 'solicitada',
            }),
        )
        assert.isNull(corte)
    })
})
