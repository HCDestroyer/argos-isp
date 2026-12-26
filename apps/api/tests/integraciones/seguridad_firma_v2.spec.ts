import { test } from '@japa/runner'
import { createHmac } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { definirRuta } from '#shared/rutas'
import { montarRuta } from '#shared/montar_ruta'
import { cabecerasFirmadas, firmar, firmarV2, verificarFirma } from '#integraciones/horus/firma'
import { capacidadesIris } from '#integraciones/equipos/equipos'
import { entregarPendientesIris, fijarFetchEnviosIris } from '#integraciones/iris/envios'
import { modoFirmaIris } from '#integraciones/iris/capacidades_iris'
import { insertarEnvio } from '#integraciones/webhooks_salientes'
import { SECRETO_ENTRADA, fijarConector, limpiarHorus } from '#tests/integraciones/horus_simulado'
import { SECRETO_ENTRADA_0150, conectorIris0150 } from '#tests/integraciones/ayudas_iris_0150'
import { conectorListoEn, empresaNueva } from '#tests/integraciones/nodo_simulado'

/**
 * Firma v2 de los webhooks (contrato Iris 0.19.0, `contratos/propuesta-firma-v2.md`, INF-5):
 * `v2=<hex(HMAC-SHA256(secreto, id.timestamp.cuerpo))>` con `id` = `X-Webhook-Id`. Si llega alguna
 * `v2`, al menos una `v2` tiene que ser válida y las `v1` ya no cuentan; sin `v2`, rige v1. Argos la
 * acepta en los receptores de Iris, Horus y Nodo, la declara en sus `capacidades` y la manda a Iris
 * junto con `v1` solo si Iris declara `firma_v2`.
 */

const OTRO_SECRETO = 'whsec_secreto-viejo-de-la-rotacion'
const SALIDA_IRIS = 'secreto-del-receptor-de-iris-0123456789'

function v2(secreto: string, id: string, ts: number | string, cuerpo: string) {
    return `v2=${createHmac('sha256', secreto).update(`${id}.${ts}.${cuerpo}`).digest('hex')}`
}

/** Webhook con la cabecera de firma que se pida (`firmas` recibe ts y cuerpo). */
function pedir(
    client: any,
    ruta: string,
    id: string,
    cuerpo: Record<string, unknown>,
    firmas: (ts: number, texto: string) => string,
) {
    const texto = JSON.stringify(cuerpo)
    const ts = Math.floor(Date.now() / 1000)
    return client
        .post(ruta)
        .header('content-type', 'application/json')
        .header('X-Webhook-Id', id)
        .header('X-Webhook-Timestamp', String(ts))
        .header('X-Webhook-Signature', firmas(ts, texto))
        .json(cuerpo)
}

test.group('seguridad · firma v2 · verificarFirma', () => {
    const secreto = 'whsec_prueba-v2'
    const cuerpo = '{"id":"wh-1"}'
    // la hora se toma en cada prueba: en la suite completa el archivo se carga
    // minutos antes de correr y una hora fija sale de la ventana de 5 minutos
    const ahora = () => String(Math.floor(Date.now() / 1000))

    test('v2 válida pasa; v2 inválida con v1 válida es firma_invalida', ({ assert }) => {
        const ts = ahora()
        const buena = v2(secreto, 'wh-1', ts, cuerpo)
        assert.equal(firmarV2(secreto, 'wh-1', ts, cuerpo), buena)
        assert.deepEqual(verificarFirma({ secreto, cuerpo, timestamp: ts, firma: buena, id: 'wh-1' }), {
            ok: true,
        })
        const mala = v2(secreto, 'wh-otro', ts, cuerpo)
        assert.deepEqual(
            verificarFirma({
                secreto,
                cuerpo,
                timestamp: ts,
                firma: `${firmar(secreto, ts, cuerpo)},${mala}`,
                id: 'wh-1',
            }),
            { ok: false, motivo: 'firma_invalida' },
        )
    })

    test('rotación: v1 y v2 con el secreto viejo y con el nuevo pasan; sin v2 rige v1', ({ assert }) => {
        const ts = ahora()
        const firma = [
            firmar(OTRO_SECRETO, ts, cuerpo),
            firmar(secreto, ts, cuerpo),
            v2(OTRO_SECRETO, 'wh-1', ts, cuerpo),
            v2(secreto, 'wh-1', ts, cuerpo),
        ].join(',')
        assert.isTrue(verificarFirma({ secreto, cuerpo, timestamp: ts, firma, id: 'wh-1' }).ok)
        // sin ninguna v2, la v1 basta aunque no venga el id
        assert.isTrue(
            verificarFirma({ secreto, cuerpo, timestamp: ts, firma: firmar(secreto, ts, cuerpo) }).ok,
        )
        // con v2, el id es obligatorio
        assert.isFalse(
            verificarFirma({ secreto, cuerpo, timestamp: ts, firma: v2(secreto, 'wh-1', ts, cuerpo) }).ok,
        )
    })

    test('un id con "." nunca firma v2', ({ assert }) => {
        const ts = ahora()
        const firma = v2(secreto, 'wh.1', ts, cuerpo)
        assert.deepEqual(verificarFirma({ secreto, cuerpo, timestamp: ts, firma, id: 'wh.1' }), {
            ok: false,
            motivo: 'firma_invalida',
        })
        assert.throws(() => firmarV2(secreto, 'wh.1', ts, cuerpo))
    })
})

test.group('seguridad · firma v2 · receptores de Iris y Horus', (group) => {
    group.each.setup(async () => {
        process.env.HORUS_PERMITIR_HTTP = 'true'
        await limpiarHorus()
        await fijarConector({ url_base: 'https://horus.isp.example' })
        await conectorIris0150('0.19.0')
        return async () => {
            await limpiarHorus()
            await db.from('integraciones.iris_conector').delete()
            delete process.env.HORUS_PERMITIR_HTTP
        }
    })

    const IRIS = '/api/v1/integraciones/iris/webhook'
    const HORUS = '/api/v1/integraciones/horus/webhook'
    const cuerpoIris = (id: string) => ({
        id,
        evento: 'evento.desconocido_de_prueba',
        ocurrido_en: new Date().toISOString(),
        payload: {},
    })
    const cuerpoHorus = (id: string) => ({
        id,
        event: 'ping',
        occurred_at: '2026-12-26T10:00:00Z',
        tenant: 'isp',
        data: {},
    })

    test('Iris: v2 válida pasa; v2 inválida con v1 válida es 401; sin v2 rige v1', async ({
        client,
        assert,
    }) => {
        const id1 = unico('iris-v2')
        const ok = await pedir(client, IRIS, id1, cuerpoIris(id1), (ts, t) =>
            v2(SECRETO_ENTRADA_0150, id1, ts, t),
        )
        assert.isBelow(ok.status(), 300, JSON.stringify(ok.body()))

        const id2 = unico('iris-v2')
        const mala = await estado(
            pedir(client, IRIS, id2, cuerpoIris(id2), (ts, t) =>
                [firmar(SECRETO_ENTRADA_0150, ts, t), v2(SECRETO_ENTRADA_0150, 'otro-id', ts, t)].join(','),
            ),
            401,
        )
        assert.equal(mala.body().type, 'urn:argosisp:problema:firma_invalida')

        const id3 = unico('iris-v1')
        const soloV1 = await pedir(client, IRIS, id3, cuerpoIris(id3), (ts, t) =>
            firmar(SECRETO_ENTRADA_0150, ts, t),
        )
        assert.isBelow(soloV1.status(), 300, JSON.stringify(soloV1.body()))
    })

    test('Iris: dos v2, una con el secreto viejo y otra válida, pasa; id con "." es 401', async ({
        client,
        assert,
    }) => {
        const id = unico('iris-rot')
        const r = await pedir(client, IRIS, id, cuerpoIris(id), (ts, t) =>
            [v2(OTRO_SECRETO, id, ts, t), v2(SECRETO_ENTRADA_0150, id, ts, t)].join(','),
        )
        assert.isBelow(r.status(), 300, JSON.stringify(r.body()))

        const conPunto = `${unico('iris')}.x`
        const p = await estado(
            pedir(client, IRIS, conPunto, cuerpoIris(conPunto), (ts, t) =>
                [firmar(SECRETO_ENTRADA_0150, ts, t), v2(SECRETO_ENTRADA_0150, conPunto, ts, t)].join(','),
            ),
            401,
        )
        assert.equal(p.body().type, 'urn:argosisp:problema:firma_invalida')
    })

    test('Horus: v2 válida 202; v2 inválida con v1 válida 401; sin v2 rige v1', async ({
        client,
        assert,
    }) => {
        const id1 = unico('horus-v2')
        await estado(
            pedir(client, HORUS, id1, cuerpoHorus(id1), (ts, t) => v2(SECRETO_ENTRADA, id1, ts, t)),
            202,
        )
        const id2 = unico('horus-v2')
        const mala = await estado(
            pedir(
                client,
                HORUS,
                id2,
                cuerpoHorus(id2),
                (ts, t) => `${firmar(SECRETO_ENTRADA, ts, t)},${v2(OTRO_SECRETO, id2, ts, t)}`,
            ),
            401,
        )
        assert.equal(mala.body().type, 'urn:argosisp:problema:firma_invalida')
        const id3 = unico('horus-v1')
        await estado(
            pedir(client, HORUS, id3, cuerpoHorus(id3), (ts, t) => firmar(SECRETO_ENTRADA, ts, t)),
            202,
        )
    })
})

const ENTRADA_NODO = 'whsec_secreto-de-argos-para-nodo-v2'
let ejecucionesNodo = 0

montarRuta(
    definirRuta({
        metodo: 'post',
        ruta: '/pruebas/nodo-firma-v2',
        operacion: 'pruebasNodoFirmaV2',
        resumen: 'Ruta de prueba firmada por Nodo (firma v2)',
        etiqueta: 'pruebas',
        permiso: null,
        firmaNodo: true,
        idempotente: true,
        respuesta: { status: 200, descripcion: 'ok' },
        handler: async () => ({ ejecucion: ++ejecucionesNodo }),
    }),
)

test.group('seguridad · firma v2 · receptor de Nodo', (group) => {
    let empresa = 0
    let token = ''

    group.setup(async () => {
        empresa = await empresaNueva(unico('Nodo v2'))
        await conectorListoEn(empresa, 'http://127.0.0.1:9', { entrada: ENTRADA_NODO })
        const u = await usuarioConRoles(['lectura'])
        await db.from('core.usuarios').where('id', u.usuario.id).update({ alcance_global: true })
        token = u.token
        return async () => {
            await db.from('integraciones.nodo_webhooks_recibidos').where('empresa_id', empresa).delete()
            await db.from('integraciones.nodo_conectores').where('empresa_id', empresa).delete()
            await soloEmpresaPrincipal()
        }
    })

    function llamar(client: any, id: string, firmas: (ts: number, texto: string) => string) {
        // cuerpo distinto por llamada: la misma firma con otro id es 409 `firma_repetida` (INF-6)
        const cuerpo = { servicio_id: 1, ocurrido_en: '2026-12-26T10:00:00Z', llamada: id }
        const texto = JSON.stringify(cuerpo)
        const ts = Math.floor(Date.now() / 1000)
        return client
            .post('/api/v1/pruebas/nodo-firma-v2')
            .bearerToken(token)
            .header('X-Empresa-Id', String(empresa))
            .header('content-type', 'application/json')
            .header('X-Webhook-Id', id)
            .header('X-Webhook-Timestamp', String(ts))
            .header('X-Webhook-Signature', firmas(ts, texto))
            .json(cuerpo)
    }

    test('v2 válida pasa; v2 inválida con v1 válida es 401; sin v2 rige v1', async ({ client, assert }) => {
        const id1 = unico('nodo-v2')
        await estado(
            llamar(client, id1, (ts, t) => v2(ENTRADA_NODO, id1, ts, t)),
            200,
        )
        const id2 = unico('nodo-v2')
        const mala = await estado(
            llamar(
                client,
                id2,
                (ts, t) => `${firmar(ENTRADA_NODO, ts, t)},${v2(ENTRADA_NODO, 'cambiado', ts, t)}`,
            ),
            401,
        )
        assert.equal(mala.body().type, 'urn:argosisp:problema:firma_invalida')
        const id3 = unico('nodo-v1')
        await estado(
            llamar(client, id3, (ts, t) => firmar(ENTRADA_NODO, ts, t)),
            200,
        )
    })
})

test.group('seguridad · firma v2 · envío a Iris y capacidades de Argos', (group) => {
    group.each.setup(async () => {
        return async () => {
            fijarFetchEnviosIris()
            await db.from('integraciones.iris_envios').delete()
            await db.from('integraciones.iris_conector').delete()
        }
    })

    /** Registra un envío y lo entrega con un Iris falso; devuelve las cabeceras recibidas. */
    async function entregarUno(): Promise<{ cabeceras: Record<string, string>; cuerpo: string }> {
        const recibidos: Array<{ cabeceras: Record<string, string>; cuerpo: string }> = []
        fijarFetchEnviosIris((async (_url: unknown, init?: RequestInit) => {
            recibidos.push({
                cabeceras: init!.headers as Record<string, string>,
                cuerpo: String(init!.body),
            })
            return new Response(null, { status: 204 })
        }) as typeof fetch)
        const envioId = await insertarEnvio('integraciones.iris_envios', {
            outboxId: unico('prueba-v2'),
            evento: 'servicio.creado',
            empresaId: 1,
            payload: { servicio_id: 1, empresa_id: 1 },
        })
        const r = await entregarPendientesIris({ soloId: envioId! })
        if (r.enviados !== 1) throw new Error(`no se envió: ${JSON.stringify(r)}`)
        return recibidos[0]!
    }

    test('Iris sin firma_v2: solo v1, como siempre', async ({ assert }) => {
        await conectorIris0150('0.19.0', { firma_v2: false })
        assert.equal(await modoFirmaIris(), 'v1')
        const { cabeceras, cuerpo } = await entregarUno()
        const firma = cabeceras['x-webhook-signature']!
        assert.notInclude(firma, 'v2=')
        assert.equal(firma, firmar(SALIDA_IRIS, cabeceras['x-webhook-timestamp']!, cuerpo))
    })

    test('Iris con firma_v2: v1 y v2 juntas, las dos válidas; sin capacidades leídas, solo v1', async ({
        assert,
    }) => {
        await conectorIris0150('0.18.0', { firma_v2: true })
        assert.equal(await modoFirmaIris(), 'v1+v2')
        const { cabeceras, cuerpo } = await entregarUno()
        const [primera, segunda] = cabeceras['x-webhook-signature']!.split(',')
        const ts = cabeceras['x-webhook-timestamp']!
        const id = cabeceras['x-webhook-id']!
        assert.equal(primera, firmar(SALIDA_IRIS, ts, cuerpo))
        assert.equal(segunda, v2(SALIDA_IRIS, id, ts, cuerpo))
        assert.isTrue(
            verificarFirma({
                secreto: SALIDA_IRIS,
                cuerpo,
                timestamp: ts,
                firma: cabeceras['x-webhook-signature'],
                id,
            }).ok,
        )

        // marcas sin leer (o un contrato < 0.15.0): solo v1
        await conectorIris0150('0.19.0')
        assert.equal(await modoFirmaIris(), 'v1')
        await conectorIris0150('0.14.3', { firma_v2: true })
        assert.equal(await modoFirmaIris(), 'v1')
    })

    test('cabecerasFirmadas: v1 por defecto, v1+v2 y v2', ({ assert }) => {
        const ahora = new Date()
        const ts = String(Math.floor(ahora.getTime() / 1000))
        assert.equal(cabecerasFirmadas('s', 'id-1', 'c', ahora)['x-webhook-signature'], firmar('s', ts, 'c'))
        assert.equal(
            cabecerasFirmadas('s', 'id-1', 'c', ahora, 'v1+v2')['x-webhook-signature'],
            `${firmar('s', ts, 'c')},${v2('s', 'id-1', ts, 'c')}`,
        )
        assert.equal(
            cabecerasFirmadas('s', 'id-1', 'c', ahora, 'v2')['x-webhook-signature'],
            v2('s', 'id-1', ts, 'c'),
        )
    })

    test('Argos declara firma_v2 en sus capacidades hacia Iris', async ({ assert }) => {
        const capacidades = await capacidadesIris()
        assert.isTrue(capacidades.firma_v2)
    })
})

test.group('seguridad · firma v2 · etiqueta exacta', () => {
    const secreto = 'whsec_prueba-etiqueta'
    const cuerpo = '{"id":"wh-1"}'

    test('solo `v1`/`v2` en minúsculas y sin espacios: otra etiqueta se ignora', ({ assert }) => {
        const ts = String(Math.floor(Date.now() / 1000))
        const buena = v2(secreto, 'wh-1', ts, cuerpo)
        const hex = buena.slice('v2='.length)
        for (const firma of [`V2=${hex}`, `v2 =${hex}`, `v2= ${hex}`, `v2 = ${hex}`]) {
            assert.deepEqual(verificarFirma({ secreto, cuerpo, timestamp: ts, firma, id: 'wh-1' }), {
                ok: false,
                motivo: 'firma_invalida',
            })
        }
        // una `V2` mal escrita no cuenta como v2: con una v1 válida rige la v1
        const v1 = firmar(secreto, ts, cuerpo)
        assert.isTrue(
            verificarFirma({ secreto, cuerpo, timestamp: ts, firma: `${v1},V2=${hex}`, id: 'wh-1' }).ok,
        )
        assert.isTrue(verificarFirma({ secreto, cuerpo, timestamp: ts, firma: buena, id: 'wh-1' }).ok)
    })
})
