import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { soloEmpresaPrincipal } from '#tests/ayudas'
import { crearClienteFila } from '#tests/core/fabricas'
import { cola, datosNit, dtesDe, empresasFel, factura, servicioFel } from '#tests/fiscal/ayudas_fel'
import { errorDe } from '#tests/contabilidad/ayudas_contabilidad'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import { controlFelFalso } from '#fiscal/fel/falso'
import { PrepararEnvioDte } from '#fiscal/actions/certificar_dte'
import AnularFactura from '#billing/actions/anular_factura'

/**
 * Revisión independiente del envío FEL en tres pasos (#538): carreras entre la anulación de la factura
 * y la cola, y un DTE que ya se envió nunca se descarta ni se rechaza sin consultar al certificador.
 */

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
    })
})
