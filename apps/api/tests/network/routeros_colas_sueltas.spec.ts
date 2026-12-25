import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { cifrar, claveDesdeTexto } from '#shared/cifrado'
import env from '#start/env'
import { contextoPrueba, estado, usuarioConRoles } from '#tests/ayudas'
import {
    crearClienteFila,
    crearEscenarioRouter,
    crearPlanFila,
    crearServicioFila,
    routerConTipo,
} from '#tests/core/fabricas'
import IniciarSesion from '#network/sesiones/actions/iniciar_sesion'
import { RouterOSFalso } from '#network/routeros/falso'
import { clienteDeRouter } from '#network/routeros/router'
import ReconciliarRouterOS from '#network/routeros/actions/reconciliar_router'
import AplicarRedServicio from '#network/routeros/actions/aplicar_red_servicio'
import { bitacoraRed, type OpcionesDispatcher } from '#network/routeros/dispatcher'
import { colasSueltasTrasRouter } from '#network/routeros/velocidad_router'
import type { ObjetoRouterOS } from '#network/routeros/cliente'
import type { Estrategia } from '#network/estrategia_velocidad'

/**
 * Colas sueltas detrás de `argosisp-router` (`contratos/control-velocidad.md` §14.4). Medido en un CHR
 * RouterOS 7.24.5: RouterOS toma la primera cola de nivel superior cuyo `target` coincide y baja a sus
 * hijas; un paquete que no coincide con ninguna hija no se cuenta ni se limita, y las colas de nivel
 * superior que siguen ya no lo ven. Una cola de servicio sin padre (WISP suspendido) que quede después de
 * `argosisp-router` con su IP dentro del `target` de él deja de limitar: Argos la lleva antes.
 */

const OPCIONES: OpcionesDispatcher = {
    clientes: (router) =>
        clienteDeRouter(router, {
            clave: claveDesdeTexto(env.get('AAA_PPP_KEY')),
            bitacora: bitacoraRed,
            timeoutMs: 2000,
            reintentos: 1,
            esperaMs: 5,
        }),
    red: { interfaz_clientes: 'ether-clientes', dhcp_servidor: 'dhcp-clientes' },
}

const EXTRAS = { rafaga: true, prioridad: true, garantizado: true, excluir_fasttrack: true, qos: false }
const e = (aplicacion: Estrategia['aplicacion']): Estrategia => ({
    aplicacion,
    padre: 'jerarquico',
    tipo_cola: 'default',
    extras: { ...EXTRAS },
})

const cola = (o: Partial<ObjetoRouterOS> & { '.id': string }): ObjetoRouterOS =>
    ({ dynamic: 'false', disabled: 'false', ...o }) as ObjetoRouterOS

test.group('colas sueltas detrás de argosisp-router · orden (puro)', () => {
    test('las de servicio sin padre van antes del router; las del operador que caen en su target, aviso', ({
        assert,
    }) => {
        const tabla = [
            cola({ '.id': '*D1', name: '<pppoe-x>', target: '<pppoe-x>', dynamic: 'true', parent: 'none' }),
            cola({
                '.id': '*1',
                name: 'argosisp-suspendidos',
                comment: 'argosisp: ancla colas suspendidos',
                parent: 'none',
            }),
            cola({
                '.id': '*2',
                name: 'antes',
                comment: 'argosisp:servicio:9',
                target: '10.79.0.9/32',
                parent: 'none',
            }),
            cola({
                '.id': '*3',
                name: 'argosisp-router',
                comment: 'argosisp:router',
                target: '10.79.0.0/16',
                parent: 'none',
            }),
            cola({
                '.id': '*4',
                name: 'argosisp-plan-1-g1',
                comment: 'argosisp:plan:1:g1',
                parent: 'argosisp-router',
            }),
            cola({
                '.id': '*5',
                name: 'argosisp-servicio-1',
                comment: 'argosisp:servicio:1',
                target: '10.79.0.1/32',
                parent: 'argosisp-plan-1-g1',
            }),
            cola({
                '.id': '*6',
                name: 'argosisp-servicio-2',
                comment: 'argosisp:servicio:2',
                target: '10.79.0.2/32',
                parent: 'none',
            }),
            cola({ '.id': '*7', name: 'operador-dentro', target: '10.79.5.0/24', parent: 'none' }),
            cola({ '.id': '*8', name: 'operador-fuera', target: '172.16.0.0/24', parent: 'none' }),
            cola({
                '.id': '*9',
                name: 'argosisp-servicio-3',
                comment: 'argosisp:servicio:3:x',
                target: '172.16.0.3/32',
            }),
        ]
        const r = colasSueltasTrasRouter(tabla)
        assert.deepEqual(r.movimientos, [
            { id: '*6', destino: '*3' },
            { id: '*9', destino: '*3' },
        ])
        assert.deepEqual(r.ajenas, ['operador-dentro'])
        // Sin argosisp-router, nada
        assert.deepEqual(colasSueltasTrasRouter(tabla.filter((o) => o['.id'] !== '*3')), {
            movimientos: [],
            ajenas: [],
        })
    })
})

test.group('colas sueltas detrás de argosisp-router · router', (group) => {
    let falso: RouterOSFalso
    let token: string
    let tokenAdmin: string
    let routerId: number
    let clienteId: number
    let planId: number

    group.each.setup(async () => {
        falso = new RouterOSFalso()
        await falso.levantar()
        ;({ token } = await usuarioConRoles(['soporte']))
        ;({ token: tokenAdmin } = await usuarioConRoles(['admin']))
        ;({ routerId } = await crearEscenarioRouter())
        await db
            .from('network.routers')
            .where('id', routerId)
            .update({
                host: falso.url,
                api_usuario: falso.usuario,
                api_password: cifrar(falso.password),
                capacidad_bajada_kbps: 10_000_000,
                capacidad_subida_kbps: 10_000_000,
            })
        await routerConTipo(routerId, 'ip_estatica')
        clienteId = await crearClienteFila()
        planId = await crearPlanFila({
            bajada_kbps: 20000,
            subida_kbps: 5000,
            bajada_limitada_kbps: 2000,
            subida_limitada_kbps: 1000,
            reuso: 4,
        })
        return () => falso.cerrar()
    })

    async function estrategiaJerarquica(client: any) {
        const router = await db.from('network.routers').where('id', routerId).firstOrFail()
        await estado(
            client
                .post(`/api/v1/routers/${routerId}/cambiar-estrategia-velocidad`)
                .bearerToken(tokenAdmin)
                .json({
                    version: router.version,
                    estrategia_velocidad: {
                        pppoe: e('radius_rate_limit'),
                        ip_estatica: e('cola_simple'),
                        dhcp_fija: e('cola_simple'),
                    },
                    reconectar: false,
                }),
            200,
        )
    }

    async function wisp(client: any) {
        const r = await estado(
            client.post('/api/v1/servicios').bearerToken(token).json({
                plantilla_facturacion_id: null,
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: planId,
                tipo_conexion: 'ip_estatica',
            }),
            201,
        )
        return r.body() as { id: number; ipv4: string }
    }

    const reconciliar = () =>
        new ReconciliarRouterOS(OPCIONES).execute({ router_id: routerId, motivo: 'manual' }, contextoPrueba())
    const indice = (comment: string) =>
        falso
            .tabla('/queue/simple')
            .filter((o) => o.dynamic !== 'true')
            .findIndex((o) => o.comment === comment)

    test('reconciliar: el WISP suspendido (parent=none) queda antes de argosisp-router', async ({
        client,
        assert,
    }) => {
        await estrategiaJerarquica(client)
        const a = await wisp(client)
        const b = await wisp(client)
        const s = await wisp(client)
        await db.from('core.servicios').where('id', s.id).update({ estado: 'suspendido' })
        const r = await reconciliar()
        assert.isEmpty(r.errores)
        assert.isEmpty(r.errores_velocidad)
        const router = indice('argosisp:router')
        assert.isAtLeast(router, 0)
        const suelta = falso.conComment('/queue/simple', `argosisp:servicio:${s.id}`)[0]!
        assert.equal(suelta.parent, 'none')
        assert.isBelow(indice(`argosisp:servicio:${s.id}`), router)
        // Las hijas siguen donde estaban (RouterOS llega a ellas bajando desde el padre)
        for (const id of [a.id, b.id]) {
            assert.notEqual(falso.conComment('/queue/simple', `argosisp:servicio:${id}`)[0]!.parent, 'none')
        }
        assert.isTrue(
            r.correcciones.some((c) => c.accion === 'movido' && c.comment === `argosisp:servicio:${s.id}`),
        )
        // Otra pasada no mueve nada
        const otra = await reconciliar()
        assert.isFalse(otra.correcciones.some((c) => c.accion === 'movido'))
    }).timeout(60_000)

    test('aplicar_servicio: al suspender, su cola pasa a parent=none y se mueve antes del router', async ({
        client,
        assert,
    }) => {
        await estrategiaJerarquica(client)
        await wisp(client)
        const s = await wisp(client)
        await reconciliar()
        assert.isAbove(indice(`argosisp:servicio:${s.id}`), indice('argosisp:router'))
        await db.from('core.servicios').where('id', s.id).update({ estado: 'suspendido' })
        await new AplicarRedServicio(OPCIONES).execute(
            { servicio_id: s.id, evento: 'servicio.estado_cambiado' },
            contextoPrueba(),
        )
        assert.equal(falso.conComment('/queue/simple', `argosisp:servicio:${s.id}`)[0]!.parent, 'none')
        assert.isBelow(indice(`argosisp:servicio:${s.id}`), indice('argosisp:router'))
        const moves = falso.escrituras.filter((w) => w.ruta === '/rest/queue/simple/move')
        assert.isAtLeast(moves.length, 1)
    }).timeout(60_000)

    test('una cola del operador detrás de argosisp-router que cae en su target: aviso, sin moverla', async ({
        client,
        assert,
    }) => {
        await estrategiaJerarquica(client)
        const a = await wisp(client)
        await reconciliar()
        falso.tabla('/queue/simple').push({
            '.id': '*OP1',
            name: 'operador-camaras',
            target: `${a.ipv4}/32`,
            parent: 'none',
            dynamic: 'false',
            disabled: 'false',
            'max-limit': '1000000/1000000',
        })
        const r = await reconciliar()
        assert.isTrue(r.avisos.some((x) => x.includes('operador-camaras') && x.includes('argosisp-router')))
        const tabla = falso.tabla('/queue/simple')
        assert.equal(tabla[tabla.length - 1]!.name, 'operador-camaras')
    }).timeout(60_000)
})

test.group('padre heredado que no cabe · redes del router y al final (CHR 7.24.5)', (group) => {
    let falso: RouterOSFalso
    let tokenAdmin: string
    let routerId: number
    let clienteId: number

    group.each.setup(async () => {
        falso = new RouterOSFalso()
        await falso.levantar()
        ;({ token: tokenAdmin } = await usuarioConRoles(['admin']))
        ;({ routerId } = await crearEscenarioRouter())
        await db
            .from('network.routers')
            .where('id', routerId)
            .update({
                host: falso.url,
                api_usuario: falso.usuario,
                api_password: cifrar(falso.password),
                capacidad_bajada_kbps: 100_000_000,
                capacidad_subida_kbps: 100_000_000,
            })
        await db
            .table('network.redes_ipv4')
            .insert({ router_id: routerId, cidr: '10.214.0.0/16', gateway: '10.214.255.254', tipo: 'pool' })
        clienteId = await crearClienteFila()
        return () => falso.cerrar()
    })

    test('200 sesiones bajo el padre único al partir: el heredado cubre las redes del router y va al final', async ({
        client,
        assert,
    }) => {
        const router = await db.from('network.routers').where('id', routerId).firstOrFail()
        await estado(
            client
                .post(`/api/v1/routers/${routerId}/cambiar-estrategia-velocidad`)
                .bearerToken(tokenAdmin)
                .json({
                    version: router.version,
                    estrategia_velocidad: {
                        pppoe: e('radius_rate_limit'),
                        ip_estatica: e('cola_simple'),
                        dhcp_fija: e('cola_simple'),
                    },
                    reconectar: false,
                }),
            200,
        )
        const planId = await crearPlanFila({
            bajada_kbps: 20000,
            subida_kbps: 5000,
            bajada_limitada_kbps: 2000,
            subida_limitada_kbps: 1000,
            reuso: 4,
        })
        // IPv4 de dos en dos: 200 sesiones no se agregan en CIDR
        const ip = (i: number) => `10.214.${Math.floor((i * 2 + 2) / 256)}.${(i * 2 + 2) % 256}`
        for (let i = 0; i < 200; i++) {
            const userPpp = `her-${routerId}-${i}`
            await crearServicioFila({
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: planId,
                user_ppp: userPpp,
                tipo_conexion: 'pppoe',
                ipv6_modo: 'ninguno',
            })
            await new IniciarSesion().execute(
                {
                    tipo: 'Start',
                    nas_ip: router.nas_ip,
                    acct_session_id: `her-${routerId}-${i}`,
                    user_ppp: userPpp,
                    ipv4: ip(i),
                    prefijo_enlace_v6: null,
                    prefijo_delegado_v6: null,
                    bytes_in: '0',
                    bytes_out: '0',
                    duracion_s: null,
                    causa_fin: null,
                    evento_en: new Date().toISOString(),
                },
                contextoPrueba(),
            )
            // Ya conectadas bajo el padre único (antes de partir)
            falso.tabla('/queue/simple').push({
                '.id': `*H${i.toString(16)}`,
                name: `<pppoe-${userPpp}>`,
                target: `<pppoe-${userPpp}>`,
                parent: `argosisp-plan-${planId}`,
                dynamic: 'true',
                disabled: 'false',
                'max-limit': '5000000/20000000',
                'limit-at': '0/0',
            })
        }
        const r = await new ReconciliarRouterOS(OPCIONES).execute(
            { router_id: routerId, motivo: 'manual' },
            contextoPrueba(),
        )
        assert.isEmpty(r.errores_velocidad)
        assert.isTrue(r.avisos.some((a) => a.includes('usa las redes de clientes del router')))
        const estaticas = falso.tabla('/queue/simple').filter((o) => o.dynamic !== 'true')
        const heredado = estaticas.find((o) => o.name === `argosisp-plan-${planId}`)!
        assert.isDefined(heredado)
        assert.include(heredado.target!.split(','), '10.214.0.0/16')
        assert.equal(heredado.parent, 'argosisp-router')
        // Al final: los grupos (target exacto) van antes
        assert.equal(estaticas[estaticas.length - 1]!.name, `argosisp-plan-${planId}`)
        assert.isTrue(estaticas.some((o) => o.name === `argosisp-plan-${planId}-g1`))
        // Nadie se desconecta
        assert.isFalse(falso.escrituras.some((w) => w.ruta.includes('/ppp/active')))
        // Otra pasada no mueve nada
        const otra = await new ReconciliarRouterOS(OPCIONES).execute(
            { router_id: routerId, motivo: 'manual' },
            contextoPrueba(),
        )
        assert.isFalse(otra.correcciones.some((c) => c.accion === 'movido'))
    }).timeout(120_000)
})
