import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { unicoBd } from '#tests/billing/ayudas_billing'
import { estado, soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { saldoProveedor } from '#ledger/proveedores'
import { estadoCuentaProveedor } from '#ledger/pagos_proveedores'
import { verCompra } from '#ledger/compras'
import { saldoAnticiposProveedor, verAnticipoProveedor } from '#ledger/anticipos_proveedores'
import RegistrarCompra from '#ledger/actions/registrar_compra'
import AnularCompra from '#ledger/actions/anular_compra'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import RegistrarAnticipoProveedor from '#ledger/actions/registrar_anticipo_proveedor'
import AplicarAnticipoProveedor from '#ledger/actions/aplicar_anticipo_proveedor'
import AnularAnticipoProveedor from '#ledger/actions/anular_anticipo_proveedor'
import AnularAplicacionAnticipo from '#ledger/actions/anular_aplicacion_anticipo'
import { codigoCaja, errorDe, saldoCuenta } from '#tests/contabilidad/ayudas_contabilidad'
import { prepararEmpresasGt } from '#tests/ledger/ayudas_bancos'
import { haceMeses, partidas, proveedorEn } from '#tests/ledger/ayudas_compras'
import type { ContextoAccion } from '#shared/contexto'

/**
 * B8 del plan de contabilidad: anticipo a proveedor (1.1.16), su aplicación a compras (total o
 * parcial) y sus anulaciones por reverso. Debe = Haber y 1.1.16 = saldo de los anticipos en cada paso.
 */

const PROVEEDORES = CUENTAS_GT.PROVEEDORES
const ANTICIPOS = CUENTAS_GT.ANTICIPOS_PROVEEDORES

async function compraCredito(ctx: ContextoAccion, proveedorId: number, total: string, fecha: string) {
    return new RegistrarCompra().execute(
        {
            proveedor_id: proveedorId,
            tipo_documento: 'FACT',
            numero: await unicoBd('F'),
            fecha_documento: fecha,
            condicion: 'credito',
            retenciones: [],
            lineas: [{ descripcion: 'Tránsito', categoria: 'transito', total }],
        },
        ctx,
    )
}

async function saldoCompra(id: number) {
    const compra = await verCompra(id)
    return compra.saldo
}

async function anticiposDe(proveedorId: number) {
    const saldo = await saldoAnticiposProveedor(proveedorId)
    return saldo.toFixed(2)
}

async function deudaCon(proveedorId: number) {
    const saldo = await saldoProveedor(proveedorId)
    return saldo.toFixed(2)
}

/** Debe = Haber en cada asiento de la empresa y 1.1.16 = Σ saldos de sus anticipos vigentes. */
async function cuadra(assert: { equal: (a: unknown, b: unknown, m?: string) => void }, empresaId: number) {
    const { rows } = (await db.rawQuery(
        `SELECT count(*)::int AS n FROM (
             SELECT a.id FROM ledger.asientos a JOIN ledger.movimientos m ON m.asiento_id = a.id
              WHERE a.empresa_id = ? GROUP BY a.id HAVING sum(m.debe) <> sum(m.haber)) x`,
        [empresaId],
    )) as { rows: Array<{ n: number }> }
    assert.equal(rows[0]!.n, 0, 'asientos descuadrados')
    const { rows: saldos } = (await db.rawQuery(
        `SELECT coalesce(sum(CASE WHEN EXISTS (SELECT 1 FROM ledger.anticipos_proveedores_anulaciones x WHERE x.anticipo_id = ap.id)
                    THEN 0 ELSE ap.monto - coalesce((SELECT sum(aa.monto) FROM ledger.anticipos_proveedores_aplicaciones aa
                          WHERE aa.anticipo_id = ap.id AND NOT EXISTS (SELECT 1 FROM ledger.anticipos_proveedores_aplicaciones_anulaciones y
                                WHERE y.aplicacion_id = aa.id)), 0) END), 0)::numeric(14,2)::text AS saldo
           FROM ledger.anticipos_proveedores ap WHERE ap.empresa_id = ?`,
        [empresaId],
    )) as { rows: Array<{ saldo: string }> }
    assert.equal(await saldoCuenta(empresaId, ANTICIPOS), saldos[0]!.saldo, '1.1.16 = anticipos')
}

test.group('B8 · anticipo a proveedor', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('anticipo por banco, aplicación parcial y total, anulaciones por reverso', async ({ assert }) => {
        const e = await prepararEmpresasGt()
        const proveedor = await proveedorEn(e.B, e.ctx)
        const banco = e.banco.get(e.B)!.codigo
        const anticipo = await new RegistrarAnticipoProveedor().execute(
            {
                proveedor_id: proveedor.id,
                monto: '1000.00',
                metodo: 'cuenta_bancaria',
                cuenta_bancaria_id: e.cuentas.get(e.B)!,
                fecha: haceMeses(1),
                referencia: 'TRF-1',
            },
            e.ctx,
        )
        assert.equal(anticipo.estado, 'vigente')
        assert.equal(anticipo.saldo, '1000.00')
        assert.deepEqual(await partidas('anticipo_proveedor', anticipo.id), [
            [ANTICIPOS, '1000.00', '0.00', null],
            [banco, '0.00', '1000.00', null],
        ])
        assert.equal(await anticiposDe(proveedor.id), '1000.00')
        await cuadra(assert, e.B)

        // sin compras no hay a qué aplicar
        const sinCompras = await errorDe(
            new AplicarAnticipoProveedor().execute({ anticipo_id: anticipo.id }, e.ctx),
        )
        assert.equal(sinCompras.codigo, 'proveedor_sin_compras')

        const vieja = await compraCredito(e.ctx, proveedor.id, '600.00', haceMeses(0))
        const nueva = await compraCredito(e.ctx, proveedor.id, '700.00', haceMeses(0))
        const excede = await errorDe(
            new AplicarAnticipoProveedor().execute({ anticipo_id: anticipo.id, monto: '1200.00' }, e.ctx),
        )
        assert.equal(excede.codigo, 'aplicacion_excede_anticipo')
        const antes = await errorDe(
            new AplicarAnticipoProveedor().execute({ anticipo_id: anticipo.id, fecha: haceMeses(2) }, e.ctx),
        )
        assert.equal(antes.codigo, 'aplicacion_anterior')

        // parcial: 400 a la compra pedida (la nueva)
        const parcial = await new AplicarAnticipoProveedor().execute(
            { anticipo_id: anticipo.id, monto: '400.00', compras: [nueva.id] },
            e.ctx,
        )
        assert.equal(parcial.saldo, '600.00')
        assert.deepEqual(
            parcial.aplicaciones.map((a) => [a.compra_id, a.monto, a.estado]),
            [[nueva.id, '400.00', 'vigente']],
        )
        const primera = parcial.aplicaciones[0]!
        assert.deepEqual(await partidas('aplicacion_anticipo', primera.id), [
            [PROVEEDORES, '400.00', '0.00', null],
            [ANTICIPOS, '0.00', '400.00', null],
        ])
        assert.equal(await saldoCompra(nueva.id), '300.00')
        assert.equal(await deudaCon(proveedor.id), '900.00')
        await cuadra(assert, e.B)

        // sin monto: todo lo que queda (600) a la más antigua primero
        const total = await new AplicarAnticipoProveedor().execute({ anticipo_id: anticipo.id }, e.ctx)
        assert.equal(total.saldo, '0.00')
        assert.equal(total.aplicado, '1000.00')
        assert.equal(await saldoCompra(vieja.id), '0.00')
        const sinSaldo = await errorDe(
            new AplicarAnticipoProveedor().execute({ anticipo_id: anticipo.id }, e.ctx),
        )
        assert.equal(sinSaldo.codigo, 'anticipo_sin_saldo')

        const estadoCuenta = await estadoCuentaProveedor(proveedor.id, {})
        assert.equal(estadoCuenta.saldo_final, '300.00')
        assert.deepEqual(
            estadoCuenta.movimientos.filter((m) => m.tipo === 'pago').map((m) => m.debe),
            ['400.00', '600.00'],
        )
        assert.match(estadoCuenta.movimientos.at(-1)!.documento, /^Anticipo \d+ aplicado$/)

        // no se anula una compra con anticipo aplicado ni un anticipo aplicado
        const compraConAnticipo = await errorDe(
            new AnularCompra().execute({ compra_id: vieja.id, motivo: 'duplicada' }, e.ctx),
        )
        assert.equal(compraConAnticipo.codigo, 'compra_con_anticipo')
        const aplicado = await errorDe(
            new AnularAnticipoProveedor().execute({ anticipo_id: anticipo.id, motivo: 'no era' }, e.ctx),
        )
        assert.equal(aplicado.codigo, 'anticipo_aplicado')

        // deshacer las aplicaciones: las compras recuperan saldo y el anticipo también
        for (const a of total.aplicaciones) {
            await new AnularAplicacionAnticipo().execute(
                { aplicacion_id: a.id, motivo: 'se aplicó mal' },
                e.ctx,
            )
        }
        const otraVez = await errorDe(
            new AnularAplicacionAnticipo().execute({ aplicacion_id: primera.id, motivo: 'otra' }, e.ctx),
        )
        assert.equal(otraVez.codigo, 'aplicacion_anulada')
        assert.equal(await saldoCompra(nueva.id), '700.00')
        assert.equal(await saldoCompra(vieja.id), '600.00')
        assert.equal(await anticiposDe(proveedor.id), '1000.00')
        await cuadra(assert, e.B)

        const anulado = await new AnularAnticipoProveedor().execute(
            { anticipo_id: anticipo.id, motivo: 'el proveedor devolvió la transferencia' },
            e.ctx,
        )
        assert.equal(anulado.estado, 'anulado')
        assert.equal(anulado.saldo, '0.00')
        assert.isNotNull(anulado.asiento_reverso_id)
        const yaAnulado = await errorDe(
            new AplicarAnticipoProveedor().execute({ anticipo_id: anticipo.id }, e.ctx),
        )
        assert.equal(yaAnulado.codigo, 'anticipo_anulado')
        assert.equal(await saldoCuenta(e.B, ANTICIPOS), '0.00')
        await cuadra(assert, e.B)

        const eventos = (await db
            .from('audit.outbox')
            .whereIn('evento', [
                'anticipo_proveedor.registrado',
                'anticipo_proveedor.aplicado',
                'anticipo_proveedor.aplicacion_anulada',
                'anticipo_proveedor.anulado',
            ])
            .whereRaw(`(payload->>'anticipo_id')::bigint = ?`, [anticipo.id])
            .orderBy('id')
            .select('evento')) as Array<{ evento: string }>
        assert.deepEqual(
            eventos.map((x) => x.evento),
            [
                'anticipo_proveedor.registrado',
                'anticipo_proveedor.aplicado',
                'anticipo_proveedor.aplicado',
                'anticipo_proveedor.aplicacion_anulada',
                'anticipo_proveedor.aplicacion_anulada',
                'anticipo_proveedor.anulado',
            ],
        )

        const ajena = await errorDe(
            new RegistrarAnticipoProveedor().execute(
                {
                    proveedor_id: proveedor.id,
                    monto: '10.00',
                    metodo: 'cuenta_bancaria',
                    cuenta_bancaria_id: e.cuentas.get(e.C)!,
                },
                e.ctx,
            ),
        )
        assert.include(ajena.reglas, 'cuenta_de_otra_empresa')
    })

    test('anticipo en efectivo baja el esperado del turno y se anula de vuelta a la caja', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const proveedor = await proveedorEn(e.B, e.ctx)
        const cajaId = e.cajas.get(e.B)!
        const anticipo = await new RegistrarAnticipoProveedor().execute(
            { proveedor_id: proveedor.id, monto: '75.00', metodo: 'caja', caja_id: cajaId },
            e.ctx,
        )
        assert.isNotNull(anticipo.turno_id)
        assert.deepEqual(await partidas('anticipo_proveedor', anticipo.id), [
            [ANTICIPOS, '75.00', '0.00', null],
            [await codigoCaja(cajaId), '0.00', '75.00', null],
        ])
        const otro = await new RegistrarAnticipoProveedor().execute(
            { proveedor_id: proveedor.id, monto: '25.00', metodo: 'caja', caja_id: cajaId },
            e.ctx,
        )
        await new AnularAnticipoProveedor().execute({ anticipo_id: otro.id, motivo: 'se canceló' }, e.ctx)
        // el fondo del turno de prueba es 100: salen 75 (el anulado devuelve sus 25)
        const turno = await new CerrarCaja().execute({ caja_id: cajaId, contado: '25.00' }, e.ctx)
        assert.equal(turno.esperado, '25.00')
        assert.equal(turno.diferencia, '0.00')
        await cuadra(assert, e.B)
    })

    test('H80: un anticipo en efectivo de un turno cerrado no se anula (409 turno_cerrado)', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const proveedor = await proveedorEn(e.B, e.ctx)
        const cajaId = e.cajas.get(e.B)!
        const anticipo = await new RegistrarAnticipoProveedor().execute(
            { proveedor_id: proveedor.id, monto: '30.00', metodo: 'caja', caja_id: cajaId },
            e.ctx,
        )
        await new CerrarCaja().execute({ caja_id: cajaId, contado: '70.00' }, e.ctx)
        const error = await errorDe(
            new AnularAnticipoProveedor().execute({ anticipo_id: anticipo.id, motivo: 'devuelto' }, e.ctx),
        )
        assert.equal(error.codigo, 'turno_cerrado')
        const visto = await verAnticipoProveedor(anticipo.id)
        assert.equal(visto.estado, 'vigente')
        await cuadra(assert, e.B)
    })

    test('rutas: registrar, listar, aplicar, deshacer y anular con el permiso de cada acción', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const cabecera = { 'X-Empresa-Id': String(e.B) }
        const proveedor = await proveedorEn(e.B, e.ctx)
        const compra = await compraCredito(e.ctx, proveedor.id, '448.00', haceMeses(0))
        const creado = await estado(
            client
                .post('/api/v1/anticipos-proveedores')
                .bearerToken(e.token)
                .headers(cabecera)
                .header('Idempotency-Key', unico('ap'))
                .json({
                    proveedor_id: proveedor.id,
                    monto: '500.00',
                    metodo: 'cuenta_bancaria',
                    cuenta_bancaria_id: e.cuentas.get(e.B)!,
                }),
            201,
        )
        const id = creado.body().id as number
        // pedidos de A4 (B8): quién lo registró por nombre; el diario filtra por su origen
        const actor = await db.from('core.usuarios').where('id', e.usuarioId).select('nombre').firstOrFail()
        assert.containSubset(creado.body(), {
            registrado_por: e.usuarioId,
            registrado_por_nombre: actor.nombre,
        })
        const diario = await estado(
            client
                .get('/api/v1/libro/diario')
                .bearerToken(e.token)
                .headers(cabecera)
                .qs({ origen_tipo: 'anticipo_proveedor', origen_id: id }),
            200,
        )
        assert.deepEqual(
            diario.body().data.map((a: { id: number }) => a.id),
            [creado.body().asiento_id],
        )
        const lista = await estado(
            client
                .get('/api/v1/anticipos-proveedores')
                .bearerToken(e.token)
                .headers(cabecera)
                .qs({ proveedor_id: proveedor.id, con_saldo: true }),
            200,
        )
        assert.deepEqual(
            lista.body().data.map((a: { id: number }) => a.id),
            [id],
        )
        const aplicado = await estado(
            client
                .post(`/api/v1/anticipos-proveedores/${id}/aplicar`)
                .bearerToken(e.token)
                .headers(cabecera)
                .header('Idempotency-Key', unico('apl'))
                .json({ compras: [compra.id] }),
            200,
        )
        assert.equal(aplicado.body().saldo, '52.00')
        assert.equal(await saldoCompra(compra.id), '0.00')
        const aplicacionId = aplicado.body().aplicaciones[0].id as number
        await estado(
            client
                .post(`/api/v1/anticipos-proveedores/aplicaciones/${aplicacionId}/anular`)
                .bearerToken(e.token)
                .headers(cabecera)
                .json({ motivo: 'compra equivocada' }),
            200,
        )
        const visto = await estado(
            client.get(`/api/v1/anticipos-proveedores/${id}`).bearerToken(e.token).headers(cabecera),
            200,
        )
        assert.equal(visto.body().saldo, '500.00')
        await estado(
            client
                .post(`/api/v1/anticipos-proveedores/${id}/anular`)
                .bearerToken(e.token)
                .headers(cabecera)
                .json({ motivo: 'devuelto' }),
            200,
        )
        await cuadra(assert, e.B)
    })
})
