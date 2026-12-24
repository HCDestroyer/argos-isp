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
import { bitacoraRed, type OpcionesDispatcher } from '#network/routeros/dispatcher'
import {
    commentColaPcq,
    commentGrupo,
    commentPlan,
    nombreColaPcq,
    nombrePadre,
    partesPcq,
} from '#network/routeros/velocidad_router'
import { COMMENT_PADRE_ROUTER } from '#network/estrategia_velocidad'
import { agregarTarget, MAX_ELEMENTOS_TARGET } from '#network/routeros/target'
import { targetBypass, type ConfigCorte, type OpcionesCorte } from '#network/routeros/corte_router'
import type { Estrategia, EstrategiasRouter } from '#network/estrategia_velocidad'

/**
 * Tope de 128 elementos en el `target` de una cola simple (bug del 23 dic 2026 en un router real:
 * `PATCH /queue/simple · Bad Request: value of target should have no more than 128 elements`). El padre
 * del plan y el del router agregan el `target` de sus hijas de forma exacta; si aun así pasa del tope, el
 * padre del plan se parte en grupos (§14.3, `routeros_padre_grupos.spec.ts`) y lo que partir no resuelve
 * no se escribe (regla de oro `target_maximo`): nunca llega al router un `target` de más de 128.
 */

const OPCIONES: OpcionesDispatcher = {
    clientes: (router) =>
        clienteDeRouter(router, {
            clave: claveDesdeTexto(env.get('AAA_PPP_KEY')),
            bitacora: bitacoraRed,
            timeoutMs: 500,
            reintentos: 1,
            esperaMs: 5,
        }),
    red: { interfaz_clientes: 'ether-clientes', dhcp_servidor: 'dhcp-clientes' },
}

const EXTRAS = { rafaga: true, prioridad: true, garantizado: true, excluir_fasttrack: true, qos: false }
const e = (
    aplicacion: Estrategia['aplicacion'],
    padre: Estrategia['padre'],
    tipo_cola: Estrategia['tipo_cola'] = 'default',
): Estrategia => ({
    aplicacion,
    padre,
    tipo_cola,
    extras: { ...EXTRAS },
})
const todas = (pppoe: Estrategia, wisp: Estrategia): EstrategiasRouter => ({
    pppoe,
    ip_estatica: wisp,
    dhcp_fija: wisp,
})

// --- Utilidades para comprobar que el agregado es exacto -------------------------------------------------

function aBigInt(ip: string): { v6: boolean; n: bigint } {
    if (!ip.includes(':')) {
        return { v6: false, n: ip.split('.').reduce((t, o) => (t << 8n) | BigInt(Number(o)), 0n) }
    }
    const [izq, der] = ip.split('::')
    const a = izq ? izq.split(':') : []
    const b = der !== undefined && der !== '' ? der.split(':') : []
    const grupos = [...a, ...Array(8 - a.length - b.length).fill('0'), ...b]
    return { v6: true, n: grupos.reduce((t, g) => (t << 16n) | BigInt(Number.parseInt(g, 16)), 0n) }
}

/** Rango [desde, hasta] de un prefijo (o null si es una interfaz). */
function rango(t: string): { v6: boolean; desde: bigint; hasta: bigint } | null {
    if (t.startsWith('<')) return null
    const [dir, largo] = t.split('/')
    const { v6, n } = aBigInt(dir!)
    const bits = v6 ? 128 : 32
    const l = BigInt(largo === undefined ? bits : Number(largo))
    const tam = 1n << (BigInt(bits) - l)
    const desde = n - (n % tam)
    return { v6, desde, hasta: desde + tam - 1n }
}

/** Mismas direcciones exactas: cada hija cubierta y el padre no cubre más que la unión de las hijas. */
function cubreExacto(assert: any, padre: string[], hijas: string[]) {
    const rp = padre.map(rango).filter((r) => r !== null)
    const rh = hijas.map(rango).filter((r) => r !== null)
    for (const h of rh) {
        assert.isTrue(
            rp.some((p) => p.v6 === h.v6 && p.desde <= h.desde && h.hasta <= p.hasta),
            'cada hija cabe en el padre',
        )
    }
    // Tamaño de la unión de las hijas (rangos fusionados) = suma de los prefijos del padre (disjuntos).
    const union = (rs: typeof rh) => {
        let total = 0n
        for (const v6 of [false, true]) {
            const ord = rs.filter((r) => r.v6 === v6).sort((x, y) => (x.desde < y.desde ? -1 : 1))
            let actual: { desde: bigint; hasta: bigint } | null = null
            for (const r of ord) {
                if (actual && r.desde <= actual.hasta + 1n) {
                    if (r.hasta > actual.hasta) actual.hasta = r.hasta
                } else {
                    if (actual) total += actual.hasta - actual.desde + 1n
                    actual = { desde: r.desde, hasta: r.hasta }
                }
            }
            if (actual) total += actual.hasta - actual.desde + 1n
        }
        return total
    }
    const sumaPadre = rp.reduce((t, r) => t + (r.hasta - r.desde + 1n), 0n)
    assert.equal(sumaPadre, union(rh), 'el padre no cubre direcciones ajenas ni se solapa')
    assert.equal(sumaPadre, union(rp))
}

test.group('target de colas simples · agregado exacto', () => {
    test('colapsa /32 y prefijos contiguos por familia, sin repetir y sin cubrir direcciones ajenas', ({
        assert,
    }) => {
        const ips = Array.from({ length: 256 }, (_, i) => `10.20.0.${i}/32`)
        assert.deepEqual(agregarTarget(ips), ['10.20.0.0/24'])
        // Un hueco impide unir: .0-.127 y .129-.255 (sin .128)
        const conHueco = ips.filter((_, i) => i !== 128)
        const r = agregarTarget(conHueco)
        assert.deepEqual(r, [
            '10.20.0.0/25',
            '10.20.0.129/32',
            '10.20.0.130/31',
            '10.20.0.132/30',
            '10.20.0.136/29',
            '10.20.0.144/28',
            '10.20.0.160/27',
            '10.20.0.192/26',
        ])
        cubreExacto(assert, r, conHueco)
        // Sin /32 explícito, repetidos, contenidos e IPv6
        assert.deepEqual(
            agregarTarget([
                '10.0.0.1',
                '10.0.0.0/32',
                '10.0.0.1/32',
                '2001:db8:1::/64',
                '2001:db8:0:0::/64',
                '2001:db8::/63',
                '2001:db8::1/128',
                '<pppoe-ana>',
                '<pppoe-ana>',
            ]),
            // Orden de la primera aparición; `2001:db8:1::/64` no es contiguo a `2001:db8::/63`
            ['10.0.0.0/31', '2001:db8:1::/64', '2001:db8::/63', '<pppoe-ana>'],
        )
        // Nada que colapsar: igual que `new Set` (mismo texto y orden, el router no ve diferencias)
        const sueltas = ['10.9.0.5/32', '2001:db8:aa::/56', '10.9.0.1/32', '<pppoe-x>', '10.9.0.5/32']
        assert.deepEqual(agregarTarget(sueltas), [...new Set(sueltas)])
    })

    test('IPv6: /56 y /64 contiguos de 200 clientes caben en pocos prefijos; dispersos, no', ({ assert }) => {
        const delegados = Array.from({ length: 200 }, (_, i) => `2001:db8:5:${(i * 256).toString(16)}::/56`)
        const r = agregarTarget(delegados)
        assert.isAtMost(r.length, 8)
        cubreExacto(assert, r, delegados)
        // Uno de cada dos (los otros son de otro plan): no se pueden unir sin cubrir los ajenos
        const alternos = delegados.filter((_, i) => i % 2 === 0)
        assert.lengthOf(agregarTarget(alternos), 100)
    })

    test('bypass del portal: redes agregadas; si pasan de 128, 0.0.0.0/0 y ::/0 (la cola solo toma lo marcado)', ({
        assert,
    }) => {
        const config = { clientes_v4: [], clientes_v6: [] } as unknown as ConfigCorte
        const opciones = (redes_v4: string[], redes_v6: string[] = []): OpcionesCorte => ({
            fasttrack: false,
            redes_v4,
            redes_v6,
        })
        assert.deepEqual(
            targetBypass(config, opciones(['10.1.0.0/25', '10.1.0.128/25'], ['2001:db8::/48'])),
            ['10.1.0.0/24', '2001:db8::/48'],
        )
        const muchas = Array.from({ length: 200 }, (_, i) => `10.${i}.0.0/24`)
        assert.deepEqual(targetBypass(config, opciones(muchas)), ['0.0.0.0/0'])
        assert.deepEqual(targetBypass(config, opciones(muchas, ['2001:db8::/48'])), ['0.0.0.0/0', '::/0'])
    })
})

test.group('target de colas simples · tope de 128 en el router', (group) => {
    let falso: RouterOSFalso
    let token: string
    let tokenAdmin: string
    let routerId: number
    let clienteId: number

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
        clienteId = await crearClienteFila()
        return () => falso.cerrar()
    })

    const plan = () =>
        crearPlanFila({
            bajada_kbps: 20000,
            subida_kbps: 5000,
            bajada_limitada_kbps: 2000,
            subida_limitada_kbps: 1000,
            reuso: 4,
        })

    async function wisp(client: any, planId: number) {
        await routerConTipo(routerId, 'ip_estatica')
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

    /**
     * 200 sesiones PPPoE colgadas del padre como colas dinámicas. `direcciones`: con su IPv4 /32 y su /64
     * contiguos (agregables); si no, con `target=<pppoe-usuario>` como las pone RouterOS (no agregables).
     */
    function sesiones(padre: string, direcciones: boolean, n = 200): string[] {
        const targets: string[] = []
        for (let i = 0; i < n; i++) {
            const target = direcciones
                ? `10.88.${Math.floor(i / 256)}.${i % 256}/32,2001:db8:88:${i.toString(16)}::/64`
                : `<pppoe-u${i}>`
            targets.push(...target.split(','))
            falso.tabla('/queue/simple').push({
                '.id': `*D${i.toString(16)}`,
                name: `<pppoe-u${i}>`,
                target,
                parent: padre,
                dynamic: 'true',
                disabled: 'false',
                'max-limit': '5000000/20000000',
                'limit-at': '0/0',
            })
        }
        return targets
    }

    const reconciliar = () =>
        new ReconciliarRouterOS(OPCIONES).execute({ router_id: routerId, motivo: 'manual' }, contextoPrueba())
    const cola = (comment: string) => falso.conComment('/queue/simple', comment)[0]
    const elementos = (t: string | undefined) => (t ?? '').split(',').filter(Boolean)

    /** Ninguna escritura a `/queue/simple` llevó un `target` de más de 128 elementos. */
    function sinTargetsGrandes(assert: any) {
        for (const p of falso.escrituras) {
            if (!p.ruta.startsWith('/rest/queue/simple') || !p.cuerpo?.target) continue
            assert.isAtMost(elementos(p.cuerpo.target).length, MAX_ELEMENTOS_TARGET, p.ruta)
        }
        for (const o of falso.tabla('/queue/simple')) {
            if (o.dynamic === 'true') continue
            assert.isAtMost(elementos(o.target).length, MAX_ELEMENTOS_TARGET, o.name)
        }
    }

    test('el RouterOS falso rechaza un target de más de 128 elementos, como el real', async ({ assert }) => {
        const r = await fetch(`${falso.url}/rest/queue/simple`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Basic ${Buffer.from(`${falso.usuario}:${falso.password}`).toString('base64')}`,
            },
            body: JSON.stringify({
                name: 'grande',
                target: Array.from(
                    { length: 129 },
                    (_, i) => `10.0.${Math.floor(i / 256)}.${i % 256}/32`,
                ).join(','),
            }),
        })
        assert.equal(r.status, 400)
        assert.include(await r.text(), 'value of target should have no more than 128 elements')
    })

    test('por_plan: 200 sesiones con direcciones contiguas y colas WISP: el padre lleva el agregado exacto', async ({
        client,
        assert,
    }) => {
        const p = await plan()
        const s1 = await wisp(client, p)
        const s2 = await wisp(client, p)
        const hijas = [...sesiones(nombrePadre(p), true), `${s1.ipv4}/32`, `${s2.ipv4}/32`]
        const r = await reconciliar()
        assert.isEmpty(r.errores_velocidad)
        assert.isEmpty(r.errores)
        const padre = cola(commentPlan(p))!
        const target = elementos(padre.target)
        assert.isAtMost(target.length, MAX_ELEMENTOS_TARGET)
        // Las IPv4 de las WISP llegan con su /32; el resto colapsado (200 /32 → 2 prefijos, 200 /64 → 4)
        cubreExacto(assert, target, hijas)
        assert.include(target, '10.88.0.0/25')
        sinTargetsGrandes(assert)
        // Reconciliar otra vez no cambia nada (el agregado es estable)
        const antes = falso.escrituras.length
        await reconciliar()
        assert.equal(falso.escrituras.length, antes)
    })

    test('por_plan: 200 sesiones PPPoE con target <pppoe-…>: no se manda el PATCH; regla target_maximo', async ({
        client,
        assert,
    }) => {
        const p = await plan()
        await wisp(client, p)
        await wisp(client, p)
        const inicial = await reconciliar()
        assert.isEmpty(inicial.errores_velocidad)
        const antes = { ...cola(commentPlan(p))! }
        assert.equal(antes.name, nombrePadre(p))
        sesiones(nombrePadre(p), false)
        const desde = Number(
            ((await db.from('audit.outbox').max('id as id').first()) as { id: number | null }).id ?? 0,
        )
        const r = await reconciliar()
        // La reconciliación no falla: lo demás se aplica y el padre queda como estaba
        assert.isEmpty(r.errores)
        assert.lengthOf(r.errores_velocidad, 1)
        assert.match(
            r.errores_velocidad[0]!,
            /tendría 20[12] elementos aun agregado y RouterOS acepta hasta 128/,
        )
        assert.deepEqual(cola(commentPlan(p)), antes)
        sinTargetsGrandes(assert)
        const fallidos = await db
            .from('audit.outbox')
            .where('evento', 'routeros.fallido')
            .where('id', '>', desde)
            .whereRaw(`(payload->>'router_id')::bigint = ?`, [routerId])
        assert.lengthOf(fallidos, 1)
        assert.equal(fallidos[0]!.payload.operacion, 'validar velocidad (target_maximo)')
        const red = await db
            .from('audit.red')
            .where('router_id', routerId)
            .whereRaw(`comando->>'regla' = 'target_maximo'`)
        assert.lengthOf(red, 1)
        assert.isFalse(red[0]!.ok)
    })

    test('jerarquico: padre del plan y del router agregados; sin agregar posible, ninguno pasa de 128', async ({
        client,
        assert,
    }) => {
        await estrategia(client, todas(e('radius_rate_limit', 'jerarquico'), e('cola_simple', 'jerarquico')))
        const p = await plan()
        const s = await wisp(client, p)
        const hijas = [...sesiones(nombrePadre(p), true), `${s.ipv4}/32`]
        let r = await reconciliar()
        assert.isEmpty(r.errores_velocidad)
        const padrePlan = elementos(cola(commentPlan(p))!.target)
        const padreRouter = elementos(cola(COMMENT_PADRE_ROUTER)!.target)
        assert.equal(cola(commentPlan(p))!.parent, 'argosisp-router')
        cubreExacto(assert, padrePlan, hijas)
        cubreExacto(assert, padreRouter, hijas)
        sinTargetsGrandes(assert)

        // Ahora otras 150 sesiones con <pppoe-…> directo bajo el router: su padre ya no cabe
        for (let i = 0; i < 150; i++) {
            falso.tabla('/queue/simple').push({
                '.id': `*R${i.toString(16)}`,
                name: `<pppoe-r${i}>`,
                target: `<pppoe-r${i}>`,
                parent: 'argosisp-router',
                dynamic: 'true',
                disabled: 'false',
                'max-limit': '5000000/20000000',
                'limit-at': '0/0',
            })
        }
        const routerAntes = { ...cola(COMMENT_PADRE_ROUTER)! }
        r = await reconciliar()
        assert.isEmpty(r.errores)
        assert.lengthOf(r.errores_velocidad, 1)
        assert.match(r.errores_velocidad[0]!, /target de argosisp-router tendría \d+ elementos/)
        assert.deepEqual(cola(COMMENT_PADRE_ROUTER), routerAntes)
        sinTargetsGrandes(assert)
    })
    /**
     * `n` servicios PPPoE del plan con su sesión abierta (`network.sesiones`, por la acción del accounting)
     * y su cola dinámica `<pppoe-usuario>` colgada de `padre` en el router, como la pone RouterOS.
     * `direcciones(i)`: IPv4 y, si se quiere, /64 y /56 de la sesión `i`.
     */
    async function sesionesPppoe(
        planId: number,
        padre: string | null,
        n: number,
        direcciones: (i: number) => { ipv4: string; enlace?: string; delegado?: string },
    ) {
        const router = await db.from('network.routers').where('id', routerId).firstOrFail()
        const salida: string[] = []
        for (let i = 0; i < n; i++) {
            const d = direcciones(i)
            const userPpp = `t128-${routerId}-${i}`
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
                    acct_session_id: `ses-${routerId}-${i}`,
                    user_ppp: userPpp,
                    ipv4: d.ipv4,
                    prefijo_enlace_v6: d.enlace ?? null,
                    prefijo_delegado_v6: d.delegado ?? null,
                    bytes_in: '0',
                    bytes_out: '0',
                    duracion_s: null,
                    causa_fin: null,
                    evento_en: new Date().toISOString(),
                },
                contextoPrueba(),
            )
            salida.push(`${d.ipv4}/32`, ...(d.enlace ? [d.enlace] : []), ...(d.delegado ? [d.delegado] : []))
            if (padre) {
                falso.tabla('/queue/simple').push({
                    '.id': `*P${i.toString(16)}`,
                    name: `<pppoe-${userPpp}>`,
                    target: `<pppoe-${userPpp}>`,
                    parent: padre,
                    dynamic: 'true',
                    disabled: 'false',
                    'max-limit': '5000000/20000000',
                    'limit-at': '0/0',
                })
            }
        }
        return salida
    }

    /** IPv4 de un pool contiguo: 10.77.0.2, 10.77.0.3, … */
    const ipPool = (i: number) => `10.77.${Math.floor((i + 2) / 256)}.${(i + 2) % 256}`

    test('300 sesiones PPPoE de un pool contiguo: el padre las cubre por sus direcciones, agregadas y exactas', async ({
        client,
        assert,
    }) => {
        const p = await plan()
        await wisp(client, p)
        await wisp(client, p)
        const hijas = await sesionesPppoe(p, nombrePadre(p), 300, (i) => ({ ipv4: ipPool(i) }))
        const r = await reconciliar()
        assert.isEmpty(r.errores_velocidad)
        assert.isEmpty(r.errores)
        const target = elementos(cola(commentPlan(p))!.target)
        assert.isAtMost(target.length, MAX_ELEMENTOS_TARGET)
        // Ninguna interfaz: 300 /32 contiguas (10.77.0.2 … 10.77.1.45) en pocos prefijos
        assert.isFalse(target.some((t) => t.startsWith('<')))
        assert.includeMembers(target, ['10.77.0.2/31', '10.77.0.4/30', '10.77.0.128/25'])
        const wispIps = target.filter((t) => !t.startsWith('10.77.'))
        cubreExacto(assert, target, [...hijas, ...wispIps])
        sinTargetsGrandes(assert)
        // La 2.ª corrida no reescribe nada
        const antes = falso.escrituras.length
        await reconciliar()
        assert.equal(falso.escrituras.length, antes)
    })

    test('IPv6 dispersos: con pocas sesiones, IPv4 agregada + interfaz; con más de 128, el padre se parte en grupos', async ({
        client,
        assert,
    }) => {
        const p = await plan()
        await wisp(client, p)
        await wisp(client, p)
        // Prefijos de uno en uno saltando el siguiente (el otro es de otro plan): no se agregan
        const dual = (i: number) => ({
            ipv4: ipPool(i),
            enlace: `2001:db8:77:${(i * 2).toString(16)}::/64`,
            delegado: `2001:db8:${(0x7800 + Math.floor((i * 2) / 256)).toString(16)}:${(((i * 2) % 256) * 256).toString(16)}::/56`,
        })
        const hijas = await sesionesPppoe(p, nombrePadre(p), 100, dual)
        let r = await reconciliar()
        assert.isEmpty(r.errores_velocidad)
        const target = elementos(cola(commentPlan(p))!.target)
        assert.isAtMost(target.length, MAX_ELEMENTOS_TARGET)
        // IPv4 agregada (exacta) y cada sesión con IPv6 cubierta por su interfaz
        const interfaces = target.filter((t) => t.startsWith('<'))
        assert.lengthOf(interfaces, 100)
        const v4 = target.filter((t) => !t.startsWith('<') && !t.includes(':'))
        cubreExacto(
            assert,
            v4.filter((t) => t.startsWith('10.77.')),
            hijas.filter((t) => !t.includes(':')),
        )
        assert.isFalse(target.some((t) => t.includes(':')))

        // 200 sesiones más (300 con IPv6 disperso): ninguna forma exacta cabe → target_maximo, sin PATCH
        const antes = { ...cola(commentPlan(p))! }
        const router = await db.from('network.routers').where('id', routerId).firstOrFail()
        for (let i = 100; i < 300; i++) {
            const d = dual(i)
            const userPpp = `t128-${routerId}-${i}`
            await crearServicioFila({
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: p,
                user_ppp: userPpp,
                tipo_conexion: 'pppoe',
                ipv6_modo: 'ninguno',
            })
            await new IniciarSesion().execute(
                {
                    tipo: 'Start',
                    nas_ip: router.nas_ip,
                    acct_session_id: `ses-${routerId}-${i}`,
                    user_ppp: userPpp,
                    ipv4: d.ipv4,
                    prefijo_enlace_v6: d.enlace,
                    prefijo_delegado_v6: d.delegado,
                    bytes_in: '0',
                    bytes_out: '0',
                    duracion_s: null,
                    causa_fin: null,
                    evento_en: new Date().toISOString(),
                },
                contextoPrueba(),
            )
            falso.tabla('/queue/simple').push({
                '.id': `*P${i.toString(16)}`,
                name: `<pppoe-${userPpp}>`,
                target: `<pppoe-${userPpp}>`,
                parent: nombrePadre(p),
                dynamic: 'true',
                disabled: 'false',
                'max-limit': '5000000/20000000',
                'limit-at': '0/0',
            })
        }
        r = await reconciliar()
        assert.isEmpty(r.errores)
        // Desde el 24 dic (§14.3) el padre se parte en grupos: ninguna regla de oro. Las 300 sesiones ya
        // conectadas siguen bajo el padre único (no cabe: el router lo conserva como está) hasta reconectar.
        assert.isEmpty(r.errores_velocidad)
        assert.isTrue(r.avisos.some((a) => a.includes('se parte en 3 grupos')))
        assert.isTrue(r.avisos.some((a) => a.includes(`300 sesiones siguen bajo ${nombrePadre(p)}`)))
        assert.deepEqual(cola(commentPlan(p)), antes)
        for (const k of [1, 2, 3]) assert.isDefined(cola(commentGrupo(p, k)))
        sinTargetsGrandes(assert)
    })

    test('pcq_plan con 300 clientes no agregables: colas -pcq hermanas de hasta 128, mismo tipo y padre', async ({
        client,
        assert,
    }) => {
        await estrategia(client, todas(e('pcq_plan', 'ninguno', 'pcq'), e('pcq_plan', 'ninguno', 'pcq')))
        const p = await plan()
        // IPv4 de dos en dos (las otras son de otro plan): 300 /32 que no se agregan
        const hijas = await sesionesPppoe(p, null, 300, (i) => ({
            ipv4: `10.79.${Math.floor((i * 2) / 256)}.${(i * 2) % 256}`,
        }))
        const r = await reconciliar()
        assert.isEmpty(r.errores_velocidad)
        assert.isEmpty(r.errores)
        const partes = [1, 2, 3].map((n) => cola(commentColaPcq(p, false, n)))
        assert.isUndefined(cola(commentColaPcq(p, false, 4)))
        assert.deepEqual(
            partes.map((c) => c!.name),
            [1, 2, 3].map((n) => nombreColaPcq(p, false, n)),
        )
        assert.deepEqual(
            partes.map((c) => elementos(c!.target).length),
            [128, 128, 44],
        )
        for (const c of partes) {
            assert.equal(c!.queue, partes[0]!.queue)
            assert.equal(c!.parent, partes[0]!.parent)
            assert.equal(c!['max-limit'], partes[0]!['max-limit'])
        }
        cubreExacto(
            assert,
            partes.flatMap((c) => elementos(c!.target)),
            hijas,
        )
        // La limitada (sin clientes) sigue siendo una sola cola
        assert.isDefined(cola(commentColaPcq(p, true)))
        assert.isUndefined(cola(commentColaPcq(p, true, 2)))
        sinTargetsGrandes(assert)
        const antes = falso.escrituras.length
        await reconciliar()
        assert.equal(falso.escrituras.length, antes)
        assert.deepEqual(partesPcq([]), [[]])
    })
})
