import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { conectorIris } from '#tests/core/ayudas_iris_0100'
import { fijarCapacidadesIris } from '#tests/integraciones/ayudas_iris_0150'
import { fijarFetchPlantillasWhatsappIris, normalizarPlantillaIris } from '#notify/plantillas_whatsapp_iris'

/**
 * Contrato Iris 0.13.0 §6.7 (A52): Argos lee las plantillas de WhatsApp de Iris para el panel, sin
 * caché, y las combina con `capacidades.mensajeria` (C1, C8, C12). Errores visibles, nunca datos
 * inventados.
 */

const RUTA = '/api/v1/integraciones/iris/plantillas-whatsapp'

type Respuesta = { status: number; cuerpo: unknown } | Error

function irisFalso(respuestas: Respuesta[]) {
    const llamadas: Array<{ url: string; auth: string | null }> = []
    fijarFetchPlantillasWhatsappIris(async (url, init) => {
        llamadas.push({ url: String(url), auth: new Headers(init?.headers).get('authorization') })
        const r = respuestas.shift() ?? { status: 500, cuerpo: {} }
        if (r instanceof Error) throw r
        return new Response(JSON.stringify(r.cuerpo), {
            status: r.status,
            headers: { 'content-type': 'application/json' },
        })
    })
    return llamadas
}

const PLANTILLAS = [
    {
        nombre: 'argos_factura_vencida',
        idioma: 'es',
        categoria: 'utility',
        estado: 'APPROVED',
        codigos_aviso: ['factura_vencida', 'factura_por_vencer'],
        vista_previa: 'Hola, tu factura de {{monto}} {{moneda}} venció el {{vence_en}}.',
        ruta: '/administracion/plantillas-whatsapp/482?empresa=3',
        // lo que el contrato prohíbe: si llegara, no pasa
        waba_id: '1234567890',
        meta_id: 'meta-999',
        motivo_rechazo: 'texto completo',
    },
    {
        nombre: 'argos_pago_recibido',
        idioma: 'es',
        categoria: 'utility',
        estado: 'REJECTED',
        codigos_aviso: ['pago_recibido'],
        vista_previa: 'Recibimos {{monto}}',
    },
    {
        nombre: 'argos_corte_proximo',
        idioma: 'es',
        categoria: 'utility',
        estado: 'FLAGGED',
        codigos_aviso: ['corte_proximo'],
        vista_previa: null,
    },
    {
        // fuera de la lista cerrada (en minúsculas): no utilizable
        nombre: 'argos_reactivado',
        idioma: 'es',
        categoria: 'utility',
        estado: 'aprobada',
        codigos_aviso: ['servicio_reactivado'],
        vista_previa: 'Tu servicio está activo de nuevo',
    },
]

test.group('notify · plantillas de WhatsApp de Iris (§6.7, A52)', (group) => {
    group.each.setup(async () => {
        await soloEmpresaPrincipal()
    })
    group.each.teardown(async () => {
        fijarFetchPlantillasWhatsappIris()
        await db.from('integraciones.iris_envios').delete()
        await db.from('integraciones.iris_conector').delete()
    })

    test('normaliza con lista cerrada de campos y marca las aprobadas', ({ assert }) => {
        const p = normalizarPlantillaIris(PLANTILLAS[0])
        assert.deepEqual(p, {
            nombre: 'argos_factura_vencida',
            idioma: 'es',
            categoria: 'utility',
            estado: 'APPROVED',
            aprobada: true,
            codigos_aviso: ['factura_vencida', 'factura_por_vencer'],
            vista_previa: 'Hola, tu factura de {{monto}} {{moneda}} venció el {{vence_en}}.',
            ruta: '/administracion/plantillas-whatsapp/482?empresa=3',
        })
        const utilizable = (valor: string) =>
            normalizarPlantillaIris({ nombre: 'p', estado: valor, codigos_aviso: [] })!.aprobada
        // lista cerrada de Iris: solo APPROVED y FLAGGED son utilizables
        assert.isTrue(utilizable('APPROVED'))
        assert.isTrue(utilizable('FLAGGED'))
        for (const valor of ['PENDING', 'REJECTED', 'PAUSED', 'DISABLED', 'IN_APPEAL', 'LIMIT_EXCEEDED']) {
            assert.isFalse(utilizable(valor), valor)
        }
        // desconocido o en minúsculas: no utilizable
        for (const valor of ['aprobada', 'approved', 'flagged', 'ARCHIVED', 'Approved']) {
            assert.isFalse(utilizable(valor), valor)
        }
        assert.isNull(normalizarPlantillaIris({ estado: 'APPROVED' }))
        assert.isNull(normalizarPlantillaIris('x'))
    })

    test('plantillas aprobadas combinadas con capacidades (canales y entrega_auto)', async ({
        client,
        assert,
    }) => {
        await conectorIris('0.15.0')
        await fijarCapacidadesIris({
            mensajeria: [
                {
                    empresa_id: 1,
                    entrega_auto: true,
                    canales: [{ canal: 'whatsapp', codigos: ['factura_vencida', 'pago_recibido'] }],
                },
            ],
        })
        const llamadas = irisFalso([{ status: 200, cuerpo: { data: PLANTILLAS } }])
        const { token } = await usuarioConRoles(['soporte'])
        const r = await estado(client.get(RUTA).bearerToken(token), 200)
        assert.lengthOf(llamadas, 1)
        assert.equal(
            llamadas[0]!.url,
            'http://127.0.0.1:9/api/v1/integraciones/argosisp/plantillas-whatsapp?empresa_id=1',
        )
        assert.match(llamadas[0]!.auth!, /^Bearer iris_pat_/)

        const cuerpo = r.body()
        assert.equal(cuerpo.empresa_id, 1)
        assert.lengthOf(cuerpo.plantillas, 4)
        const texto = JSON.stringify(cuerpo)
        assert.notInclude(texto, 'waba')
        assert.notInclude(texto, 'meta-999')
        assert.notInclude(texto, 'motivo_rechazo')
        assert.deepEqual(cuerpo.mensajeria, {
            declarada: true,
            entrega_auto: true,
            canales: [{ canal: 'whatsapp', codigos: ['factura_vencida', 'pago_recibido'] }],
        })
        const aviso = (codigo: string) => cuerpo.avisos.find((a: any) => a.codigo === codigo)
        assert.deepEqual(aviso('factura_vencida'), {
            codigo: 'factura_vencida',
            plantilla_aprobada: true,
            plantillas: [{ nombre: 'argos_factura_vencida', idioma: 'es' }],
            canales: ['whatsapp'],
            entrega_auto: true,
        })
        // aprobada en Iris, pero sin declarar en el canal: no sale por entrega automática
        assert.deepEqual(aviso('factura_por_vencer'), {
            codigo: 'factura_por_vencer',
            plantilla_aprobada: true,
            plantillas: [{ nombre: 'argos_factura_vencida', idioma: 'es' }],
            canales: [],
            entrega_auto: false,
        })
        // plantilla rechazada: no cuenta como aprobada
        assert.containsSubset(aviso('pago_recibido'), { plantilla_aprobada: false, plantillas: [] })
        // FLAGGED sigue siendo utilizable
        assert.containsSubset(aviso('corte_proximo'), {
            plantilla_aprobada: true,
            plantillas: [{ nombre: 'argos_corte_proximo', idioma: 'es' }],
            canales: [],
        })
        // estado desconocido (`aprobada` en minúsculas): no cuenta
        assert.containsSubset(aviso('servicio_reactivado'), { plantilla_aprobada: false, plantillas: [] })

        // sin caché: otra petición vuelve a leer de Iris
        irisFalso([{ status: 200, cuerpo: { data: [] } }])
        const otra = await estado(client.get(RUTA).bearerToken(token), 200)
        assert.lengthOf(otra.body().plantillas, 0)
        assert.isFalse(otra.body().avisos.some((a: any) => a.plantilla_aprobada))
    })

    test('contrato 0.13.0 sin marcas de 0.15.0: plantillas sí, sin canales ni entrega_auto', async ({
        client,
        assert,
    }) => {
        await conectorIris('0.13.0')
        irisFalso([{ status: 200, cuerpo: { data: PLANTILLAS } }])
        const { token } = await usuarioConRoles(['lectura'])
        const r = await estado(client.get(RUTA).bearerToken(token), 200)
        assert.deepEqual(r.body().mensajeria, { declarada: false, entrega_auto: false, canales: [] })
        assert.isTrue(r.body().avisos.every((a: any) => a.canales.length === 0 && !a.entrega_auto))
    })

    test('conector apagado, sin URL ni token o con contrato anterior: 422 sin llamar a Iris', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const llamadas = irisFalso([])

        let r = await estado(client.get(RUTA).bearerToken(token), 422)
        assert.equal(r.body().type.split(':').at(-1), 'iris_apagado')

        await conectorIris('0.15.0')
        await db.from('integraciones.iris_conector').where('id', 1).update({ activo: false })
        r = await estado(client.get(RUTA).bearerToken(token), 422)
        assert.equal(r.body().type.split(':').at(-1), 'iris_apagado')

        await db
            .from('integraciones.iris_conector')
            .where('id', 1)
            .update({ url_base: null, token_cifrado: null })
        r = await estado(client.get(RUTA).bearerToken(token), 422)
        assert.equal(r.body().type.split(':').at(-1), 'iris_apagado')

        await conectorIris('0.12.1')
        r = await estado(client.get(RUTA).bearerToken(token), 422)
        assert.equal(r.body().type.split(':').at(-1), 'iris_contrato_anterior')
        assert.lengthOf(llamadas, 0)
    })

    test('403 empresa_no_permitida, timeout, 5xx y cuerpo inválido: error visible', async ({
        client,
        assert,
    }) => {
        await conectorIris('0.15.0')
        const { token } = await usuarioConRoles(['admin'])
        const tipo = (r: any) => r.body().type.split(':').at(-1)

        irisFalso([
            {
                status: 403,
                cuerpo: {
                    type: 'https://iris.example/problemas/empresa_no_permitida',
                    title: 'Empresa no permitida',
                    status: 403,
                },
            },
        ])
        let r = await estado(client.get(RUTA).bearerToken(token), 422)
        assert.equal(tipo(r), 'iris_empresa_no_permitida')

        const timeout = new Error('The operation was aborted due to timeout')
        timeout.name = 'TimeoutError'
        irisFalso([timeout])
        r = await estado(client.get(RUTA).bearerToken(token), 504)
        assert.equal(tipo(r), 'iris_sin_respuesta')

        irisFalso([{ status: 503, cuerpo: {} }])
        r = await estado(client.get(RUTA).bearerToken(token), 502)
        assert.equal(tipo(r), 'iris_error')
        assert.include(r.body().detail, '503')

        irisFalso([{ status: 403, cuerpo: { type: 'https://iris.example/problemas/permiso' } }])
        r = await estado(client.get(RUTA).bearerToken(token), 502)
        assert.equal(tipo(r), 'iris_error')

        irisFalso([{ status: 404, cuerpo: {} }])
        r = await estado(client.get(RUTA).bearerToken(token), 502)
        assert.include(r.body().detail, 'B32')

        irisFalso([{ status: 200, cuerpo: { plantillas: [] } }])
        r = await estado(client.get(RUTA).bearerToken(token), 502)
        assert.equal(tipo(r), 'iris_error')

        irisFalso([new TypeError('fetch failed')])
        r = await estado(client.get(RUTA).bearerToken(token), 502)
        assert.equal(tipo(r), 'iris_error')
    })

    test('ruta (0.16.1, A58): tal cual con el patrón; sin ruta (Iris < 0.16.1) o fuera del patrón, null', async ({
        client,
        assert,
    }) => {
        const ruta = (valor: unknown) =>
            normalizarPlantillaIris({ nombre: 'p', estado: 'APPROVED', codigos_aviso: [], ruta: valor })!.ruta
        // válidas: con y sin ?empresa= (instalación de Iris sin empresas)
        assert.equal(
            ruta('/administracion/plantillas-whatsapp/482?empresa=3'),
            '/administracion/plantillas-whatsapp/482?empresa=3',
        )
        assert.equal(ruta('/administracion/plantillas-whatsapp/1'), '/administracion/plantillas-whatsapp/1')
        assert.equal(
            ruta(`/administracion/plantillas-whatsapp/${'9'.repeat(18)}?empresa=${'9'.repeat(18)}`),
            `/administracion/plantillas-whatsapp/${'9'.repeat(18)}?empresa=${'9'.repeat(18)}`,
        )
        // ausente (Iris < 0.16.1) o de otro tipo
        assert.isNull(normalizarPlantillaIris({ nombre: 'p', estado: 'APPROVED', codigos_aviso: [] })!.ruta)
        for (const valor of [null, 482, {}, ['x']]) assert.isNull(ruta(valor), JSON.stringify(valor))
        // fuera del patrón exacto: no se arregla ni se recorta, pasa null
        for (const valor of [
            '',
            'administracion/plantillas-whatsapp/482',
            'https://iris.example/administracion/plantillas-whatsapp/482',
            '//iris.example/administracion/plantillas-whatsapp/482',
            '/administracion/plantillas-whatsapp/0',
            '/administracion/plantillas-whatsapp/012',
            '/administracion/plantillas-whatsapp/482/',
            '/administracion/plantillas-whatsapp/482?empresa=0',
            '/administracion/plantillas-whatsapp/482?empresa=3&x=1',
            '/administracion/plantillas-whatsapp/482#x',
            '/administracion/plantillas-whatsapp/../usuarios',
            '/administracion//plantillas-whatsapp/482',
            ' /administracion/plantillas-whatsapp/482',
            '/administracion/plantillas-whatsapp/482\n',
            `/administracion/plantillas-whatsapp/${'9'.repeat(19)}`,
            '/administracion/usuarios/482',
        ]) {
            assert.isNull(ruta(valor), valor)
        }

        // por la API: con ruta, sin ruta e inválida
        await conectorIris('0.16.1')
        irisFalso([
            {
                status: 200,
                cuerpo: {
                    data: [
                        { ...PLANTILLAS[0], ruta: '/administracion/plantillas-whatsapp/482?empresa=3' },
                        { ...PLANTILLAS[1], ruta: 'https://otro.example/x' },
                        { ...PLANTILLAS[2] },
                    ],
                },
            },
        ])
        const { token } = await usuarioConRoles(['soporte'])
        const r = await estado(client.get(RUTA).bearerToken(token), 200)
        const rutas = Object.fromEntries(r.body().plantillas.map((p: any) => [p.nombre, p.ruta]))
        assert.deepEqual(rutas, {
            argos_factura_vencida: '/administracion/plantillas-whatsapp/482?empresa=3',
            argos_pago_recibido: null,
            argos_corte_proximo: null,
        })
        // la clave existe siempre (string o null)
        assert.isTrue(r.body().plantillas.every((p: any) => 'ruta' in p))
    })

    test('permiso propio: cajero no lo tiene', async ({ client }) => {
        await conectorIris('0.15.0')
        irisFalso([{ status: 200, cuerpo: { data: [] } }])
        const { token } = await usuarioConRoles(['cajero'])
        await estado(client.get(RUTA).bearerToken(token), 403)
    })
})
