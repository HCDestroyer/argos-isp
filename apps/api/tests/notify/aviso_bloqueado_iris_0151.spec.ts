import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { cifrar } from '#shared/cifrado'
import { contextoSistema } from '#shared/contexto'
import { estado } from '#tests/ayudas'
import EnviarNotificacion from '#notify/actions/enviar_notificacion'
import { ConsumidorNotify } from '#notify/consumidor'
import { registrarCanal, reiniciarCanales } from '#notify/canales/registro'
import { recargarConfiguracion } from '#notify/configuracion'
import { fijarColaRespaldoParaPruebas } from '#notify/acuses_iris'
import { cabecerasFirmadas } from '#integraciones/horus/firma'
import { HorusSimulado as IrisSimulado } from '#tests/integraciones/horus_simulado'
import { capacidades } from '#tests/integraciones/ayudas_iris_0150'
import {
    CanalFalso,
    ColaFalsa,
    crearCliente,
    crearFactura,
    crearServicio,
    eventoOutbox,
} from '#tests/notify/ayudas_notify'

/**
 * Contrato Iris 0.15.1, bloque C (§6.6 y §13.3): el webhook `aviso.bloqueado` (un aviso `auto` cuyo canal
 * dejó de servir después del `202` y antes del primer envío) y el motivo `baja` en `aviso.fallido`.
 */

const TOKEN = `iris_pat_${'Bl0q8eAd'.repeat(5)}`
const SECRETO_ENTRADA = 'whsec_secreto-del-receptor-de-argos-para-iris-0151'
const AVISOS = '/api/v1/mensajeria/avisos'

let iris: IrisSimulado
let correo: CanalFalso
let encolados: number[][]

async function fijarConector(mensajeria: unknown[] | null) {
    await db.from('integraciones.iris_conector').delete()
    await db.table('integraciones.iris_conector').insert({
        id: 1,
        activo: true,
        url_base: iris.url,
        token_cifrado: cifrar(TOKEN),
        webhook_entrada_secreto_cifrado: cifrar(SECRETO_ENTRADA),
        contrato: '0.15.1',
        ...(mensajeria
            ? {
                  capacidades_iris: JSON.stringify({
                      contrato_conector: '0.15.1',
                      contrato_iris: '0.15.1',
                      capacidades: capacidades({ mensajeria }),
                  }),
              }
            : {}),
    })
}

const DECLARADOS = [
    {
        empresa_id: 1,
        entrega_auto: true,
        // con el correo declarado, Argos no programa el suyo: sale solo como respaldo (C12)
        canales: [
            { canal: 'whatsapp', codigos: ['factura_vencida'] },
            { canal: 'correo', codigos: ['factura_vencida'] },
        ],
    },
]

async function fijarWhatsapp() {
    await db.from('notify.configuracion_canales').delete()
    await db
        .table('notify.configuracion_canales')
        .insert({ empresa_id: null, hereda: false, whatsapp_activo: true })
    await recargarConfiguracion()
}

/** Una factura vencida con su WhatsApp ya aceptado por Iris (`en_cola`): el envío sigue `encolado`. */
async function avisoEnCola(email = 'bloq@prueba.local') {
    const clienteId = await crearCliente({ email })
    const servicioId = await crearServicio(clienteId)
    const facturaId = await crearFactura(clienteId, servicioId, { estado: 'vencida', vence: '2026-10-15' })
    const payload = {
        factura_id: facturaId,
        empresa_id: 1,
        servicio_id: servicioId,
        cliente_id: clienteId,
        total: '150.00',
        vence: '2026-10-15',
    }
    const outboxId = await eventoOutbox('factura.vencida', payload)
    await new ConsumidorNotify(new ColaFalsa()).procesar({ id: outboxId, evento: 'factura.vencida', payload })
    const wa = await db
        .from('notify.envios')
        .where('origen', `outbox:${outboxId}`)
        .where('canal', 'whatsapp')
        .firstOrFail()
    const r = await new EnviarNotificacion().execute(
        { envioId: wa.id, intento: 1, maxIntentos: 3 },
        contextoSistema('worker'),
    )
    return { clienteId, envioId: Number(wa.id), resultado: r }
}

function webhook(client: any, evento: string, payload: Record<string, unknown>, id: string) {
    const cuerpo = JSON.stringify({ id, evento, ocurrido_en: new Date().toISOString(), payload })
    return client
        .post('/api/v1/integraciones/iris/webhook')
        .headers(cabecerasFirmadas(SECRETO_ENTRADA, id, cuerpo))
        .header('content-type', 'application/json')
        .json(JSON.parse(cuerpo))
}

function bloqueado(envioId: number, extra: Record<string, unknown> = {}) {
    return {
        aviso_id: 'av-1',
        idempotency_key: `argos:aviso:factura_vencida:${envioId}`,
        empresa_id: 1,
        cliente_id: 1,
        canal: 'whatsapp',
        origen: 'argos',
        motivo: 'canal_no_disponible',
        detalle: null,
        ...extra,
    }
}

async function limpiar() {
    await db.from('notify.envios').whereNotNull('fallback_de').where('origen', 'like', 'outbox:%').delete()
    await db.from('integraciones.iris_recibidos').delete()
    await db.from('integraciones.iris_conector').delete()
    await db.from('notify.contacto_iris').delete()
    await db.from('notify.configuracion_canales').delete()
    await recargarConfiguracion()
}

test.group('notify · aviso.bloqueado y motivo baja (Iris 0.15.1 §6.6)', (group) => {
    group.each.setup(async () => {
        iris = await new IrisSimulado().iniciar()
        iris.responder(AVISOS, () => ({ status: 202, cuerpo: { aviso_id: 'av-1', estado: 'en_cola' } }))
        correo = new CanalFalso('correo')
        registrarCanal('correo', correo)
        encolados = []
        fijarColaRespaldoParaPruebas({
            encolar: async (ids) => {
                encolados.push(ids)
            },
        })
        await limpiar()
        await fijarWhatsapp()
        await fijarConector(DECLARADOS)
        return async () => {
            fijarColaRespaldoParaPruebas(null)
            reiniciarCanales()
            await limpiar()
            await iris.detener()
        }
    })

    test('aviso auto en cola que Iris bloquea: omitido, respaldo por el correo de Argos y encolado', async ({
        assert,
        client,
    }) => {
        const { clienteId, envioId, resultado } = await avisoEnCola()
        assert.deepEqual(resultado, { estado: 'en_cola' })

        const r = await webhook(client, 'aviso.bloqueado', bloqueado(envioId), 'iris-0151-bloq-1')
        assert.equal(r.status(), 202)
        assert.include(r.body(), { duplicado: false, estado: 'procesado', resultado: 'bloqueo_aplicado' })

        const fila = await db.from('notify.envios').where('id', envioId).firstOrFail()
        assert.equal(fila.estado, 'omitido')
        assert.equal(fila.motivo, 'Iris: canal_no_disponible')
        const respaldo = await db.from('notify.envios').where('fallback_de', envioId).firstOrFail()
        assert.include(respaldo, { canal: 'correo', estado: 'encolado', cliente_id: clienteId })
        assert.deepEqual(encolados, [[Number(respaldo.id)]])

        // queda en la auditoría como la acción del webhook, con la empresa y el envío
        const recibido = await db
            .from('integraciones.iris_recibidos')
            .where('webhook_id', 'iris-0151-bloq-1')
            .firstOrFail()
        assert.include(recibido, { estado: 'procesado', resultado: 'bloqueo_aplicado' })
        assert.equal(Number(recibido.envio_id), envioId)

        // repetido: duplicado, nada más
        const otra = await webhook(client, 'aviso.bloqueado', bloqueado(envioId), 'iris-0151-bloq-1')
        assert.include(otra.body(), { duplicado: true })
        // otro id del mismo aviso ya cerrado: sin cambio y sin un segundo respaldo
        const tarde = await webhook(client, 'aviso.bloqueado', bloqueado(envioId), 'iris-0151-bloq-2')
        assert.include(tarde.body(), { estado: 'ignorado', resultado: 'sin_cambio' })
        assert.lengthOf(await db.from('notify.envios').where('fallback_de', envioId), 1)
        assert.lengthOf(encolados, 1)
    })

    test('origen distinto de argos, otro motivo o envío desconocido: se descarta sin error', async ({
        assert,
        client,
    }) => {
        const { envioId } = await avisoEnCola()
        const iris1 = await webhook(
            client,
            'aviso.bloqueado',
            bloqueado(envioId, { origen: 'iris' }),
            'iris-0151-otro-origen',
        )
        assert.include(iris1.body(), { estado: 'ignorado', resultado: 'origen_no_argos' })
        const motivo = await webhook(
            client,
            'aviso.bloqueado',
            bloqueado(envioId, { motivo: 'sin_permiso' }),
            'iris-0151-otro-motivo',
        )
        assert.include(motivo.body(), { estado: 'ignorado', resultado: 'payload_invalido' })
        const desconocido = await webhook(
            client,
            'aviso.bloqueado',
            bloqueado(999_999_999),
            'iris-0151-desconocido',
        )
        assert.include(desconocido.body(), { estado: 'ignorado', resultado: 'envio_no_encontrado' })
        const fila = await db.from('notify.envios').where('id', envioId).firstOrFail()
        assert.equal(fila.estado, 'encolado')
        assert.lengthOf(encolados, 0)
    })

    test('un aviso con canal explícito (sin auto) no se cierra con aviso.bloqueado', async ({
        assert,
        client,
    }) => {
        // sin capacidades leídas: Argos pide el WhatsApp con canal_preferido whatsapp
        await fijarConector(null)
        const { envioId } = await avisoEnCola('explicito@prueba.local')
        const r = await webhook(client, 'aviso.bloqueado', bloqueado(envioId), 'iris-0151-explicito')
        assert.include(r.body(), { estado: 'ignorado', resultado: 'envio_no_auto' })
        const fila = await db.from('notify.envios').where('id', envioId).firstOrFail()
        assert.equal(fila.estado, 'encolado')
        assert.lengthOf(await db.from('notify.envios').where('fallback_de', envioId), 0)
    })

    test('aviso.fallido con motivo baja: el envío queda fallido con ese motivo y sin respaldo', async ({
        assert,
        client,
    }) => {
        await fijarConector(null)
        const { envioId } = await avisoEnCola('baja@prueba.local')
        await estado(
            webhook(
                client,
                'aviso.fallido',
                {
                    aviso_id: 'av-1',
                    idempotency_key: `argos:aviso:factura_vencida:${envioId}`,
                    empresa_id: 1,
                    canal: 'whatsapp',
                    motivo: 'baja',
                    detalle: null,
                },
                'iris-0151-baja',
            ),
            202,
        )
        const fila = await db.from('notify.envios').where('id', envioId).firstOrFail()
        assert.equal(fila.estado, 'fallido')
        assert.equal(fila.error, 'Iris: baja')
        assert.lengthOf(await db.from('notify.envios').where('fallback_de', envioId), 0)
        assert.lengthOf(encolados, 0)
    })
})
