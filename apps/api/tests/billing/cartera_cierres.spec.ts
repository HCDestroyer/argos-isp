import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { contextoPrueba, soloEmpresaPrincipal } from '#tests/ayudas'
import { crearEmpresaFila } from '#tests/core/fabricas'
import { escenario, unicoBd } from '#tests/billing/ayudas_billing'
import { afirmarLibroCuadrado } from '#tests/ledger/ayudas_libro'
import ImportarFacturaPendiente from '#billing/actions/importar_factura_pendiente'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'
import { asegurarCierresCartera, resumenDashboard } from '#billing/reportes/resumenes'
import { ZONA_NEGOCIO, hoyGuatemala } from '#ledger/fechas'

/**
 * Cierres de cartera del dashboard (`billing.cartera_cierres`): el vencido de cada mes terminado se
 * calcula una vez y se invalida por disparador cuando entra un asiento (o una factura) con fecha de
 * ese mes o anterior; nunca por tiempo. Un asiento atrasado invalida su mes y los siguientes, no los
 * anteriores; uno de hoy no invalida nada.
 */

async function estadoMeses(meses: string[]) {
    const filas = (await db
        .from('billing.cartera_cierres_meses')
        .whereIn('mes', meses)
        .select(db.raw(`to_char(mes, 'YYYY-MM-DD') as mes`), 'vigente', 'invalidaciones')) as Array<{
        mes: string
        vigente: boolean
        invalidaciones: number
    }>
    return Object.fromEntries(meses.map((m) => [m, filas.find((f) => f.mes === m) ?? null]))
}

test.group('billing · cierres de cartera del dashboard', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('un asiento con fecha atrasada invalida su mes y los siguientes; el recálculo lo trae', async ({
        assert,
    }) => {
        const empresaId = await crearEmpresaFila()
        const { servicioId, clienteId } = await escenario({
            fecha_instalacion: '2026-01-01',
            servicio: { empresa_id: empresaId },
        })
        const hoy = hoyGuatemala()
        const mes = DateTime.fromISO(hoy, { zone: ZONA_NEGOCIO }).startOf('month')
        const hace = (n: number) => mes.minus({ months: n }).toISODate()!
        const ctx = contextoPrueba()
        // facturas de hace tres y dos meses, sin pagar; vencen el 10 de su mes
        for (const atras of [3, 2]) {
            await new ImportarFacturaPendiente().execute(
                {
                    clave_externa: await unicoBd('cierre-fact'),
                    servicio_id: servicioId,
                    periodo: hace(atras),
                    emitida_en: hace(atras),
                    vence_en: mes.minus({ months: atras }).set({ day: 10 }).toISODate()!,
                    total: '150.00',
                    hoy,
                },
                ctx,
            )
        }
        const leer = async () => {
            const resumen = await resumenDashboard(new Date(), [empresaId])
            return resumen.series.slice(8, 11).map((s) => s.vencido)
        }

        assert.deepEqual(await leer(), ['150.00', '300.00', '300.00'])
        const meses = [hace(3), hace(2), hace(1)]
        const antes = await estadoMeses(meses)
        for (const m of meses) assert.isTrue(antes[m]?.vigente, `cierre de ${m} guardado`)

        // un asiento de hoy no toca ningún cierre guardado
        const cobro = (fecha: string) =>
            new RegistrarAsiento().execute(
                {
                    empresa_id: empresaId,
                    fecha,
                    descripcion: 'Cobro atrasado (prueba de cierres)',
                    origen_tipo: 'ajuste',
                    movimientos: [
                        { cuenta: '1.1.02.01', debe: '150.00' },
                        { cuenta: '1.1.03', haber: '150.00', cliente_id: clienteId },
                    ],
                },
                ctx,
            )
        await cobro(hoy)
        const trasHoy = await estadoMeses(meses)
        for (const m of meses) {
            assert.isTrue(trasHoy[m]?.vigente)
            assert.equal(trasHoy[m]?.invalidaciones, antes[m]?.invalidaciones)
        }

        // un cobro fechado el 20 de hace dos meses: invalida ese mes y el siguiente, no el anterior
        await cobro(mes.minus({ months: 2 }).set({ day: 20 }).toISODate()!)
        const despues = await estadoMeses(meses)
        assert.isTrue(despues[hace(3)]?.vigente)
        assert.equal(despues[hace(3)]?.invalidaciones, antes[hace(3)]?.invalidaciones)
        assert.isFalse(despues[hace(2)]?.vigente)
        assert.isFalse(despues[hace(1)]?.vigente)
        assert.equal(despues[hace(2)]?.invalidaciones, antes[hace(2)]!.invalidaciones + 1)

        // la lectura siguiente recalcula lo invalidado: desde hace dos meses se debe 150 (el cobro de
        // hoy no cuenta en ningún cierre pasado)
        assert.deepEqual(await leer(), ['150.00', '150.00', '150.00'])
        const recalculado = await estadoMeses(meses)
        for (const m of meses) assert.isTrue(recalculado[m]?.vigente)
        await afirmarLibroCuadrado(assert)
    })

    test('con un asiento atrasado en curso no guarda el cierre: lee en vivo', async ({ assert }) => {
        const mes = DateTime.fromISO(hoyGuatemala(), { zone: ZONA_NEGOCIO }).startOf('month')
        const anterior = mes.minus({ months: 1 }).toISODate()!
        await asegurarCierresCartera([anterior])
        await db.rawQuery(`SELECT billing.invalidar_cartera_cierres(?::date)`, [anterior])
        // otra transacción tiene el candado compartido de quien invalida (un asiento atrasado sin commit)
        await db.transaction(async (trx) => {
            await trx.rawQuery(`SELECT pg_advisory_xact_lock_shared(hashtext('billing.cartera_cierres'))`)
            await asegurarCierresCartera([anterior])
            const fila = await db.from('billing.cartera_cierres_meses').where('mes', anterior).first()
            assert.isFalse(Boolean(fila?.vigente))
        })
        await asegurarCierresCartera([anterior])
        const fila = await db.from('billing.cartera_cierres_meses').where('mes', anterior).firstOrFail()
        assert.isTrue(fila.vigente)
    })
})
