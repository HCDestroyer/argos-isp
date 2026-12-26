import { randomUUID } from 'node:crypto'
import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, unico } from '#tests/ayudas'
import { crearEscenarioRouter, crearRouterFila } from '#tests/core/fabricas'
import SuspenderServicio from '#core/actions/suspender_servicio'
import { escenario, estadoServicio, generar } from '#tests/billing/ayudas_billing'
import {
    EnviadorFalso,
    cookieDeSesion,
    nitAleatorio,
    usarEnviadorCodigo,
    procesarCodigosEncolados,
} from '#tests/portal/ayudas_portal'
import { aTexto, dec } from '#ledger/dinero'
import { esCorregible, fechaLegible, motivoParaCliente, venceAlFinalDelDia } from '#portal/promesas'
import { normalizarReglasPromesa, type ReglasPromesaParciales } from '#billing/reglas_promesa'
import VencerFacturas from '#billing/actions/vencer_facturas'
import EvaluarEstadoServicio from '#billing/actions/evaluar_estado_servicio'
import type { ResultadoEvaluacion } from '#billing/promesas'

/**
 * Tarea 4: promesa de pago desde `/corte` (por IP) y desde `/cuenta` (por sesión), contra
 * Postgres real. La decisión es de `CrearPromesaPago` (A3); aquí se prueba la identificación, la
 * respuesta sin datos internos, el motivo legible, el límite y la idempotencia.
 *
 * Las fechas son relativas a hoy (la ruta usa la hora real): el servicio se instala hace 75 días,
 * así siempre tiene al menos dos facturas vencidas y queda cortado.
 */

const VARIABLES = ['PORTAL_PROXIES_CONFIABLES', 'PORTAL_LIMITE_PETICIONES', 'PORTAL_REDIS_PREFIJO'] as const

const hoy = () => DateTime.now().setZone('America/Guatemala').startOf('day')
const dia = (dias: number) => hoy().plus({ days: dias }).toISODate()!

let ipSecuencia = 0
function ipNueva(): string {
    ipSecuencia += 1
    return `198.51.101.${(ipSecuencia % 250) + 1}`
}

let enviador: EnviadorFalso

/** Servicio cortado con su sesión de red en `ip`. Por defecto sin la regla de siguiente facturación. */
async function cortado(reglas: ReglasPromesaParciales = {}, cliente: Record<string, unknown> = {}) {
    const routerId = await crearRouterFila()
    const datos = await escenario({
        fecha_instalacion: dia(-75),
        plantilla: {
            hora_corte: '00:00',
            reglas_promesa: JSON.stringify(
                normalizarReglasPromesa({ no_exceder_siguiente_facturacion: false, ...reglas }),
            ),
        },
        servicio: { router_id: routerId },
    })
    if (Object.keys(cliente).length > 0) {
        await db.from('core.clientes').where('id', datos.clienteId).update(cliente)
    }
    await generar(datos.servicioId, dia(0))
    await new VencerFacturas().execute({ servicio_id: datos.servicioId, hasta: dia(0) }, contextoPrueba())
    await new EvaluarEstadoServicio().execute({ servicio_id: datos.servicioId }, contextoPrueba())
    const ip = ipNueva()
    await db.table('network.sesiones').insert({
        servicio_id: datos.servicioId,
        router_id: routerId,
        nas_ip: '192.0.2.1',
        acct_session_id: unico('acct'),
        user_ppp: unico('ppp'),
        ipv4: ip,
    })
    // Lo que cubre una promesa: las facturas vencidas con saldo, la más antigua primero. Es también
    // la base de `deuda_maxima` y `abono_inicial_pct`; la factura del mes en curso no entra mientras
    // no venza (los primeros días del mes está emitida y no vencida).
    const vencidas = await db
        .from('billing.facturas')
        .where('servicio_id', datos.servicioId)
        .where('estado', 'vencida')
        .orderBy([{ column: 'vence_en' }, { column: 'id' }])
        .select('id', db.raw('(total - pagado)::numeric(14,2)::text as saldo'))
    const vencido = vencidas.reduce((suma, f) => suma.plus(dec(f.saldo)), dec('0'))
    return {
        ...datos,
        ip,
        vencido: aTexto(vencido),
        facturasVencidas: vencidas.map((f) => Number(f.id)),
    }
}

/** Entra al portal como el cliente con `nit` y devuelve la cookie. */
async function entrar(client: ApiClient, nit: string): Promise<string> {
    const ip = ipNueva()
    const pedido = await client
        .post('/api/v1/portal/codigo')
        .header('X-Forwarded-For', ip)
        .json({ identificador: nit })
    await procesarCodigosEncolados(pedido.body().solicitud)
    const verificado = await client
        .post('/api/v1/portal/verificar')
        .header('X-Forwarded-For', ip)
        .json({ solicitud: pedido.body().solicitud, codigo: enviador.ultimoCodigo() })
    verificado.assertStatus(200)
    return cookieDeSesion(verificado)!
}

test.group('Portal: solicitar promesa de pago', (group) => {
    group.each.setup(() => {
        const previo = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]))
        process.env.PORTAL_PROXIES_CONFIABLES = '127.0.0.1/32, ::1'
        process.env.PORTAL_REDIS_PREFIJO = unico('prueba-promesas')
        delete process.env.PORTAL_LIMITE_PETICIONES
        enviador = new EnviadorFalso()
        usarEnviadorCodigo(enviador)
        return () => {
            usarEnviadorCodigo(undefined)
            for (const variable of VARIABLES) {
                if (previo[variable] === undefined) delete process.env[variable]
                else process.env[variable] = previo[variable]
            }
        }
    })

    test('por IP: condiciones con el plazo del canal portal y todo lo vencido, sin datos personales', async ({
        client,
        assert,
    }) => {
        const s = await cortado({}, { nombre: 'Juana Inés Coyoy', email: 'juana@example.com' })
        assert.isAtLeast(s.facturasVencidas.length, 2)

        const respuesta = await estado(
            client.get('/api/v1/portal/promesas/condiciones').header('X-Forwarded-For', s.ip),
            200,
        )
        const { facturas, ...resto } = respuesta.body()
        // la promesa cubre todo lo vencido: monto y facturas los calcula Argos (`limitesPromesa`)
        assert.deepEqual(
            facturas.map((f: { factura_id: number }) => f.factura_id),
            s.facturasVencidas,
        )
        assert.equal(
            aTexto(
                facturas.reduce(
                    (suma: ReturnType<typeof dec>, f: { monto: string }) => suma.plus(dec(f.monto)),
                    dec('0'),
                ),
            ),
            s.vencido,
        )
        for (const f of facturas) {
            assert.deepEqual(Object.keys(f).sort(), ['factura_id', 'monto', 'periodo', 'tipo', 'vence_en'])
        }
        assert.deepEqual(resto, {
            disponible: true,
            motivo: null,
            promesa_abierta: null,
            fecha_minima: dia(0),
            fecha_maxima: dia(3),
            plazo_max_dias: 3,
            monto_promesa: s.vencido,
            abono_inicial: null,
            deuda_maxima: null,
            pago_previo: null,
            requiere_aprobacion: false,
        })
        assert.equal(respuesta.header('cache-control'), 'no-store')
        const texto = JSON.stringify(respuesta.body())
        for (const dato of ['Juana', 'Coyoy', 'example.com', s.ip]) assert.notInclude(texto, dato)
    })

    test('condiciones: abono inicial y aprobación de la plantilla; fecha máxima antes de facturar', async ({
        client,
        assert,
    }) => {
        const s = await cortado({
            abono_inicial_pct: 50,
            no_exceder_siguiente_facturacion: true,
            canales: { portal: { requiere_aprobacion: true, plazo_max_dias: 60 } },
        })
        const respuesta = await estado(
            client.get('/api/v1/portal/promesas/condiciones').header('X-Forwarded-For', s.ip),
            200,
        )
        const cuerpo = respuesta.body()
        assert.isTrue(cuerpo.disponible)
        assert.isTrue(cuerpo.requiere_aprobacion)
        assert.equal(cuerpo.plazo_max_dias, 60)
        // 60 días siempre cruzan la siguiente factura (día 1 del mes): vale el día anterior.
        const siguiente = hoy().plus({ months: 1 }).startOf('month')
        assert.equal(cuerpo.fecha_maxima, siguiente.minus({ days: 1 }).toISODate())
        assert.deepEqual(cuerpo.abono_inicial, {
            porcentaje: 50,
            requerido: aTexto(dec(s.vencido).div(2)),
            abonado: '0.00',
            faltante: aTexto(dec(s.vencido).div(2)),
        })
        // sin abonar, la promesa no se aprobaría: el portal no deja enviar
        assert.equal(cuerpo.pago_previo, aTexto(dec(s.vencido).div(2)))
    })

    test('condiciones de limitesPromesa (A3): deuda máxima y pago previo, iguales a lo que decide crear', async ({
        client,
        assert,
    }) => {
        const s = await cortado({ deuda_maxima: '100.00' })
        const leidas = await estado(
            client.get('/api/v1/portal/promesas/condiciones').header('X-Forwarded-For', s.ip),
            200,
        )
        const cuerpo = leidas.body()
        assert.isTrue(cuerpo.disponible)
        const exceso = aTexto(dec(s.vencido).minus('100.00'))
        assert.deepEqual(cuerpo.deuda_maxima, { maximo: '100.00', vencida: s.vencido, faltante: exceso })
        assert.equal(cuerpo.pago_previo, exceso)

        // lo que anunció el portal es lo que decide CrearPromesaPago
        const promesa = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: cuerpo.fecha_maxima }),
            201,
        )
        assert.equal(promesa.body().resultado, 'rechazada')
        // el límite de la regla que falló (resultado_evaluacion.reglas.at(-1).limite) va en el mensaje
        assert.equal(
            promesa.body().motivo,
            `Para pedir una promesa de pago tu saldo vencido debe ser de Q100.00 o menos (hoy es Q${s.vencido}). ` +
                'Abona la diferencia o comunícate con nosotros para acordar una fecha de pago.',
        )
    })

    test('condiciones: cupo del periodo agotado → no disponible con el motivo', async ({
        client,
        assert,
    }) => {
        const s = await cortado({ canales: { portal: { max_por_periodo: 0 } } })
        const leidas = await estado(
            client.get('/api/v1/portal/promesas/condiciones').header('X-Forwarded-For', s.ip),
            200,
        )
        const cuerpo = leidas.body()
        assert.isFalse(cuerpo.disponible)
        assert.include(cuerpo.motivo, 'Ya usaste las promesas de pago disponibles para este periodo')
        assert.isNull(cuerpo.fecha_maxima)
    })

    test('por IP: aprobada cubre todo lo vencido, reactiva el servicio y /portal/estado lo ve; auditoría como sistema/portal', async ({
        client,
        assert,
    }) => {
        const s = await cortado({}, { nombre: 'Pedro Pablo Ajú' })
        assert.equal(await estadoServicio(s.servicioId), 'suspendido')

        const respuesta = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(2) }),
            201,
        )
        const cuerpo = respuesta.body()
        assert.deepEqual(Object.keys(cuerpo).sort(), [
            'corregible',
            'facturas',
            'id',
            'monto',
            'motivo',
            'resultado',
            'servicio_estado',
            'vence_en',
        ])
        assert.include(cuerpo, {
            resultado: 'aprobada',
            monto: s.vencido,
            servicio_estado: 'activo',
            motivo: 'Tu promesa de pago fue aprobada.',
        })
        assert.equal(new Date(cuerpo.vence_en).toISOString(), venceAlFinalDelDia(dia(2)).toISOString())
        assert.notInclude(JSON.stringify(cuerpo), 'Pedro')

        const promesa = await db.from('billing.promesas').where('id', cuerpo.id).firstOrFail()
        assert.include(promesa, {
            estado: 'activa',
            canal: 'portal',
            servicio_id: s.servicioId,
            monto: s.vencido,
            regla_cumplimiento: 'facturas',
        })
        assert.deepEqual(
            cuerpo.facturas.map((f: { factura_id: number }) => f.factura_id),
            s.facturasVencidas,
        )

        const vivo = await estado(client.get('/api/v1/portal/estado').header('X-Forwarded-For', s.ip), 200)
        assert.equal(vivo.body().estado, 'activo')

        const auditoria = await db
            .from('audit.acciones')
            .where('accion', 'promesas.crear')
            .where('entidad_tipo', 'promesa')
            .where('entidad_id', cuerpo.id)
            .firstOrFail()
        assert.include(auditoria, { actor_tipo: 'sistema', canal: 'portal', resultado: 'ok' })
        assert.isNull(auditoria.actor_id)
        const eventos = await db
            .from('audit.outbox')
            .where('evento', 'promesa.creada')
            .whereRaw(`(payload->>'promesa_id')::bigint = ?`, [cuerpo.id])
        assert.lengthOf(eventos, 1)
    })

    test('rechazada: motivo legible para el cliente, nunca el código de la regla', async ({
        client,
        assert,
    }) => {
        const s = await cortado()
        const respuesta = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(10) }),
            201,
        )
        assert.include(respuesta.body(), {
            resultado: 'rechazada',
            servicio_estado: null,
            motivo: 'La fecha de pago debe estar dentro de los próximos 3 días.',
            corregible: true,
        })
        assert.notInclude(JSON.stringify(respuesta.body()), 'plazo_max_dias')
        assert.equal(await estadoServicio(s.servicioId), 'suspendido')
    })

    test('pendiente de aprobación cuando el canal portal la exige', async ({ client, assert }) => {
        const s = await cortado({ canales: { portal: { requiere_aprobacion: true } } })
        const respuesta = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(1) }),
            201,
        )
        assert.include(respuesta.body(), {
            resultado: 'pendiente_aprobacion',
            motivo: 'Un asesor revisará tu solicitud y te avisaremos cuando quede aprobada.',
        })
        assert.equal(await estadoServicio(s.servicioId), 'suspendido')

        const condiciones = await estado(
            client.get('/api/v1/portal/promesas/condiciones').header('X-Forwarded-For', s.ip),
            200,
        )
        assert.include(condiciones.body(), {
            disponible: false,
            motivo: 'Ya tienes una promesa de pago esperando aprobación.',
        })
        assert.equal(condiciones.body().promesa_abierta.estado, 'pendiente_aprobacion')

        const repetida = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(1) }),
            409,
        )
        assert.equal(repetida.body().type, 'urn:argosisp:problema:promesa_abierta')
        assert.equal(
            repetida.body().detail,
            'Ya tienes una promesa de pago en curso. Puedes verla en tu cuenta; paga antes de su fecha para mantener tu servicio.',
        )
    })

    test('IP desconocida: 422 no_identificado y nada guardado', async ({ client, assert }) => {
        const respuesta = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', '203.0.113.250')
                .json({ vence_el: dia(1) }),
            422,
        )
        assert.equal(respuesta.body().type, 'urn:argosisp:problema:no_identificado')
        await estado(
            client.get('/api/v1/portal/promesas/condiciones').header('X-Forwarded-For', '203.0.113.250'),
            422,
        )
    })

    test('un monto escrito se ignora: 201 con todo lo vencido; fecha pasada: 422 por campo', async ({
        client,
        assert,
    }) => {
        const s = await cortado()
        const ayer = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(-1) }),
            422,
        )
        assert.equal(ayer.body().errors[0].field, 'vence_en')
        const n = await db.from('billing.promesas').where('servicio_id', s.servicioId).count('* as n')
        assert.equal(Number(n[0].n), 0)

        // Un cliente viejo (o una página en caché) que aún manda `monto`: se ignora, no es un 422.
        const mucho = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(1), monto: '99999.00' }),
            201,
        )
        assert.include(mucho.body(), { resultado: 'aprobada', monto: s.vencido })
        assert.deepEqual(
            mucho.body().facturas.map((f: { factura_id: number }) => f.factura_id),
            s.facturasVencidas,
        )
        const guardada = await db.from('billing.promesas').where('id', mucho.body().id).firstOrFail()
        assert.include(guardada, { monto: s.vencido, regla_cumplimiento: 'facturas' })
    })

    test('Idempotency-Key: el reintento devuelve la misma promesa sin crear otra', async ({
        client,
        assert,
    }) => {
        const s = await cortado()
        const clave = randomUUID()
        const pedir = () =>
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .header('Idempotency-Key', clave)
                .json({ vence_el: dia(1) })
        const primera = await estado(pedir(), 201)
        const segunda = await estado(pedir(), 201)
        assert.equal(segunda.header('idempotent-replayed'), 'true')
        assert.deepEqual(segunda.body(), primera.body())
        const n = await db.from('billing.promesas').where('servicio_id', s.servicioId).count('* as n')
        assert.equal(Number(n[0].n), 1)
    })

    test('con límite de peticiones: 429 con Retry-After', async ({ client, assert }) => {
        process.env.PORTAL_LIMITE_PETICIONES = '1'
        const s = await cortado()
        await estado(client.get('/api/v1/portal/promesas/condiciones').header('X-Forwarded-For', s.ip), 200)
        await estado(client.get('/api/v1/portal/promesas/condiciones').header('X-Forwarded-For', s.ip), 429)
        await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(1) }),
            201,
        )
        const otra = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(1) }),
            429,
        )
        assert.isString(otra.header('retry-after'))
    })

    test('por sesión: servicio_id exige la cookie y que el servicio sea del cliente', async ({
        client,
        assert,
    }) => {
        const nit = nitAleatorio()
        const s = await cortado({}, { nit_cui: nit, email: 'cliente@example.com' })
        const ajeno = await cortado()

        // Sin cookie, servicio_id no sirve aunque la IP sea la del servicio.
        await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(1), servicio_id: s.servicioId }),
            401,
        )

        const cookie = await entrar(client, nit)
        const otraIp = ipNueva()
        await estado(
            client
                .get(`/api/v1/portal/promesas/condiciones?servicio_id=${ajeno.servicioId}`)
                .header('X-Forwarded-For', otraIp)
                .header('Cookie', cookie),
            404,
        )
        const condiciones = await estado(
            client
                .get(`/api/v1/portal/promesas/condiciones?servicio_id=${s.servicioId}`)
                .header('X-Forwarded-For', otraIp)
                .header('Cookie', cookie),
            200,
        )
        assert.isTrue(condiciones.body().disponible)

        const creada = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', otraIp)
                .header('Cookie', cookie)
                .json({ vence_el: dia(1), servicio_id: s.servicioId }),
            201,
        )
        assert.equal(creada.body().resultado, 'aprobada')
        // Con la sesión, actor `cliente`; nunca un id de cliente en `aprobada_por` (core.usuarios).
        const auditoria = await db
            .from('audit.acciones')
            .where('accion', 'promesas.crear')
            .where('entidad_tipo', 'promesa')
            .where('entidad_id', creada.body().id)
            .firstOrFail()
        assert.include(auditoria, { actor_tipo: 'cliente', canal: 'portal', resultado: 'ok' })
        assert.equal(Number(auditoria.actor_id), s.clienteId)
        const fila = await db.from('billing.promesas').where('id', creada.body().id).firstOrFail()
        assert.isNull(fila.aprobada_por)
        assert.equal(await estadoServicio(s.servicioId), 'activo')
        assert.equal(await estadoServicio(ajeno.servicioId), 'suspendido')

        const lista = await estado(client.get('/api/v1/portal/promesas').header('Cookie', cookie), 200)
        assert.include(lista.body().data[0], {
            id: creada.body().id,
            monto: s.vencido,
            regla_cumplimiento: 'facturas',
        })
        // cada factura con lo que cubre y su saldo de hoy (aún sin pagar)
        for (const f of lista.body().data[0].facturas) {
            assert.equal(f.saldo, f.monto)
            assert.equal(f.estado, 'vencida')
        }
        assert.lengthOf(lista.body().data[0].facturas, s.facturasVencidas.length)
    })
})

test.group('Portal: motivo de la promesa en palabras del cliente', () => {
    const evaluacion = (
        regla: string,
        limite: unknown,
        valor: unknown = null,
        detalle = '',
    ): ResultadoEvaluacion =>
        ({
            resultado: 'rechazada',
            regla,
            motivo: `motivo interno de ${regla}`,
            reglas: [{ regla, ok: false, limite, valor, detalle, origen: 'general' }],
        }) as unknown as ResultadoEvaluacion

    test('cada regla tiene su texto y ninguno lleva el código', ({ assert }) => {
        const casos: Array<[ResultadoEvaluacion, string]> = [
            [evaluacion('plazo_max_dias', 1), 'La fecha de pago debe ser hoy o mañana.'],
            [
                evaluacion('no_exceder_siguiente_facturacion', '2026-11-01'),
                'La fecha de pago debe ser antes del 1 de noviembre, cuando se emite tu próxima factura.',
            ],
            [
                evaluacion('abono_inicial_pct', '150.00', '20.5'),
                'Antes de solicitar la promesa debes abonar Q150.00 (llevas Q20.50).',
            ],
            [
                evaluacion(
                    'bloqueo_tras_incumplida_dias',
                    30,
                    3,
                    'Incumplió una promesa hace 3 días; puede volver a prometer desde el 2026-11-12',
                ),
                'Tuviste una promesa sin cumplir hace poco. Podrás solicitar otra a partir del 12 de noviembre.',
            ],
            [
                evaluacion('deuda_maxima', '300.00', '450.5'),
                'Para pedir una promesa de pago tu saldo vencido debe ser de Q300.00 o menos (hoy es Q450.50). ' +
                    'Abona la diferencia o comunícate con nosotros para acordar una fecha de pago.',
            ],
            [
                evaluacion('antiguedad_minima_dias', 60, 12),
                'Las promesas de pago están disponibles cuando tu servicio cumple 60 días. ' +
                    'Comunícate con nosotros para acordar una fecha de pago.',
            ],
            [
                evaluacion('cumplimiento_minimo_pct', 80, 50),
                'Para pedir una promesa desde aquí necesitas haber cumplido al menos el 80% de tus promesas ' +
                    'anteriores. Comunícate con nosotros para acordar una fecha de pago.',
            ],
            [
                evaluacion('max_por_periodo', 1, 1),
                'Ya usaste la promesa de pago disponible para este periodo. ' +
                    'Comunícate con nosotros para acordar una fecha de pago.',
            ],
            [
                evaluacion('max_por_periodo', 2, 2),
                'Ya usaste las 2 promesas de pago disponibles para este periodo. ' +
                    'Comunícate con nosotros para acordar una fecha de pago.',
            ],
        ]
        for (const [entrada, texto] of casos) assert.equal(motivoParaCliente(entrada), texto)

        for (const regla of [
            'habilitadas',
            'canal_permitido',
            'sin_deuda',
            'deuda_maxima',
            'antiguedad_minima_dias',
            'cumplimiento_minimo_pct',
            'max_por_periodo',
        ]) {
            const texto = motivoParaCliente(evaluacion(regla, null))
            assert.notInclude(texto, regla)
            assert.notInclude(texto, 'motivo interno')
        }
        // El límite es el de la última regla evaluada (la que detuvo la evaluación), no el de otra.
        const conPrevias = {
            ...evaluacion('plazo_max_dias', 5),
            reglas: [
                { regla: 'habilitadas', ok: true, limite: true, valor: null, detalle: '', origen: 'general' },
                { regla: 'plazo_max_dias', ok: false, limite: 5, valor: 9, detalle: '', origen: 'portal' },
            ],
        } as unknown as ResultadoEvaluacion
        assert.equal(
            motivoParaCliente(conPrevias),
            'La fecha de pago debe estar dentro de los próximos 5 días.',
        )

        // Una regla nueva de A3 cae en su motivo (ya legible), no en el código.
        assert.equal(motivoParaCliente(evaluacion('regla_futura', null)), 'motivo interno de regla_futura')
        assert.equal(fechaLegible('2026-01-31'), '31 de enero')
    })

    test('solo el plazo y la próxima factura se corrigen cambiando la fecha', ({ assert }) => {
        assert.isTrue(esCorregible(evaluacion('plazo_max_dias', 3)))
        assert.isTrue(esCorregible(evaluacion('no_exceder_siguiente_facturacion', '2026-11-01')))
        for (const regla of [
            'max_por_periodo',
            'habilitadas',
            'canal_permitido',
            'sin_deuda',
            'deuda_maxima',
            'abono_inicial_pct',
            'antiguedad_minima_dias',
            'cumplimiento_minimo_pct',
            'bloqueo_tras_incumplida_dias',
            'regla_futura',
        ]) {
            assert.isFalse(esCorregible(evaluacion(regla, null)), regla)
        }
        const aprobada = { ...evaluacion('plazo_max_dias', 3), resultado: 'aprobada' } as ResultadoEvaluacion
        assert.isFalse(esCorregible(aprobada))
    })
})

/**
 * Reporte del PM (1.22.x): «pido promesa desde el portal, lo indica, pero no me quita de cortados».
 * Router de IP estática (sin PPPoE): el portal identifica por la IPv4 asignada. El corte automático
 * sale con la promesa; una suspensión manual (botón «Suspender» del panel) no la quita ninguna
 * promesa, así que el portal no puede ofrecerla ni responder «aprobada».
 */
test.group('Portal: promesa en un servicio de IP estática', (group) => {
    group.each.setup(() => {
        const previo = Object.fromEntries(VARIABLES.map((v) => [v, process.env[v]]))
        process.env.PORTAL_PROXIES_CONFIABLES = '127.0.0.1/32, ::1'
        process.env.PORTAL_REDIS_PREFIJO = unico('prueba-promesas-estatica')
        delete process.env.PORTAL_LIMITE_PETICIONES
        return () => {
            for (const variable of VARIABLES) {
                if (previo[variable] === undefined) delete process.env[variable]
                else process.env[variable] = previo[variable]
            }
        }
    })

    /** Servicio `ip_estatica` con facturas vencidas y su IPv4 asignada; aún sin evaluar (activo). */
    async function conDeudaEstatica() {
        const { routerId, base } = await crearEscenarioRouter({ tipo_conexion: 'ip_estatica' })
        const datos = await escenario({
            fecha_instalacion: dia(-75),
            plantilla: {
                hora_corte: '00:00',
                reglas_promesa: JSON.stringify(
                    normalizarReglasPromesa({ no_exceder_siguiente_facturacion: false }),
                ),
            },
            servicio: { router_id: routerId },
        })
        // sin PPPoE, el servicio necesita su IPv4 en la misma transacción (restricción diferida)
        const red = await db.from('network.redes_ipv4').where('router_id', routerId).select('id').first()
        const ip = `${base}.20`
        await db.transaction(async (trx) => {
            await trx
                .table('network.ipv4_asignaciones')
                .insert({ servicio_id: datos.servicioId, red_id: red.id, ip: `${ip}/32` })
            await trx
                .from('core.servicios')
                .where('id', datos.servicioId)
                .update({ tipo_conexion: 'ip_estatica', user_ppp: null, pass_ppp: null })
        })
        await generar(datos.servicioId, dia(0))
        await new VencerFacturas().execute({ servicio_id: datos.servicioId, hasta: dia(0) }, contextoPrueba())
        return { ...datos, ip }
    }

    test('cortado por facturas: la promesa aprobada lo deja activo (sale de «Cortados»)', async ({
        client,
        assert,
    }) => {
        const s = await conDeudaEstatica()
        await new EvaluarEstadoServicio().execute({ servicio_id: s.servicioId }, contextoPrueba())
        assert.equal(await estadoServicio(s.servicioId), 'suspendido')

        const respuesta = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(2) }),
            201,
        )
        assert.equal(respuesta.body().resultado, 'aprobada')
        assert.equal(respuesta.body().servicio_estado, 'activo')
        assert.equal(await estadoServicio(s.servicioId), 'activo')
    })

    test('suspendido a mano: el portal no ofrece la promesa ni responde «aprobada» con el servicio cortado', async ({
        client,
        assert,
    }) => {
        const s = await conDeudaEstatica()
        await new SuspenderServicio().execute(
            { id: s.servicioId, motivo: 'corte desde el panel' },
            contextoPrueba(),
        )
        assert.equal(await estadoServicio(s.servicioId), 'suspendido')

        const condiciones = await estado(
            client.get('/api/v1/portal/promesas/condiciones').header('X-Forwarded-For', s.ip),
            200,
        )
        assert.isFalse(condiciones.body().disponible)
        assert.include(condiciones.body().motivo, 'suspendido por un asesor')

        const respuesta = await estado(
            client
                .post('/api/v1/portal/promesas')
                .header('X-Forwarded-For', s.ip)
                .json({ vence_el: dia(2) }),
            422,
        )
        assert.equal(respuesta.body().type, 'urn:argosisp:problema:suspension_manual')
        assert.include(respuesta.body().detail, 'suspendido por un asesor')
        // nada guardado: ni promesa «activa» que gaste el cupo ni aviso de promesa creada
        const promesas = await db.from('billing.promesas').where('servicio_id', s.servicioId).count('* as n')
        assert.equal(Number(promesas[0].n), 0)
        assert.equal(await estadoServicio(s.servicioId), 'suspendido')
    })
})
