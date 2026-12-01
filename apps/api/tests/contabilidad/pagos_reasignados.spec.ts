import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, soloEmpresaPrincipal } from '#tests/ayudas'
import { afirmarLibroCuadrado } from '#tests/ledger/ayudas_libro'
import { estadoServicio, facturasDe, servicioCortado } from '#tests/billing/ayudas_billing'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import RegistrarPago from '#billing/actions/registrar_pago'
import AnularFactura from '#billing/actions/anular_factura'
import AnularPago from '#billing/actions/anular_pago'
import DesaplicarPago from '#billing/actions/desaplicar_pago'
import ReasignarPago from '#billing/actions/reasignar_pago'

/**
 * Auditor contable · pagos reasignados (A3, 30 nov 2026). La salida de un pago de una factura es una
 * fila negativa en `billing.pagos_aplicaciones` (`reasignacion_id`); el invariante
 * `5.factura_anulada_con_saldo_vivo` mira el NETO por factura, así que una factura anulada cuyo pago
 * salió no se da por viva, y una que conserva dinero neto sí se detecta.
 */

async function pagar(clienteId: number, monto: string) {
    return new RegistrarPago().execute({ cliente_id: clienteId, metodo: 'caja', monto }, contextoPrueba())
}

async function neto(facturaId: number): Promise<string> {
    const f = await db
        .from('billing.pagos_aplicaciones')
        .where('factura_id', facturaId)
        .sum('monto as n')
        .first()
    return Number(f?.n ?? 0).toFixed(2)
}

async function verificar(assert: Parameters<typeof afirmarLibro>[0], clienteId: number) {
    await afirmarLibroCuadrado(assert as never)
    await afirmarLibro(assert, 1, { clientes: [clienteId] })
}

test.group('Auditor contable · anular factura pagada y reasignar pagos (5)', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('saldo_a_favor: la fila negativa deja neto 0 y el libro cuadra, también al anular el pago', async ({
        assert,
    }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre] = await facturasDe(servicioId)
        const pago = await pagar(clienteId, '300.00')
        await verificar(assert, clienteId)
        await new AnularFactura().execute(
            { factura_id: septiembre!.id, motivo: 'duplicada', pagos: { modo: 'saldo_a_favor' } },
            contextoPrueba(),
        )
        const negativas = await db
            .from('billing.pagos_aplicaciones')
            .where('factura_id', septiembre!.id)
            .where('monto', '<', 0)
        assert.isAbove(negativas.length, 0)
        assert.equal(await neto(septiembre!.id), '0.00')
        await verificar(assert, clienteId)
        await new AnularPago().execute({ pago_id: pago.id, motivo: 'devolución' }, contextoPrueba())
        await verificar(assert, clienteId)
    })

    test('otra_factura: el pago pasa al destino y el libro cuadra', async ({ assert }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre, octubre] = await facturasDe(servicioId)
        await pagar(clienteId, '200.00')
        await new AnularFactura().execute(
            {
                factura_id: septiembre!.id,
                motivo: 'periodo equivocado',
                pagos: { modo: 'otra_factura', factura_destino_id: octubre!.id },
            },
            contextoPrueba(),
        )
        assert.equal(await neto(septiembre!.id), '0.00')
        await verificar(assert, clienteId)
    })

    test('anular_pago: la factura anulada no conserva aplicaciones vivas', async ({ assert }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre] = await facturasDe(servicioId)
        await pagar(clienteId, '300.00')
        await new AnularFactura().execute(
            { factura_id: septiembre!.id, motivo: 'cobro duplicado', pagos: { modo: 'anular_pago' } },
            contextoPrueba(),
        )
        assert.equal(await estadoServicio(servicioId), 'limitado')
        await verificar(assert, clienteId)
    })

    test('reasignar y desaplicar entre facturas: el libro cuadra tras cada paso', async ({ assert }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre, octubre] = await facturasDe(servicioId)
        const pago = await pagar(clienteId, '150.00')
        await verificar(assert, clienteId)
        await new ReasignarPago().execute(
            {
                pago_id: pago.id,
                factura_id: septiembre!.id,
                factura_destino_id: octubre!.id,
                monto: '60.00',
                motivo: 'se aplicó mal',
            },
            contextoPrueba(),
        )
        assert.equal(await neto(septiembre!.id), '90.00')
        await verificar(assert, clienteId)
        await new DesaplicarPago().execute(
            { pago_id: pago.id, factura_id: octubre!.id, motivo: 'a la más vieja' },
            contextoPrueba(),
        )
        assert.equal(await neto(octubre!.id), '0.00')
        await verificar(assert, clienteId)
    })

    test('el invariante sigue detectando una factura anulada con dinero neto aplicado', async ({
        assert,
    }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre] = await facturasDe(servicioId)
        await pagar(clienteId, '150.00')
        // se fuerza el estado por SQL (fuera de las acciones) para comprobar que el auditor la ve
        const antes = await db.from('billing.facturas').where('id', septiembre!.id).firstOrFail()
        await db.rawQuery(`ALTER TABLE billing.facturas DISABLE TRIGGER USER`)
        try {
            await db
                .from('billing.facturas')
                .where('id', septiembre!.id)
                .update({ estado: 'anulada', pagado: '0.00', anulada_en: new Date() })
            const { verificarLibro } = await import('#tests/contabilidad/verificar_libro')
            const v = await verificarLibro(1, { clientes: [clienteId] })
            assert.isTrue(v.some((x) => x.invariante.startsWith('5.factura_anulada_con_saldo_vivo')))
        } finally {
            await db
                .from('billing.facturas')
                .where('id', septiembre!.id)
                .update({ estado: antes.estado, pagado: antes.pagado, anulada_en: null })
            await db.rawQuery(`ALTER TABLE billing.facturas ENABLE TRIGGER USER`)
        }
    })

    /*
     * Negativas de las invariantes de reasignación: se fuerzan por SQL con los triggers de usuario
     * apagados (las tablas son solo inserción) y se restauran al final.
     */
    async function conTriggersApagados(trabajo: () => Promise<void>) {
        await db.rawQuery(`ALTER TABLE billing.pagos_aplicaciones DISABLE TRIGGER USER`)
        await db.rawQuery(`ALTER TABLE billing.pagos_reasignaciones DISABLE TRIGGER USER`)
        try {
            await trabajo()
        } finally {
            await db.rawQuery(`ALTER TABLE billing.pagos_reasignaciones ENABLE TRIGGER USER`)
            await db.rawQuery(`ALTER TABLE billing.pagos_aplicaciones ENABLE TRIGGER USER`)
        }
    }

    async function violaciones(clienteId: number, prefijo: string) {
        const { verificarLibro } = await import('#tests/contabilidad/verificar_libro')
        const v = await verificarLibro(1, { clientes: [clienteId] })
        return v.filter((x) => x.invariante.startsWith(prefijo))
    }

    test('5.reasignacion_filas_no_cuadran detecta una fila de reasignación alterada', async ({ assert }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre] = await facturasDe(servicioId)
        const pago = await pagar(clienteId, '300.00')
        await new AnularFactura().execute(
            { factura_id: septiembre!.id, motivo: 'duplicada', pagos: { modo: 'saldo_a_favor' } },
            contextoPrueba(),
        )
        assert.lengthOf(await violaciones(clienteId, '5.reasignacion_filas_no_cuadran'), 0)
        const fila = await db
            .from('billing.pagos_aplicaciones')
            .where('pago_id', pago.id)
            .where('monto', '<', 0)
            .firstOrFail()
        await conTriggersApagados(async () => {
            try {
                await db.from('billing.pagos_aplicaciones').where('id', fila.id).update({ monto: '-1.00' })
                assert.lengthOf(await violaciones(clienteId, '5.reasignacion_filas_no_cuadran'), 1)
            } finally {
                await db.from('billing.pagos_aplicaciones').where('id', fila.id).update({ monto: fila.monto })
            }
        })
        assert.lengthOf(await violaciones(clienteId, '5.reasignacion_filas_no_cuadran'), 0)
        await verificar(assert, clienteId)
    })

    test('5.reasignacion_sin_asientos detecta una reasignación sin sus asientos pago', async ({ assert }) => {
        const { servicioId, clienteId } = await servicioCortado()
        const [septiembre] = await facturasDe(servicioId)
        const pago = await pagar(clienteId, '150.00')
        assert.lengthOf(await violaciones(clienteId, '5.reasignacion_sin_asientos'), 0)
        // reasignación con sus filas cuadradas pero sin asientos del libro
        let reasignacionId = 0
        await conTriggersApagados(async () => {
            let filaId = 0
            try {
                const [r] = await db
                    .table('billing.pagos_reasignaciones')
                    .insert({
                        empresa_id: pago.empresa_id,
                        pago_id: pago.id,
                        cliente_id: clienteId,
                        factura_origen_id: septiembre!.id,
                        destino: 'saldo_a_favor',
                        monto: '10.00',
                        motivo: 'forzada por la prueba',
                        origen: 'manual',
                    })
                    .returning('id')
                reasignacionId = Number(r.id ?? r)
                const [f] = await db
                    .table('billing.pagos_aplicaciones')
                    .insert({
                        pago_id: pago.id,
                        factura_id: septiembre!.id,
                        monto: '-10.00',
                        reasignacion_id: reasignacionId,
                    })
                    .returning('id')
                filaId = Number(f.id ?? f)
                assert.lengthOf(await violaciones(clienteId, '5.reasignacion_filas_no_cuadran'), 0)
                assert.lengthOf(await violaciones(clienteId, '5.reasignacion_sin_asientos'), 1)
            } finally {
                if (filaId) await db.from('billing.pagos_aplicaciones').where('id', filaId).delete()
                if (reasignacionId) {
                    await db.from('billing.pagos_reasignaciones').where('id', reasignacionId).delete()
                }
            }
        })
        assert.lengthOf(await violaciones(clienteId, '5.reasignacion_sin_asientos'), 0)
        await verificar(assert, clienteId)
    })
})
