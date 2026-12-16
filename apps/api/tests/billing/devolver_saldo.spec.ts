import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import RegistrarPago from '#billing/actions/registrar_pago'
import AnularPago from '#billing/actions/anular_pago'
import DevolverSaldoFavor from '#billing/actions/devolver_saldo_favor'
import AnularDevolucionSaldo from '#billing/actions/anular_devolucion_saldo'
import { saldoAnticipos } from '#billing/cobros'
import { saldoCliente } from '#ledger/consultas'
import { CUENTAS } from '#ledger/plan_cuentas'
import { errorDe, lineas, servicioFacturado } from '#tests/contabilidad/ayudas_contabilidad'
import { prepararEmpresasGt, type EmpresasGt } from '#tests/ledger/ayudas_bancos'

const dosDecimales = (valor: { toFixed: (n: number) => string }) => valor.toFixed(2)

/**
 * B5 del plan de contabilidad (corrige E7): devolver el saldo a favor del cliente por transferencia o
 * cheque, y anular esa devolución. Debe = Haber y el auxiliar de anticipos en cada paso.
 */

/**
 * Debe = Haber en la empresa. No usa `afirmarLibro`: sus invariantes aún no conocen la devolución de
 * saldo (pedido al auditor en `integration/a3.md`).
 */
async function libroCuadra(assert: { equal: (a: unknown, b: unknown) => void }, empresaId: number) {
    const fila = await db
        .from('ledger.movimientos as m')
        .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
        .where('a.empresa_id', empresaId)
        .select(
            db.raw('coalesce(sum(m.debe), 0)::text as debe'),
            db.raw('coalesce(sum(m.haber), 0)::text as haber'),
        )
        .firstOrFail()
    assert.equal(fila.debe, fila.haber)
}

/** Cliente de B que pagó todo lo pendiente y Q100 de más (saldo a favor = 100). */
async function clienteConSaldoAFavor(e: EmpresasGt) {
    const s = await servicioFacturado(e.B, '2026-10-01', { instalacion: '2026-09-01' })
    const debe = await saldoCliente(s.clienteId, db.connection(), e.B)
    const pago = await new RegistrarPago().execute(
        { cliente_id: s.clienteId, metodo: 'caja', monto: debe.plus(100).toFixed(2), empresa_id: e.B },
        e.ctx,
    )
    const aFavor = await saldoAnticipos(db.connection(), s.clienteId, e.B)
    return { ...s, pagoId: pago.id, aFavor: aFavor.toFixed(2) }
}

test.group('B5 · devolver saldo a favor', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('devuelve por transferencia: Anticipos / Banco, fuentes del pago, y anular el pago espera a la devolución', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const banco = e.banco.get(e.B)!
        const c = await clienteConSaldoAFavor(e)
        assert.equal(c.aFavor, '100.00')

        const demasiado = await errorDe(
            new DevolverSaldoFavor().execute(
                {
                    cliente_id: c.clienteId,
                    empresa_id: e.B,
                    monto: '100.01',
                    metodo: 'transferencia',
                    cuenta_bancaria_id: banco.id,
                    referencia: 'TR-1',
                    motivo: 'pagó de más',
                },
                e.ctx,
            ),
        )
        assert.deepEqual([demasiado.status, demasiado.codigo], [422, 'devolucion_excede_saldo'])

        const devolucion = await new DevolverSaldoFavor().execute(
            {
                cliente_id: c.clienteId,
                empresa_id: e.B,
                monto: '60.00',
                metodo: 'transferencia',
                cuenta_bancaria_id: banco.id,
                referencia: 'TR-1',
                motivo: 'pagó de más',
            },
            e.ctx,
        )
        assert.containSubset(devolucion, { estado: 'vigente', monto: '60.00', metodo: 'transferencia' })
        assert.deepEqual(devolucion.fuentes, [{ tipo: 'pago', id: c.pagoId, monto: '60.00' }])
        assert.deepEqual(await lineas('devolucion_saldo', devolucion.id), [
            [CUENTAS.ANTICIPOS_CLIENTES, '60.00', '0.00'],
            [banco.codigo, '0.00', '60.00'],
        ])
        assert.equal(dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)), '40.00')
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'pago.saldo_devuelto')
            .whereRaw(`(payload->>'devolucion_id')::bigint = ?`, [devolucion.id])
            .firstOrFail()
        assert.containSubset(evento.payload, { monto: '60.00', pagos: [c.pagoId], cliente_id: c.clienteId })

        // la misma referencia en la misma cuenta y método: 409
        const repetida = await errorDe(
            new DevolverSaldoFavor().execute(
                {
                    cliente_id: c.clienteId,
                    empresa_id: e.B,
                    monto: '10.00',
                    metodo: 'transferencia',
                    cuenta_bancaria_id: banco.id,
                    referencia: 'TR-1',
                    motivo: 'otra',
                },
                e.ctx,
            ),
        )
        assert.deepEqual([repetida.status, repetida.codigo], [409, 'devolucion_duplicada'])

        // el pago no se anula mientras su excedente esté devuelto
        const anular = await errorDe(new AnularPago().execute({ pago_id: c.pagoId, motivo: 'prueba' }, e.ctx))
        assert.deepEqual([anular.status, anular.codigo], [409, 'con_devolucion'])
        await libroCuadra(assert, e.B)

        // se anula la devolución: el saldo vuelve y entonces el pago sí se anula
        const anulada = await new AnularDevolucionSaldo().execute(
            { devolucion_id: devolucion.id, motivo: 'el banco rechazó la transferencia' },
            e.ctx,
        )
        assert.equal(anulada.estado, 'anulada')
        assert.equal(dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)), '100.00')
        const otraVez = await errorDe(
            new AnularDevolucionSaldo().execute({ devolucion_id: devolucion.id, motivo: 'x' }, e.ctx),
        )
        assert.deepEqual([otraVez.status, otraVez.codigo], [409, 'devolucion_anulada'])
        // anulada, su referencia queda libre
        const deNuevo = await new DevolverSaldoFavor().execute(
            {
                cliente_id: c.clienteId,
                empresa_id: e.B,
                monto: '100.00',
                metodo: 'transferencia',
                cuenta_bancaria_id: banco.id,
                referencia: 'TR-1',
                motivo: 'segundo intento',
            },
            e.ctx,
        )
        assert.equal(dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)), '0.00')
        await new AnularDevolucionSaldo().execute({ devolucion_id: deNuevo.id, motivo: 'no salió' }, e.ctx)
        await new AnularPago().execute({ pago_id: c.pagoId, motivo: 'prueba' }, e.ctx)
        assert.equal(dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)), '0.00')
        await libroCuadra(assert, e.B)
    })

    test('sin saldo a favor no se devuelve nada; el saldo es por empresa', async ({ assert }) => {
        const e = await prepararEmpresasGt()
        const c = await clienteConSaldoAFavor(e)
        const otraEmpresa = await errorDe(
            new DevolverSaldoFavor().execute(
                {
                    cliente_id: c.clienteId,
                    empresa_id: e.C,
                    monto: '10.00',
                    metodo: 'cheque',
                    cuenta_bancaria_id: e.banco.get(e.C)!.id,
                    referencia: 'CH-1',
                    motivo: 'prueba',
                },
                e.ctx,
            ),
        )
        assert.deepEqual([otraEmpresa.status, otraEmpresa.codigo], [422, 'devolucion_excede_saldo'])
        // la cuenta bancaria de otra empresa no sirve
        const cuentaAjena = await errorDe(
            new DevolverSaldoFavor().execute(
                {
                    cliente_id: c.clienteId,
                    empresa_id: e.B,
                    monto: '10.00',
                    metodo: 'cheque',
                    cuenta_bancaria_id: e.banco.get(e.C)!.id,
                    referencia: 'CH-1',
                    motivo: 'prueba',
                },
                e.ctx,
            ),
        )
        assert.equal(cuentaAjena.status, 422)
    })

    test('POST /clientes/:id/devolver-saldo pide pagos.devolver_saldo; GET /devoluciones-saldo lista', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const c = await clienteConSaldoAFavor(e)
        const cuerpo = {
            empresa_id: e.B,
            monto: '25.00',
            metodo: 'cheque',
            cuenta_bancaria_id: e.banco.get(e.B)!.id,
            referencia: 'CH-9',
            motivo: 'cliente se dio de baja',
        }
        const { token: cajero } = await usuarioConRoles(['cajero'])
        await estado(
            client
                .post(`/api/v1/clientes/${c.clienteId}/devolver-saldo`)
                .header('X-Empresa-Id', String(e.B))
                .json(cuerpo)
                .bearerToken(cajero),
            403,
        )
        const { token, usuario } = await usuarioConRoles(['contabilidad'])
        const pedir = () =>
            client
                .post(`/api/v1/clientes/${c.clienteId}/devolver-saldo`)
                .header('X-Empresa-Id', String(e.B))
                .header('Idempotency-Key', `b5-dev-${c.clienteId}`)
                .json(cuerpo)
                .bearerToken(token)
        const primera = await estado(pedir(), 201)
        const segunda = await estado(pedir(), 201)
        assert.equal(segunda.body().id, primera.body().id)
        assert.equal(dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)), '75.00')
        const lista = await estado(
            client
                .get('/api/v1/devoluciones-saldo')
                .qs({ cliente_id: c.clienteId })
                .header('X-Empresa-Id', String(e.B))
                .bearerToken(token),
            200,
        )
        assert.deepEqual(
            lista.body().data.map((d: { id: number; estado: string }) => [d.id, d.estado]),
            [[primera.body().id, 'vigente']],
        )
        // pedidos de A4 (B5): quién registró por nombre y el código del cliente
        const filaCliente = await db
            .from('core.clientes')
            .where('id', c.clienteId)
            .select('codigo')
            .firstOrFail()
        const codigo = filaCliente.codigo as string
        assert.containSubset(lista.body().data[0], {
            registrado_por: usuario.id,
            registrado_por_nombre: usuario.nombre,
            cliente_codigo: codigo,
        })
        // el diario filtra por el origen de la devolución
        const diario = await estado(
            client
                .get('/api/v1/libro/diario')
                .qs({ origen_tipo: 'devolucion_saldo', origen_id: primera.body().id })
                .header('X-Empresa-Id', String(e.B))
                .bearerToken(token),
            200,
        )
        assert.deepEqual(
            diario.body().data.map((a: { id: number; origen_tipo: string }) => [a.id, a.origen_tipo]),
            [[primera.body().asiento_id, 'devolucion_saldo']],
        )
        await estado(
            client
                .post(`/api/v1/devoluciones-saldo/${primera.body().id}/anular`)
                .header('X-Empresa-Id', String(e.B))
                .json({ motivo: 'cheque anulado' })
                .bearerToken(token),
            200,
        )
        assert.equal(dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)), '100.00')
    })
})
