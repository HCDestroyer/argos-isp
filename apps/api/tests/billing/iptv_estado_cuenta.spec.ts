import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, unico } from '#tests/ayudas'
import { afirmarLibroCuadrado } from '#tests/ledger/ayudas_libro'
import { escenario, generar, servicioCortado } from '#tests/billing/ayudas_billing'
import { crearPlanFila, crearServicioFila } from '#tests/core/fabricas'
import { conectorListoEn } from '#tests/integraciones/nodo_simulado'
import { firmar } from '#integraciones/horus/firma'
import { redis, prefijoColas } from '#shared/redis'
import { pagoEnLineaDeEmpresa } from '#billing/pasarelas/cuentas'
import { urlPagoPortal } from '#billing/estado_cuenta_nodo'
import GenerarTokenNodo from '#core/actions/generar_token_nodo'
import VencerFacturas from '#billing/actions/vencer_facturas'
import RegistrarPago from '#billing/actions/registrar_pago'

/**
 * `GET /iptv/abonados/:servicio_id/estado-cuenta` (`contratos/nodo-iptv.md` §4.2, 0.4.3; N-A4, A3):
 * firmada v1 como Nodo, saldo del auxiliar CxC como texto (nunca negativo), facturas vencidas del
 * servicio, errores definitivos de §4.2 y el límite por servicio con 429 + Retry-After.
 */

const ENTRADA = 'whsec_secreto-de-argos-para-nodo'
const EMPRESA = 1
const PORTAL = 'https://portal.ejemplo.test/'

function comoNodo(client: any, ruta: string, token: string, empresa = EMPRESA) {
    const ts = Math.floor(Date.now() / 1000)
    return client
        .get(`/api/v1${ruta}`)
        .bearerToken(token)
        .header('X-Empresa-Id', String(empresa))
        .header('X-Webhook-Id', unico('nodo'))
        .header('X-Webhook-Timestamp', String(ts))
        .header('X-Webhook-Signature', firmar(ENTRADA, ts, ''))
}

const ruta = (servicioId: number | string, consulta = '') =>
    `/iptv/abonados/${servicioId}/estado-cuenta${consulta}`

async function planIptv(): Promise<number> {
    return crearPlanFila({
        precio: '150.00',
        bajada_limitada_kbps: 1000,
        subida_limitada_kbps: 1000,
        tipo_servicio: 'iptv',
        componentes: ['iptv'],
    })
}

/** Columnas del servicio con IPTV (deben coincidir con el plan). */
const iptv = (planId: number) => ({ plan_id: planId, tipo_servicio: 'iptv' })

async function limpiarLimites() {
    const claves = await redis().keys(`${prefijoColas()}:limite:iptv_estado_cuenta:*`)
    if (claves.length > 0) await redis().del(...claves)
}

async function codigoCliente(clienteId: number): Promise<string> {
    const fila = await db.from('core.clientes').where('id', clienteId).select('codigo').firstOrFail()
    return String(fila.codigo)
}

test.group('billing · estado de cuenta para la TV (Nodo §4.2)', (group) => {
    let token = ''
    let telefonoAntes: string | null = null
    let enlaceEsperado: string | null = null

    group.setup(async () => {
        process.env.NODO_PERMITIR_HTTP = 'true'
        process.env.NODO_SIN_COLA = 'true'
        process.env.PORTAL_URL_PUBLICA = PORTAL
        await conectorListoEn(EMPRESA, 'http://127.0.0.1:9')
        const generado = await new GenerarTokenNodo().execute({}, contextoPrueba())
        token = generado.token
        const empresa = await db.from('core.empresas').where('id', EMPRESA).select('telefono').firstOrFail()
        telefonoAntes = empresa.telefono ?? null
        await db.from('core.empresas').where('id', EMPRESA).update({ telefono: '+502 2222-3333' })
        enlaceEsperado = (await pagoEnLineaDeEmpresa(EMPRESA)) ? 'https://portal.ejemplo.test/cuenta' : null
        return async () => {
            await db.from('core.empresas').where('id', EMPRESA).update({ telefono: telefonoAntes })
            await db.from('integraciones.nodo_conectores').where('empresa_id', EMPRESA).delete()
            await limpiarLimites()
            delete process.env.NODO_PERMITIR_HTTP
            delete process.env.NODO_SIN_COLA
            delete process.env.PORTAL_URL_PUBLICA
            delete process.env.IPTV_ESTADO_CUENTA_LIMITE_SERVICIO
        }
    })
    group.each.setup(() => limpiarLimites())

    test('enlace de pago: solo https:// del portal', ({ assert }) => {
        assert.equal(
            urlPagoPortal({ PORTAL_URL_PUBLICA: 'https://p.test/base/' }),
            'https://p.test/base/cuenta',
        )
        assert.isNull(urlPagoPortal({ PORTAL_URL_PUBLICA: 'http://p.test' }))
        assert.isNull(urlPagoPortal({}))
    })

    test('con deuda y cortado: saldo del auxiliar, facturas vencidas y montos como texto', async ({
        client,
        assert,
    }) => {
        const planId = await planIptv()
        const e = await servicioCortado({ servicio: iptv(planId) })
        const r = await estado(comoNodo(client, ruta(e.servicioId), token), 200)
        const cuerpo = r.body()
        assert.containsSubset(cuerpo, {
            servicio_id: e.servicioId,
            estado: 'corte',
            aviso_mora: false,
            saldo: '300.00',
            moneda: 'GTQ',
            referencia_pago: await codigoCliente(e.clienteId),
            enlace_pago: enlaceEsperado,
            telefono_soporte: '+502 2222-3333',
        })
        assert.lengthOf(cuerpo.facturas_vencidas, 2)
        for (const f of cuerpo.facturas_vencidas) {
            assert.isString(f.numero)
            assert.typeOf(f.total, 'string')
            assert.equal(f.total, '150.00')
            assert.match(f.vencimiento, /^\d{4}-\d{2}-\d{2}$/)
        }
        assert.isTrue(cuerpo.facturas_vencidas[0].vencimiento <= cuerpo.facturas_vencidas[1].vencimiento)
        assert.typeOf(cuerpo.saldo, 'string')
        assert.match(cuerpo.generado_en, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/)
        assert.notProperty(cuerpo, 'facturas')
        await afirmarLibroCuadrado(assert)
        // una lectura no audita ni emite eventos
        const contar = async () => {
            const [acciones] = await db.from('audit.acciones').max('id as n')
            const [outbox] = await db.from('audit.outbox').max('id as n')
            return [acciones!.n, outbox!.n]
        }
        const antes = await contar()
        await estado(comoNodo(client, ruta(e.servicioId), token), 200)
        assert.deepEqual(await contar(), antes)
    })

    test('activo con una vencida y sin promesa: aviso_mora', async ({ client, assert }) => {
        const planId = await planIptv()
        const e = await escenario({
            plantilla: { hora_corte: '00:00', facturas_para_limitar: 5, facturas_para_cortar: 6 },
            servicio: iptv(planId),
        })
        await generar(e.servicioId, '2026-09-01')
        await new VencerFacturas().execute(
            { servicio_id: e.servicioId, hasta: '2026-10-07' },
            contextoPrueba(),
        )
        const r = await estado(comoNodo(client, ruta(e.servicioId), token), 200)
        assert.containsSubset(r.body(), { estado: 'activo', aviso_mora: true, saldo: '150.00' })
        assert.lengthOf(r.body().facturas_vencidas, 1)
    })

    test('sin deuda: saldo "0.00" y sin facturas', async ({ client, assert }) => {
        const planId = await planIptv()
        const e = await escenario({ servicio: iptv(planId) })
        const r = await estado(comoNodo(client, ruta(e.servicioId), token), 200)
        assert.containsSubset(r.body(), {
            servicio_id: e.servicioId,
            estado: 'activo',
            aviso_mora: false,
            saldo: '0.00',
            facturas_vencidas: [],
        })
    })

    test('cliente con saldo a favor: saldo "0.00", nunca negativo', async ({ client, assert }) => {
        const planId = await planIptv()
        const e = await escenario({ servicio: iptv(planId) })
        await generar(e.servicioId, '2026-09-01')
        await new RegistrarPago().execute(
            { cliente_id: e.clienteId, metodo: 'caja', monto: '200.00' },
            contextoPrueba(),
        )
        const r = await estado(comoNodo(client, ruta(e.servicioId), token), 200)
        assert.equal(r.body().saldo, '0.00')
        assert.deepEqual(r.body().facturas_vencidas, [])
        await afirmarLibroCuadrado(assert)
    })

    test('errores de §4.2: desconocido, sin IPTV, no coincide y retirado', async ({ client, assert }) => {
        const desconocido = await estado(comoNodo(client, ruta(999999999), token), 404)
        assert.equal(desconocido.body().code, 'servicio_desconocido')

        const internet = await escenario()
        const sin = await estado(comoNodo(client, ruta(internet.servicioId), token), 422)
        assert.equal(sin.body().code, 'servicio_sin_iptv')

        const planId = await planIptv()
        const e = await escenario({ servicio: iptv(planId) })
        const otro = await estado(
            comoNodo(client, ruta(e.servicioId, `?cliente_id=${e.clienteId + 1}`), token),
            422,
        )
        assert.equal(otro.body().code, 'servicio_no_coincide')
        await estado(
            comoNodo(client, ruta(e.servicioId, `?cliente_id=${e.clienteId}&empresa_id=1`), token),
            200,
        )

        const retiradoId = await crearServicioFila({
            cliente_id: e.clienteId,
            ...iptv(planId),
            plantilla_facturacion_id: e.plantillaId,
            estado: 'retirado',
        })
        const retirado = await estado(comoNodo(client, ruta(retiradoId), token), 410)
        assert.equal(retirado.body().code, 'servicio_retirado')

        // sin firma: 401
        await estado(
            client
                .get(`/api/v1${ruta(e.servicioId)}`)
                .bearerToken(token)
                .header('X-Empresa-Id', String(EMPRESA)),
            401,
        )
    })

    test('límite por servicio: 429 con Retry-After; otro servicio sigue respondiendo', async ({
        client,
        assert,
    }) => {
        process.env.IPTV_ESTADO_CUENTA_LIMITE_SERVICIO = '3'
        try {
            const planId = await planIptv()
            const a = await escenario({ servicio: iptv(planId) })
            const b = await escenario({ servicio: iptv(planId) })
            for (let i = 0; i < 3; i++) await estado(comoNodo(client, ruta(a.servicioId), token), 200)
            const pasado = await estado(comoNodo(client, ruta(a.servicioId), token), 429)
            assert.equal(pasado.body().code, 'demasiadas_consultas')
            const espera = Number(pasado.header('retry-after'))
            assert.isAtLeast(espera, 1)
            assert.isAtMost(espera, 60)
            await estado(comoNodo(client, ruta(b.servicioId), token), 200)
        } finally {
            delete process.env.IPTV_ESTADO_CUENTA_LIMITE_SERVICIO
        }
    })
})
