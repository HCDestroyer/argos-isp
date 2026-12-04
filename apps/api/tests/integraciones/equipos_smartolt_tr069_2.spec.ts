import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearServicioFila } from '#tests/core/fabricas'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import { usuarioIris } from '#core/integraciones_iris'
import { procesarAprovisionamiento } from '#integraciones/equipos/cola'
import { fijarEsperaReintentos } from '#integraciones/equipos/http'
import { limpiarPresupuestos } from '#integraciones/equipos/smartolt'
import {
    Simulado,
    configurarEquipos,
    limpiarEquipos,
    onuSinConfigurar,
    type Peticion,
    type Respuesta,
    limpiarLimitesEquipo,
} from '#tests/integraciones/equipos_simulado'

import { cifrar } from '#shared/cifrado'
import { crearPlanFila } from '#tests/core/fabricas'
import ProbarInstanciaSmartOlt from '#integraciones/equipos/actions/probar_instancia_smartolt'
import SincronizarTiposOnuSmartOlt from '#integraciones/equipos/actions/sincronizar_tipos_onu_smartolt'
import MigracionRenombrar from '#database/migrations/1796337052218_renombrar_permisos_equipo_onu'
/**
 * Segunda tanda del TR-069 de SmartOLT (respuestas del PM a §10.8) y tipos de ONU (§10.10). Antes:
 * TR-069 de SmartOLT junto al ACS (`contratos/equipos-olt-acs.md` §10; PM, 3 dic 2026: P3 cambia y
 * «pueden coexistir ambos»). SmartOLT responde con el simulador de `infra/smartolt-simulado` (sus rutas
 * TR-069 con estado por cuenta) y, para autorizar, con respuestas de la documentación.
 */

type Responder = (
    ruta: string,
    consulta: URLSearchParams,
    token: string,
    metodo: string,
    form: URLSearchParams,
    estado: unknown,
) => Respuesta | null

async function tokenIris() {
    const { token } = await new GenerarTokenIris().execute({ nombre: unico('Iris') }, contextoPrueba())
    const id = (await usuarioIris())!
    await db.from('core.usuarios').where('id', id).update({ activo: true, alcance_global: true })
    await db.from('core.usuarios_empresas').where('usuario_id', id).delete()
    return token
}

async function servicio(estadoServicio: 'activo' | 'pendiente_instalacion' = 'activo') {
    const clienteId = await crearClienteFila()
    const servicioId = await crearServicioFila({ cliente_id: clienteId, empresa_id: 1 })
    if (estadoServicio === 'pendiente_instalacion') {
        await db
            .from('core.servicios')
            .where('id', servicioId)
            .update({ estado: 'pendiente_instalacion', instalado_en: null })
    }
    return { clienteId, servicioId }
}

/** Equipo gestionado ya guardado (como lo deja el aprovisionamiento o el descubrimiento). */
async function equipo(
    servicioId: number,
    datos: { externo?: string | null; instanciaId?: number | null; acs?: string | null; tipo?: string },
) {
    await db.table('integraciones.equipos_servicio').insert({
        servicio_id: servicioId,
        empresa_id: 1,
        tipo: datos.tipo ?? 'ont',
        serie: unico('S').replace(/\W/g, '').slice(-12),
        smartolt_external_id: datos.externo ?? null,
        smartolt_instancia_id: datos.instanciaId ?? null,
        acs_device_id: datos.acs ?? null,
    })
}

/** El cuerpo de una respuesta con el status esperado. */
async function cuerpoDe(peticion: PromiseLike<any>, status: number) {
    const r = await estado(peticion, status)
    return r.body()
}

const serieUnica = () => `ZTEG${unico('s').replace(/\W/g, '').slice(-8).toUpperCase()}`

test.group('Equipos · TR-069 de SmartOLT (2) y tipos de ONU (§10.3, §10.10)', (group) => {
    const so = new Simulado()
    let responder: Responder
    let crearEstado: () => unknown
    let onuSerie: (externo: string) => string
    let cuenta: unknown
    let instanciaId: number
    let panel: string
    /** series sin autorizar (ONT nueva en la OLT 1) y autorizadas (serie → id externo) */
    const sinAutorizar = new Set<string>()
    const autorizadas = new Map<string, string>()
    /** tipo de ONU (`onu_type_name`) de cada serie sin autorizar */
    const tipoPorSerie = new Map<string, string>()

    const delegar = (metodo: 'GET' | 'POST') => (p: Peticion) =>
        responder(p.ruta, p.consulta, String(p.cabeceras['x-token'] ?? ''), metodo, p.form, cuenta) ?? {
            status: 404,
            cuerpo: { status: false, error: 'Not found' },
        }

    function rutasSmartOlt() {
        so.responder('GET /api/onu/*', delegar('GET'))
            .responder('POST /api/onu/*', delegar('POST'))
            .responder('GET /api/system/get_olts', delegar('GET'))
            .responder('GET /api/system/get_onu_types', delegar('GET'))
            .responder('GET /api/onu/get_onus_details_by_sn/*', (p) => {
                const sn = decodeURIComponent(p.ruta.split('/').at(-1)!)
                const ext = autorizadas.get(sn)
                return {
                    status: 200,
                    cuerpo: {
                        status: true,
                        onus: ext ? [{ unique_external_id: ext, sn, onu_type_name: 'HG8546M' }] : [],
                    },
                }
            })
            .responder('GET /api/onu/unconfigured_onus', (p) => {
                const sn = p.consulta.get('sn') ?? ''
                return {
                    status: 200,
                    cuerpo: {
                        status: true,
                        response: sinAutorizar.has(sn)
                            ? [
                                  {
                                      ...onuSinConfigurar(sn, '1'),
                                      onu_type_name: tipoPorSerie.get(sn) ?? 'ZTE-F660V6.0',
                                  },
                              ]
                            : [],
                    },
                }
            })
            .responder('POST /api/onu/authorize_onu', (p) => {
                ;(cuenta as { borradas?: Set<string> }).borradas?.delete(p.form.get('onu_external_id')!)
                sinAutorizar.delete(p.form.get('sn')!)
                autorizadas.set(p.form.get('sn')!, p.form.get('onu_external_id')!)
                return { status: 200, cuerpo: { status: true, response: 'ONU configuration saved' } }
            })
    }

    const red = (servicioId: number, tipo: 'smartolt' | 'genieacs') =>
        db.from('audit.red').where({ tipo, servicio_id: servicioId }).orderBy('id')

    group.setup(async () => {
        process.env.EQUIPOS_PERMITIR_HTTP = 'true'
        process.env.EQUIPOS_SIN_COLA = 'true'
        fijarEsperaReintentos(0)
        const ruta = new URL('../../../../infra/smartolt-simulado/servidor.mjs', import.meta.url).href
        const modulo = (await import(ruta)) as {
            responder: Responder
            crearEstado: () => unknown
            onuSimulada: (externo: string) => { sn: string }
        }
        onuSerie = (externo) => modulo.onuSimulada(externo).sn
        responder = modulo.responder
        crearEstado = modulo.crearEstado
        await so.iniciar()
        const admin = await usuarioConRoles(['admin'])
        panel = admin.token
        return async () => {
            await so.detener()
            delete process.env.EQUIPOS_PERMITIR_HTTP
            delete process.env.EQUIPOS_SIN_COLA
            delete process.env.SMARTOLT_PRESUPUESTO_HORA
        }
    })
    group.each.setup(async () => {
        await limpiarLimitesEquipo()
        so.limpiar()
        cuenta = crearEstado()
        sinAutorizar.clear()
        autorizadas.clear()
        rutasSmartOlt()
        await db.from('integraciones.equipos_servicio').delete()
        await limpiarEquipos()
        const r = await configurarEquipos({
            smartolt: {
                url: so.url,
                perfiles: [{ smartolt_olt_id: '1', plan_id: null, authorization_preset_id: 31 }],
            },
        })
        instanciaId = r.instanciaId!
        tipoPorSerie.clear()
        // presupuesto y freno de la cuenta en Redis: limpios en cada prueba
        await limpiarPresupuestos()
    })
    group.each.teardown(async () => {
        await db.from('integraciones.equipos_servicio').delete()
        await limpiarEquipos()
        delete process.env.SMARTOLT_PRESUPUESTO_HORA
    })

    const instancia = (datos: Record<string, unknown>) =>
        db.from('integraciones.smartolt_instancias').where('id', instanciaId).update(datos)
    const get = (client: any, ruta: string, token = panel) =>
        client.get(`/api/v1${ruta}`).bearerToken(token).header('X-Empresa-Id', '1')
    const post = (client: any, ruta: string, cuerpo: object = {}, token = panel) =>
        client.post(`/api/v1${ruta}`).bearerToken(token).header('X-Empresa-Id', '1').json(cuerpo)

    async function tiposLeidos() {
        await new SincronizarTiposOnuSmartOlt().execute(
            { id: instanciaId },
            { ...contextoPrueba(), empresaId: 1, empresasPermitidas: null },
        )
    }

    test('Q1: la marca TR-069 se enciende sola al responder una ONU; apagada a mano no vuelve', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        const d = await estado(get(client, `/servicios/${s.servicioId}/equipo/tr069`), 200)
        assert.equal(d.body().fuente, 'smartolt_tr069')
        let fila = await db.from('integraciones.smartolt_instancias').where('id', instanciaId).firstOrFail()
        assert.isTrue(fila.tr069)
        const detectada = await db
            .from('audit.acciones')
            .where({ accion: 'smartolt.detectar_tr069', entidad_id: instanciaId })
        assert.lengthOf(detectada, 1)
        assert.equal(detectada[0].entrada.evidencia, 'get_wifi_settings')
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'equipos.config_cambiada')
            .whereRaw(`(payload->>'instancia_id')::bigint = ?`, [instanciaId])
            .whereRaw(`payload->>'accion' = 'tr069_detectada'`)
        assert.lengthOf(evento, 1)

        // apagada a mano: queda bloqueada y la detección no la vuelve a encender
        await estado(
            client
                .put(`/api/v1/integraciones/smartolt/instancias/${instanciaId}`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1')
                .json({ version: fila.version, tr069: false }),
            200,
        )
        fila = await db.from('integraciones.smartolt_instancias').where('id', instanciaId).firstOrFail()
        assert.isFalse(fila.tr069)
        assert.isTrue(fila.tr069_bloqueado)
        const d2 = await estado(get(client, `/servicios/${s.servicioId}/equipo/tr069`), 200)
        assert.equal(d2.body().fuente, 'smartolt_omci')
        fila = await db.from('integraciones.smartolt_instancias').where('id', instanciaId).firstOrFail()
        assert.isFalse(fila.tr069)
        assert.lengthOf(
            await db
                .from('audit.acciones')
                .where({ accion: 'smartolt.detectar_tr069', entidad_id: instanciaId }),
            1,
        )
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'instancia_smartolt', entidad_id: instanciaId, campo: 'tr069_bloqueado' })
            .first()
        assert.isNotNull(cambio)
    })

    test('Q2 y Q3: al aprovisionar una ONT se activa TR-069 con el perfil de la cuenta y, sin ACS, el PPPoE por TR-069', async ({
        client,
        assert,
    }) => {
        await instancia({ tr069_perfil: 'SmartOLT-ACS', tr069_interfaz: 'mgmt', pppoe_por_tr069: true })
        const s = await servicio('pendiente_instalacion')
        await db
            .from('core.servicios')
            .where('id', s.servicioId)
            .update({ user_ppp: 'cliente123', pass_ppp: cifrar('ClavePpp9') })
        const serie = serieUnica()
        sinAutorizar.add(serie)
        tipoPorSerie.set(serie, 'HG8546M')
        await tiposLeidos()
        const iris = await tokenIris()
        const r = await estado(
            client
                .post(`/api/v1/servicios/${s.servicioId}/aprovisionar`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar:5:${unico('i')}`)
                .json({ equipo: { tipo: 'ont', serie }, origen_tipo: 'iris_orden', origen_id: '5' }),
            202,
        )
        assert.equal(await procesarAprovisionamiento(r.body().aprovisionamiento_id), 'listo')
        const activar = so.de('/api/onu/enable_tr069/')
        assert.lengthOf(activar, 1)
        assert.equal(activar[0]!.form.get('tr069_profile'), 'SmartOLT-ACS')
        assert.equal(activar[0]!.form.get('tr069_interface'), 'mgmt')
        const pppoe = so.de('/api/onu/set_onu_wan_mode_pppoe/')
        assert.lengthOf(pppoe, 1)
        assert.equal(pppoe[0]!.form.get('configuration_method'), 'TR069')
        assert.equal(pppoe[0]!.form.get('username'), 'cliente123')
        const filasRed = await red(s.servicioId, 'smartolt')
        const filaRed = filasRed.find((f) =>
            String(f.comando.ruta).startsWith('/api/onu/set_onu_wan_mode_pppoe/'),
        )
        assert.equal(filaRed.comando.cuerpo.password, '***')
        assert.notInclude(JSON.stringify(filaRed), 'ClavePpp9')
        const equipoFila = await db
            .from('integraciones.equipos_servicio')
            .where('servicio_id', s.servicioId)
            .firstOrFail()
        assert.equal(equipoFila.smartolt_onu_tipo, 'HG8546M')

        // una cuenta sin perfil no activa nada
        await instancia({ tr069_perfil: null, pppoe_por_tr069: false })
        const s2 = await servicio('pendiente_instalacion')
        const serie2 = serieUnica()
        sinAutorizar.add(serie2)
        const r2 = await estado(
            client
                .post(`/api/v1/servicios/${s2.servicioId}/aprovisionar`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar:6:${unico('i')}`)
                .json({ equipo: { tipo: 'ont', serie: serie2 }, origen_tipo: 'iris_orden', origen_id: '6' }),
            202,
        )
        assert.equal(await procesarAprovisionamiento(r2.body().aprovisionamiento_id), 'listo')
        assert.lengthOf(so.de('/api/onu/enable_tr069/'), 1)
    })

    test('Q4: clave web de la ONU solo para personal (admin y técnico), nunca guardada ni registrada', async ({
        client,
        assert,
    }) => {
        await instancia({ tr069: true })
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        const ruta = `/servicios/${s.servicioId}/equipo/clave-web`
        const r = await estado(post(client, ruta, { usuario: 'admin01', clave: 'ClaveWeb99' }), 200)
        assert.deepEqual(r.body(), { cambiado: true })
        assert.lengthOf(so.de('/api/onu/change_web_user_pass/'), 1)
        const filas = JSON.stringify(await red(s.servicioId, 'smartolt'))
        assert.notInclude(filas, 'ClaveWeb99')
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'servicios.cambiar_clave_onu', entidad_id: s.servicioId })
            .firstOrFail()
        assert.equal(accion.entrada.clave, '***')
        assert.notInclude(JSON.stringify(accion), 'ClaveWeb99')

        const tecnico = await usuarioConRoles(['tecnico'])
        await estado(post(client, ruta, { clave: 'OtraClave1' }, tecnico.token), 200)
        const soporte = await usuarioConRoles(['soporte'])
        await estado(post(client, ruta, { clave: 'OtraClave1' }, soporte.token), 403)
        const iris = await tokenIris()
        await estado(
            client
                .post(`/api/v1${ruta}`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:5')
                .json({ clave: 'OtraClave1' }),
            403,
        )
        const mala = await estado(post(client, ruta, { clave: 'con espacio' }), 422)
        assert.equal(mala.body().errors[0].field, 'clave')
    })

    test('Q5 y Q7: volver a aplicar (soporte puede) y el enlace a la ONU en la ficha, sin token', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        const soporte = await usuarioConRoles(['soporte'])
        const r = await estado(
            post(client, `/servicios/${s.servicioId}/equipo/reaplicar`, {}, soporte.token),
            200,
        )
        assert.deepInclude(r.body(), { accion: 'reaplicar', encolada: false })
        assert.lengthOf(so.de('/api/onu/resync_config/'), 1)
        // la ruta vieja ya no existe
        await estado(post(client, `/servicios/${s.servicioId}/equipo/resincronizar`, {}), 404)

        const g = await estado(get(client, `/servicios/${s.servicioId}/equipo/gestion`), 200)
        assert.equal(g.body().smartolt.enlace_onu, `${so.url}/onu/details/argos${s.servicioId}`)
        assert.notInclude(JSON.stringify(g.body()), 'token-smartolt-secreto')
    })

    test('tipos de ONU: se leen al probar y a pedido; genérica, CATV y Wi-Fi por modelo; lista filtrable', async ({
        client,
        assert,
    }) => {
        const probar = await new ProbarInstanciaSmartOlt().execute(
            { id: instanciaId },
            { ...contextoPrueba(), empresaId: 1, empresasPermitidas: null },
        )
        assert.isTrue(probar.ok)
        const lista = await estado(
            get(client, `/integraciones/smartolt/instancias/${instanciaId}/tipos-onu`),
            200,
        )
        const porNombre = Object.fromEntries(
            lista.body().data.map((t: Record<string, unknown>) => [t.nombre, t]),
        )
        assert.deepInclude(porNombre['HG8546M'], { catv: false, wifi: true, tr069: true, generica: false })
        assert.deepInclude(porNombre['HG8247H'], { catv: true })
        assert.deepInclude(porNombre['Generic-GPON'], { generica: true, wifi: false, tr069: false })
        assert.deepInclude(porNombre['ZTE-F601'], { wifi: false, tr069: false, pppoe: false })
        await estado(
            post(client, `/integraciones/smartolt/instancias/${instanciaId}/tipos-onu/sincronizar`),
            200,
        )
        assert.lengthOf(so.de('/api/system/get_onu_types'), 2)

        await instancia({ tr069: true })
        const conCatv = await servicio()
        await equipo(conCatv.servicioId, { externo: `argosconcatv${conCatv.servicioId}`, instanciaId })
        const generica = await servicio()
        await equipo(generica.servicioId, { externo: `argosgenerica${generica.servicioId}`, instanciaId })
        // el tipo de cada ONU sale de SmartOLT al leerla
        await estado(get(client, `/servicios/${conCatv.servicioId}/equipo/tr069`), 200)
        await estado(get(client, `/servicios/${generica.servicioId}/equipo/tr069`), 200)
        const g = await estado(get(client, `/servicios/${generica.servicioId}/equipo/gestion`), 200)
        assert.deepInclude(g.body().equipo.capacidades, {
            conocido: true,
            modelo: 'Generic-GPON',
            generica: true,
            wifi: false,
            catv: false,
        })

        // una genérica no cambia Wi-Fi: 422 sin llamar a set_wifi_settings
        const wifi = await estado(
            post(client, `/servicios/${generica.servicioId}/equipo/wifi`, { banda: '2.4', ssid: 'Casa' }),
            422,
        )
        assert.equal(wifi.body().type, 'urn:argosisp:problema:onu_sin_capacidad')
        assert.deepInclude(wifi.body().extensions, { capacidad: 'wifi', generica: true })
        assert.lengthOf(so.de('/api/onu/set_wifi_settings/'), 0)

        const sinCatv = await estado(get(client, '/integraciones/smartolt/equipos?sin_catv=true'), 200)
        const ids = sinCatv.body().data.map((e: { servicio_id: number }) => e.servicio_id)
        assert.include(ids, generica.servicioId)
        assert.notInclude(ids, conCatv.servicioId)
        const genericas = await estado(get(client, '/integraciones/smartolt/equipos?generica=true'), 200)
        assert.deepEqual(
            genericas.body().data.map((e: { servicio_id: number }) => e.servicio_id),
            [generica.servicioId],
        )
        const porModelo = await estado(get(client, '/integraciones/smartolt/equipos?modelo=8247'), 200)
        assert.deepEqual(
            porModelo.body().data.map((e: { servicio_id: number }) => e.servicio_id),
            [conCatv.servicioId],
        )
    })

    test('CATV: un servicio con cable y una ONU sin CATV → 422 onu_sin_catv al aceptar, o falla antes de autorizar', async ({
        client,
        assert,
    }) => {
        await tiposLeidos()
        const planId = await crearPlanFila({
            tipo_servicio: 'mixto',
            componentes: ['internet', 'cable'],
            precio: '200.00',
            precio_cable: '50.00',
        })
        const clienteId = await crearClienteFila()
        const servicioId = await crearServicioFila({
            cliente_id: clienteId,
            empresa_id: 1,
            plan_id: planId,
            tipo_servicio: 'mixto',
        })
        await db
            .from('core.servicios')
            .where('id', servicioId)
            .update({ estado: 'pendiente_instalacion', instalado_en: null })
        const iris = await tokenIris()
        const pedir = (cuerpo: object) =>
            client
                .post(`/api/v1/servicios/${servicioId}/aprovisionar`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar:7:${unico('i')}`)
                .json({ origen_tipo: 'iris_orden', origen_id: '7', ...cuerpo })

        // con el modelo en el pedido: 422 en el acto
        const serie = serieUnica()
        const r = await estado(pedir({ equipo: { tipo: 'ont', serie, modelo: 'HG8546M' } }), 422)
        assert.equal(r.body().type, 'urn:argosisp:problema:onu_sin_catv')
        assert.deepInclude(r.body().extensions, { capacidad: 'catv', modelo: 'HG8546M' })

        // sin modelo: lo dice SmartOLT al encontrar la ONU; falla antes de autorizarla
        sinAutorizar.add(serie)
        tipoPorSerie.set(serie, 'HG8546M')
        const r2 = await estado(pedir({ equipo: { tipo: 'ont', serie } }), 202)
        assert.equal(await procesarAprovisionamiento(r2.body().aprovisionamiento_id), 'fallido')
        const fila = await db
            .from('integraciones.aprovisionamientos')
            .where('id', r2.body().aprovisionamiento_id)
            .firstOrFail()
        assert.include(fila.detalle, 'CATV')
        assert.lengthOf(so.de('/api/onu/authorize_onu'), 0)

        // con CATV, sigue
        const otra = serieUnica()
        sinAutorizar.add(otra)
        tipoPorSerie.set(otra, 'HG8247H')
        const r3 = await estado(pedir({ equipo: { tipo: 'ont', serie: otra, modelo: 'HG8247H' } }), 202)
        assert.equal(await procesarAprovisionamiento(r3.body().aprovisionamiento_id), 'listo')

        // el Wi-Fi en una ONU de un modelo sin Wi-Fi: wifi_no_disponible (código de siempre para Iris)
        const s4 = await servicio('pendiente_instalacion')
        const w = await estado(
            client
                .post(`/api/v1/servicios/${s4.servicioId}/aprovisionar`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar:8:${unico('i')}`)
                .json({
                    equipo: { tipo: 'ont', serie: serieUnica(), modelo: 'ZTE-F601' },
                    wifi: { ssid: 'Casa', clave: 'ClaveWifi12345' },
                    origen_tipo: 'iris_orden',
                    origen_id: '8',
                }),
            422,
        )
        assert.equal(w.body().type, 'urn:argosisp:problema:wifi_no_disponible')
    })

    // ── Tarjeta «Equipo» (tableros Pend1203Equipo*, PM 3 dic 2026) ─────────────────────────────

    const outbox = (servicioId: number, accion: string) =>
        db
            .from('audit.outbox')
            .where('evento', 'equipo.accion_realizada')
            .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [servicioId])
            .whereRaw(`payload->>'accion' = ?`, [accion])

    test('tarjeta: modelo, genérica, capacidades y enlace a SmartOLT en el diagnóstico (Q7)', async ({
        client,
        assert,
    }) => {
        await instancia({ tr069: true })
        // sin el catálogo leído: el modelo se sabe, sus capacidades no; lo leído del Wi-Fi manda
        const antes = await servicio()
        await equipo(antes.servicioId, { externo: `argos${antes.servicioId}`, instanciaId })
        const a = await estado(get(client, `/servicios/${antes.servicioId}/equipo/tr069`), 200)
        assert.deepInclude(a.body().onu, { modelo: 'HG8546M', generica: null })
        assert.deepEqual(a.body().capacidades, {
            wifi: true,
            bandas: ['2.4', '5'],
            puertos_lan: null,
            catv: null,
            telefono: null,
        })

        await tiposLeidos()
        const casos = {
            normal: await servicio(),
            concatv: await servicio(),
            generica: await servicio(),
            puente: await servicio(),
        }
        for (const [caso, s] of Object.entries(casos)) {
            await equipo(s.servicioId, { externo: `argos${caso}${s.servicioId}`, instanciaId })
        }
        const leer = async (caso: keyof typeof casos) => {
            const r = await estado(get(client, `/servicios/${casos[caso].servicioId}/equipo/tr069`), 200)
            return r.body()
        }

        const n = await leer('normal')
        assert.deepInclude(n.onu, { modelo: 'HG8546M', generica: false })
        assert.deepEqual(n.capacidades, {
            wifi: true,
            bandas: ['2.4', '5'],
            puertos_lan: 4,
            catv: false,
            telefono: true,
        })
        assert.equal(n.url_smartolt, `${so.url}/onu/details/argosnormal${casos.normal.servicioId}`)
        assert.notInclude(JSON.stringify(n), 'token-smartolt-secreto')

        const c = await leer('concatv')
        assert.deepInclude(c.capacidades, { catv: true, puertos_lan: 4, telefono: true })

        // genérica: «no se sabe», sin Wi-Fi leído (nunca un Wi-Fi inventado)
        const g = await leer('generica')
        assert.deepInclude(g.onu, { modelo: 'Generic-GPON', generica: true })
        assert.deepEqual(g.capacidades, {
            wifi: null,
            bandas: [],
            puertos_lan: null,
            catv: null,
            telefono: null,
        })
        assert.isNull(g.wifi)
        assert.lengthOf(so.de(`/api/onu/get_wifi_settings/argosgenerica${casos.generica.servicioId}`), 0)

        // puente sin Wi-Fi: se sabe que no tiene
        const p = await leer('puente')
        assert.deepEqual(p.capacidades, {
            wifi: false,
            bandas: [],
            puertos_lan: 1,
            catv: false,
            telefono: false,
        })
    })

    test('Q5: «resync fallido» en problemas; volver a aplicar lo arregla, con Idempotency-Key y su evento', async ({
        client,
        assert,
    }) => {
        await instancia({ tr069: true })
        const s = await servicio()
        const externo = `argosresyncfallido${s.servicioId}`
        await equipo(s.servicioId, { externo, instanciaId })
        const d = await estado(get(client, `/servicios/${s.servicioId}/equipo/tr069`), 200)
        assert.include(
            d.body().problemas.map((x: { codigo: string }) => x.codigo),
            'resync_fallido',
        )

        const clave = unico('reaplicar')
        const pedir = () =>
            post(client, `/servicios/${s.servicioId}/equipo/reaplicar`, {}).header('Idempotency-Key', clave)
        const r1 = await estado(pedir(), 200)
        const r2 = await estado(pedir(), 200)
        assert.deepEqual(r2.body(), r1.body())
        assert.deepEqual(r1.body(), { accion: 'reaplicar', encolada: false, mensaje: 'ONU config resynced' })
        assert.lengthOf(so.de(`/api/onu/resync_config/${externo}`), 1)
        assert.lengthOf(await outbox(s.servicioId, 'reaplicar'), 1)
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'servicios.reaplicar_equipo', entidad_id: s.servicioId })
        assert.lengthOf(accion, 1)
        assert.equal(accion[0].resultado, 'ok')
        const filasRed = await red(s.servicioId, 'smartolt')
        assert.lengthOf(
            filasRed.filter((f) => String(f.comando.ruta).startsWith('/api/onu/resync_config/')),
            1,
        )

        const d2 = await estado(get(client, `/servicios/${s.servicioId}/equipo/tr069`), 200)
        assert.notInclude(
            d2.body().problemas.map((x: { codigo: string }) => x.codigo),
            'resync_fallido',
        )
    })

    test('Q8: restaurar de fábrica solo admin y técnico, con motivo en la auditoría', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        const externo = `argos${s.servicioId}`
        await equipo(s.servicioId, { externo, instanciaId })
        const ruta = `/servicios/${s.servicioId}/equipo/restaurar`
        const tecnico = await usuarioConRoles(['tecnico'])
        const soporte = await usuarioConRoles(['soporte'])

        const sinMotivo = await estado(post(client, ruta, { confirmar: true }, tecnico.token), 422)
        assert.include(
            sinMotivo.body().errors.map((e: { field: string }) => e.field),
            'motivo',
        )
        await estado(post(client, ruta, { confirmar: true, motivo: 'No entra a la red' }, soporte.token), 403)
        assert.lengthOf(so.de('/api/onu/restore_factory_defaults/'), 0)

        const clave = unico('restaurar')
        const pedir = () =>
            post(
                client,
                ruta,
                { confirmar: true, motivo: 'Cliente cambió la clave y no entra' },
                tecnico.token,
            ).header('Idempotency-Key', clave)
        await estado(pedir(), 200)
        await estado(pedir(), 200)
        assert.lengthOf(so.de(`/api/onu/restore_factory_defaults/${externo}`), 1)
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'servicios.restaurar_equipo', entidad_id: s.servicioId, resultado: 'ok' })
            .firstOrFail()
        assert.equal(accion.entrada.motivo, 'Cliente cambió la clave y no entra')
        assert.lengthOf(await outbox(s.servicioId, 'restaurar'), 1)
    })

    test('Q4: clave de la ONU: evento sin la clave, Idempotency-Key y genérica sin TR-069 → 422', async ({
        client,
        assert,
    }) => {
        await instancia({ tr069: true })
        await tiposLeidos()
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        const clave = unico('clave-onu')
        const pedir = () =>
            post(client, `/servicios/${s.servicioId}/equipo/clave-web`, {
                usuario: 'tecnico01',
                clave: 'ClaveOnu123',
            }).header('Idempotency-Key', clave)
        await estado(pedir(), 200)
        await estado(pedir(), 200)
        assert.lengthOf(so.de('/api/onu/change_web_user_pass/'), 1)
        const eventos = await outbox(s.servicioId, 'cambiar_clave_onu')
        assert.lengthOf(eventos, 1)
        assert.notInclude(JSON.stringify(eventos), 'ClaveOnu123')
        assert.notInclude(JSON.stringify(eventos), 'tecnico01')
        const idem = JSON.stringify(await db.from('core.idempotency_keys').where('clave', clave))
        assert.notInclude(idem, 'ClaveOnu123')

        // una genérica: SmartOLT no sabe si tiene TR-069 integrado
        await estado(get(client, `/servicios/${s.servicioId}/equipo/tr069`), 200)
        const g = await servicio()
        await equipo(g.servicioId, { externo: `argosgenerica${g.servicioId}`, instanciaId })
        await estado(get(client, `/servicios/${g.servicioId}/equipo/tr069`), 200)
        const r = await estado(
            post(client, `/servicios/${g.servicioId}/equipo/clave-web`, { clave: 'ClaveOnu123' }),
            422,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:onu_sin_capacidad')
    })

    // ── Gestión del equipo integrada y niveles (PM, 4 dic 2026; §10.13) ───────────────────────

    test('niveles: guardados sin vivo; en vivo tx, temperatura y CATV óptico, uno por minuto; otra marca en null', async ({
        client,
        assert,
    }) => {
        await instancia({ tr069: true })
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argosconcatv${s.servicioId}`, instanciaId })
        const ruta = `/servicios/${s.servicioId}/equipo/tr069`
        const guardada = await cuerpoDe(get(client, ruta), 200)
        assert.deepInclude(guardada.senal, {
            calidad: 'Very good',
            rx_onu_dbm: -19.8,
            rx_olt_dbm: -21.4,
            tx_dbm: null,
            temperatura_c: null,
            catv_rx_dbm: null,
            lectura: 'guardada',
            aviso: null,
        })
        assert.notProperty(guardada.senal, 'catv_rf_dbmv')
        assert.deepEqual(guardada.senal.estados, {
            rx_onu: 'bien',
            rx_olt: 'bien',
            tx: null,
            temperatura: null,
            catv_rx: null,
        })
        assert.deepInclude(guardada.senal.limites, {
            tecnologia: 'fibra',
            perfil: 'clase_b_plus',
            origen: 'global',
        })
        assert.lengthOf(so.de('/api/onu/get_onu_full_status_info/'), 0)

        const vivo = await cuerpoDe(get(client, `${ruta}?vivo=true`), 200)
        assert.deepInclude(vivo.senal, {
            rx_onu_dbm: -19.8,
            rx_olt_dbm: -21.4,
            tx_dbm: 2.12,
            temperatura_c: 47,
            catv_rx_dbm: -6.3,
            lectura: 'vivo',
        })
        assert.deepEqual(vivo.senal.estados, {
            rx_onu: 'bien',
            rx_olt: 'bien',
            tx: 'bien',
            temperatura: 'bien',
            catv_rx: 'bien',
        })
        // nunca el texto crudo de la OLT (lleva MAC e IP del cliente)
        assert.notInclude(JSON.stringify(vivo), '0087-C6AA-082A')
        const otra = await cuerpoDe(get(client, `${ruta}?vivo=true`), 200)
        assert.equal(otra.senal.lectura, 'guardada')
        assert.match(otra.senal.aviso, /una vez por minuto/)
        assert.lengthOf(so.de('/api/onu/get_onu_full_status_info/'), 1)

        // otra marca de OLT: lo que no se reconoce queda en null (no se adivina)
        const z = await servicio()
        await equipo(z.servicioId, { externo: `argoszte${z.servicioId}`, instanciaId })
        const zte = await cuerpoDe(get(client, `/servicios/${z.servicioId}/equipo/tr069?vivo=true`), 200)
        assert.deepInclude(zte.senal, {
            lectura: 'vivo',
            tx_dbm: null,
            temperatura_c: null,
            rx_onu_dbm: -19.8,
        })
    })

    test('volver a aprovisionar: cambiar la ONU con update_sn; misma serie 409; reglas, permisos e idempotencia', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        const externo = `argos${s.servicioId}`
        await db.table('integraciones.equipos_servicio').insert({
            servicio_id: s.servicioId,
            empresa_id: 1,
            tipo: 'ont',
            serie: 'HWTC00000001',
            smartolt_external_id: externo,
            smartolt_instancia_id: instanciaId,
        })
        const ruta = `/servicios/${s.servicioId}/equipo/reaprovisionar`
        const soporte = await usuarioConRoles(['soporte'])
        await estado(post(client, ruta, { serie: 'ZTEG12345678' }, soporte.token), 403)
        const mala = await estado(post(client, ruta, { serie: 'corta' }), 422)
        assert.equal(mala.body().errors[0].field, 'serie')
        // la ONU sigue autorizada con esa serie en SmartOLT: eso es «Volver a aplicar», no aprovisionar
        const ya = await estado(post(client, ruta, { serie: onuSerie(externo) }), 409)
        assert.equal(ya.body().type, 'urn:argosisp:problema:equipo_ya_autorizado')

        const tecnico = await usuarioConRoles(['tecnico'])
        const clave = unico('reaprov')
        const pedir = () =>
            post(client, ruta, { serie: 'zteg12345678', motivo: 'ONU dañada' }, tecnico.token).header(
                'Idempotency-Key',
                clave,
            )
        const r = await cuerpoDe(pedir(), 200)
        await cuerpoDe(pedir(), 200)
        assert.deepInclude(r, {
            accion: 'reaprovisionar',
            modo: 'cambiar_onu',
            serie: 'ZTEG12345678',
            serie_anterior: 'HWTC00000001',
            comodato: null,
        })
        const cambios = so.de(`/api/onu/update_sn/${externo}`)
        assert.lengthOf(cambios, 1)
        assert.equal(cambios[0]!.form.get('new_sn'), 'ZTEG12345678')
        const fila = await db
            .from('integraciones.equipos_servicio')
            .where('servicio_id', s.servicioId)
            .firstOrFail()
        assert.equal(fila.serie, 'ZTEG12345678')
        assert.equal(fila.smartolt_external_id, externo)
        assert.lengthOf(await outbox(s.servicioId, 'reaprovisionar'), 1)
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'servicios.reaprovisionar_equipo', entidad_id: s.servicioId, resultado: 'ok' })
            .firstOrFail()
        assert.equal(accion.entrada.motivo, 'ONU dañada')
    })

    test('desaprovisionar con motivo y volver a autorizar la misma ONU con el perfil de su OLT', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        const externo = `argos${s.servicioId}`
        const serie = `ZTEG${String(s.servicioId).padStart(8, '0').slice(-8)}`
        await db.table('integraciones.equipos_servicio').insert({
            servicio_id: s.servicioId,
            empresa_id: 1,
            tipo: 'ont',
            serie,
            smartolt_external_id: externo,
            smartolt_instancia_id: instanciaId,
        })
        const ruta = `/servicios/${s.servicioId}/equipo/desaprovisionar`
        const sinMotivo = await estado(post(client, ruta, { confirmar: true }), 422)
        assert.include(
            sinMotivo.body().errors.map((e: { field: string }) => e.field),
            'motivo',
        )
        const soporte = await usuarioConRoles(['soporte'])
        await estado(post(client, ruta, { confirmar: true, motivo: 'Baja temporal' }, soporte.token), 403)
        const sinConfirmar = await estado(
            post(client, ruta, { confirmar: false, motivo: 'Baja temporal' }),
            422,
        )
        assert.equal(sinConfirmar.body().type, 'urn:argosisp:problema:confirmacion_requerida')

        const tecnico = await usuarioConRoles(['tecnico'])
        const d = await cuerpoDe(
            post(client, ruta, { confirmar: true, motivo: 'Cliente pidió baja temporal' }, tecnico.token),
            200,
        )
        assert.deepInclude(d, { accion: 'desaprovisionar', ya_no_estaba: false })
        assert.lengthOf(so.de(`/api/onu/delete/${externo}`), 1)
        let fila = await db
            .from('integraciones.equipos_servicio')
            .where('servicio_id', s.servicioId)
            .firstOrFail()
        assert.isNull(fila.smartolt_external_id)
        assert.equal(fila.serie, serie)
        assert.equal(Number(fila.smartolt_instancia_id), instanciaId)
        assert.lengthOf(await outbox(s.servicioId, 'desaprovisionar'), 1)
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'servicios.desaprovisionar_equipo', entidad_id: s.servicioId, resultado: 'ok' })
            .firstOrFail()
        assert.equal(accion.entrada.motivo, 'Cliente pidió baja temporal')
        // sin ONU en SmartOLT ya no se desaprovisiona otra vez
        const otra = await estado(post(client, ruta, { confirmar: true, motivo: 'Otra vez' }), 409)
        assert.equal(otra.body().type, 'urn:argosisp:problema:equipo_sin_gestion')

        // volver a aprovisionar: la ONU aparece sin autorizar y se autoriza con el mismo id externo
        const reaprovisionar = `/servicios/${s.servicioId}/equipo/reaprovisionar`
        const noEsta = await estado(post(client, reaprovisionar, {}), 409)
        assert.equal(noEsta.body().type, 'urn:argosisp:problema:equipo_no_encontrado')
        sinAutorizar.add(serie)
        tipoPorSerie.set(serie, 'HG8546M')
        const r = await cuerpoDe(post(client, reaprovisionar, {}), 200)
        assert.deepInclude(r, { modo: 'autorizar', serie, serie_anterior: serie })
        const autorizar = so.de('/api/onu/authorize_onu')
        assert.lengthOf(autorizar, 1)
        assert.equal(autorizar[0]!.form.get('onu_external_id'), externo)
        assert.equal(autorizar[0]!.form.get('authorization_preset_id'), '31')
        fila = await db
            .from('integraciones.equipos_servicio')
            .where('servicio_id', s.servicioId)
            .firstOrFail()
        assert.equal(fila.smartolt_external_id, externo)
        assert.equal(fila.smartolt_onu_tipo, 'HG8546M')
        // y la ONU vuelve a leerse
        await estado(get(client, `/servicios/${s.servicioId}/equipo/tr069`), 200)
    })

    // ── Límites de la señal por empresa y tecnología (PM, 4 dic 2026; §10.14) ─────────────────

    const limites = async (client: any, tecnologia: string) => {
        const r = await cuerpoDe(
            get(client, `/integraciones/equipos/limites-senal?tecnologia=${tecnologia}`),
            200,
        )
        return r.data[0]
    }

    test('límites: de fábrica (global), la empresa elige C+ y el servidor evalúa con ellos; versión, permisos y restablecer', async ({
        client,
        assert,
    }) => {
        await db.from('integraciones.limites_senal').whereNotNull('empresa_id').delete()
        const todos = await cuerpoDe(get(client, '/integraciones/equipos/limites-senal'), 200)
        assert.deepEqual(
            todos.data.map((l: any) => [l.tecnologia, l.perfil, l.origen, l.version]),
            [
                ['fibra', 'clase_b_plus', 'global', 0],
                ['inalambrico', 'estandar', 'global', 0],
            ],
        )
        assert.deepEqual(todos.data[0].valores.rx_onu, { min: -27, max: -8, aviso_margen: 2 })
        assert.deepEqual(todos.data[1].valores.rssi, { bien: -65, mal: -75 })

        // una ONU con -28.5 en la ONU y -30.1 en la OLT: crítica con B+
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argossenalcritica${s.servicioId}`, instanciaId })
        const ruta = `/servicios/${s.servicioId}/equipo/tr069`
        const b = await cuerpoDe(get(client, ruta), 200)
        assert.deepInclude(b.senal.estados, { rx_onu: 'mal', rx_olt: 'mal' })
        assert.include(
            b.problemas.map((p: { codigo: string }) => p.codigo),
            'senal_critica',
        )

        const ruta2 = '/integraciones/equipos/limites-senal'
        const tecnico = await usuarioConRoles(['tecnico'])
        await estado(
            post(client, ruta2, { tecnologia: 'fibra', version: 0, perfil: 'clase_c_plus' }, tecnico.token),
            403,
        )
        const ajeno = await estado(
            post(client, ruta2, { tecnologia: 'fibra', version: 0, perfil: 'estandar' }),
            422,
        )
        assert.equal(ajeno.body().errors[0].field, 'perfil')
        const fijo = await estado(
            post(client, ruta2, {
                tecnologia: 'fibra',
                version: 0,
                perfil: 'clase_c_plus',
                valores: { rx_onu: { min: -31, max: -8, aviso_margen: 2 } },
            }),
            422,
        )
        assert.equal(fijo.body().errors[0].field, 'valores.rx_onu')

        const c = await cuerpoDe(
            post(client, ruta2, {
                tecnologia: 'fibra',
                version: 0,
                perfil: 'clase_c_plus',
                valores: { temperatura: { aviso: 55, critico: 65 } },
            }),
            200,
        )
        assert.deepInclude(c, { tecnologia: 'fibra', perfil: 'clase_c_plus', origen: 'empresa', version: 1 })
        assert.deepEqual(c.valores.rx_olt, { min: -32, max: -12, aviso_margen: 2 })
        assert.deepEqual(c.valores.temperatura, { aviso: 55, critico: 65 })
        // con C+, -28.5 en la ONU (-30 + 2) y -30.1 en la OLT (-32 + 2) quedan en el margen de aviso
        const cc = await cuerpoDe(get(client, ruta), 200)
        assert.deepInclude(cc.senal.estados, { rx_onu: 'aviso', rx_olt: 'aviso' })
        assert.deepInclude(cc.senal.limites, { perfil: 'clase_c_plus', origen: 'empresa' })
        const codigos = cc.problemas.map((p: { codigo: string }) => p.codigo)
        assert.include(codigos, 'senal_baja')
        assert.notInclude(codigos, 'senal_critica')

        const viejo = await estado(
            post(client, ruta2, { tecnologia: 'fibra', version: 0, perfil: 'clase_b_plus' }),
            409,
        )
        assert.equal(viejo.body().type, 'urn:argosisp:problema:conflicto_version')
        const malo = await estado(
            post(client, ruta2, {
                tecnologia: 'fibra',
                version: 1,
                perfil: 'personalizado',
                valores: { rx_onu: { min: -8, max: -27, aviso_margen: 2 } },
            }),
            422,
        )
        assert.equal(malo.body().errors[0].field, 'valores.rx_onu.min')

        const eventos = await db
            .from('audit.outbox')
            .where('evento', 'equipos.config_cambiada')
            .whereRaw(`payload->>'sistema' = 'senal'`)
            .whereRaw(`(payload->>'empresa_id')::bigint = 1`)
        assert.lengthOf(eventos, 1)
        assert.include(eventos[0].payload.campos, 'limites_senal')
        assert.equal(eventos[0].payload.tecnologia, 'fibra')
        const cambios = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'limites_senal', campo: 'perfil' })
            .orderBy('id', 'desc')
            .first()
        assert.equal(cambios.despues, 'clase_c_plus')

        const r = await cuerpoDe(
            post(client, `${ruta2}/restablecer`, { tecnologia: 'fibra', version: 1 }),
            200,
        )
        assert.deepInclude(r, { perfil: 'clase_b_plus', origen: 'empresa', version: 2 })
        assert.deepEqual(r.valores.temperatura, { aviso: 60, critico: 70 })
        const despues = await limites(client, 'fibra')
        assert.equal(despues.version, 2)

        // inalámbrico: personalizado propio, sin tocar fibra
        const i = await cuerpoDe(
            post(client, ruta2, {
                tecnologia: 'inalambrico',
                version: 0,
                perfil: 'personalizado',
                valores: { rssi: { bien: -60, mal: -70 } },
            }),
            200,
        )
        assert.deepEqual(i.valores.rssi, { bien: -60, mal: -70 })
        assert.deepEqual(i.valores.snr, { bien: 25, mal: 15 })
        const fueraDeTecnologia = await estado(
            post(client, ruta2, {
                tecnologia: 'inalambrico',
                version: 1,
                perfil: 'personalizado',
                valores: { rx_onu: { min: -27, max: -8, aviso_margen: 2 } },
            }),
            422,
        )
        assert.equal(fueraDeTecnologia.body().errors[0].field, 'valores.rx_onu')
        await db.from('integraciones.limites_senal').whereNotNull('empresa_id').delete()
    })

    test('inalámbrico: sin fuente de lectura, niveles en null con su aviso y los límites de la empresa', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        await equipo(s.servicioId, { tipo: 'cpe_wireless' })
        const d = await cuerpoDe(get(client, `/servicios/${s.servicioId}/equipo/inalambrico`), 200)
        assert.deepInclude(d.senal, {
            rssi_dbm: null,
            snr_db: null,
            ccq_pct: null,
            ruido_dbm: null,
            lectura: null,
            aviso: 'Sin fuente de lectura para esta antena',
        })
        assert.deepEqual(d.senal.estados, { rssi: null, snr: null, ccq: null })
        assert.deepInclude(d.senal.limites, { tecnologia: 'inalambrico', perfil: 'estandar' })
        // una ONT no es inalámbrica
        const f = await servicio()
        await equipo(f.servicioId, { externo: `argos${f.servicioId}`, instanciaId })
        const no = await estado(get(client, `/servicios/${f.servicioId}/equipo/inalambrico`), 409)
        assert.equal(no.body().type, 'urn:argosisp:problema:equipo_sin_gestion')
    })

    test('migración: los permisos viejos pasan a reaplicar_equipo y cambiar_clave_onu en roles y tokens', async ({
        assert,
    }) => {
        const trx = await db.transaction()
        try {
            await trx.rawQuery(
                `DELETE FROM core.permisos WHERE nombre IN ('servicios.reaplicar_equipo', 'servicios.cambiar_clave_onu')`,
            )
            await trx.rawQuery(
                `INSERT INTO core.permisos (nombre, descripcion) VALUES
                    ('servicios.resincronizar_equipo', 'viejo'), ('servicios.cambiar_clave_web_equipo', 'viejo')
                 ON CONFLICT (nombre) DO NOTHING`,
            )
            const tecnico = await trx.from('core.roles').where('nombre', 'tecnico').firstOrFail()
            await trx.rawQuery(
                `INSERT INTO core.roles_permisos (role_id, permiso_id)
                 SELECT ?, id FROM core.permisos
                  WHERE nombre IN ('servicios.resincronizar_equipo', 'servicios.cambiar_clave_web_equipo')
                 ON CONFLICT DO NOTHING`,
                [tecnico.id],
            )
            await new MigracionRenombrar(trx, '1796337052218_renombrar_permisos_equipo_onu', false).execUp()
            const permisos = (
                (await trx
                    .from('core.roles_permisos as rp')
                    .join('core.permisos as p', 'p.id', 'rp.permiso_id')
                    .where('rp.role_id', tecnico.id)
                    .select('p.nombre')) as Array<{ nombre: string }>
            ).map((f) => f.nombre)
            assert.includeMembers(permisos, ['servicios.reaplicar_equipo', 'servicios.cambiar_clave_onu'])
            assert.notInclude(permisos, 'servicios.resincronizar_equipo')
            assert.notInclude(permisos, 'servicios.cambiar_clave_web_equipo')
            const viejos = await trx
                .from('core.permisos')
                .whereIn('nombre', ['servicios.resincronizar_equipo', 'servicios.cambiar_clave_web_equipo'])
            assert.lengthOf(viejos, 0)
            const cambio = await trx
                .from('audit.cambios')
                .where({ entidad_tipo: 'rol', entidad_id: tecnico.id, campo: 'permisos' })
                .where('request_id', 'migracion:1796337052218_renombrar_permisos_equipo_onu')
                .first()
            assert.isNotNull(cambio)
            // otra vez: no hace nada
            await new MigracionRenombrar(trx, '1796337052218_renombrar_permisos_equipo_onu', false).execUp()
        } finally {
            await trx.rollback()
        }
    })
})
