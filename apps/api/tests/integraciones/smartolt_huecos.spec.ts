import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { cifrar } from '#shared/cifrado'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearEscenarioRouter } from '#tests/core/fabricas'
import { RouterOSFalso } from '#network/routeros/falso'
import type { ObjetoRouterOS } from '#network/routeros/cliente'
import { fijarEsperaReintentos } from '#integraciones/equipos/http'
import { configurarEquipos, limpiarEquipos } from '#tests/integraciones/equipos_simulado'

/**
 * Huecos que A4 encontró en «Traer configuración de SmartOLT» (1 dic 2026): interfaces del router
 * para el desplegable de la VLAN nueva y el SmartOLT simulado de `infra/smartolt-simulado` que usa
 * el e2e del panel contra la API real. (Huella sin ocultos, `leido_por` y reintentar por elemento:
 * `smartolt_traer.spec.ts`.)
 */

test.group('Routers · interfaces (lectura por la API REST de RouterOS)', (group) => {
    let falso: RouterOSFalso
    let tecnico: string
    let cajero: string
    let routerId: number

    group.each.setup(async () => {
        falso = new RouterOSFalso()
        await falso.levantar()
        ;({ token: tecnico } = await usuarioConRoles(['tecnico']))
        ;({ token: cajero } = await usuarioConRoles(['cajero']))
        ;({ routerId } = await crearEscenarioRouter())
        await db
            .from('network.routers')
            .where('id', routerId)
            .update({ host: falso.url, api_usuario: falso.usuario, api_password: cifrar(falso.password) })
        falso.lectura('/interface').push(
            {
                '.id': '*2',
                name: 'sfp2',
                type: 'ether',
                disabled: 'true',
                running: 'false',
            } as ObjetoRouterOS,
            {
                '.id': '*1',
                name: 'sfp1',
                type: 'ether',
                running: 'true',
                comment: 'Hacia la OLT',
            } as ObjetoRouterOS,
            { '.id': '*9', name: '<pppoe-ana>', type: 'pppoe-in', dynamic: 'true' } as ObjetoRouterOS,
            { '.id': '*3', name: 'vlan120', type: 'vlan', running: 'true' } as ObjetoRouterOS,
        )
        return () => falso.cerrar()
    })

    test('un GET a /interface, sin dinámicas, ordenadas; queda en audit.red y no escribe', async ({
        client,
        assert,
    }) => {
        const antes = falso.escrituras.length
        const req = unico('req')
        const r = await estado(
            client
                .get(`/api/v1/routers/${routerId}/interfaces`)
                .bearerToken(tecnico)
                .header('X-Request-Id', req),
            200,
        )
        assert.deepEqual(r.body(), {
            router_id: routerId,
            interfaces: [
                {
                    nombre: 'sfp1',
                    tipo: 'ether',
                    deshabilitada: false,
                    activa: true,
                    comentario: 'Hacia la OLT',
                },
                { nombre: 'sfp2', tipo: 'ether', deshabilitada: true, activa: false, comentario: null },
                { nombre: 'vlan120', tipo: 'vlan', deshabilitada: false, activa: true, comentario: null },
            ],
        })
        assert.equal(falso.escrituras.length, antes)
        const filas = await db
            .from('audit.red')
            .where('router_id', routerId)
            .whereRaw(`comando->>'operacion' = 'interfaces_router'`)
            .whereRaw(`comando->>'request_id' = ?`, [req])
        assert.lengthOf(filas, 1)
        assert.isTrue(filas[0].ok)
        assert.equal(filas[0].comando.metodo, 'GET')
        assert.equal(filas[0].comando.ruta, '/interface')
    })

    test('router caído → 502 router_no_responde (y su fila en audit.red); sin permiso → 403', async ({
        client,
        assert,
    }) => {
        await estado(client.get(`/api/v1/routers/${routerId}/interfaces`).bearerToken(cajero), 403)
        await falso.caer()
        const req = unico('req')
        const r = await client
            .get(`/api/v1/routers/${routerId}/interfaces`)
            .bearerToken(tecnico)
            .header('X-Request-Id', req)
        r.assertStatus(502)
        assert.equal(r.body().type.split(':').pop(), 'router_no_responde')
        const fila = await db
            .from('audit.red')
            .where('router_id', routerId)
            .whereRaw(`comando->>'request_id' = ?`, [req])
            .first()
        assert.isFalse(fila.ok)
        await estado(client.get(`/api/v1/routers/999999999/interfaces`).bearerToken(tecnico), 404)
    })
})

interface Simulador {
    urls: string[]
    cerrar: () => Promise<unknown>
}

test.group('SmartOLT simulado (infra/smartolt-simulado)', (group) => {
    let sim: Simulador
    let admin = ''

    group.setup(async () => {
        process.env.EQUIPOS_PERMITIR_HTTP = 'true'
        fijarEsperaReintentos(0)
        // .mjs fuera de apps/api: import dinámico con ruta en variable (sin tipos)
        const ruta = new URL('../../../../infra/smartolt-simulado/servidor.mjs', import.meta.url).href
        const modulo = (await import(ruta)) as {
            iniciarSimulador: (o: { puerto: number; cuentas: number }) => Promise<Simulador>
        }
        sim = await modulo.iniciarSimulador({ puerto: 0, cuentas: 3 })
        ;({ token: admin } = await usuarioConRoles(['admin']))
        return async () => {
            await sim.cerrar()
            delete process.env.EQUIPOS_PERMITIR_HTTP
        }
    })
    group.each.setup(async () => {
        await limpiarEquipos()
    })
    group.each.teardown(async () => {
        await limpiarEquipos()
    })

    test('la lectura de Argos trae la cuenta del e2e del panel (2 OLT, VLAN, zonas y pares)', async ({
        client,
        assert,
    }) => {
        const { instanciaId } = await configurarEquipos({ smartolt: { url: sim.urls[0]!, token: 'e2e-123' } })
        const r = await estado(
            client
                .get(`/api/v1/integraciones/smartolt/instancias/${instanciaId}/configuracion`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        const l = r.body()
        assert.equal(l.llamadas, 3 + 3 * 2)
        assert.deepEqual(
            l.olts.map((o: any) => [o.smartolt_id, o.nombre]),
            [
                ['1', 'OLT Centro'],
                ['2', 'OLT-NORTE-02'],
            ],
        )
        assert.lengthOf(l.puertos_pon, 6)
        assert.equal(l.vlans.find((v: any) => v.smartolt_id === '2:2').argos.estado, 'no_aplica')
        assert.sameMembers(
            l.zonas.map((z: any) => z.nombre),
            ['Centro', 'Parramos'],
        )
        assert.sameMembers(
            l.planes.map((p: any) => p.smartolt_id),
            ['11:12', '13:14'],
        )
        assert.equal(l.onus.total, 2 * (42 + 35))
    })

    test('el token elige el error: «403» → 403, «429» → 429 con la hora; nunca datos a medias', async ({
        client,
        assert,
    }) => {
        const prueba = async (url: string, token: string, status: number) => {
            const { instanciaId } = await configurarEquipos({ smartolt: { url, token } })
            const r = await client
                .get(`/api/v1/integraciones/smartolt/instancias/${instanciaId}/configuracion`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
            r.assertStatus(status)
            return r
        }
        const negado = await prueba(sim.urls[1]!, 'token-403', 403)
        assert.equal(negado.body().type.split(':').pop(), 'smartolt_acceso_negado')
        const limite = await prueba(sim.urls[2]!, 'token-429', 429)
        assert.equal(limite.body().type.split(':').pop(), 'smartolt_limite')
        assert.equal(limite.body().retry_after, 600)
        assert.isUndefined(limite.body().olts)
    })
})
