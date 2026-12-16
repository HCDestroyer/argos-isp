import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import { afirmarLibroCuadrado, cajeroDe, nuevaCaja } from '#tests/ledger/ayudas_libro'

/**
 * Diseño «Abrir y cerrar caja» (aprobado por el PM el 16 dic 2026): `GET /cajas/:id/apertura`, el
 * conteo y el motivo al abrir, `caja.abierta`, la apertura en el turno y en el resumen, y los 409 que
 * dicen quién abrió o cerró la caja y cuándo.
 */

async function eventosAbierta(cajaId: number) {
    return (await db
        .from('audit.outbox')
        .where('evento', 'caja.abierta')
        .whereRaw(`(payload->>'caja_id')::bigint = ?`, [cajaId])
        .orderBy('id')
        .select('payload')) as Array<{ payload: Record<string, unknown> }>
}

async function turnosDe(cajaId: number) {
    return (await db.from('ledger.cajas_turnos').where('caja_id', cajaId).orderBy('id').select('*')) as Array<
        Record<string, unknown>
    >
}

test.group('ledger · abrir caja con conteo y motivo (16 dic)', () => {
    test('primer turno: debe haber el fondo fijo; mismo permiso que abrir; alcance por caja', async ({
        client,
        assert,
    }) => {
        const cajaId = await nuevaCaja()
        const { token } = await cajeroDe(cajaId)

        const ap = await estado(client.get(`/api/v1/cajas/${cajaId}/apertura`).bearerToken(token), 200)
        assert.containSubset(ap.body(), {
            caja_id: cajaId,
            activa: true,
            fondo_esperado: '200.00',
            origen: 'fondo_fijo',
            turno_anterior: null,
            fondo_fijo: '200.00',
            turno_abierto: null,
        })
        assert.deepEqual(
            ap.body().motivos.map((m: { codigo: string }) => m.codigo),
            ['falto_al_cerrar', 'se_tomo_cambio', 'error_al_contar', 'otro'],
        )
        assert.equal(ap.body().motivos[0].nombre, 'Faltó al cerrar el turno anterior')

        // otra caja: fuera de su alcance; sin cajas.abrir (lectura): 403
        const otra = await nuevaCaja()
        await estado(client.get(`/api/v1/cajas/${otra}/apertura`).bearerToken(token), 403)
        const lectura = await usuarioConRoles(['lectura'])
        await estado(client.get(`/api/v1/cajas/${cajaId}/apertura`).bearerToken(lectura.token), 403)
        await estado(client.get('/api/v1/cajas/999999999/apertura').bearerToken(token), 404)
    })

    test('abre contando billete por billete; cuadra sin motivo; 409 dice quién y cuándo; idempotente', async ({
        client,
        assert,
    }) => {
        const cajaId = await nuevaCaja()
        const { token, usuario } = await cajeroDe(cajaId)
        const clave = unico('abrir')
        const cuerpo = {
            denominaciones: [
                { valor: '100', cantidad: 1 },
                { valor: '50', cantidad: 2 },
                { valor: '20', cantidad: 0 },
            ],
            // cuadra: el motivo se descarta
            motivo: 'otro',
            nota: 'no aplica',
        }
        const abierto = await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/abrir`)
                .bearerToken(token)
                .header('Idempotency-Key', clave)
                .json(cuerpo),
            201,
        )
        assert.containSubset(abierto.body(), {
            caja_id: cajaId,
            fondo_inicial: '200.00',
            fondo_esperado: '200.00',
            diferencia_apertura: '0.00',
            motivo_apertura: null,
            nota_apertura: null,
            abierto_por: usuario.id,
        })
        assert.deepEqual(abierto.body().denominaciones_apertura, [
            { valor: '100', cantidad: 1 },
            { valor: '50', cantidad: 2 },
        ])

        // la misma clave devuelve la misma respuesta, sin otro turno ni otro evento
        const repetido = await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/abrir`)
                .bearerToken(token)
                .header('Idempotency-Key', clave)
                .json(cuerpo),
            201,
        )
        assert.equal(repetido.body().id, abierto.body().id)
        assert.lengthOf(await turnosDe(cajaId), 1)

        const eventos = await eventosAbierta(cajaId)
        assert.lengthOf(eventos, 1)
        assert.deepEqual(eventos[0]!.payload, {
            caja_id: cajaId,
            empresa_id: eventos[0]!.payload.empresa_id,
            turno_id: abierto.body().id,
            cajero_id: usuario.id,
            esperado: '200.00',
            contado: '200.00',
            diferencia: '0.00',
            motivo: null,
            turno_anterior_id: null,
            entrega_recibe_id: null,
        })

        const accion = await db
            .from('audit.acciones')
            .where('accion', 'cajas.abrir')
            .where('entidad_tipo', 'caja_turno')
            .where('entidad_id', String(abierto.body().id))
            .first()
        assert.isNotNull(accion)

        // ya abierta: la apertura lo dice y el 409 trae quién y cuándo
        const ap = await estado(client.get(`/api/v1/cajas/${cajaId}/apertura`).bearerToken(token), 200)
        assert.containSubset(ap.body().turno_abierto, {
            id: abierto.body().id,
            abierto_por: usuario.id,
            abierto_por_nombre: usuario.nombre,
        })
        const conflicto = await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/abrir`)
                .bearerToken(token)
                .header('Idempotency-Key', unico('abrir'))
                .json({}),
            409,
        )
        assert.match(conflicto.body().type, /turno_abierto$/)
        assert.containSubset(conflicto.body(), {
            title: 'Turno abierto',
            turno_id: abierto.body().id,
            abierto_por: usuario.id,
            abierto_por_nombre: usuario.nombre,
        })
        assert.equal(
            new Date(conflicto.body().abierto_en).getTime(),
            new Date(abierto.body().abierto_en).getTime(),
        )
        assert.containSubset(conflicto.body().errors, [
            { field: 'abierto_por_nombre', message: usuario.nombre },
        ])
        assert.include(conflicto.body().detail, usuario.nombre)
        assert.lengthOf(await turnosDe(cajaId), 1)
    })

    test('con diferencia: 422 motivo_apertura_requerido; con motivo abre, queda en el turno y el resumen, sin asiento ni cargo', async ({
        client,
        assert,
    }) => {
        const cajaId = await nuevaCaja()
        const { token, usuario } = await cajeroDe(cajaId)
        const conta = await usuarioConRoles(['contabilidad'])

        // turno 1: abre con el fondo fijo y cierra con Q500, deja Q200 y entrega Q300 a contabilidad
        await estado(client.post(`/api/v1/cajas/${cajaId}/abrir`).bearerToken(token).json({}), 201)
        const cerrado = await estado(
            client.post(`/api/v1/cajas/${cajaId}/cerrar`).bearerToken(token).json({
                contado: '500.00',
                motivo: 'sobrante de prueba',
                fondo_siguiente: '200.00',
                entregado_a: conta.usuario.id,
            }),
            200,
        )

        const ap = await estado(client.get(`/api/v1/cajas/${cajaId}/apertura`).bearerToken(token), 200)
        assert.containSubset(ap.body(), {
            fondo_esperado: '200.00',
            origen: 'turno_anterior',
            turno_abierto: null,
            turno_anterior: {
                id: cerrado.body().id,
                cerrado_por: usuario.id,
                cerrado_por_nombre: usuario.nombre,
                fondo_siguiente: '200.00',
                entrega_recibe_id: conta.usuario.id,
                entrega_recibe_nombre: conta.usuario.nombre,
            },
        })

        // cerrar otra vez: 409 con quién la cerró y cuándo
        const yaCerrada = await estado(
            client.post(`/api/v1/cajas/${cajaId}/cerrar`).bearerToken(token).json({ contado: '0.00' }),
            409,
        )
        assert.match(yaCerrada.body().type, /sin_turno_abierto$/)
        assert.containSubset(yaCerrada.body(), {
            turno_id: cerrado.body().id,
            cerrado_por: usuario.id,
            cerrado_por_nombre: usuario.nombre,
        })
        assert.equal(
            new Date(yaCerrada.body().cerrado_en).getTime(),
            new Date(cerrado.body().cerrado_en).getTime(),
        )

        const asientosAntes = await db.from('ledger.asientos').count('* as n').first()
        // falta Q20 y no hay motivo: 422 con type fijo; no se abre nada
        const conteo = [
            { valor: '100', cantidad: 1 },
            { valor: '20', cantidad: 4 },
        ]
        const sinMotivo = await estado(
            client.post(`/api/v1/cajas/${cajaId}/abrir`).bearerToken(token).json({ denominaciones: conteo }),
            422,
        )
        assert.match(sinMotivo.body().type, /motivo_apertura_requerido$/)
        assert.containSubset(sinMotivo.body(), {
            esperado: '200.00',
            contado: '180.00',
            diferencia: '-20.00',
        })
        assert.sameMembers(
            sinMotivo.body().errors.map((e: { field: string }) => e.field),
            ['motivo', 'nota'],
        )
        const sinNota = await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/abrir`)
                .bearerToken(token)
                .json({ denominaciones: conteo, motivo: 'falto_al_cerrar', nota: ' ' }),
            422,
        )
        assert.deepEqual(
            sinNota.body().errors.map((e: { field: string }) => e.field),
            ['nota'],
        )
        // motivo fuera de la lista: 422 del validador
        await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/abrir`)
                .bearerToken(token)
                .json({ denominaciones: conteo, motivo: 'cualquiera', nota: 'algo pasó' }),
            422,
        )
        assert.lengthOf(await turnosDe(cajaId), 1)
        assert.lengthOf(await eventosAbierta(cajaId), 1)

        const abierto = await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/abrir`)
                .bearerToken(token)
                .header('Idempotency-Key', unico('abrir'))
                .json({
                    denominaciones: conteo,
                    motivo: 'falto_al_cerrar',
                    nota: '  Faltó un billete de Q20  ',
                }),
            201,
        )
        assert.containSubset(abierto.body(), {
            fondo_inicial: '180.00',
            fondo_esperado: '200.00',
            diferencia_apertura: '-20.00',
            motivo_apertura: 'falto_al_cerrar',
            nota_apertura: 'Faltó un billete de Q20',
        })
        const eventos = await eventosAbierta(cajaId)
        assert.containSubset(eventos[1]!.payload, {
            turno_id: abierto.body().id,
            esperado: '200.00',
            contado: '180.00',
            diferencia: '-20.00',
            motivo: 'falto_al_cerrar',
            turno_anterior_id: cerrado.body().id,
            entrega_recibe_id: conta.usuario.id,
        })
        assert.notProperty(eventos[1]!.payload, 'nota')

        // no escribe asiento ni le carga a nadie
        const asientosDespues = await db.from('ledger.asientos').count('* as n').first()
        assert.equal(Number(asientosDespues!.n), Number(asientosAntes!.n))
        await afirmarLibroCuadrado(assert)

        // en el turno (lista) y en el resumen (corte del cierre)
        const turnos = await estado(client.get(`/api/v1/cajas/${cajaId}/turnos`).bearerToken(token), 200)
        assert.containSubset(turnos.body().data[0], {
            id: abierto.body().id,
            diferencia_apertura: '-20.00',
            motivo_apertura: 'falto_al_cerrar',
        })
        const resumen = await estado(
            client.get(`/api/v1/cajas/turno-actual/resumen?caja_id=${cajaId}`).bearerToken(token),
            200,
        )
        assert.containSubset(resumen.body(), {
            fondo_inicial: '180.00',
            fondo_esperado: '200.00',
            diferencia_apertura: '-20.00',
            motivo_apertura: 'falto_al_cerrar',
            nota_apertura: 'Faltó un billete de Q20',
            esperado: '180.00',
        })
        assert.deepEqual(resumen.body().denominaciones_apertura, [
            { valor: '100', cantidad: 1 },
            { valor: '20', cantidad: 4 },
        ])

        // el cierre no cambia los datos de apertura (trigger)
        await assert.rejects(() =>
            db.rawQuery(
                `UPDATE ledger.cajas_turnos SET cerrado_en = now(), nota_apertura = 'otra' WHERE id = ?`,
                [abierto.body().id],
            ),
        )
        // cerrar con lo que hay (Q180) cuadra: la diferencia de apertura no pasa al cierre
        const cierre = await estado(
            client.post(`/api/v1/cajas/${cajaId}/cerrar`).bearerToken(token).json({ contado: '180.00' }),
            200,
        )
        assert.containSubset(cierre.body(), {
            esperado: '180.00',
            diferencia: '0.00',
            diferencia_apertura: '-20.00',
            motivo_apertura: 'falto_al_cerrar',
        })
    })

    test('compatibilidad: solo fondo_inicial no exige motivo; total y conteo deben coincidir', async ({
        client,
        assert,
    }) => {
        const cajaId = await nuevaCaja()
        const { token } = await cajeroDe(cajaId)

        const distinto = await estado(
            client
                .post(`/api/v1/cajas/${cajaId}/abrir`)
                .bearerToken(token)
                .json({ fondo_inicial: '150.00', denominaciones: [{ valor: '100', cantidad: 1 }] }),
            422,
        )
        assert.containSubset(distinto.body().errors, [{ field: 'fondo_inicial', rule: 'denominaciones' }])

        const legado = await estado(
            client.post(`/api/v1/cajas/${cajaId}/abrir`).bearerToken(token).json({ fondo_inicial: '150.00' }),
            201,
        )
        assert.containSubset(legado.body(), {
            fondo_inicial: '150.00',
            fondo_esperado: '200.00',
            diferencia_apertura: '-50.00',
            motivo_apertura: null,
            denominaciones_apertura: null,
        })
        const [evento] = await eventosAbierta(cajaId)
        assert.containSubset(evento!.payload, { diferencia: '-50.00', motivo: null })
    })
})
