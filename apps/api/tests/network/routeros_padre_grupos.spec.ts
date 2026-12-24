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
} from '#tests/core/fabricas'
import IniciarSesion from '#network/sesiones/actions/iniciar_sesion'
import { RouterOSFalso } from '#network/routeros/falso'
import { clienteDeRouter } from '#network/routeros/router'
import ReconciliarRouterOS from '#network/routeros/actions/reconciliar_router'
import AplicarRedServicio from '#network/routeros/actions/aplicar_red_servicio'
import { bitacoraRed, type OpcionesDispatcher } from '#network/routeros/dispatcher'
import { commentGrupo, commentPlan, kbpsPar, limitesGrupos } from '#network/routeros/velocidad_router'
import { planearGrupos, TOPE_GRUPO } from '#network/routeros/grupos_padre'
import { perfilesLocales, soloCambiaGrupo } from '#network/routeros/pppoe_local'
import type { PlanRouter } from '#network/routeros/velocidad_router'
import { registrosAaaPorServicio } from '#core/aaa'
import { MAX_ELEMENTOS_TARGET } from '#network/routeros/target'
import { hijosDelPlan, VELOCIDAD_POR_DEFECTO, type VelocidadPlan } from '#network/velocidad'
import type { Estrategia, EstrategiasRouter } from '#network/estrategia_velocidad'

/**
 * Padre del plan partido en grupos (`contratos/control-velocidad.md` §14.3, decisión del PM del 24 dic
 * 2026): un plan cuyo padre `argosisp-plan-<id>` no cabe en los 128 elementos del `target` se parte en
 * `argosisp-plan-<id>-g<k>`, cada uno con su parte de la velocidad, con asignación estable por servicio.
 * Postgres real y el RouterOS falso (que rechaza más de 128 elementos, como el real).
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
const e = (aplicacion: Estrategia['aplicacion'], padre: Estrategia['padre']): Estrategia => ({
    aplicacion,
    padre,
    tipo_cola: 'default',
    extras: { ...EXTRAS },
})
const todas = (pppoe: Estrategia, wisp: Estrategia): EstrategiasRouter => ({
    pppoe,
    ip_estatica: wisp,
    dhcp_fija: wisp,
})

/** IPv4 de dos en dos (las otras son de otro plan): no se agregan en CIDR. */
const ipDispersa = (i: number) => `10.79.${Math.floor((i * 2) / 256)}.${(i * 2) % 256}`

test.group('padre del plan partido en grupos · reparto (puro)', () => {
    test('reparto inicial parejo, estable con altas y bajas, y vuelve a uno solo bajo 120', ({ assert }) => {
        const miembros = Array.from({ length: 570 }, (_, i) => ({ servicio_id: i + 1, peso: 1, orden: i }))
        const inicial = planearGrupos(miembros, new Map(), 570)!
        const cargas = (m: Map<number, number>) => {
            const c = new Map<number, number>()
            for (const g of m.values()) c.set(g, (c.get(g) ?? 0) + 1)
            return [...c.values()]
        }
        assert.lengthOf(cargas(inicial), 5)
        assert.isTrue(cargas(inicial).every((c) => c <= TOPE_GRUPO))
        // Alta: nadie se mueve; la nueva va al grupo con menos carga
        const conAlta = planearGrupos([...miembros, { servicio_id: 999, peso: 1, orden: 0 }], inicial, 571)!
        for (const [id, g] of inicial) assert.equal(conAlta.get(id), g)
        assert.isDefined(conAlta.get(999))
        // Baja: los demás siguen igual
        const sinUno = planearGrupos(miembros.slice(1), inicial, 569)!
        for (const [id, g] of sinUno) assert.equal(inicial.get(id), g)
        // Con 125 elementos se queda partido (margen); con 120 vuelve a uno solo
        assert.isNotNull(planearGrupos(miembros.slice(0, 125), inicial, 125))
        assert.isNull(planearGrupos(miembros.slice(0, 120), inicial, 120))
        // Sin grupos, hasta 128 sigue siendo un solo padre
        assert.isNull(planearGrupos(miembros.slice(0, 128), new Map(), 128))
        // Un grupo que creció por encima de 128 suelta a los últimos asignados
        const pesados = miembros.map((m) => (inicial.get(m.servicio_id) === 1 ? { ...m, peso: 2 } : m))
        const rebalanceo = planearGrupos(pesados, inicial, 700)!
        const pesoG1 = pesados
            .filter((m) => rebalanceo.get(m.servicio_id) === 1)
            .reduce((t, m) => t + m.peso, 0)
        assert.isAtMost(pesoG1, TOPE_GRUPO)
    })

    test('limitesGrupos: la suma de los max-limit es la del plan y nunca baja del pico de un hijo', ({
        assert,
    }) => {
        const vel: VelocidadPlan = {
            ...VELOCIDAD_POR_DEFECTO,
            bajada_kbps: 20000,
            subida_kbps: 5000,
            bajada_limitada_kbps: 2000,
            subida_limitada_kbps: 1000,
            reuso: 4,
            garantizado_pct: 25,
            rafaga_bajada_kbps: null,
            rafaga_subida_kbps: null,
            prioridad: 8,
        } as VelocidadPlan
        const sumas = [114, 114, 114, 114, 114].map((n) => hijosDelPlan(vel, { activos: n }))
        const lim = limitesGrupos(vel, sumas)
        assert.equal(
            lim.reduce((t, l) => t + l.max_limit_kbps.bajada, 0),
            Math.ceil((570 * 20000) / 4),
        )
        assert.equal(
            lim.reduce((t, l) => t + l.max_limit_kbps.subida, 0),
            Math.ceil((570 * 5000) / 4),
        )
        // Un grupo vacío queda en el pico de un hijo (nunca 0: en RouterOS 0 = sin límite)
        const conVacio = limitesGrupos(vel, [
            hijosDelPlan(vel, { activos: 10 }),
            hijosDelPlan(vel, { activos: 0 }),
        ])
        assert.equal(conVacio[1]!.max_limit_kbps.bajada, 20000)
    })

    test('sin RADIUS: perfiles plan-<id>-g<k>[-limitado] con su grupo; plan-<id> al de respaldo', ({
        assert,
    }) => {
        const conteo = (servicios: number) => ({
            servicios,
            activos: servicios,
            limitados: 0,
            dinamicos: { activos: servicios, limitados: 0 },
            pcq_activo: [],
            pcq_limitado: [],
        })
        const plan = {
            plan_id: 7,
            familia: 'simple',
            velocidad: {
                ...VELOCIDAD_POR_DEFECTO,
                bajada_kbps: 20000,
                subida_kbps: 5000,
                bajada_limitada_kbps: 2000,
                subida_limitada_kbps: 1000,
                reuso: 4,
            },
            estrategia: e('perfil_ppp', 'por_plan'),
            perfil: e('perfil_ppp', 'por_plan'),
            grupos: { 1: conteo(110), 2: conteo(40) },
        } as unknown as PlanRouter
        const { presentes } = perfilesLocales([plan], {}, new Set())
        const porNombre = new Map(presentes.map((o) => [o.propiedades.name, o.propiedades]))
        assert.equal(porNombre.get('plan-7-g1')!['parent-queue'], 'argosisp-plan-7-g1')
        assert.equal(porNombre.get('plan-7-g2-limitado')!['parent-queue'], 'argosisp-plan-7-g2')
        // `plan-7` (red de seguridad) cuelga del grupo con menos servicios
        assert.equal(porNombre.get('plan-7')!['parent-queue'], 'argosisp-plan-7-g2')
        assert.equal(porNombre.get('plan-7-limitado')!['parent-queue'], 'argosisp-plan-7-g2')
    })

    test('soloCambiaGrupo: mover de grupo no es un cambio de perfil que reconecte', ({ assert }) => {
        assert.isTrue(soloCambiaGrupo('plan-3', 'plan-3-g2'))
        assert.isTrue(soloCambiaGrupo('plan-3-g1-limitado', 'plan-3-g4-limitado'))
        assert.isFalse(soloCambiaGrupo('plan-3', 'plan-3-limitado'))
        assert.isFalse(soloCambiaGrupo('plan-3-g1', 'plan-4-g1'))
        assert.isFalse(soloCambiaGrupo('plan-3', 'suspendido'))
    })
})

test.group('padre del plan partido en grupos · router', (group) => {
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
        clienteId = await crearClienteFila()
        return () => falso.cerrar()
    })

    const plan = (reuso = 4) =>
        crearPlanFila({
            bajada_kbps: 20000,
            subida_kbps: 5000,
            bajada_limitada_kbps: 2000,
            subida_limitada_kbps: 1000,
            reuso,
        })

    async function estrategia(client: any, estrategias: EstrategiasRouter) {
        const router = await db.from('network.routers').where('id', routerId).firstOrFail()
        await estado(
            client
                .post(`/api/v1/routers/${routerId}/cambiar-estrategia-velocidad`)
                .bearerToken(tokenAdmin)
                .json({ version: router.version, estrategia_velocidad: estrategias, reconectar: false }),
            200,
        )
    }

    /** `n` servicios PPPoE del plan con su sesión abierta (accounting `Start`), IPv4 dispersas. */
    async function sesionesPppoe(planId: number, desde: number, hasta: number): Promise<number[]> {
        const router = await db.from('network.routers').where('id', routerId).firstOrFail()
        const ids: number[] = []
        for (let i = desde; i < hasta; i++) {
            const userPpp = `g128-${routerId}-${i}`
            ids.push(
                await crearServicioFila({
                    cliente_id: clienteId,
                    router_id: routerId,
                    plan_id: planId,
                    user_ppp: userPpp,
                    tipo_conexion: 'pppoe',
                    ipv6_modo: 'ninguno',
                }),
            )
            await new IniciarSesion().execute(
                {
                    tipo: 'Start',
                    nas_ip: router.nas_ip,
                    acct_session_id: `gses-${routerId}-${i}`,
                    user_ppp: userPpp,
                    ipv4: ipDispersa(i),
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
        }
        return ids
    }

    const reconciliar = () =>
        new ReconciliarRouterOS(OPCIONES).execute({ router_id: routerId, motivo: 'manual' }, contextoPrueba())
    const colas = () => falso.tabla('/queue/simple').filter((o) => o.dynamic !== 'true')
    const cola = (comment: string) => colas().find((o) => o.comment === comment)
    const elementos = (t: string | undefined) => (t ?? '').split(',').filter(Boolean)
    const gruposDb = async () =>
        new Map(
            (
                (await db
                    .from('network.grupos_padre')
                    .where('router_id', routerId)
                    .select('servicio_id', 'grupo')) as Array<{ servicio_id: number; grupo: number }>
            ).map((f) => [Number(f.servicio_id), Number(f.grupo)]),
        )
    function sinTargetsGrandes(assert: any) {
        for (const p of falso.escrituras) {
            if (!p.ruta.startsWith('/rest/queue/simple') || !p.cuerpo?.target) continue
            assert.isAtMost(elementos(p.cuerpo.target).length, MAX_ELEMENTOS_TARGET, p.ruta)
        }
        for (const o of colas()) assert.isAtMost(elementos(o.target).length, MAX_ELEMENTOS_TARGET, o.name)
    }

    test('570 clientes: 5 grupos de hasta 128, suma de max-limit = la del plan; un alta no mueve a nadie', async ({
        assert,
    }) => {
        const p = await plan()
        const ids = await sesionesPppoe(p, 0, 570)
        const r = await reconciliar()
        assert.isEmpty(r.errores)
        assert.isEmpty(r.errores_velocidad)
        assert.isTrue(r.avisos.some((a) => a.includes(`plan ${p}:`) && a.includes('se parte en 5 grupos')))
        const grupos = await gruposDb()
        assert.equal(grupos.size, 570)
        assert.sameMembers([...new Set(grupos.values())], [1, 2, 3, 4, 5])
        // Ningún padre único: los cinco grupos con su parte
        assert.isUndefined(cola(commentPlan(p)))
        const padres = [1, 2, 3, 4, 5].map((k) => cola(commentGrupo(p, k))!)
        for (const [i, c] of padres.entries()) {
            assert.equal(c.name, `argosisp-plan-${p}-g${i + 1}`)
            assert.equal(c.parent, 'none')
            assert.isAtMost(elementos(c.target).length, MAX_ELEMENTOS_TARGET)
        }
        const suma = padres.reduce(
            (t, c) => {
                const k = kbpsPar(c['max-limit'])
                return { subida: t.subida + k.subida, bajada: t.bajada + k.bajada }
            },
            { subida: 0, bajada: 0 },
        )
        assert.deepEqual(suma, { subida: Math.ceil((570 * 5000) / 4), bajada: Math.ceil((570 * 20000) / 4) })
        // Perfil por grupo (`parent-queue` = su grupo) y `plan-<id>` al grupo de respaldo
        for (const k of [1, 2, 3, 4, 5]) {
            const perfil = falso.conComment('/ppp/profile', commentGrupo(p, k))[0]!
            assert.equal(perfil.name, `plan-${p}-g${k}`)
            assert.equal(perfil['parent-queue'], `argosisp-plan-${p}-g${k}`)
        }
        const base = falso.conComment('/ppp/profile', commentPlan(p))[0]!
        assert.match(base['parent-queue']!, new RegExp(`^argosisp-plan-${p}-g[1-5]$`))
        // La autorización RADIUS manda el perfil del grupo del servicio
        const muestra = [ids[0]!, ids[300]!, ids[569]!]
        for (const reg of await registrosAaaPorServicio(muestra)) {
            assert.equal(reg.velocidad?.grupo, `plan-${p}-g${grupos.get(reg.servicio_id)}`)
        }
        sinTargetsGrandes(assert)

        // Alta: nadie cambia de grupo; la nueva entra a uno con lugar
        const [nueva] = await sesionesPppoe(p, 570, 571)
        await new AplicarRedServicio(OPCIONES).execute(
            { servicio_id: nueva!, evento: 'servicio.creado' },
            contextoPrueba(),
        )
        const despues = await gruposDb()
        for (const [id, g] of grupos) assert.equal(despues.get(id), g)
        const k = despues.get(nueva!)!
        assert.isAtMost([...despues.values()].filter((g) => g === k).length, TOPE_GRUPO)
        const [regNueva] = await registrosAaaPorServicio([nueva!])
        assert.equal(regNueva!.velocidad?.grupo, `plan-${p}-g${k}`)
        // Reconciliar otra vez no reescribe nada
        await reconciliar()
        const antes = falso.escrituras.length
        await reconciliar()
        assert.equal(falso.escrituras.length, antes)
    }).timeout(180_000)

    test('sesiones conectadas antes de partir quedan bajo el padre único hasta reconectar; nadie se desconecta', async ({
        assert,
    }) => {
        const p = await plan()
        await sesionesPppoe(p, 0, 200)
        // Las 200 sesiones ya cuelgan del padre único (conectaron antes del reparto)
        for (let i = 0; i < 200; i++) {
            falso.tabla('/queue/simple').push({
                '.id': `*H${i.toString(16)}`,
                name: `<pppoe-g128-${routerId}-${i}>`,
                target: `<pppoe-g128-${routerId}-${i}>`,
                parent: `argosisp-plan-${p}`,
                dynamic: 'true',
                disabled: 'false',
                'max-limit': '5000000/20000000',
                'limit-at': '0/0',
            })
        }
        const r = await reconciliar()
        assert.isEmpty(r.errores)
        assert.isEmpty(r.errores_velocidad)
        assert.isTrue(r.avisos.some((a) => a.includes('siguen bajo') && a.includes('hasta reconectar')))
        assert.isDefined(cola(commentGrupo(p, 1)))
        assert.isDefined(cola(commentGrupo(p, 2)))
        // Ningún Disconnect ni `/ppp active remove`
        assert.isFalse(falso.escrituras.some((w) => w.ruta.includes('/ppp/active')))
        const desconexiones = await db
            .from('audit.outbox')
            .where('evento', 'sesion.desconexion_solicitada')
            .whereRaw(
                `(payload->>'servicio_id')::bigint IN (SELECT id FROM core.servicios WHERE router_id = ?)`,
                [routerId],
            )
        assert.lengthOf(desconexiones, 0)
        // Reconectan (RouterOS las pone bajo su grupo): el padre único se borra
        const grupos = await gruposDb()
        const ids = [...grupos.keys()].sort((a, b) => a - b)
        const tabla = falso.tabla('/queue/simple')
        for (const [i, id] of ids.entries()) {
            const din = tabla.find((o) => o['.id'] === `*H${i.toString(16)}`)!
            din.parent = `argosisp-plan-${p}-g${grupos.get(id)}`
        }
        await reconciliar()
        assert.isUndefined(cola(commentPlan(p)))
        sinTargetsGrandes(assert)
    }).timeout(120_000)

    test('bajar de 120 vuelve a una sola cola argosisp-plan-<id> y borra los grupos', async ({ assert }) => {
        const p = await plan()
        const ids = await sesionesPppoe(p, 0, 260)
        await reconciliar()
        assert.isDefined(cola(commentGrupo(p, 1)))
        const conGrupos = await gruposDb()
        assert.isAbove(conGrupos.size, 0)
        // 160 se suspenden (ya no cuelgan del padre): quedan 100 elementos
        await db.from('core.servicios').whereIn('id', ids.slice(100)).update({ estado: 'suspendido' })
        const r = await reconciliar()
        assert.isEmpty(r.errores_velocidad)
        assert.isTrue(r.avisos.some((a) => a.includes('vuelve a ser uno solo')))
        const sinGrupos = await gruposDb()
        assert.equal(sinGrupos.size, 0)
        assert.isDefined(cola(commentPlan(p)))
        assert.isFalse(colas().some((o) => o.comment?.startsWith(`${commentPlan(p)}:g`)))
        assert.isFalse(falso.tabla('/ppp/profile').some((o) => o.comment?.startsWith(`${commentPlan(p)}:g`)))
        const [reg] = await registrosAaaPorServicio([ids[0]!])
        assert.equal(reg!.velocidad?.grupo, `plan-${p}`)
        sinTargetsGrandes(assert)
    }).timeout(120_000)

    test('jerarquico: los grupos cuelgan de argosisp-router y el router cubre sus redes', async ({
        client,
        assert,
    }) => {
        await estrategia(client, todas(e('radius_rate_limit', 'jerarquico'), e('cola_simple', 'jerarquico')))
        // Las sesiones salen de un pool del router (10.79.0.0/16)
        await db
            .table('network.redes_ipv4')
            .insert({ router_id: routerId, cidr: '10.79.0.0/16', gateway: '10.79.255.254', tipo: 'pool' })
        const p = await plan()
        await sesionesPppoe(p, 0, 300)
        const r = await reconciliar()
        assert.isEmpty(r.errores)
        assert.isEmpty(r.errores_velocidad)
        const asignados = await gruposDb()
        // Las sesiones cuelgan de su grupo (RouterOS las pone ahí por el perfil `plan-<id>-g<k>`)
        for (const [i, id] of [...asignados.keys()].sort((a, b) => a - b).entries()) {
            falso.tabla('/queue/simple').push({
                '.id': `*J${i.toString(16)}`,
                name: `<pppoe-g128-${routerId}-${i}>`,
                target: `<pppoe-g128-${routerId}-${i}>`,
                parent: `argosisp-plan-${p}-g${asignados.get(id)}`,
                dynamic: 'true',
                disabled: 'false',
                'max-limit': '5000000/20000000',
                'limit-at': '0/0',
            })
        }
        const r2 = await reconciliar()
        assert.isEmpty(r2.errores_velocidad)
        assert.isTrue(r2.avisos.some((a) => a.includes('su target son las redes de clientes del router')))
        const grupos = [...new Set(asignados.values())].sort()
        assert.deepEqual(grupos, [1, 2, 3])
        for (const k of grupos) assert.equal(cola(commentGrupo(p, k))!.parent, 'argosisp-router')
        const router = cola('argosisp:router')!
        assert.include(elementos(router.target), '10.79.0.0/16')
        sinTargetsGrandes(assert)
    }).timeout(120_000)

    test('por_plan con reuso 1: no hay padre ni grupos, como hoy', async ({ assert }) => {
        const p = await plan(1)
        await sesionesPppoe(p, 0, 200)
        const r = await reconciliar()
        assert.isEmpty(r.errores)
        assert.isEmpty(r.errores_velocidad)
        const sinGrupos = await gruposDb()
        assert.equal(sinGrupos.size, 0)
        assert.isFalse(colas().some((o) => o.comment?.startsWith(commentPlan(p))))
        assert.isFalse(falso.tabla('/ppp/profile').some((o) => o.comment?.startsWith(commentPlan(p))))
        assert.isFalse(r.avisos.some((a) => a.includes('grupos')))
    }).timeout(120_000)
})
