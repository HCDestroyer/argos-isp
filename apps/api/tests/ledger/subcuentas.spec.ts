import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import CrearCuenta from '#ledger/actions/crear_cuenta'
import DesactivarCuenta, { ReactivarCuenta } from '#ledger/actions/desactivar_cuenta'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'
import { listarCuentas } from '#ledger/consultas'
import { errorDe } from '#tests/contabilidad/ayudas_contabilidad'
import { prepararEmpresasGt } from '#tests/ledger/ayudas_bancos'

/**
 * B7 del plan de contabilidad (decisión 11 del PM): subcuentas de gasto e ingreso creadas por
 * contabilidad; se desactivan, no se borran.
 */

async function idDe(codigo: string): Promise<number> {
    const fila = await db.from('ledger.cuentas').where('codigo', codigo).select('id').firstOrFail()
    return Number(fila.id)
}

test.group('B7 · subcuentas de gasto e ingreso', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('crea en un grupo de gastos con el siguiente número; solo su empresa la ve; reglas del padre', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const grupo = await idDe('5.2')
        const cuenta = await new CrearCuenta().execute(
            {
                padre_id: grupo,
                nombre: 'Mantenimiento de torres',
                empresa_id: e.B,
                categoria_fiscal: 'deducible',
            },
            e.ctx,
        )
        assert.match(cuenta.codigo, /^5\.2\.\d{2}$/)
        assert.notEqual(cuenta.codigo, '5.2.99')
        assert.containSubset(cuenta, {
            tipo: 'gasto',
            imputable: true,
            activa: true,
            empresa_id: e.B,
            categoria_fiscal: 'deducible',
        })
        const cuentasB = await listarCuentas([e.B])
        const deB = cuentasB.map((c) => c.codigo)
        const cuentasC = await listarCuentas([e.C])
        const deC = cuentasC.map((c) => c.codigo)
        assert.include(deB, cuenta.codigo)
        assert.notInclude(deC, cuenta.codigo)

        const repetida = await errorDe(
            new CrearCuenta().execute(
                { padre_id: grupo, nombre: 'mantenimiento de torres', empresa_id: e.B },
                e.ctx,
            ),
        )
        assert.deepEqual([repetida.status, repetida.codigo], [409, 'cuenta_duplicada'])
        // C puede tener una con el mismo nombre: no ve la de B
        const deOtra = await new CrearCuenta().execute(
            { padre_id: grupo, nombre: 'Mantenimiento de torres', empresa_id: e.C },
            e.ctx,
        )
        assert.notEqual(deOtra.codigo, cuenta.codigo)

        for (const codigo of ['5.2.01', '5', '1.1', '5.7']) {
            const error = await errorDe(
                new CrearCuenta().execute(
                    { padre_id: await idDe(codigo), nombre: 'Prueba', empresa_id: e.B },
                    e.ctx,
                ),
            )
            assert.deepEqual([error.status, error.codigo], [422, 'padre_no_admite_subcuentas'], codigo)
        }
        const ingresoConCategoria = await errorDe(
            new CrearCuenta().execute(
                {
                    padre_id: await idDe('4.1'),
                    nombre: 'Venta de equipos',
                    empresa_id: e.B,
                    categoria_fiscal: 'deducible',
                },
                e.ctx,
            ),
        )
        assert.equal(ingresoConCategoria.status, 422)
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'cuenta', entidad_id: cuenta.id })
            .first()
        assert.exists(cambio)
    })

    test('desactivar exige saldo cero; inactiva no recibe asientos; reactivar; las del sistema no', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const cuenta = await new CrearCuenta().execute(
            { padre_id: await idDe('5.2'), nombre: 'Combustible de la cuadrilla', empresa_id: e.B },
            e.ctx,
        )
        const gasto = (monto: string, inverso = false) =>
            new RegistrarAsiento().execute(
                {
                    empresa_id: e.B,
                    descripcion: 'B7: gasto de prueba',
                    origen_tipo: 'ajuste',
                    movimientos: inverso
                        ? [
                              { cuenta: '1.1.02.01', debe: monto },
                              { cuenta: cuenta.codigo, haber: monto },
                          ]
                        : [
                              { cuenta: cuenta.codigo, debe: monto },
                              { cuenta: '1.1.02.01', haber: monto },
                          ],
                },
                e.ctx,
            )
        const plan = async () => listarCuentas([e.B])
        const antes = await plan()
        const nueva = antes.find((c) => c.id === cuenta.id)!
        assert.deepEqual([nueva.movimientos, nueva.ultimo_movimiento], [0, null])
        const primero = await gasto('50.00')
        // B7 (pedido de A4): el uso de la subcuenta para confirmar «Desactivar»; null en las del plan
        const despues = await plan()
        const usada = despues.find((c) => c.id === cuenta.id)!
        assert.deepEqual([usada.movimientos, usada.ultimo_movimiento], [1, primero.fecha])
        const delPlan = despues.find((c) => c.codigo === '5.2.01')!
        assert.deepEqual([delPlan.movimientos, delPlan.ultimo_movimiento], [null, null])
        const conSaldo = await errorDe(new DesactivarCuenta().execute({ cuenta_id: cuenta.id }, e.ctx))
        assert.deepEqual([conSaldo.status, conSaldo.codigo], [409, 'cuenta_con_saldo'])
        await gasto('50.00', true)
        const inactiva = await new DesactivarCuenta().execute(
            { cuenta_id: cuenta.id, motivo: 'ya no hay cuadrilla' },
            e.ctx,
        )
        assert.isFalse(inactiva.activa)
        assert.equal(inactiva.movimientos, 2)
        const sinAsientos = await errorDe(gasto('10.00'))
        assert.isAtLeast(sinAsientos.status, 400)
        const otraVez = await errorDe(new DesactivarCuenta().execute({ cuenta_id: cuenta.id }, e.ctx))
        assert.deepEqual([otraVez.status, otraVez.codigo], [409, 'cuenta_inactiva'])
        const activa = await new ReactivarCuenta().execute({ cuenta_id: cuenta.id }, e.ctx)
        assert.isTrue(activa.activa)
        await gasto('10.00')

        const sistema = await errorDe(
            new DesactivarCuenta().execute({ cuenta_id: await idDe('5.2.01') }, e.ctx),
        )
        assert.deepEqual([sistema.status, sistema.codigo], [422, 'cuenta_del_sistema'])
    })

    test('POST /libro/cuentas pide libro.crear_cuenta', async ({ client, assert }) => {
        const e = await prepararEmpresasGt()
        const cuerpo = { padre_id: await idDe('4.1'), nombre: 'Venta de antenas', empresa_id: e.B }
        const { token: cajero } = await usuarioConRoles(['cajero'])
        await estado(client.post('/api/v1/libro/cuentas').json(cuerpo).bearerToken(cajero), 403)
        const { token } = await usuarioConRoles(['contabilidad'])
        const creada = await estado(
            client
                .post('/api/v1/libro/cuentas')
                .header('X-Empresa-Id', String(e.B))
                .json(cuerpo)
                .bearerToken(token),
            201,
        )
        assert.match(creada.body().codigo, /^4\.1\.\d{2}$/)
        assert.equal(creada.body().tipo, 'ingreso')
    })
})
