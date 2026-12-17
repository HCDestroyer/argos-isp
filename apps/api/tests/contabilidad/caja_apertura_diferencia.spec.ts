import { test } from '@japa/runner'
import { contextoPrueba, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { crearEmpresaFila } from '#tests/core/fabricas'
import { unicoBd } from '#tests/billing/ayudas_billing'
import RegistrarPago from '#billing/actions/registrar_pago'
import AbrirCaja from '#ledger/actions/abrir_caja'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import CrearCaja from '#ledger/actions/crear_caja'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'
import ActualizarLocalizacion from '#fiscal/actions/actualizar_localizacion'
import { CUENTAS } from '#ledger/plan_cuentas'
import { codigoCaja, lineas, saldoCuenta, servicioFacturado } from '#tests/contabilidad/ayudas_contabilidad'
import { afirmarLibro, verificarLibro } from '#tests/contabilidad/verificar_libro'

/**
 * Auditor contable · abrir caja con diferencia (diseño «Abrir y cerrar caja» aprobado por el PM el
 * 16 dic 2026, decisión del líder): con motivo, la apertura deja un asiento `apertura_caja`
 * (faltante 5.2.06 / Caja, sobrante Caja / 4.1.04) sin cargo a nadie, y la cuenta de la caja sigue
 * igual al efectivo contado. Se exige `exigirFondoEsperado`: la diferencia con motivo y su asiento es
 * legítima; la de un cliente de antes (solo `fondo_inicial`, sin motivo ni asiento) se sigue marcando.
 */

const ESTRICTO = { exigirFondoEsperado: true }

/** Empresa con su caja de cobros y el fondo fijo (Q200) puesto en la cuenta de la caja. */
async function prepararCaja() {
    const empresaId = await crearEmpresaFila()
    const { usuario } = await usuarioConRoles(['admin'])
    const ctx = contextoPrueba(usuario.id)
    await new ActualizarLocalizacion().execute({ empresa_id: empresaId }, ctx)
    const caja = await new CrearCaja().execute(
        { nombre: await unicoBd('Caja'), cajero_id: usuario.id, empresa_id: empresaId },
        ctx,
    )
    const cuentaCaja = await codigoCaja(caja.id)
    // el fondo fijo entra a la caja (documento propio: asiento manual contra saldos de apertura)
    await new RegistrarAsiento().execute(
        {
            empresa_id: empresaId,
            descripcion: 'Fondo fijo de la caja (auditor)',
            origen_tipo: 'ajuste',
            movimientos: [
                { cuenta: cuentaCaja, debe: '200.00' },
                { cuenta: CUENTAS.SALDOS_APERTURA, haber: '200.00' },
            ],
        },
        ctx,
    )
    return { empresaId, cajaId: caja.id, cuentaCaja, ctx }
}
type Caja = Awaited<ReturnType<typeof prepararCaja>>

async function cobrar(c: Caja, monto: string) {
    const s = await servicioFacturado(c.empresaId, '2026-10-01', { instalacion: '2026-09-01' })
    await new RegistrarPago().execute(
        { cliente_id: s.clienteId, metodo: 'caja', monto, caja_id: c.cajaId, empresa_id: c.empresaId },
        c.ctx,
    )
}

test.group('Auditor contable · abrir caja con diferencia (16 dic)', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('faltante y sobrante al abrir: asiento sin cargo a nadie, cierres cuadrados y caja = efectivo contado', async ({
        assert,
    }) => {
        const c = await prepararCaja()

        // turno 1: abre con el fondo fijo, cobra Q150 y cierra con todo (Q350 quedan en la caja)
        const t1 = await new AbrirCaja().execute({ caja_id: c.cajaId }, c.ctx)
        assert.equal(t1.fondo_inicial, '200.00')
        await cobrar(c, '150.00')
        const c1 = await new CerrarCaja().execute({ caja_id: c.cajaId, contado: '350.00' }, c.ctx)
        assert.equal(c1.diferencia, '0.00')
        assert.equal(await saldoCuenta(c.empresaId, c.cuentaCaja), '350.00')
        await afirmarLibro(assert, c.empresaId, ESTRICTO)

        // turno 2: se cuentan Q330 de Q350 esperados: faltante Q20 con motivo, a 5.2.06 sin cliente
        const t2 = await new AbrirCaja().execute(
            {
                caja_id: c.cajaId,
                denominaciones: [
                    { valor: '100', cantidad: 3 },
                    { valor: '20', cantidad: 1 },
                    { valor: '10', cantidad: 1 },
                ],
                motivo: 'falto_al_cerrar',
                nota: 'Faltó un billete de Q20',
            },
            c.ctx,
        )
        assert.equal(t2.fondo_esperado, '350.00')
        assert.equal(t2.fondo_inicial, '330.00')
        assert.deepEqual(await lineas('apertura_caja', t2.id), [
            [CUENTAS.FALTANTES_CAJA, '20.00', '0.00'],
            [c.cuentaCaja, '0.00', '20.00'],
        ])
        assert.equal(await saldoCuenta(c.empresaId, c.cuentaCaja), '330.00')
        await afirmarLibro(assert, c.empresaId, ESTRICTO)
        // el cierre parte de lo contado al abrir: cerrar con Q330 cuadra (la apertura no pasa al cierre)
        const c2 = await new CerrarCaja().execute({ caja_id: c.cajaId, contado: '330.00' }, c.ctx)
        assert.equal(c2.esperado, '330.00')
        assert.equal(c2.diferencia, '0.00')
        assert.lengthOf(await lineas('cierre_caja', c2.id), 0)

        // turno 3: se cuentan Q345 de Q330: sobrante Q15 con motivo, a 4.1.04
        const t3 = await new AbrirCaja().execute(
            {
                caja_id: c.cajaId,
                denominaciones: [
                    { valor: '100', cantidad: 3 },
                    { valor: '20', cantidad: 2 },
                    { valor: '5', cantidad: 1 },
                ],
                motivo: 'error_al_contar',
                nota: 'Se contó mal al cerrar',
            },
            c.ctx,
        )
        assert.equal(t3.fondo_esperado, '330.00')
        assert.deepEqual(await lineas('apertura_caja', t3.id), [
            [c.cuentaCaja, '15.00', '0.00'],
            [CUENTAS.SOBRANTES_CAJA, '0.00', '15.00'],
        ])
        // cobra Q55 y cierra con Q399: faltante de cierre Q1 (asiento cierre_caja, el de siempre)
        await cobrar(c, '55.00')
        const c3 = await new CerrarCaja().execute(
            { caja_id: c.cajaId, contado: '399.00', motivo: 'faltante de prueba' },
            c.ctx,
        )
        assert.equal(c3.esperado, '400.00') // 345 contados al abrir + 55
        assert.equal(c3.diferencia, '-1.00')

        // la cuenta de la caja = lo contado al cerrar el último turno; 5.2.06 y 4.1.04 con lo suyo
        assert.equal(await saldoCuenta(c.empresaId, c.cuentaCaja), '399.00')
        assert.equal(await saldoCuenta(c.empresaId, CUENTAS.FALTANTES_CAJA), '21.00')
        assert.equal(await saldoCuenta(c.empresaId, CUENTAS.SOBRANTES_CAJA), '-15.00')
        assert.deepEqual(await verificarLibro(c.empresaId, ESTRICTO), [])
    })

    test('cliente de antes: fondo_inicial distinto sin motivo no deja asiento y exigirFondoEsperado lo marca', async ({
        assert,
    }) => {
        const c = await prepararCaja()
        const t = await new AbrirCaja().execute({ caja_id: c.cajaId, fondo_inicial: '150.00' }, c.ctx)
        assert.isNull(t.motivo_apertura)
        assert.lengthOf(await lineas('apertura_caja', t.id), 0)
        // sin la exigencia (suites viejas) el libro está bien: no hay asiento ni documento de apertura
        await afirmarLibro(assert, c.empresaId)
        const estricto = await verificarLibro(c.empresaId, ESTRICTO)
        const marcadas = estricto.map((v) => v.invariante.split(' ')[0])
        assert.deepEqual(marcadas, ['4.apertura_con_fondo_distinto_del_esperado'])

        // ataque: un asiento apertura_caja sobre un turno sin motivo (o sin turno) se marca, y la caja
        // deja de cuadrar con sus documentos
        await new RegistrarAsiento().execute(
            {
                empresa_id: c.empresaId,
                descripcion: 'Apertura inventada (auditor)',
                origen_tipo: 'apertura_caja',
                origen_id: t.id,
                movimientos: [
                    { cuenta: CUENTAS.FALTANTES_CAJA, debe: '50.00' },
                    { cuenta: c.cuentaCaja, haber: '50.00' },
                ],
            },
            c.ctx,
        )
        await new RegistrarAsiento().execute(
            {
                empresa_id: c.empresaId,
                descripcion: 'Apertura sin turno (auditor)',
                origen_tipo: 'apertura_caja',
                origen_id: 999_999_999,
                movimientos: [
                    { cuenta: c.cuentaCaja, debe: '1.00' },
                    { cuenta: CUENTAS.SOBRANTES_CAJA, haber: '1.00' },
                ],
            },
            c.ctx,
        )
        const violaciones = await verificarLibro(c.empresaId)
        const rotas = new Set(violaciones.map((v) => v.invariante.split(' ')[0]))
        assert.isTrue(rotas.has('4.apertura_mal_contabilizada'))
        assert.isTrue(rotas.has('4.saldo_de_caja_o_banco_distinto_de_sus_documentos'))
        assert.isTrue(rotas.has('6.documento_y_asiento_de_empresas_distintas'))
        assert.isFalse(rotas.has('9.origen_de_asiento_desconocido'))
    })
})
