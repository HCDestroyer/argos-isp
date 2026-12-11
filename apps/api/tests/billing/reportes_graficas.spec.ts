import { test } from '@japa/runner'
import { estado, soloEmpresaPrincipal } from '#tests/ayudas'
import { unicoBd } from '#tests/billing/ayudas_billing'
import { prepararEmpresasGt } from '#tests/ledger/ayudas_bancos'
import { haceMeses, proveedorEn } from '#tests/ledger/ayudas_compras'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import { cuadreCompras } from '#fiscal/libros'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'
import RegistrarCompra from '#ledger/actions/registrar_compra'
import AnularCompra from '#ledger/actions/anular_compra'
import { CUENTAS } from '#ledger/plan_cuentas'
import { CERO, aTexto, dec } from '#ledger/dinero'
import type { ContextoAccion } from '#shared/contexto'

/**
 * Datos para las gráficas de los reportes (PM, 11 dic 2026; tablero `GraficasConta`):
 * `GET /libro/estado-resultados?agrupar=mes` (ingresos, gastos y resultado de cada mes) y el IVA de
 * compras (crédito fiscal) y el saldo débito − crédito en el reporte `iva`. Cada prueba usa sus propias
 * empresas: los números se comparan exactos y contra el libro.
 */

const mes = (fecha: string) => fecha.slice(0, 7)

/** Asiento de ajuste en el banco de la empresa: ingreso (con IVA opcional) o gasto. */
async function ajuste(
    ctx: ContextoAccion,
    empresaId: number,
    banco: number,
    fecha: string,
    tipo: 'ingreso' | 'gasto',
    monto: string,
    iva = '0.00',
) {
    const total = aTexto(dec(monto).plus(dec(iva)))
    const movimientos =
        tipo === 'ingreso'
            ? [
                  { cuenta: banco, debe: total },
                  { cuenta: CUENTAS.INGRESOS_INTERNET, haber: monto },
                  ...(dec(iva).isZero() ? [] : [{ cuenta: CUENTAS.IVA_DEBITO, haber: iva }]),
              ]
            : [
                  { cuenta: CUENTAS.GASTO_ENERGIA, debe: monto },
                  { cuenta: banco, haber: monto },
              ]
    await new RegistrarAsiento().execute(
        {
            empresa_id: empresaId,
            fecha,
            descripcion: await unicoBd(`Ajuste ${tipo}`),
            origen_tipo: 'ajuste',
            movimientos,
        },
        ctx,
    )
}

interface MesResultado {
    periodo: string
    ingresos: string
    gastos: string
    resultado: string
}

test.group('billing · reportes para gráficas', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('estado de resultados por mes: 12 meses, meses en cero, Σ meses = totales, solo la empresa activa', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const bancoB = e.banco.get(e.B)!.cuenta_id
        const bancoC = e.banco.get(e.C)!.cuenta_id
        const hace2 = haceMeses(2, 10)
        const este = haceMeses(0)
        await ajuste(e.ctx, e.B, bancoB, hace2, 'ingreso', '500.00')
        await ajuste(e.ctx, e.B, bancoB, este, 'ingreso', '300.10')
        await ajuste(e.ctx, e.B, bancoB, este, 'gasto', '200.05')
        await ajuste(e.ctx, e.B, bancoB, haceMeses(1, 5), 'gasto', '50.00')
        // otra empresa: no aparece en la de B
        await ajuste(e.ctx, e.C, bancoC, este, 'ingreso', '1000.00')

        const r = await estado(
            client
                .get('/api/v1/libro/estado-resultados')
                .qs({ agrupar: 'mes' })
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        const cuerpo = r.body()
        assert.equal(cuerpo.agrupar, 'mes')
        assert.equal(cuerpo.desde, haceMeses(11))
        assert.deepEqual(
            cuerpo.empresas.map((s: { empresa_id: number }) => s.empresa_id),
            [e.B],
        )
        const meses: MesResultado[] = cuerpo.total.meses
        assert.lengthOf(meses, 12)
        assert.equal(meses[0]!.periodo, mes(haceMeses(11)))
        assert.equal(meses[11]!.periodo, mes(este))
        const porMes = new Map(meses.map((m) => [m.periodo, m]))
        assert.deepEqual(porMes.get(mes(hace2)), {
            periodo: mes(hace2),
            ingresos: '500.00',
            gastos: '0.00',
            resultado: '500.00',
        })
        assert.deepEqual(porMes.get(mes(haceMeses(1))), {
            periodo: mes(haceMeses(1)),
            ingresos: '0.00',
            gastos: '50.00',
            resultado: '-50.00',
        })
        assert.deepEqual(porMes.get(mes(este)), {
            periodo: mes(este),
            ingresos: '300.10',
            gastos: '200.05',
            resultado: '100.05',
        })
        assert.deepEqual(porMes.get(mes(haceMeses(5))), {
            periodo: mes(haceMeses(5)),
            ingresos: '0.00',
            gastos: '0.00',
            resultado: '0.00',
        })
        // Σ meses = totales del rango, en la sección y en el total
        for (const clave of ['ingresos', 'gastos', 'resultado'] as const) {
            const suma = meses.reduce((s, m) => s.plus(dec(m[clave])), CERO)
            assert.equal(aTexto(suma), cuerpo.total.totales[clave], clave)
        }
        assert.deepEqual(cuerpo.empresas[0].meses, meses)
        assert.equal(cuerpo.total.totales.resultado, '550.05')

        // rango pedido: solo esos meses
        const rango = await estado(
            client
                .get('/api/v1/libro/estado-resultados')
                .qs({ agrupar: 'mes', desde: haceMeses(2), hasta: este })
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.deepEqual(
            rango.body().total.meses.map((m: MesResultado) => m.periodo),
            [mes(hace2), mes(haceMeses(1)), mes(este)],
        )

        // sin agrupar: la respuesta de siempre, sin `meses` ni `agrupar`
        const simple = await estado(
            client
                .get('/api/v1/libro/estado-resultados')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.notProperty(simple.body(), 'agrupar')
        assert.notProperty(simple.body().total, 'meses')
        assert.equal(simple.body().total.totales.resultado, '100.05')

        // valor no permitido: 422
        await estado(
            client
                .get('/api/v1/libro/estado-resultados')
                .qs({ agrupar: 'dia' })
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            422,
        )
        await afirmarLibro(assert, [e.B, e.C])
    })

    test('IVA: crédito fiscal de compras por mes y saldo débito − crédito, cuadrado con el libro de compras', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const bancoB = e.banco.get(e.B)!.cuenta_id
        const proveedor = await proveedorEn(e.B, e.ctx, { dias_credito: 30 })
        const compra = (fecha: string, total: string) =>
            new RegistrarCompra().execute(
                {
                    proveedor_id: proveedor.id,
                    tipo_documento: 'FACT',
                    serie: 'G',
                    numero: `${Date.now()}${Math.floor(Math.random() * 1000)}`,
                    fecha_documento: fecha,
                    condicion: 'credito',
                    lineas: [{ descripcion: 'Tránsito', tipo: 'servicio', categoria: 'transito', total }],
                },
                e.ctx,
            )
        const este = haceMeses(0)
        const anterior = haceMeses(1, 15)
        // mes actual: venta con IVA 24.00 y compras con IVA 120.00 (una anulada de 12.00)
        await ajuste(e.ctx, e.B, bancoB, este, 'ingreso', '200.00', '24.00')
        await compra(este, '1120.00')
        const anulada = await compra(este, '112.00')
        await new AnularCompra().execute({ compra_id: anulada.id, motivo: 'duplicada' }, e.ctx)
        // mes anterior: solo una compra (la fila sale con las ventas en cero)
        await compra(anterior, '560.00')

        const r = await estado(
            client
                .get('/api/v1/reportes/iva')
                .qs({ desde: haceMeses(1) })
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        const cuerpo = r.body()
        const claves = cuerpo.columnas.map((c: { clave: string }) => c.clave)
        // los campos de siempre siguen y los nuevos van al final
        assert.includeMembers(claves, ['iva_facturado', 'iva_neto', 'iva_libro'])
        assert.deepEqual(claves.slice(-3), ['compras', 'iva_credito', 'iva_saldo'])
        const filas = new Map(cuerpo.filas.map((f: Record<string, unknown>) => [f.periodo, f]))
        const actual = filas.get(mes(este)) as Record<string, unknown>
        assert.equal(actual.iva_facturado, '24.00')
        assert.equal(actual.iva_neto, '24.00')
        assert.equal(actual.iva_libro, '24.00')
        // 120.00 + 12.00 − 12.00 de la anulación (el reverso es del mismo mes)
        assert.equal(actual.iva_credito, '120.00')
        assert.equal(actual.compras, 2)
        assert.equal(actual.iva_saldo, '-96.00')
        const previo = filas.get(mes(anterior)) as Record<string, unknown>
        assert.equal(previo.facturas, 0)
        assert.equal(previo.iva_facturado, '0.00')
        assert.equal(previo.iva_neto, '0.00')
        assert.equal(previo.iva_credito, '60.00')
        assert.equal(previo.compras, 1)
        assert.equal(previo.iva_saldo, '-60.00')
        assert.deepEqual(
            cuerpo.filas.map((f: { periodo: string }) => f.periodo),
            [mes(anterior), mes(este)],
        )
        assert.equal(cuerpo.totales.iva_credito, '180.00')
        assert.equal(cuerpo.totales.iva_saldo, '-156.00')

        // el crédito de cada mes es el del libro de compras (cuadre contra 1.1.04)
        const cuadre = await cuadreCompras(e.B, { desde: haceMeses(1), hasta: este })
        for (const c of cuadre) {
            assert.isTrue(c.cuadra)
            assert.equal((filas.get(c.periodo) as Record<string, unknown>).iva_credito, c.libro)
        }

        // CSV con las columnas nuevas
        const csv = await estado(
            client
                .get('/api/v1/reportes/iva')
                .qs({ desde: haceMeses(1), formato: 'csv' })
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.include(csv.text(), 'IVA de compras (crédito fiscal)')
        await afirmarLibro(assert, [e.B, e.C])
    })
})
