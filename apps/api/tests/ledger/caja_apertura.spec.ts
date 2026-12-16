import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, unico, usuarioConRoles } from '#tests/ayudas'
import { afirmarLibroCuadrado, cajeroDe, nuevaCaja } from '#tests/ledger/ayudas_libro'
import { lineasAsiento } from '#tests/billing/ayudas_billing'
import RegistrarAsiento from '#ledger/actions/registrar_asiento'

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

    test('con diferencia: 422 motivo_apertura_requerido; con motivo abre, queda en el turno, el resumen y el libro, sin cargo a nadie', async ({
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

        // un solo asiento nuevo (el de la apertura) y sin cuenta por cobrar a nadie
        const asientosDespues = await db.from('ledger.asientos').count('* as n').first()
        assert.equal(Number(asientosDespues!.n), Number(asientosAntes!.n) + 1)
        const caja = await db
            .from('ledger.cajas as c')
            .join('ledger.cuentas as k', 'k.id', 'c.cuenta_id')
            .where('c.id', cajaId)
            .select('k.codigo')
            .first()
        assert.deepEqual(await lineasAsiento('apertura_caja', abierto.body().id), [
            ['5.2.06', '20.00', '0.00', null],
            [caja.codigo, '0.00', '20.00', null],
        ])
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

    test('el asiento de apertura deja la cuenta de la caja igual a lo contado; nada cuando cuadra', async ({
        client,
        assert,
    }) => {
        const cajaId = await nuevaCaja()
        const { token } = await cajeroDe(cajaId)
        const caja = await db
            .from('ledger.cajas as c')
            .join('ledger.cuentas as k', 'k.id', 'c.cuenta_id')
            .where('c.id', cajaId)
            .select('c.cuenta_id', 'c.empresa_id', 'k.codigo')
            .firstOrFail()
        // el fondo fijo ya está en la cuenta de la caja
        await new RegistrarAsiento().execute(
            {
                empresa_id: Number(caja.empresa_id),
                descripcion: 'Fondo de la caja (prueba)',
                origen_tipo: 'ajuste',
                movimientos: [
                    { cuenta: Number(caja.cuenta_id), debe: '200.00' },
                    { cuenta: '2.9.01', haber: '200.00' },
                ],
            },
            contextoPrueba(null),
        )
        const saldoCaja = async () => {
            const fila = await db
                .from('ledger.movimientos')
                .where('cuenta_id', caja.cuenta_id)
                .select(db.raw('coalesce(sum(debe - haber), 0)::numeric(14,2)::text AS saldo'))
                .first()
            return fila.saldo as string
        }
        const abrir = (cuerpo: Record<string, unknown>) =>
            client
                .post(`/api/v1/cajas/${cajaId}/abrir`)
                .bearerToken(token)
                .header('Idempotency-Key', unico('abrir'))
                .json(cuerpo)
        const cerrar = (contado: string) =>
            estado(client.post(`/api/v1/cajas/${cajaId}/cerrar`).bearerToken(token).json({ contado }), 200)

        // cuadra: sin asiento de apertura
        const t1 = await estado(abrir({ denominaciones: [{ valor: '200', cantidad: 1 }] }), 201)
        assert.lengthOf(await lineasAsiento('apertura_caja', t1.body().id), 0)
        assert.equal(await saldoCaja(), '200.00')
        await cerrar('200.00')

        // sobra Q50: Caja / 4.1.04
        const t2 = await estado(
            abrir({
                denominaciones: [
                    { valor: '200', cantidad: 1 },
                    { valor: '50', cantidad: 1 },
                ],
                motivo: 'error_al_contar',
                nota: 'Se contó mal al cerrar',
            }),
            201,
        )
        assert.deepEqual(await lineasAsiento('apertura_caja', t2.body().id), [
            [caja.codigo, '50.00', '0.00', null],
            ['4.1.04', '0.00', '50.00', null],
        ])
        assert.equal(await saldoCaja(), '250.00')
        await afirmarLibroCuadrado(assert)
        const t2c = await cerrar('250.00')
        assert.equal(t2c.body().diferencia, '0.00')

        // falta Q70: 5.2.06 / Caja
        const t3 = await estado(
            abrir({
                denominaciones: [
                    { valor: '100', cantidad: 1 },
                    { valor: '50', cantidad: 1 },
                    { valor: '20', cantidad: 1 },
                    { valor: '10', cantidad: 1 },
                ],
                motivo: 'se_tomo_cambio',
                nota: 'Se tomó cambio para la ventanilla 2',
            }),
            201,
        )
        assert.equal(t3.body().diferencia_apertura, '-70.00')
        assert.deepEqual(await lineasAsiento('apertura_caja', t3.body().id), [
            ['5.2.06', '70.00', '0.00', null],
            [caja.codigo, '0.00', '70.00', null],
        ])
        assert.equal(await saldoCaja(), '180.00')
        await afirmarLibroCuadrado(assert)

        // va al diario de la caja (CAJ-n), con la fecha de la apertura en Guatemala
        const asientos = (await db
            .from('ledger.asientos as a')
            .join('ledger.asientos_numeros as n', 'n.asiento_id', 'a.id')
            .join('ledger.diarios as d', 'd.id', 'n.diario_id')
            .join('ledger.cajas_turnos as t', 't.id', 'a.origen_id')
            .where('a.origen_tipo', 'apertura_caja')
            .whereIn('a.origen_id', [t2.body().id, t3.body().id])
            .select(
                'd.codigo',
                db.raw(`to_char(a.fecha, 'YYYY-MM-DD') AS fecha`),
                db.raw(`to_char(t.abierto_en AT TIME ZONE 'America/Guatemala', 'YYYY-MM-DD') AS dia`),
            )) as Array<{ codigo: string; fecha: string; dia: string }>
        assert.lengthOf(asientos, 2)
        for (const a of asientos) {
            assert.match(a.codigo, /^CAJ-/)
            assert.equal(a.fecha, a.dia)
        }

        // el asiento de apertura no se revierte directo: se corrige con un ajuste
        const asiento = await db
            .from('ledger.asientos')
            .where({ origen_tipo: 'apertura_caja', origen_id: t3.body().id })
            .select('id')
            .firstOrFail()
        const admin = await usuarioConRoles(['admin'])
        const reverso = await estado(
            client
                .post(`/api/v1/libro/asientos/${asiento.id}/revertir`)
                .bearerToken(admin.token)
                .json({ motivo: 'prueba de reverso' }),
            422,
        )
        assert.match(reverso.body().type, /reverso_por_documento$/)
    })
})
