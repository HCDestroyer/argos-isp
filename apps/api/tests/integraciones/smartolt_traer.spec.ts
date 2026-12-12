import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearRouterFila, crearServicioFila } from '#tests/core/fabricas'
import { fijarEsperaReintentos } from '#integraciones/equipos/http'
import { procesarTraida } from '#integraciones/equipos/cola'
import {
    clavePuerto,
    identificadorArgos,
    marcoDeOlt,
    precioSugerido,
} from '#integraciones/equipos/smartolt_configuracion'
import { Simulado, configurarEquipos, limpiarEquipos } from '#tests/integraciones/equipos_simulado'
import ProbarInstanciaSmartOlt from '#integraciones/equipos/actions/probar_instancia_smartolt'
import { contextoPrueba } from '#tests/ayudas'
import { limpiarPresupuestos } from '#integraciones/equipos/smartolt'

/**
 * «Traer configuración de SmartOLT» (v2 aprobada por el PM el 1 dic 2026, pedidos 1 a 12) contra
 * Postgres real y SmartOLT simulado (respuestas de `openapi.json` «SmartOLT API 1.0»).
 */

const TOKEN = 'token-smartolt-traer-123'

interface Cuenta {
    olts: Array<{ id: string; name: string; hw: string; vencida?: boolean }>
    zonas: Array<{ id: string; name: string }>
    perfiles: Array<{
        id: number
        name: string
        speed: number
        direction: 'download' | 'upload'
        type: string
    }>
    puertos: Record<string, Array<{ board: string; port: string; onus: number }>>
    vlans: Record<string, Array<{ id: string; vlan: number; scope: string; description?: string | null }>>
    presets: Record<string, Array<{ id: number; bajada: string; subida: string }>>
    /** 429 o 403 en `get_olts` */
    falla?: { status: number; cuerpo: unknown } | null
}

function montar(sim: Simulado, c: Cuenta) {
    sim.limpiar()
    const ok = (cuerpo: unknown) => ({ status: 200, cuerpo })
    sim.responder('GET /api/system/get_olts', () =>
        c.falla
            ? c.falla
            : ok({
                  status: true,
                  response: c.olts.map((o) => ({
                      id: o.id,
                      name: o.name,
                      olt_hardware_version: o.hw,
                      ip: '10.9.9.1',
                      subscription_expired: Boolean(o.vencida),
                  })),
              }),
    )
        .responder('GET /api/system/get_zones', () => ok({ status: true, response: c.zonas }))
        .responder('GET /api/system/get_speed_profiles', () =>
            ok({ status: true, response: c.perfiles.map((p) => ({ ...p, speed: String(p.speed) })) }),
        )
        .responder('GET /api/system/get_olt_pon_ports_details/*', (p) => {
            const olt = p.ruta.split('/').at(-1)!
            return ok({
                status: true,
                response: (c.puertos[olt] ?? []).map((x) => ({
                    board: x.board,
                    pon_port: x.port,
                    pon_type: 'GPON',
                    admin_status: 'Enabled',
                    description: '',
                    onus_count: x.onus,
                })),
            })
        })
        .responder('GET /api/olt/get_vlans/*', (p) => {
            const olt = p.ruta.split('/').at(-1)!
            return ok({
                status: true,
                response: (c.vlans[olt] ?? []).map((v) => ({
                    id: v.id,
                    vlan: String(v.vlan),
                    description: v.description ?? null,
                    olt_id: olt,
                    scope: v.scope,
                })),
            })
        })
        .responder('GET /api/onu/get_authorization_presets', (p) => {
            const olt = p.consulta.get('olt_id')!
            return ok({
                status: true,
                response_code: 'success',
                response: {
                    authorization_presets: (c.presets[olt] ?? []).map((x) => ({
                        id: x.id,
                        name: `Preset ${x.id}`,
                        is_default: false,
                        olt_id: Number(olt),
                        criteria: { pon_type: 'gpon' },
                        applies: {
                            vlan: 101,
                            zone_name: null,
                            download_speed_name: x.bajada,
                            upload_speed_name: x.subida,
                        },
                    })),
                },
            })
        })
}

/**
 * Número de VLAN (3000–3998) que ninguna VLAN de Argos usa. La base no se vacía entre pruebas y otros
 * archivos dejan VLAN al azar (`equipos_smartolt_instancias` usa 100–3999): si la «nueva» de SmartOLT
 * coincidía con una, la lectura la recomendaba ligar en vez de crear y la prueba 8 fallaba según el
 * orden de los archivos.
 */
async function vlanLibre(): Promise<number> {
    const filas = await db.from('network.vlans').whereBetween('vlan_id', [3000, 3998]).select('vlan_id')
    const usadas = new Set(filas.map((v) => Number(v.vlan_id)))
    const libres = Array.from({ length: 999 }, (_, i) => 3000 + i).filter((n) => !usadas.has(n))
    if (libres.length === 0) throw new Error('no queda una VLAN libre entre 3000 y 3998')
    return libres[Math.floor(Math.random() * libres.length)]!
}

/** Una cuenta con 2 OLT: «Norte» ya en Argos (con su puerto 0/1/1) y «Sur» nueva y vencida. */
async function escenario(sim: Simulado) {
    const norte = unico('Norte')
    const sur = unico('Sur')
    const centro = unico('Centro')
    const zonaNueva = unico('ZonaNueva')
    const bajada = 100_000 + Math.floor(Math.random() * 400_000)
    const subida = 10_000 + Math.floor(Math.random() * 40_000)
    const cuenta: Cuenta = {
        olts: [
            { id: '1', name: norte, hw: 'Huawei-MA5800' },
            { id: '2', name: sur, hw: 'ZTE-C320', vencida: true },
        ],
        zonas: [
            { id: '11', name: centro },
            { id: '12', name: zonaNueva },
        ],
        perfiles: [
            { id: 1, name: 'B1', speed: bajada, direction: 'download', type: 'internet' },
            { id: 2, name: 'S1', speed: subida, direction: 'upload', type: 'internet' },
            {
                id: 3,
                name: 'B2',
                speed: 9_000_000 + Math.floor(Math.random() * 1000),
                direction: 'download',
                type: 'internet',
            },
            {
                id: 4,
                name: 'S2',
                speed: 4_000_000 + Math.floor(Math.random() * 1000),
                direction: 'upload',
                type: 'internet',
            },
            { id: 5, name: 'TV', speed: 10240, direction: 'download', type: 'iptv' },
        ],
        puertos: {
            '1': [
                { board: '1', port: '1', onus: 10 },
                { board: '1', port: '2', onus: 5 },
            ],
            '2': [{ board: '0', port: '1', onus: 3 }],
        },
        vlans: {
            '1': [
                { id: '1830', vlan: await vlanLibre(), scope: 'internet' },
                { id: '1832', vlan: 900, scope: 'iptv', description: 'IPTV' },
            ],
            '2': [],
        },
        presets: {
            '1': [
                { id: 31, bajada: 'B1', subida: 'S1' },
                { id: 32, bajada: 'B2', subida: 'S2' },
            ],
            '2': [{ id: 41, bajada: 'B1', subida: 'S1' }],
        },
    }
    montar(sim, cuenta)
    // los planes nuevos de otras pruebas no deben emparejarse con el par «sin pareja» de esta
    await db.from('network.planes').whereLike('nombre', 'Fibra nueva%').update({ activo: false })
    const { instanciaId } = await configurarEquipos({ smartolt: { url: sim.url, token: TOKEN } })
    const [olt] = await db
        .table('network.olts')
        .insert({ nombre: norte, marca: 'Huawei', modelo: 'MA5800' })
        .returning('id')
    const [puerto] = await db
        .table('network.olt_puertos_pon')
        .insert({ olt_id: olt.id, identificador: '0/1/1' })
        .returning('id')
    const [zona] = await db.table('core.zonas').insert({ nombre: centro }).returning('id')
    const [plan] = await db
        .table('network.planes')
        .insert({
            nombre: unico('Fibra'),
            precio: '300.00',
            bajada_kbps: bajada,
            subida_kbps: subida,
            bajada_limitada_kbps: 1024,
            subida_limitada_kbps: 512,
        })
        .returning('id')
    const routerId = await crearRouterFila()
    return {
        cuenta,
        instanciaId: instanciaId!,
        oltNorte: Number(olt.id),
        puertoNorte: Number(puerto.id),
        zonaCentro: Number(zona.id),
        planId: Number(plan.id),
        routerId,
        nombres: { norte, sur, centro, zonaNueva },
    }
}

async function campo(consulta: PromiseLike<any>, nombre: string) {
    const fila = await consulta
    return fila[nombre]
}

async function cuerpoDe(peticion: PromiseLike<any>, status: number) {
    const r = await estado(peticion, status)
    return r.body()
}

const leer = async (client: any, token: string, instanciaId: number, status = 200) =>
    await cuerpoDe(
        client
            .get(`/api/v1/integraciones/smartolt/instancias/${instanciaId}/configuracion`)
            .bearerToken(token)
            .header('X-Empresa-Id', '1'),
        status,
    )

/** Lo recomendado más una VLAN nueva con router e interfaz y el plan nuevo con precio. */
function eleccionesRecomendadas(lectura: any, extra: { routerId?: number; precio?: string } = {}) {
    const elementos: any[] = []
    for (const grupo of ['olts', 'puertos_pon', 'zonas', 'vlans', 'planes'] as const) {
        for (const e of lectura[grupo]) {
            const tipo =
                grupo === 'olts'
                    ? 'olt'
                    : grupo === 'puertos_pon'
                      ? 'puerto_pon'
                      : grupo === 'zonas'
                        ? 'zona'
                        : grupo === 'vlans'
                          ? 'vlan'
                          : 'plan'
            if (e.recomendado.accion === 'ligar' || e.recomendado.accion === 'crear') {
                elementos.push({
                    tipo: tipo === 'plan' ? 'plan_perfil' : tipo,
                    smartolt_id: e.smartolt_id,
                    accion: e.recomendado.accion,
                    destino_id: e.recomendado.destino_id,
                })
            } else if (tipo === 'vlan' && e.recomendado.requiere_dato === 'router' && extra.routerId) {
                elementos.push({
                    tipo: 'vlan',
                    smartolt_id: e.smartolt_id,
                    accion: 'crear',
                    router_id: extra.routerId,
                    interfaz_padre: 'sfp1',
                    puerto_smartolt_id: '1:1/1',
                })
            } else if (tipo === 'plan' && e.recomendado.requiere_dato === 'precio' && extra.precio) {
                elementos.push({
                    tipo: 'plan_nuevo',
                    smartolt_id: e.smartolt_id,
                    accion: 'crear',
                    plan: { nombre: unico('Fibra nueva'), precio: extra.precio },
                })
            }
        }
    }
    return elementos
}

async function traer(client: any, token: string, instanciaId: number, cuerpo: object, status = 202) {
    return await cuerpoDe(
        client
            .post(`/api/v1/integraciones/smartolt/instancias/${instanciaId}/traer`)
            .bearerToken(token)
            .header('X-Empresa-Id', '1')
            .header('Idempotency-Key', unico('traer'))
            .json(cuerpo),
        status,
    )
}

const verTraida = async (client: any, token: string, id: number) =>
    await cuerpoDe(
        client
            .get(`/api/v1/integraciones/smartolt/traidas/${id}`)
            .bearerToken(token)
            .header('X-Empresa-Id', '1'),
        200,
    )

test.group('SmartOLT · traer configuración', (group) => {
    const sim = new Simulado()
    let admin = ''
    let adminUsuario: { id: number; nombre: string } = { id: 0, nombre: '' }
    group.setup(async () => {
        process.env.EQUIPOS_PERMITIR_HTTP = 'true'
        process.env.EQUIPOS_SIN_COLA = 'true'
        fijarEsperaReintentos(0)
        await sim.iniciar()
        const datosAdmin = await usuarioConRoles(['admin'])
        admin = datosAdmin.token
        adminUsuario = { id: Number(datosAdmin.usuario.id), nombre: datosAdmin.usuario.nombre }
        return async () => {
            await sim.detener()
            delete process.env.EQUIPOS_PERMITIR_HTTP
            delete process.env.EQUIPOS_SIN_COLA
        }
    })
    group.each.setup(async () => {
        await limpiarEquipos()
    })
    group.each.teardown(async () => {
        await limpiarEquipos()
    })

    test('reglas puras: marco del puerto, comparación sin marco 0 y precio sugerido', ({ assert }) => {
        assert.equal(marcoDeOlt(['0/1/1', '0/1/2', '1/3']), '0')
        assert.isNull(marcoDeOlt(['1/1', '1/2']))
        assert.equal(identificadorArgos('1', '3', '0'), '0/1/3')
        assert.equal(identificadorArgos('1', '3', null), '1/3')
        assert.equal(clavePuerto('0/1/3', null), '1/3')
        assert.equal(clavePuerto('2/1/3', '2'), '1/3')
        assert.equal(clavePuerto('2/1/3', null), '2/1/3')
        const planes = [
            { id: 1, nombre: 'Fibra 100', precio: '300.00', bajada_kbps: 102_400, subida_kbps: 20_480 },
            { id: 2, nombre: 'Empresarial 200', precio: '650.00', bajada_kbps: 204_800, subida_kbps: 40_960 },
        ]
        const s = precioSugerido(153_600, planes)!
        assert.equal(s.monto, '475.00')
        assert.deepEqual(
            s.desde_planes.map((p) => p.nombre),
            ['Fibra 100', 'Empresarial 200'],
        )
        assert.equal(precioSugerido(51_200, [planes[0]!])!.monto, '150.00')
        assert.isNull(precioSugerido(51_200, []))
    })

    test('1 y 7: la lectura compara, recomienda y resume sin escribir nada en Argos', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const olts = await db.from('network.olts').count('* as n').first()
        const l = await leer(client, admin, e.instanciaId)

        assert.equal(l.llamadas, 3 + 3 * 2)
        assert.isString(l.huella)
        assert.isFalse(l.token_restringido)
        const norte = l.olts.find((o: any) => o.smartolt_id === '1')
        assert.equal(norte.argos.estado, 'coincide')
        assert.isFalse(norte.argos.ligado)
        assert.deepInclude(norte.recomendado, { accion: 'ligar', destino_id: e.oltNorte })
        const sur = l.olts.find((o: any) => o.smartolt_id === '2')
        assert.equal(sur.argos.estado, 'solo_smartolt')
        assert.equal(sur.recomendado.accion, 'crear')
        assert.isTrue(sur.smartolt.subscription_expired)
        assert.equal(sur.smartolt.onus, 3)

        // regla del marco: 1/1 de SmartOLT es el 0/1/1 de Argos; 1/2 se crea como 0/1/2
        const p11 = l.puertos_pon.find((p: any) => p.smartolt_id === '1:1/1')
        assert.deepInclude(p11.recomendado, { accion: 'ligar', destino_id: e.puertoNorte })
        const p12 = l.puertos_pon.find((p: any) => p.smartolt_id === '1:1/2')
        assert.equal(p12.recomendado.accion, 'crear')
        assert.equal(p12.smartolt.identificador_argos, '0/1/2')
        assert.equal(
            l.puertos_pon.find((p: any) => p.smartolt_id === '2:0/1').smartolt.identificador_argos,
            '0/1',
        )

        // VLAN: la de internet pide router (no se inventa); la de IPTV no aplica
        const internet = l.vlans.find((v: any) => v.smartolt_id === '1:1830')
        assert.deepInclude(internet.recomendado, { accion: 'omitir', requiere_dato: 'router' })
        const iptv = l.vlans.find((v: any) => v.smartolt_id === '1:1832')
        assert.equal(iptv.argos.estado, 'no_aplica')

        // zonas
        assert.deepInclude(l.zonas.find((z: any) => z.smartolt_id === '11').recomendado, {
            accion: 'ligar',
            destino_id: e.zonaCentro,
        })
        assert.equal(l.zonas.find((z: any) => z.smartolt_id === '12').recomendado.accion, 'crear')

        // planes: el par B1·S1 es exacto con el plan; B2·S2 sin pareja, con precio sugerido y la limitada 1 Mbps / 512 kbps
        const par1 = l.planes.find((p: any) => p.smartolt_id === '1:2')
        assert.equal(par1.plan.confianza, 'exacto')
        assert.deepInclude(par1.recomendado, { accion: 'ligar', destino_id: e.planId })
        assert.lengthOf(par1.smartolt.presets, 2)
        assert.equal(par1.smartolt.olts_con_preset, 2)
        const par2 = l.planes.find((p: any) => p.smartolt_id === '3:4')
        assert.equal(par2.plan.confianza, 'sin_pareja')
        assert.deepInclude(par2.recomendado, { accion: 'omitir', requiere_dato: 'precio' })
        assert.match(par2.plan.precio_sugerido.monto, /^\d+\.\d{2}$/)
        assert.deepInclude(par2.plan.plan_sugerido, { bajada_limitada_kbps: 1024, subida_limitada_kbps: 512 })

        assert.deepInclude(l.categorias.olt, { total: 2, ya: 1, nuevas: 1 })
        assert.equal(l.categorias.olt.frase, '1 nueva, 1 ya en Argos')
        assert.equal(l.categorias.vlan.no_aplica, 1)
        assert.equal(l.onus.total, 18)
        assert.isNull(l.borrador)

        // solo lectura: nada nuevo en Argos; cada llamada en audit.red
        const despues = await db.from('network.olts').count('* as n').first()
        assert.equal(Number(despues.n), Number(olts.n))
        const red = await db
            .from('audit.red')
            .where('tipo', 'smartolt')
            .whereRaw(`comando->>'ruta' LIKE '/api/system/get_zones%'`)
            .count('* as n')
            .first()
        assert.isAbove(Number(red.n), 0)
    })

    test('1: 429 y 403 de SmartOLT son errores sin datos a medias', async ({ client, assert }) => {
        const e = await escenario(sim)
        e.cuenta.falla = {
            status: 429,
            cuerpo: {
                status: false,
                response_code: 'rate_limit_exceeded',
                response: 'Too many',
                retry_after: 120,
            },
        }
        const r = await estado(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/configuracion`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            429,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:smartolt_limite')
        assert.equal(r.body().retry_after, 120)
        assert.equal(r.header('retry-after'), '120')
        // tras el 429 la cuenta queda frenada (contrato equipos-olt-acs §10.7): se suelta a mano para probar el 403
        await limpiarPresupuestos()
        e.cuenta.falla = { status: 403, cuerpo: { status: false, error: 'Invalid API Key.' } }
        const p = await leer(client, admin, e.instanciaId, 403)
        assert.equal(p.type, 'urn:argosisp:problema:smartolt_acceso_negado')
        const n = await db
            .from('integraciones.smartolt_lecturas')
            .where('instancia_id', e.instanciaId)
            .count('* as n')
            .first()
        assert.equal(Number(n.n), 0)
    })

    test('8: simular dice qué se crea, liga y omite y cómo queda cada OLT, sin guardar nada', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const l = await leer(client, admin, e.instanciaId)
        const elementos = eleccionesRecomendadas(l, { routerId: e.routerId })
        const r = await estado(
            client
                .post(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/traer/simular`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json({ lectura_id: l.lectura_id, huella: l.huella, elementos }),
            200,
        )
        const s = r.body()
        assert.lengthOf(s.fallaria, 0, JSON.stringify(s.fallaria))
        assert.includeMembers(
            s.se_crea.map((x: any) => `${x.tipo}:${x.smartolt_id}`),
            ['olt:2', 'puerto_pon:1:1/2', 'zona:12', 'vlan:1:1830'],
        )
        assert.includeMembers(
            s.se_liga.map((x: any) => `${x.tipo}:${x.smartolt_id}`),
            ['olt:1', 'puerto_pon:1:1/1', 'zona:11', 'plan_perfil:1:2'],
        )
        assert.lengthOf(s.fallaria, 0)
        assert.deepInclude(
            s.falta_decidir.map((f: any) => [f.smartolt_id, f.requiere_dato]),
            ['3:4', 'precio'],
        )
        assert.deepInclude(s.escribe_en_router[0], { router_id: e.routerId, interfaz_padre: 'sfp1' })
        const sur = s.por_olt.find((o: any) => o.smartolt_olt_id === '2')
        assert.isNull(sur.hoy.olt)
        assert.equal(sur.al_terminar.puertos_nuevos, 1)
        assert.equal(sur.onus_esperan, 3)
        const norte = s.por_olt.find((o: any) => o.smartolt_olt_id === '1')
        assert.deepInclude(norte.al_terminar, { puertos: 2, puertos_nuevos: 1, vlans_nuevas: 1 })
        assert.equal(s.boton, `Traer ${s.total_cambios} cambios`)

        // nada quedó: ni la OLT Sur, ni la traída, ni su auditoría
        assert.isNull(await db.from('network.olts').where('nombre', e.nombres.sur).first())
        assert.isNull(
            await db.from('integraciones.smartolt_traidas').where('instancia_id', e.instanciaId).first(),
        )
    })

    test('2, 3, 4: traer crea y liga por las acciones, con ids externos, perfiles y eventos; repetir no duplica', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const l = await leer(client, admin, e.instanciaId)
        const cuerpo = {
            lectura_id: l.lectura_id,
            huella: l.huella,
            elementos: eleccionesRecomendadas(l, { routerId: e.routerId, precio: '450.00' }),
        }
        const clave = unico('traer')
        const pedir = () =>
            client
                .post(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/traer`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .header('Idempotency-Key', clave)
                .json(cuerpo)
        const aceptada = await cuerpoDe(pedir(), 202)
        assert.equal(aceptada.estado, 'en_proceso')
        // la misma clave devuelve lo mismo
        const repetida = await cuerpoDe(pedir(), 202)
        assert.equal(repetida.traida_id, aceptada.traida_id)

        assert.equal(await procesarTraida(aceptada.traida_id), 'terminada')
        const t = await verTraida(client, admin, aceptada.traida_id)
        assert.equal(t.estado, 'terminada')
        assert.lengthOf(t.fallido, 0)
        assert.equal(t.totales.hecho, cuerpo.elementos.length)

        const sur = await db.from('network.olts').where('nombre', e.nombres.sur).firstOrFail()
        assert.deepInclude(sur, { marca: 'ZTE', modelo: 'C320' })
        assert.equal(Number(sur.empresa_id), 1)
        const refs = await db
            .from('integraciones.smartolt_olts')
            .where('instancia_id', e.instanciaId)
            .orderBy('smartolt_olt_id')
        assert.deepEqual(
            refs.map((r: any) => Number(r.olt_id)),
            [e.oltNorte, Number(sur.id)],
        )
        const puertos = await db
            .from('network.olt_puertos_pon')
            .where('olt_id', e.oltNorte)
            .orderBy('identificador')
        assert.deepEqual(
            puertos.map((p: any) => p.identificador),
            ['0/1/1', '0/1/2'],
        )
        const vlan = await db.from('network.vlans').where('router_id', e.routerId).firstOrFail()
        assert.deepInclude(vlan, {
            estado: 'administrado',
            interfaz_padre: 'sfp1',
            puerto_pon_id: e.puertoNorte,
        })
        const externos = await db.from('core.ids_externos').where('sistema', `smartolt:${e.instanciaId}`)
        assert.includeMembers(
            externos.map((x: any) => `${x.entidad_tipo}:${x.externo_id}`),
            [
                'olt:1',
                'olt:2',
                'puerto_pon:1:1/1',
                'puerto_pon:1:1/2',
                'puerto_pon:2:0/1',
                'zona:11',
                'zona:12',
                'vlan:1:1830',
                'plan:3:4',
            ],
        )
        // pedido 4: perfiles de bajada y subida por plan e instancia, y el preset de cada OLT
        const pp = await db
            .from('integraciones.smartolt_planes_perfiles')
            .where({ instancia_id: e.instanciaId, plan_id: e.planId })
            .firstOrFail()
        assert.deepInclude(pp, { perfil_bajada_id: '1', perfil_subida_id: '2', perfil_bajada_nombre: 'B1' })
        const presets = await db
            .from('integraciones.equipos_perfiles as p')
            .join('integraciones.smartolt_olts as o', 'o.id', 'p.smartolt_olt_ref_id')
            .where('p.plan_id', e.planId)
            .orderBy('o.smartolt_olt_id')
            .select('o.smartolt_olt_id', 'p.authorization_preset_id')
        assert.deepEqual(
            presets.map((p: any) => [p.smartolt_olt_id, p.authorization_preset_id]),
            [
                ['1', 31],
                ['2', 41],
            ],
        )
        const nuevo = await db
            .from('network.planes')
            .where('id', externos.find((x: any) => x.entidad_tipo === 'plan').entidad_id)
            .firstOrFail()
        assert.deepInclude(nuevo, {
            precio: '450.00',
            bajada_limitada_kbps: 1024,
            subida_limitada_kbps: 512,
            global: true,
        })

        // auditoría y eventos de las acciones de siempre
        const filasAcciones = await db
            .from('audit.acciones')
            .whereRaw(`request_id LIKE ?`, [`%:traer-${aceptada.traida_id}-%`])
            .select('accion')
        const nombres = filasAcciones.map((a: any) => a.accion)
        assert.includeMembers(nombres, [
            'olts.crear',
            'olts.editar',
            'vlans.crear',
            'zonas.crear',
            'planes.crear',
            'smartolt.vincular_olt',
            'smartolt.ligar_perfil_plan',
            'smartolt.traer_elemento',
            'smartolt.cerrar_traida',
        ])
        const eventos = (await db
            .from('audit.outbox')
            .whereRaw(`request_id LIKE ?`, [`%:traer-${aceptada.traida_id}-%`])
            .select('evento', 'payload')) as any[]
        assert.isTrue(
            eventos.some(
                (x) =>
                    x.evento === 'red_acceso.cambiada' &&
                    x.payload.entidad === 'vlan' &&
                    x.payload.accion === 'creada',
            ),
        )
        const fin = eventos.find((x) => x.evento === 'smartolt.configuracion_traida')
        assert.deepInclude(fin.payload, { traida_id: aceptada.traida_id, estado: 'terminada', fallidos: 0 })

        // lo ya traído sale como «ya en Argos» y la misma lectura ya no vale (409 smartolt_cambio)
        const otra = await leer(client, admin, e.instanciaId)
        assert.isTrue(otra.olts.every((o: any) => o.argos.ligado && o.recomendado.accion === 'nada'))
        assert.isTrue(otra.zonas.every((z: any) => z.recomendado.accion === 'nada'))
        assert.isTrue(
            otra.planes
                .filter((p: any) => p.argos.estado !== 'no_aplica')
                .every((p: any) => p.recomendado.accion === 'nada'),
        )
        const viejo = await traer(client, admin, e.instanciaId, cuerpo, 409)
        assert.equal(viejo.type, 'urn:argosisp:problema:smartolt_cambio')

        // repetir con la lectura nueva no duplica nada
        const r2 = await traer(client, admin, e.instanciaId, {
            lectura_id: otra.lectura_id,
            huella: otra.huella,
            elementos: [
                { tipo: 'olt', smartolt_id: '2', accion: 'crear' },
                { tipo: 'zona', smartolt_id: '12', accion: 'crear' },
            ],
        })
        assert.equal(await procesarTraida(r2.traida_id), 'terminada')
        const olts = await db.from('network.olts').where('nombre', e.nombres.sur).count('* as n').first()
        assert.equal(Number(olts.n), 1)
    })

    test('2: 409 si Argos cambió desde la lectura; 422 por elemento; una traída en curso por cuenta', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const l = await leer(client, admin, e.instanciaId)
        const r = await traer(
            client,
            admin,
            e.instanciaId,
            {
                lectura_id: l.lectura_id,
                huella: l.huella,
                elementos: [
                    { tipo: 'plan_nuevo', smartolt_id: '3:4', accion: 'crear' },
                    { tipo: 'vlan', smartolt_id: '1:1830', accion: 'crear' },
                    {
                        tipo: 'vlan',
                        smartolt_id: '1:1832',
                        accion: 'crear',
                        router_id: e.routerId,
                        interfaz_padre: 'sfp1',
                    },
                    { tipo: 'olt', smartolt_id: '99', accion: 'crear' },
                    { tipo: 'zona', smartolt_id: '11', accion: 'ligar' },
                ],
            },
            422,
        )
        const campos = r.errors.map((x: any) => `${x.field}:${x.rule}`)
        assert.includeMembers(campos, [
            'elementos.0.plan.precio:precio_requerido',
            'elementos.1.router_id:required',
            'elementos.1.interfaz_padre:required',
            'elementos.2.accion:no_aplica',
            'elementos.3.smartolt_id:existe',
            'elementos.4.destino_id:required',
        ])

        const a = await traer(client, admin, e.instanciaId, {
            lectura_id: l.lectura_id,
            huella: l.huella,
            elementos: [{ tipo: 'zona', smartolt_id: '12', accion: 'crear' }],
        })
        const enCurso = await traer(
            client,
            admin,
            e.instanciaId,
            { lectura_id: l.lectura_id, huella: l.huella, elementos: [] },
            409,
        )
        assert.equal(enCurso.type, 'urn:argosisp:problema:traida_en_curso')
        await procesarTraida(a.traida_id)

        // alguien crea la OLT «Sur» a mano: la lectura de antes ya no vale
        const l2 = await leer(client, admin, e.instanciaId)
        await db.table('network.olts').insert({ nombre: e.nombres.sur })
        const cambio = await traer(
            client,
            admin,
            e.instanciaId,
            { lectura_id: l2.lectura_id, huella: l2.huella, elementos: [] },
            409,
        )
        assert.equal(cambio.type, 'urn:argosisp:problema:smartolt_cambio')
    })

    test('2: lo que falla no deshace lo demás; reintentar solo lo fallido, con otro nombre', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const l = await leer(client, admin, e.instanciaId)
        const a = await traer(client, admin, e.instanciaId, {
            lectura_id: l.lectura_id,
            huella: l.huella,
            elementos: [
                // el nombre ya existe en Argos: zona_duplicada
                { tipo: 'zona', smartolt_id: '12', accion: 'crear', nombre: e.nombres.centro },
                // su OLT no se trae: olt_sin_traer (reintentable)
                { tipo: 'puerto_pon', smartolt_id: '2:0/1', accion: 'crear' },
                { tipo: 'olt', smartolt_id: '1', accion: 'ligar', destino_id: e.oltNorte },
                { tipo: 'olt', smartolt_id: '2', accion: 'omitir' },
            ],
        })
        assert.equal(await procesarTraida(a.traida_id), 'con_fallos')
        const t = await verTraida(client, admin, a.traida_id)
        assert.lengthOf(t.hecho, 1)
        assert.lengthOf(t.omitido, 1)
        const zona = t.fallido.find((f: any) => f.tipo === 'zona')
        assert.equal(zona.causa, 'zona_duplicada')
        assert.isFalse(zona.reintentable)
        assert.equal(zona.problema.status, 409)
        const puerto = t.fallido.find((f: any) => f.tipo === 'puerto_pon')
        assert.deepInclude(puerto, { causa: 'olt_sin_traer', reintentable: true })
        assert.equal(
            Number(
                await campo(
                    db
                        .from('integraciones.smartolt_olts')
                        .where({ instancia_id: e.instanciaId, smartolt_olt_id: '1' })
                        .first(),
                    'olt_id',
                ),
            ),
            e.oltNorte,
        )

        const nombre = unico('Otra zona')
        await estado(
            client
                .post(`/api/v1/integraciones/smartolt/traidas/${a.traida_id}/reintentar`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json({ cambios: [{ elemento_id: zona.elemento_id, nombre }] }),
            202,
        )
        assert.equal(await procesarTraida(a.traida_id), 'con_fallos')
        const t2 = await verTraida(client, admin, a.traida_id)
        assert.equal(t2.hecho.find((h: any) => h.tipo === 'zona').nombre, nombre)
        assert.isNotNull(await db.from('core.zonas').where('nombre', nombre).first())
        assert.lengthOf(t2.fallido, 1)
        assert.equal(t2.fallido[0].intentos, 2)
    })

    test('9: borrador por cuenta con quién lo guardó, versión y qué cambió al retomar', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const l = await leer(client, admin, e.instanciaId)
        const otro = await usuarioConRoles(['admin'])
        const guardar = (token: string, version: number) =>
            client
                .put(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/borrador`)
                .bearerToken(token)
                .header('X-Empresa-Id', '1')
                .json({
                    version,
                    paso: 'planes',
                    lectura_id: l.lectura_id,
                    huella: l.huella,
                    elecciones: [
                        { tipo: 'olt', smartolt_id: '2', accion: 'crear' },
                        { tipo: 'zona', smartolt_id: '12', accion: 'crear' },
                    ],
                })
        const b = await cuerpoDe(guardar(otro.token, 0), 200)
        assert.equal(b.version, 1)
        assert.equal(b.guardado_por.nombre, otro.usuario.nombre)
        const choque = await cuerpoDe(guardar(admin, 0), 409)
        assert.equal(choque.type, 'urn:argosisp:problema:conflicto_version')
        const visto = await cuerpoDe(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/borrador`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.equal(visto.paso, 'planes')

        // SmartOLT tiene ahora una OLT más y la zona 12 se renombró
        e.cuenta.olts.push({ id: '3', name: unico('Este'), hw: 'Huawei-MA5608T' })
        e.cuenta.zonas[1]!.name = unico('Renombrada')
        const r = await leer(client, admin, e.instanciaId)
        assert.equal(r.borrador.desde_lectura.nuevos, 1)
        assert.equal(r.borrador.desde_lectura.cambiados, 1)
        assert.match(r.borrador.desde_lectura.frase, /^Desde entonces SmartOLT tiene 1 OLT nueva/)
        assert.equal(r.olts.find((o: any) => o.smartolt_id === '3').cambio_desde_borrador, 'nuevo')
        assert.equal(r.borrador.elecciones_vigentes, 1)
        assert.deepInclude(r.borrador.elecciones_descartadas[0], { tipo: 'zona', smartolt_id: '12' })

        // traer borra el borrador de la cuenta
        const a = await traer(client, admin, e.instanciaId, {
            lectura_id: r.lectura_id,
            huella: r.huella,
            elementos: [],
        })
        await procesarTraida(a.traida_id)
        await estado(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/borrador`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            404,
        )
        await estado(guardar(admin, 0), 200)
        await estado(
            client
                .delete(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/borrador`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            204,
        )
        const auditadas = await db
            .from('audit.acciones')
            .whereIn('accion', ['smartolt.guardar_borrador', 'smartolt.descartar_borrador'])
            .where('entidad_id', e.instanciaId)
            .count('* as n')
            .first()
        assert.isAtLeast(Number(auditadas.n), 3)
    })

    test('10: omitir siempre oculta el elemento; volver a sugerir lo devuelve', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const base = `/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/omitidos`
        await estado(
            client
                .post(base)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json({ tipo: 'zona', smartolt_id: '12', nombre: e.nombres.zonaNueva }),
            200,
        )
        const l = await leer(client, admin, e.instanciaId)
        assert.isUndefined(l.zonas.find((z: any) => z.smartolt_id === '12'))
        assert.equal(l.categorias.zona.ocultos, 1)
        assert.equal(l.ocultos[0].nombre, e.nombres.zonaNueva)
        const r = await traer(
            client,
            admin,
            e.instanciaId,
            {
                lectura_id: l.lectura_id,
                huella: l.huella,
                elementos: [{ tipo: 'zona', smartolt_id: '12', accion: 'crear' }],
            },
            422,
        )
        assert.equal(r.errors[0].rule, 'omitido_siempre')
        const lista = await cuerpoDe(client.get(base).bearerToken(admin).header('X-Empresa-Id', '1'), 200)
        assert.lengthOf(lista, 1)
        await estado(
            client.delete(`${base}?tipo=zona&smartolt_id=12`).bearerToken(admin).header('X-Empresa-Id', '1'),
            200,
        )
        const l2 = await leer(client, admin, e.instanciaId)
        assert.isDefined(l2.zonas.find((z: any) => z.smartolt_id === '12'))
    })

    test('A4: omitir siempre y volver a sugerir no cambian la huella; la lectura dice quién leyó', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const l = await leer(client, admin, e.instanciaId)
        assert.deepEqual(l.leido_por, adminUsuario)
        const base = `/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/omitidos`
        const simular = async (elementos: object[], status = 200) =>
            await cuerpoDe(
                client
                    .post(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/traer/simular`)
                    .bearerToken(admin)
                    .header('X-Empresa-Id', '1')
                    .json({ lectura_id: l.lectura_id, huella: l.huella, elementos }),
                status,
            )
        const llamadas = sim.peticiones.length
        await estado(
            client
                .post(base)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json({ tipo: 'zona', smartolt_id: '12', nombre: e.nombres.zonaNueva }),
            200,
        )
        // la misma lectura sigue valiendo: sin 409 y sin volver a llamar a SmartOLT
        await simular([{ tipo: 'zona', smartolt_id: '11', accion: 'ligar', destino_id: e.zonaCentro }])
        const oculto = await simular([{ tipo: 'zona', smartolt_id: '12', accion: 'crear' }], 422)
        assert.equal(oculto.errors[0].rule, 'omitido_siempre')
        await estado(
            client.delete(`${base}?tipo=zona&smartolt_id=12`).bearerToken(admin).header('X-Empresa-Id', '1'),
            200,
        )
        const s = await simular([{ tipo: 'zona', smartolt_id: '12', accion: 'crear' }])
        assert.lengthOf(s.se_crea, 1)
        assert.equal(sim.peticiones.length, llamadas)
        const a = await traer(client, admin, e.instanciaId, {
            lectura_id: l.lectura_id,
            huella: l.huella,
            elementos: [{ tipo: 'zona', smartolt_id: '11', accion: 'ligar', destino_id: e.zonaCentro }],
        })
        assert.equal(await procesarTraida(a.traida_id), 'terminada')

        // la huella de una lectura nueva con el elemento oculto es la misma (salvo lo que trajo Argos)
        const l2 = await leer(client, admin, e.instanciaId)
        await estado(
            client
                .post(base)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json({ tipo: 'olt', smartolt_id: '2' }),
            200,
        )
        const l3 = await leer(client, admin, e.instanciaId)
        assert.equal(l3.huella, l2.huella)
        assert.isUndefined(l3.olts.find((o: any) => o.smartolt_id === '2'))
        // lo que sí cambia en SmartOLT cambia la huella
        await db
            .from('core.zonas')
            .where('id', e.zonaCentro)
            .update({ nombre: unico('Centro movido') })
        const l4 = await leer(client, admin, e.instanciaId)
        assert.notEqual(l4.huella, l3.huella)
    })

    test('A4: reintentar solo los elementos elegidos; lo demás fallido se queda', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const l = await leer(client, admin, e.instanciaId)
        const a = await traer(client, admin, e.instanciaId, {
            lectura_id: l.lectura_id,
            huella: l.huella,
            elementos: [
                { tipo: 'zona', smartolt_id: '12', accion: 'crear', nombre: e.nombres.centro },
                { tipo: 'puerto_pon', smartolt_id: '2:0/1', accion: 'crear' },
                { tipo: 'olt', smartolt_id: '1', accion: 'ligar', destino_id: e.oltNorte },
                { tipo: 'olt', smartolt_id: '2', accion: 'omitir' },
            ],
        })
        assert.equal(await procesarTraida(a.traida_id), 'con_fallos')
        const t = await verTraida(client, admin, a.traida_id)
        const zona = t.fallido.find((f: any) => f.tipo === 'zona')
        const puerto = t.fallido.find((f: any) => f.tipo === 'puerto_pon')
        const hecho = t.hecho[0]
        const url = `/api/v1/integraciones/smartolt/traidas/${a.traida_id}/reintentar`
        const reintentar = (cuerpo: object, status: number) =>
            cuerpoDe(client.post(url).bearerToken(admin).header('X-Empresa-Id', '1').json(cuerpo), status)

        const noFallo = await reintentar({ elementos: [hecho.elemento_id] }, 422)
        assert.equal(noFallo.errors[0].field, 'elementos.0')
        assert.equal(noFallo.errors[0].message, 'Ese elemento no falló')
        const ajeno = await reintentar({ elementos: [999_999_999] }, 422)
        assert.equal(ajeno.errors[0].message, 'Ese elemento no es de esta traída')
        const fuera = await reintentar(
            { elementos: [zona.elemento_id], cambios: [{ elemento_id: puerto.elemento_id, nombre: 'x' }] },
            422,
        )
        assert.equal(fuera.errors[0].field, 'cambios.0.elemento_id')

        const nombre = unico('Zona elegida')
        const r = await reintentar(
            { elementos: [zona.elemento_id], cambios: [{ elemento_id: zona.elemento_id, nombre }] },
            202,
        )
        assert.equal(r.elementos, 1)
        assert.equal(await procesarTraida(a.traida_id), 'con_fallos')
        const t2 = await verTraida(client, admin, a.traida_id)
        assert.equal(t2.hecho.find((h: any) => h.tipo === 'zona').nombre, nombre)
        assert.lengthOf(t2.fallido, 1)
        // el puerto no se reintentó: sigue con su primer intento
        assert.equal(t2.fallido[0].elemento_id, puerto.elemento_id)
        assert.equal(t2.fallido[0].intentos, 1)
        const auditoria = await db
            .from('audit.acciones')
            .where('accion', 'smartolt.reintentar_traida')
            .where('entidad_id', String(a.traida_id))
            .where('resultado', 'ok')
            .orderBy('id', 'desc')
            .first()
        assert.deepEqual(auditoria.entrada.elementos, [zona.elemento_id])
    })

    test('11: token restringido (marcado en la cuenta o sospechado por presets vacíos)', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        e.cuenta.presets['1'] = []
        const l = await leer(client, admin, e.instanciaId)
        assert.isTrue(l.token_restringido)
        assert.equal(l.token_restringido_origen, 'deteccion')
        await db
            .from('integraciones.smartolt_instancias')
            .where('id', e.instanciaId)
            .update({ token_restringido: true })
        const l2 = await leer(client, admin, e.instanciaId)
        assert.equal(l2.token_restringido_origen, 'cuenta')
    })

    test('11b: cuenta sin ningún preset: no se marca restringida', async ({ client, assert }) => {
        const e = await escenario(sim)
        e.cuenta.presets['1'] = []
        e.cuenta.presets['2'] = []
        const l = await leer(client, admin, e.instanciaId)
        assert.isFalse(l.token_restringido)
    })

    test('12: deshacer la última traída: elimina lo creado sin uso, suelta lo ligado y conserva lo usado', async ({
        client,
        assert,
    }) => {
        const e = await escenario(sim)
        const l = await leer(client, admin, e.instanciaId)
        const a = await traer(client, admin, e.instanciaId, {
            lectura_id: l.lectura_id,
            huella: l.huella,
            elementos: eleccionesRecomendadas(l, { routerId: e.routerId, precio: '450.00' }),
        })
        await procesarTraida(a.traida_id)
        const sur = await db.from('network.olts').where('nombre', e.nombres.sur).firstOrFail()
        const planNuevoId = Number(
            await campo(
                db
                    .from('core.ids_externos')
                    .where({ sistema: `smartolt:${e.instanciaId}`, entidad_tipo: 'plan' })
                    .firstOrFail(),
                'entidad_id',
            ),
        )
        // el plan nuevo ya tiene un servicio: se queda
        const cliente = await crearClienteFila()
        await crearServicioFila({ cliente_id: cliente, empresa_id: 1, plan_id: planNuevoId })

        const base = `/api/v1/integraciones/smartolt/traidas/${a.traida_id}`
        const sim1 = await cuerpoDe(
            client.post(`${base}/deshacer/simular`).bearerToken(admin).header('X-Empresa-Id', '1'),
            200,
        )
        assert.lengthOf(sim1.conservados, 1)
        assert.equal(sim1.conservados[0].tipo, 'plan_nuevo')
        assert.match(sim1.conservados[0].motivo, /tiene 1 servicio/)
        assert.equal(sim1.boton, `Deshacer ${sim1.deshechos.length} cambios`)
        assert.isNotNull(await db.from('network.olts').where('id', sur.id).first())

        const historial = await cuerpoDe(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/traidas`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.deepInclude(historial.data[0].deshacer, { posible: true, conservados: 1 })

        const r = await cuerpoDe(
            client
                .post(`${base}/deshacer`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .header('Idempotency-Key', unico('d')),
            200,
        )
        assert.equal(r.deshechos.length, sim1.deshechos.length)
        assert.isNull(await db.from('network.olts').where('id', sur.id).first())
        assert.isNotNull(await db.from('network.olts').where('id', e.oltNorte).first())
        assert.isNull(
            await campo(
                db
                    .from('integraciones.smartolt_olts')
                    .where({ instancia_id: e.instanciaId, smartolt_olt_id: '1' })
                    .first(),
                'olt_id',
            ),
        )
        const puertosNorte = await db.from('network.olt_puertos_pon').where('olt_id', e.oltNorte)
        assert.deepEqual(
            puertosNorte.map((p: any) => p.identificador),
            ['0/1/1'],
        )
        assert.isNull(await db.from('network.vlans').where('router_id', e.routerId).first())
        assert.isNull(await db.from('core.zonas').where('nombre', e.nombres.zonaNueva).first())
        assert.isNotNull(await db.from('core.zonas').where('id', e.zonaCentro).first())
        assert.isNull(
            await db
                .from('integraciones.smartolt_planes_perfiles')
                .where({ instancia_id: e.instanciaId, plan_id: e.planId })
                .first(),
        )
        assert.isNotNull(await db.from('network.planes').where('id', planNuevoId).first())
        const externos = await db.from('core.ids_externos').where('sistema', `smartolt:${e.instanciaId}`)
        assert.deepEqual(
            externos.map((x: any) => x.entidad_tipo),
            ['plan'],
        )
        const eventos = (await db
            .from('audit.outbox')
            .whereIn('evento', ['red_acceso.cambiada', 'smartolt.traida_deshecha', 'catalogo.cambiado'])
            .orderBy('id', 'desc')
            .limit(20)) as any[]
        assert.isTrue(
            eventos.some(
                (x) =>
                    x.evento === 'red_acceso.cambiada' &&
                    x.payload.entidad === 'vlan' &&
                    x.payload.accion === 'eliminada',
            ),
        )
        assert.isTrue(eventos.some((x) => x.evento === 'catalogo.cambiado' && x.payload.catalogo === 'zona'))
        assert.deepInclude(eventos.find((x) => x.evento === 'smartolt.traida_deshecha').payload, {
            traida_id: a.traida_id,
            conservados: 1,
        })

        const otra = await estado(
            client
                .post(`${base}/deshacer`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .header('Idempotency-Key', unico('d')),
            409,
        )
        assert.equal(otra.body().type, 'urn:argosisp:problema:traida_ya_deshecha')
    })

    test('12: solo la última traída se deshace', async ({ client, assert }) => {
        const e = await escenario(sim)
        const l = await leer(client, admin, e.instanciaId)
        const a = await traer(client, admin, e.instanciaId, {
            lectura_id: l.lectura_id,
            huella: l.huella,
            elementos: [{ tipo: 'zona', smartolt_id: '12', accion: 'crear' }],
        })
        await procesarTraida(a.traida_id)
        const l2 = await leer(client, admin, e.instanciaId)
        const b = await traer(client, admin, e.instanciaId, {
            lectura_id: l2.lectura_id,
            huella: l2.huella,
            elementos: [{ tipo: 'olt', smartolt_id: '2', accion: 'crear' }],
        })
        await procesarTraida(b.traida_id)
        const r = await estado(
            client
                .post(`/api/v1/integraciones/smartolt/traidas/${a.traida_id}/deshacer`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .header('Idempotency-Key', unico('d')),
            409,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:traida_no_es_la_ultima')
        const h = await cuerpoDe(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/traidas`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.deepEqual(
            h.data.map((x: any) => [x.id, x.deshacer.posible, x.deshacer.motivo_codigo]),
            [
                [b.traida_id, true, null],
                [a.traida_id, false, 'no_es_la_ultima'],
            ],
        )
    })

    test('5: probar la cuenta guarda subscription_expired de cada OLT', async ({ client, assert }) => {
        const e = await escenario(sim)
        await new ProbarInstanciaSmartOlt().execute(
            { id: e.instanciaId },
            { ...contextoPrueba(), empresaId: 1, empresasPermitidas: null },
        )
        const olts = await db
            .from('integraciones.smartolt_olts')
            .where('instancia_id', e.instanciaId)
            .orderBy('smartolt_olt_id')
        assert.deepEqual(
            olts.map((o: any) => [o.smartolt_olt_id, o.subscription_expired]),
            [
                ['1', false],
                ['2', true],
            ],
        )
        const vista = await cuerpoDe(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.isTrue(vista.olts.find((o: any) => o.smartolt_olt_id === '2').subscription_expired)
        assert.isFalse(vista.token_restringido)
    })

    test('permisos: sin smartolt.traer_configuracion, 403', async ({ client }) => {
        const e = await escenario(sim)
        const { token } = await usuarioConRoles(['tecnico'])
        await estado(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${e.instanciaId}/configuracion`)
                .bearerToken(token)
                .header('X-Empresa-Id', '1'),
            403,
        )
    })
})
