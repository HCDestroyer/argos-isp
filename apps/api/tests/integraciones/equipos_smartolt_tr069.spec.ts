import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearServicioFila } from '#tests/core/fabricas'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import { usuarioIris } from '#core/integraciones_iris'
import { procesarAprovisionamiento, procesarWifi } from '#integraciones/equipos/cola'
import { fijarEsperaReintentos } from '#integraciones/equipos/http'
import { capacidadesIris, gestionEquipoServicio } from '#integraciones/equipos/equipos'
import { limpiarPresupuestos } from '#integraciones/equipos/smartolt'
import {
    Simulado,
    configurarEquipos,
    dispositivoTr098,
    limpiarEquipos,
    onuSinConfigurar,
    type Peticion,
    type Respuesta,
    limpiarLimitesEquipo,
} from '#tests/integraciones/equipos_simulado'

/**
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

const CLAVE_WIFI = 'ClaveWifi12345'
const CLAVE_ACS = 'clave-acs-tr069-1'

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

const serieUnica = () => `ZTEG${unico('s').replace(/\W/g, '').slice(-8).toUpperCase()}`

test.group('Equipos · TR-069 de SmartOLT y ACS (§10)', (group) => {
    const so = new Simulado()
    const acs = new Simulado()
    let responder: Responder
    let crearEstado: () => unknown
    let cuenta: unknown
    let instanciaId: number
    let panel: string
    /** series sin autorizar (ONT nueva en la OLT 1) y autorizadas (serie → id externo) */
    const sinAutorizar = new Set<string>()
    const autorizadas = new Map<string, string>()

    const delegar = (metodo: 'GET' | 'POST') => (p: Peticion) =>
        responder(p.ruta, p.consulta, String(p.cabeceras['x-token'] ?? ''), metodo, p.form, cuenta) ?? {
            status: 404,
            cuerpo: { status: false, error: 'Not found' },
        }

    function rutasSmartOlt() {
        so.responder('GET /api/onu/*', delegar('GET'))
            .responder('POST /api/onu/*', delegar('POST'))
            .responder('GET /api/system/get_olts', delegar('GET'))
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
                        response: sinAutorizar.has(sn) ? [onuSinConfigurar(sn, '1')] : [],
                    },
                }
            })
            .responder('POST /api/onu/authorize_onu', (p) => {
                sinAutorizar.delete(p.form.get('sn')!)
                autorizadas.set(p.form.get('sn')!, p.form.get('onu_external_id')!)
                return { status: 200, cuerpo: { status: true, response: 'ONU configuration saved' } }
            })
    }

    function rutasAcs(id: string, serie: string) {
        acs.responder('GET /devices/', (p) => {
            const q = p.consulta.get('query') ?? '{}'
            if (q === '{}') return { status: 200, cuerpo: [{ _id: 'cualquiera' }] }
            return { status: 200, cuerpo: [dispositivoTr098(id, serie)] }
        }).responder('POST /devices/*', (p) => ({ status: 200, cuerpo: { ...p.json, _id: 'tarea1' } }))
    }

    const red = (servicioId: number, tipo: 'smartolt' | 'genieacs') =>
        db.from('audit.red').where({ tipo, servicio_id: servicioId }).orderBy('id')

    group.setup(async () => {
        process.env.EQUIPOS_PERMITIR_HTTP = 'true'
        process.env.EQUIPOS_SIN_COLA = 'true'
        fijarEsperaReintentos(0)
        const ruta = new URL('../../../../infra/smartolt-simulado/servidor.mjs', import.meta.url).href
        const modulo = (await import(ruta)) as { responder: Responder; crearEstado: () => unknown }
        responder = modulo.responder
        crearEstado = modulo.crearEstado
        await so.iniciar()
        await acs.iniciar()
        const admin = await usuarioConRoles(['admin'])
        panel = admin.token
        return async () => {
            await so.detener()
            await acs.detener()
            delete process.env.EQUIPOS_PERMITIR_HTTP
            delete process.env.EQUIPOS_SIN_COLA
            delete process.env.SMARTOLT_PRESUPUESTO_HORA
        }
    })
    group.each.setup(async () => {
        await limpiarLimitesEquipo()
        so.limpiar()
        acs.limpiar()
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
        await db.from('integraciones.smartolt_instancias').where('id', instanciaId).update({ tr069: true })
        // presupuesto y freno de la cuenta en Redis: limpios en cada prueba
        await limpiarPresupuestos()
    })
    group.each.teardown(async () => {
        await db.from('integraciones.equipos_servicio').delete()
        await limpiarEquipos()
        delete process.env.SMARTOLT_PRESUPUESTO_HORA
    })

    test('capacidades: SmartOLT con TR-069 y sin ACS → wifi y estado_equipo; sin la marca, wifi no', async ({
        assert,
    }) => {
        let c = await capacidadesIris(db.connection(), { empresas: [1], contratoIris: '0.14.3' })
        let marcas = c.equipos.find((e) => e.empresa_id === 1)!
        assert.isTrue(marcas.wifi)
        assert.isTrue(marcas.estado_equipo)
        // la forma de `aprovisionamiento` (contrato de Iris) no cambia
        assert.deepInclude(c.aprovisionamiento, { empresa_id: 1, ftth: true, wireless: true, tr069: false })

        await db.from('integraciones.smartolt_instancias').where('id', instanciaId).update({ tr069: false })
        c = await capacidadesIris(db.connection(), { empresas: [1], contratoIris: '0.14.3' })
        marcas = c.equipos.find((e) => e.empresa_id === 1)!
        assert.isFalse(marcas.wifi)
        assert.isTrue(marcas.estado_equipo)
    })

    test('PM: una empresa con los dos → la ONT con Wi-Fi va por SmartOLT TR-069 y el router inalámbrico por el ACS', async ({
        client,
        assert,
    }) => {
        await configurarEquipos({ acs: { url: acs.url, usuario: 'argos', clave: CLAVE_ACS } })
        const serieRouter = `RT${unico('s').replace(/\W/g, '').slice(-10).toUpperCase()}`
        rutasAcs(`00259E-F670L-${serieRouter}`, serieRouter)
        const iris = await tokenIris()
        const pedir = (servicioId: number, cuerpo: Record<string, unknown>) =>
            client
                .post(`/api/v1/servicios/${servicioId}/aprovisionar`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar:3:${unico('i')}`)
                .json({ origen_tipo: 'iris_orden', origen_id: String(servicioId), ...cuerpo })

        // FTTH: ONT con Wi-Fi → SmartOLT autoriza y pone el Wi-Fi por su TR-069 (sin tocar GenieACS)
        const ftth = await servicio('pendiente_instalacion')
        const serie = serieUnica()
        sinAutorizar.add(serie)
        const r1 = await estado(
            pedir(ftth.servicioId, {
                equipo: { tipo: 'ont', serie },
                wifi: { ssid: 'Casa Perez', clave: CLAVE_WIFI },
            }),
            202,
        )
        assert.equal(await procesarAprovisionamiento(r1.body().aprovisionamiento_id), 'listo')
        const redFtth = await red(ftth.servicioId, 'smartolt')
        const rutasFtth = redFtth.map((f) => f.comando.ruta as string)
        assert.isTrue(rutasFtth.some((rr) => rr.startsWith('/api/onu/set_wifi_settings/')))
        assert.lengthOf(await red(ftth.servicioId, 'genieacs'), 0)
        // la clave Wi-Fi nunca en audit.red
        const setWifi = redFtth.filter((f) =>
            String(f.comando.ruta).startsWith('/api/onu/set_wifi_settings/'),
        )
        assert.lengthOf(setWifi, 2, '2.4 GHz y 5 GHz')
        for (const f of setWifi) {
            assert.equal(f.comando.cuerpo.password, '***')
            assert.notInclude(JSON.stringify(f), CLAVE_WIFI)
        }

        // inalámbrico: router TR-069 con Wi-Fi → el ACS de la empresa (sin tocar SmartOLT)
        const wireless = await servicio('pendiente_instalacion')
        const r2 = await estado(
            pedir(wireless.servicioId, {
                equipo: { tipo: 'router_tr069', mac: 'AA:BB:CC:00:22:33', serie: serieRouter },
                wifi: { ssid: 'Casa Lopez', clave: CLAVE_WIFI },
            }),
            202,
        )
        assert.equal(await procesarAprovisionamiento(r2.body().aprovisionamiento_id), 'listo')
        assert.lengthOf(await red(wireless.servicioId, 'smartolt'), 0)
        const redWireless = await red(wireless.servicioId, 'genieacs')
        assert.isAbove(redWireless.length, 0)

        // la ficha de cada servicio dice su fuente
        const g1 = await gestionEquipoServicio(ftth.servicioId)
        assert.equal(g1.fuente, 'smartolt_tr069')
        assert.isTrue(g1.tr069.smartolt)
        const g2 = await gestionEquipoServicio(wireless.servicioId)
        assert.equal(g2.fuente, 'acs')
        const g1Http = await estado(
            client
                .get(`/api/v1/servicios/${ftth.servicioId}/equipo/gestion`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.equal(g1Http.body().fuente, 'smartolt_tr069')
    })

    test('fuente por ONU: sin TR-069 de SmartOLT cae al ACS si lo conoce; si no, smartolt_omci', async ({
        client,
        assert,
    }) => {
        await configurarEquipos({ acs: { url: acs.url, usuario: 'argos', clave: CLAVE_ACS } })
        const conAcs = await servicio()
        await equipo(conAcs.servicioId, {
            externo: `argossintr069a${conAcs.servicioId}`,
            instanciaId,
            acs: 'OUI-X-1',
        })
        const sinAcs = await servicio()
        await equipo(sinAcs.servicioId, { externo: `argossintr069b${sinAcs.servicioId}`, instanciaId })

        const d1 = await estado(
            client
                .get(`/api/v1/servicios/${conAcs.servicioId}/equipo/tr069`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.equal(d1.body().fuente, 'acs')
        assert.isNull(d1.body().wifi)
        assert.equal(d1.body().onu.tr069, 'apagado')
        assert.include(
            d1.body().problemas.map((p: { codigo: string }) => p.codigo),
            'tr069_apagado',
        )
        const gAcs = await gestionEquipoServicio(conAcs.servicioId)
        assert.equal(gAcs.fuente, 'acs')

        const d2 = await estado(
            client
                .get(`/api/v1/servicios/${sinAcs.servicioId}/equipo/tr069`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.equal(d2.body().fuente, 'smartolt_omci')
        const g = await gestionEquipoServicio(sinAcs.servicioId)
        assert.equal(g.fuente, 'smartolt_omci')
        assert.equal(g.tr069.estado_onu, 'apagado')
        assert.isNotNull(g.tr069.leido_en)
    })

    test('diagnóstico: Wi-Fi por bandas sin clave, problemas de la ONU y lecturas en audit.red', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        const d = await estado(
            client
                .get(`/api/v1/servicios/${s.servicioId}/equipo/tr069?vivo=true`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1'),
            200,
        )
        const body = d.body()
        assert.equal(body.fuente, 'smartolt_tr069')
        assert.equal(body.wifi.lectura, 'live')
        assert.deepEqual(
            body.wifi.redes.map((r: { banda: string; ssid: string; canal: number }) => [
                r.banda,
                r.ssid,
                r.canal,
            ]),
            [
                ['2.4', 'Casa', 6],
                ['5', 'Casa_5G', 36],
            ],
        )
        assert.notProperty(body.wifi.redes[0], 'password')
        assert.deepEqual(body.problemas, [])
        assert.lengthOf(so.de('/api/onu/get_wifi_settings/'), 1)
        assert.equal(so.de('/api/onu/get_wifi_settings/')[0]!.consulta.get('live'), '1')
        const redS = await red(s.servicioId, 'smartolt')
        const rutas = redS.map((f) => String(f.comando.ruta).split('/')[3])
        // con `vivo`, además los niveles en vivo de la OLT (§10.13)
        assert.sameMembers(rutas, [
            'get_onu_details',
            'get_wifi_settings',
            'get_onu_status_history',
            'get_onu_full_status_info',
        ])

        // ONU fuera de línea, con señal crítica y caídas
        const mala = await servicio()
        await equipo(mala.servicioId, {
            externo: `argosofflinesenalcriticacaidas${mala.servicioId}`,
            instanciaId,
        })
        const dm = await estado(
            client
                .get(`/api/v1/servicios/${mala.servicioId}/equipo/tr069`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.includeMembers(
            dm.body().problemas.map((p: { codigo: string }) => p.codigo),
            ['onu_fuera_de_linea', 'senal_critica', 'caidas_24h'],
        )

        // el token de Iris no usa esta ruta
        const iris = await tokenIris()
        const prohibido = await estado(
            client
                .get(`/api/v1/servicios/${s.servicioId}/equipo/tr069`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:5'),
            403,
        )
        assert.equal(prohibido.body().type, 'urn:argosisp:problema:solo_panel')
    })

    test('cambiar Wi-Fi desde el panel: las dos bandas, sin la clave en auditoría, reglas y tope de SmartOLT', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        const cambiar = (cuerpo: Record<string, unknown>, id = s.servicioId) =>
            client
                .post(`/api/v1/servicios/${id}/equipo/wifi`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1')
                .json(cuerpo)

        const r = await estado(cambiar({ banda: 'ambas', ssid: 'Nueva Red', clave: CLAVE_WIFI }), 200)
        assert.equal(r.body().fuente, 'smartolt_tr069')
        assert.sameMembers(r.body().puertos, ['wifi_0/1', 'wifi_0/5'])
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'servicios.cambiar_wifi_equipo', entidad_id: s.servicioId })
            .orderBy('id', 'desc')
            .firstOrFail()
        assert.equal(accion.resultado, 'ok')
        assert.equal(accion.entrada.clave, '***')
        assert.notInclude(JSON.stringify(await red(s.servicioId, 'smartolt')), CLAVE_WIFI)
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'equipo.accion_realizada')
            .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [s.servicioId])
            .firstOrFail()
        assert.deepInclude(evento.payload, {
            accion: 'cambiar_wifi',
            fuente: 'smartolt_tr069',
            encolada: false,
        })
        assert.notInclude(JSON.stringify(evento.payload), 'Nueva Red')

        // ONU sin 5 GHz: `ambas` cambia solo la de 2.4
        const solo = await servicio()
        await equipo(solo.servicioId, { externo: `argossolo24${solo.servicioId}`, instanciaId })
        const r24 = await estado(cambiar({ banda: 'ambas', ssid: 'Solo24' }, solo.servicioId), 200)
        assert.deepEqual(r24.body().puertos, ['wifi_0/1'])

        // reglas de SmartOLT: SSID con tildes
        const tilde = await estado(cambiar({ banda: '2.4', ssid: 'Ñandú' }), 422)
        assert.equal(tilde.body().type, 'urn:argosisp:problema:wifi_invalido')

        // ONU con TR-069 pero sin sesión en el ACS de SmartOLT
        const sc = await servicio()
        await equipo(sc.servicioId, { externo: `argossinconexion${sc.servicioId}`, instanciaId })
        const fuera = await estado(cambiar({ banda: '2.4', ssid: 'X1' }, sc.servicioId), 409)
        assert.equal(fuera.body().type, 'urn:argosisp:problema:equipo_fuera_de_linea')

        // tope de SmartOLT: 5 cambios por ONU y hora (ya van 2: 2.4 y 5)
        for (const n of [1, 2, 3]) await estado(cambiar({ banda: '2.4', ssid: `Red ${n}` }), 200)
        const tope = await estado(cambiar({ banda: '2.4', ssid: 'Red 4' }), 429)
        assert.equal(tope.body().type, 'urn:argosisp:problema:demasiados_cambios_wifi')
    })

    test('reiniciar y restaurar por SmartOLT; restaurar exige confirmar; sin ONU → equipo_sin_gestion', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        await db
            .from('integraciones.equipos_servicio')
            .where('servicio_id', s.servicioId)
            .update({ smartolt_tr069: 'activo', smartolt_tr069_leido_en: new Date() })
        const post = (ruta: string, cuerpo: object = {}, id = s.servicioId) =>
            client
                .post(`/api/v1/servicios/${id}/equipo/${ruta}`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1')
                .json(cuerpo)

        const r = await estado(post('reiniciar'), 200)
        assert.deepEqual(r.body(), {
            accion: 'reiniciar',
            encolada: false,
            mensaje: 'Device reboot command sent',
        })
        assert.lengthOf(so.de(`/api/onu/reboot/argos${s.servicioId}`), 1)

        const sin = await estado(
            post('restaurar', { confirmar: false, motivo: 'Cliente cambió la clave y no entra' }),
            422,
        )
        assert.equal(sin.body().type, 'urn:argosisp:problema:confirmacion_requerida')
        assert.lengthOf(so.de('/api/onu/restore_factory_defaults/'), 0)
        await estado(
            post('restaurar', { confirmar: true, motivo: 'Cliente cambió la clave y no entra' }),
            200,
        )
        assert.lengthOf(so.de('/api/onu/restore_factory_defaults/'), 1)
        const fila = await db
            .from('integraciones.equipos_servicio')
            .where('servicio_id', s.servicioId)
            .firstOrFail()
        assert.isNull(fila.smartolt_tr069)
        const acciones = await db
            .from('audit.acciones')
            .where('entidad_id', s.servicioId)
            .whereIn('accion', ['servicios.reiniciar_equipo', 'servicios.restaurar_equipo'])
            .select('accion', 'resultado')
        assert.includeDeepMembers(acciones, [
            { accion: 'servicios.reiniciar_equipo', resultado: 'ok' },
            { accion: 'servicios.restaurar_equipo', resultado: 'ok' },
        ])

        // un router del ACS no se reinicia por aquí
        await configurarEquipos({ acs: { url: acs.url, usuario: 'argos', clave: CLAVE_ACS } })
        const w = await servicio()
        await equipo(w.servicioId, { tipo: 'router_tr069', acs: 'OUI-R-1' })
        const r409 = await estado(post('reiniciar', {}, w.servicioId), 409)
        assert.equal(r409.body().type, 'urn:argosisp:problema:equipo_sin_gestion')

        // un técnico sin `servicios.restaurar_equipo` no restaura (soporte no lo tiene)
        const usuarioSoporte = await usuarioConRoles(['soporte'])
        const soporte = usuarioSoporte.token
        await estado(
            client
                .post(`/api/v1/servicios/${s.servicioId}/equipo/restaurar`)
                .bearerToken(soporte)
                .header('X-Empresa-Id', '1')
                .json({ confirmar: true, motivo: 'Prueba de permiso' }),
            403,
        )
    })

    test('equipos conectados: en vivo por TR-069, una lectura por servicio cada 60 s', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        const leer = () =>
            client
                .get(`/api/v1/servicios/${s.servicioId}/equipo/hosts`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1')
        const r = await estado(leer(), 200)
        assert.deepEqual(
            r
                .body()
                .data.map((h: { nombre: string; senal_wifi_dbm: number | null }) => [
                    h.nombre,
                    h.senal_wifi_dbm,
                ]),
            [
                ['laptop', -61],
                ['tv', null],
            ],
        )
        const otra = await estado(leer(), 429)
        assert.equal(otra.body().type, 'urn:argosisp:problema:lectura_reciente')
        assert.lengthOf(so.de('/api/onu/get_onu_router_hosts/'), 1)
    })

    test('Iris A35: cambio de Wi-Fi con solo SmartOLT TR-069 → aplicado por SmartOLT', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        const iris = await tokenIris()
        const r = await estado(
            client
                .post(`/api/v1/servicios/${s.servicioId}/wifi`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:wifi:orden:7:${unico('u')}`)
                .json({
                    ssid: 'Red Iris',
                    clave: CLAVE_WIFI,
                    origen_tipo: 'iris_orden',
                    origen_id: '7',
                    verificacion: {
                        metodo: 'presencial',
                        verificado_en: new Date().toISOString(),
                        cliente_id: s.clienteId,
                    },
                }),
            202,
        )
        assert.equal(await procesarWifi(r.body().solicitud_id), 'aplicado')
        assert.lengthOf(so.de('/api/onu/set_wifi_settings/'), 2)
        assert.lengthOf(acs.peticiones, 0)
        const resuelto = await db
            .from('audit.outbox')
            .where('evento', 'equipo.wifi_resuelto')
            .whereRaw(`(payload->>'solicitud_id')::bigint = ?`, [r.body().solicitud_id])
            .firstOrFail()
        assert.equal(resuelto.payload.estado, 'aplicado')

        // sin ACS, SSID que SmartOLT no acepta → 422 en el acto
        const malo = await estado(
            client
                .post(`/api/v1/servicios/${s.servicioId}/wifi`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:wifi:orden:8:${unico('u')}`)
                .json({
                    ssid: 'Casa & Jardín',
                    origen_tipo: 'iris_orden',
                    origen_id: '8',
                    verificacion: {
                        metodo: 'presencial',
                        verificado_en: new Date().toISOString(),
                        cliente_id: s.clienteId,
                    },
                }),
            422,
        )
        assert.equal(malo.body().type, 'urn:argosisp:problema:wifi_invalido')
    })

    test('presupuesto por cuenta: pasado el tope Argos no llama; tras un 429 de SmartOLT la cuenta se frena', async ({
        client,
        assert,
    }) => {
        const s = await servicio()
        await equipo(s.servicioId, { externo: `argos${s.servicioId}`, instanciaId })
        process.env.SMARTOLT_PRESUPUESTO_HORA = '3'
        const leer = () =>
            client
                .get(`/api/v1/servicios/${s.servicioId}/equipo/tr069`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1')
        await estado(leer(), 200) // 3 llamadas: detalles, Wi-Fi e historial
        const antes = so.peticiones.length
        const r = await estado(leer(), 429)
        assert.equal(r.body().type, 'urn:argosisp:problema:smartolt_limite')
        assert.equal(so.peticiones.length, antes, 'no llamó a SmartOLT')

        // SmartOLT responde 429 (límite de la cuenta): Argos no vuelve a llamar hasta `retry_after`
        delete process.env.SMARTOLT_PRESUPUESTO_HORA
        await limpiarPresupuestos()
        so.responder('GET /api/onu/get_onu_details/*', () => ({
            status: 429,
            cuerpo: {
                status: false,
                response_code: 'rate_limit_exceeded',
                response: 'Too many',
                retry_after: 120,
            },
        }))
        await estado(leer(), 429)
        const tras429 = so.peticiones.length
        const frenado = await estado(leer(), 429)
        assert.equal(frenado.body().type, 'urn:argosisp:problema:smartolt_limite')
        assert.equal(so.peticiones.length, tras429, 'frenado: no llamó')
    })

    test('instancia: `tr069` se edita por la API y queda en audit.cambios', async ({ client, assert }) => {
        const fila = await db.from('integraciones.smartolt_instancias').where('id', instanciaId).firstOrFail()
        const r = await estado(
            client
                .put(`/api/v1/integraciones/smartolt/instancias/${instanciaId}`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1')
                .json({ version: fila.version, tr069: false }),
            200,
        )
        assert.isFalse(r.body().tr069)
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'instancia_smartolt', entidad_id: instanciaId, campo: 'tr069' })
            .first()
        assert.isNotNull(cambio)
    })

    test('P2: wireless siempre; un CPE sin integraciones se activa con IP y guarda `antena_id`', async ({
        client,
        assert,
    }) => {
        await limpiarEquipos()
        const c = await capacidadesIris(db.connection(), { empresas: [1], contratoIris: '0.9.0' })
        assert.deepInclude(c.aprovisionamiento, { empresa_id: 1, ftth: false, wireless: true, tr069: false })

        const iris = await tokenIris()
        const s = await servicio('pendiente_instalacion')
        const r = await estado(
            client
                .post(`/api/v1/servicios/${s.servicioId}/aprovisionar`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar:4:${unico('i')}`)
                .json({
                    equipo: { tipo: 'cpe_wireless', mac: 'AA:BB:CC:00:44:55' },
                    wireless: { ap: 'AP-Norte', sector: 'S1', antena_id: 77 },
                    origen_tipo: 'iris_orden',
                    origen_id: '4',
                }),
            202,
        )
        assert.equal(await procesarAprovisionamiento(r.body().aprovisionamiento_id), 'listo')
        const fila = await db
            .from('integraciones.aprovisionamientos')
            .where('id', r.body().aprovisionamiento_id)
            .firstOrFail()
        assert.deepEqual(
            fila.pasos.map((p: { estado: string }) => p.estado),
            ['hecho', 'no_aplica', 'no_aplica', 'hecho'],
        )
        assert.equal(fila.wireless.antena_id, 77)
        assert.lengthOf(so.peticiones, 0)
        assert.lengthOf(acs.peticiones, 0)
    })

    test('P4: los perfiles de una OLT se leen de SmartOLT y se eligen por nombre (el número sigue valiendo)', async ({
        client,
        assert,
    }) => {
        const ref = await db
            .from('integraciones.smartolt_olts')
            .where({ instancia_id: instanciaId, smartolt_olt_id: '1' })
            .firstOrFail()
        const lista = await estado(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${instanciaId}/olts/${ref.id}/perfiles`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.isTrue(lista.body().habilitados)
        assert.deepEqual(
            lista
                .body()
                .data.map((p: { id: number; nombre: string; bajada: string }) => [p.id, p.nombre, p.bajada]),
            [
                [100, 'Residencial 10M', '10M'],
                [101, 'Residencial 300M', '300M'],
            ],
        )
        assert.lengthOf(
            await db
                .from('audit.red')
                .whereRaw(`comando->>'ruta' like ?`, ['/api/onu/get_authorization_presets%']),
            1,
        )

        const fila = await db.from('integraciones.smartolt_instancias').where('id', instanciaId).firstOrFail()
        const poner = (perfiles: object[], version: number) =>
            client
                .put(`/api/v1/integraciones/smartolt/instancias/${instanciaId}`)
                .bearerToken(panel)
                .header('X-Empresa-Id', '1')
                .json({ version, perfiles })
        const r = await estado(
            poner(
                [{ smartolt_olt_id: '1', plan_id: null, authorization_preset_nombre: 'residencial 300m' }],
                fila.version,
            ),
            200,
        )
        const olt = r.body().olts.find((o: { smartolt_olt_id: string }) => o.smartolt_olt_id === '1')
        assert.deepInclude(olt.perfiles[0], {
            authorization_preset_id: 101,
            authorization_preset_nombre: 'Residencial 300M',
        })
        const noExiste = await estado(
            poner([{ smartolt_olt_id: '1', authorization_preset_nombre: 'Empresarial' }], r.body().version),
            422,
        )
        assert.equal(noExiste.body().errors[0].field, 'perfiles.0.authorization_preset_nombre')
        // por número, como antes (sin llamar a SmartOLT)
        const antes = so.peticiones.length
        const porNumero = await estado(
            poner([{ smartolt_olt_id: '1', authorization_preset_id: 100 }], r.body().version),
            200,
        )
        const o2 = porNumero.body().olts.find((o: { smartolt_olt_id: string }) => o.smartolt_olt_id === '1')
        assert.deepInclude(o2.perfiles[0], {
            authorization_preset_id: 100,
            authorization_preset_nombre: null,
        })
        assert.equal(so.peticiones.length, antes)
        const sinNada = await estado(poner([{ smartolt_olt_id: '1' }], porNumero.body().version), 422)
        assert.equal(sinNada.body().errors[0].field, 'perfiles.0.authorization_preset_id')
    })
})
