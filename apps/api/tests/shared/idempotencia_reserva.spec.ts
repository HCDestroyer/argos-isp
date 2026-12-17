import { createHash, randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'

/**
 * Reserva colgada de `Idempotency-Key` (pedido de A4): una petición que murió antes de responder
 * deja la fila sin respuesta. Vencida y sin efecto confirmado, la retoma UNA sola petición; con
 * efecto confirmado nunca se re-ejecuta. La acción de dominio confirma su efecto en su propia
 * transacción y se revierte si otra petición le quitó la reserva (fencing token).
 */

let efectos = 0

/** Acción de prueba: deja su fila `ok` en `audit.acciones` solo si hace COMMIT. */
class AccionPrueba extends DomainAction<{ marca: string; esperarMs?: number }, { marca: string }> {
    readonly nombre = 'pruebas.idempotencia_reserva'
    protected async handle(input: { marca: string; esperarMs?: number }, _t: Transaccion) {
        if (input.esperarMs) await new Promise((r) => setTimeout(r, input.esperarMs))
        return { marca: input.marca }
    }
}

const RUTA = '/__pruebas/idempotente-reserva'
router
    .post(RUTA, async (ctx) => {
        const cuerpo = ctx.request.body() as { marca: string; esperarMs?: number; robar?: boolean }
        if (cuerpo.robar && ctx.reservaIdempotencia) {
            // simula que otra instancia retomó la reserva mientras esta petición seguía viva
            await db
                .from('core.idempotency_keys')
                .where('id', ctx.reservaIdempotencia.id)
                .update({ token: randomUUID() })
        }
        const salida = await new AccionPrueba().execute(
            { marca: cuerpo.marca, esperarMs: cuerpo.esperarMs },
            ctx.contextoAccion(),
        )
        efectos++
        ctx.response.status(201)
        return { ...salida, efecto: efectos }
    })
    .use([middleware.auth(), middleware.idempotencia()])

function huella(cuerpo: unknown): string {
    return createHash('sha256')
        .update(`POST ${RUTA}\n${JSON.stringify(cuerpo)}`)
        .digest('hex')
}

/** Fila de una petición anterior con la misma clave y cuerpo. */
async function reservaPrevia(
    actorId: number,
    clave: string,
    cuerpo: unknown,
    datos: { vencida: boolean; efecto?: boolean; respuesta?: unknown },
) {
    await db.table('core.idempotency_keys').insert({
        clave,
        actor_id: actorId,
        metodo: 'POST',
        ruta: RUTA,
        huella: huella(cuerpo),
        reservada_en: db.raw(`now() - interval '5 minutes'`),
        vigente_hasta: db.raw(
            datos.vencida ? `now() - interval '1 second'` : `now() + interval '40 seconds'`,
        ),
        efecto_confirmado_en: datos.efecto ? db.raw('now()') : null,
        respuesta: datos.respuesta === undefined ? null : JSON.stringify(datos.respuesta),
        instancia: 'instancia-muerta:1',
    })
}

async function okAuditados(marca: string): Promise<number> {
    const fila = await db
        .from('audit.acciones')
        .where('accion', 'pruebas.idempotencia_reserva')
        .where('resultado', 'ok')
        .whereRaw(`entrada->>'marca' = ?`, [marca])
        .count('* as n')
        .first()
    return Number(fila?.n ?? 0)
}

test.group('Idempotency-Key · reserva colgada', (group) => {
    group.each.setup(() => {
        efectos = 0
    })

    test('reserva vencida sin efecto: se retoma, ejecuta una vez y guarda la respuesta', async ({
        client,
        assert,
    }) => {
        const { usuario, token } = await usuarioConRoles(['cajero'])
        const clave = unico('colgada')
        const cuerpo = { marca: unico('m') }
        await reservaPrevia(usuario.id, clave, cuerpo, { vencida: true })

        const r = await estado(
            client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo),
            201,
        )
        assert.equal(r.body().efecto, 1)
        const fila = await db
            .from('core.idempotency_keys')
            .where('clave', clave)
            .select('retomas', 'respuesta', 'efecto_confirmado_en', 'instancia')
            .firstOrFail()
        assert.equal(fila.retomas, 1)
        assert.isNotNull(fila.respuesta)
        assert.isNotNull(fila.efecto_confirmado_en)
        assert.notEqual(fila.instancia, 'instancia-muerta:1')

        // el reintento siguiente repite la respuesta guardada
        const otra = await estado(
            client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo),
            201,
        )
        assert.equal(otra.header('idempotent-replayed'), 'true')
        assert.deepEqual(otra.body(), r.body())
        assert.equal(efectos, 1)
        assert.equal(await okAuditados(cuerpo.marca), 1)
    })

    test('reserva reciente (la petición sigue viva): 409 idempotencia_en_curso con Retry-After', async ({
        client,
        assert,
    }) => {
        const { usuario, token } = await usuarioConRoles(['cajero'])
        const clave = unico('reciente')
        const cuerpo = { marca: unico('m') }
        await reservaPrevia(usuario.id, clave, cuerpo, { vencida: false })

        const r = await estado(
            client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo),
            409,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:idempotencia_en_curso')
        assert.equal(r.body().title, 'Esta operación todavía se está registrando')
        const espera = Number(r.header('retry-after'))
        assert.isAtLeast(espera, 1)
        assert.isAtMost(espera, 40)
        assert.equal(efectos, 0)
    })

    test('dos reintentos simultáneos sobre una reserva vencida: solo uno la toma', async ({
        client,
        assert,
    }) => {
        const { usuario, token } = await usuarioConRoles(['cajero'])
        const clave = unico('carrera')
        const cuerpo = { marca: unico('m'), esperarMs: 300 }
        await reservaPrevia(usuario.id, clave, cuerpo, { vencida: true })

        const enviar = () =>
            client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo)
        const respuestas = await Promise.all([enviar(), enviar(), enviar()])
        const estados = respuestas.map((r) => r.status()).sort()
        assert.deepEqual(estados, [201, 409, 409])
        for (const r of respuestas.filter((x) => x.status() === 409)) {
            assert.equal(r.body().type, 'urn:argosisp:problema:idempotencia_en_curso')
        }
        assert.equal(efectos, 1)
        assert.equal(await okAuditados(cuerpo.marca), 1)
        const fila = await db.from('core.idempotency_keys').where('clave', clave).firstOrFail()
        assert.equal(fila.retomas, 1)
    })

    test('vencida pero con respuesta guardada: devuelve la misma, nunca ejecuta', async ({
        client,
        assert,
    }) => {
        const { usuario, token } = await usuarioConRoles(['cajero'])
        const clave = unico('guardada')
        const cuerpo = { marca: unico('m') }
        const guardada = { status: 201, body: { marca: cuerpo.marca, efecto: 99 } }
        await reservaPrevia(usuario.id, clave, cuerpo, { vencida: true, efecto: true, respuesta: guardada })

        const r = await estado(
            client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo),
            201,
        )
        assert.equal(r.header('idempotent-replayed'), 'true')
        assert.deepEqual(r.body(), guardada.body)
        assert.equal(efectos, 0)
    })

    test('vencida con efecto confirmado y sin respuesta: 409 idempotencia_sin_respuesta, nunca re-ejecuta', async ({
        client,
        assert,
    }) => {
        const { usuario, token } = await usuarioConRoles(['cajero'])
        const clave = unico('sin-respuesta')
        const cuerpo = { marca: unico('m') }
        await reservaPrevia(usuario.id, clave, cuerpo, { vencida: true, efecto: true })

        for (let i = 0; i < 2; i++) {
            const r = await estado(
                client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo),
                409,
            )
            assert.equal(r.body().type, 'urn:argosisp:problema:idempotencia_sin_respuesta')
        }
        assert.equal(efectos, 0)
        assert.equal(await okAuditados(cuerpo.marca), 0)
    })

    test('la petición a la que le retomaron la reserva no confirma su efecto: se revierte', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['cajero'])
        const clave = unico('robada')
        const cuerpo = { marca: unico('m'), robar: true }

        const r = await estado(
            client.post(RUTA).bearerToken(token).header('Idempotency-Key', clave).json(cuerpo),
            409,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:idempotencia_retomada')
        assert.equal(efectos, 0)
        // la acción se revirtió: ninguna fila ok; la fila de la reserva sigue siendo del otro
        assert.equal(await okAuditados(cuerpo.marca), 0)
        const fila = await db.from('core.idempotency_keys').where('clave', clave).firstOrFail()
        assert.isNull(fila.efecto_confirmado_en)
        assert.isNull(fila.respuesta)
    })
})
