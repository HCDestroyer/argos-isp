import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import RegistrarPago from '#billing/actions/registrar_pago'
import CerrarCaja from '#ledger/actions/cerrar_caja'
import DepositarCaja from '#ledger/actions/depositar_caja'
import AnularDeposito from '#ledger/actions/anular_deposito'
import RevertirAsiento from '#ledger/actions/revertir_asiento'
import ImportarExtracto from '#ledger/actions/importar_extracto'
import ConciliarLinea from '#ledger/actions/conciliar_linea'
import AnularConciliacion from '#ledger/actions/anular_conciliacion'
import PedirAprobacionDiferencia from '#ledger/actions/pedir_aprobacion_diferencia'
import RechazarDiferencia from '#ledger/actions/rechazar_diferencia'
import { lineasDeExtracto } from '#ledger/conciliacion'
import { motivosEfectivos } from '#ledger/diferencias_conciliacion'
import { hoyGuatemala } from '#ledger/fechas'
import { contextoPrueba } from '#tests/ayudas'
import { saldoCustodia } from '#ledger/custodia'
import { esperadoDelTurno } from '#ledger/resumen_turno'
import { resumenFondosEnTransito } from '#ledger/transitos'
import { CUENTAS_GT } from '#fiscal/l10n/gt/cuentas'
import { codigoCaja, errorDe, saldoCuenta, servicioFacturado } from '#tests/contabilidad/ayudas_contabilidad'
import { prepararEmpresasGt, type EmpresasGt } from '#tests/ledger/ayudas_bancos'

const dosDecimales = (valor: { toFixed: (n: number) => string }) => valor.toFixed(2)

/**
 * B5 del plan de contabilidad (corrige E3): anular un depósito que el banco aún no muestra. El
 * efectivo vuelve a donde estaba (custodia o turno), deja de estar en camino y su boleta queda libre.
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

/**
 * 1.1.11 = depósitos y traslados en camino (sin los anulados). No usa `afirmarLibro`: sus invariantes
 * 13 aún no conocen `ledger.depositos_anulaciones` (pedido al auditor en `integration/a3.md`).
 */
async function transitoCuadra(assert: { deepEqual: (a: unknown, b: unknown) => void }, empresaId: number) {
    const [resumen] = await resumenFondosEnTransito([empresaId])
    assert.deepEqual(
        { diferencia: resumen!.diferencia, cuadra: resumen!.cuadra },
        { diferencia: '0.00', cuadra: true },
    )
}

async function turnoAbierto(cajaId: number): Promise<number> {
    const fila = await db
        .from('ledger.cajas_turnos')
        .where('caja_id', cajaId)
        .whereNull('cerrado_en')
        .select('id')
        .firstOrFail()
    return Number(fila.id)
}

test.group('B5 · anular depósito', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('desde un turno abierto: vuelve al esperado, sale de tránsito, la boleta queda libre y el libro cuadra', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const { cajaId, caja } = await cobrar(e, '150.00')
        const turnoId = await turnoAbierto(cajaId)
        const banco = e.banco.get(e.B)!
        const mal = await new DepositarCaja().execute(
            {
                caja_id: cajaId,
                desde: 'turno',
                monto: '100.00',
                boleta: 'B5-1',
                cuenta_bancaria_id: banco.id,
            },
            e.ctx,
        )
        assert.equal(dosDecimales(await esperadoDelTurno(db.connection(), turnoId)), '150.00')

        // el reverso directo remite a la anulación del depósito
        const asiento = await db
            .from('ledger.asientos')
            .where({ origen_tipo: 'deposito', origen_id: mal.id })
            .select('id')
            .firstOrFail()
        const directo = await errorDe(
            new RevertirAsiento().execute({ asiento_id: Number(asiento.id), motivo: 'prueba' }, e.ctx),
        )
        assert.equal(directo.codigo, 'reverso_por_documento')
        assert.include(directo.detalle, 'POST /depositos/:id/anular')

        const anulado = await new AnularDeposito().execute(
            { deposito_id: mal.id, motivo: 'monto mal digitado' },
            e.ctx,
        )
        assert.isTrue(anulado.anulado)
        assert.equal(anulado.motivo_anulacion, 'monto mal digitado')
        // 100 fondo + 150 cobro: el depósito anulado ya no resta
        assert.equal(dosDecimales(await esperadoDelTurno(db.connection(), turnoId)), '250.00')
        // la cuenta de la caja: 150 cobrados (el fondo de apertura no tiene asiento)
        assert.equal(await saldoCuenta(e.B, caja), '150.00')
        assert.equal(Number(await saldoCuenta(e.B, TRANSITO)), 0)
        const [resumen] = await resumenFondosEnTransito([e.B])
        assert.deepEqual(
            { pendiente: resumen!.pendiente, cuadra: resumen!.cuadra },
            { pendiente: '0.00', cuadra: true },
        )
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'caja.deposito_anulado')
            .whereRaw(`(payload->>'deposito_id')::bigint = ?`, [mal.id])
            .firstOrFail()
        assert.containSubset(evento.payload, {
            origen: 'turno',
            monto: '100.00',
            motivo: 'monto mal digitado',
        })

        // otra vez: 409; y el correcto con la misma boleta
        const otraVez = await errorDe(
            new AnularDeposito().execute({ deposito_id: mal.id, motivo: 'x' }, e.ctx),
        )
        assert.deepEqual([otraVez.status, otraVez.codigo], [409, 'deposito_anulado'])
        const bien = await new DepositarCaja().execute(
            { caja_id: cajaId, desde: 'turno', monto: '80.00', boleta: 'B5-1', cuenta_bancaria_id: banco.id },
            e.ctx,
        )
        assert.equal(bien.estado, 'en_transito')
        const repetido = await errorDe(
            new DepositarCaja().execute(
                {
                    caja_id: cajaId,
                    desde: 'turno',
                    monto: '10.00',
                    boleta: 'B5-1',
                    cuenta_bancaria_id: banco.id,
                },
                e.ctx,
            ),
        )
        assert.deepEqual([repetido.status, repetido.codigo], [409, 'deposito_duplicado'])
        assert.equal(dosDecimales(await esperadoDelTurno(db.connection(), turnoId)), '170.00')
        await transitoCuadra(assert, e.B)
    })

    test('desde la custodia: el efectivo vuelve a la custodia de quien depositó; turno cerrado responde 409', async ({
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const { cajaId } = await cobrar(e, '150.00')
        const banco = e.banco.get(e.B)!
        // del turno abierto (antes de cerrar) para la prueba del turno cerrado
        const delTurno = await new DepositarCaja().execute(
            { caja_id: cajaId, desde: 'turno', monto: '20.00', boleta: 'B5-T', cuenta_bancaria_id: banco.id },
            e.ctx,
        )
        // «lo deposito yo»: 100 fondo + 150 − 20 = 230; queda el fondo de 100, se entregan 130
        await new CerrarCaja().execute(
            { caja_id: cajaId, contado: '230.00', fondo_siguiente: '100.00', entregado_a: e.usuarioId },
            e.ctx,
        )
        assert.equal(dosDecimales(await saldoCustodia(db.connection(), e.B, e.usuarioId)), '130.00')
        const deposito = await new DepositarCaja().execute(
            { monto: '130.00', boleta: 'B5-C', cuenta_bancaria_id: banco.id, empresa_id: e.B },
            e.ctx,
        )
        assert.equal(dosDecimales(await saldoCustodia(db.connection(), e.B, e.usuarioId)), '0.00')
        assert.equal(await saldoCuenta(e.B, CUSTODIA), '0.00')

        const anulado = await new AnularDeposito().execute(
            { deposito_id: deposito.id, motivo: 'el banco rechazó la boleta' },
            e.ctx,
        )
        assert.isTrue(anulado.anulado)
        assert.equal(dosDecimales(await saldoCustodia(db.connection(), e.B, e.usuarioId)), '130.00')
        assert.equal(await saldoCuenta(e.B, CUSTODIA), '130.00')

        const cerrado = await errorDe(
            new AnularDeposito().execute({ deposito_id: delTurno.id, motivo: 'tarde' }, e.ctx),
        )
        assert.deepEqual([cerrado.status, cerrado.codigo], [409, 'turno_cerrado'])
        await transitoCuadra(assert, e.B)
    })

    test('POST /depositos/:id/anular pide cajas.anular_deposito y es idempotente', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const { cajaId } = await cobrar(e, '150.00')
        const banco = e.banco.get(e.B)!
        const deposito = await new DepositarCaja().execute(
            { caja_id: cajaId, desde: 'turno', monto: '50.00', boleta: 'B5-H', cuenta_bancaria_id: banco.id },
            e.ctx,
        )
        const { token: cajero } = await usuarioConRoles(['cajero'])
        await estado(
            client
                .post(`/api/v1/depositos/${deposito.id}/anular`)
                .header('X-Empresa-Id', String(e.B))
                .json({ motivo: 'sin permiso' })
                .bearerToken(cajero),
            403,
        )
        const { token } = await usuarioConRoles(['contabilidad'])
        const pedir = () =>
            client
                .post(`/api/v1/depositos/${deposito.id}/anular`)
                .header('X-Empresa-Id', String(e.B))
                .header('Idempotency-Key', `b5-dep-${deposito.id}`)
                .json({ motivo: 'boleta equivocada' })
                .bearerToken(token)
        const primera = await estado(pedir(), 200)
        assert.isTrue(primera.body().anulado)
        const segunda = await estado(pedir(), 200)
        assert.equal(segunda.body().id, deposito.id)
        const lista = await estado(
            client
                .get('/api/v1/bancos/depositos')
                .qs({ anulados: 'solo' })
                .header('X-Empresa-Id', String(e.B))
                .bearerToken(token),
            200,
        )
        assert.include(
            lista.body().data.map((d: { id: number }) => d.id),
            deposito.id,
        )
    })

    test('datos para el panel: quién registró, cajero del turno, asiento, reverso y diferencia por aprobar', async ({
        client,
        assert,
    }) => {
        const e = await prepararEmpresasGt()
        const { cajaId } = await cobrar(e, '150.00')
        const turnoId = await turnoAbierto(cajaId)
        const banco = e.banco.get(e.B)!
        const deposito = await new DepositarCaja().execute(
            {
                caja_id: cajaId,
                desde: 'turno',
                monto: '100.00',
                boleta: 'B5-DAT',
                cuenta_bancaria_id: banco.id,
            },
            e.ctx,
        )
        const turno = await db
            .from('ledger.cajas_turnos as t')
            .leftJoin('core.usuarios as u', 'u.id', 't.abierto_por')
            .where('t.id', turnoId)
            .select('t.abierto_por', 'u.nombre')
            .firstOrFail()
        const actor = await db.from('core.usuarios').where('id', e.usuarioId).select('nombre').firstOrFail()
        const asiento = await db
            .from('ledger.asientos')
            .where({ origen_tipo: 'deposito', origen_id: deposito.id })
            .whereNull('reversa_de')
            .select('id')
            .firstOrFail()
        assert.isNotNull(turno.abierto_por)
        assert.containSubset(deposito, {
            registrado_por: e.usuarioId,
            registrado_por_nombre: actor.nombre,
            turno_cajero_id: Number(turno.abierto_por),
            turno_cajero_nombre: turno.nombre,
            asiento_id: Number(asiento.id),
            asiento_reverso_id: null,
            diferencia_pendiente_id: null,
        })

        // el banco muestra Q 80: el faltante de Q 20 pasa del tope y queda «Diferencia por aprobar»
        const hoy = hoyGuatemala()
        const ext = await new ImportarExtracto().execute(
            {
                cuenta_bancaria_id: banco.id,
                desde: hoy,
                hasta: hoy,
                saldo_inicial: '0.00',
                saldo_final: '80.00',
                lineas: [{ fecha: hoy, descripcion: 'DEPOSITO B5-DAT', monto: '80.00' }],
            },
            e.ctx,
        )
        const [linea] = await lineasDeExtracto(ext.id)
        const motivos = await motivosEfectivos(e.B)
        const faltante = motivos.find((m) => m.codigo === 'faltante_deposito')!
        const pedida = await new PedirAprobacionDiferencia().execute(
            {
                linea_id: Number(linea!.id),
                depositos: [deposito.id],
                diferencias: [{ motivo_id: faltante.id, monto: '20.00' }],
                explicacion: 'la boleta dice Q 80',
            },
            e.ctx,
        )
        const { token, usuario: otro } = await usuarioConRoles(['contabilidad'])
        const leer = async () => {
            const lista = await estado(
                client
                    .get('/api/v1/bancos/depositos')
                    .qs({ anulados: 'incluir' })
                    .header('X-Empresa-Id', String(e.B))
                    .bearerToken(token),
                200,
            )
            return lista.body().data.find((d: { id: number }) => d.id === deposito.id)
        }
        assert.containSubset(await leer(), {
            diferencia_pendiente_id: pedida.id,
            turno_cajero_nombre: turno.nombre,
            asiento_id: Number(asiento.id),
        })
        const enAprobacion = await errorDe(
            new AnularDeposito().execute({ deposito_id: deposito.id, motivo: 'x' }, e.ctx),
        )
        assert.equal(enAprobacion.codigo, 'deposito_en_aprobacion')

        // rechazada: ya no espera aprobación y se puede anular; el reverso queda enlazado
        await new RechazarDiferencia().execute(
            { diferencia_id: pedida.id, motivo: 'se cuenta otra vez' },
            contextoPrueba(otro.id),
        )
        const sinPendiente = await leer()
        assert.isNull(sinPendiente.diferencia_pendiente_id)
        const anulado = await new AnularDeposito().execute(
            { deposito_id: deposito.id, motivo: 'boleta equivocada' },
            e.ctx,
        )
        const reverso = await db
            .from('ledger.depositos_anulaciones')
            .where('deposito_id', deposito.id)
            .select('asiento_id')
            .firstOrFail()
        assert.containSubset(anulado, {
            anulado_por: e.usuarioId,
            anulado_por_nombre: actor.nombre,
            asiento_id: Number(asiento.id),
            asiento_reverso_id: Number(reverso.asiento_id),
            diferencia_pendiente_id: null,
        })
        // y el diario filtra por el origen del depósito
        const diario = await estado(
            client
                .get('/api/v1/libro/diario')
                .qs({ origen_tipo: 'deposito', origen_id: deposito.id })
                .header('X-Empresa-Id', String(e.B))
                .bearerToken(token),
            200,
        )
        assert.sameMembers(
            diario.body().data.map((a: { id: number }) => a.id),
            [Number(asiento.id), Number(reverso.asiento_id)],
        )
        await transitoCuadra(assert, e.B)
    })

    test('con la llegada revertida y guardada antes que la salida en la tabla: revierte la salida, no la llegada', async ({
        assert,
    }) => {
        // Falla de CI (au_b5): el depósito tiene dos asientos sin `reversa_de` (salida y llegada) y la
        // búsqueda tomaba el que Postgres devolviera primero. Aquí se fuerza que la llegada quede antes
        // que la salida en el heap: filas abortadas + VACUUM dejan hueco en las páginas de antes.
        const e = await prepararEmpresasGt()
        const { cajaId, caja } = await cobrar(e, '150.00')
        const banco = e.banco.get(e.B)!
        const relleno = await db.transaction()
        try {
            await relleno.rawQuery(
                `INSERT INTO ledger.asientos (fecha, descripcion, origen_tipo, empresa_id)
                 SELECT current_date, repeat('x', 400), 'ajuste', ? FROM generate_series(1, 400)`,
                [e.B],
            )
        } finally {
            await relleno.rollback()
        }
        const deposito = await new DepositarCaja().execute(
            {
                caja_id: cajaId,
                desde: 'turno',
                monto: '40.00',
                boleta: 'B5-HEAP',
                cuenta_bancaria_id: banco.id,
            },
            e.ctx,
        )
        await db.rawQuery('VACUUM ledger.asientos')
        const hoy = hoyGuatemala()
        const ext = await new ImportarExtracto().execute(
            {
                cuenta_bancaria_id: banco.id,
                desde: hoy,
                hasta: hoy,
                saldo_inicial: '0.00',
                saldo_final: '40.00',
                lineas: [{ fecha: hoy, descripcion: 'DEPOSITO', referencia: 'B5-HEAP', monto: '40.00' }],
            },
            e.ctx,
        )
        const [linea] = await lineasDeExtracto(ext.id)
        const conciliacion = await new ConciliarLinea().execute(
            { linea_id: Number(linea!.id), depositos: [deposito.id] },
            e.ctx,
        )
        await new AnularConciliacion().execute({ conciliacion_id: conciliacion.id, motivo: 'heap' }, e.ctx)

        // precondición: en orden físico la primera fila sin `reversa_de` es la llegada (ya revertida)
        const fisico = await db.rawQuery(
            `SELECT a.id, EXISTS (SELECT 1 FROM ledger.asientos r WHERE r.reversa_de = a.id) AS revertido
               FROM ledger.asientos a
              WHERE a.origen_tipo = 'deposito' AND a.origen_id = ? AND a.reversa_de IS NULL
              ORDER BY a.ctid`,
            [deposito.id],
        )
        assert.lengthOf(fisico.rows, 2)
        assert.isTrue(fisico.rows[0].revertido)
        const salida = Number(fisico.rows[1].id)

        const anulado = await new AnularDeposito().execute(
            { deposito_id: deposito.id, motivo: 'nunca llegó' },
            e.ctx,
        )
        const reverso = await db
            .from('ledger.asientos')
            .where('id', anulado.asiento_reverso_id!)
            .select('reversa_de')
            .firstOrFail()
        assert.equal(Number(reverso.reversa_de), salida)
        assert.equal(await saldoCuenta(e.B, caja), '150.00')
        assert.equal(Number(await saldoCuenta(e.B, TRANSITO)), 0)
        await transitoCuadra(assert, e.B)
    })
})
