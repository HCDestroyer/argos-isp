import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { cifrar } from '#shared/cifrado'
import { contextoSistema } from '#shared/contexto'
import { estado } from '#tests/ayudas'
import EnviarNotificacion from '#notify/actions/enviar_notificacion'
import { ConsumidorNotify } from '#notify/consumidor'
import { registrarCanal, reiniciarCanales } from '#notify/canales/registro'
import { recargarConfiguracion } from '#notify/configuracion'
import { decidirEntregaIris } from '#notify/entrega_iris'
import { fijarProveedorContactos, type ContactoAviso } from '#notify/contactos'
import { conceptoValido, variablesParaIris } from '#notify/whatsapp'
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
 * Contrato Iris 0.15.0, bloque C (§13.3, A55; lote R3): avisos entregados por Iris con
 * `canal_preferido: "auto"` y `canales_permitidos[]`, según `capacidades.mensajeria[]` de la empresa;
 * canal real en `aviso.entregado`, respaldo de C12, bajas de correo y Telegram (C3) y códigos nuevos.
 */

const TOKEN = `iris_pat_${'Qw3Er4Ty'.repeat(5)}`
const SECRETO_ENTRADA = 'whsec_secreto-del-receptor-de-argos-para-iris-r3'
const AVISOS = '/api/v1/mensajeria/avisos'

let iris: IrisSimulado
let correo: CanalFalso

/** Conector con el contrato y, con `mensajeria`, las capacidades guardadas como si se hubieran leído. */
async function fijarConector(contrato: string, mensajeria: unknown[] | null = null) {
    await db.from('integraciones.iris_conector').delete()
    await db.table('integraciones.iris_conector').insert({
        id: 1,
        activo: true,
        url_base: iris.url,
        token_cifrado: cifrar(TOKEN),
        webhook_entrada_secreto_cifrado: cifrar(SECRETO_ENTRADA),
        contrato,
        ...(mensajeria
            ? {
                  capacidades_iris: JSON.stringify({
                      contrato_conector: contrato,
                      contrato_iris: contrato,
                      capacidades: capacidades({ mensajeria }),
                  }),
              }
            : {}),
    })
}

function declarar(canales: Array<{ canal: string; codigos: string[] }>, entregaAuto = true) {
    return [{ empresa_id: 1, entrega_auto: entregaAuto, canales }]
}

async function fijarWhatsapp(activo: boolean) {
    await db.from('notify.configuracion_canales').delete()
    await db
        .table('notify.configuracion_canales')
        .insert({ empresa_id: null, hereda: false, whatsapp_activo: activo })
    await recargarConfiguracion()
}

async function programar(evento: string, payload: Record<string, unknown>) {
    const outboxId = await eventoOutbox(evento, payload)
    await new ConsumidorNotify(new ColaFalsa()).procesar({ id: outboxId, evento, payload })
    return db.from('notify.envios').where('origen', `outbox:${outboxId}`).orderBy('id')
}

const enviar = (envioId: number) =>
    new EnviarNotificacion().execute({ envioId, intento: 1, maxIntentos: 3 }, contextoSistema('worker'))

async function vencida() {
    const clienteId = await crearCliente({ email: 'r3@prueba.local' })
    const servicioId = await crearServicio(clienteId)
    const facturaId = await crearFactura(clienteId, servicioId, { estado: 'vencida', vence: '2026-10-15' })
    return {
        clienteId,
        servicioId,
        payload: {
            factura_id: facturaId,
            empresa_id: 1,
            servicio_id: servicioId,
            cliente_id: clienteId,
            total: '150.00',
            vence: '2026-10-15',
        },
    }
}

function webhook(client: any, evento: string, payload: Record<string, unknown>, id: string) {
    const cuerpo = JSON.stringify({ id, evento, ocurrido_en: new Date().toISOString(), payload })
    return client
        .post('/api/v1/integraciones/iris/webhook')
        .headers(cabecerasFirmadas(SECRETO_ENTRADA, id, cuerpo))
        .header('content-type', 'application/json')
        .json(JSON.parse(cuerpo))
}

async function limpiar() {
    // los respaldos de C12 apuntan al envío de Iris (`fallback_de`): sin ellos, el `down` de las
    // migraciones de notify no puede borrar los envíos de WhatsApp en una base reutilizada
    await db.from('notify.envios').whereNotNull('fallback_de').where('origen', 'like', 'outbox:%').delete()
    await db.from('integraciones.iris_recibidos').delete()
    await db.from('integraciones.iris_conector').delete()
    await db.from('notify.contacto_iris').delete()
    await db.from('notify.configuracion_canales').delete()
    await recargarConfiguracion()
}

test.group('notify · recordatorios entregados por Iris (0.15.0 §13.3)', (group) => {
    group.each.setup(async () => {
        iris = await new IrisSimulado().iniciar()
        correo = new CanalFalso('correo')
        registrarCanal('correo', correo)
        await limpiar()
        await fijarWhatsapp(true)
        return async () => {
            reiniciarCanales()
            await limpiar()
            await iris.detener()
        }
    })

    test('Iris 0.15.0 con entrega_auto (WhatsApp y correo): un solo aviso auto; Argos no manda su correo', async ({
        assert,
        client,
    }) => {
        iris.responder(AVISOS, () => ({ status: 202, cuerpo: { aviso_id: 'av-auto', estado: 'en_cola' } }))
        await fijarConector(
            '0.15.0',
            declarar([
                { canal: 'whatsapp', codigos: ['factura_vencida'] },
                { canal: 'correo', codigos: ['factura_vencida'] },
            ]),
        )
        const { clienteId, servicioId, payload } = await vencida()
        const envios = await programar('factura.vencida', payload)
        assert.deepEqual(
            envios.map((e) => e.canal),
            ['whatsapp'],
        )
        const wa = envios[0]!
        assert.deepEqual(await enviar(wa.id), { estado: 'en_cola' })
        const p = iris.de(AVISOS)[0]!
        assert.equal(
            p.cuerpo,
            JSON.stringify({
                empresa_id: 1,
                cliente_id: clienteId,
                servicio_id: servicioId,
                plantilla: 'factura_vencida',
                variables: { monto: '150.00', moneda: 'GTQ', vence_en: '2026-10-15' },
                canal_preferido: 'auto',
                canales_permitidos: ['whatsapp', 'correo'],
                prioridad: 'normal',
            }),
        )
        // el número y el correo del cliente nunca van en el cuerpo
        assert.notInclude(p.cuerpo, 'r3@prueba.local')
        assert.notInclude(p.cuerpo, 'telefono')

        // Iris lo entregó por correo: el envío queda enviado con ese canal
        await estado(
            webhook(
                client,
                'aviso.entregado',
                {
                    aviso_id: 'av-auto',
                    empresa_id: 1,
                    idempotency_key: `argos:aviso:factura_vencida:${wa.id}`,
                    canal: 'correo',
                    entregado_en: '2026-11-29T15:00:00.000Z',
                    leido_en: null,
                },
                'iris-r3-entregado',
            ),
            202,
        )
        const fila = await db.from('notify.envios').where('id', wa.id).firstOrFail()
        assert.include(fila, { estado: 'enviado', canal: 'correo' })
        assert.lengthOf(correo.enviados, 0)
    })

    test('Iris declara solo WhatsApp: auto con [whatsapp] y el correo sigue saliendo de Argos', async ({
        assert,
    }) => {
        await fijarConector('0.15.0', declarar([{ canal: 'whatsapp', codigos: ['factura_vencida'] }]))
        const { payload } = await vencida()
        const envios = await programar('factura.vencida', payload)
        assert.sameMembers(
            envios.map((e) => e.canal),
            ['whatsapp', 'correo'],
        )
        const wa = envios.find((e) => e.canal === 'whatsapp')!
        assert.deepInclude(wa.variables.iris, { canal_preferido: 'auto', canales_permitidos: ['whatsapp'] })
    })

    test('Iris 0.14.3 (o sin la marca): WhatsApp con canal_preferido whatsapp y el correo de Argos, como hoy', async ({
        assert,
    }) => {
        iris.responder(AVISOS, () => ({ status: 202, cuerpo: { aviso_id: 'av-143', estado: 'en_cola' } }))
        await fijarConector('0.14.3', declarar([{ canal: 'whatsapp', codigos: ['factura_vencida'] }]))
        const { payload } = await vencida()
        const envios = await programar('factura.vencida', payload)
        assert.sameMembers(
            envios.map((e) => e.canal),
            ['whatsapp', 'correo'],
        )
        const wa = envios.find((e) => e.canal === 'whatsapp')!
        await enviar(wa.id)
        const cuerpo = JSON.parse(iris.de(AVISOS)[0]!.cuerpo)
        assert.equal(cuerpo.canal_preferido, 'whatsapp')
        assert.notProperty(cuerpo, 'canales_permitidos')

        // 0.15.0 sin fila para la empresa: igual que hoy
        await fijarConector('0.15.0', [])
        const segunda = await vencida()
        const otra = await programar('factura.vencida', segunda.payload)
        const waOtra = otra.find((e) => e.canal === 'whatsapp')!
        assert.notProperty(waOtra.variables.iris, 'canal_preferido')
    })

    test('código que Iris no declara: el WhatsApp queda omitido (sin 422) y el resto sale de Argos', async ({
        assert,
    }) => {
        await fijarConector('0.15.0', declarar([{ canal: 'whatsapp', codigos: ['pago_recibido'] }]))
        const { payload } = await vencida()
        const envios = await programar('factura.vencida', payload)
        const wa = envios.find((e) => e.canal === 'whatsapp')!
        assert.equal(wa.estado, 'omitido')
        assert.match(wa.motivo, /no declara el código factura_vencida/)
        assert.isDefined(envios.find((e) => e.canal === 'correo' && e.estado === 'encolado'))
        assert.lengthOf(iris.de(AVISOS), 0)

        // códigos nuevos de 0.15.0: nunca a un Iris anterior ni a uno que no los declara
        const trx = await db.transaction()
        try {
            const sinDeclarar = await decidirEntregaIris(trx, 1, 'corte_proximo', ['whatsapp'])
            assert.equal(sinDeclarar.modo, 'no')
            await trx.commit()
        } catch (error) {
            await trx.rollback()
            throw error
        }
        await fijarConector('0.14.3', declarar([{ canal: 'whatsapp', codigos: ['corte_proximo'] }]))
        const trx2 = await db.transaction()
        try {
            const d = await decidirEntregaIris(trx2, 1, 'corte_proximo', ['whatsapp'])
            assert.equal(d.modo, 'no')
            const viejo = await decidirEntregaIris(trx2, 1, 'factura_vencida', ['whatsapp'])
            assert.equal(viejo.modo, 'whatsapp')
            await trx2.commit()
        } catch (error) {
            await trx2.rollback()
            throw error
        }
    })

    test('auto bloqueado con canal_no_disponible: omitido y respaldo por el correo de Argos (C12)', async ({
        assert,
    }) => {
        iris.responder(AVISOS, () => ({
            status: 202,
            cuerpo: { aviso_id: 'av-bloq', estado: 'bloqueado', motivo: 'canal_no_disponible' },
        }))
        await fijarConector(
            '0.15.0',
            declarar([
                { canal: 'whatsapp', codigos: ['factura_vencida'] },
                { canal: 'correo', codigos: ['factura_vencida'] },
            ]),
        )
        const { clienteId, payload } = await vencida()
        const [wa] = await programar('factura.vencida', payload)
        const r = await enviar(wa!.id)
        assert.equal(r.estado, 'omitido')
        assert.equal(r.releer, 'canal_no_disponible')
        assert.lengthOf(r.respaldoIds!, 1)
        const respaldo = await db.from('notify.envios').where('id', r.respaldoIds![0]!).firstOrFail()
        assert.include(respaldo, {
            canal: 'correo',
            estado: 'encolado',
            fallback_de: wa!.id,
            cliente_id: clienteId,
        })
        assert.notEqual(respaldo.id, wa!.id)

        // otro bloqueo (p. ej. sin_permiso) no tiene respaldo
        iris.responder(AVISOS, () => ({
            status: 202,
            cuerpo: { aviso_id: 'av-bloq2', estado: 'bloqueado', motivo: 'sin_permiso' },
        }))
        const otra = await vencida()
        const [wa2] = await programar('factura.vencida', otra.payload)
        const r2 = await enviar(wa2!.id)
        assert.isUndefined(r2.respaldoIds)
    })

    test('reintento tras un 5xx: mismos bytes y misma Idempotency-Key', async ({ assert }) => {
        let llamadas = 0
        iris.responder(AVISOS, () => {
            llamadas++
            return llamadas === 1
                ? { status: 503, cuerpo: {} }
                : { status: 202, cuerpo: { aviso_id: 'av-re', estado: 'en_cola' } }
        })
        await fijarConector('0.15.0', declarar([{ canal: 'whatsapp', codigos: ['factura_vencida'] }]))
        const datos = await vencida()
        const programados = await programar('factura.vencida', datos.payload)
        const wa = programados.find((e) => e.canal === 'whatsapp')
        const primero = await enviar(wa!.id)
        assert.equal(primero.estado, 'reintentar')
        const segundo = await enviar(wa!.id)
        assert.equal(segundo.estado, 'en_cola')
        const [a, b] = iris.de(AVISOS)
        assert.equal(a!.cuerpo, b!.cuerpo)
        assert.equal(a!.cabeceras['idempotency-key'], b!.cabeceras['idempotency-key'])
    })

    test('baja de correo informada por Iris (C3): Argos tampoco lo manda por su correo', async ({
        assert,
        client,
    }) => {
        await fijarConector('0.15.0', declarar([{ canal: 'whatsapp', codigos: ['factura_vencida'] }]))
        const { clienteId, payload } = await vencida()
        await estado(
            webhook(
                client,
                'contacto.baja',
                {
                    cliente_id: clienteId,
                    empresa_id: 1,
                    canal: 'correo',
                    ocurrido_en: new Date().toISOString(),
                    origen: 'cliente',
                },
                'iris-r3-baja-correo',
            ),
            202,
        )
        const envios = await programar('factura.vencida', payload)
        const mail = envios.find((e) => e.canal === 'correo')!
        assert.equal(mail.estado, 'omitido')
        assert.match(mail.motivo, /baja informada por Iris/)
    })

    test('C13: con auto, los contactos con avisos no reciben el correo de Argos; con canal explícito, sí', async ({
        assert,
    }) => {
        const contactoDe = (clienteId: number): ContactoAviso => ({
            contacto_id: 900_000 + clienteId,
            cliente_id: clienteId,
            nombre: 'Luis Pérez',
            relacion: 'familiar',
            es_titular: false,
            servicios: null,
            permisos: { consultar: true, reportar: true, pagar: true, avisos: true },
            telefonos: [{ numero: '+50255123344', whatsapp: true, principal: true }],
            email: 'contacto-r3@prueba.local',
            telegram_chat_id: null,
        })
        fijarProveedorContactos({
            contactosDe: async (_c, clienteId) => [contactoDe(clienteId)],
            contacto: async () => null,
        })
        try {
            const contactosDe = async (outboxOrigen: string) =>
                db.from('notify.envios').whereLike('origen', `${outboxOrigen}:contacto:%`)
            // auto con WhatsApp y correo declarados: ni el titular ni el contacto reciben correo de Argos
            await fijarConector(
                '0.15.0',
                declarar([
                    { canal: 'whatsapp', codigos: ['factura_vencida'] },
                    { canal: 'correo', codigos: ['factura_vencida'] },
                ]),
            )
            const datosA = await vencida()
            const auto = await programar('factura.vencida', datosA.payload)
            assert.lengthOf(await contactosDe(auto[0]!.origen), 0)

            // auto solo con WhatsApp: el titular recibe el correo de Argos, el contacto no (solo WhatsApp por Iris)
            await fijarConector('0.15.0', declarar([{ canal: 'whatsapp', codigos: ['factura_vencida'] }]))
            const datosB = await vencida()
            const soloWa = await programar('factura.vencida', datosB.payload)
            assert.isDefined(soloWa.find((e) => e.canal === 'correo'))
            assert.lengthOf(await contactosDe(soloWa[0]!.origen), 0)

            // canal explícito (Iris 0.14.3): como hoy, el contacto recibe el correo de Argos
            await fijarConector('0.14.3')
            const datosC = await vencida()
            const viejo = await programar('factura.vencida', datosC.payload)
            const delContacto = await contactosDe(viejo[0]!.origen)
            assert.lengthOf(delContacto, 1)
            assert.include(delContacto[0], { canal: 'correo', destino: 'contacto-r3@prueba.local' })
        } finally {
            fijarProveedorContactos()
        }
    })

    test('variables: opcionales sin valor se omiten; concepto con límites (C6, C7)', async ({ assert }) => {
        assert.equal(conceptoValido('Netflix Premium'), 'Netflix Premium')
        assert.isNull(conceptoValido('a'.repeat(61)))
        assert.isNull(conceptoValido('Plan\nnuevo'))
        assert.isNull(conceptoValido('ver https://x.com'))
        const trx = await db.transaction()
        try {
            assert.deepEqual(await variablesParaIris(trx, 'debito_fallido', { debito: { monto: '99.00' } }), {
                monto: '99.00',
                moneda: 'GTQ',
            })
            assert.deepEqual(
                await variablesParaIris(trx, 'debito_fallido', {
                    debito: { monto: '99.00', reintenta_el: '2026-12-02' },
                }),
                { monto: '99.00', moneda: 'GTQ', reintenta_el: '2026-12-02' },
            )
            assert.deepEqual(
                await variablesParaIris(trx, 'factura_vencida', {
                    factura: { saldo: '10.00', vence_iso: '2026-12-01', concepto: 'Netflix Premium' },
                }),
                { monto: '10.00', moneda: 'GTQ', vence_en: '2026-12-01', concepto: 'Netflix Premium' },
            )
            // sin fecha de corte no se inventa nada: el envío queda omitido
            assert.isNull(await variablesParaIris(trx, 'corte_proximo', { factura: { saldo: '10.00' } }))
            assert.deepEqual(await variablesParaIris(trx, 'debito_desactivado', {}), {})
            await trx.commit()
        } catch (error) {
            await trx.rollback()
            throw error
        }
    })
})
