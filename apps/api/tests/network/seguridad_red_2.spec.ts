import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import {
    crearClienteFila,
    crearEmpresaFila,
    crearRouterFila,
    crearServicioFila,
    ipUnica,
} from '#tests/core/fabricas'
import { claveAaa, publicarAaa, registrosAaaPorServicio } from '#core/aaa'
import { redis } from '#shared/redis'
import type { RegistroAccounting } from '#network/sesiones/registro'
import { procesarAccounting, procesarJob } from '#network/sesiones/cola'
import { conexionDeRouter, RouterDestinoProhibido, RouterSinCredenciales } from '#network/routeros/router'
import { fijarEsperaReintentos, llamar } from '#integraciones/equipos/http'
import { cifrar } from '#shared/cifrado'
import { nasDistintos } from '#network/sesiones/nas_distintos'

/** `RADIUS_NAS_MODO` del grupo; se restaura al terminar cada prueba. */
function conModoNas(modo: 'registrar' | 'rechazar' | undefined) {
    const previo = process.env.RADIUS_NAS_MODO
    if (modo === undefined) delete process.env.RADIUS_NAS_MODO
    else process.env.RADIUS_NAS_MODO = modo
    return () => {
        if (previo === undefined) delete process.env.RADIUS_NAS_MODO
        else process.env.RADIUS_NAS_MODO = previo
    }
}

/**
 * Auditoría de seguridad dic-2026, segunda ronda (`docs/seguridad/auditoria-2026-12/radius.md`):
 * - RADIUS-9: un NAS solo manda accounting (y autoriza, en `services/aaa`) por sus propios `user_ppp`;
 *   `permitir_otros_nas` por router; el Access-Reject y el accounting ignorado quedan en `audit.red`.
 * - INF-12 (resto): `audit.red.empresa_id` en las llamadas a SmartOLT y al ACS sin servicio.
 * - `destino_seguro` en la URL REST del router, al guardar y al conectar.
 */

async function usuarioDeEmpresa1(roles: string[]) {
    const u = await usuarioConRoles(roles)
    await db.from('core.usuarios').where('id', u.usuario.id).update({ alcance_global: false })
    await db.table('core.usuarios_empresas').insert({ usuario_id: u.usuario.id, empresa_id: 1 })
    return u
}

/** Dos routers RADIUS; el servicio es del router A. */
async function escenarioNas(datosA: Record<string, unknown> = {}) {
    const nasA = ipUnica()
    const nasB = ipUnica()
    const routerA = await crearRouterFila({ nas_ip: nasA, ...datosA })
    const routerB = await crearRouterFila({ nas_ip: nasB })
    const userPpp = unico('ppp')
    const servicioId = await crearServicioFila({
        cliente_id: await crearClienteFila(),
        router_id: routerA,
        user_ppp: userPpp,
        empresa_id: 1,
    })
    return { nasA, nasB, routerA, routerB, userPpp, servicioId }
}

function acct(parcial: Partial<RegistroAccounting> & Pick<RegistroAccounting, 'nas_ip' | 'user_ppp'>) {
    return {
        tipo: 'Start',
        acct_session_id: unico('ses'),
        ipv4: null,
        prefijo_enlace_v6: null,
        prefijo_delegado_v6: null,
        bytes_in: '0',
        bytes_out: '0',
        duracion_s: null,
        causa_fin: null,
        evento_en: new Date().toISOString(),
        ...parcial,
    } as RegistroAccounting
}

async function filasRadius(servicioOUsuario: { servicioId?: number; userPpp: string }) {
    return (await db
        .from('audit.red')
        .where('tipo', 'radius')
        .whereRaw(`comando->>'user_ppp' = ?`, [servicioOUsuario.userPpp])
        .select('router_id', 'servicio_id', 'empresa_id', 'comando', 'respuesta', 'ok')) as Array<{
        router_id: number | string
        servicio_id: number | string | null
        empresa_id: number | string | null
        comando: Record<string, unknown>
        respuesta: Record<string, unknown>
        ok: boolean
    }>
}

test.group('network · seguridad · RADIUS-9 accounting solo del NAS del servicio (modo rechazar)', (group) => {
    group.each.setup(() => conModoNas('rechazar'))
    group.each.teardown(() => soloEmpresaPrincipal())

    test('Start desde otro NAS registrado: se ignora (sin sesión) y queda en audit.red', async ({
        assert,
    }) => {
        const e = await escenarioNas()
        const r = acct({ nas_ip: e.nasB, user_ppp: e.userPpp, nas_router_id: e.routerB })
        const resultado = (await procesarAccounting(r, unico('req'))) as { efecto: string }
        assert.equal(resultado.efecto, 'ignorada')
        const sesiones = await db.from('network.sesiones').where('user_ppp', e.userPpp)
        assert.lengthOf(sesiones, 0)
        const filas = await filasRadius(e)
        assert.lengthOf(filas, 1)
        assert.equal(Number(filas[0]!.router_id), e.routerB)
        assert.equal(Number(filas[0]!.servicio_id), e.servicioId)
        assert.equal(Number(filas[0]!.empresa_id), 1)
        assert.isFalse(filas[0]!.ok)
        assert.equal(filas[0]!.respuesta.motivo, 'nas_distinto')
        assert.equal(filas[0]!.comando.router_dueno_id, e.routerA)

        // Interim y Stop del mismo NAS: también se ignoran (sin más filas de audit.red)
        for (const tipo of ['Interim-Update', 'Stop'] as const) {
            const otro = (await procesarAccounting({ ...r, tipo }, unico('req'))) as { efecto: string }
            assert.equal(otro.efecto, 'ignorada', tipo)
        }
        assert.lengthOf(await db.from('network.sesiones').where('user_ppp', e.userPpp), 0)
        assert.lengthOf(await filasRadius(e), 1)
    })

    test('desde su propio router, o sin nas_router_id (clientes fijos), se abre la sesión', async ({
        assert,
    }) => {
        const e = await escenarioNas()
        const propio = (await procesarAccounting(
            acct({ nas_ip: e.nasA, user_ppp: e.userPpp, nas_router_id: e.routerA }),
            unico('req'),
        )) as { efecto: string }
        assert.equal(propio.efecto, 'abierta')
        const sinCabecera = (await procesarAccounting(
            acct({ nas_ip: e.nasB, user_ppp: e.userPpp }),
            unico('req'),
        )) as { efecto: string }
        assert.equal(sinCabecera.efecto, 'abierta')
        assert.lengthOf(await filasRadius(e), 0)
    })

    test('con permitir_otros_nas en el router del servicio, otro NAS sí abre la sesión', async ({
        assert,
    }) => {
        const e = await escenarioNas({ permitir_otros_nas: true })
        const r = (await procesarAccounting(
            acct({ nas_ip: e.nasB, user_ppp: e.userPpp, nas_router_id: e.routerB }),
            unico('req'),
        )) as { efecto: string }
        assert.equal(r.efecto, 'abierta')
    })

    test('nas_ip ajena: un NAS no cierra las sesiones de otro con un Accounting-On falsificado', async ({
        assert,
    }) => {
        const e = await escenarioNas()
        await procesarAccounting(
            acct({ nas_ip: e.nasA, user_ppp: e.userPpp, nas_router_id: e.routerA }),
            unico('req'),
        )
        const resultado = (await procesarAccounting(
            acct({
                tipo: 'Accounting-On',
                nas_ip: e.nasA,
                user_ppp: '',
                acct_session_id: '',
                nas_router_id: e.routerB,
            }),
            unico('req'),
        )) as { cerradas: number[]; ignorado?: string }
        assert.deepEqual(resultado.cerradas, [])
        assert.equal(resultado.ignorado, 'nas_ip_ajena')
        const abiertas = await db.from('network.sesiones').where('user_ppp', e.userPpp).whereNull('fin')
        assert.lengthOf(abiertas, 1)
        const fila = await db
            .from('audit.red')
            .where({ tipo: 'radius', router_id: e.routerB })
            .whereRaw(`respuesta->>'motivo' = 'nas_ip_ajena'`)
            .first()
        assert.isNotNull(fila)
    })

    test('job nas_distinto de aaa: audit.red tras comprobarlo en Postgres; si ya es su router, nada', async ({
        assert,
    }) => {
        const e = await escenarioNas()
        const job = (nasRouterId: number, n: number) => ({
            id: `nas_distinto-${n}`,
            name: 'nas_distinto',
            attemptsMade: 0,
            data: {
                tipo: 'nas_distinto',
                user_ppp: e.userPpp,
                nas_ip: e.nasB,
                nas_router_id: nasRouterId,
                servicio_id: e.servicioId,
                router_id: e.routerA,
                evento_en: new Date().toISOString(),
                request_id: unico('rad'),
            },
        })
        await procesarJob(job(e.routerB, 1))
        const filas = await filasRadius(e)
        assert.lengthOf(filas, 1)
        assert.equal(filas[0]!.respuesta.resultado, 'Access-Reject')
        assert.equal(filas[0]!.respuesta.motivo, 'nas_distinto')
        assert.equal(filas[0]!.comando.operacion, 'access-request')
        // El servicio se movió al router B antes de que corriera el job: ya no es ajeno
        await db.from('core.servicios').where('id', e.servicioId).update({ router_id: e.routerB })
        await procesarJob(job(e.routerB, 2))
        assert.lengthOf(await filasRadius(e), 1)
        // Un job mal formado no se reintenta
        await assert.rejects(() =>
            procesarJob({ id: 'x', name: 'nas_distinto', attemptsMade: 0, data: { user_ppp: 'u' } }),
        )
    })
})

test.group('network · seguridad · RADIUS-9 modo registrar (instalaciones existentes)', (group) => {
    group.each.setup(() => conModoNas('registrar'))
    group.each.teardown(() => soloEmpresaPrincipal())

    test('Start, Interim y Stop de otro NAS se procesan igual; el Start deja la fila con modo registrar', async ({
        assert,
    }) => {
        const e = await escenarioNas()
        const r = acct({ nas_ip: e.nasB, user_ppp: e.userPpp, nas_router_id: e.routerB })
        const inicio = (await procesarAccounting(r, unico('req'))) as { efecto: string }
        assert.equal(inicio.efecto, 'abierta')
        const filas = await filasRadius(e)
        assert.lengthOf(filas, 1)
        assert.equal(filas[0]!.respuesta.motivo, 'nas_distinto')
        assert.equal(filas[0]!.respuesta.modo, 'registrar')
        assert.equal(filas[0]!.respuesta.resultado, 'registrado')
        const interim = (await procesarAccounting(
            { ...r, tipo: 'Interim-Update', bytes_in: '10' },
            unico('req'),
        )) as { efecto: string }
        assert.notEqual(interim.efecto, 'ignorada')
        const fin = (await procesarAccounting({ ...r, tipo: 'Stop' }, unico('req'))) as { efecto: string }
        assert.equal(fin.efecto, 'cerrada')
        assert.lengthOf(await filasRadius(e), 1)
    })

    test('nas_ip ajena se ignora también en modo registrar (Accounting-On y Stop falsificados)', async ({
        assert,
    }) => {
        const e = await escenarioNas()
        const propio = acct({ nas_ip: e.nasA, user_ppp: e.userPpp, nas_router_id: e.routerA })
        await procesarAccounting(propio, unico('req'))
        const on = (await procesarAccounting(
            acct({
                tipo: 'Accounting-On',
                nas_ip: e.nasA,
                user_ppp: '',
                acct_session_id: '',
                nas_router_id: e.routerB,
            }),
            unico('req'),
        )) as { cerradas: number[]; ignorado?: string }
        assert.deepEqual(on.cerradas, [])
        const stop = (await procesarAccounting(
            { ...propio, tipo: 'Stop', nas_router_id: e.routerB },
            unico('req'),
        )) as { efecto: string }
        assert.equal(stop.efecto, 'ignorada')
        assert.lengthOf(await db.from('network.sesiones').where('user_ppp', e.userPpp).whereNull('fin'), 1)
        const fila = await db
            .from('audit.red')
            .where({ tipo: 'radius', router_id: e.routerB })
            .whereRaw(`respuesta->>'motivo' = 'nas_ip_ajena'`)
            .first()
        assert.equal(fila.respuesta.resultado, 'ignorado')
        assert.equal(fila.respuesta.modo, 'registrar')
    })

    test('sin RADIUS_NAS_MODO el modo es registrar (nunca corta al actualizar)', async ({ assert }) => {
        const restaurar = conModoNas(undefined)
        try {
            const e = await escenarioNas()
            const r = (await procesarAccounting(
                acct({ nas_ip: e.nasB, user_ppp: e.userPpp, nas_router_id: e.routerB }),
                unico('req'),
            )) as { efecto: string }
            assert.equal(r.efecto, 'abierta')
        } finally {
            restaurar()
        }
    })

    test('job nas_distinto de un aaa en modo registrar: la fila dice registrado y modo registrar', async ({
        assert,
    }) => {
        const e = await escenarioNas()
        await procesarJob({
            id: 'nas_distinto-registrar',
            name: 'nas_distinto',
            attemptsMade: 0,
            data: {
                tipo: 'nas_distinto',
                user_ppp: e.userPpp,
                nas_ip: e.nasB,
                nas_router_id: e.routerB,
                servicio_id: e.servicioId,
                router_id: e.routerA,
                evento_en: new Date().toISOString(),
                modo: 'registrar',
            },
        })
        const [fila] = await filasRadius(e)
        assert.equal(fila!.respuesta.resultado, 'registrado')
        assert.equal(fila!.respuesta.modo, 'registrar')
        assert.equal(fila!.comando.operacion, 'access-request')
    })
})

test.group('network · seguridad · RADIUS-9 diagnóstico GET /red/nas-distintos', (group) => {
    group.each.setup(() => conModoNas('registrar'))
    group.each.teardown(() => soloEmpresaPrincipal())

    test('servicios distintos por router en la ventana, con los NAS; empresa y permiso', async ({
        client,
        assert,
    }) => {
        const e = await escenarioNas()
        const otroUsuario = unico('ppp')
        const otroServicio = await crearServicioFila({
            cliente_id: await crearClienteFila(),
            router_id: e.routerA,
            user_ppp: otroUsuario,
            empresa_id: 1,
        })
        // dos Start del mismo servicio y uno de otro, todos por el NAS B
        for (const usuario of [e.userPpp, e.userPpp, otroUsuario]) {
            await procesarAccounting(
                acct({ nas_ip: e.nasB, user_ppp: usuario, nas_router_id: e.routerB }),
                unico('r'),
            )
        }
        // un servicio de otra empresa en el mismo router: el usuario de la empresa 1 no lo ve
        const otra = await crearEmpresaFila()
        const ajenoUsuario = unico('ppp')
        await crearServicioFila({
            cliente_id: await crearClienteFila(),
            router_id: e.routerA,
            user_ppp: ajenoUsuario,
            empresa_id: otra,
        })
        await procesarAccounting(
            acct({ nas_ip: e.nasB, user_ppp: ajenoUsuario, nas_router_id: e.routerB }),
            unico('r'),
        )

        const { token } = await usuarioDeEmpresa1(['admin'])
        const r = await estado(client.get('/api/v1/red/nas-distintos?dias=7').bearerToken(token), 200)
        assert.equal(r.body().modo, 'registrar')
        assert.equal(r.body().dias, 7)
        const fila = (r.body().data as Array<Record<string, unknown>>).find((f) => f.router_id === e.routerA)!
        assert.equal(fila.servicios, 2)
        assert.equal(fila.eventos, 3)
        assert.isFalse(fila.permitir_otros_nas)
        assert.deepEqual(
            (fila.nas as Array<{ router_id: number }>).map((n) => n.router_id),
            [e.routerB],
        )
        void otroServicio

        // con alcance global se cuenta también el de la otra empresa
        const global = await nasDistintos(7, undefined, null)
        assert.equal(global.data.find((f) => f.router_id === e.routerA)!.servicios, 3)
        // fuera de la ventana no cuenta
        const futuro = await nasDistintos(1, undefined, null, new Date(Date.now() + 3 * 24 * 3600 * 1000))
        assert.isUndefined(futuro.data.find((f) => f.router_id === e.routerA))

        // permiso routers.ver y validación de dias
        const sinPermiso = await usuarioConRoles([])
        await estado(client.get('/api/v1/red/nas-distintos').bearerToken(sinPermiso.token), 403)
        await estado(client.get('/api/v1/red/nas-distintos?dias=0').bearerToken(token), 422)
        await estado(client.get('/api/v1/red/nas-distintos?dias=91').bearerToken(token), 422)
    })
})

test.group('network · seguridad · RADIUS-9 permitir_otros_nas en la API y en aaa:user:*', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('el registro AAA lleva permitir_otros_nas y PUT /routers/:id lo cambia y reescribe Redis', async ({
        client,
        assert,
    }) => {
        const e = await escenarioNas()
        const [registro] = await registrosAaaPorServicio([e.servicioId])
        assert.isFalse(registro!.permitir_otros_nas)
        await publicarAaa([e.servicioId])
        assert.isFalse(JSON.parse((await redis().get(claveAaa(e.userPpp)))!).permitir_otros_nas)

        const { token } = await usuarioConRoles(['admin'])
        const antes = await estado(client.get(`/api/v1/routers/${e.routerA}`).bearerToken(token), 200)
        assert.isFalse(antes.body().permitir_otros_nas)
        const editado = await estado(
            client
                .put(`/api/v1/routers/${e.routerA}`)
                .bearerToken(token)
                .json({ version: antes.body().version, permitir_otros_nas: true }),
            200,
        )
        assert.isTrue(editado.body().permitir_otros_nas)
        assert.isTrue(JSON.parse((await redis().get(claveAaa(e.userPpp)))!).permitir_otros_nas)
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'router', entidad_id: e.routerA, campo: 'permitir_otros_nas' })
            .first()
        assert.isNotNull(cambio)
        await redis().del(claveAaa(e.userPpp))
    })

    test('POST /routers acepta permitir_otros_nas (por defecto false) y rechaza un tipo inválido', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const base = { host: ipUnica(), nas_ip: ipUnica() }
        const sin = await estado(
            client
                .post('/api/v1/routers')
                .bearerToken(token)
                .json({ nombre: unico('R'), ...base }),
            201,
        )
        assert.isFalse(sin.body().permitir_otros_nas)
        const con = await estado(
            client
                .post('/api/v1/routers')
                .bearerToken(token)
                .json({
                    nombre: unico('R'),
                    host: ipUnica(),
                    nas_ip: ipUnica(),
                    permitir_otros_nas: true,
                }),
            201,
        )
        assert.isTrue(con.body().permitir_otros_nas)
        await estado(
            client
                .post('/api/v1/routers')
                .bearerToken(token)
                .json({
                    nombre: unico('R'),
                    host: ipUnica(),
                    nas_ip: ipUnica(),
                    permitir_otros_nas: 'si',
                }),
            422,
        )
    })
})

test.group('network · seguridad · INF-12 audit.red de equipos por empresa', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('GET /red/eventos: las filas de SmartOLT/ACS sin servicio se filtran por empresa_id', async ({
        client,
        assert,
    }) => {
        const otra = await crearEmpresaFila()
        const marca = unico('inf12')
        const fila = async (empresaId: number | null) => {
            const [r] = (await db
                .table('audit.red')
                .insert({
                    tipo: 'smartolt',
                    router_id: null,
                    servicio_id: null,
                    empresa_id: empresaId,
                    comando: JSON.stringify({ marca }),
                    respuesta: JSON.stringify({ ok: true }),
                    ok: true,
                })
                .returning('id')) as Array<{ id: number }>
            return Number(r!.id)
        }
        const propia = await fila(1)
        const ajena = await fila(otra)
        const vieja = await fila(null)
        const ids = async (token: string) => {
            const r = await estado(client.get('/api/v1/red/eventos?limit=200').bearerToken(token), 200)
            return (r.body().data as Array<{ id: number }>).map((f) => f.id)
        }
        const { token } = await usuarioDeEmpresa1(['admin'])
        const vistos = await ids(token)
        assert.include(vistos, propia)
        assert.notInclude(vistos, ajena)
        assert.notInclude(vistos, vieja)
        const global = await usuarioConRoles(['admin'])
        assert.includeMembers(await ids(global.token), [propia, ajena, vieja])
    })

    test('GET /red/eventos?tipo=radius filtra los rechazos de RADIUS-9', async ({ client, assert }) => {
        const e = await escenarioNas()
        await procesarAccounting(
            acct({ nas_ip: e.nasB, user_ppp: e.userPpp, nas_router_id: e.routerB }),
            unico('r'),
        )
        const { token } = await usuarioConRoles(['admin'])
        const r = await estado(
            client.get(`/api/v1/red/eventos?tipo=radius&router_id=${e.routerB}`).bearerToken(token),
            200,
        )
        const data = r.body().data as Array<{ tipo: string; servicio_id: number }>
        assert.lengthOf(data, 1)
        assert.equal(data[0]!.tipo, 'radius')
        assert.equal(data[0]!.servicio_id, e.servicioId)
    })

    test('llamar() de equipos guarda la empresa de la instancia en audit.red', async ({ assert }) => {
        const otra = await crearEmpresaFila()
        fijarEsperaReintentos(0)
        const ruta = `/${unico('prueba-inf12')}`
        await assert.rejects(() =>
            llamar({
                sistema: 'genieacs',
                metodo: 'GET',
                base: 'http://127.0.0.1:1',
                ruta,
                empresaId: otra,
                reintentos: 0,
                timeoutMs: 1000,
            }),
        )
        const fila = await db.from('audit.red').whereRaw(`comando->>'ruta' = ?`, [ruta]).first()
        assert.equal(Number(fila.empresa_id), otra)
    })
})

test.group('network · seguridad · destino_seguro en la URL REST del router', (group) => {
    let previo: string | undefined
    let previoIntegraciones: string | undefined
    group.each.setup(() => {
        previo = process.env.ROUTEROS_DESTINO_LOCAL
        process.env.ROUTEROS_DESTINO_LOCAL = 'false'
        // `.env.test` lo enciende para los simulados de integraciones (INF-17); aquí se prueba el control
        previoIntegraciones = process.env.INTEGRACIONES_DESTINO_LOCAL
        delete process.env.INTEGRACIONES_DESTINO_LOCAL
        return () => {
            if (previo === undefined) delete process.env.ROUTEROS_DESTINO_LOCAL
            else process.env.ROUTEROS_DESTINO_LOCAL = previo
            if (previoIntegraciones === undefined) delete process.env.INTEGRACIONES_DESTINO_LOCAL
            else process.env.INTEGRACIONES_DESTINO_LOCAL = previoIntegraciones
        }
    })

    test('al guardar: 422 con loopback, localhost o metadatos; la LAN y http:// siguen permitidos', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const crear = (datos: Record<string, unknown>) =>
            client
                .post('/api/v1/routers')
                .bearerToken(token)
                .json({ nombre: unico('R'), nas_ip: ipUnica(), ...datos })
        for (const [datos, campo] of [
            [{ host: '127.0.0.1' }, 'host'],
            [{ host: 'localhost' }, 'host'],
            [{ host: '10.0.0.9', api_url: 'http://169.254.169.254' }, 'api_url'],
            [{ host: '10.0.0.9', api_url: 'https://[::1]:8443' }, 'api_url'],
            [{ host: 'http://0.0.0.0:80' }, 'host'],
        ] as const) {
            const r = await estado(crear(datos), 422)
            const errores = r.body().errors as Array<{ field: string; rule: string }>
            assert.isTrue(
                errores.some((x) => x.field === campo && x.rule === 'destino_seguro'),
                JSON.stringify(datos),
            )
        }
        const ok = await estado(crear({ host: ipUnica(), api_url: `http://${ipUnica()}:8080` }), 201)

        // Editar: cambiar el host a uno prohibido es 422; editar otra cosa no revisa la URL
        const id = ok.body().id
        await estado(
            client
                .put(`/api/v1/routers/${id}`)
                .bearerToken(token)
                .json({ version: ok.body().version, api_url: 'http://127.0.0.1:8080' }),
            422,
        )
        await estado(
            client
                .put(`/api/v1/routers/${id}`)
                .bearerToken(token)
                .json({ version: ok.body().version, nombre: unico('R') }),
            200,
        )
    })

    test('al conectar: un router guardado con 127.0.0.1 no se contacta (RouterDestinoProhibido)', ({
        assert,
    }) => {
        const clave = Buffer.alloc(32, 7)
        const router = {
            id: 99,
            host: '127.0.0.1',
            api_usuario: 'argos',
            api_password: cifrar('clave', clave),
            api_url: null,
            api_tls_verificar: true,
            api_ca: null,
        }
        assert.throws(() => conexionDeRouter(router, { clave }), RouterDestinoProhibido)
        try {
            conexionDeRouter(router, { clave })
        } catch (error) {
            // los que ya tratan una configuración inservible lo tratan igual
            assert.instanceOf(error, RouterSinCredenciales)
        }
        assert.equal(conexionDeRouter({ ...router, host: '10.1.2.3' }, { clave }).url, 'https://10.1.2.3')
        process.env.ROUTEROS_DESTINO_LOCAL = 'true'
        assert.equal(conexionDeRouter(router, { clave }).url, 'https://127.0.0.1')
    })
})
