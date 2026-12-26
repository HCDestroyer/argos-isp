import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal } from '#tests/ayudas'
import { conectorIris, tokenIris } from '#tests/core/ayudas_iris_0100'
import { eventoOutbox } from '#tests/notify/ayudas_notify'
import {
    capacidades,
    fijarCapacidadesIris,
    reenviarAIris,
    servicioCable,
} from '#tests/integraciones/ayudas_iris_0150'
import {
    capacidadesIrisPendientes,
    fijarFetchCapacidadesIris,
    marcasIris,
    mensajeriaIrisDe,
    normalizarCapacidadesIris,
    releerCapacidadesIris,
} from '#integraciones/iris/capacidades_iris'

/**
 * Contrato Iris 0.15.0, bloque A (§13.1, A53) y las marcas de §4.6 (G1 a G3): Argos lee las
 * `capacidades` de Iris solo de `GET …/argosisp/capacidades`, las guarda cuando cambian y manda
 * `tipo_servicio` y `componentes[]` solo a un conector ≥ 0.15.0 con la marca.
 */

function irisFalso(respuestas: Array<{ status: number; cuerpo: unknown } | Error>) {
    const llamadas: Array<{ url: string; auth: string | null }> = []
    fijarFetchCapacidadesIris(async (url, init) => {
        llamadas.push({
            url: String(url),
            auth: new Headers(init?.headers).get('authorization'),
        })
        const r = respuestas.shift() ?? { status: 500, cuerpo: {} }
        if (r instanceof Error) throw r
        return new Response(JSON.stringify(r.cuerpo), {
            status: r.status,
            headers: { 'content-type': 'application/json' },
        })
    })
    return llamadas
}

async function filasAuditoria(): Promise<number> {
    const r = await db
        .from('audit.acciones')
        .where('accion', 'iris.registrar_capacidades')
        .count('* as n')
        .first()
    return Number(r?.n ?? 0)
}

test.group('Iris 0.15.0 · capacidades de Iris (§4.6)', (group) => {
    group.each.teardown(async () => {
        fijarFetchCapacidadesIris()
        await db.from('integraciones.iris_envios').delete()
        await db.from('integraciones.iris_conector').delete()
        await soloEmpresaPrincipal()
    })

    test('normaliza: solo las marcas de 0.15.0, canales conocidos y entrega_auto solo con canal', ({
        assert,
    }) => {
        const n = normalizarCapacidadesIris({
            portal_argos: true,
            tipo_servicio: true,
            corte_manual: 'si',
            mensajeria: [
                {
                    empresa_id: 2,
                    entrega_auto: true,
                    canales: [
                        { canal: 'whatsapp', codigos: ['factura_vencida', 'corte_proximo', 'corte_proximo'] },
                        { canal: 'sms', codigos: ['x'] },
                        { canal: 'whatsapp', codigos: [] },
                    ],
                },
                { empresa_id: 3, entrega_auto: true, canales: [] },
                { empresa_id: 'x', entrega_auto: true },
            ],
        })
        assert.deepEqual(n, {
            tipo_servicio: true,
            corte_manual: false,
            corte_manual_causas_acs: false,
            firma_v2: false,
            mensajeria: [
                {
                    empresa_id: 2,
                    entrega_auto: true,
                    canales: [{ canal: 'whatsapp', codigos: ['factura_vencida', 'corte_proximo'] }],
                },
                { empresa_id: 3, entrega_auto: false, canales: [] },
            ],
        })
    })

    test('relectura: solo con contrato ≥ 0.15.0, guarda si cambió y audita solo el cambio', async ({
        assert,
    }) => {
        await conectorIris('0.14.3')
        const llamadas = irisFalso([])
        assert.equal(await releerCapacidadesIris('periodica'), 'no_aplica')
        assert.lengthOf(llamadas, 0)
        assert.isFalse(await capacidadesIrisPendientes())

        await db.from('integraciones.iris_conector').where('id', 1).update({ contrato: '0.15.0' })
        assert.isTrue(await capacidadesIrisPendientes())
        const cuerpo = {
            contrato_iris: '0.15.0',
            capacidades: capacidades({
                tipo_servicio: true,
                mensajeria: [
                    {
                        empresa_id: 1,
                        entrega_auto: true,
                        canales: [{ canal: 'whatsapp', codigos: ['factura_vencida'] }],
                    },
                ],
            }),
        }
        const antes = await filasAuditoria()
        irisFalso([
            { status: 200, cuerpo },
            { status: 200, cuerpo },
        ])
        assert.equal(await releerCapacidadesIris('activacion'), 'actualizadas')
        assert.isFalse(await capacidadesIrisPendientes())
        assert.equal(await filasAuditoria(), antes + 1)
        assert.deepInclude(await marcasIris(), { tipo_servicio: true, corte_manual: false })
        assert.deepEqual(await mensajeriaIrisDe(1), {
            declarada: true,
            entrega_auto: true,
            canales: [{ canal: 'whatsapp', codigos: ['factura_vencida'] }],
        })
        assert.deepEqual(await mensajeriaIrisDe(99), { declarada: false, entrega_auto: false, canales: [] })
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'conector_iris', campo: 'capacidades_iris' })
            .orderBy('id', 'desc')
            .first()
        assert.isNotNull(cambio)

        // la misma lectura: ni escribe ni audita
        assert.equal(await releerCapacidadesIris('periodica'), 'sin_cambio')
        assert.equal(await filasAuditoria(), antes + 1)

        // Iris no responde: queda lo último que declaró
        irisFalso([new Error('ECONNREFUSED'), { status: 404, cuerpo: {} }])
        assert.equal(await releerCapacidadesIris('periodica'), 'sin_respuesta')
        assert.equal(await releerCapacidadesIris('periodica'), 'sin_respuesta')
        const vigentes = await marcasIris()
        assert.isTrue(vigentes.tipo_servicio)

        // un contrato menor que 0.15.0 (reconexión con un Iris anterior): las marcas no valen
        await db.from('integraciones.iris_conector').where('id', 1).update({ contrato: '0.14.3' })
        assert.deepEqual(await marcasIris(), {
            tipo_servicio: false,
            corte_manual: false,
            corte_manual_causas_acs: false,
            firma_v2: false,
            mensajeria: [],
        })
    })

    test('lee solo GET …/argosisp/capacidades con el token del panel, nunca …/estado', async ({ assert }) => {
        await conectorIris('0.15.0')
        const llamadas = irisFalso([
            { status: 200, cuerpo: { contrato_iris: '0.15.0', capacidades: capacidades() } },
        ])
        await releerCapacidadesIris('activacion')
        assert.lengthOf(llamadas, 1)
        assert.equal(llamadas[0]!.url, 'http://127.0.0.1:9/api/v1/integraciones/argosisp/capacidades')
        assert.match(llamadas[0]!.auth!, /^Bearer iris_pat_/)
    })
})

test.group('Iris 0.15.0 · bloque A, tipo de servicio (§13.1)', (group) => {
    group.each.setup(async () => {
        await tokenIris()
    })
    group.each.teardown(async () => {
        await db.from('integraciones.iris_envios').delete()
        await db.from('integraciones.iris_conector').delete()
        await soloEmpresaPrincipal()
    })

    test('servicio.creado: tipo y componentes solo a 0.15.0 con la marca; router_id null en cable', async ({
        assert,
    }) => {
        const cable = await servicioCable()
        const id = await eventoOutbox('servicio.creado', {
            servicio_id: cable.id,
            empresa_id: 1,
            cliente_id: cable.clienteId,
            router_id: null,
            plan_id: cable.planCable,
            tipo_servicio: 'cable',
            componentes: ['cable'],
        })

        await conectorIris('0.14.3')
        await fijarCapacidadesIris({ tipo_servicio: true })
        const viejo = await reenviarAIris(id)
        assert.notProperty(viejo!, 'tipo_servicio')
        assert.notProperty(viejo!, 'componentes')
        assert.isNull(viejo!.router_id)

        await conectorIris('0.15.0')
        await fijarCapacidadesIris({ tipo_servicio: false })
        const sinMarca = await reenviarAIris(id)
        assert.notProperty(sinMarca!, 'tipo_servicio')

        await conectorIris('0.15.0')
        await fijarCapacidadesIris({ tipo_servicio: true })
        const nuevo = await reenviarAIris(id)
        assert.include(nuevo!, { servicio_id: cable.id, tipo_servicio: 'cable', router_id: null })
        assert.deepEqual(nuevo!.componentes, ['cable'])

        // un evento anterior a T1 sin los campos: salen de la fila (y del plan)
        const sinCampos = await eventoOutbox('servicio.creado', {
            servicio_id: cable.id,
            empresa_id: 1,
            cliente_id: cable.clienteId,
            router_id: null,
            plan_id: cable.planCable,
        })
        const desdeFila = await reenviarAIris(sinCampos)
        assert.include(desdeFila!, { tipo_servicio: 'cable' })
        assert.deepEqual(desdeFila!.componentes, ['cable'])
    })

    test('config_cambiada y catalogo.cambiado: tipo_servicio en campos[] solo con la marca', async ({
        assert,
    }) => {
        const cable = await servicioCable()
        const soloTipo = await eventoOutbox('servicio.config_cambiada', {
            servicio_id: cable.id,
            empresa_id: 1,
            campos: ['tipo_servicio'],
        })
        const conPlan = await eventoOutbox('servicio.config_cambiada', {
            servicio_id: cable.id,
            empresa_id: 1,
            campos: ['plan', 'tipo_servicio'],
        })
        const plan = await eventoOutbox('catalogo.cambiado', {
            catalogo: 'plan',
            id: cable.planCable,
            empresa_id: null,
            campos: ['tipo_servicio', 'componentes', 'precio'],
        })
        const planSoloTipo = await eventoOutbox('catalogo.cambiado', {
            catalogo: 'plan',
            id: cable.planCable,
            empresa_id: null,
            campos: ['tipo_servicio', 'componentes'],
        })

        await conectorIris('0.14.3')
        assert.isNull(await reenviarAIris(soloTipo))
        assert.deepEqual((await reenviarAIris(conPlan))!.campos, ['plan'])
        assert.deepEqual((await reenviarAIris(plan))!.campos, ['precio'])
        assert.isNull(await reenviarAIris(planSoloTipo))

        await conectorIris('0.15.0')
        await fijarCapacidadesIris({ tipo_servicio: true })
        assert.deepEqual((await reenviarAIris(soloTipo))!.campos, ['tipo_servicio'])
        assert.deepEqual((await reenviarAIris(plan))!.campos, ['tipo_servicio', 'componentes', 'precio'])
    })

    test('lecturas: GET /servicios/:id y la lista del cliente traen tipo_servicio y componentes', async ({
        client,
        assert,
    }) => {
        const token = await tokenIris()
        await conectorIris('0.15.0')
        const cable = await servicioCable()
        const uno = await estado(client.get(`/api/v1/servicios/${cable.id}`).bearerToken(token), 200)
        assert.include(uno.body(), { tipo_servicio: 'cable', router_id: null })
        assert.deepEqual(uno.body().componentes, ['cable'])
        const lista = await estado(
            client.get(`/api/v1/servicios?cliente_id=${cable.clienteId}`).bearerToken(token),
            200,
        )
        const fila = lista.body().data.find((s: { id: number }) => s.id === cable.id)
        assert.include(fila, { tipo_servicio: 'cable', router_id: null })
        assert.deepEqual(fila.componentes, ['cable'])
    })
})
