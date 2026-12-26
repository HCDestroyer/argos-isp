import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { definirRuta } from '#shared/rutas'
import { montarRuta } from '#shared/montar_ruta'
import { firmar } from '#integraciones/horus/firma'
import { conectorListoEn, empresaNueva } from '#tests/integraciones/nodo_simulado'

/**
 * Auditoría de seguridad 2026-12, INF-6: una llamada firmada de Nodo se podía repetir dentro de la ventana
 * de 5 min. Con `X-Webhook-Id`, la repetición del mismo id devuelve la respuesta guardada sin volver a
 * ejecutar, y la misma firma con otro id es 409 `firma_repetida`. Sin id, sigue como antes.
 */

const ENTRADA = 'whsec_secreto-de-argos-para-nodo-inf6'
let ejecuciones = 0

montarRuta(
    definirRuta({
        metodo: 'post',
        ruta: '/pruebas/nodo-repeticion',
        operacion: 'pruebasNodoRepeticion',
        resumen: 'Ruta de prueba firmada por Nodo con efecto',
        etiqueta: 'pruebas',
        permiso: null,
        firmaNodo: true,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'ok' },
        handler: async () => ({ ejecucion: ++ejecuciones }),
    }),
)

test.group('seguridad INF-6 · repetición de llamadas firmadas de Nodo', (group) => {
    let empresa = 0
    let token = ''

    group.setup(async () => {
        empresa = await empresaNueva(unico('Nodo INF-6'))
        await conectorListoEn(empresa, 'http://127.0.0.1:9', { entrada: ENTRADA })
        const u = await usuarioConRoles(['lectura'])
        await db.from('core.usuarios').where('id', u.usuario.id).update({ alcance_global: true })
        token = u.token
        return async () => {
            await db.from('integraciones.nodo_webhooks_recibidos').where('empresa_id', empresa).delete()
            await db.from('integraciones.nodo_conectores').where('empresa_id', empresa).delete()
            await soloEmpresaPrincipal()
        }
    })

    /** Llamada firmada; `ts` fijo para repetir una captura exacta. */
    function llamar(
        client: any,
        cuerpo: Record<string, unknown>,
        opciones: { id?: string; ts?: number; clave?: string } = {},
    ) {
        const texto = JSON.stringify(cuerpo)
        const ts = opciones.ts ?? Math.floor(Date.now() / 1000)
        const r = client
            .post('/api/v1/pruebas/nodo-repeticion')
            .bearerToken(token)
            .header('X-Empresa-Id', String(empresa))
            .header('content-type', 'application/json')
            .header('X-Webhook-Timestamp', String(ts))
            .header('X-Webhook-Signature', firmar(ENTRADA, ts, texto))
        if (opciones.id) r.header('X-Webhook-Id', opciones.id)
        if (opciones.clave) r.header('Idempotency-Key', opciones.clave)
        return r.json(cuerpo)
    }

    test('el mismo id (reintento con otra hora) devuelve la misma respuesta sin volver a ejecutar', async ({
        client,
        assert,
    }) => {
        const id = unico('nodo-wh')
        const cuerpo = { servicio_id: 1, ocurrido_en: '2026-12-25T10:00:00Z' }
        const ahora = Math.floor(Date.now() / 1000)
        const primera = await estado(llamar(client, cuerpo, { id, ts: ahora - 30 }), 200)
        const antes = ejecuciones
        const repetida = await estado(llamar(client, cuerpo, { id, ts: ahora }), 200)
        assert.equal(ejecuciones, antes, 'la repetición no vuelve a ejecutar')
        assert.deepEqual(repetida.body(), primera.body())
        assert.equal(repetida.header('idempotent-replayed'), 'true')
    })

    test('la misma firma con otro X-Webhook-Id (captura repetida) responde 409 firma_repetida', async ({
        client,
        assert,
    }) => {
        const cuerpo = { servicio_id: 2, ocurrido_en: '2026-12-25T10:05:00Z' }
        const ts = Math.floor(Date.now() / 1000)
        await estado(llamar(client, cuerpo, { id: unico('nodo-wh'), ts }), 200)
        const antes = ejecuciones
        const r = await estado(llamar(client, cuerpo, { id: unico('nodo-otro'), ts }), 409)
        assert.equal(r.body().type, 'urn:argosisp:problema:firma_repetida')
        // también si cambia la Idempotency-Key junto con el id
        const id = unico('nodo-otro')
        await estado(llamar(client, cuerpo, { id, ts, clave: id }), 409)
        assert.equal(ejecuciones, antes)
    })

    test('Idempotency-Key propia: se respeta; la captura repetida con otra clave es 409; id inválido 400', async ({
        client,
        assert,
    }) => {
        const cuerpo = { servicio_id: 3 }
        const ts = Math.floor(Date.now() / 1000)
        const id = unico('nodo-wh')
        await estado(llamar(client, cuerpo, { id, ts, clave: unico('vincular') }), 200)
        const antes = ejecuciones
        const r = await estado(llamar(client, cuerpo, { id, ts, clave: unico('vincular') }), 409)
        assert.equal(r.body().type, 'urn:argosisp:problema:firma_repetida')
        assert.equal(ejecuciones, antes)
        const largo = await estado(llamar(client, cuerpo, { id: 'x'.repeat(201) }), 400)
        assert.equal(largo.body().type, 'urn:argosisp:problema:webhook_id_invalido')
    })

    test('sin X-Webhook-Id sigue como antes (compatibilidad)', async ({ client, assert }) => {
        const filas = async () => {
            const lista = await db.from('integraciones.nodo_webhooks_recibidos').where('empresa_id', empresa)
            return lista.length
        }
        const antes = ejecuciones
        const registradas = await filas()
        await estado(llamar(client, { servicio_id: 4 }), 200)
        await estado(llamar(client, { servicio_id: 4 }), 200)
        assert.equal(ejecuciones, antes + 2)
        assert.equal(await filas(), registradas)
    })
})
