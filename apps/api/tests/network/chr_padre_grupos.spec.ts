import { test } from '@japa/runner'
import { execFileSync } from 'node:child_process'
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
import { clienteDeRouter } from '#network/routeros/router'
import ReconciliarRouterOS from '#network/routeros/actions/reconciliar_router'
import SondearSesionesPpp from '#network/sesiones/actions/sondear_sesiones_ppp'
import { bitacoraRed, ordenarColasSueltas, type OpcionesDispatcher } from '#network/routeros/dispatcher'
import { routerDispatcher } from '#network/routeros/consultas'
import { MAX_ELEMENTOS_TARGET } from '#network/routeros/target'

/**
 * Laboratorio: padre del plan partido en grupos (`contratos/control-velocidad.md` §14.3) contra un
 * RouterOS 7 real (CHR), sin RADIUS (`modo_seguridad = 'api'`): Argos escribe perfiles, secrets y colas;
 * un segundo CHR conecta los clientes PPPoE de verdad y el sondeo abre las sesiones.
 *
 * Solo corre con las variables del laboratorio (procedimiento en `infra/mikrotik/README.md`,
 * «Padre del plan en grupos en un CHR»):
 *   ROUTEROS_CHR_URL       REST del CHR servidor (p. ej. http://127.0.0.1:8081)
 *   ROUTEROS_CHR_USUARIO   usuario de la API (grupo full)
 *   ROUTEROS_CHR_PASSWORD  su clave
 *   ROUTEROS_CHR_CLIENTE   SSH del CHR que hace de clientes PPPoE (p. ej. admin@127.0.0.1:2222)
 * El CHR servidor necesita la 10.79.255.254/16 y un servidor PPPoE `lab` en la interfaz de clientes;
 * el CHR cliente, esa interfaz en `ether2`.
 */

const URL_CHR = process.env.ROUTEROS_CHR_URL
const USUARIO = process.env.ROUTEROS_CHR_USUARIO ?? 'argos'
const PASSWORD = process.env.ROUTEROS_CHR_PASSWORD ?? ''
const CLIENTE_SSH = process.env.ROUTEROS_CHR_CLIENTE ?? ''
const MOTIVO =
    URL_CHR && CLIENTE_SSH ? null : 'sin ROUTEROS_CHR_URL / ROUTEROS_CHR_CLIENTE (laboratorio con CHR)'

const OPCIONES: OpcionesDispatcher = {
    clientes: (router) =>
        clienteDeRouter(router, {
            clave: claveDesdeTexto(env.get('AAA_PPP_KEY')),
            bitacora: bitacoraRed,
            timeoutMs: 60_000,
            reintentos: 2,
            esperaMs: 500,
        }),
    red: { interfaz_clientes: 'ether2', dhcp_servidor: 'dhcp-clientes' },
}

const PRIMEROS = 120
const TOTAL = 210

/** IPv4 de dos en dos (las impares quedan libres): no se agregan en CIDR, como el plan 33 del PM. */
const ipDispersa = (i: number) => `10.79.${Math.floor((i * 2 + 2) / 256)}.${(i * 2 + 2) % 256}`

/** Comandos de RouterOS en el CHR cliente por SSH (admin sin clave en el laboratorio). */
function rosCliente(comando: string): string {
    const [destino, puerto] = CLIENTE_SSH.split(':')
    return execFileSync(
        'ssh',
        [
            '-q',
            '-o',
            'StrictHostKeyChecking=no',
            '-o',
            'UserKnownHostsFile=/dev/null',
            '-p',
            puerto ?? '22',
            destino!,
            comando,
        ],
        { encoding: 'utf8', timeout: 300_000 },
    )
}

async function rest(ruta: string): Promise<Array<Record<string, string>>> {
    const r = await fetch(`${URL_CHR}/rest${ruta}`, {
        headers: { Authorization: `Basic ${Buffer.from(`${USUARIO}:${PASSWORD}`).toString('base64')}` },
    })
    if (!r.ok) throw new Error(`GET ${ruta}: ${r.status} ${await r.text()}`)
    return (await r.json()) as Array<Record<string, string>>
}

const elementos = (t: string | undefined) => (t ?? '').split(',').filter(Boolean)

test.group('CHR · padre del plan en grupos (laboratorio)', (group) => {
    let routerId: number
    let token: string
    let clienteId: number
    let redId: number
    let planId: number
    const ids: number[] = []
    const usuario = (i: number) => `chr-${routerId}-${i}`

    group.tap((t) => {
        if (MOTIVO) t.skip(true, MOTIVO)
    })

    group.setup(async () => {
        if (MOTIVO) return
        ;({ token } = await usuarioConRoles(['admin']))
        ;({ routerId } = await crearEscenarioRouter())
        await db
            .from('network.routers')
            .where('id', routerId)
            .update({
                modo_seguridad: 'api',
                nas_ip: null,
                radius_secret: null,
                host: URL_CHR,
                api_usuario: USUARIO,
                api_password: cifrar(PASSWORD),
                api_tls_verificar: false,
                capacidad_bajada_kbps: 100_000_000,
                capacidad_subida_kbps: 100_000_000,
            })
        const [red] = (await db
            .table('network.redes_ipv4')
            .insert({ router_id: routerId, cidr: '10.79.0.0/16', gateway: '10.79.255.254', tipo: 'pool' })
            .returning('id')) as Array<{ id: number }>
        redId = red!.id
        clienteId = await crearClienteFila()
        planId = await crearPlanFila({
            bajada_kbps: 20000,
            subida_kbps: 5000,
            bajada_limitada_kbps: 2000,
            subida_limitada_kbps: 1000,
            reuso: 4,
        })
        // Clientes PPPoE de corridas anteriores fuera
        rosCliente(
            ':foreach c in=[/interface pppoe-client find where name~"^chr-"] do={/interface pppoe-client remove $c}',
        )
    })

    group.teardown(async () => {
        if (MOTIVO) return
        // El router deja de apuntar al CHR (otra suite no lo sondea)
        await db.from('network.routers').where('id', routerId).update({ host: 'http://127.0.0.1:1' })
    })

    async function servicios(desde: number, hasta: number) {
        for (let i = desde; i < hasta; i++) {
            const id = await crearServicioFila({
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: planId,
                user_ppp: usuario(i),
                pass_ppp: cifrar(`clave-${i}`),
                tipo_conexion: 'pppoe',
                ipv6_modo: 'ninguno',
                estado: 'activo',
            })
            await db
                .table('network.ipv4_asignaciones')
                .insert({ servicio_id: id, ip: ipDispersa(i), red_id: redId })
            ids.push(id)
        }
    }

    /** Conecta los clientes `desde..hasta-1` en el CHR cliente y espera a verlos en `/ppp/active`. */
    async function conectar(desde: number, hasta: number) {
        rosCliente(
            `:for i from=${desde} to=${hasta - 1} do={/interface pppoe-client add name=("chr-${routerId}-" . $i) ` +
                `interface=ether2 user=("chr-${routerId}-" . $i) password=("clave-" . $i) service-name=lab ` +
                'add-default-route=no use-peer-dns=no disabled=no}',
        )
        await esperarActivas(hasta)
    }

    async function esperarActivas(n: number) {
        const limite = Date.now() + 600_000
        let vistas = 0
        while (Date.now() < limite) {
            const lista = await rest('/ppp/active')
            vistas = lista.filter((a) => a.name?.startsWith(`chr-${routerId}-`)).length
            if (vistas >= n) return
            await new Promise((r) => setTimeout(r, 3000))
        }
        throw new Error(`solo ${vistas} de ${n} sesiones PPPoE en el CHR`)
    }

    const reconciliar = () =>
        new ReconciliarRouterOS(OPCIONES).execute({ router_id: routerId, motivo: 'manual' }, contextoPrueba())
    const sondear = () => new SondearSesionesPpp(OPCIONES).execute({ router_id: routerId }, contextoPrueba())
    const colas = () => rest('/queue/simple')
    const activas = async () => {
        const lista = await rest('/ppp/active')
        return new Map(
            lista
                .filter((a) => a.name?.startsWith(`chr-${routerId}-`))
                .map((a) => [a.name!, a['session-id']!]),
        )
    }
    const gruposDb = async () =>
        new Map(
            (
                (await db
                    .from('network.grupos_padre as g')
                    .join('core.servicios as s', 's.id', 'g.servicio_id')
                    .where('g.router_id', routerId)
                    .select('s.user_ppp', 'g.grupo')) as Array<{ user_ppp: string; grupo: number }>
            ).map((f) => [f.user_ppp, Number(f.grupo)]),
        )
    /**
     * Pone a cero los contadores, hace 20 pings desde la sesión `i` del CHR cliente a la `.254` y devuelve
     * los bytes (subida/bajada) de las colas `nombres`; exige que todas hayan contado algo.
     */
    async function contar(i: string, nombres: string[], assert: any) {
        await fetch(`${URL_CHR}/rest/queue/simple/reset-counters-all`, {
            method: 'POST',
            headers: {
                Authorization: `Basic ${Buffer.from(`${USUARIO}:${PASSWORD}`).toString('base64')}`,
                'Content-Type': 'application/json',
            },
            body: '{}',
        })
        const ip = ipDispersa(Number(i))
        // Con la interfaz de su sesión: el CHR cliente tiene 210 rutas a la .254 y, sin ella, la ida saldría por
        // la sesión de otro (la cola dinámica es por interfaz y no la contaría)
        rosCliente(
            `/ping 10.79.255.254 src-address=${ip} interface=${usuario(Number(i))} count=20 size=1000 interval=0.05`,
        )
        const tabla = await colas()
        for (const n of nombres) {
            const c = tabla.find((x) => x.name === n)
            console.log(`[chr] tráfico de ${usuario(Number(i))} (${ip}) en ${n}: bytes ${c?.bytes}`)
            const [subida, bajada] = (c?.bytes ?? '0/0').split('/').map(Number)
            assert.isAbove(subida!, 0, `${n} no contó la subida de ${ip}`)
            assert.isAbove(bajada!, 0, `${n} no contó la bajada de ${ip}`)
        }
    }

    async function sinTargetsGrandes(assert: any) {
        for (const c of await colas()) {
            assert.isAtMost(elementos(c.target).length, MAX_ELEMENTOS_TARGET, c.name)
        }
    }

    test('jerarquico sin RADIUS: 120 → 210 clientes PPPoE reales, grupos sin desconectar a nadie', async ({
        client,
        assert,
    }) => {
        const router = await db.from('network.routers').where('id', routerId).firstOrFail()
        const e = (aplicacion: string) => ({
            aplicacion,
            padre: 'jerarquico',
            tipo_cola: 'default',
            extras: { rafaga: true, prioridad: true, garantizado: true, excluir_fasttrack: true, qos: false },
        })
        await estado(
            client
                .post(`/api/v1/routers/${routerId}/cambiar-estrategia-velocidad`)
                .bearerToken(token)
                .json({
                    version: router.version,
                    estrategia_velocidad: {
                        pppoe: e('perfil_ppp'),
                        ip_estatica: e('cola_simple'),
                        dhcp_fija: e('cola_simple'),
                    },
                    reconectar: false,
                }),
            200,
        )

        // 1. 120 clientes: un solo padre argosisp-plan-<id>
        await servicios(0, PRIMEROS)
        const r1 = await reconciliar()
        console.log(
            '[chr] reconciliación 1 (120 servicios):',
            JSON.stringify({
                errores: r1.errores,
                errores_velocidad: r1.errores_velocidad,
                errores_secrets: r1.errores_secrets,
            }),
        )
        assert.isEmpty(r1.errores_velocidad)
        await conectar(0, PRIMEROS)
        await sondear()
        const r2 = await reconciliar()
        assert.isEmpty(r2.errores_velocidad)
        const tabla2 = await colas()
        const padreUnico = tabla2.find((c) => c.name === `argosisp-plan-${planId}`)
        assert.isDefined(padreUnico)
        console.log(
            '[chr] padre único:',
            padreUnico!.name,
            'parent',
            padreUnico!.parent,
            'elementos',
            elementos(padreUnico!.target).length,
        )
        const antes = await activas()
        assert.equal(antes.size, PRIMEROS)

        // 2. Llegan 90 más (con el perfil plan-<id>: aún no hay grupos) y conectan bajo el padre único: 210
        //    sesiones dispersas no caben en su target. Se parte en grupos; las 210 siguen bajo el padre
        //    anterior (heredado), que cubre las redes del router y va al final de la lista.
        await servicios(PRIMEROS, TOTAL)
        await reconciliar()
        await conectar(PRIMEROS, TOTAL)
        const antes2 = await activas()
        assert.equal(antes2.size, TOTAL)
        await sondear()
        const r3 = await reconciliar()
        console.log(
            '[chr] reconciliación 3 (210 sesiones):',
            JSON.stringify({
                errores: r3.errores,
                errores_velocidad: r3.errores_velocidad,
                avisos: r3.avisos.filter((a) => /grupo|argosisp-router|siguen bajo/.test(a)),
                movidos: r3.correcciones.filter((c) => c.accion === 'movido'),
            }),
        )
        assert.isEmpty(r3.errores)
        assert.isEmpty(r3.errores_velocidad)
        const grupos = await gruposDb()
        assert.equal(grupos.size, TOTAL)
        const ks = [...new Set(grupos.values())].sort()
        assert.isAtLeast(ks.length, 2)
        const tabla3 = await colas()
        for (const k of ks) {
            const g = tabla3.find((c) => c.name === `argosisp-plan-${planId}-g${k}`)!
            assert.isDefined(g, `argosisp-plan-${planId}-g${k}`)
            assert.equal(g.parent, 'argosisp-router')
        }
        const techo = tabla3.find((c) => c.name === 'argosisp-router')!
        console.log('[chr] argosisp-router target:', techo.target)
        assert.include(elementos(techo.target), '10.79.0.0/16')
        const estaticas3 = tabla3.filter((c) => c.dynamic !== 'true')
        const heredado = estaticas3.find((c) => c.name === `argosisp-plan-${planId}`)!
        console.log(
            '[chr] heredado:',
            heredado.name,
            'target',
            heredado.target,
            'max-limit',
            heredado['max-limit'],
        )
        assert.include(elementos(heredado.target), '10.79.0.0/16')
        assert.equal(estaticas3[estaticas3.length - 1]!.name, heredado.name)
        // Nadie se desconectó y las 210 siguen bajo el heredado
        const tras = await activas()
        for (const [u, sid] of antes2) assert.equal(tras.get(u), sid, `${u} se desconectó`)
        const din3 = tabla3.filter(
            (c) => c.dynamic === 'true' && c.name?.startsWith(`<pppoe-chr-${routerId}-`),
        )
        assert.lengthOf(din3, TOTAL)
        assert.isTrue(din3.every((c) => c.parent === `argosisp-plan-${planId}`))
        // Los secrets ya apuntan a su grupo
        const todosSecrets = await rest('/ppp/secret')
        const secrets = todosSecrets.filter((s) => s.name?.startsWith(`chr-${routerId}-`))
        assert.lengthOf(secrets, TOTAL)
        for (const s of secrets) assert.equal(s.profile, `plan-${planId}-g${grupos.get(s.name!)}`, s.name)
        await sinTargetsGrandes(assert)
        // Una sesión que conectó después de escribirse el target viejo (fuera de él) ahora se cuenta
        await contar(
            `${PRIMEROS + 5}`,
            [`<pppoe-${usuario(PRIMEROS + 5)}>`, heredado.name!, 'argosisp-router'],
            assert,
        )

        // 3. Reconectan todas: entran a su grupo y el heredado se borra
        rosCliente(
            `:foreach c in=[/interface pppoe-client find where name~"^chr-${routerId}-"] do={/interface pppoe-client disable $c}`,
        )
        await new Promise((r) => setTimeout(r, 5000))
        rosCliente(
            `:foreach c in=[/interface pppoe-client find where name~"^chr-${routerId}-"] do={/interface pppoe-client enable $c}`,
        )
        await esperarActivas(TOTAL)
        const tabla4 = await colas()
        for (let i = 0; i < TOTAL; i++) {
            const din = tabla4.find((c) => c.name === `<pppoe-${usuario(i)}>`)!
            assert.equal(din.parent, `argosisp-plan-${planId}-g${grupos.get(usuario(i))}`, usuario(i))
        }
        await sondear()
        const r5 = await reconciliar()
        assert.isEmpty(r5.errores_velocidad)
        const tabla5 = await colas()
        assert.isUndefined(tabla5.find((c) => c.name === `argosisp-plan-${planId}`))
        for (const k of ks) {
            const g = tabla5.find((c) => c.name === `argosisp-plan-${planId}-g${k}`)!
            const n = [...grupos.values()].filter((x) => x === k).length
            console.log(
                '[chr]',
                g.name,
                'servicios',
                n,
                'target',
                elementos(g.target).length,
                'elementos, max-limit',
                g['max-limit'],
            )
            assert.isAtMost(elementos(g.target).length, MAX_ELEMENTOS_TARGET)
        }
        await sinTargetsGrandes(assert)
        // Punto 1: el tráfico de un cliente de un grupo se cuenta en su cola, en su grupo y en argosisp-router
        const k0 = grupos.get(usuario(7))!
        await contar(
            '7',
            [`<pppoe-${usuario(7)}>`, `argosisp-plan-${planId}-g${k0}`, 'argosisp-router'],
            assert,
        )
        // Otra pasada no escribe nada
        const r6 = await reconciliar()
        console.log('[chr] reconciliación 6 correcciones:', JSON.stringify(r6.correcciones))
        assert.isEmpty(r6.correcciones)

        // 4. Una cola de servicio sin padre detrás de argosisp-router se lleva antes de él (REST real)
        await fetch(`${URL_CHR}/rest/queue/simple`, {
            method: 'PUT',
            headers: {
                Authorization: `Basic ${Buffer.from(`${USUARIO}:${PASSWORD}`).toString('base64')}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                name: 'argosisp-servicio-999999',
                target: '10.79.200.2/32',
                'max-limit': '64k/64k',
                comment: 'argosisp:servicio:999999',
            }),
        })
        const real = OPCIONES.clientes!((await routerDispatcher(routerId))!.api)
        const movidos = await ordenarColasSueltas(real, {})
        console.log('[chr] sueltas movidas:', JSON.stringify(movidos))
        const tablaFin = await colas()
        const est = tablaFin.filter((c) => c.dynamic !== 'true')
        const iS = est.findIndex((c) => c.comment === 'argosisp:servicio:999999')
        const iR = est.findIndex((c) => c.comment === 'argosisp:router')
        assert.isBelow(iS, iR)
        assert.isEmpty(await ordenarColasSueltas(real, {}))
        await real.borrarPor('/queue/simple', { comment: 'argosisp:servicio:999999' }, {})
    }).timeout(3_600_000)
})
