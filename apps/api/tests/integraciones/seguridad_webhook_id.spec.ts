import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado } from '#tests/ayudas'
import { cabecerasFirmadas } from '#integraciones/horus/firma'
import { SECRETO_ENTRADA, fijarConector, limpiarHorus } from '#tests/integraciones/horus_simulado'
import { SECRETO_ENTRADA_0150, conectorIris0150 } from '#tests/integraciones/ayudas_iris_0150'

/**
 * Auditoría de seguridad 2026-12, INF-5: la firma v1 cubre `timestamp.cuerpo` y no `X-Webhook-Id`. Los
 * receptores de Iris y Horus exigen el `id` del cuerpo (firmado) igual a la cabecera; sin el arreglo,
 * un webhook sin `id` en el cuerpo pasaba con la cabecera como clave de deduplicación (y en Horus una
 * cabecera distinta del `id` se ignoraba sin 400).
 */

function pedir(
    client: any,
    ruta: string,
    secreto: string,
    cuerpo: Record<string, unknown>,
    cabecera?: string,
) {
    const texto = JSON.stringify(cuerpo)
    const cabeceras = cabecerasFirmadas(secreto, cabecera ?? String(cuerpo.id), texto)
    if (cabecera === '') delete cabeceras['x-webhook-id']
    return client.post(ruta).headers(cabeceras).json(cuerpo)
}

test.group('seguridad INF-5 · id del webhook firmado (Iris y Horus)', (group) => {
    group.each.setup(async () => {
        process.env.HORUS_PERMITIR_HTTP = 'true'
        await limpiarHorus()
        await fijarConector({ url_base: 'https://horus.isp.example' })
        await conectorIris0150('0.18.0')
        return async () => {
            await limpiarHorus()
            await db.from('integraciones.iris_conector').delete()
            delete process.env.HORUS_PERMITIR_HTTP
        }
    })

    test('Horus: sin id en el cuerpo o con otra cabecera responde 400; igual, 202', async ({
        client,
        assert,
    }) => {
        const ruta = '/api/v1/integraciones/horus/webhook'
        const base = { event: 'ping', occurred_at: '2026-12-25T10:00:00Z', tenant: 'isp', data: {} }

        const sinId = await estado(pedir(client, ruta, SECRETO_ENTRADA, base, 'wh-cabecera-1'), 400)
        assert.equal(sinId.header('content-type')?.split(';')[0], 'application/problem+json')
        assert.equal(sinId.body().type, 'urn:argosisp:problema:webhook_id_requerido')

        const distinto = await estado(
            pedir(client, ruta, SECRETO_ENTRADA, { id: 'wh-cuerpo-1', ...base }, 'wh-otra-cabecera'),
            400,
        )
        assert.equal(distinto.body().type, 'urn:argosisp:problema:webhook_id_no_coincide')

        const sinCabecera = await estado(
            pedir(client, ruta, SECRETO_ENTRADA, { id: 'wh-cuerpo-2', ...base }, ''),
            400,
        )
        assert.equal(sinCabecera.body().type, 'urn:argosisp:problema:webhook_id_no_coincide')
        assert.lengthOf(await db.from('integraciones.horus_recibidos'), 0)

        await estado(pedir(client, ruta, SECRETO_ENTRADA, { id: 'wh-cuerpo-3', ...base }), 202)
    })

    test('Iris: sin id en el cuerpo o con otra cabecera responde 400; igual, 2xx', async ({
        client,
        assert,
    }) => {
        const ruta = '/api/v1/integraciones/iris/webhook'
        const base = {
            evento: 'evento.desconocido_de_prueba',
            ocurrido_en: new Date().toISOString(),
            payload: {},
        }

        const sinId = await estado(pedir(client, ruta, SECRETO_ENTRADA_0150, base, 'iris-cabecera-1'), 400)
        assert.equal(sinId.header('content-type')?.split(';')[0], 'application/problem+json')
        assert.equal(sinId.body().type, 'urn:argosisp:problema:webhook_id_requerido')

        const distinto = await estado(
            pedir(client, ruta, SECRETO_ENTRADA_0150, { id: 'iris-cuerpo-1', ...base }, 'iris-otra'),
            400,
        )
        assert.equal(distinto.body().type, 'urn:argosisp:problema:webhook_id_no_coincide')

        const r = await pedir(client, ruta, SECRETO_ENTRADA_0150, {
            id: `iris-cuerpo-${Date.now()}`,
            ...base,
        })
        assert.isBelow(r.status(), 300, JSON.stringify(r.body()))
    })
})
