import { randomUUID } from 'node:crypto'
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
import { MAXIMA_DURACION_S, parsearRegistro, RegistroInvalido } from '#network/sesiones/registro'

/**
 * Auditoría de seguridad dic-2026 (`docs/seguridad/auditoria-2026-12/radius.md`).
 * RADIUS-5: sesiones, resumen del router y eventos de red respetan la empresa del usuario.
 * RADIUS-6: el job de accounting no acepta identificadores ni duraciones imposibles.
 */

async function usuarioDeEmpresa1(roles: string[]) {
    const u = await usuarioConRoles(roles)
    await db.from('core.usuarios').where('id', u.usuario.id).update({ alcance_global: false })
    await db.table('core.usuarios_empresas').insert({ usuario_id: u.usuario.id, empresa_id: 1 })
    return u
}

/** Un router compartido con un servicio de la empresa 1 y otro de otra empresa, cada uno con su sesión abierta. */
async function escenario() {
    const otra = await crearEmpresaFila()
    const nasIp = ipUnica()
    const routerId = await crearRouterFila({ nas_ip: nasIp })
    const propio = await crearServicioFila({
        cliente_id: await crearClienteFila(),
        router_id: routerId,
        empresa_id: 1,
    })
    const ajeno = await crearServicioFila({
        cliente_id: await crearClienteFila(),
        router_id: routerId,
        empresa_id: otra,
    })
    const sesion = async (servicioId: number | null) => {
        const [fila] = (await db
            .table('network.sesiones')
            .insert({
                servicio_id: servicioId,
                router_id: routerId,
                nas_ip: nasIp,
                acct_session_id: unico('ses'),
                user_ppp: unico('ppp'),
                inicio: new Date(),
            })
            .returning('id')) as Array<{ id: number }>
        return Number(fila!.id)
    }
    const sesionPropia = await sesion(propio)
    const sesionAjena = await sesion(ajeno)
    // Fila de audit.red de cada servicio (como las que deja coa).
    for (const servicioId of [propio, ajeno]) {
        await db.table('audit.red').insert({
            tipo: 'disconnect',
            router_id: routerId,
            servicio_id: servicioId,
            comando: JSON.stringify({ nas_ip: nasIp, prueba: 'seguridad' }),
            respuesta: JSON.stringify({ resultado: 'ack' }),
            ok: true,
        })
    }
    return { otra, routerId, propio, ajeno, sesionPropia, sesionAjena }
}

test.group('network · seguridad · RADIUS-5 multiempresa en sesiones', (group) => {
    group.each.teardown(() => soloEmpresaPrincipal())

    test('GET /sesiones: un usuario de la empresa 1 no ve las sesiones de otra empresa', async ({
        client,
        assert,
    }) => {
        const e = await escenario()
        const { token } = await usuarioDeEmpresa1(['admin'])
        const r = await estado(
            client.get(`/api/v1/sesiones?router_id=${e.routerId}&limit=100`).bearerToken(token),
            200,
        )
        const ids = (r.body().data as Array<{ id: number }>).map((s) => s.id)
        assert.include(ids, e.sesionPropia)
        assert.notInclude(ids, e.sesionAjena)

        // Con alcance global se ven las dos (sin X-Empresa-Id: todas las suyas).
        const global = await usuarioConRoles(['admin'])
        const todas = await estado(
            client.get(`/api/v1/sesiones?router_id=${e.routerId}&limit=100`).bearerToken(global.token),
            200,
        )
        const idsGlobal = (todas.body().data as Array<{ id: number }>).map((s) => s.id)
        assert.includeMembers(idsGlobal, [e.sesionPropia, e.sesionAjena])
    })

    test('POST /sesiones/:id/desconectar: 403 con la sesión de otra empresa, 202 con la propia', async ({
        client,
        assert,
    }) => {
        const e = await escenario()
        const { token } = await usuarioDeEmpresa1(['admin'])
        await estado(
            client
                .post(`/api/v1/sesiones/${e.sesionAjena}/desconectar`)
                .bearerToken(token)
                .header('Idempotency-Key', randomUUID())
                .json({ motivo: 'prueba de seguridad' }),
            403,
        )
        const solicitudes = await db
            .from('audit.outbox')
            .where('evento', 'sesion.desconexion_solicitada')
            .whereRaw(`(payload->>'sesion_id')::bigint = ?`, [e.sesionAjena])
        assert.lengthOf(solicitudes, 0)

        await estado(
            client
                .post(`/api/v1/sesiones/${e.sesionPropia}/desconectar`)
                .bearerToken(token)
                .header('Idempotency-Key', randomUUID())
                .json({ motivo: 'prueba de seguridad' }),
            202,
        )
    })

    test('GET /routers/:id/resumen-sesiones y GET /red/eventos: sin datos de otra empresa', async ({
        client,
        assert,
    }) => {
        const e = await escenario()
        const { token } = await usuarioDeEmpresa1(['admin'])
        const resumen = await estado(
            client
                .get(`/api/v1/routers/${e.routerId}/resumen-sesiones?desde=2000-01-01T00:00:00Z`)
                .bearerToken(token),
            200,
        )
        assert.equal(resumen.body().servicios, 1)

        const eventos = await estado(
            client.get(`/api/v1/red/eventos?router_id=${e.routerId}&limit=100`).bearerToken(token),
            200,
        )
        const servicios = (eventos.body().data as Array<{ servicio_id: number | null }>).map(
            (f) => f.servicio_id,
        )
        assert.include(servicios, e.propio)
        assert.notInclude(servicios, e.ajeno)
    })
})

test.group('network · seguridad · RADIUS-6 job de accounting acotado', () => {
    const base = {
        tipo: 'Start',
        nas_ip: '192.0.2.10',
        acct_session_id: '81a00001',
        user_ppp: 'cliente1',
        ipv4: null,
        prefijo_enlace_v6: null,
        prefijo_delegado_v6: null,
        bytes_in: '0',
        bytes_out: '0',
        duracion_s: 10,
        causa_fin: null,
        evento_en: '2026-12-25T00:00:00.000Z',
    }

    test('acepta lo que manda aaa', ({ assert }) => {
        assert.equal(parsearRegistro(base).acct_session_id, '81a00001')
        assert.equal(parsearRegistro({ ...base, user_ppp: 'u'.repeat(253) }).user_ppp.length, 253)
        assert.equal(
            parsearRegistro({ ...base, duracion_s: MAXIMA_DURACION_S }).duracion_s,
            MAXIMA_DURACION_S,
        )
    })

    test('rechaza identificadores de más de 253 bytes, con control o duraciones imposibles', ({ assert }) => {
        for (const malo of [
            { acct_session_id: 's'.repeat(5000) },
            { user_ppp: 'u'.repeat(254) },
            { user_ppp: 'a\nb' },
            { duracion_s: MAXIMA_DURACION_S + 1 },
            { duracion_s: 1e300 },
            { evento_en: `2026-12-25T00:00:00Z${' '.repeat(100)}` },
        ]) {
            assert.throws(() => parsearRegistro({ ...base, ...malo }), RegistroInvalido)
        }
    })
})
