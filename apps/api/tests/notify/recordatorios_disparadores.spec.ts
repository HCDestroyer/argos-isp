import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoSistema } from '#shared/contexto'
import { contextoPrueba, soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { CanalFalso, ColaFalsa, crearCliente, crearFactura, crearServicio } from '#tests/notify/ayudas_notify'
import { registrarCanal, reiniciarCanales } from '#notify/canales/registro'
import ProgramarRecordatorios from '#notify/actions/programar_recordatorios'
import { ejecutarRecordatorios } from '#notify/recordatorios'
import { fechaCortePrevista } from '#notify/corte_previsto'
import { variablesParaIris } from '#notify/whatsapp'
import { construirVariables, cargarDestinatario } from '#notify/variables'
import {
    plantillaEfectivaSql,
    plantillaRecordatorioEfectiva,
    type EntradaPaso,
} from '#notify/plantillas_recordatorio'
import CrearPlantillaRecordatorio from '#notify/actions/crear_plantilla_recordatorio'
import AsignarPlantillaRecordatorio from '#notify/actions/asignar_plantilla_recordatorio'
import PersonalizarRecordatoriosServicio from '#notify/actions/personalizar_recordatorios_servicio'
import EjecutarCorte from '#billing/actions/ejecutar_corte'
import PasosEstandarCortePromesa from '#database/migrations/1797445818084_create_pasos_estandar_corte_promesas_table'

/**
 * R2 (`contratos/recordatorios.md` §4 y §5): los pasos `corte_proximo` y `promesa_por_vencer` de la
 * plantilla de recordatorio efectiva de cada servicio. Fechas en 2028 (lejos de otras pruebas).
 * Guatemala es UTC−6: 09:00 de Guatemala = 15:00 UTC; 08:00 = 14:00 UTC.
 */

const programar = (ahora: string) => new ProgramarRecordatorios().execute({ ahora }, contextoSistema('cron'))

const envios = (patron: string) =>
    db.from('notify.envios').where('origen', 'like', patron).orderBy('id') as Promise<
        Array<{
            origen: string
            evento: string
            canal: string
            cuerpo: string
            asunto: string
            variables: unknown
        }>
    >

const paso = (
    orden: number,
    disparador: EntradaPaso['disparador'],
    dias: number,
    extra: Partial<EntradaPaso> = {},
) => ({ orden, disparador, dias, hora: '09:00', ...extra }) satisfies EntradaPaso

async function origenes(facturaId: number): Promise<string[]> {
    const lista = await envios(`recordatorio:corte:%:factura:${facturaId}`)
    return lista.map((e) => e.origen)
}

async function plantillaCon(pasos: EntradaPaso[]): Promise<number> {
    const p = await new CrearPlantillaRecordatorio().execute(
        { empresa_id: 1, nombre: unico('R2'), pasos },
        contextoPrueba(),
    )
    return p.id
}

async function asignar(servicioId: number, plantillaId: number | null) {
    await new AsignarPlantillaRecordatorio().execute(
        { servicio_id: servicioId, plantilla_id: plantillaId },
        contextoPrueba(),
    )
}

/**
 * Servicio activo con la plantilla de facturación de fábrica 1 (corta con 1 vencida a las 08:00) y
 * las excepciones dadas, con facturas de servicio de Q 150.00 que vencen en `vences`.
 */
async function servicioConDeuda(vences: string[], excepciones: Record<string, unknown> = {}, email?: string) {
    const clienteId = await crearCliente(email ? { email } : {})
    const servicioId = await crearServicio(clienteId)
    await db.from('core.servicios').where('id', servicioId).update({ plantilla_facturacion_id: 1 })
    for (const [campo, valor] of Object.entries(excepciones)) {
        await db.table('core.servicios_excepciones').insert({
            servicio_id: servicioId,
            campo,
            valor: JSON.stringify(valor),
        })
    }
    const facturas: number[] = []
    for (const vence of vences) {
        const id = await crearFactura(clienteId, servicioId, {
            vence,
            periodo: `${vence.slice(0, 7)}-01`,
            total: '150.00',
        })
        await db.from('billing.facturas').where('id', id).update({ emitida_en: '2027-12-01T00:00:00Z' })
        facturas.push(id)
    }
    return { clienteId, servicioId, facturas }
}

async function promesaActiva(servicioId: number, clienteId: number, venceEn: string, tipo = 'promesa') {
    const [fila] = (await db
        .table('billing.promesas')
        .insert({
            servicio_id: servicioId,
            cliente_id: clienteId,
            empresa_id: 1,
            vence_en: venceEn,
            monto: '275.50',
            canal: 'operador',
            tipo,
            created_at: '2028-01-01T00:00:00Z',
        })
        .returning('id')) as Array<{ id: number }>
    return Number(fila!.id)
}

test.group('notify · R2 corte previsto', (group) => {
    group.setup(() => soloEmpresaPrincipal())

    test('coincide con el momento en que el cron de corte suspende, con excepciones del servicio', async ({
        assert,
    }) => {
        // corta con 2 vencidas (excepción) a las 07:30 (excepción): la segunda vence el 05/04, cuenta el 06/04
        const { servicioId, facturas } = await servicioConDeuda(['2028-03-05', '2028-04-05'], {
            facturas_para_cortar: 2,
            hora_corte: '07:30',
        })
        const previsto = await fechaCortePrevista(servicioId)
        assert.containsSubset(previsto, {
            servicio_id: servicioId,
            factura_id: facturas[1],
            fecha_corte: '2028-04-06',
            momento_corte: '2028-04-06T13:30:00.000Z',
            monto: '300.00',
        })

        const corte = (ahora: string) =>
            new EjecutarCorte().execute(
                { servicio_id: servicioId, ahora: new Date(ahora) },
                contextoSistema('cron'),
            )
        const estadoServicio = async () => {
            const fila = (await db.from('core.servicios').where('id', servicioId).firstOrFail()) as {
                estado: string
            }
            return fila.estado
        }

        await corte('2028-04-05T20:00:00Z')
        assert.equal(await estadoServicio(), 'activo')
        await corte('2028-04-06T13:29:00Z')
        assert.equal(await estadoServicio(), 'activo')
        await corte('2028-04-06T13:31:00Z')
        assert.equal(await estadoServicio(), 'suspendido')
        // ya suspendido: no hay corte por delante
        assert.isNull(await fechaCortePrevista(servicioId))
    })

    test('sin plantilla de facturación, con promesa activa o sin facturas suficientes: sin fecha', async ({
        assert,
    }) => {
        const pocas = await servicioConDeuda(['2028-04-05'], { facturas_para_cortar: 2 })
        assert.isNull(await fechaCortePrevista(pocas.servicioId))

        const conPromesa = await servicioConDeuda(['2028-04-05'])
        await promesaActiva(conPromesa.servicioId, conPromesa.clienteId, '2028-04-20T05:59:00Z')
        assert.isNull(await fechaCortePrevista(conPromesa.servicioId))

        const sinPlantilla = await servicioConDeuda(['2028-04-05'])
        await db
            .from('core.servicios')
            .where('id', sinPlantilla.servicioId)
            .update({ plantilla_facturacion_id: null })
        assert.isNull(await fechaCortePrevista(sinPlantilla.servicioId))

        // corte_desde (gracia escrita al emitir un mes pasado) corre el corte
        const gracia = await servicioConDeuda(['2028-04-05'])
        await db
            .from('billing.facturas')
            .where('id', gracia.facturas[0]!)
            .update({ corte_desde: '2028-04-10', dias_gracia_corte: 5 })
        assert.containsSubset(await fechaCortePrevista(gracia.servicioId), { fecha_corte: '2028-04-10' })
    })
})

test.group('notify · R2 recordatorios por plantilla', (group) => {
    group.setup(() => soloEmpresaPrincipal())
    group.each.setup(() => {
        registrarCanal('correo', new CanalFalso('correo'))
        registrarCanal('telegram', new CanalFalso('telegram'))
        return () => reiniciarCanales()
    })

    test('plantillaEfectivaSql resuelve igual que plantillaRecordatorioEfectiva', async ({ assert }) => {
        const asignada = await plantillaCon([paso(1, 'corte_proximo', -2)])
        const porDefecto = await servicioConDeuda([])
        const conAsignada = await servicioConDeuda([])
        await asignar(conAsignada.servicioId, asignada)
        const personal = await servicioConDeuda([])
        await asignar(personal.servicioId, asignada)
        await new PersonalizarRecordatoriosServicio().execute(
            { servicio_id: personal.servicioId, version: 0, pasos: [paso(1, 'promesa_por_vencer', -1)] },
            contextoPrueba(),
        )
        for (const { servicioId } of [porDefecto, conAsignada, personal]) {
            const ts = await plantillaRecordatorioEfectiva({ empresaId: 1, servicioId })
            const { rows } = (await db.rawQuery(
                `SELECT ${plantillaEfectivaSql('s.empresa_id', 's.id')} AS id FROM core.servicios s WHERE s.id = ?`,
                [servicioId],
            )) as { rows: Array<{ id: number }> }
            assert.equal(Number(rows[0]!.id), ts!.plantilla.id)
        }
    })

    test('corte próximo: sale dias antes del corte previsto, una sola vez, con fecha y saldo', async ({
        assert,
    }) => {
        const plantilla = await plantillaCon([paso(1, 'corte_proximo', -2)])
        const { clienteId, servicioId, facturas } = await servicioConDeuda(
            ['2028-03-05', '2028-04-05'],
            { facturas_para_cortar: 2 },
            'corte@prueba.local',
        )
        const sinAsignar = await servicioConDeuda(['2028-03-05', '2028-04-05'], { facturas_para_cortar: 2 })
        await asignar(servicioId, plantilla)

        // corte el 06/04 a las 08:00; el paso, el 04/04 a las 09:00 (15:00 UTC)
        await programar('2028-04-04T14:59:00Z')
        assert.lengthOf(await envios(`recordatorio:corte:%:factura:${facturas[1]}`), 0)

        const resultado = await programar('2028-04-04T15:00:00Z')
        const lista = await envios(`recordatorio:corte:%:factura:${facturas[1]}`)
        assert.lengthOf(lista, 1)
        assert.containsSubset(lista[0], {
            origen: `recordatorio:corte:1:factura:${facturas[1]}`,
            evento: 'recordatorio.corte_proximo',
            canal: 'correo',
        })
        assert.equal(lista[0]!.asunto, 'Tu servicio se suspenderá el 06/04/2028')
        assert.include(lista[0]!.cuerpo, 'por un saldo pendiente de Q 300.00')
        assert.isAtLeast(resultado.por_disparador.corte_proximo, 1)

        await programar('2028-04-05T18:00:00Z')
        assert.lengthOf(await envios(`recordatorio:corte:%:factura:${facturas[1]}`), 1)
        // el otro servicio sigue la por defecto («Estándar»: corte −2 días como su paso 4)
        assert.deepEqual(await origenes(sinAsignar.facturas[1]!), [
            `recordatorio:corte:4:factura:${sinAsignar.facturas[1]}`,
        ])

        // variables completas para Iris (`corte_proximo`: monto, moneda, fecha_corte)
        const destinatario = await cargarDestinatario(db.connection(), clienteId)
        const variables = await construirVariables(
            db.connection(),
            'recordatorio.corte_proximo',
            { servicio_id: servicioId, factura_id: facturas[1], fecha_corte: '2028-04-06', monto: '300.00' },
            destinatario!,
        )
        assert.deepEqual(await variablesParaIris(db.connection(), 'corte_proximo', variables), {
            monto: '300.00',
            moneda: 'GTQ',
            fecha_corte: '2028-04-06',
        })
    })

    test('corte próximo: no sale con promesa activa, con la deuda pagada ni después del corte', async ({
        assert,
    }) => {
        const plantilla = await plantillaCon([paso(1, 'corte_proximo', -1)])
        const conPromesa = await servicioConDeuda(['2028-05-05'])
        const pagada = await servicioConDeuda(['2028-05-05'])
        const tarde = await servicioConDeuda(['2028-05-05'])
        for (const s of [conPromesa, pagada, tarde]) await asignar(s.servicioId, plantilla)
        await promesaActiva(conPromesa.servicioId, conPromesa.clienteId, '2028-05-20T05:59:00Z')
        await db
            .from('billing.facturas')
            .where('id', pagada.facturas[0]!)
            .update({ estado: 'pagada', pagado: '150.00' })

        // corte el 06/05 08:00; paso el 05/05 09:00. Primera corrida del cron después del corte.
        await programar('2028-05-05T15:00:00Z')
        assert.lengthOf(await envios(`recordatorio:corte:%:factura:${conPromesa.facturas[0]}`), 0)
        assert.lengthOf(await envios(`recordatorio:corte:%:factura:${pagada.facturas[0]}`), 0)
        // `tarde` sí (control)
        assert.lengthOf(await envios(`recordatorio:corte:%:factura:${tarde.facturas[0]}`), 1)

        const despues = await servicioConDeuda(['2028-05-05'])
        await asignar(despues.servicioId, plantilla)
        await programar('2028-05-06T14:30:00Z')
        assert.lengthOf(await envios(`recordatorio:corte:%:factura:${despues.facturas[0]}`), 0)
    })

    test('dos servicios del mismo cliente con plantillas distintas; cambiar de plantilla no reenvía', async ({
        assert,
    }) => {
        const unDia = await plantillaCon([paso(1, 'corte_proximo', -1)])
        const tresDias = await plantillaCon([
            paso(1, 'corte_proximo', -3),
            paso(2, 'corte_proximo', -1, { hora: '10:00' }),
        ])
        const clienteId = await crearCliente()
        const servicios = []
        for (const plantilla of [unDia, tresDias]) {
            const servicioId = await crearServicio(clienteId)
            await db.from('core.servicios').where('id', servicioId).update({ plantilla_facturacion_id: 1 })
            const facturaId = await crearFactura(clienteId, servicioId, {
                vence: '2028-06-05',
                periodo: '2028-06-01',
            })
            await db
                .from('billing.facturas')
                .where('id', facturaId)
                .update({ emitida_en: '2027-12-01T00:00:00Z' })
            await asignar(servicioId, plantilla)
            servicios.push({ servicioId, facturaId })
        }
        // corte el 06/06 08:00: paso −3 el 03/06 09:00, paso −1 el 05/06 09:00 o 10:00
        await programar('2028-06-03T15:00:00Z')
        assert.lengthOf(await envios(`recordatorio:corte:%:factura:${servicios[0]!.facturaId}`), 0)
        assert.deepEqual(await origenes(servicios[1]!.facturaId), [
            `recordatorio:corte:1:factura:${servicios[1]!.facturaId}`,
        ])

        // el segundo servicio pasa a la plantilla de un día: su orden 1 ya salió y no se repite
        await asignar(servicios[1]!.servicioId, unDia)
        await programar('2028-06-05T15:00:00Z')
        assert.deepEqual(await origenes(servicios[0]!.facturaId), [
            `recordatorio:corte:1:factura:${servicios[0]!.facturaId}`,
        ])
        assert.lengthOf(await envios(`recordatorio:corte:%:factura:${servicios[1]!.facturaId}`), 1)
    })

    test('promesa por vencer: una vez por paso y promesa, con monto y vencimiento', async ({ assert }) => {
        const plantilla = await plantillaCon([paso(1, 'promesa_por_vencer', -1)])
        const { clienteId, servicioId } = await servicioConDeuda(['2028-07-01'], {}, 'promesa@prueba.local')
        await asignar(servicioId, plantilla)
        // vence el 09/07 23:59 de Guatemala; el paso, el 08/07 09:00
        const promesaId = await promesaActiva(servicioId, clienteId, '2028-07-10T05:59:00Z')
        await programar('2028-07-08T14:59:00Z')
        assert.lengthOf(await envios(`recordatorio:promesa:%:promesa:${promesaId}`), 0)
        await programar('2028-07-08T15:00:00Z')
        await programar('2028-07-09T12:00:00Z')
        const lista = await envios(`recordatorio:promesa:%:promesa:${promesaId}`)
        assert.lengthOf(lista, 1)
        assert.containsSubset(lista[0], {
            origen: `recordatorio:promesa:1:promesa:${promesaId}`,
            evento: 'recordatorio.promesa_por_vencer',
            canal: 'correo',
        })
        assert.equal(lista[0]!.asunto, 'Tu promesa de pago vence el 09/07/2028 23:59')
        assert.include(lista[0]!.cuerpo, 'Tu promesa de pago por Q 275.50 vence el 09/07/2028 23:59')

        const destinatario = await cargarDestinatario(db.connection(), clienteId)
        const variables = await construirVariables(
            db.connection(),
            'recordatorio.promesa_por_vencer',
            {
                promesa_id: promesaId,
                servicio_id: servicioId,
                monto: '275.50',
                vence: '2028-07-10T05:59:00.000Z',
            },
            destinatario!,
        )
        assert.deepEqual(await variablesParaIris(db.connection(), 'promesa_por_vencer', variables), {
            monto: '275.50',
            moneda: 'GTQ',
            vence_en: '2028-07-09',
        })
    })

    test('los canales del paso acotan el envío', async ({ assert }) => {
        const plantilla = await plantillaCon([paso(1, 'promesa_por_vencer', 0, { canales: ['telegram'] })])
        const { clienteId, servicioId } = await servicioConDeuda(['2028-08-01'])
        await db.from('core.clientes').where('id', clienteId).update({ telegram_chat_id: '9001' })
        await asignar(servicioId, plantilla)
        const promesaId = await promesaActiva(servicioId, clienteId, '2028-08-10T05:59:00Z')
        await programar('2028-08-09T15:00:00Z')
        const lista = await envios(`recordatorio:promesa:%:promesa:${promesaId}`)
        assert.notInclude(
            lista.map((e) => e.canal),
            'correo',
        )
    })

    test('ejecutarRecordatorios sigue en lotes mientras algún disparador llena el suyo', async ({
        assert,
    }) => {
        const plantilla = await plantillaCon([paso(1, 'corte_proximo', -1)])
        const facturas: number[] = []
        for (let i = 0; i < 3; i++) {
            const s = await servicioConDeuda(['2028-09-05'])
            await asignar(s.servicioId, plantilla)
            facturas.push(s.facturas[0]!)
        }
        const cola = new ColaFalsa()
        const totales = await ejecutarRecordatorios(cola, { ahora: '2028-09-05T15:30:00Z', limite: 1 })
        assert.isAtLeast(totales.lotes, 3)
        assert.equal(totales.errores, 0)
        for (const id of facturas) assert.lengthOf(await envios(`recordatorio:corte:%:factura:${id}`), 1)
    })
})

/** Pasos de una plantilla, en orden. */
async function pasosDe(plantillaId: number) {
    return (await db
        .from('notify.plantillas_recordatorio_pasos')
        .where('plantilla_id', plantillaId)
        .orderBy('orden')
        .select(
            'orden',
            'disparador',
            'dias',
            'hora',
            'aviso',
            'evento_plantilla',
            'canales',
            'activo',
        )) as Array<{
        orden: number
        disparador: string
        dias: number
        hora: string
        aviso: string
        evento_plantilla: string
        canales: string[]
        activo: boolean
    }>
}

async function estandarDe(empresaId: number) {
    return (await db
        .from('notify.plantillas_recordatorio')
        .where({ empresa_id: empresaId, nombre: 'Estándar' })
        .whereNull('servicio_id')
        .firstOrFail()) as { id: number; version: number; por_defecto: boolean }
}

async function versionEstandar(): Promise<number> {
    const fila = await estandarDe(1)
    return fila.version
}

async function disparadoresDe(plantillaId: number): Promise<string[]> {
    const pasos = await pasosDe(plantillaId)
    return pasos.map((p) => p.disparador)
}

async function origenesPromesa(promesaId: number): Promise<string[]> {
    const lista = await envios(`recordatorio:promesa:%:promesa:${promesaId}`)
    return lista.map((e) => e.origen)
}

const PASOS_ESTANDAR = [
    { orden: 1, disparador: 'vencimiento', dias: -3, hora: '09:00:00', evento_plantilla: 'recordatorio.1' },
    { orden: 2, disparador: 'vencimiento', dias: 0, hora: '09:00:00', evento_plantilla: 'recordatorio.2' },
    { orden: 3, disparador: 'vencimiento', dias: 3, hora: '09:00:00', evento_plantilla: 'recordatorio.3' },
    {
        orden: 4,
        disparador: 'corte_proximo',
        dias: -2,
        hora: '09:00:00',
        aviso: 'corte_proximo',
        evento_plantilla: 'recordatorio.corte_proximo',
    },
    {
        orden: 5,
        disparador: 'promesa_por_vencer',
        dias: -1,
        hora: '09:00:00',
        aviso: 'promesa_por_vencer',
        evento_plantilla: 'recordatorio.promesa_por_vencer',
    },
]

test.group('notify · R2 pasos por defecto de «Estándar» (PM, 16 dic)', (group) => {
    group.setup(() => soloEmpresaPrincipal())
    group.each.setup(() => {
        registrarCanal('correo', new CanalFalso('correo'))
        registrarCanal('telegram', new CanalFalso('telegram'))
        return () => reiniciarCanales()
    })

    test('«Estándar» trae corte −2 y promesa −1 a las 09:00, también en una empresa nueva', async ({
        assert,
    }) => {
        const estandar = await estandarDe(1)
        assert.isTrue(estandar.por_defecto)
        assert.containsSubset(await pasosDe(estandar.id), PASOS_ESTANDAR)
        assert.lengthOf(await pasosDe(estandar.id), 5)

        const [empresa] = (await db
            .table('core.empresas')
            .insert({ nombre_comercial: unico('Empresa'), activa: false })
            .returning('id')) as Array<{ id: number }>
        const nueva = await estandarDe(Number(empresa!.id))
        assert.containsSubset(await pasosDe(nueva.id), PASOS_ESTANDAR)
    })

    test('volver a correr la migración no duplica ni toca personalizadas u otras plantillas', async ({
        assert,
    }) => {
        const estandar = await estandarDe(1)
        const antes = await pasosDe(estandar.id)
        const otra = await plantillaCon([paso(1, 'vencimiento', 0)])
        const { servicioId } = await servicioConDeuda([])
        await new PersonalizarRecordatoriosServicio().execute(
            { servicio_id: servicioId, version: 0, pasos: [paso(1, 'vencimiento', -1)] },
            contextoPrueba(),
        )
        const personal = (await db
            .from('notify.plantillas_recordatorio')
            .where('servicio_id', servicioId)
            .firstOrFail()) as { id: number; version: number }

        await new PasosEstandarCortePromesa(db.connection(), 'repetida').execUp()

        assert.deepEqual(await pasosDe(estandar.id), antes)
        assert.equal(await versionEstandar(), estandar.version)
        assert.deepEqual(await disparadoresDe(otra), ['vencimiento'])
        assert.deepEqual(await disparadoresDe(personal.id), ['vencimiento'])

        // si a «Estándar» le quitaron uno, lo repone con el siguiente orden libre y sube la versión
        await db
            .from('notify.plantillas_recordatorio_pasos')
            .where({ plantilla_id: estandar.id, disparador: 'promesa_por_vencer' })
            .delete()
        await new PasosEstandarCortePromesa(db.connection(), 'repuesta').execUp()
        assert.deepEqual(await pasosDe(estandar.id), antes)
        assert.equal(await versionEstandar(), estandar.version + 1)
    })

    test('con «Estándar»: sale cada aviso en su momento y el vencimiento sigue igual', async ({ assert }) => {
        // vence el 05/02/2029; corta (1 vencida) el 06/02 a las 08:00
        const { clienteId, servicioId, facturas } = await servicioConDeuda(
            ['2029-02-05'],
            {},
            'estandar@prueba.local',
        )
        const facturaId = facturas[0]!
        const todos = async () => {
            const lista = await envios(`recordatorio:%:factura:${facturaId}`)
            return lista.map((e) => e.origen)
        }

        await programar('2029-02-02T14:59:00Z')
        assert.deepEqual(await todos(), [])
        // vencimiento −3 (como antes)
        await programar('2029-02-02T15:00:00Z')
        assert.deepEqual(await todos(), [`recordatorio:1:factura:${facturaId}`])
        // corte −2 días a las 09:00
        await programar('2029-02-04T14:59:00Z')
        assert.deepEqual(await todos(), [`recordatorio:1:factura:${facturaId}`])
        await programar('2029-02-04T15:00:00Z')
        assert.deepEqual(await todos(), [
            `recordatorio:1:factura:${facturaId}`,
            `recordatorio:corte:4:factura:${facturaId}`,
        ])
        // vencimiento 0 (como antes); el corte no se repite
        await programar('2029-02-05T15:00:00Z')
        assert.deepEqual(await todos(), [
            `recordatorio:1:factura:${facturaId}`,
            `recordatorio:corte:4:factura:${facturaId}`,
            `recordatorio:2:factura:${facturaId}`,
        ])
        const [corte] = await envios(`recordatorio:corte:4:factura:${facturaId}`)
        assert.equal(corte!.asunto, 'Tu servicio se suspenderá el 06/02/2029')

        // promesa: vence el 09/03 23:59 de Guatemala; el aviso, el 08/03 a las 09:00
        const promesaId = await promesaActiva(servicioId, clienteId, '2029-03-10T05:59:00Z')
        await programar('2029-03-08T14:59:00Z')
        assert.lengthOf(await envios(`recordatorio:promesa:%:promesa:${promesaId}`), 0)
        await programar('2029-03-08T15:00:00Z')
        await programar('2029-03-09T15:00:00Z')
        assert.deepEqual(await origenesPromesa(promesaId), [`recordatorio:promesa:5:promesa:${promesaId}`])
    })
})
