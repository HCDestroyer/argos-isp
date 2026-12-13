import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { soloEmpresaPrincipal } from '#tests/ayudas'
import RegistrarPago from '#billing/actions/registrar_pago'
import RegistrarSaldoInicial from '#billing/actions/registrar_saldo_inicial'
import DevolverSaldoFavor from '#billing/actions/devolver_saldo_favor'
import AnularDevolucionSaldo from '#billing/actions/anular_devolucion_saldo'
import { saldoAnticipos } from '#billing/cobros'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import DepositarCaja from '#ledger/actions/depositar_caja'
import AnularDeposito from '#ledger/actions/anular_deposito'
import ImportarExtracto from '#ledger/actions/importar_extracto'
import ConciliarLinea from '#ledger/actions/conciliar_linea'
import AnularConciliacion from '#ledger/actions/anular_conciliacion'
import ReatribuirLlegada from '#ledger/actions/reatribuir_llegada'
import { saldoCliente } from '#ledger/consultas'
import { saldoCustodia } from '#ledger/custodia'
import { dec } from '#ledger/dinero'
import { hoyGuatemala } from '#ledger/fechas'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { unicoBd } from '#tests/billing/ayudas_billing'
import { codigoCaja, errorDe, saldoCuenta, servicioFacturado } from '#tests/contabilidad/ayudas_contabilidad'
import { afirmarLibro, verificarLibro, type Violacion } from '#tests/contabilidad/verificar_libro'
import { prepararEmpresasGt, type EmpresasGt } from '#tests/ledger/ayudas_bancos'

/**
 * Auditor contable · AU de B5 (plan de contabilidad §7): anular un depósito y devolver el saldo a
 * favor, con `afirmarLibro` después de cada paso y sin descontar nada.
 *
 * Lo que el auditor del libro sabe de B5 (`verificar_libro.ts`):
 *  - 13.fondos_en_transito_distinto, 13.custodia_distinta y 4.saldo_de_caja_o_banco… no cuentan el
 *    depósito anulado (su asiento y su reverso suman cero en 1.1.11, la custodia y la caja);
 *  - 13.transito_mal_contabilizado: el anulado no tiene asientos vivos y su anulación apunta al
 *    reverso de su salida, hecho con el turno abierto;
 *  - 3.anticipos_distintos_de_excedentes resta lo devuelto vigente de cada fuente; 4.saldo… cuenta la
 *    devolución vigente como salida del banco; 9.devolucion_saldo_mal_contabilizada y
 *    5.devolucion_saldo_fuentes_inconsistentes revisan el documento contra su asiento y sus fuentes.
 */

const CUSTODIA = CUENTAS_GT.EFECTIVO_EN_CUSTODIA
const TRANSITO = CUENTAS_GT.FONDOS_EN_TRANSITO

async function cobrar(e: EmpresasGt, cobro: string) {
    const cajaId = e.cajas.get(e.B)!
    const s = await servicioFacturado(e.B, '2026-10-01', { instalacion: '2026-09-01' })
    await new RegistrarPago().execute(
        { cliente_id: s.clienteId, metodo: 'caja', monto: cobro, caja_id: cajaId, empresa_id: e.B },
        e.ctx,
    )
    return { cajaId, caja: await codigoCaja(cajaId) }
}

async function lineaDeExtracto(e: EmpresasGt, referencia: string, monto: string, saldoInicial = '0.00') {
    const banco = e.banco.get(e.B)!
    const hoy = hoyGuatemala()
    const ext = await new ImportarExtracto().execute(
        {
            cuenta_bancaria_id: banco.id,
            desde: hoy,
            hasta: hoy,
            saldo_inicial: saldoInicial,
            saldo_final: dec(saldoInicial).plus(monto).toFixed(2),
            lineas: [{ fecha: hoy, descripcion: 'DEPOSITO', referencia, monto }],
        },
        e.ctx,
    )
    const linea = await db.from('ledger.extractos_lineas').where('extracto_id', ext.id).firstOrFail()
    return Number(linea.id)
}

/** Corre el auditor dentro de una transacción con un cambio fabricado y la deshace. */
async function fabricado(e: EmpresasGt, paso: (trx: TransactionClientContract) => Promise<void>) {
    const trx = await db.transaction()
    try {
        await paso(trx)
        return await verificarLibro([e.B, e.C], { cliente: trx })
    } finally {
        await trx.rollback()
    }
}

const dosDecimales = (valor: { toFixed: (n: number) => string }) => valor.toFixed(2)

const nombres = (v: Violacion[]) => v.map((x) => x.invariante.split(' ')[0])

test.group('Auditor contable · AU · B5 · anular depósito', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('desde el turno: anulado, corregido con la misma boleta y el turno cerrado; el libro cuadra en cada paso', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const { cajaId, caja } = await cobrar(e, '150.00')
        const banco = e.banco.get(e.B)!
        const mal = await new DepositarCaja().execute(
            {
                caja_id: cajaId,
                desde: 'turno',
                monto: '100.00',
                boleta: 'AU5-T',
                cuenta_bancaria_id: banco.id,
            },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        await new AnularDeposito().execute({ deposito_id: mal.id, motivo: 'monto mal digitado' }, e.ctx)
        assert.equal(await saldoCuenta(e.B, caja), '150.00')
        assert.equal(Number(await saldoCuenta(e.B, TRANSITO)), 0)
        await afirmarLibro(assert, [e.B, e.C])

        const bien = await new DepositarCaja().execute(
            {
                caja_id: cajaId,
                desde: 'turno',
                monto: '80.00',
                boleta: 'AU5-T',
                cuenta_bancaria_id: banco.id,
            },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        // 100 fondo + 150 cobro − 80 depósito vigente = 170 (el anulado no resta)
        await new CerrarCaja().execute(
            { caja_id: cajaId, contado: '170.00', fondo_siguiente: '170.00' },
            e.ctx,
        )
        const turno = await db
            .from('ledger.cajas_turnos')
            .where('caja_id', cajaId)
            .whereNotNull('cerrado_en')
            .orderBy('id', 'desc')
            .firstOrFail()
        assert.equal(turno.diferencia, '0.00')
        await afirmarLibro(assert, [e.B, e.C])

        // el correcto llega al banco
        const linea = await lineaDeExtracto(e, 'AU5-T', '80.00')
        await new ConciliarLinea().execute({ linea_id: linea, depositos: [bien.id] }, e.ctx)
        assert.equal(Number(await saldoCuenta(e.B, TRANSITO)), 0)
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('desde la custodia: el efectivo vuelve a la custodia; se deposita de nuevo y el libro cuadra', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const { cajaId } = await cobrar(e, '150.00')
        const banco = e.banco.get(e.B)!
        // 100 fondo + 150; queda el fondo de 100 y se entregan 150 a la custodia
        await new CerrarCaja().execute(
            { caja_id: cajaId, contado: '250.00', fondo_siguiente: '100.00', entregado_a: e.usuarioId },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        const deposito = await new DepositarCaja().execute(
            { monto: '150.00', boleta: 'AU5-C', cuenta_bancaria_id: banco.id, empresa_id: e.B },
            e.ctx,
        )
        assert.equal(await saldoCuenta(e.B, CUSTODIA), '0.00')
        await afirmarLibro(assert, [e.B, e.C])

        await new AnularDeposito().execute({ deposito_id: deposito.id, motivo: 'boleta rechazada' }, e.ctx)
        assert.equal(await saldoCuenta(e.B, CUSTODIA), '150.00')
        assert.equal(dosDecimales(await saldoCustodia(db.connection(), e.B, e.usuarioId)), '150.00')
        assert.equal(Number(await saldoCuenta(e.B, TRANSITO)), 0)
        await afirmarLibro(assert, [e.B, e.C])

        await new DepositarCaja().execute(
            { monto: '150.00', boleta: 'AU5-C', cuenta_bancaria_id: banco.id, empresa_id: e.B },
            e.ctx,
        )
        assert.equal(await saldoCuenta(e.B, CUSTODIA), '0.00')
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('ya acreditado: 409; anulada la conciliación (o reatribuida la llegada) se anula y el libro cuadra', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const { cajaId } = await cobrar(e, '150.00')
        const banco = e.banco.get(e.B)!
        const d1 = await new DepositarCaja().execute(
            {
                caja_id: cajaId,
                desde: 'turno',
                monto: '40.00',
                boleta: 'AU5-R1',
                cuenta_bancaria_id: banco.id,
            },
            e.ctx,
        )
        const d2 = await new DepositarCaja().execute(
            {
                caja_id: cajaId,
                desde: 'turno',
                monto: '40.00',
                boleta: 'AU5-R2',
                cuenta_bancaria_id: banco.id,
            },
            e.ctx,
        )
        const linea = await lineaDeExtracto(e, 'AU5-R1', '40.00')
        const conciliacion = await new ConciliarLinea().execute(
            { linea_id: linea, depositos: [d1.id] },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        const acreditado = await errorDe(
            new AnularDeposito().execute({ deposito_id: d1.id, motivo: 'tarde' }, e.ctx),
        )
        assert.deepEqual([acreditado.status, acreditado.codigo], [409, 'deposito_acreditado'])

        // la línea era de d1 pero el auditor decide que d1 nunca existió: se deshace la conciliación
        await new AnularConciliacion().execute({ conciliacion_id: conciliacion.id, motivo: 'AU5' }, e.ctx)
        await afirmarLibro(assert, [e.B, e.C])
        await new AnularDeposito().execute({ deposito_id: d1.id, motivo: 'duplicado' }, e.ctx)
        await afirmarLibro(assert, [e.B, e.C])

        // d2 llega con otra línea, se reatribuye a un depósito nuevo y d2 se anula
        const linea2 = await lineaDeExtracto(e, 'AU5-R2', '40.00', '40.00')
        await new ConciliarLinea().execute({ linea_id: linea2, depositos: [d2.id] }, e.ctx)
        const d3 = await new DepositarCaja().execute(
            {
                caja_id: cajaId,
                desde: 'turno',
                monto: '40.00',
                boleta: 'AU5-R3',
                cuenta_bancaria_id: banco.id,
            },
            e.ctx,
        )
        await new ReatribuirLlegada().execute(
            {
                tipo: 'deposito',
                documento_id: d2.id,
                nuevo_tipo: 'deposito',
                nuevo_documento_id: d3.id,
                motivo: 'boleta AU5-R3',
            },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        await new AnularDeposito().execute({ deposito_id: d2.id, motivo: 'era d3' }, e.ctx)
        assert.equal(Number(await saldoCuenta(e.B, TRANSITO)), 0)
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('el auditor detecta una anulación sin reverso o con el reverso de otro asiento', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const { cajaId } = await cobrar(e, '150.00')
        const banco = e.banco.get(e.B)!
        const deposito = await new DepositarCaja().execute(
            {
                caja_id: cajaId,
                desde: 'turno',
                monto: '60.00',
                boleta: 'AU5-N',
                cuenta_bancaria_id: banco.id,
            },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        // la fila de anulación sin revertir el asiento: apunta al asiento del depósito mismo
        const sinReverso = await fabricado(e, async (trx) => {
            const asiento = await trx
                .from('ledger.asientos')
                .where({ origen_tipo: 'deposito', origen_id: deposito.id })
                .firstOrFail()
            await trx.insertQuery().table('ledger.depositos_anulaciones').insert({
                deposito_id: deposito.id,
                empresa_id: e.B,
                asiento_id: asiento.id,
                motivo: 'fabricado',
            })
        })
        assert.includeMembers(nombres(sinReverso), [
            '13.fondos_en_transito_distinto',
            '13.transito_mal_contabilizado',
            '4.saldo_de_caja_o_banco_distinto_de_sus_documentos',
        ])
    })
})

/** Cliente de B que pagó lo pendiente y `excedente` de más, con un saldo inicial a favor de `inicial`. */
async function clienteConSaldoAFavor(e: EmpresasGt, excedente: number, inicial?: string) {
    const s = await servicioFacturado(e.B, '2026-10-01', { instalacion: '2026-09-01' })
    if (inicial) {
        await new RegistrarSaldoInicial().execute(
            {
                id_externo: await unicoBd('au5-si'),
                cliente_id: s.clienteId,
                monto: `-${inicial}`,
                empresa_id: e.B,
            },
            e.ctx,
        )
    }
    const debe = await saldoCliente(s.clienteId, db.connection(), e.B)
    const pago = await new RegistrarPago().execute(
        {
            cliente_id: s.clienteId,
            metodo: 'caja',
            monto: debe.plus(excedente).toFixed(2),
            caja_id: e.cajas.get(e.B)!,
            empresa_id: e.B,
        },
        e.ctx,
    )
    return { ...s, pagoId: pago.id }
}

test.group('Auditor contable · AU · B5 · devolver saldo a favor', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('devolver de un pago y un saldo inicial, anular y volver a devolver: el libro cuadra en cada paso', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const banco = e.banco.get(e.B)!
        const c = await clienteConSaldoAFavor(e, 70, '50.00')
        await afirmarLibro(assert, [e.B, e.C])
        const aFavor = await saldoAnticipos(db.connection(), c.clienteId, e.B)
        assert.isTrue(aFavor.gt(0))

        // todo el saldo a favor: sale del excedente del pago y del saldo inicial (lo que quede de él)
        const total = await new DevolverSaldoFavor().execute(
            {
                cliente_id: c.clienteId,
                empresa_id: e.B,
                monto: aFavor.toFixed(2),
                metodo: 'cheque',
                cuenta_bancaria_id: banco.id,
                referencia: 'CH-AU5-1',
                motivo: 'cliente se retira',
            },
            e.ctx,
        )
        assert.equal(dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)), '0.00')
        await afirmarLibro(assert, [e.B, e.C])

        await new AnularDevolucionSaldo().execute(
            { devolucion_id: total.id, motivo: 'cheque no cobrado' },
            e.ctx,
        )
        assert.equal(dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)), aFavor.toFixed(2))
        await afirmarLibro(assert, [e.B, e.C])

        // una parte, otra vez con la misma referencia (la anulada la libera)
        await new DevolverSaldoFavor().execute(
            {
                cliente_id: c.clienteId,
                empresa_id: e.B,
                monto: '30.00',
                metodo: 'cheque',
                cuenta_bancaria_id: banco.id,
                referencia: 'CH-AU5-1',
                motivo: 'devolución parcial',
            },
            e.ctx,
        )
        assert.equal(
            dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)),
            aFavor.minus(30).toFixed(2),
        )
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('anular la devolución con facturas pendientes: el saldo vuelve y paga lo pendiente; el libro cuadra', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const banco = e.banco.get(e.B)!
        const c = await clienteConSaldoAFavor(e, 100)
        const devolucion = await new DevolverSaldoFavor().execute(
            {
                cliente_id: c.clienteId,
                empresa_id: e.B,
                monto: '100.00',
                metodo: 'transferencia',
                cuenta_bancaria_id: banco.id,
                referencia: 'TR-AU5-2',
                motivo: 'pagó de más',
            },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        // un cargo nuevo del cliente: un saldo inicial que debe (factura de apertura)
        await new RegistrarSaldoInicial().execute(
            {
                id_externo: await unicoBd('au5-debe'),
                cliente_id: c.clienteId,
                monto: '40.00',
                empresa_id: e.B,
            },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        await new AnularDevolucionSaldo().execute(
            { devolucion_id: devolucion.id, motivo: 'transferencia rechazada' },
            e.ctx,
        )
        // 100 vuelven a Anticipos y 40 pagan la apertura
        assert.equal(dosDecimales(await saldoAnticipos(db.connection(), c.clienteId, e.B)), '60.00')
        assert.equal(dosDecimales(await saldoCliente(c.clienteId, db.connection(), e.B)), '0.00')
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('el auditor detecta una devolución sin asiento, sin fuentes o anulada sin reverso', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const banco = e.banco.get(e.B)!
        const c = await clienteConSaldoAFavor(e, 50)
        const devolucion = await new DevolverSaldoFavor().execute(
            {
                cliente_id: c.clienteId,
                empresa_id: e.B,
                monto: '50.00',
                metodo: 'transferencia',
                cuenta_bancaria_id: banco.id,
                referencia: 'TR-AU5-3',
                motivo: 'pagó de más',
            },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])

        // documento sin asiento ni fuentes (sin fuentes no toca el remanente de ningún anticipo)
        const sinAsiento = await fabricado(e, async (trx) => {
            const original = await trx
                .from('billing.devoluciones_saldo')
                .where('id', devolucion.id)
                .firstOrFail()
            await trx.insertQuery().table('billing.devoluciones_saldo').insert({
                empresa_id: e.B,
                cliente_id: c.clienteId,
                monto: '10.00',
                metodo: 'transferencia',
                cuenta_bancaria_id: original.cuenta_bancaria_id,
                cuenta_id: original.cuenta_id,
                referencia: 'TR-AU5-FAB',
                motivo: 'fabricado',
                fecha: hoyGuatemala(),
            })
        })
        assert.includeMembers(nombres(sinAsiento), [
            '9.devolucion_saldo_mal_contabilizada',
            '5.devolucion_saldo_fuentes_inconsistentes',
            '4.saldo_de_caja_o_banco_distinto_de_sus_documentos',
        ])

        // anulada sin revertir su asiento
        const sinReverso = await fabricado(e, async (trx) => {
            const asiento = await trx
                .from('ledger.asientos')
                .where({ origen_tipo: 'devolucion_saldo', origen_id: devolucion.id })
                .firstOrFail()
            await trx.insertQuery().table('billing.devoluciones_saldo_anulaciones').insert({
                devolucion_id: devolucion.id,
                asiento_id: asiento.id,
                motivo: 'fabricado',
            })
        })
        assert.includeMembers(nombres(sinReverso), [
            '9.devolucion_saldo_mal_contabilizada',
            '3.anticipos_distintos_de_excedentes',
            '4.saldo_de_caja_o_banco_distinto_de_sus_documentos',
        ])

        // una fuente de más: el pago queda sobregirado
        const sobregiro = await fabricado(e, async (trx) => {
            await trx.insertQuery().table('billing.devoluciones_saldo_fuentes').insert({
                devolucion_id: devolucion.id,
                pago_id: c.pagoId,
                monto: '5.00',
            })
        })
        assert.includeMembers(nombres(sobregiro), ['5.devolucion_saldo_fuentes_inconsistentes'])
    })
})
