import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { crearClienteFila } from '#tests/core/fabricas'
import RegistrarPago from '#billing/actions/registrar_pago'
import EmitirNotaCredito from '#billing/actions/emitir_nota_credito'
import AbrirCaja from '#ledger/actions/abrir_caja'
import CrearCaja from '#ledger/actions/crear_caja'
import { facturaNoFiscal } from '#billing/recibos'
import { errorDe } from '#tests/contabilidad/ayudas_contabilidad'
import { datosNit, empresasFel, servicioFel } from '#tests/fiscal/ayudas_fel'

/**
 * H72 (B11): una factura cobrada solo en cajas sin factura salió de la SAT (su ingreso y su IVA por
 * certificar están en 4.3.01). Una nota de crédito sobre ella debitaría 4.1.xx y 2.1.11, que ya no
 * tiene: se rechaza con 409 `factura_no_fiscal`, también con `excedente_a_anticipos` (el canje de
 * lealtad), y el libro no se mueve.
 */

async function sumas(empresaId: number) {
    return (await db
        .from('ledger.movimientos as m')
        .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
        .where('a.empresa_id', empresaId)
        .select(
            db.raw('count(*)::int as movimientos'),
            db.raw('coalesce(sum(m.debe), 0)::text as debe'),
            db.raw('coalesce(sum(m.haber), 0)::text as haber'),
        )
        .firstOrFail()) as { movimientos: number; debe: string; haber: string }
}

test.group('H72 · nota de crédito sobre una factura fuera de la SAT', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('409 factura_no_fiscal con y sin excedente a anticipos; sin nota, sin asiento y Debe = Haber', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const caja = await new CrearCaja().execute(
            { nombre: unico('Caja sin factura'), empresa_id: e.B, fiscal: false },
            e.ctx,
        )
        await new AbrirCaja().execute({ caja_id: caja.id }, e.ctx)
        const s = await servicioFel(e, 'pagar', '112.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '112.00', caja_id: caja.id, empresa_id: e.B },
            e.ctx,
        )
        const marca = await facturaNoFiscal(db.connection(), f.id)
        assert.equal(marca?.motivo, 'caja_sin_factura')
        const antes = await sumas(e.B)
        assert.equal(antes.debe, antes.haber)

        const conExcedente = await errorDe(
            new EmitirNotaCredito().execute(
                { factura_id: f.id, monto: '10.00', motivo: 'canje', excedente_a_anticipos: true },
                e.ctx,
            ),
        )
        assert.deepEqual([conExcedente.status, conExcedente.codigo], [409, 'factura_no_fiscal'])
        const sinExcedente = await errorDe(
            new EmitirNotaCredito().execute({ factura_id: f.id, monto: '10.00', motivo: 'ajuste' }, e.ctx),
        )
        assert.deepEqual([sinExcedente.status, sinExcedente.codigo], [409, 'factura_no_fiscal'])

        const notas = await db.from('billing.notas_credito').where('factura_id', f.id).count('* as n')
        assert.equal(Number(notas[0].n), 0)
        assert.deepEqual(await sumas(e.B), antes)
        // el error queda auditado (DomainAction audita los errores siempre)
        const auditadas = await db
            .from('audit.acciones')
            .where({ accion: 'facturas.nota_credito', entidad_tipo: 'factura', entidad_id: f.id })
            .where('resultado', 'error')
            .count('* as n')
        assert.equal(Number(auditadas[0].n), 2)
    })
})
