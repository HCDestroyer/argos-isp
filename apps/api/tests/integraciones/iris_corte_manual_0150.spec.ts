import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { tokenIris } from '#tests/core/ayudas_iris_0100'
import { crearEmpresaFila } from '#tests/core/fabricas'
import {
    conectorIris0150,
    reenviarAIris,
    servicioCable,
    webhookDeIris,
} from '#tests/integraciones/ayudas_iris_0150'
import { ConsumidorCortesManuales } from '#integraciones/equipos/consumidor_cortes'
import SolicitarCorteManual from '#integraciones/equipos/actions/solicitar_corte_manual'
import type { CausaCorteManual } from '#integraciones/equipos/cortes_manuales'
import { ConsumidorAlertas } from '#notify/consumidor_alertas'
import { EVENTOS_A_IRIS, EVENTOS_DESDE_0150 } from '#integraciones/iris/envios'
import { EVENTOS_DE_IRIS } from '#integraciones/iris/actions/recibir_webhook_iris'

/**
 * Contrato Iris 0.15.0, bloque B (§13.2, A54) y lote T3a (`contratos/tipos-servicio.md` §6): cuando
 * SmartOLT no puede cortar o reconectar el cable, Argos lo pide a Iris y guarda el estado que Iris
 * devuelve. Sin cola de cortes en Argos.
 */

const cortes = new ConsumidorCortesManuales()
const alertas = new ConsumidorAlertas({ encolar: async () => {} } as never)

/** Pone el servicio en `estado` y pasa `servicio.estado_cambiado` por el consumidor del respaldo. */
async function cambiarEstado(servicioId: number, a: string) {
    await db.from('core.servicios').where('id', servicioId).update({ estado: a })
    await cortes.procesar({
        id: 1,
        evento: 'servicio.estado_cambiado',
        payload: { servicio_id: servicioId, empresa_id: 1, de: 'activo', a, motivo: 'prueba' },
    })
}

async function solicitudes(servicioId: number) {
    return db.from('integraciones.cortes_manuales').where('servicio_id', servicioId).orderBy('id')
}

/** Eventos de corte manual del servicio en el outbox, en orden. */
async function eventos(servicioId: number) {
    return (await db
        .from('audit.outbox')
        .whereIn('evento', ['servicio.corte_manual_solicitado', 'servicio.corte_manual_cancelado'])
        .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [servicioId])
        .orderBy('id')) as Array<{ id: number; evento: string; payload: Record<string, unknown> }>
}

function estadoIris(
    solicitudId: number,
    version: number,
    estadoNuevo: string,
    extra: Record<string, unknown> = {},
) {
    return {
        solicitud_id: solicitudId,
        empresa_id: 1,
        version,
        estado: estadoNuevo,
        motivo_codigo: null,
        referencia: 'OT-000123',
        referencia_tipo: 'orden',
        ocurrido_en: new Date().toISOString(),
        ...extra,
    }
}

test.group('Iris 0.15.0 · bloque B, corte manual de respaldo (§13.2)', (group) => {
    group.each.setup(async () => {
        await tokenIris()
        await db.from('integraciones.iris_recibidos').delete()
    })
    group.each.teardown(async () => {
        await db.from('integraciones.iris_recibidos').delete()
        await db.from('integraciones.iris_envios').delete()
        await db.from('integraciones.iris_conector').delete()
        await soloEmpresaPrincipal()
    })

    test('listas: los dos eventos van a Iris desde 0.15.0 y el receptor acepta corte_manual.estado_cambiado', ({
        assert,
    }) => {
        for (const e of EVENTOS_DESDE_0150) assert.include(EVENTOS_A_IRIS as readonly string[], e)
        assert.include(EVENTOS_DE_IRIS as readonly string[], 'corte_manual.estado_cambiado')
    })

    test('0.16.2: las causas del ACS salen tal cual con corte_manual_causas_acs y degradadas sin ella', async ({
        assert,
    }) => {
        /** Pide el respaldo con `causa` y devuelve la causa del webhook que le llega a Iris. */
        const causaEnviada = async (causa: CausaCorteManual) => {
            const cable = await servicioCable({ estado: 'suspendido' })
            await new SolicitarCorteManual().execute(
                { servicio_id: cable.id, accion: 'corte', causa },
                contextoPrueba(),
            )
            const [evento] = await eventos(cable.id)
            assert.equal(evento!.payload.causa, causa, 'el outbox guarda la causa de Argos')
            const enviado = await reenviarAIris(evento!.id)
            return enviado?.causa
        }
        // sin la marca: la equivalente de 0.15.0
        await conectorIris0150('0.15.0', { corte_manual: true })
        assert.equal(await causaEnviada('acs_sin_parametro'), 'catv_no_soportado')
        assert.equal(await causaEnviada('acs_fallo'), 'smartolt_fallo')
        // la marca en false es lo mismo que sin ella
        await conectorIris0150('0.15.0', { corte_manual: true, corte_manual_causas_acs: false })
        assert.equal(await causaEnviada('acs_fallo'), 'smartolt_fallo')
        // con la marca: tal cual; las causas de siempre no cambian
        await conectorIris0150('0.15.0', { corte_manual: true, corte_manual_causas_acs: true })
        assert.equal(await causaEnviada('acs_sin_parametro'), 'acs_sin_parametro')
        assert.equal(await causaEnviada('acs_fallo'), 'acs_fallo')
        assert.equal(await causaEnviada('sin_onu'), 'sin_onu')
    })

    test('suspendido sin ONU: una solicitud y un webhook de lista cerrada a Iris 0.15.0 con la marca', async ({
        assert,
    }) => {
        await conectorIris0150('0.15.0', { corte_manual: true })
        const cable = await servicioCable()
        await cambiarEstado(cable.id, 'suspendido')
        // repetido (el mismo evento dos veces, o uno atrasado): sigue habiendo una sola
        await cambiarEstado(cable.id, 'suspendido')
        const filas = await solicitudes(cable.id)
        assert.lengthOf(filas, 1)
        assert.include(filas[0], { accion: 'corte', causa: 'sin_onu', estado: 'solicitada', version: 1 })

        const [evento] = await eventos(cable.id)
        const enviado = await reenviarAIris(evento!.id)
        assert.containsSubset(enviado, {
            solicitud_id: Number(filas[0].id),
            version: 1,
            servicio_id: cable.id,
            empresa_id: 1,
            cliente_id: cable.clienteId,
            componente: 'cable',
            accion: 'corte',
            causa: 'sin_onu',
        })
        assert.isString(enviado!.solicitada_en)
        assert.notProperty(enviado!, 'estado_argos')
        for (const prohibido of ['nombre', 'telefono', 'direccion']) assert.notProperty(enviado!, prohibido)
    })

    test('Iris 0.14.3 o sin la marca: la solicitud queda sin_iris, no sale y hay alerta interna', async ({
        assert,
    }) => {
        await conectorIris0150('0.14.3', { corte_manual: true })
        const cable = await servicioCable()
        await cambiarEstado(cable.id, 'suspendido')
        const [fila] = await solicitudes(cable.id)
        assert.equal(fila.estado, 'sin_iris')
        const [evento] = await eventos(cable.id)
        assert.isNull(await reenviarAIris(evento!.id))

        // con 0.15.0 y la marca después, el evento viejo (sin_iris) tampoco sale
        await conectorIris0150('0.15.0', { corte_manual: true })
        assert.isNull(await reenviarAIris(evento!.id))

        await alertas.procesar({ id: evento!.id, evento: evento!.evento, payload: evento!.payload })
        const incidente = await db
            .from('notify.incidentes')
            .where('clave', `corte-manual-sin-iris:${fila.id}`)
            .first()
        assert.isNotNull(incidente)

        // 0.15.0 sin la marca: también sin_iris
        await conectorIris0150('0.15.0', { corte_manual: false })
        const otro = await servicioCable()
        await cambiarEstado(otro.id, 'suspendido')
        const [filaOtro] = await solicitudes(otro.id)
        assert.equal(filaOtro.estado, 'sin_iris')
    })

    test('reactivado antes de que Iris resuelva: servicio.corte_manual_cancelado con versión mayor', async ({
        assert,
    }) => {
        await conectorIris0150('0.15.0', { corte_manual: true })
        const cable = await servicioCable()
        await cambiarEstado(cable.id, 'suspendido')
        await cambiarEstado(cable.id, 'activo')
        const [fila] = await solicitudes(cable.id)
        assert.equal(fila.estado, 'solicitada')
        assert.isNotNull(fila.cancelada_en)
        assert.equal(fila.version, 2)
        const lista = await eventos(cable.id)
        assert.deepEqual(
            lista.map((e) => e.evento),
            ['servicio.corte_manual_solicitado', 'servicio.corte_manual_cancelado'],
        )
        const cancelado = await reenviarAIris(lista[1]!.id)
        assert.include(cancelado!, { solicitud_id: Number(fila.id), version: 2, accion: 'corte' })
        // otra reactivación no repite la cancelación
        await cambiarEstado(cable.id, 'activo')
        assert.lengthOf(await eventos(cable.id), 2)
    })

    test('corte resuelta y reactivación: solicitud nueva de reconexión; también si el cancelado llegó tarde', async ({
        client,
        assert,
    }) => {
        await conectorIris0150('0.15.0', { corte_manual: true })
        const cable = await servicioCable()
        await cambiarEstado(cable.id, 'suspendido')
        const [corte] = await solicitudes(cable.id)
        await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corte.id), 1, 'en_curso'),
            ),
            202,
        )
        await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corte.id), 2, 'resuelta'),
            ),
            202,
        )
        let filas = await solicitudes(cable.id)
        assert.include(filas[0], {
            estado: 'resuelta',
            referencia: 'OT-000123',
            referencia_tipo: 'orden',
            version_iris: 2,
        })
        assert.lengthOf(filas, 1)

        await cambiarEstado(cable.id, 'activo')
        filas = await solicitudes(cable.id)
        assert.lengthOf(filas, 2)
        assert.include(filas[1], { accion: 'reconexion', estado: 'solicitada', causa: 'sin_onu' })

        // cancelación tardía: el servicio se reactiva con el corte en curso; Iris ya cortó y dice resuelta
        const otro = await servicioCable()
        await cambiarEstado(otro.id, 'suspendido')
        const [corteOtro] = await solicitudes(otro.id)
        await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corteOtro.id), 1, 'en_curso'),
            ),
            202,
        )
        await cambiarEstado(otro.id, 'activo')
        await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corteOtro.id), 2, 'resuelta'),
            ),
            202,
        )
        const filasOtro = await solicitudes(otro.id)
        assert.lengthOf(filasOtro, 2)
        assert.include(filasOtro[0], { estado: 'resuelta' })
        assert.include(filasOtro[1], { accion: 'reconexion', estado: 'solicitada' })
    })

    test('webhook repetido, versión vieja y terminal: no cambian nada; no_realizada con alerta', async ({
        client,
        assert,
    }) => {
        await conectorIris0150('0.15.0', { corte_manual: true })
        const cable = await servicioCable()
        await cambiarEstado(cable.id, 'suspendido')
        const [corte] = await solicitudes(cable.id)
        const id = 'iris-evt-repetido-0150'
        const r1 = await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corte.id), 3, 'en_curso'),
                id,
            ),
            202,
        )
        assert.equal(r1.body().resultado, 'estado_aplicado')
        const r2 = await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corte.id), 3, 'en_curso'),
                id,
            ),
            202,
        )
        assert.isTrue(r2.body().duplicado)
        const vieja = await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corte.id), 2, 'cancelada'),
            ),
            202,
        )
        assert.equal(vieja.body().resultado, 'version_vieja')
        const noHecha = await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corte.id), 4, 'no_realizada', { motivo_codigo: 'sin_acceso' }),
            ),
            202,
        )
        assert.equal(noHecha.body().resultado, 'estado_aplicado')
        const retrocede = await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corte.id), 5, 'en_curso'),
            ),
            202,
        )
        assert.equal(retrocede.body().resultado, 'terminal')
        const [fila] = await solicitudes(cable.id)
        assert.include(fila, { estado: 'no_realizada', motivo_codigo: 'sin_acceso', version_iris: 5 })

        const aplicado = await db
            .from('audit.outbox')
            .where('evento', 'corte_manual.estado_aplicado')
            .whereRaw(`(payload->>'solicitud_id')::bigint = ?`, [corte.id])
            .whereRaw(`payload->>'a' = 'no_realizada'`)
            .firstOrFail()
        await alertas.procesar({ id: aplicado.id, evento: aplicado.evento, payload: aplicado.payload })
        assert.isNotNull(
            await db
                .from('notify.incidentes')
                .where('clave', `corte-manual-no-realizada:${corte.id}`)
                .first(),
        )
        // la ficha muestra el último estado y la referencia
        const ficha = await db.from('integraciones.cortes_manuales').where('id', corte.id).firstOrFail()
        assert.equal(ficha.referencia, 'OT-000123')
    })

    test('solicitud de otra empresa o desconocida: 404 y no queda registrado; Iris anterior: ignorado', async ({
        client,
        assert,
    }) => {
        await conectorIris0150('0.15.0', { corte_manual: true })
        const cable = await servicioCable()
        await cambiarEstado(cable.id, 'suspendido')
        const [corte] = await solicitudes(cable.id)
        const otraEmpresa = await crearEmpresaFila()
        const id = 'iris-evt-otra-empresa-0150'
        await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corte.id), 1, 'en_curso', { empresa_id: otraEmpresa }),
                id,
            ),
            404,
        )
        assert.isNull(await db.from('integraciones.iris_recibidos').where('webhook_id', id).first())
        await estado(
            webhookDeIris(client, 'corte_manual.estado_cambiado', estadoIris(999_999_999, 1, 'en_curso')),
            404,
        )

        await conectorIris0150('0.14.3', { corte_manual: true })
        const anterior = await estado(
            webhookDeIris(
                client,
                'corte_manual.estado_cambiado',
                estadoIris(Number(corte.id), 1, 'en_curso'),
            ),
            202,
        )
        assert.equal(anterior.body().resultado, 'contrato_anterior')
        const [fila] = await solicitudes(cable.id)
        assert.equal(fila.estado, 'solicitada')
    })

    test('ficha: GET /servicios/:id/cortes-manuales con sin_respuesta a las 24 h', async ({
        client,
        assert,
    }) => {
        await conectorIris0150('0.15.0', { corte_manual: true })
        const cable = await servicioCable()
        await cambiarEstado(cable.id, 'suspendido')
        await db
            .from('integraciones.cortes_manuales')
            .where('servicio_id', cable.id)
            .update({ solicitada_en: new Date(Date.now() - 25 * 3600 * 1000) })
        const { token } = await usuarioConRoles(['admin'])
        const r = await estado(
            client.get(`/api/v1/servicios/${cable.id}/cortes-manuales`).bearerToken(token),
            200,
        )
        assert.lengthOf(r.body().data, 1)
        assert.include(r.body().data[0], { accion: 'corte', estado: 'sin_respuesta', causa: 'sin_onu' })
    })
})
