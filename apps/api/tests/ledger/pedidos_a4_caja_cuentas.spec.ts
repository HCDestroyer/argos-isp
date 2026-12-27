import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { afirmarLibroCuadrado, cajeroDe, nuevaCaja } from '#tests/ledger/ayudas_libro'
import { prepararEmpresas } from '#tests/contabilidad/ayudas_contabilidad'
import { unicoBdMayusculas } from '#tests/billing/ayudas_billing'
import { crearPlanFila } from '#tests/core/fabricas'
import AsignarCuentasIngreso from '#billing/actions/asignar_cuentas_ingreso'
import CrearConceptoCargo from '#billing/actions/crear_concepto_cargo'
import CrearCuenta from '#ledger/actions/crear_cuenta'
import CrearAdicional from '#core/actions/crear_adicional'
import { siguienteCodigoSubcuenta } from '#ledger/subcuentas'
import {
    cuentasAsignables,
    listarPlanesCuentas,
    resumenCuentasIngreso,
    siguienteCodigoIngreso,
} from '#billing/cuentas_ingreso'

/**
 * Pedidos de A4 del 17 dic para que «Abrir y cerrar caja» (#466) y «Cuentas de ingreso» (#465) queden
 * fieles a sus tableros: con cuánto se abrió el turno, el rol y desde dónde se cerró, de dónde salió
 * el «Debe haber» de la apertura; `empresa_id` y el siguiente código en el selector, tipo y precio del
 * plan y cuántos tienen cuenta propia por pestaña.
 */

async function idCuenta(codigo: string): Promise<number> {
    const fila = await db
        .from('ledger.cuentas')
        .where('codigo', codigo)
        .whereNull('empresa_id')
        .select('id')
        .firstOrFail()
    return Number(fila.id)
}

test.group('ledger · pedidos de A4 · abrir y cerrar caja (17 dic)', () => {
    test('409 turno_abierto y la apertura dicen con cuánto se abrió', async ({ client, assert }) => {
        const cajaId = await nuevaCaja()
        const { token, usuario } = await cajeroDe(cajaId)
        const abierto = await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/abrir`)
                .bearerToken(token)
                .json({ fondo_inicial: '215.00', motivo: 'otro', nota: 'traje cambio' }),
            201,
        )
        assert.equal(abierto.body().fondo_inicial, '215.00')

        const ap = await estado(client.get(`/api/v1/cajas/${cajaId}/apertura`).bearerToken(token), 200)
        assert.deepInclude(ap.body().turno_abierto, {
            id: abierto.body().id,
            abierto_por: usuario.id,
            fondo_inicial: '215.00',
        })

        const conflicto = await estado(
            client.post(`/api/v1/cajas/${cajaId}/abrir`).bearerToken(token).json({}),
            409,
        )
        assert.match(conflicto.body().type, /turno_abierto$/)
        assert.equal(conflicto.body().fondo_inicial, '215.00')
        assert.containSubset(conflicto.body().errors, [
            { field: 'fondo_inicial', message: '215.00', rule: 'abierto' },
        ])
        await afirmarLibroCuadrado(assert)
    })

    test('409 sin_turno_abierto dice el rol de quien cerró, el canal y la pantalla', async ({
        client,
        assert,
    }) => {
        const cajaId = await nuevaCaja()
        const { token } = await cajeroDe(cajaId)
        const admin = await usuarioConRoles(['admin'])
        await estado(client.post(`/api/v1/cajas/${cajaId}/abrir`).bearerToken(token).json({}), 201)

        // la cierra la supervisión desde Cajas y efectivo
        const cerrado = await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/cerrar`)
                .bearerToken(admin.token)
                .header('X-Canal', 'panel')
                .json({ contado: '200.00', desde: 'cajas_y_efectivo' }),
            200,
        )
        const fila = await db
            .from('ledger.cajas_turnos')
            .where('id', cerrado.body().id)
            .select('cerrado_canal', 'cerrado_desde')
            .firstOrFail()
        assert.deepEqual([fila.cerrado_canal, fila.cerrado_desde], ['panel', 'cajas_y_efectivo'])

        // el cajero llega tarde
        const tarde = await estado(
            client.post(`/api/v1/cajas/${cajaId}/cerrar`).bearerToken(token).json({ contado: '200.00' }),
            409,
        )
        assert.match(tarde.body().type, /sin_turno_abierto$/)
        assert.containSubset(tarde.body(), {
            turno_id: cerrado.body().id,
            cerrado_por: admin.usuario.id,
            cerrado_por_nombre: admin.usuario.nombre,
            cerrado_por_rol: 'admin',
            cerrado_canal: 'panel',
            cerrado_desde: 'cajas_y_efectivo',
        })
        assert.containSubset(tarde.body().errors, [
            { field: 'cerrado_por_rol', message: 'admin' },
            { field: 'cerrado_desde', message: 'cajas_y_efectivo' },
            { field: 'cerrado_canal', message: 'panel' },
        ])

        // la apertura siguiente lo trae también en el turno anterior
        const ap = await estado(client.get(`/api/v1/cajas/${cajaId}/apertura`).bearerToken(token), 200)
        assert.deepInclude(ap.body().turno_anterior, {
            cerrado_por_rol: 'admin',
            cerrado_canal: 'panel',
            cerrado_desde: 'cajas_y_efectivo',
        })

        // `desde` fuera de la lista: 422; sin `desde`, queda null
        await estado(client.post(`/api/v1/cajas/${cajaId}/abrir`).bearerToken(token).json({}), 201)
        await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/cerrar`)
                .bearerToken(token)
                .json({ contado: '200.00', desde: 'otra' }),
            422,
        )
        const sinDesde = await estado(
            client.post(`/api/v1/cajas/${cajaId}/cerrar`).bearerToken(token).json({ contado: '200.00' }),
            200,
        )
        const otra = await estado(
            client.post(`/api/v1/cajas/${cajaId}/cerrar`).bearerToken(token).json({ contado: '200.00' }),
            409,
        )
        assert.containSubset(otra.body(), {
            turno_id: sinDesde.body().id,
            cerrado_por_rol: 'cajero',
            cerrado_desde: null,
        })
        await afirmarLibroCuadrado(assert)
    })

    test('el resumen del turno dice de dónde salió el «Debe haber» de la apertura', async ({
        client,
        assert,
    }) => {
        const cajaId = await nuevaCaja()
        const { token } = await cajeroDe(cajaId)
        const primero = await estado(
            client.post(`/api/v1/cajas/${cajaId}/abrir`).bearerToken(token).json({}),
            201,
        )
        const r1 = await estado(
            client.get('/api/v1/cajas/turno-actual/resumen').bearerToken(token).qs({ caja_id: cajaId }),
            200,
        )
        assert.deepInclude(r1.body(), {
            turno_id: primero.body().id,
            fondo_esperado: '200.00',
            origen_apertura: 'fondo_fijo',
            turno_anterior_id: null,
        })
        await estado(
            client.post(`/api/v1/cajas/${cajaId}/cerrar`).bearerToken(token).json({ contado: '200.00' }),
            200,
        )
        const segundo = await estado(
            client.post(`/api/v1/cajas/${cajaId}/abrir`).bearerToken(token).json({}),
            201,
        )
        const r2 = await estado(
            client.get('/api/v1/cajas/turno-actual/resumen').bearerToken(token).qs({ caja_id: cajaId }),
            200,
        )
        assert.deepInclude(r2.body(), {
            turno_id: segundo.body().id,
            origen_apertura: 'turno_anterior',
            turno_anterior_id: primero.body().id,
        })

        // un turno de antes de B1 (sin fondo_esperado): null
        const viejaCaja = await nuevaCaja()
        const [viejo] = (await db
            .table('ledger.cajas_turnos')
            .insert({ caja_id: viejaCaja, fondo_inicial: '50.00' })
            .returning('id')) as Array<{ id: number }>
        const cajero = await cajeroDe(viejaCaja)
        const r3 = await estado(
            client
                .get('/api/v1/cajas/turno-actual/resumen')
                .bearerToken(cajero.token)
                .qs({ caja_id: viejaCaja }),
            200,
        )
        assert.deepInclude(r3.body(), { turno_id: viejo!.id, origen_apertura: null, turno_anterior_id: null })
    })
})

test.group('billing · pedidos de A4 · cuentas de ingreso (17 dic)', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('siguiente código: la misma regla del alta, sin 4.1.97, 4.1.98 ni 99', ({ assert }) => {
        assert.equal(siguienteCodigoSubcuenta('4.1', ['4.1.01', '4.1.02', '4.1.04']), '4.1.03')
        const hasta96 = Array.from({ length: 96 }, (_, i) => `4.1.${String(i + 1).padStart(2, '0')}`)
        assert.isNull(siguienteCodigoSubcuenta('4.1', hasta96))
        assert.equal(
            siguienteCodigoSubcuenta(
                '5.2',
                hasta96.map((c) => c.replace('4.1', '5.2')),
            ),
            '5.2.97',
        )
        assert.isNull(
            siguienteCodigoSubcuenta('5.2', [
                ...hasta96.map((c) => c.replace('4.1', '5.2')),
                '5.2.97',
                '5.2.98',
            ]),
        )
    })

    test('selector con empresa_id; el siguiente código es el que toma la subcuenta nueva', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresas()
        const previsto = await siguienteCodigoIngreso(e.B)
        assert.equal(previsto.padre_codigo, '4.1')
        assert.equal(previsto.padre_id, await idCuenta('4.1'))
        assert.isNotNull(previsto.siguiente_codigo)
        assert.notInclude(['4.1.97', '4.1.98', '4.1.99'], previsto.siguiente_codigo!)

        const creada = await new CrearCuenta().execute(
            { padre_id: previsto.padre_id, nombre: unico('Ingresos por'), empresa_id: e.B },
            e.ctx,
        )
        assert.equal(creada.codigo, previsto.siguiente_codigo)
        // la siguiente cuenta las hermanas de las otras empresas también
        const despues = await siguienteCodigoIngreso(e.C)
        assert.notEqual(despues.siguiente_codigo, creada.codigo)

        const selector = await cuentasAsignables(e.B, null)
        assert.deepInclude(selector, {
            id: creada.id,
            codigo: creada.codigo,
            nombre: creada.nombre,
            empresa_id: e.B,
        })
        assert.equal(selector.find((c) => c.codigo === '4.1.01')!.empresa_id, null)
        const deC = await cuentasAsignables(e.C, null)
        assert.notInclude(
            deC.map((c) => c.codigo),
            creada.codigo,
        )

        // HTTP con libro.ver
        const ahora = await siguienteCodigoIngreso(e.B)
        const http = await estado(
            client
                .get('/api/v1/libro/cuentas-ingreso/siguiente-codigo')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.deepEqual(http.body(), {
            empresa_id: e.B,
            padre_id: previsto.padre_id,
            padre_codigo: '4.1',
            siguiente_codigo: ahora.siguiente_codigo,
        })
        const sel = await estado(
            client
                .get('/api/v1/libro/cuentas-ingreso/cuentas')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.equal(sel.body().find((c: { codigo: string }) => c.codigo === creada.codigo).empresa_id, e.B)
    })

    test('planes con tipo y precio; cuántos tienen cuenta propia por pestaña', async ({ client, assert }) => {
        const e = await prepararEmpresas()
        const nombreEmpresarial = unico('Fibra')
        const nombreResidencial = unico('Hogar')
        const empresarial = await crearPlanFila({
            nombre: nombreEmpresarial,
            tipo: 'empresarial',
            precio: '175.00',
        })
        const residencial = await crearPlanFila({ nombre: nombreResidencial })
        const antes = await resumenCuentasIngreso(e.B)
        assert.deepEqual(antes.propias, { planes: 0, conceptos: 0, adicionales: 0 })

        const propia = await new CrearCuenta().execute(
            { padre_id: await idCuenta('4.1'), nombre: unico('Ingresos por'), empresa_id: e.B },
            e.ctx,
        )
        await new AsignarCuentasIngreso().execute(
            {
                empresa_id: e.B,
                ambito: 'plan',
                referencias: [{ id: empresarial, version: 0 }],
                cuenta_id: propia.id,
            },
            e.ctx,
        )
        const adicional = await new CrearAdicional().execute(
            { empresa_id: e.B, codigo: await unicoBdMayusculas('IPTV'), nombre: 'Usuario de IPTV' },
            e.ctx,
        )
        await new AsignarCuentasIngreso().execute(
            {
                empresa_id: e.B,
                ambito: 'adicional',
                referencias: [{ id: adicional.id, version: 0 }],
                cuenta_id: propia.id,
            },
            e.ctx,
        )
        await new CrearConceptoCargo().execute(
            { empresa_id: e.B, nombre: unico('Traslado'), cuenta_codigo: propia.codigo },
            e.ctx,
        )

        const resumen = await resumenCuentasIngreso(e.B)
        assert.deepEqual(resumen.propias, { planes: 1, conceptos: 1, adicionales: 1 })
        // la otra empresa no ve las propias de B
        const deC = await resumenCuentasIngreso(e.C)
        assert.deepEqual(deC.propias, {
            planes: 0,
            conceptos: 0,
            adicionales: 0,
        })
        // propias = lo que filtra propia=true
        const filtradas = await listarPlanesCuentas(e.B, { limit: 200, propia: true })
        assert.lengthOf(filtradas.data, resumen.propias.planes)

        // por nombre: los planes son compartidos y en la suite completa pasan de 200 (las demás pruebas
        // crean uno por escenario), así que los de esta prueba podían quedar fuera de la primera página
        const deEmpresarial = await listarPlanesCuentas(e.B, { limit: 200, q: nombreEmpresarial })
        const deResidencial = await listarPlanesCuentas(e.B, { limit: 200, q: nombreResidencial })
        const planes = { data: [...deEmpresarial.data, ...deResidencial.data] }
        assert.deepInclude(
            planes.data.find((p) => p.plan_id === empresarial)!,
            {
                tipo: 'empresarial',
                precio: '175.00',
            },
        )
        assert.deepInclude(
            planes.data.find((p) => p.plan_id === residencial)!,
            {
                tipo: 'residencial',
                precio: '150.00',
            },
        )

        const http = await estado(
            client
                .get('/api/v1/libro/cuentas-ingreso')
                .bearerToken(e.token)
                .header('X-Empresa-Id', String(e.B)),
            200,
        )
        assert.deepEqual(http.body().propias, { planes: 1, conceptos: 1, adicionales: 1 })
        await afirmarLibroCuadrado(assert)
    })
})
