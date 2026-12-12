import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, usuarioConRoles } from '#tests/ayudas'
import ImportarFacturaPendiente from '#billing/actions/importar_factura_pendiente'
import RegistrarPagoHistorico from '#billing/actions/registrar_pago_historico'
import RegistrarPago from '#billing/actions/registrar_pago'
import AnularFactura from '#billing/actions/anular_factura'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'
import { carteraVencida } from '#billing/reportes/reportes'
import { CUENTAS } from '#ledger/plan_cuentas'
import { escenario, unicoBd } from '#tests/billing/ayudas_billing'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'

/**
 * B6 (plan de contabilidad §7, corrige E5): cartera vencida a una fecha pasada = lo que se debía a
 * esa fecha, desde el auxiliar CxC del libro, aunque después se haya pagado o anulado.
 */

async function saldoCxcAl(clienteId: number, corte: string): Promise<string> {
    const fila = await db
        .from('ledger.movimientos as m')
        .join('ledger.cuentas as c', 'c.id', 'm.cuenta_id')
        .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
        .where('c.codigo', CUENTAS.CXC_CLIENTES)
        .where('m.cliente_id', clienteId)
        .where('a.fecha', '<=', corte)
        .select(db.raw('coalesce(sum(m.debe - m.haber), 0)::text as saldo'))
        .firstOrFail()
    return Number(fila.saldo).toFixed(2)
}

/** Tres facturas importadas con su fecha (jun, jul, ago 2026), un pago histórico el 20 de julio. */
async function clienteConHistoria() {
    const { servicioId, clienteId } = await escenario({ fecha_instalacion: '2026-01-01' })
    const ctx = contextoPrueba()
    const facturas: number[] = []
    for (const [periodo, vence] of [
        ['2026-06-01', '2026-06-10'],
        ['2026-07-01', '2026-07-10'],
        ['2026-08-01', '2026-08-10'],
    ] as const) {
        const r = await new ImportarFacturaPendiente().execute(
            {
                clave_externa: await unicoBd('b6-fact'),
                servicio_id: servicioId,
                periodo,
                emitida_en: periodo,
                vence_en: vence,
                total: '150.00',
                hoy: '2026-10-16',
            },
            ctx,
        )
        facturas.push(r.factura_id!)
    }
    await new RegistrarPagoHistorico().execute(
        {
            historico: true,
            id_externo: await unicoBd('b6-pago'),
            cliente_id: clienteId,
            metodo: 'deposito',
            monto: '150.00',
            fecha: '2026-07-20',
            facturas: [facturas[0]!],
        },
        ctx,
    )
    return { servicioId, clienteId, facturas, ctx }
}

/** facturas · por vencer · 0-30 · 31-60 · 61-90 · +90 · total · sin factura */
const tramos = (fila: Record<string, unknown>) =>
    [
        fila.facturas,
        fila.por_vencer,
        fila.dias_0_30,
        fila.dias_31_60,
        fila.dias_61_90,
        fila.dias_mas_90,
        fila.total,
        fila.sin_factura,
    ].join(' ')

test.group('billing · B6 · cartera a una fecha desde el auxiliar', () => {
    test('al corte pasado da lo que se debía, aunque hoy esté pagado, y cuadra con el auxiliar a esa fecha', async ({
        assert,
    }) => {
        const { clienteId, ctx } = await clienteConHistoria()
        // hoy paga todo lo que quedaba: la cartera de hoy es 0
        await new RegistrarPago().execute({ cliente_id: clienteId, metodo: 'caja', monto: '300.00' }, ctx)
        const hoy = await carteraVencida({ cliente_id: clienteId })
        assert.equal(hoy.totales.total, '0.00')
        assert.equal(hoy.filtros.fuente, 'facturas')

        // 15 ago: junio pagado el 20 jul; julio (36 días) y agosto (5 días) pendientes
        const agosto = await carteraVencida({ cliente_id: clienteId, corte: '2026-08-15' })
        assert.equal(agosto.filtros.fuente, 'libro')
        assert.deepEqual(tramos(agosto.filas[0]!), '2 0.00 150.00 150.00 0.00 0.00 300.00 0.00')
        assert.equal(agosto.totales.total, await saldoCxcAl(clienteId, '2026-08-15'))

        // 15 jul: el pago de junio aún no llegaba; junio con 35 días, julio con 5
        const julio = await carteraVencida({ cliente_id: clienteId, corte: '2026-07-15' })
        assert.deepEqual(tramos(julio.filas[0]!), '2 0.00 150.00 150.00 0.00 0.00 300.00 0.00')
        assert.equal(julio.totales.total, await saldoCxcAl(clienteId, '2026-07-15'))

        // 5 jun: junio emitida y por vencer; las demás aún no existían
        const junio = await carteraVencida({ cliente_id: clienteId, corte: '2026-06-05' })
        assert.deepEqual(tramos(junio.filas[0]!), '1 150.00 0.00 0.00 0.00 0.00 150.00 0.00')

        // antes de la primera factura: sin cartera
        const mayo = await carteraVencida({ cliente_id: clienteId, corte: '2026-05-31' })
        assert.lengthOf(mayo.filas, 0)
        await afirmarLibro(assert)
    })

    test('una factura anulada después del corte sigue en la cartera de esa fecha', async ({ assert }) => {
        const { clienteId, facturas, ctx } = await clienteConHistoria()
        await new AnularFactura().execute({ factura_id: facturas[2]!, motivo: 'prueba B6' }, ctx)
        const agosto = await carteraVencida({ cliente_id: clienteId, corte: '2026-08-15' })
        assert.equal(agosto.totales.total, '300.00')
        assert.equal(agosto.totales.facturas, 2)
        assert.equal(agosto.totales.total, await saldoCxcAl(clienteId, '2026-08-15'))
        // hoy solo queda julio
        const hoy = await carteraVencida({ cliente_id: clienteId })
        assert.equal(hoy.totales.total, '150.00')
        await afirmarLibro(assert)
    })

    test('el saldo que ninguna factura explica va a «Sin factura», sin antigüedad', async ({ assert }) => {
        const { clienteId, ctx } = await clienteConHistoria()
        await new RegistrarAsiento().execute(
            {
                fecha: '2026-05-20',
                descripcion: 'B6: saldo anterior sin documento',
                origen_tipo: 'ajuste',
                movimientos: [
                    { cuenta: CUENTAS.CXC_CLIENTES, debe: '40.00', cliente_id: clienteId },
                    { cuenta: CUENTAS.OTROS_INGRESOS, haber: '40.00' },
                ],
            },
            ctx,
        )
        // antes de la primera factura, los Q 40 no tienen documento
        const mayo = await carteraVencida({ cliente_id: clienteId, corte: '2026-05-25' })
        assert.deepEqual(tramos(mayo.filas[0]!), '0 0.00 0.00 0.00 0.00 0.00 40.00 40.00')
        // 5 jun: junio (150) + los 40 sin documento
        const junio = await carteraVencida({ cliente_id: clienteId, corte: '2026-06-05' })
        assert.deepEqual(tramos(junio.filas[0]!), '1 150.00 0.00 0.00 0.00 0.00 190.00 40.00')
        // 15 ago: el pago de julio se aplica a lo más antiguo (los 40 y parte de junio): quedan
        // 40 de junio, julio y agosto; cuadra con el auxiliar
        const agosto = await carteraVencida({ cliente_id: clienteId, corte: '2026-08-15' })
        assert.deepEqual(tramos(agosto.filas[0]!), '3 0.00 150.00 150.00 40.00 0.00 340.00 0.00')
        assert.equal(agosto.totales.total, await saldoCxcAl(clienteId, '2026-08-15'))
        // sin afirmarLibro: el ajuste sin documento rompe a propósito «CxC = facturas pendientes»
    })

    test('GET /reportes/cartera-vencida con corte pasado responde desde el libro', async ({
        client,
        assert,
    }) => {
        const { clienteId } = await clienteConHistoria()
        const { token } = await usuarioConRoles(['contabilidad'])
        const respuesta = await estado(
            client
                .get('/api/v1/reportes/cartera-vencida')
                .qs({ cliente_id: clienteId, corte: '2026-08-15' })
                .bearerToken(token),
            200,
        )
        const cuerpo = respuesta.body()
        assert.equal(cuerpo.filtros.fuente, 'libro')
        assert.equal(cuerpo.totales.total, '300.00')
        assert.equal(cuerpo.filas[0].sin_factura, '0.00')
    })
})
