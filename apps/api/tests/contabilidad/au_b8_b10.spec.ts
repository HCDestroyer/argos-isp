import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { generar, unicoBd } from '#tests/billing/ayudas_billing'
import { crearClienteFila } from '#tests/core/fabricas'
import { codigoCaja, errorDe, saldoCuenta, servicioEn } from '#tests/contabilidad/ayudas_contabilidad'
import { afirmarLibro, verificarLibro, type Violacion } from '#tests/contabilidad/verificar_libro'
import { prepararEmpresasGt, type EmpresasGt } from '#tests/ledger/ayudas_bancos'
import { haceMeses, proveedorEn } from '#tests/ledger/ayudas_compras'
import type { ContextoAccion } from '#shared/contexto'
import { fijarDia, restaurarReloj } from '#operacion/demo/reloj'
import RegistrarCompra from '#ledger/actions/registrar_compra'
import AbrirCaja from '#ledger/actions/abrir_caja'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'
import RegistrarAnticipoProveedor from '#ledger/actions/registrar_anticipo_proveedor'
import AplicarAnticipoProveedor from '#ledger/actions/aplicar_anticipo_proveedor'
import AnularAnticipoProveedor from '#ledger/actions/anular_anticipo_proveedor'
import AnularAplicacionAnticipo from '#ledger/actions/anular_aplicacion_anticipo'
import RegistrarPagoProveedor from '#ledger/actions/registrar_pago_proveedor'
import AnularPagoProveedor from '#ledger/actions/anular_pago_proveedor'
import AsignarPerfilFiscal from '#billing/actions/asignar_perfil_fiscal'
import CambiarRegimen from '#fiscal/actions/cambiar_regimen'
import RegistrarPago from '#billing/actions/registrar_pago'
import AnularPago from '#billing/actions/anular_pago'
import ImportarExtracto from '#ledger/actions/importar_extracto'
import ConciliarConRetencion from '#ledger/actions/conciliar_con_retencion'
import MarcarConstanciaRecibida from '#ledger/actions/marcar_constancia_recibida'
import { perfilFiscalDe } from '#billing/perfil_fiscal'
import { lineasDeExtracto } from '#ledger/conciliacion'
import { sugerenciasDeExtracto } from '#ledger/sugerencias_conciliacion'
import { retencionesDelMes } from '#fiscal/declaraciones'
import { avisosCierre } from '#ledger/checks'
import { hoyGuatemala } from '#ledger/fechas'
import { dec } from '#ledger/dinero'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'

/**
 * Auditor contable · AU de B8 y B10 (plan de contabilidad §5.8 y §7, AU4): anticipos a proveedores y
 * retenciones de clientes «por recibir», con `afirmarLibro` después de cada paso y negativas
 * fabricadas en una transacción que se deshace (el auditor tiene que verlas).
 *
 * Lo que el auditor del libro sabe de B8 y B10 (`verificar_libro.ts`):
 *  - 15.anticipos_a_proveedores_distintos: 1.1.16 por proveedor = Σ (monto − aplicaciones vigentes)
 *    de sus anticipos vigentes; 15.movimiento_en_1.1.16_de_origen_inesperado;
 *    15.anticipo_proveedor_mal_contabilizado y 15.aplicacion_anticipo_mal revisan cada documento
 *    contra su asiento, su reverso y su compra; 15.cxp_distinta_de_compras_pendientes resta las
 *    aplicaciones vigentes; 4.saldo_de_caja_o_banco… y 4.caja_cerrada_no_cuadra cuentan el anticipo.
 *  - 5.pago_vigente_mal_contabilizado y 15.retenciones_recibidas_distintas suman las por recibir sin
 *    recepción; 5.pago_con_etiqueta_de_retencion_distinta (las por recibir van sin etiqueta);
 *    15.constancia_por_recibir_mal (el asiento constancia_recibida y su reverso con el pago);
 *    15.etiquetas_de_retencion_distintas_de_constancias (la constancia tardía cuenta en el mes de su
 *    recepción).
 */

const PROVEEDORES = CUENTAS_GT.PROVEEDORES
const ANTICIPOS = CUENTAS_GT.ANTICIPOS_PROVEEDORES
const IVA_RETENIDO = CUENTAS_GT.IVA_RETENIDO_CLIENTES
const ISR_RETENIDO = CUENTAS_GT.ISR_RETENIDO_CLIENTES

const nombres = (v: Violacion[]) => v.map((x) => x.invariante.split(' ')[0])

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

const texto = async (empresaId: number, cuenta: string, proveedorId?: number) => {
    if (proveedorId === undefined) return dec(await saldoCuenta(empresaId, cuenta)).toFixed(2)
    const { rows } = (await db.rawQuery(
        `SELECT coalesce(sum(m.debe - m.haber), 0)::numeric(14,2)::text AS saldo
           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id JOIN ledger.cuentas c ON c.id = m.cuenta_id
          WHERE a.empresa_id = ? AND c.codigo = ? AND m.proveedor_id = ?`,
        [empresaId, cuenta, proveedorId],
    )) as { rows: Array<{ saldo: string }> }
    return rows[0]!.saldo
}

async function compraCredito(ctx: ContextoAccion, proveedorId: number, total: string, fecha: string) {
    return new RegistrarCompra().execute(
        {
            proveedor_id: proveedorId,
            tipo_documento: 'FACT',
            numero: await unicoBd('AU8'),
            fecha_documento: fecha,
            condicion: 'credito',
            retenciones: [],
            lineas: [{ descripcion: 'Tránsito de internet', categoria: 'transito', total }],
        },
        ctx,
    )
}

test.group('Auditor contable · AU · B8 · anticipo a proveedor', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('desde el banco: aplicación parcial y total, deshacer y anular; el libro cuadra en cada paso', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const proveedor = await proveedorEn(e.B, e.ctx)
        const banco = e.banco.get(e.B)!.codigo
        const anticipo = await new RegistrarAnticipoProveedor().execute(
            {
                proveedor_id: proveedor.id,
                monto: '1000.00',
                metodo: 'cuenta_bancaria',
                cuenta_bancaria_id: e.banco.get(e.B)!.id,
                fecha: haceMeses(1, 10),
                referencia: 'AU8-TRF',
            },
            e.ctx,
        )
        assert.equal(await texto(e.B, ANTICIPOS, proveedor.id), '1000.00')
        assert.equal(await texto(e.B, banco), '-1000.00')
        await afirmarLibro(assert, [e.B, e.C])

        const vieja = await compraCredito(e.ctx, proveedor.id, '600.00', haceMeses(1, 15))
        const nueva = await compraCredito(e.ctx, proveedor.id, '700.00', haceMeses(0))
        await afirmarLibro(assert, [e.B, e.C])

        // parcial: 400 a la nueva
        const parcial = await new AplicarAnticipoProveedor().execute(
            { anticipo_id: anticipo.id, monto: '400.00', compras: [nueva.id] },
            e.ctx,
        )
        assert.equal(parcial.saldo, '600.00')
        assert.equal(await texto(e.B, ANTICIPOS, proveedor.id), '600.00')
        assert.equal(await texto(e.B, PROVEEDORES, proveedor.id), '-900.00')
        await afirmarLibro(assert, [e.B, e.C])

        // total: lo que queda (600) a la más antigua
        const total = await new AplicarAnticipoProveedor().execute({ anticipo_id: anticipo.id }, e.ctx)
        assert.equal(total.saldo, '0.00')
        assert.equal(await texto(e.B, ANTICIPOS, proveedor.id), '0.00')
        assert.equal(await texto(e.B, PROVEEDORES, proveedor.id), '-300.00')
        await afirmarLibro(assert, [e.B, e.C])

        // negativas: lo que el auditor tiene que ver
        const aplicacion = total.aplicaciones.find((a) => a.compra_id === vieja.id)!
        const sinAsiento = await fabricado(e, async (trx) => {
            await trx.insertQuery().table('ledger.anticipos_proveedores_aplicaciones').insert({
                anticipo_id: anticipo.id,
                compra_id: nueva.id,
                fecha: hoyGuatemala(),
                monto: '50.00',
            })
        })
        assert.includeMembers(nombres(sinAsiento), [
            '15.aplicacion_anticipo_mal',
            '15.anticipos_a_proveedores_distintos',
            '15.cxp_distinta_de_compras_pendientes',
        ])
        const deshechaSinReverso = await fabricado(e, async (trx) => {
            const asiento = await trx
                .from('ledger.asientos')
                .where({ origen_tipo: 'aplicacion_anticipo', origen_id: aplicacion.id })
                .firstOrFail()
            await trx.insertQuery().table('ledger.anticipos_proveedores_aplicaciones_anulaciones').insert({
                aplicacion_id: aplicacion.id,
                asiento_id: asiento.id,
                motivo: 'fabricado',
            })
        })
        assert.includeMembers(nombres(deshechaSinReverso), [
            '15.aplicacion_anticipo_mal',
            '15.anticipos_a_proveedores_distintos',
            '15.cxp_distinta_de_compras_pendientes',
        ])
        const ajenoA116 = await fabricado(e, async (trx) => {
            await new RegistrarAsiento().execute(
                {
                    empresa_id: e.B,
                    fecha: hoyGuatemala(),
                    descripcion: 'anticipo a mano (fabricado)',
                    origen_tipo: 'ajuste',
                    movimientos: [
                        { cuenta: ANTICIPOS, debe: '20.00', proveedor_id: proveedor.id },
                        { cuenta: CUENTAS_GT.GASTOS_PAGADOS_ANTICIPADO, haber: '20.00' },
                    ],
                },
                e.ctx,
                { trx },
            )
        })
        assert.includeMembers(nombres(ajenoA116), [
            '15.movimiento_en_1.1.16_de_origen_inesperado',
            '15.anticipos_a_proveedores_distintos',
        ])

        // deshacer las aplicaciones y anular el anticipo
        for (const a of total.aplicaciones) {
            await new AnularAplicacionAnticipo().execute(
                { aplicacion_id: a.id, motivo: 'se aplicó mal' },
                e.ctx,
            )
            await afirmarLibro(assert, [e.B, e.C])
        }
        assert.equal(await texto(e.B, ANTICIPOS, proveedor.id), '1000.00')
        assert.equal(await texto(e.B, PROVEEDORES, proveedor.id), '-1300.00')

        const anuladoSinReverso = await fabricado(e, async (trx) => {
            const asiento = await trx
                .from('ledger.asientos')
                .where({ origen_tipo: 'anticipo_proveedor', origen_id: anticipo.id })
                .firstOrFail()
            await trx.insertQuery().table('ledger.anticipos_proveedores_anulaciones').insert({
                anticipo_id: anticipo.id,
                asiento_id: asiento.id,
                motivo: 'fabricado',
            })
        })
        assert.includeMembers(nombres(anuladoSinReverso), [
            '15.anticipo_proveedor_mal_contabilizado',
            '15.anticipos_a_proveedores_distintos',
            '4.saldo_de_caja_o_banco_distinto_de_sus_documentos',
        ])

        await new AnularAnticipoProveedor().execute(
            { anticipo_id: anticipo.id, motivo: 'el proveedor devolvió la transferencia' },
            e.ctx,
        )
        assert.equal(await texto(e.B, ANTICIPOS, proveedor.id), '0.00')
        assert.equal(await texto(e.B, banco), '0.00')
        await afirmarLibro(assert, [e.B, e.C])

        // un anticipo sin asiento: el banco y 1.1.16 no lo tienen
        const sinAsientoAnticipo = await fabricado(e, async (trx) => {
            await trx
                .insertQuery()
                .table('ledger.anticipos_proveedores')
                .insert({
                    empresa_id: e.B,
                    proveedor_id: proveedor.id,
                    fecha: hoyGuatemala(),
                    metodo: 'cuenta_bancaria',
                    cuenta_bancaria_id: e.banco.get(e.B)!.id,
                    cuenta_id: e.banco.get(e.B)!.cuenta_id,
                    monto: '30.00',
                })
        })
        assert.includeMembers(nombres(sinAsientoAnticipo), [
            '15.anticipo_proveedor_mal_contabilizado',
            '15.anticipos_a_proveedores_distintos',
            '4.saldo_de_caja_o_banco_distinto_de_sus_documentos',
        ])
    })

    test('desde la caja: baja el esperado del turno; aplicado, deshecho y anulado con el turno abierto', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const proveedor = await proveedorEn(e.B, e.ctx)
        const cajaId = e.cajas.get(e.B)!
        const compra = await compraCredito(e.ctx, proveedor.id, '100.00', haceMeses(0))
        const efectivo = await new RegistrarAnticipoProveedor().execute(
            { proveedor_id: proveedor.id, monto: '60.00', metodo: 'caja', caja_id: cajaId },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        const otro = await new RegistrarAnticipoProveedor().execute(
            { proveedor_id: proveedor.id, monto: '15.00', metodo: 'caja', caja_id: cajaId },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])

        // aplicar el de 15 completo y deshacerlo; anularlo con el turno abierto
        const aplicado = await new AplicarAnticipoProveedor().execute({ anticipo_id: otro.id }, e.ctx)
        assert.equal(aplicado.saldo, '0.00')
        await afirmarLibro(assert, [e.B, e.C])
        const anularAplicado = await errorDe(
            new AnularAnticipoProveedor().execute({ anticipo_id: otro.id, motivo: 'no era' }, e.ctx),
        )
        assert.equal(anularAplicado.codigo, 'anticipo_aplicado')
        await new AnularAplicacionAnticipo().execute(
            { aplicacion_id: aplicado.aplicaciones[0]!.id, motivo: 'era otro proveedor' },
            e.ctx,
        )
        await afirmarLibro(assert, [e.B, e.C])
        await new AnularAnticipoProveedor().execute({ anticipo_id: otro.id, motivo: 'se canceló' }, e.ctx)
        await afirmarLibro(assert, [e.B, e.C])

        // el de 60, aplicado en parte (los 60 a una compra de 100)
        const parcial = await new AplicarAnticipoProveedor().execute(
            { anticipo_id: efectivo.id, compras: [compra.id] },
            e.ctx,
        )
        assert.equal(parcial.saldo, '0.00')
        assert.equal(await texto(e.B, PROVEEDORES, proveedor.id), '-40.00')
        await afirmarLibro(assert, [e.B, e.C])

        // fondo 100 − 60 del anticipo vigente = 40 (el anulado devolvió sus 15)
        const turno = await new CerrarCaja().execute({ caja_id: cajaId, contado: '40.00' }, e.ctx)
        assert.equal(turno.esperado, '40.00')
        assert.equal(turno.diferencia, '0.00')
        await afirmarLibro(assert, [e.B, e.C])

        // negativa: un anticipo en efectivo de ese turno sin su asiento (la caja del libro no lo tiene)
        const turnoMal = await fabricado(e, async (trx) => {
            await trx.insertQuery().table('ledger.anticipos_proveedores').insert({
                empresa_id: e.B,
                proveedor_id: proveedor.id,
                fecha: hoyGuatemala(),
                metodo: 'caja',
                caja_id: cajaId,
                turno_id: turno.id,
                cuenta_id: efectivo.cuenta_id,
                monto: '5.00',
            })
        })
        assert.includeMembers(nombres(turnoMal), [
            '15.anticipo_proveedor_mal_contabilizado',
            '4.saldo_de_caja_o_banco_distinto_de_sus_documentos',
        ])
    })

    test('H80 (arreglado) · anular un anticipo en efectivo de un turno ya cerrado responde 409 turno_cerrado (como el depósito en B5)', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const proveedor = await proveedorEn(e.B, e.ctx)
        const cajaId = e.cajas.get(e.B)!
        const caja = await codigoCaja(cajaId)
        const anticipo = await new RegistrarAnticipoProveedor().execute(
            { proveedor_id: proveedor.id, monto: '30.00', metodo: 'caja', caja_id: cajaId },
            e.ctx,
        )
        await new CerrarCaja().execute({ caja_id: cajaId, contado: '70.00', fondo_siguiente: '70.00' }, e.ctx)
        await new AbrirCaja().execute({ caja_id: cajaId, fondo_inicial: '70.00' }, e.ctx)
        await afirmarLibro(assert, [e.B, e.C])
        const antes = await texto(e.B, caja)
        // el efectivo ya salió con el turno cerrado: devolverlo a la caja sin turno la dejaría arriba
        const error = await errorDe(
            new AnularAnticipoProveedor().execute({ anticipo_id: anticipo.id, motivo: 'devuelto' }, e.ctx),
        )
        assert.equal(error.status, 409)
        assert.equal(error.codigo, 'turno_cerrado')
        assert.equal(await texto(e.B, caja), antes)
        assert.equal(await texto(e.B, ANTICIPOS, proveedor.id), '30.00')
        assert.isNull(
            await db
                .from('ledger.anticipos_proveedores_anulaciones')
                .where('anticipo_id', anticipo.id)
                .first(),
        )
        // el turno nuevo cierra con su fondo, sin sobrante
        const nuevo = await new CerrarCaja().execute({ caja_id: cajaId, contado: '70.00' }, e.ctx)
        assert.equal(nuevo.diferencia, '0.00')
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('H81 · anular un pago a proveedor en efectivo de un turno ya cerrado responde 409 turno_cerrado (anterior a B8, como H80)', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const proveedor = await proveedorEn(e.B, e.ctx)
        const cajaId = e.cajas.get(e.B)!
        const caja = await codigoCaja(cajaId)
        await compraCredito(e.ctx, proveedor.id, '30.00', haceMeses(0))
        const pago = await new RegistrarPagoProveedor().execute(
            { proveedor_id: proveedor.id, monto: '30.00', metodo: 'caja', caja_id: cajaId },
            e.ctx,
        )
        await new CerrarCaja().execute({ caja_id: cajaId, contado: '70.00', fondo_siguiente: '70.00' }, e.ctx)
        await new AbrirCaja().execute({ caja_id: cajaId, fondo_inicial: '70.00' }, e.ctx)
        await afirmarLibro(assert, [e.B, e.C])
        const antes = await texto(e.B, caja)
        // hoy pasa: el reverso devuelve 30 a la cuenta de la caja fuera de todo turno (la caja del libro
        // queda 30 por encima de lo que hay; el turno abierto no los espera)
        const error = await errorDe(
            new AnularPagoProveedor().execute({ pago_id: pago.id, motivo: 'devuelto' }, e.ctx),
        )
        assert.equal(error.codigo, 'turno_cerrado')
        assert.equal(await texto(e.B, caja), antes)
    }).fails(
        'H81 abierto: AnularPagoProveedor revierte un pago en efectivo de un turno ya cerrado; el efectivo vuelve a la cuenta de la caja fuera de todo turno',
    )
})

/* ---------------------------------------------------------------------------------------------- */

async function regimen(ctx: ContextoAccion, empresaId: number, valor: string) {
    await new CambiarRegimen().execute(
        {
            empresa_id: empresaId,
            regimen: valor,
            vigente_desde: '2014-01-01',
            motivo: 'Inscripción (auditor)',
        },
        ctx,
    )
}

async function clienteQueRetiene(ctx: ContextoAccion, iva: boolean, isr: boolean) {
    const clienteId = await crearClienteFila()
    const { version } = await perfilFiscalDe(clienteId)
    await new AsignarPerfilFiscal().execute(
        {
            cliente_id: clienteId,
            tipo_impuesto: iva ? 'agente_retenedor_iva' : 'normal',
            retiene_isr: isr,
            version,
        },
        ctx,
    )
    return clienteId
}

/** Factura de Q2,800 (IVA Q300) emitida al cliente en la empresa. */
async function factura(empresaId: number, clienteId: number) {
    const s = await servicioEn(empresaId, { precio: '2800.00', instalacion: '2026-10-01', clienteId })
    await generar(s.servicioId, '2026-10-01')
    const fila = (await db
        .from('billing.facturas')
        .where('servicio_id', s.servicioId)
        .orderBy('id', 'desc')
        .select('id')
        .firstOrFail()) as { id: number }
    return Number(fila.id)
}

async function lineaDeExtracto(e: EmpresasGt, empresaId: number, monto: string) {
    const hoy = hoyGuatemala()
    const cuentaBancaria = e.banco.get(empresaId)!.id
    const anterior = (await db
        .from('ledger.extractos')
        .where('cuenta_bancaria_id', cuentaBancaria)
        .orderBy('id', 'desc')
        .select('saldo_final')
        .first()) as { saldo_final: string } | null
    const inicial = dec(anterior?.saldo_final ?? '0')
    const ext = await new ImportarExtracto().execute(
        {
            cuenta_bancaria_id: cuentaBancaria,
            desde: hoy,
            hasta: hoy,
            saldo_inicial: inicial.toFixed(2),
            saldo_final: inicial.plus(monto).toFixed(2),
            lineas: [{ fecha: hoy, descripcion: 'DEPOSITO CLIENTE', monto, referencia: unico('AU10') }],
        },
        e.ctx,
    )
    const [linea] = await lineasDeExtracto(ext.id)
    return { extractoId: ext.id, lineaId: Number(linea!.id) }
}

async function declaradas(empresaId: number, mes: string, impuesto: 'iva' | 'isr') {
    const hasta = finDeMes(mes)
    const filas = await retencionesDelMes(db.connection(), empresaId, `${mes}-01`, hasta, impuesto)
    return filas.map((f) => [f.estado, f.iva])
}

/** último día del mes YYYY-MM */
function finDeMes(mes: string) {
    const [a, m] = mes.split('-').map(Number)
    const ultimo = new Date(Date.UTC(a!, m!, 0)).getUTCDate()
    return `${mes}-${String(ultimo).padStart(2, '0')}`
}

test.group('Auditor contable · AU · B10 · retenciones por recibir', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())
    group.each.teardown(() => restaurarReloj())

    test('IVA por recibir en un mes, la constancia llega el mes siguiente y el pago se anula: la declaración y el libro cuadran', async ({
        assert,
    }) => {
        const mesPago = haceMeses(1, 20)
        fijarDia(mesPago)
        const e = await prepararEmpresasGt()
        const clienteId = await clienteQueRetiene(e.ctx, true, false)
        const facturaId = await factura(e.B, clienteId)
        const pago = await new RegistrarPago().execute(
            {
                cliente_id: clienteId,
                metodo: 'deposito',
                monto: '2755.00',
                referencia: unico('AU10-DEP'),
                cuenta_bancaria_id: e.banco.get(e.B)!.id,
                facturas: [facturaId],
                retenciones_por_recibir: [{ codigo: 'RET_IVA_ESP', monto: '45.00' }],
            },
            e.ctx,
        )
        restaurarReloj()
        assert.equal(pago.retenido, '45.00')
        assert.equal(await texto(e.B, IVA_RETENIDO), '45.00')
        await afirmarLibro(assert, [e.B, e.C])

        // negativas del pago: la por recibir con etiqueta, o una por recibir de más
        const conEtiqueta = await fabricado(e, async (trx) => {
            await trx.rawQuery(`ALTER TABLE ledger.movimientos DISABLE TRIGGER USER`)
            await trx.rawQuery(
                `UPDATE ledger.movimientos m SET cuadricula = '+RET_IVA_REC', impuesto_codigo = 'RET_IVA_ESP'
                   FROM ledger.asientos a, ledger.cuentas c
                  WHERE a.id = m.asiento_id AND c.id = m.cuenta_id AND a.origen_tipo = 'pago' AND a.origen_id = ?
                    AND c.codigo = ?`,
                [pago.id, IVA_RETENIDO],
            )
            await trx.rawQuery(`ALTER TABLE ledger.movimientos ENABLE TRIGGER USER`)
        })
        assert.includeMembers(nombres(conEtiqueta), [
            '5.pago_con_etiqueta_de_retencion_distinta',
            '15.etiquetas_de_retencion_distintas_de_constancias',
        ])
        const deMas = await fabricado(e, async (trx) => {
            await trx.insertQuery().table('ledger.constancias_por_recibir').insert({
                empresa_id: e.B,
                pago_id: pago.id,
                cliente_id: clienteId,
                factura_id: facturaId,
                impuesto: 'isr',
                impuesto_codigo: 'RET_ISR_OPC',
                monto: '10.00',
            })
        })
        assert.includeMembers(nombres(deMas), [
            '5.pago_vigente_mal_contabilizado',
            '15.retenciones_recibidas_distintas',
            '5.pago_con_etiqueta_de_retencion_distinta',
        ])

        // aviso del cierre del mes del pago (por la fecha contable del pago, no por created_at)
        const avisoDelMes = async () => {
            const [aviso] = await avisosCierre(db.connection(), e.B, 'mensual', `${mesPago.slice(0, 7)}-01`)
            return [aviso!.clave, aviso!.cantidad, (aviso!.detalle as { iva: string }).iva]
        }
        assert.deepEqual(await avisoDelMes(), ['constancias_pendientes', 1, '45.00'])

        // llega la constancia este mes: la etiqueta cae en el mes de la recepción
        const [porRecibir] = pago.por_recibir
        const recibida = await new MarcarConstanciaRecibida().execute(
            { por_recibir_id: porRecibir!.id, numero: unico('CR-AU') },
            e.ctx,
        )
        assert.equal(recibida.estado, 'recibida')
        assert.equal(await texto(e.B, IVA_RETENIDO), '45.00')
        const mesAnterior = mesPago.slice(0, 7)
        const esteMes = hoyGuatemala().slice(0, 7)
        assert.deepEqual(await declaradas(e.B, mesAnterior, 'iva'), [])
        assert.deepEqual(await declaradas(e.B, esteMes, 'iva'), [['registro', '45.00']])
        // el aviso se calcula al leer (lo pendiente hoy): el del mes del pago ya no la cuenta
        assert.deepEqual(await avisoDelMes(), ['constancias_pendientes', 0, '0.00'])
        await afirmarLibro(assert, [e.B, e.C])

        // negativas de la recepción: el asiento en el mes del pago, sin su etiqueta, o revertido con el pago vigente
        const recepcion = (await db
            .from('ledger.constancias_por_recibir_recepciones')
            .where('por_recibir_id', porRecibir!.id)
            .firstOrFail()) as { asiento_id: number }
        const etiquetaEnElPago = await fabricado(e, async (trx) => {
            await trx.rawQuery(`ALTER TABLE ledger.asientos DISABLE TRIGGER USER`)
            await trx.rawQuery(`UPDATE ledger.asientos SET fecha = ? WHERE id = ?`, [
                mesPago,
                recepcion.asiento_id,
            ])
            await trx.rawQuery(`ALTER TABLE ledger.asientos ENABLE TRIGGER USER`)
        })
        assert.includeMembers(nombres(etiquetaEnElPago), ['15.constancia_por_recibir_mal'])
        const sinEtiqueta = await fabricado(e, async (trx) => {
            await trx.rawQuery(`ALTER TABLE ledger.movimientos DISABLE TRIGGER USER`)
            await trx.rawQuery(
                `UPDATE ledger.movimientos SET cuadricula = NULL, impuesto_codigo = NULL WHERE asiento_id = ? AND debe > 0`,
                [recepcion.asiento_id],
            )
            await trx.rawQuery(`ALTER TABLE ledger.movimientos ENABLE TRIGGER USER`)
        })
        assert.includeMembers(nombres(sinEtiqueta), [
            '15.constancia_por_recibir_mal',
            '15.etiquetas_de_retencion_distintas_de_constancias',
        ])
        const revertidaSola = await fabricado(e, async (trx) => {
            const { default: RevertirAsiento } = await import('#ledger/actions/revertir_asiento')
            await new RevertirAsiento().execute(
                { asiento_id: recepcion.asiento_id, motivo: 'fabricado', por_anulacion: true },
                e.ctx,
                { trx },
            )
        })
        assert.includeMembers(nombres(revertidaSola), ['15.constancia_por_recibir_mal'])

        // anular el pago: la etiqueta vuelve en el mes de la anulación y 1.1.05 queda en cero
        await new AnularPago().execute({ pago_id: pago.id, motivo: 'depósito rechazado' }, e.ctx)
        assert.equal(await texto(e.B, IVA_RETENIDO), '0.00')
        assert.deepEqual(await declaradas(e.B, esteMes, 'iva'), [
            ['registro', '45.00'],
            ['anulacion', '-45.00'],
        ])
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('pareja con retención IVA + ISR y solo ISR (opcional simplificado): recibir una, anular el pago con la otra pendiente', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        await regimen(e.ctx, e.C, 'opcional_simplificado')
        await afirmarLibro(assert, [e.B, e.C])

        const ambos = await clienteQueRetiene(e.ctx, true, true)
        const fAmbos = await factura(e.C, ambos)
        const uno = await lineaDeExtracto(e, e.C, '2630.00')
        const s = await sugerenciasDeExtracto(uno.extractoId, null)
        assert.equal(s.lineas[0]!.nivel, 'con_retencion')
        const r1 = await new ConciliarConRetencion().execute(
            { linea_id: uno.lineaId, factura_id: fAmbos },
            e.ctx,
        )
        assert.lengthOf(r1.por_recibir, 2)
        assert.equal(await texto(e.C, IVA_RETENIDO), '45.00')
        assert.equal(await texto(e.C, ISR_RETENIDO), '125.00')
        await afirmarLibro(assert, [e.B, e.C])

        const soloIsr = await clienteQueRetiene(e.ctx, false, true)
        const fIsr = await factura(e.C, soloIsr)
        const dos = await lineaDeExtracto(e, e.C, '2675.00')
        await new ConciliarConRetencion().execute({ linea_id: dos.lineaId, factura_id: fIsr }, e.ctx)
        assert.equal(await texto(e.C, ISR_RETENIDO), '250.00')
        await afirmarLibro(assert, [e.B, e.C])

        // llega solo la de ISR del primer pago
        const pendientes = (await db
            .from('ledger.constancias_por_recibir')
            .where('pago_id', r1.pago_id)
            .orderBy('id')
            .select('id', 'impuesto')) as Array<{ id: number; impuesto: string }>
        const isr = pendientes.find((p) => p.impuesto === 'isr')!
        await new MarcarConstanciaRecibida().execute(
            { por_recibir_id: isr.id, numero: unico('ISR-AU') },
            e.ctx,
        )
        assert.deepEqual(await declaradas(e.C, hoyGuatemala().slice(0, 7), 'isr'), [['registro', '125.00']])
        assert.deepEqual(await declaradas(e.C, hoyGuatemala().slice(0, 7), 'iva'), [])
        await afirmarLibro(assert, [e.B, e.C])

        // anular el pago: la recibida se revierte, la pendiente sale de 1.1.05
        await new AnularPago().execute({ pago_id: r1.pago_id, motivo: 'error del banco' }, e.ctx)
        assert.equal(await texto(e.C, IVA_RETENIDO), '0.00')
        assert.equal(await texto(e.C, ISR_RETENIDO), '125.00')
        assert.deepEqual(await declaradas(e.C, hoyGuatemala().slice(0, 7), 'isr'), [
            ['registro', '125.00'],
            ['anulacion', '-125.00'],
        ])
        await afirmarLibro(assert, [e.B, e.C])
        const tarde = await errorDe(
            new MarcarConstanciaRecibida().execute(
                { por_recibir_id: pendientes.find((p) => p.impuesto === 'iva')!.id, numero: 'X-AU' },
                e.ctx,
            ),
        )
        assert.equal(tarde.codigo, 'pago_anulado')
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('cobro en caja con IVA por recibir: el esperado del turno no cuenta lo retenido; recibida después del cierre', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const clienteId = await clienteQueRetiene(e.ctx, true, false)
        const facturaId = await factura(e.B, clienteId)
        const cajaId = e.cajas.get(e.B)!
        const pago = await new RegistrarPago().execute(
            {
                cliente_id: clienteId,
                metodo: 'caja',
                monto: '2755.00',
                caja_id: cajaId,
                facturas: [facturaId],
                retenciones_por_recibir: [{ codigo: 'RET_IVA_ESP', monto: '45.00' }],
            },
            e.ctx,
        )
        assert.equal(pago.monto, '2800.00')
        await afirmarLibro(assert, [e.B, e.C])
        // fondo 100 + 2,755 en efectivo (los 45 son la retención, no entran a la caja)
        const turno = await new CerrarCaja().execute({ caja_id: cajaId, contado: '2855.00' }, e.ctx)
        assert.equal(turno.esperado, '2855.00')
        await afirmarLibro(assert, [e.B, e.C])
        await new MarcarConstanciaRecibida().execute(
            { por_recibir_id: pago.por_recibir[0]!.id, numero: unico('CR-CAJA') },
            e.ctx,
        )
        assert.equal(await texto(e.B, IVA_RETENIDO), '45.00')
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('pequeño contribuyente: sin pareja con retención; el cobro completo cuadra sin tocar 1.1.05', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        await regimen(e.ctx, e.B, 'pequeno_contribuyente')
        const clienteId = await clienteQueRetiene(e.ctx, true, true)
        const facturaId = await factura(e.B, clienteId)
        const { extractoId, lineaId } = await lineaDeExtracto(e, e.B, '2755.00')
        const s = await sugerenciasDeExtracto(extractoId, null)
        assert.notEqual(s.lineas[0]!.nivel, 'con_retencion')
        assert.deepEqual(s.lineas[0]!.con_retencion, [])
        const error = await errorDe(
            new ConciliarConRetencion().execute({ linea_id: lineaId, factura_id: facturaId }, e.ctx),
        )
        assert.equal(error.codigo, 'sin_pareja_con_retencion')
        const f = (await db
            .from('billing.facturas')
            .where('id', facturaId)
            .select('total')
            .firstOrFail()) as {
            total: string
        }
        await new RegistrarPago().execute(
            {
                cliente_id: clienteId,
                metodo: 'deposito',
                monto: f.total,
                referencia: unico('AU10-PC'),
                cuenta_bancaria_id: e.banco.get(e.B)!.id,
                facturas: [facturaId],
            },
            e.ctx,
        )
        assert.equal(await texto(e.B, IVA_RETENIDO), '0.00')
        await afirmarLibro(assert, [e.B, e.C])
    })
})
