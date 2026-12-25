import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import env from '#start/env'
import { contextoPrueba, estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { contextoSistema } from '#shared/contexto'
import { facturasDe, servicioCortado } from '#tests/billing/ayudas_billing'
import { afirmarLibroCuadrado } from '#tests/ledger/ayudas_libro'
import { prepararEmpresasGt } from '#tests/ledger/ayudas_bancos'
import { errorDe, servicioFacturado } from '#tests/contabilidad/ayudas_contabilidad'
import { CABECERAS_SVIX, firmarSvix } from '#billing/pasarelas/recurrente'
import CrearCobroPasarela from '#billing/actions/crear_cobro_pasarela'
import ProcesarWebhookPasarela from '#billing/actions/procesar_webhook_pasarela'
import RegistrarPago from '#billing/actions/registrar_pago'
import EditarCaja from '#ledger/actions/editar_caja'
import { avisoPasarelaFalsaEnProduccion } from '#billing/arranque_pasarelas'
import { escaparXml } from '#fiscal/fel/xml_gt'

/**
 * Auditoría de seguridad 2026-12, área dinero (`docs/seguridad/auditoria-2026-12/dinero.md`).
 * Cada prueba falla sin su arreglo: DINERO-1 (cobrar en una caja ajena) y las mejoras M1 (moneda del
 * webhook), M2 (XML de la FEL), M3 (nosniff) y M4 (aviso de la pasarela falsa en producción).
 */

const SECRETO = `whsec_${Buffer.from('secreto-de-prueba-recurrente-32b!').toString('base64')}`

function webhook(cuerpo: Record<string, unknown>) {
    const texto = JSON.stringify(cuerpo)
    const id = `msg_${Math.random().toString(36).slice(2)}`
    const marca = Math.floor(Date.now() / 1000)
    return {
        cuerpo: texto,
        cabeceras: {
            [CABECERAS_SVIX.id]: id,
            [CABECERAS_SVIX.marca]: String(marca),
            [CABECERAS_SVIX.firma]: firmarSvix(SECRETO, id, marca, texto),
        },
    }
}

/** Recurrente como proveedor del entorno con `fetch` simulado; restaura todo al final. */
async function conRecurrente<T>(checkout: string, fn: () => Promise<T>) {
    const claves = [
        'PASARELA_PROVEEDOR',
        'RECURRENTE_SECRET_KEY',
        'RECURRENTE_WEBHOOK_SECRETO',
        'RECURRENTE_API_URL',
    ] as const
    const anterior = claves.map((c) => env.get(c))
    const fetchOriginal = globalThis.fetch
    try {
        env.set('PASARELA_PROVEEDOR', 'recurrente')
        env.set('RECURRENTE_SECRET_KEY', 'sk_test_simulada')
        env.set('RECURRENTE_WEBHOOK_SECRETO', SECRETO)
        env.set('RECURRENTE_API_URL', 'https://recurrente.simulado/api')
        globalThis.fetch = (async () =>
            new Response(
                JSON.stringify({ id: checkout, checkout_url: `https://app.recurrente.com/c/${checkout}` }),
                { status: 201, headers: { 'Content-Type': 'application/json' } },
            )) as typeof fetch
        return await fn()
    } finally {
        globalThis.fetch = fetchOriginal
        claves.forEach((c, i) => env.set(c, anterior[i] ?? ''))
    }
}

test.group('seguridad · dinero (auditoría 2026-12)', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('DINERO-1: un cajero fuera de la lista de usuarios de la caja no cobra en ella', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const cajaId = e.cajas.get(e.B)!
        const intruso = await usuarioConRoles(['cajero'])
        const permitido = await usuarioConRoles(['cajero'])
        const caja = await db.from('ledger.cajas').where('id', cajaId).select('version').firstOrFail()
        // la caja solo la usan su cajero (el admin de las ayudas) y `permitido`
        await new EditarCaja().execute(
            { caja_id: cajaId, version: Number(caja.version), usuarios: [e.usuarioId, permitido.usuario.id] },
            e.ctx,
        )
        const s = await servicioFacturado(e.B, '2026-10-01', { instalacion: '2026-09-01' })
        const cobro = { cliente_id: s.clienteId, metodo: 'caja' as const, monto: '50.00', empresa_id: e.B }

        const rechazo = await errorDe(
            new RegistrarPago().execute({ ...cobro, caja_id: cajaId }, contextoPrueba(intruso.usuario.id)),
        )
        assert.equal(rechazo.status, 422)
        assert.deepEqual(rechazo.reglas, ['caja'])
        const pagosIntruso = await db.from('billing.pagos').where('cliente_id', s.clienteId).count('* as n')
        assert.equal(Number(pagosIntruso[0]!.n), 0, 'el intruso no dejó ningún pago')

        // el de la lista sí cobra en ella
        const pago = await new RegistrarPago().execute(
            { ...cobro, caja_id: cajaId },
            contextoPrueba(permitido.usuario.id),
        )
        assert.equal(pago.caja_id, cajaId)
        await afirmarLibroCuadrado(assert)
    })

    test('M1: un webhook de pago auténtico en otra moneda no registra el pago aunque el número coincida', async ({
        assert,
    }) => {
        await conRecurrente('ch_moneda_usd', async () => {
            const datos = await servicioCortado()
            const cobro = await new CrearCobroPasarela().execute(
                { cliente_id: datos.clienteId },
                contextoSistema('portal'),
            )
            const centavos = Number(cobro.monto.replace('.', ''))
            const aviso = (moneda: string) =>
                webhook({
                    event_type: 'intent.succeeded',
                    id: 'in_prueba',
                    checkout: { id: 'ch_moneda_usd', status: 'paid' },
                    amount_in_cents: centavos,
                    currency: moneda,
                    details: { fee: 0 },
                })
            const procesar = (w: ReturnType<typeof webhook>) =>
                new ProcesarWebhookPasarela().execute(
                    { proveedor: 'recurrente', ...w },
                    contextoSistema('webhook'),
                )

            const usd = await procesar(aviso('usd'))
            assert.containSubset(usd, { ignorado: 'moneda_distinta', pago_id: null })
            const sinPago = await db.from('billing.pasarela_cobros').where('id', cobro.id).firstOrFail()
            assert.equal(sinPago.estado, 'pendiente')

            const gtq = await procesar(aviso('GTQ'))
            assert.isNumber(gtq.pago_id)
            assert.isUndefined(gtq.ignorado)
        })
        await afirmarLibroCuadrado(assert)
    })

    test('M2: el XML de la FEL quita los caracteres que XML 1.0 no admite y sigue escapando', ({
        assert,
    }) => {
        assert.equal(escaparXml('Juan\u0000 Pérez\u0008\u001F'), 'Juan Pérez')
        assert.equal(escaparXml('a\tb\nc\rd'), 'a\tb\nc\rd')
        assert.equal(escaparXml('<x a="1">&\'</x>'), '&lt;x a=&quot;1&quot;&gt;&amp;&apos;&lt;/x&gt;')
        assert.equal(escaparXml('roto \uD800 fin \uFFFF'), 'roto  fin ')
        assert.equal(escaparXml('emoji 😀 ok'), 'emoji 😀 ok')
    })

    test('M3: el PDF de la factura y los reportes exportados salen con X-Content-Type-Options: nosniff', async ({
        client,
        assert,
    }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [factura] = await facturasDe(servicioId)
        const { token } = await usuarioConRoles(['admin'])
        const pdf = await estado(client.get(`/api/v1/facturas/${factura!.id}/pdf`).bearerToken(token), 200)
        assert.equal(pdf.header('x-content-type-options'), 'nosniff')
        const csv = await estado(
            client
                .get('/api/v1/reportes/cartera-vencida')
                .qs({ cliente_id: clienteId, saldo: 'actual', formato: 'csv' })
                .bearerToken(token),
            200,
        )
        assert.equal(csv.header('x-content-type-options'), 'nosniff')
    })

    test('M4: aviso de arranque con la pasarela falsa en producción', ({ assert }) => {
        const claves = ['NODE_ENV', 'PASARELA_PROVEEDOR', 'PASARELA_FALSA_SECRETO'] as const
        const anterior = claves.map((c) => env.get(c))
        try {
            env.set('NODE_ENV', 'production')
            env.set('PASARELA_PROVEEDOR', 'falsa')
            env.set('PASARELA_FALSA_SECRETO', '')
            assert.match(avisoPasarelaFalsaEnProduccion() ?? '', /secreto público/)
            env.set('PASARELA_FALSA_SECRETO', 'otro-secreto-de-ejemplo')
            assert.match(avisoPasarelaFalsaEnProduccion() ?? '', /solo laboratorio/)
            env.set('PASARELA_PROVEEDOR', 'recurrente')
            assert.isNull(avisoPasarelaFalsaEnProduccion())
        } finally {
            claves.forEach((c, i) => env.set(c, (anterior[i] as string | undefined) ?? ''))
        }
    })
})
