import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoSistema } from '#shared/contexto'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { filaIptv, origenContrasenaIptv } from '#core/iptv'
import { ejecutarPasoNodo } from '#core/iptv_aprovisionamiento'
import RestablecerCredencialesIptv from '#core/actions/restablecer_credenciales_iptv'
import VincularAbonadoIptv from '#core/actions/vincular_abonado_iptv'
import RetirarServicio from '#core/actions/retirar_servicio'
import EnviarNotificacion from '#notify/actions/enviar_notificacion'
import { ConsumidorNotify } from '#notify/consumidor'
import { registrarCanal, reiniciarCanales } from '#notify/canales/registro'
import { EVENTO_DATOS_TV, debeAvisarDatosTv, entregaPorArgos, fijarLectorEntregaIptv } from '#notify/datos_tv'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearEmpresaFila } from '#tests/core/fabricas'
import { CanalFalso, ColaFalsa, crearCliente, crearServicio, eventoOutbox } from '#tests/notify/ayudas_notify'

/**
 * «Datos de tu TV» (diseño «Configuración de TV», ◆1, parte de envío): con la empresa entregando la
 * clave por Argos, el cambio de credenciales de TV avisa al titular por correo con usuario y
 * contraseña. La contraseña solo viaja al canal: nunca queda en `notify.envios` ni en la auditoría.
 * De fábrica (sin el ajuste de A1) no sale nada.
 */

const CLAVE = 'Tv-Secreta-8231'

/**
 * La contraseña la escribe el técnico en Iris: el paso Nodo de la activación (`ejecutarPasoNodo`, el mismo
 * que corren `servicios.aprovisionar` y `servicios.activar_instalacion` con el token de Iris). Sin
 * conector con Nodo no encola nada; deja `origen_contrasena = iris`, su diff `***` y su evento.
 */
class PasoNodoDeIris extends DomainAction<{ servicio_id: number; contrasena: string }, null> {
    readonly nombre = 'pruebas.paso_nodo_iris'
    protected async handle(input: { servicio_id: number; contrasena: string }, t: Transaccion) {
        t.fijarEntidad('servicio', input.servicio_id)
        await ejecutarPasoNodo(t, input.servicio_id, { contrasena: input.contrasena }, 'iris')
        return null
    }
}

/** Liga el servicio a un abonado propio de Nodo (`iptv.vincular`): la contraseña queda en Nodo. */
async function ligarEnNodo(servicioId: number, empresaId: number) {
    await new VincularAbonadoIptv().execute(
        { servicio_id: servicioId, usuario: `tvnodo${servicioId}`, abonado_id: `ab-${servicioId}` },
        { ...contextoSistema('api'), empresaId },
    )
}

/**
 * Servicio con IPTV y credenciales de TV armadas por las acciones de A1: `argos` con «Restablecer» (con
 * la contraseña dada), `nodo` ligando un abonado de Nodo e `iris` por el paso Nodo de Iris.
 */
async function servicioConTv(
    datos: { email?: string | null; origen?: 'argos' | 'nodo' | 'iris'; empresaId?: number } = {},
) {
    const empresaId = datos.empresaId ?? 1
    const clienteId = await crearCliente({
        email: datos.email === undefined ? 'tv@prueba.local' : datos.email,
    })
    const servicioId = await crearServicio(clienteId, undefined, empresaId, 'iptv')
    const origen = datos.origen ?? 'argos'
    if (origen === 'argos') {
        await new RestablecerCredencialesIptv().execute(
            { id: servicioId, contrasena: CLAVE },
            contextoPrueba(),
        )
    } else if (origen === 'nodo') {
        await ligarEnNodo(servicioId, empresaId)
    } else {
        await new PasoNodoDeIris().execute({ servicio_id: servicioId, contrasena: CLAVE }, contextoPrueba())
    }
    const leido = await origenContrasenaIptv(db.connection(), servicioId)
    if (leido !== origen) throw new Error(`origen_contrasena ${leido}, se esperaba ${origen}`)
    const { usuario } = (await filaIptv(servicioId))!
    return { clienteId, servicioId, usuario }
}

async function cambioCredenciales(servicioId: number, campos = ['credenciales_iptv'], empresaId = 1) {
    const payload = { servicio_id: servicioId, empresa_id: empresaId, campos }
    const id = await eventoOutbox('servicio.config_cambiada', payload)
    const cola = new ColaFalsa()
    await new ConsumidorNotify(cola).procesar({ id, evento: 'servicio.config_cambiada', payload })
    const envios = await db.from('notify.envios').where('origen', `outbox:${id}`).orderBy('id')
    return { id, cola, envios, payload }
}

const enviar = (envioId: number) =>
    new EnviarNotificacion().execute({ envioId, intento: 1, maxIntentos: 3 }, contextoSistema('worker'))

test.group('notify · Datos de tu TV (◆1)', (group) => {
    let correo: CanalFalso

    // las empresas que crean las pruebas del ajuste no quedan activas para las suites que siguen
    group.teardown(() => soloEmpresaPrincipal())

    group.each.setup(() => {
        correo = new CanalFalso('correo')
        registrarCanal('correo', correo)
        return () => {
            reiniciarCanales()
            fijarLectorEntregaIptv(null)
        }
    })

    test('entregaPorArgos: solo el valor argos', ({ assert }) => {
        assert.isTrue(entregaPorArgos('argos'))
        for (const v of ['ninguno', 'iris', null, undefined, 'ARGOS', '']) assert.isFalse(entregaPorArgos(v))
    })

    test('de fábrica (sin el ajuste) y con ninguno: no avisa ni deja auditoría', async ({ assert }) => {
        const { servicioId } = await servicioConTv()
        const sinAjuste = await cambioCredenciales(servicioId)
        assert.lengthOf(sinAjuste.envios, 0)
        fijarLectorEntregaIptv(async () => 'ninguno')
        const conNinguno = await cambioCredenciales(servicioId)
        assert.lengthOf(conNinguno.envios, 0)
        const auditoria = await db
            .from('audit.acciones')
            .where('accion', 'notificaciones.programar_datos_tv')
            .where('entidad_id', servicioId)
        assert.lengthOf(auditoria, 0)
    })

    test('por Argos: correo con usuario y contraseña; en la base y la auditoría solo ***', async ({
        assert,
    }) => {
        const pedidos: number[] = []
        fijarLectorEntregaIptv(async (empresaId) => {
            pedidos.push(empresaId)
            return 'argos'
        })
        const { servicioId, clienteId, usuario } = await servicioConTv()
        const { envios, cola, id, payload } = await cambioCredenciales(servicioId)
        assert.include(pedidos, 1)
        assert.lengthOf(envios, 1)
        const envio = envios[0]!
        assert.containsSubset(envio, {
            evento: EVENTO_DATOS_TV,
            canal: 'correo',
            destino: 'tv@prueba.local',
            estado: 'encolado',
            cliente_id: clienteId,
        })
        assert.deepEqual(cola.ids, [Number(envio.id)])
        assert.include(envio.cuerpo, usuario)
        assert.include(envio.cuerpo, 'Contraseña: ***')
        assert.notInclude(JSON.stringify(envio), CLAVE)

        // el evento repetido no duplica el aviso
        await new ConsumidorNotify(new ColaFalsa()).procesar({
            id,
            evento: 'servicio.config_cambiada',
            payload,
        })
        assert.lengthOf(await db.from('notify.envios').where('origen', `outbox:${id}`), 1)

        // al entregar, la contraseña va solo al canal
        const r = await enviar(Number(envio.id))
        assert.equal(r.estado, 'enviado')
        assert.lengthOf(correo.enviados, 1)
        assert.equal(correo.enviados[0]!.asunto, 'Datos de tu TV')
        assert.include(correo.enviados[0]!.cuerpo, `Usuario: ${usuario}`)
        assert.include(correo.enviados[0]!.cuerpo, `Contraseña: ${CLAVE}`)
        const despues = await db.from('notify.envios').where('id', envio.id).first()
        assert.equal(despues.estado, 'enviado')
        assert.notInclude(JSON.stringify(despues), CLAVE)
        const auditoria = await db
            .from('audit.acciones')
            .whereIn('accion', ['notificaciones.programar_datos_tv', 'notificaciones.enviar'])
            .whereRaw(`(entidad_id = ? OR entidad_id = ?)`, [servicioId, Number(envio.id)])
        assert.isAtLeast(auditoria.length, 2)
        assert.notInclude(JSON.stringify(auditoria), CLAVE)
        const enviada = await db
            .from('audit.outbox')
            .where('evento', 'notificacion.enviada')
            .whereRaw(`(payload->>'cliente_id')::bigint = ?`, [clienteId])
        assert.containsSubset(enviada.at(-1)!.payload, { evento_origen: EVENTO_DATOS_TV, estado: 'enviado' })
        assert.notInclude(JSON.stringify(enviada), CLAVE)
    })

    test('sin credenciales_iptv, contraseña puesta en Nodo o servicio retirado: no avisa', async ({
        assert,
    }) => {
        fijarLectorEntregaIptv(async () => 'argos')
        const { servicioId } = await servicioConTv()
        const otroCampo = await cambioCredenciales(servicioId, ['plan'])
        assert.lengthOf(otroCampo.envios, 0)
        const enNodo = await servicioConTv({ origen: 'nodo' })
        const deNodo = await cambioCredenciales(enNodo.servicioId)
        assert.lengthOf(deNodo.envios, 0)
        await new RetirarServicio().execute({ id: servicioId, motivo: 'baja' }, contextoPrueba())
        const retirado = await cambioCredenciales(servicioId)
        assert.lengthOf(retirado.envios, 0)
    })

    test('la contraseña pasó a Nodo antes de entregar: omitido sin enviar; sin correo: fallido', async ({
        assert,
    }) => {
        fijarLectorEntregaIptv(async () => 'argos')
        const { servicioId } = await servicioConTv()
        const { envios } = await cambioCredenciales(servicioId)
        // el operador liga el servicio a un abonado de Nodo: la contraseña deja de estar en Argos
        await ligarEnNodo(servicioId, 1)
        const r = await enviar(Number(envios[0]!.id))
        assert.equal(r.estado, 'omitido')
        assert.lengthOf(correo.enviados, 0)
        const fila = await db.from('notify.envios').where('id', envios[0]!.id).first()
        assert.equal(fila.motivo, 'La contraseña de TV ya no está en Argos')

        const sinCorreo = await servicioConTv({ email: null })
        const s = await cambioCredenciales(sinCorreo.servicioId)
        assert.lengthOf(s.envios, 1)
        assert.containsSubset(s.envios[0], { destino: '-', estado: 'fallido', evento: EVENTO_DATOS_TV })
        assert.deepEqual(s.cola.ids, [])
    })

    test('conectado al ajuste de A1: argos deja el envío con ***; ninguno no deja nada', async ({
        client,
        assert,
    }) => {
        // sin fijarLectorEntregaIptv: el lector de fábrica lee core.iptv_ajustes
        const { token } = await usuarioConRoles(['admin'])
        const empresa = await crearEmpresaFila()
        const ajustar = (version: number, entrega: string) =>
            estado(
                client
                    .put(`/api/v1/empresas/${empresa}/iptv`)
                    .bearerToken(token)
                    .header('Idempotency-Key', unico('iptv'))
                    .json({ version, entrega_credenciales: entrega }),
                200,
            )
        const { servicioId } = await servicioConTv({ empresaId: empresa })

        const sinFila = await cambioCredenciales(servicioId, ['credenciales_iptv'], empresa)
        assert.lengthOf(sinFila.envios, 0)

        await ajustar(0, 'argos')
        const conArgos = await cambioCredenciales(servicioId, ['credenciales_iptv'], empresa)
        assert.lengthOf(conArgos.envios, 1)
        assert.containsSubset(conArgos.envios[0], {
            evento: EVENTO_DATOS_TV,
            canal: 'correo',
            estado: 'encolado',
            empresa_id: empresa,
        })
        assert.include(conArgos.envios[0].cuerpo, 'Contraseña: ***')
        assert.notInclude(JSON.stringify(conArgos.envios), CLAVE)

        await ajustar(1, 'ninguno')
        const conNinguno = await cambioCredenciales(servicioId, ['credenciales_iptv'], empresa)
        assert.lengthOf(conNinguno.envios, 0)
    })

    test('debeAvisarDatosTv: argos siempre; iris salvo contraseña escrita en Iris; ninguno nunca', ({
        assert,
    }) => {
        assert.isTrue(debeAvisarDatosTv('argos', 'argos'))
        assert.isTrue(debeAvisarDatosTv('argos', 'iris'))
        assert.isTrue(debeAvisarDatosTv('iris', 'argos'))
        assert.isTrue(debeAvisarDatosTv('iris', null))
        assert.isTrue(debeAvisarDatosTv('iris', 'otro'))
        assert.isFalse(debeAvisarDatosTv('iris', 'iris'))
        for (const ajuste of ['ninguno', null, undefined, 'IRIS']) {
            assert.isFalse(debeAvisarDatosTv(ajuste, 'argos'))
        }
    })

    test('ajuste iris: se manda si Argos generó la contraseña; no si la escribió el técnico en Iris', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const empresa = await crearEmpresaFila()
        await estado(
            client
                .put(`/api/v1/empresas/${empresa}/iptv`)
                .bearerToken(token)
                .header('Idempotency-Key', unico('iptv'))
                .json({ version: 0, entrega_credenciales: 'iris' }),
            200,
        )
        // contraseña de Argos (origen distinto de iris): Iris no la tiene, Argos manda el aviso
        const deArgos = await servicioConTv({ empresaId: empresa })
        const conArgos = await cambioCredenciales(deArgos.servicioId, ['credenciales_iptv'], empresa)
        assert.lengthOf(conArgos.envios, 1)
        assert.include(conArgos.envios[0].cuerpo, 'Contraseña: ***')
        assert.notInclude(JSON.stringify(conArgos.envios), CLAVE)

        // contraseña escrita en Iris (origen `iris`, por el paso Nodo de la activación): no se manda
        const deIris = await servicioConTv({ empresaId: empresa, origen: 'iris' })
        const conIris = await cambioCredenciales(deIris.servicioId, ['credenciales_iptv'], empresa)
        assert.lengthOf(conIris.envios, 0)

        // «Restablecer» desde Argos: la contraseña vuelve a ser de Argos y el aviso sale
        await new RestablecerCredencialesIptv().execute(
            { id: deIris.servicioId, contrasena: CLAVE },
            contextoPrueba(),
        )
        assert.equal(await origenContrasenaIptv(db.connection(), deIris.servicioId), 'argos')
        const restablecida = await cambioCredenciales(deIris.servicioId, ['credenciales_iptv'], empresa)
        assert.lengthOf(restablecida.envios, 1)
        assert.notInclude(JSON.stringify(restablecida.envios), CLAVE)
    })
})
