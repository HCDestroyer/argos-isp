import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { errorDe, saldoCuenta, servicioEn } from '#tests/contabilidad/ayudas_contabilidad'
import { prepararEmpresasGt, type EmpresasGt } from '#tests/ledger/ayudas_bancos'
import { generar } from '#tests/billing/ayudas_billing'
import { crearClienteFila } from '#tests/core/fabricas'
import type { ContextoAccion } from '#shared/contexto'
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
import { listarPorRecibir } from '#ledger/constancias'
import { avisosCierre } from '#ledger/checks'
import { retencionesDelMes } from '#fiscal/declaraciones'
import { hoyGuatemala } from '#ledger/fechas'
import { dec } from '#ledger/dinero'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { CUENTAS } from '#ledger/plan_cuentas'

/**
 * B10 del plan de contabilidad (§5.8, decisión N6 del PM): conciliación con retenciones. Para cada
 * factura pendiente de un cliente con perfil fiscal, lo que debe llegar al banco es total − retención
 * de IVA − retención de ISR; la línea que coincide es «pareja con retención». Al aceptarla, el pago
 * deja la factura pagada completa y la constancia «por recibir» (fuera de la declaración) hasta que
 * llega. Debe = Haber y 1.1.05/1.1.06 cuadradas con sus documentos en cada paso.
 */

const IVA_RETENIDO = CUENTAS_GT.IVA_RETENIDO_CLIENTES
const ISR_RETENIDO = CUENTAS_GT.ISR_RETENIDO_CLIENTES

async function regimen(ctx: ContextoAccion, empresaId: number, valor: string) {
    await new CambiarRegimen().execute(
        {
            empresa_id: empresaId,
            regimen: valor,
            vigente_desde: '2014-01-01',
            motivo: 'Inscripción (prueba)',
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

async function extracto(e: EmpresasGt, empresaId: number, monto: string, referencia: string) {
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
            lineas: [{ fecha: hoy, descripcion: 'DEPOSITO CLIENTE', monto, referencia }],
        },
        e.ctx,
    )
    const [linea] = await lineasDeExtracto(ext.id)
    return { extractoId: ext.id, lineaId: Number(linea!.id) }
}

async function sugerencia(extractoId: number) {
    const s = await sugerenciasDeExtracto(extractoId, null)
    return s.lineas[0]!
}

async function facturaPagada(id: number) {
    const f = (await db.from('billing.facturas').where('id', id).select('total', 'pagado').firstOrFail()) as {
        total: string
        pagado: string
    }
    return [f.total, f.pagado]
}

async function saldo(empresaId: number, cuenta: string) {
    const valor = await saldoCuenta(empresaId, cuenta)
    return dec(valor).toFixed(2)
}

/** Debe = Haber; 1.1.05 y 1.1.06 = constancias recibidas + por recibir de pagos vigentes. */
async function cuadra(assert: { equal: (a: unknown, b: unknown, m?: string) => void }, empresaId: number) {
    const { rows } = (await db.rawQuery(
        `SELECT count(*)::int AS n FROM (
             SELECT a.id FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
              WHERE a.empresa_id = ? GROUP BY a.id HAVING sum(m.debe) <> sum(m.haber)) x`,
        [empresaId],
    )) as { rows: Array<{ n: number }> }
    assert.equal(rows[0]!.n, 0, 'asientos descuadrados')
    for (const [impuesto, cuenta] of [
        ['iva', IVA_RETENIDO],
        ['isr', ISR_RETENIDO],
    ] as const) {
        const { rows: docs } = (await db.rawQuery(
            `SELECT (coalesce((SELECT sum(k.monto) FROM ledger.constancias_retencion k JOIN billing.pagos p ON p.id = k.pago_id
                                WHERE k.empresa_id = ? AND k.direccion = 'recibida' AND k.impuesto = ? AND p.estado <> 'anulado'), 0)
                   + coalesce((SELECT sum(k.monto) FROM ledger.constancias_por_recibir k JOIN billing.pagos p ON p.id = k.pago_id
                                WHERE k.empresa_id = ? AND k.impuesto = ? AND p.estado <> 'anulado'
                                  AND NOT EXISTS (SELECT 1 FROM ledger.constancias_por_recibir_recepciones r WHERE r.por_recibir_id = k.id)), 0)
                   )::numeric(14,2)::text AS total`,
            [empresaId, impuesto, empresaId, impuesto],
        )) as { rows: Array<{ total: string }> }
        assert.equal(await saldo(empresaId, cuenta), docs[0]!.total, `${cuenta} = constancias`)
    }
}

/** Σ con signo de las etiquetas de una cuadrícula en la empresa (lo que suma la declaración). */
async function etiqueta(empresaId: number, cuadricula: string) {
    const { rows } = (await db.rawQuery(
        `SELECT coalesce(sum(CASE WHEN left(m.cuadricula, 1) = '+' THEN 1 ELSE -1 END * (m.debe + m.haber)), 0)::numeric(14,2)::text AS total
           FROM ledger.movimientos m JOIN ledger.asientos a ON a.id = m.asiento_id
          WHERE a.empresa_id = ? AND substr(m.cuadricula, 2) = ?`,
        [empresaId, cuadricula],
    )) as { rows: Array<{ total: string }> }
    return rows[0]!.total
}

async function declaradas(empresaId: number, impuesto: 'iva' | 'isr') {
    const hoy = hoyGuatemala()
    const filas = await retencionesDelMes(db.connection(), empresaId, `${hoy.slice(0, 7)}-01`, hoy, impuesto)
    return filas.map((f) => [f.estado, f.iva])
}

test.group('B10 · conciliación con retenciones y constancias por recibir', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('IVA: pareja con retención, pago completo con constancia por recibir, recibida y anulación', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const clienteId = await clienteQueRetiene(e.ctx, true, false)
        const facturaId = await factura(e.B, clienteId)
        const { extractoId, lineaId } = await extracto(e, e.B, '2755.00', 'BOL-RET-1')

        const s = await sugerencia(extractoId)
        assert.equal(s.nivel, 'con_retencion')
        assert.deepEqual(
            s.con_retencion.map((p) => [
                p.factura_id,
                p.pendiente,
                p.retencion_iva,
                p.retencion_isr,
                p.a_recibir,
            ]),
            [[facturaId, '2800.00', '45.00', '0.00', '2755.00']],
        )
        assert.deepEqual(s.con_retencion[0]!.retenciones, [
            { impuesto: 'iva', codigo: 'RET_IVA_ESP', base: '300.00', tasa: '15.00', monto: '45.00' },
        ])
        // número, qué se facturó y la fecha (pedido de A4 para la tarjeta de la pareja)
        const emitida = await db
            .from('billing.facturas')
            .where('id', facturaId)
            .select('emitida_en')
            .firstOrFail()
        assert.containSubset(s.con_retencion[0], {
            fel_serie: null,
            fel_numero: null,
            emitida: hoyGuatemala(new Date(emitida.emitida_en)),
            total: '2800.00',
        })
        const conceptos = await db
            .from('billing.facturas_lineas')
            .where('factura_id', facturaId)
            .orderBy('id')
            .select('concepto')
        assert.equal(
            s.con_retencion[0]!.descripcion,
            conceptos.length > 1
                ? `${conceptos[0].concepto} y ${conceptos.length - 1} más`
                : conceptos[0].concepto,
        )

        const resultado = await new ConciliarConRetencion().execute(
            { linea_id: lineaId, factura_id: facturaId },
            e.ctx,
        )
        assert.lengthOf(resultado.por_recibir, 1)
        assert.deepEqual(await facturaPagada(facturaId), ['2800.00', '2800.00'])
        const pago = (await db
            .from('billing.pagos')
            .where('id', resultado.pago_id)
            .select('monto', 'retenido', 'metodo', 'referencia')
            .firstOrFail()) as { monto: string; retenido: string; metodo: string; referencia: string }
        assert.deepEqual(pago, {
            monto: '2800.00',
            retenido: '45.00',
            metodo: 'deposito',
            referencia: 'BOL-RET-1',
        })
        // la retención por recibir va a 1.1.05 sin etiqueta: no entra a la declaración
        const partidas = (await db
            .from('ledger.movimientos as m')
            .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
            .join('ledger.cuentas as c', 'c.id', 'm.cuenta_id')
            .where({ 'a.origen_tipo': 'pago', 'a.origen_id': resultado.pago_id })
            .orderBy('m.id')
            .select('c.codigo', 'm.debe', 'm.haber', 'm.cuadricula')) as Array<{
            codigo: string
            debe: string
            haber: string
            cuadricula: string | null
        }>
        assert.deepEqual(
            partidas.map((p) => [p.codigo, p.debe, p.haber, p.cuadricula]),
            [
                [e.banco.get(e.B)!.codigo, '2755.00', '0.00', null],
                [IVA_RETENIDO, '45.00', '0.00', null],
                [CUENTAS.CXC_CLIENTES, '0.00', '2800.00', null],
            ],
        )
        const despues = await sugerenciasDeExtracto(extractoId, null)
        assert.equal(despues.resumen.conciliadas, 1)
        assert.equal(await etiqueta(e.B, 'RET_IVA_REC'), '0.00')
        assert.deepEqual(await declaradas(e.B, 'iva'), [])
        await cuadra(assert, e.B)

        // lista «por recibir» y aviso del cierre
        const lista = await listarPorRecibir({}, [e.B])
        assert.deepEqual(
            lista.data.map((k) => [k.id, k.pago_id, k.factura_id, k.impuesto, k.monto, k.estado]),
            [[resultado.por_recibir[0], resultado.pago_id, facturaId, 'iva', '45.00', 'por_recibir']],
        )
        const periodo = `${hoyGuatemala().slice(0, 7)}-01`
        const [aviso] = await avisosCierre(db.connection(), e.B, 'mensual', periodo)
        assert.deepInclude(aviso!, { clave: 'constancias_pendientes', cantidad: 1 })
        assert.deepInclude(aviso!.detalle, { iva: '45.00', isr: '0.00' })
        // por la fecha contable del pago: el cierre del mes anterior no la ve
        const anterior = new Date(`${periodo}T00:00:00Z`)
        anterior.setUTCMonth(anterior.getUTCMonth() - 1)
        const [avisoAnterior] = await avisosCierre(
            db.connection(),
            e.B,
            'mensual',
            anterior.toISOString().slice(0, 10),
        )
        assert.equal(avisoAnterior!.cantidad, 0)
        const evento = (await db
            .from('audit.outbox')
            .where('evento', 'constancia.por_recibir')
            .whereRaw(`(payload->>'pago_id')::bigint = ?`, [resultado.pago_id])
            .select('payload')
            .firstOrFail()) as { payload: Record<string, unknown> }
        assert.deepInclude(evento.payload, { factura_id: facturaId, impuesto: 'iva', monto: '45.00' })

        // llega la constancia: entra a la declaración del mes de recepción
        const recibida = await new MarcarConstanciaRecibida().execute(
            { por_recibir_id: resultado.por_recibir[0]!, numero: 'cr-778' },
            e.ctx,
        )
        assert.deepInclude(recibida, { estado: 'recibida', numero: 'CR-778' })
        assert.equal(await etiqueta(e.B, 'RET_IVA_REC'), '45.00')
        assert.deepEqual(await declaradas(e.B, 'iva'), [['registro', '45.00']])
        const [sinAviso] = await avisosCierre(db.connection(), e.B, 'mensual', periodo)
        assert.equal(sinAviso!.cantidad, 0)
        const otraVez = await errorDe(
            new MarcarConstanciaRecibida().execute(
                { por_recibir_id: resultado.por_recibir[0]!, numero: 'CR-779' },
                e.ctx,
            ),
        )
        assert.equal(otraVez.codigo, 'constancia_ya_recibida')
        await cuadra(assert, e.B)

        // anular el pago revierte también la etiqueta de la constancia recibida
        await new AnularPago().execute({ pago_id: resultado.pago_id, motivo: 'depósito rechazado' }, e.ctx)
        assert.equal(await etiqueta(e.B, 'RET_IVA_REC'), '0.00')
        assert.deepEqual(await declaradas(e.B, 'iva'), [
            ['registro', '45.00'],
            ['anulacion', '-45.00'],
        ])
        assert.equal(await saldo(e.B, IVA_RETENIDO), '0.00')
        await cuadra(assert, e.B)
    })

    test('IVA e ISR (régimen opcional simplificado) y solo ISR; anular un pago con constancias pendientes', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        await regimen(e.ctx, e.C, 'opcional_simplificado')
        const ambos = await clienteQueRetiene(e.ctx, true, true)
        const fAmbos = await factura(e.C, ambos)
        const uno = await extracto(e, e.C, '2630.00', 'BOL-RET-2')
        const s = await sugerencia(uno.extractoId)
        assert.equal(s.nivel, 'con_retencion')
        assert.deepEqual(
            s.con_retencion.map((p) => [p.retencion_iva, p.retencion_isr, p.a_recibir]),
            [['45.00', '125.00', '2630.00']],
        )
        const r1 = await new ConciliarConRetencion().execute(
            { linea_id: uno.lineaId, factura_id: fAmbos },
            e.ctx,
        )
        assert.lengthOf(r1.por_recibir, 2)
        assert.deepEqual(await facturaPagada(fAmbos), ['2800.00', '2800.00'])
        assert.equal(await saldo(e.C, IVA_RETENIDO), '45.00')
        assert.equal(await saldo(e.C, ISR_RETENIDO), '125.00')
        await cuadra(assert, e.C)

        const soloIsr = await clienteQueRetiene(e.ctx, false, true)
        const fIsr = await factura(e.C, soloIsr)
        const dos = await extracto(e, e.C, '2675.00', 'BOL-RET-3')
        const s2 = await sugerencia(dos.extractoId)
        assert.equal(s2.nivel, 'con_retencion')
        assert.deepEqual(
            s2.con_retencion.map((p) => [p.factura_id, p.retencion_iva, p.retencion_isr]),
            [[fIsr, '0.00', '125.00']],
        )
        // pedir otra factura que no cuadra con la línea
        const noCuadra = await errorDe(
            new ConciliarConRetencion().execute({ linea_id: dos.lineaId, factura_id: fAmbos }, e.ctx),
        )
        assert.equal(noCuadra.codigo, 'sin_pareja_con_retencion')
        await new ConciliarConRetencion().execute({ linea_id: dos.lineaId, factura_id: fIsr }, e.ctx)
        assert.equal(await saldo(e.C, ISR_RETENIDO), '250.00')
        await cuadra(assert, e.C)

        // anular un pago con constancias aún por recibir: salen de la lista y de 1.1.05/1.1.06
        await new AnularPago().execute({ pago_id: r1.pago_id, motivo: 'error del banco' }, e.ctx)
        const pendientes = await listarPorRecibir({}, [e.C])
        assert.deepEqual(
            pendientes.data.map((k) => k.impuesto),
            ['isr'],
        )
        const anuladas = await listarPorRecibir({ estado: 'anulada' }, [e.C])
        assert.lengthOf(anuladas.data, 2)
        const tarde = await errorDe(
            new MarcarConstanciaRecibida().execute(
                { por_recibir_id: r1.por_recibir[0]!, numero: 'X-1' },
                e.ctx,
            ),
        )
        assert.equal(tarde.codigo, 'pago_anulado')
        assert.equal(await saldo(e.C, ISR_RETENIDO), '125.00')
        await cuadra(assert, e.C)
    })

    test('pequeño contribuyente: no hay retención de IVA ni sugerencia con retención', async ({ assert }) => {
        const e = await prepararEmpresasGt()
        await regimen(e.ctx, e.B, 'pequeno_contribuyente')
        const clienteId = await clienteQueRetiene(e.ctx, true, true)
        const facturaId = await factura(e.B, clienteId)
        const { extractoId, lineaId } = await extracto(e, e.B, '2755.00', 'BOL-PC')
        const s = await sugerencia(extractoId)
        assert.notEqual(s.nivel, 'con_retencion')
        assert.deepEqual(s.con_retencion, [])
        const error = await errorDe(
            new ConciliarConRetencion().execute({ linea_id: lineaId, factura_id: facturaId }, e.ctx),
        )
        assert.equal(error.codigo, 'sin_pareja_con_retencion')
    })

    test('rutas: pago con retención por recibir, lista, recibir, conciliar con retención y aviso del cierre', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const cabecera = { 'X-Empresa-Id': String(e.B) }
        const clienteId = await clienteQueRetiene(e.ctx, true, false)
        const directa = await factura(e.B, clienteId)
        // en el cobro: el cliente pagó 2755 y su constancia de IVA llega después
        // en caja: así el banco no tiene un movimiento de 2755 que compita con la línea de abajo
        const pago = await new RegistrarPago().execute(
            {
                cliente_id: clienteId,
                metodo: 'caja',
                monto: '2755.00',
                caja_id: e.cajas.get(e.B)!,
                facturas: [directa],
                retenciones_por_recibir: [{ codigo: 'RET_IVA_ESP', monto: '45.00' }],
            },
            e.ctx,
        )
        assert.deepEqual(
            pago.por_recibir.map((p) => [p.impuesto, p.monto]),
            [['iva', '45.00']],
        )
        assert.deepEqual(await facturaPagada(directa), ['2800.00', '2800.00'])
        const repetida = await errorDe(
            new RegistrarPago().execute(
                {
                    cliente_id: clienteId,
                    metodo: 'deposito',
                    monto: '10.00',
                    referencia: unico('DEP'),
                    cuenta_bancaria_id: e.banco.get(e.B)!.id,
                    retenciones: [{ codigo: 'RET_IVA_ESP', numero: 'A-1', monto: '1.00' }],
                    retenciones_por_recibir: [{ codigo: 'RET_IVA_ESP', monto: '1.00' }],
                },
                e.ctx,
            ),
        )
        assert.include(repetida.reglas, 'repetido')

        const lista = await estado(
            client.get('/api/v1/constancias/por-recibir').bearerToken(e.token).headers(cabecera),
            200,
        )
        assert.deepEqual(
            lista.body().data.map((k: { pago_id: number }) => k.pago_id),
            [pago.id],
        )
        const recibir = await estado(
            client
                .post(`/api/v1/constancias/por-recibir/${pago.por_recibir[0]!.id}/recibir`)
                .bearerToken(e.token)
                .headers(cabecera)
                .header('Idempotency-Key', unico('rec'))
                .json({ numero: 'K-55' }),
            200,
        )
        assert.equal(recibir.body().estado, 'recibida')

        const otra = await factura(e.B, clienteId)
        const { extractoId, lineaId } = await extracto(e, e.B, '2755.00', unico('BOL'))
        const sugerencias = await estado(
            client
                .get(`/api/v1/bancos/extractos/${extractoId}/sugerencias`)
                .bearerToken(e.token)
                .headers(cabecera),
            200,
        )
        assert.equal(sugerencias.body().lineas[0].nivel, 'con_retencion')
        assert.equal(sugerencias.body().resumen.con_retencion, 1)
        const conciliada = await estado(
            client
                .post(`/api/v1/bancos/extractos/lineas/${lineaId}/conciliar-con-retencion`)
                .bearerToken(e.token)
                .headers(cabecera)
                .header('Idempotency-Key', unico('cr'))
                .json({ factura_id: otra }),
            201,
        )
        assert.lengthOf(conciliada.body().por_recibir, 1)
        const periodo = hoyGuatemala().slice(0, 7)
        const checks = await estado(
            client
                .get(`/api/v1/libro/cierres/mensual/${periodo}/checks`)
                .bearerToken(e.token)
                .headers(cabecera),
            200,
        )
        assert.deepInclude(checks.body().avisos[0], { clave: 'constancias_pendientes', cantidad: 1 })
        await cuadra(assert, e.B)
    })
})
