import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila } from '#tests/core/fabricas'
import RegistrarPago from '#billing/actions/registrar_pago'
import AnularPago from '#billing/actions/anular_pago'
import CrearConceptoCargo from '#billing/actions/crear_concepto_cargo'
import EmitirCargoUnico from '#billing/actions/emitir_cargo_unico'
import AbrirCaja from '#ledger/actions/abrir_caja'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import CrearCaja from '#ledger/actions/crear_caja'
import EditarCaja from '#ledger/actions/editar_caja'
import RegistrarGastoCajaChica from '#ledger/actions/registrar_gasto_caja_chica'
import ReponerCajaChica from '#ledger/actions/reponer_caja_chica'
import RegistrarEgreso from '#ledger/actions/registrar_egreso'
import { avisosPorCertificar } from '#fiscal/fel/cola'
import { Problema } from '#shared/errores'
import { verFactura } from '#billing/facturas'
import { facturaNoFiscal, listarRecibos, reciboDePago } from '#billing/recibos'
import { AVISO_SIN_FACTURA, AVISO_SIN_FACTURA_AL_EMITIR, listarCajas } from '#ledger/cajas'
import { libroMayor, listarCuentas } from '#ledger/consultas'
import { estadoResultados } from '#ledger/estados_financieros'
import { CUENTAS } from '#ledger/plan_cuentas'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { codigoCaja, errorDe, lineas } from '#tests/contabilidad/ayudas_contabilidad'
import {
    IVA_POR_CERTIFICAR,
    cola,
    datosNit,
    dtesDe,
    empresasFel,
    factura,
    saldo,
    servicioFel,
} from '#tests/fiscal/ayudas_fel'
import type { Empresas } from '#tests/contabilidad/ayudas_contabilidad'

/**
 * B11 del plan de contabilidad: caja sin factura (recibo no fiscal, cuenta interna, visibilidad) y
 * cargos no facturables por concepto. Debe = Haber en cada paso.
 */

const INTERNOS = CUENTAS_GT.INGRESOS_INTERNOS
const GASTOS_INTERNOS = CUENTAS_GT.GASTOS_INTERNOS
const FOTO = { contenido: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), nombre: 'recibo.jpg' }

async function libroCuadra(
    assert: { equal: (a: unknown, b: unknown, m?: string) => void },
    empresaId: number,
) {
    const fila = await db
        .from('ledger.movimientos as m')
        .join('ledger.asientos as a', 'a.id', 'm.asiento_id')
        .where('a.empresa_id', empresaId)
        .select(
            db.raw('coalesce(sum(m.debe), 0)::text as debe'),
            db.raw('coalesce(sum(m.haber), 0)::text as haber'),
        )
        .firstOrFail()
    assert.equal(fila.debe, fila.haber, `Debe = Haber en la empresa ${empresaId}`)
}

/** 422 de validación: los campos con error. */
async function camposDe(promesa: Promise<unknown>): Promise<string[]> {
    try {
        await promesa
    } catch (error) {
        if (error instanceof Problema && error.status === 422) {
            return (error.errores ?? []).map((x) => String(x.field))
        }
        throw error
    }
    throw new Error('Se esperaba un 422 y la acción terminó bien')
}

/** Caja de cobros sin factura de la empresa B, abierta. */
async function cajaSinFactura(e: Empresas, usuarios: number[] = []) {
    const caja = await new CrearCaja().execute(
        { nombre: unico('Caja sin factura'), empresa_id: e.B, fiscal: false, usuarios },
        e.ctx,
    )
    await new AbrirCaja().execute({ caja_id: caja.id }, e.ctx)
    return caja
}

test.group('B11 · caja sin factura', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('con FEL obligatoria se permite con aviso; el cobro emite recibo correlativo, la factura no se certifica y su ingreso pasa a la cuenta interna', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const caja = await cajaSinFactura(e)
        assert.isFalse(caja.fiscal)
        assert.isString(caja.aviso_sin_factura)

        const s = await servicioFel(e, 'pagar', '112.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        // pago parcial: recibo, la factura sigue siendo aviso
        const p1 = await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '12.00', caja_id: caja.id, empresa_id: e.B },
            e.ctx,
        )
        const r1 = await reciboDePago(p1.id)
        assert.containSubset(r1, {
            numero: 1,
            motivo: 'caja_sin_factura',
            monto: '12.00',
            facturas_no_fiscales: [],
        })
        assert.isNull(await facturaNoFiscal(db.connection(), f.id))

        const p2 = await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '100.00', caja_id: caja.id, empresa_id: e.B },
            e.ctx,
        )
        const r2 = await reciboDePago(p2.id)
        assert.containSubset(r2, { numero: 2, facturas_no_fiscales: [f.id] })
        const marca = await facturaNoFiscal(db.connection(), f.id)
        assert.equal(marca?.motivo, 'caja_sin_factura')
        // 112 = 100 de base + 12 de IVA por certificar: los dos pasan a 4.3.01
        assert.deepEqual(await lineas('recibo_interno', marca!.id), [
            [CUENTAS.INGRESOS_INTERNET, '100.00', '0.00'],
            [IVA_POR_CERTIFICAR, '12.00', '0.00'],
            [INTERNOS, '0.00', '112.00'],
        ])
        assert.equal(await saldo(e.B, IVA_POR_CERTIFICAR), '0.00')
        assert.equal(await saldo(e.B, INTERNOS), '-112.00')
        // la cola FEL no la toma; no hay DTE
        assert.notInclude(await avisosPorCertificar(500, [f.id]), f.id)
        await cola(e)
        assert.lengthOf(await dtesDe('factura', f.id), 0)
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'recibo.emitido')
            .whereRaw(`(payload->>'pago_id')::bigint = ?`, [p2.id])
            .firstOrFail()
        assert.containSubset(evento.payload, { numero: 2, facturas_no_fiscales: [f.id] })
        await libroCuadra(assert, e.B)

        // anular el pago: la factura vuelve a ser aviso y se revierte la reclasificación
        await new AnularPago().execute({ pago_id: p2.id, motivo: 'billete falso' }, e.ctx)
        assert.isNull(await facturaNoFiscal(db.connection(), f.id))
        assert.equal(await saldo(e.B, INTERNOS), '0.00')
        assert.equal(await saldo(e.B, IVA_POR_CERTIFICAR), '-12.00')
        await libroCuadra(assert, e.B)
        // el pago mixto está prohibido: con p1 (sin factura) vigente, una caja fiscal no puede tocar la factura
        await assert.rejects(
            () =>
                new RegistrarPago().execute(
                    {
                        cliente_id: s.clienteId,
                        metodo: 'caja',
                        monto: '100.00',
                        caja_id: e.cajas.get(e.B)!,
                        empresa_id: e.B,
                    },
                    e.ctx,
                ),
            /sin factura/,
        )
        // sin ningún cobro sin factura, cubierta en una caja fiscal: se certifica como siempre
        await new AnularPago().execute({ pago_id: p1.id, motivo: 'billete falso' }, e.ctx)
        await new RegistrarPago().execute(
            {
                cliente_id: s.clienteId,
                metodo: 'caja',
                monto: '112.00',
                caja_id: e.cajas.get(e.B)!,
                empresa_id: e.B,
            },
            e.ctx,
        )
        await cola(e)
        const [dte] = await dtesDe('factura', f.id)
        assert.equal(dte?.estado, 'certificado')
        const pagada = await factura(f.id)
        assert.equal(pagada.estado, 'pagada')
        await libroCuadra(assert, e.B)
    })

    test('pago mixto prohibido: caja sin factura sobre una factura con cobros en caja fiscal (422 pago_mixto_fiscal)', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const caja = await cajaSinFactura(e)
        const s = await servicioFel(e, 'pagar', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const cobrar = (monto: string, cajaId: number) =>
            new RegistrarPago().execute(
                { cliente_id: s.clienteId, metodo: 'caja', monto, caja_id: cajaId, empresa_id: e.B },
                e.ctx,
            )
        const mixto = async (promesa: Promise<unknown>) => {
            const error = (await promesa.then(
                () => null,
                (x) => x,
            )) as { status?: number; code?: string; message?: string } | null
            assert.isNotNull(error, 'debió rechazarse')
            assert.equal(error!.status, 422)
            assert.equal(error!.code, 'E_PAGO_MIXTO_FISCAL')
            assert.match(
                error!.message ?? '',
                /una parte en una caja con factura y otra en una caja sin factura/,
            )
        }
        const fiscal = e.cajas.get(e.B)!
        await cobrar('50.00', fiscal)
        // la caja sin factura no completa lo que empezó una caja fiscal
        await mixto(cobrar('100.00', caja.id))
        assert.isNull(await facturaNoFiscal(db.connection(), f.id))
        // y la fiscal sí puede terminarla
        await cobrar('100.00', fiscal)
        await cola(e)
        const [dte] = await dtesDe('factura', f.id)
        assert.equal(dte?.estado, 'certificado')
        await libroCuadra(assert, e.B)
    })

    test('pago mixto prohibido, al revés: caja fiscal sobre una factura con cobros en caja sin factura (422 pago_mixto_fiscal)', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const caja = await cajaSinFactura(e)
        const s = await servicioFel(e, 'pagar', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const cobrar = (monto: string, cajaId: number) =>
            new RegistrarPago().execute(
                { cliente_id: s.clienteId, metodo: 'caja', monto, caja_id: cajaId, empresa_id: e.B },
                e.ctx,
            )
        await cobrar('50.00', caja.id)
        const error = (await cobrar('100.00', e.cajas.get(e.B)!).then(
            () => null,
            (x) => x,
        )) as { status?: number; code?: string } | null
        assert.isNotNull(error)
        assert.equal(error!.status, 422)
        assert.equal(error!.code, 'E_PAGO_MIXTO_FISCAL')
        // lo rechazado no dejó rastro y la caja sin factura sí la termina fuera de la SAT
        const p = await cobrar('100.00', caja.id)
        assert.containSubset(await reciboDePago(p.id), { facturas_no_fiscales: [f.id] })
        await cola(e)
        assert.lengthOf(await dtesDe('factura', f.id), 0)
        await libroCuadra(assert, e.B)
    })

    test('caja chica sin factura: sus gastos van a la cuenta interna; no paga compras', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const chica = await new CrearCaja().execute(
            {
                nombre: unico('Chica sin factura'),
                tipo: 'gastos',
                fiscal: false,
                empresa_id: e.B,
                cajero_id: e.usuarioId,
            },
            e.ctx,
        )
        await new ReponerCajaChica().execute(
            { caja_id: chica.id, desde: 'banco', cuenta_bancaria_id: e.cuentas.get(e.B)! },
            e.ctx,
        )
        const g = await new RegistrarGastoCajaChica().execute(
            {
                caja_id: chica.id,
                categoria: 'otros',
                monto: '300.00',
                descripcion: 'Paso por terreno · Finca El Roble',
                archivo: FOTO,
            },
            e.ctx,
        )
        assert.equal(g.egreso.cuenta_codigo, GASTOS_INTERNOS)
        assert.deepEqual(await lineas('egreso', g.egreso.id), [
            [GASTOS_INTERNOS, '300.00', '0.00'],
            [await codigoCaja(chica.id), '0.00', '300.00'],
        ])
        await libroCuadra(assert, e.B)
    })

    test('cargo no facturable por concepto: sin IVA, a la cuenta interna, sin DTE; su cobro emite recibo aunque la caja sea fiscal', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const concepto = await new CrearConceptoCargo().execute(
            {
                empresa_id: e.B,
                nombre: unico('Permiso de poste'),
                tipo: 'otro',
                cuenta_codigo: CUENTAS.OTROS_INGRESOS,
                facturable: false,
            },
            e.ctx,
        )
        assert.isFalse(concepto.facturable)
        const clienteId = await crearClienteFila(datosNit())
        const cargo = await new EmitirCargoUnico().execute(
            {
                cliente_id: clienteId,
                empresa_id: e.B,
                lineas: [{ concepto_id: concepto.id, precio_unitario: '50.00' }],
            },
            e.ctx,
        )
        assert.equal(cargo.documento, 'factura')
        const facturaId = cargo.id
        const fila = await factura(facturaId)
        assert.equal(fila.iva, '0.00')
        const marca = await facturaNoFiscal(db.connection(), facturaId)
        assert.equal(marca?.motivo, 'cargo_no_facturable')
        const asiento = await lineas('factura', facturaId)
        assert.deepEqual(asiento.map((l) => l[0]).sort(), [CUENTAS.CXC_CLIENTES, INTERNOS].sort())
        const p = await new RegistrarPago().execute(
            {
                cliente_id: clienteId,
                metodo: 'caja',
                monto: '50.00',
                caja_id: e.cajas.get(e.B)!,
                empresa_id: e.B,
            },
            e.ctx,
        )
        assert.containSubset(await reciboDePago(p.id), { motivo: 'cargo_no_facturable', numero: 1 })
        await cola(e)
        assert.lengthOf(await dtesDe('factura', facturaId), 0)
        await libroCuadra(assert, e.B)

        // un cargo puede marcarse no facturable aunque el concepto lo sea (con permiso)
        const normal = await new CrearConceptoCargo().execute(
            { empresa_id: e.B, nombre: unico('Visita'), tipo: 'otro', cuenta_codigo: CUENTAS.OTROS_INGRESOS },
            e.ctx,
        )
        const control = await new EmitirCargoUnico().execute(
            {
                cliente_id: clienteId,
                empresa_id: e.B,
                facturable: false,
                lineas: [{ concepto_id: normal.id, precio_unitario: '30.00' }],
            },
            e.ctx,
        )
        const marcaControl = await facturaNoFiscal(db.connection(), control.id)
        assert.equal(marcaControl?.motivo, 'cargo_no_facturable')
        // mezclar facturables y no facturables en un cargo: 422
        const mixto = await errorDe(
            new EmitirCargoUnico().execute(
                {
                    cliente_id: clienteId,
                    empresa_id: e.B,
                    lineas: [
                        { concepto_id: normal.id, precio_unitario: '30.00' },
                        { concepto_id: concepto.id, precio_unitario: '30.00' },
                    ],
                },
                e.ctx,
            ),
        )
        assert.deepEqual([mixto.status, mixto.codigo], [422, 'cargo_mixto'])
    })

    test('visibilidad: la caja sin factura solo la ven sus usuarios; las cuentas internas, quien tiene el permiso (los demás ven una línea agregada)', async ({
        assert,
        client,
    }) => {
        const e = await empresasFel('opcional')
        const cajero = await usuarioConRoles(['cajero'])
        const otro = await usuarioConRoles(['cajero'])
        const conta = await usuarioConRoles(['contabilidad'])
        const caja = await cajaSinFactura(e, [cajero.usuario.id])
        const deCajero = await listarCajas(undefined, [e.B], undefined, cajero.usuario.id)
        const deOtro = await listarCajas(undefined, [e.B], undefined, otro.usuario.id)
        assert.isTrue(deCajero.some((c) => c.id === caja.id))
        assert.isFalse(deOtro.some((c) => c.id === caja.id))
        // por la API: a quien no está en la lista la caja no le existe
        const lista = await client
            .get('/api/v1/cajas')
            .bearerToken(otro.token)
            .header('X-Empresa-Id', String(e.B))
        assert.isFalse((lista.body() as Array<{ id: number }>).some((c) => c.id === caja.id))
        const turnos = await client
            .get(`/api/v1/cajas/${caja.id}/turnos`)
            .bearerToken(otro.token)
            .header('X-Empresa-Id', String(e.B))
        assert.equal(turnos.status(), 404)
        // quien tiene el permiso de las cuentas internas la ve igual
        const deConta = await listarCajas(undefined, [e.B], undefined, conta.usuario.id)
        assert.isTrue(deConta.some((c) => c.id === caja.id))
        // editar: quitar la lista la abre a todos (version)
        const editada = await new EditarCaja().execute(
            { caja_id: caja.id, version: caja.version, usuarios: [] },
            e.ctx,
        )
        assert.deepEqual(editada.usuarios, [])
        const conflicto = await errorDe(
            new EditarCaja().execute({ caja_id: caja.id, version: caja.version, fiscal: true }, e.ctx),
        )
        assert.equal(conflicto.status, 409)

        const s = await servicioFel(e, 'pagar', '112.00', await crearClienteFila(datosNit()))
        await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '112.00', caja_id: caja.id, empresa_id: e.B },
            e.ctx,
        )
        const conInternas = await listarCuentas(null, true)
        const sinInternas = await listarCuentas(null, false)
        assert.isTrue(conInternas.some((c: { codigo: string }) => c.codigo === INTERNOS))
        assert.isFalse(sinInternas.some((c: { codigo: string }) => c.codigo === INTERNOS))
        const interna = conInternas.find((c: { codigo: string }) => c.codigo === INTERNOS) as { id: number }
        const mayor = await errorDe(libroMayor({ cuenta_id: interna.id, limit: 10 }, [e.B], false))
        assert.deepEqual([mayor.status, mayor.codigo], [403, 'cuenta_interna_restringida'])
        const completo = await estadoResultados({ desde: '2026-01-01' }, [e.B], true)
        const restringido = await estadoResultados({ desde: '2026-01-01' }, [e.B], false)
        assert.isTrue(completo.total.cuentas.some((c) => c.codigo === INTERNOS))
        assert.isFalse(restringido.total.cuentas.some((c) => c.codigo === INTERNOS))
        const agregada = restringido.total.cuentas.find((c) => c.nombre === 'Interno (restringido)')
        assert.equal(agregada?.saldo, '112.00')
        assert.deepEqual(restringido.total.totales, completo.total.totales)
        const recibos = await listarRecibos({ limit: 50 }, [e.B])
        assert.lengthOf(recibos.data, 1)
        await libroCuadra(assert, e.B)
    })

    test('una caja de cobros sin factura no se usa para compras; su egreso (vía vieja) va a la cuenta interna', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const caja = await cajaSinFactura(e)
        const eg = await new RegistrarEgreso().execute(
            { categoria: 'otros', monto: '10.00', metodo: 'caja', caja_id: caja.id, descripcion: 'poste' },
            e.ctx,
        )
        assert.equal(eg.cuenta_codigo, GASTOS_INTERNOS)
        await libroCuadra(assert, e.B)
    })
})

test.group('B11 · pedidos del PM del 30 nov 2026', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('con o sin factura solo cambia sin turno abierto: 409 caja_turno_abierto, sin diff ni evento; cerrado el turno, sí', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const caja = await cajaSinFactura(e)
        const antes = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'caja', entidad_id: caja.id })
            .count('* as n')
        const error = await errorDe(
            new EditarCaja().execute({ caja_id: caja.id, version: caja.version, fiscal: true }, e.ctx),
        )
        assert.deepEqual([error.status, error.codigo], [409, 'caja_turno_abierto'])
        assert.include(error.detalle, 'cierra ese turno')
        const despues = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'caja', entidad_id: caja.id })
            .count('* as n')
        assert.deepEqual(despues, antes)
        // quiénes la usan sí se cambia con el turno abierto
        const editada = await new EditarCaja().execute(
            { caja_id: caja.id, version: caja.version, usuarios: [e.usuarioId] },
            e.ctx,
        )
        assert.deepEqual(editada.usuarios, [e.usuarioId])

        await new CerrarCaja().execute(
            { caja_id: caja.id, contado: editada.fondo_fijo_efectivo, entregado_a: e.usuarioId },
            e.ctx,
        )
        const fiscal = await new EditarCaja().execute(
            { caja_id: caja.id, version: editada.version, fiscal: true },
            e.ctx,
        )
        assert.isTrue(fiscal.fiscal)
        assert.isNull(fiscal.aviso_sin_factura)
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'caja.cambiada')
            .whereRaw(`(payload->>'caja_id')::bigint = ?`, [caja.id])
            .orderBy('id', 'desc')
            .select('payload')
            .first()
        assert.deepEqual(evento.payload.campos, ['fiscal'])
        await libroCuadra(assert, e.B)
    })

    test('aviso con FEL obligatoria: el texto del tablero; si la empresa certifica al emitir, agrega que solo cobra cargos que no se facturan', async ({
        assert,
    }) => {
        assert.equal(
            AVISO_SIN_FACTURA,
            'Lo que se cobre en esta caja no va a la SAT: el cliente recibe un recibo, no una factura.',
        )
        const e = await empresasFel('obligatoria')
        const caja = await new CrearCaja().execute(
            { nombre: unico('Sin factura'), empresa_id: e.B, fiscal: false },
            e.ctx,
        )
        assert.equal(caja.aviso_sin_factura, AVISO_SIN_FACTURA)
        // una caja con factura no lleva aviso
        const conFactura = await new CrearCaja().execute(
            { nombre: unico('Con factura'), empresa_id: e.B },
            e.ctx,
        )
        assert.isNull(conFactura.aviso_sin_factura)

        // dato anterior al 25 nov: un servicio que certifica al emitir
        await servicioFel(e, 'emitir', '112.00', await crearClienteFila(datosNit()))
        const cajas = await listarCajas(undefined, [e.B])
        const vista = cajas.find((c) => c.id === caja.id)
        assert.equal(vista!.aviso_sin_factura, `${AVISO_SIN_FACTURA} ${AVISO_SIN_FACTURA_AL_EMITIR}`)
        assert.include(vista!.aviso_sin_factura!, 'solo cobra cargos que no se facturan')

        // sin FEL obligatoria no hay aviso
        const sinFel = await empresasFel('opcional')
        const otra = await new CrearCaja().execute(
            { nombre: unico('Sin factura'), empresa_id: sinFel.B, fiscal: false },
            sinFel.ctx,
        )
        assert.isNull(otra.aviso_sin_factura)
    })

    test('caja chica: el encargado (cajero_id) es obligatorio al crearla y no se puede quitar; en la de cobros sigue opcional', async ({
        assert,
        client,
    }) => {
        const e = await empresasFel('obligatoria')
        const sin = {
            promesa: new CrearCaja().execute(
                { nombre: unico('Chica'), tipo: 'gastos', empresa_id: e.B },
                e.ctx,
            ),
        }
        assert.deepEqual(await camposDe(sin.promesa), ['cajero_id'])
        const http = await client
            .post('/api/v1/cajas')
            .bearerToken(e.token)
            .header('X-Empresa-Id', String(e.B))
            .json({ nombre: unico('Chica'), tipo: 'gastos', cajero_id: null })
        assert.equal(http.status(), 422)
        assert.equal(http.header('content-type')?.split(';')[0], 'application/problem+json')
        assert.deepEqual(
            (http.body() as { errors: Array<{ field: string }> }).errors.map((x) => x.field),
            ['cajero_id'],
        )

        const chica = await new CrearCaja().execute(
            { nombre: unico('Chica'), tipo: 'gastos', empresa_id: e.B, cajero_id: e.usuarioId },
            e.ctx,
        )
        assert.equal(chica.cajero_id, e.usuarioId)
        assert.deepEqual(
            await camposDe(
                new EditarCaja().execute(
                    { caja_id: chica.id, version: chica.version, cajero_id: null },
                    e.ctx,
                ),
            ),
            ['cajero_id'],
        )

        const cobros = await new CrearCaja().execute({ nombre: unico('Cobros'), empresa_id: e.B }, e.ctx)
        assert.isNull(cobros.cajero_id)
    })

    test('GET /recibos: resumen de todo el filtro (no de la página) y facturas[] con número, descripción y monto aplicado', async ({
        assert,
        client,
    }) => {
        const e = await empresasFel('obligatoria')
        const caja = await cajaSinFactura(e)
        const s = await servicioFel(e, 'pagar', '112.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const p1 = await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '12.00', caja_id: caja.id, empresa_id: e.B },
            e.ctx,
        )
        const p2 = await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '100.00', caja_id: caja.id, empresa_id: e.B },
            e.ctx,
        )
        const conceptos = (await db
            .from('billing.facturas_lineas')
            .where('factura_id', f.id)
            .orderBy('id')
            .select('concepto')) as Array<{ concepto: string }>
        const sv = (await db
            .from('core.servicios as sv')
            .join('network.planes as pl', 'pl.id', 'sv.plan_id')
            .where('sv.id', s.servicioId)
            .select('sv.codigo', 'pl.nombre')
            .firstOrFail()) as { codigo: string; nombre: string }
        const codigoServicio = sv.codigo
        const planNombre = sv.nombre
        const r1 = await reciboDePago(p1.id)
        assert.match(r1!.cliente_codigo!, /^C-/)
        assert.deepEqual(r1!.facturas, [
            {
                factura_id: f.id,
                numero: `#${f.id}`,
                descripcion: conceptos.map((c) => c.concepto).join(' · '),
                monto: '12.00',
                servicio_codigo: codigoServicio,
                servicio_descripcion: planNombre,
            },
        ])
        assert.equal((await reciboDePago(p2.id))!.facturas[0]!.monto, '100.00')

        await new AnularPago().execute({ pago_id: p2.id, motivo: 'billete falso' }, e.ctx)
        const pagina = await listarRecibos({ limit: 1, caja_id: caja.id }, [e.B])
        assert.lengthOf(pagina.data, 1)
        assert.isNotNull(pagina.nextCursor)
        assert.deepEqual(pagina.resumen, {
            total_vigente: '12.00',
            anulados: '100.00',
            cantidad: 2,
            cantidad_anulados: 1,
        })
        // otro filtro: otra caja, sin recibos
        const otra = await cajaSinFactura(e)
        const vacia = await listarRecibos({ limit: 1, caja_id: otra.id }, [e.B])
        assert.deepEqual(vacia.resumen, {
            total_vigente: '0.00',
            anulados: '0.00',
            cantidad: 0,
            cantidad_anulados: 0,
        })

        const http = await client
            .get(`/api/v1/recibos?limit=1&caja_id=${caja.id}`)
            .bearerToken(e.token)
            .header('X-Empresa-Id', String(e.B))
        assert.equal(http.status(), 200)
        const cuerpo = http.body() as {
            data: Array<{ facturas: Array<Record<string, unknown>> }>
            resumen: Record<string, unknown>
        }
        assert.deepEqual(cuerpo.resumen, {
            total_vigente: '12.00',
            anulados: '100.00',
            cantidad: 2,
            cantidad_anulados: 1,
        })
        assert.sameMembers(Object.keys(cuerpo.data[0]!.facturas[0]!), [
            'factura_id',
            'numero',
            'descripcion',
            'monto',
            'servicio_codigo',
            'servicio_descripcion',
        ])
        const porPago = await client
            .get(`/api/v1/pagos/${p1.id}/recibo`)
            .bearerToken(e.token)
            .header('X-Empresa-Id', String(e.B))
        assert.deepEqual((porPago.body() as { facturas: unknown }).facturas, r1!.facturas)
        await libroCuadra(assert, e.B)
    })

    test('datos para el panel: abonos con fecha y caja, recibo anulado, ultimo_cierre y certifica_al_emitir', async ({
        assert,
        client,
    }) => {
        const e = await empresasFel('obligatoria')
        const caja = await cajaSinFactura(e)
        assert.isNull(caja.ultimo_cierre)
        assert.isFalse(caja.certifica_al_emitir)
        const s = await servicioFel(e, 'pagar', '112.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const p1 = await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '12.00', caja_id: caja.id, empresa_id: e.B },
            e.ctx,
        )
        const sinAnular = await verFactura(f.id)
        assert.isNull(sinAnular.recibo_anulado_numero)
        assert.lengthOf(sinAnular.abonos!, 1)
        assert.deepEqual(
            { ...sinAnular.abonos![0]!, fecha: undefined },
            { pago_id: p1.id, monto: '12.00', fecha: undefined, caja_id: caja.id, caja_nombre: caja.nombre },
        )
        assert.match(sinAnular.abonos![0]!.fecha, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)

        await new AnularPago().execute({ pago_id: p1.id, motivo: 'billete falso' }, e.ctx)
        const recibo = await reciboDePago(p1.id)
        const anulada = await verFactura(f.id)
        assert.equal(anulada.recibo_anulado_numero, recibo!.numero)
        assert.deepEqual(anulada.abonos, [])
        assert.isNull(anulada.recibo_numero)

        const http = await client
            .get(`/api/v1/facturas?cliente_id=${s.clienteId}`)
            .bearerToken(e.token)
            .header('X-Empresa-Id', String(e.B))
        const lista = http.body() as {
            data: Array<{ id: number; recibo_anulado_numero: number | null; abonos: unknown[] }>
        }
        const fila = lista.data.find((x) => x.id === f.id)!
        assert.equal(fila.recibo_anulado_numero, recibo!.numero)
        assert.deepEqual(fila.abonos, [])

        // ultimo_cierre: null hasta cerrar un turno; después, el fin del último
        await new CerrarCaja().execute(
            { caja_id: caja.id, contado: caja.fondo_fijo_efectivo, entregado_a: e.usuarioId },
            e.ctx,
        )
        const cajas = await listarCajas(undefined, [e.B])
        const cerrada = cajas.find((c) => c.id === caja.id)!
        assert.instanceOf(cerrada.ultimo_cierre, Date)
        const httpCajas = await client
            .get('/api/v1/cajas')
            .bearerToken(e.token)
            .header('X-Empresa-Id', String(e.B))
        const viaApi = httpCajas.body() as Array<{
            id: number
            ultimo_cierre: string | null
            certifica_al_emitir: boolean
        }>
        const dato = Array.isArray(viaApi) ? viaApi : (httpCajas.body() as { data: typeof viaApi }).data
        const c = dato.find((x) => x.id === caja.id)!
        assert.isString(c.ultimo_cierre)
        assert.isFalse(c.certifica_al_emitir)

        // dato anterior al 25 nov: un servicio que certifica al emitir
        await servicioFel(e, 'emitir', '112.00', await crearClienteFila(datosNit()))
        const cajasDespues = await listarCajas(undefined, [e.B])
        const despues = cajasDespues.find((x) => x.id === caja.id)!
        assert.isTrue(despues.certifica_al_emitir)
        assert.include(despues.aviso_sin_factura!, AVISO_SIN_FACTURA_AL_EMITIR)
        await libroCuadra(assert, e.B)
    })
})
