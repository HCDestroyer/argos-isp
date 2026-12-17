import { createHash } from 'node:crypto'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import { afirmarLibroCuadrado } from '#tests/ledger/ayudas_libro'
import {
    cuentaBancariaPrueba,
    escenario,
    generar,
    lineasAsiento,
    unicoBd,
} from '#tests/billing/ayudas_billing'

/**
 * Pedidos de A4 para Cobrar: efectivo recibido y vuelto (sin asiento: no es dinero de la caja),
 * `type` estable en los 422 y la reserva colgada de `Idempotency-Key` en `POST /pagos` (nunca dos
 * pagos con la misma clave).
 */

const RUTA = '/api/v1/pagos'

async function clienteConFactura() {
    const datos = await escenario({ fecha_instalacion: '2026-09-01' })
    await generar(datos.servicioId, '2026-09-01')
    return datos
}

async function pagosDe(clienteId: number): Promise<number> {
    const fila = await db.from('billing.pagos').where('cliente_id', clienteId).count('* as n').first()
    return Number(fila?.n ?? 0)
}

test.group('billing · POST /pagos · recibido y vuelto', () => {
    test('efectivo con recibido: devuelve recibido y vuelto; a la caja entra solo el monto', async ({
        client,
        assert,
    }) => {
        const { clienteId } = await clienteConFactura()
        const { token } = await usuarioConRoles(['cajero'])
        const r = await estado(
            client
                .post(RUTA)
                .bearerToken(token)
                .json({ cliente_id: clienteId, metodo: 'caja', monto: '150.00', recibido: '200.00' }),
            201,
        )
        assert.containSubset(r.body(), { monto: '150.00', recibido: '200.00', vuelto: '50.00' })
        assert.deepEqual(await lineasAsiento('pago', r.body().id), [
            ['1.1.01.01', '150.00', '0.00', null],
            ['1.1.03', '0.00', '150.00', clienteId],
        ])
        await afirmarLibroCuadrado(assert)

        // el cobro y el pago leídos después traen lo mismo
        const cobro = await estado(client.get(`/api/v1/cobros/${r.body().cobro_id}`).bearerToken(token), 200)
        assert.containSubset(cobro.body(), { recibido: '200.00', vuelto: '50.00' })
        const pago = await estado(client.get(`${RUTA}/${r.body().id}`).bearerToken(token), 200)
        assert.containSubset(pago.body(), { recibido: '200.00', vuelto: '50.00' })
    })

    test('sin recibido: recibido y vuelto null', async ({ client, assert }) => {
        const { clienteId } = await clienteConFactura()
        const { token } = await usuarioConRoles(['cajero'])
        const r = await estado(
            client
                .post(RUTA)
                .bearerToken(token)
                .json({ cliente_id: clienteId, metodo: 'caja', monto: '150.00' }),
            201,
        )
        assert.containSubset(r.body(), { recibido: null, vuelto: null })
    })

    test('recibido menor que el monto: 422 recibido_insuficiente en el campo, sin pago', async ({
        client,
        assert,
    }) => {
        const { clienteId } = await clienteConFactura()
        const { token } = await usuarioConRoles(['cajero'])
        const r = await estado(
            client
                .post(RUTA)
                .bearerToken(token)
                .json({ cliente_id: clienteId, metodo: 'caja', monto: '150.00', recibido: '100.00' }),
            422,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:recibido_insuficiente')
        assert.containSubset(r.body().errors, [{ field: 'recibido', rule: 'recibido_insuficiente' }])
        assert.include(r.body().detail, 'faltan Q 50.00')
        assert.equal(await pagosDe(clienteId), 0)
    })

    test('recibido exacto: vuelto 0.00', async ({ client, assert }) => {
        const { clienteId } = await clienteConFactura()
        const { token } = await usuarioConRoles(['cajero'])
        const r = await estado(
            client
                .post(RUTA)
                .bearerToken(token)
                .json({ cliente_id: clienteId, metodo: 'caja', monto: '150.00', recibido: '150.00' }),
            201,
        )
        assert.containSubset(r.body(), { recibido: '150.00', vuelto: '0.00' })
    })

    test('recibido en un depósito: 422 recibido_no_aplica', async ({ client, assert }) => {
        const { clienteId } = await clienteConFactura()
        const { token } = await usuarioConRoles(['cajero'])
        const cuenta = await cuentaBancariaPrueba()
        const r = await estado(
            client
                .post(RUTA)
                .bearerToken(token)
                .json({
                    cliente_id: clienteId,
                    metodo: 'deposito',
                    monto: '150.00',
                    recibido: '200.00',
                    referencia: await unicoBd('boleta'),
                    cuenta_bancaria_id: cuenta.id,
                }),
            422,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:recibido_no_aplica')
        assert.containSubset(r.body().errors, [{ field: 'recibido' }])
        assert.equal(await pagosDe(clienteId), 0)
    })
})

test.group('billing · POST /pagos · reserva colgada de Idempotency-Key', () => {
    async function reservaColgada(actorId: number, clave: string, cuerpo: unknown, vencida: boolean) {
        await db.table('core.idempotency_keys').insert({
            clave,
            actor_id: actorId,
            metodo: 'POST',
            ruta: RUTA,
            huella: createHash('sha256')
                .update(`POST ${RUTA}\n${JSON.stringify(cuerpo)}`)
                .digest('hex'),
            reservada_en: db.raw(`now() - interval '10 minutes'`),
            vigente_hasta: db.raw(vencida ? `now() - interval '1 second'` : `now() + interval '30 seconds'`),
        })
    }

    test('la API se reinició a media petición: el reintento cobra una sola vez', async ({
        client,
        assert,
    }) => {
        const { clienteId } = await clienteConFactura()
        const { usuario, token } = await usuarioConRoles(['cajero'])
        const clave = unico('cobro')
        const cuerpo = { cliente_id: clienteId, metodo: 'caja', monto: '150.00', recibido: '200.00' }
        await reservaColgada(usuario.id, clave, cuerpo, true)

        const enviar = () =>
            client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo)
        const [a, b] = await Promise.all([enviar(), enviar()])
        const ganadora = a.status() === 201 ? a : b
        assert.deepEqual([a.status(), b.status()].sort(), [201, 409])
        assert.equal(await pagosDe(clienteId), 1)

        const repetida = await estado(enviar(), 201)
        assert.equal(repetida.header('idempotent-replayed'), 'true')
        assert.equal(repetida.body().id, ganadora.body().id)
        assert.equal(await pagosDe(clienteId), 1)
        await afirmarLibroCuadrado(assert)
    })

    test('reserva reciente: 409 idempotencia_en_curso con el texto del cobro', async ({ client, assert }) => {
        const { clienteId } = await clienteConFactura()
        const { usuario, token } = await usuarioConRoles(['cajero'])
        const clave = unico('cobro')
        const cuerpo = { cliente_id: clienteId, metodo: 'caja', monto: '150.00' }
        await reservaColgada(usuario.id, clave, cuerpo, false)

        const r = await estado(
            client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo),
            409,
        )
        assert.deepEqual(r.body(), {
            type: 'urn:argosisp:problema:idempotencia_en_curso',
            title: 'Este cobro todavía se está registrando',
            status: 409,
            detail: 'Este cobro todavía se está registrando. Espera unos segundos y revisa los pagos del cliente antes de reintentar.',
        })
        assert.isAtLeast(Number(r.header('retry-after')), 1)
        assert.equal(await pagosDe(clienteId), 0)
    })

    test('el pago hizo COMMIT y la respuesta se perdió: 409 idempotencia_sin_respuesta, no cobra otra vez', async ({
        client,
        assert,
    }) => {
        const { clienteId } = await clienteConFactura()
        const { usuario, token } = await usuarioConRoles(['cajero'])
        const clave = unico('cobro')
        const cuerpo = { cliente_id: clienteId, metodo: 'caja', monto: '150.00' }
        const enviar = () =>
            client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo)
        await estado(enviar(), 201)
        assert.equal(await pagosDe(clienteId), 1)
        // como si el proceso hubiera muerto entre el COMMIT y guardar la respuesta
        await db
            .from('core.idempotency_keys')
            .where('clave', clave)
            .where('actor_id', usuario.id)
            .update({
                respuesta: null,
                completada_en: null,
                vigente_hasta: db.knexRawQuery(`now() - interval '1 minute'`),
            })

        const r = await estado(enviar(), 409)
        assert.equal(r.body().type, 'urn:argosisp:problema:idempotencia_sin_respuesta')
        assert.equal(r.body().title, 'Revisa los pagos del cliente antes de reintentar')
        assert.equal(await pagosDe(clienteId), 1)
    })
})
