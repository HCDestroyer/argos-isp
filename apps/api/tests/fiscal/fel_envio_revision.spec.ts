import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { soloEmpresaPrincipal } from '#tests/ayudas'
import { crearClienteFila } from '#tests/core/fabricas'
import {
    adelantarReintento,
    cola,
    datosNit,
    dtesDe,
    empresasFel,
    factura,
    servicioFel,
} from '#tests/fiscal/ayudas_fel'
import { errorDe } from '#tests/contabilidad/ayudas_contabilidad'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import { controlFelFalso } from '#fiscal/fel/falso'
import CertificarDte, { PrepararEnvioDte } from '#fiscal/actions/certificar_dte'
import AnularFactura from '#billing/actions/anular_factura'
import AnularPago from '#billing/actions/anular_pago'
import RegistrarPago from '#billing/actions/registrar_pago'
import { proveedorFel } from '#fiscal/fel/proveedor'

/**
 * Revisión independiente del envío FEL en tres pasos (#538): carreras entre la anulación de la factura
 * y la cola, y un DTE que ya se envió nunca se descarta ni se rechaza sin consultar al certificador.
 */

/** El certificador falso se comporta como INFILE (`reenvioIdempotente`) mientras dure. */
function comoInfile() {
    const falso = proveedorFel('falso') as unknown as { reenvioIdempotente?: boolean }
    const antes = falso.reenvioIdempotente
    Object.defineProperty(falso, 'reenvioIdempotente', { value: true, configurable: true, writable: true })
    return () => {
        Object.defineProperty(falso, 'reenvioIdempotente', {
            value: antes,
            configurable: true,
            writable: true,
        })
    }
}

/**
 * Procesa lo que otras pruebas dejaron en la cola y reinicia el falso: las respuestas que esta prueba
 * encola (`siguiente`) son para sus DTE.
 */
async function sinPendientesAjenos(e: Parameters<typeof cola>[0]) {
    await cola(e)
    controlFelFalso.reiniciar()
}

function estadoDte(facturaId: number) {
    return dtesDe('factura', facturaId).then((r) => r[0]!.estado as string)
}

type ConLibro = { anularEnElLibro: (...args: unknown[]) => Promise<void> }

test.group('FEL · revisión del envío en tres pasos', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('H1: la cola no puede pasar el DTE a enviando entre la lectura de la anulación y el libro', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const [dte] = await dtesDe('factura', f.id)
        assert.equal(dte!.estado, 'pendiente')

        // el paso 1 de la cola corre justo antes de que la anulación escriba en el libro
        const prototipo = AnularFactura.prototype as unknown as ConLibro
        const original = prototipo.anularEnElLibro
        let paso1: Awaited<ReturnType<PrepararEnvioDte['execute']>> | null = null
        prototipo.anularEnElLibro = async function (this: unknown, ...args: unknown[]) {
            paso1 = await new PrepararEnvioDte().execute({ dte_id: Number(dte!.id) }, e.ctx)
            return original.apply(this, args)
        }
        try {
            await new AnularFactura().execute({ factura_id: f.id, motivo: 'carrera' }, e.ctx)
        } finally {
            prototipo.anularEnElLibro = original
        }
        // la anulación tenía el DTE bloqueado: el paso 1 lo encontró tomado y no lo envió
        assert.deepEqual(paso1, {
            tipo: 'fin',
            resultado: { dte_id: Number(dte!.id), estado: null, omitido: 'en_proceso' },
        })
        const [final] = await dtesDe('factura', f.id)
        assert.equal(final!.estado, 'rechazado')
        assert.equal(await factura(f.id).then((r) => r.estado), 'anulada')
        await cola(e)
        assert.equal(controlFelFalso.llamadas.certificar, 0)
        await afirmarLibro(assert, e.B)
    })

    test('H1: con el DTE tomado por la cola en ese momento, anular responde 409', async ({ assert }) => {
        const e = await empresasFel('obligatoria')
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const [dte] = await dtesDe('factura', f.id)
        await db.transaction(async (trx) => {
            // la transacción corta de un paso de la cola
            await trx.rawQuery('SELECT id FROM fiscal.dte WHERE id = ? FOR NO KEY UPDATE', [dte!.id])
            const error = await errorDe(
                new AnularFactura().execute({ factura_id: f.id, motivo: 'tomado' }, e.ctx),
            )
            assert.equal(error.codigo, 'dte_en_proceso')
        })
        assert.equal(await factura(f.id).then((r) => r.estado), 'por_certificar')
        // no deja DTE en cola para las pruebas siguientes (el falso responde en orden de llamada)
        await cola(e)
    })

    test('H2: aviso enviado con tiempo agotado y pago anulado después: consulta y toma el certificado, no lo rechaza', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const s = await servicioFel(e, 'pagar')
        const f = s.facturas[0]!
        await sinPendientesAjenos(e)
        const pago = await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '150.00', empresa_id: e.B },
            e.ctx,
        )
        // el certificador lo registra pero la respuesta se corta: error temporal
        controlFelFalso.siguiente.push('caida')
        await cola(e)
        const [dte] = await dtesDe('factura', f.id)
        assert.equal(dte!.estado, 'error_temporal')
        await new AnularPago().execute({ pago_id: pago.id, motivo: 'cheque rechazado' }, e.ctx)
        await adelantarReintento(Number(dte!.id))
        await cola(e)
        const [final] = await dtesDe('factura', f.id)
        assert.equal(final!.estado, 'certificado')
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        assert.equal(controlFelFalso.llamadas.consultar, 1)
        // y un pago nuevo no crea otro DTE (otra certificación ante la SAT)
        await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '150.00', empresa_id: e.B },
            e.ctx,
        )
        await cola(e)
        assert.lengthOf(await dtesDe('factura', f.id), 1)
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        await afirmarLibro(assert, e.B)
    })

    test('H2: si el certificador responde que no lo tiene, recién entonces se rechaza local', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const s = await servicioFel(e, 'pagar')
        const f = s.facturas[0]!
        await sinPendientesAjenos(e)
        const pago = await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '150.00', empresa_id: e.B },
            e.ctx,
        )
        // error temporal sin que el certificador lo registre
        controlFelFalso.siguiente.push('error_temporal')
        await cola(e)
        const [dte] = await dtesDe('factura', f.id)
        await new AnularPago().execute({ pago_id: pago.id, motivo: 'cheque rechazado' }, e.ctx)
        await adelantarReintento(Number(dte!.id))
        await cola(e)
        const [final] = await dtesDe('factura', f.id)
        assert.containSubset(final, { estado: 'rechazado', ultimo_error: 'aviso_sin_cubrir' })
        assert.equal(controlFelFalso.llamadas.consultar, 1)
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        await afirmarLibro(assert, e.B)
    })

    test('H2: con un certificador de reenvío idempotente (INFILE) y el documento ya no válido, consulta en vez de reenviar', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        const s = await servicioFel(e, 'pagar')
        const f = s.facturas[0]!
        await sinPendientesAjenos(e)
        const pago = await new RegistrarPago().execute(
            { cliente_id: s.clienteId, metodo: 'caja', monto: '150.00', empresa_id: e.B },
            e.ctx,
        )
        controlFelFalso.siguiente.push('caida')
        await cola(e)
        const [dte] = await dtesDe('factura', f.id)
        await new AnularPago().execute({ pago_id: pago.id, motivo: 'cheque rechazado' }, e.ctx)
        await adelantarReintento(Number(dte!.id))
        const restaurar = comoInfile()
        try {
            await cola(e)
        } finally {
            restaurar()
        }
        assert.equal(await estadoDte(f.id), 'certificado')
        assert.equal(controlFelFalso.llamadas.consultar, 1)
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        await afirmarLibro(assert, e.B)
    })

    test('H2: anular con el DTE en error temporal tras un envío responde 409; la cola lo concilia y se anula en la SAT', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        await sinPendientesAjenos(e)
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        controlFelFalso.siguiente.push('caida')
        await cola(e)
        const [dte] = await dtesDe('factura', f.id)
        assert.equal(dte!.estado, 'error_temporal')
        const error = await errorDe(new AnularFactura().execute({ factura_id: f.id, motivo: 'x' }, e.ctx))
        assert.equal(error.codigo, 'dte_en_proceso')
        assert.equal(await estadoDte(f.id), 'error_temporal')

        await adelantarReintento(Number(dte!.id))
        await cola(e)
        assert.equal(await estadoDte(f.id), 'certificado')
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        const r = await new AnularFactura().execute({ factura_id: f.id, motivo: 'x' }, e.ctx)
        assert.equal(r.anulacion.sat.camino, 'anulacion_sat')
        assert.equal(await estadoDte(f.id), 'anulacion_pendiente')
        await afirmarLibro(assert, e.B)
    })

    test('H3: también tras anular el DTE en la SAT (tras_anular_dte), un DTE del grupo en enviando da 409', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        await sinPendientesAjenos(e)
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        const [dte] = await dtesDe('factura', f.id)
        const paso1 = await new PrepararEnvioDte().execute({ dte_id: Number(dte!.id) }, e.ctx)
        assert.equal(paso1.tipo, 'enviar')
        const error = await errorDe(
            new AnularFactura().execute({ factura_id: f.id, motivo: 'x', tras_anular_dte: true }, e.ctx),
        )
        assert.equal(error.codigo, 'dte_en_proceso')
        assert.equal(await factura(f.id).then((r) => r.estado), 'por_certificar')
        assert.equal(await estadoDte(f.id), 'enviando')
    })

    test('H4: el paso 1 respeta la espera del reintento y el tope agotado (proximo_intento)', async ({
        assert,
    }) => {
        const e = await empresasFel('obligatoria')
        await sinPendientesAjenos(e)
        const s = await servicioFel(e, 'emitir', '150.00', await crearClienteFila(datosNit()))
        const f = s.facturas[0]!
        controlFelFalso.siguiente.push('error_temporal')
        await cola(e)
        const [dte] = await dtesDe('factura', f.id)
        assert.equal(dte!.estado, 'error_temporal')
        // una corrida que lo tenía en su lista (o una llamada directa) antes de que venza la espera
        const antes = await new CertificarDte().execute({ dte_id: Number(dte!.id) }, e.ctx)
        assert.equal(antes.omitido, 'espera_reintento')
        // tope agotado: sin proximo_intento no se reintenta solo
        await db.rawQuery('UPDATE fiscal.dte SET proximo_intento = NULL WHERE id = ?', [dte!.id])
        const agotado = await new CertificarDte().execute({ dte_id: Number(dte!.id) }, e.ctx)
        assert.equal(agotado.omitido, 'espera_reintento')
        assert.equal(controlFelFalso.llamadas.certificar, 1)
        // vencida la espera, se envía
        await adelantarReintento(Number(dte!.id))
        const despues = await new CertificarDte().execute({ dte_id: Number(dte!.id) }, e.ctx)
        assert.equal(despues.estado, 'certificado')
    })
})
