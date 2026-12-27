import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearRouterFila, crearServicioFila, ipUnica, redUnica } from '#tests/core/fabricas'

/**
 * `GET /routers/estado-red` (rendimiento, pedido para la lista de routers de A4): conteos de
 * sesiones y ocupación IPv4 de una página de routers en una sola llamada, con el alcance de
 * `routers.ver` para los routers y el de `sesiones.ver` para los conteos.
 */

interface Fila {
    router_id: number
    sesiones: { servicios: number; con_sesion_activa: number; sesiones_activas: number } | null
    ocupacion_ipv4: { total: number; asignadas: number; libres: number; porcentaje: number }
    redes_ipv4: Array<{ id: number; cidr: string; uso: string; ocupacion: { total: number } }>
}

async function sesion(servicioId: number | null, routerId: number, nasIp: string, abierta = true) {
    await db.table('network.sesiones').insert({
        servicio_id: servicioId,
        router_id: routerId,
        nas_ip: nasIp,
        acct_session_id: unico('ses'),
        user_ppp: unico('ppp'),
        inicio: new Date(Date.now() - 3_600_000),
        fin: abierta ? null : new Date(),
        causa_fin: abierta ? null : 'User-Request',
    })
}

async function servicio(routerId: number, datos: Record<string, unknown> = {}) {
    return crearServicioFila({
        cliente_id: await crearClienteFila(),
        router_id: routerId,
        ipv6_modo: 'ninguno',
        ...datos,
    })
}

async function escenario() {
    const nasIp = ipUnica()
    const routerId = await crearRouterFila({ nas_ip: nasIp })
    const cidr = redUnica()
    await db
        .table('network.redes_ipv4')
        .insert({ router_id: routerId, cidr, gateway: cidr.replace('.0/24', '.1'), tipo: 'estatico' })
    const gestion = redUnica()
    await db
        .table('network.redes_ipv4')
        .insert({ router_id: routerId, cidr: gestion, tipo: 'estatico', gestion: true })
    const conectado = await servicio(routerId)
    await sesion(conectado, routerId, nasIp)
    const desconectado = await servicio(routerId)
    await sesion(desconectado, routerId, nasIp, false)
    await servicio(routerId, { estado: 'retirado' })
    await sesion(null, routerId, nasIp) // user_ppp desconocido
    return { routerId, cidr, gestion }
}

async function leerTodo(client: any, token: string): Promise<Map<number, Fila>> {
    const filas = new Map<number, Fila>()
    let cursor: string | null = null
    do {
        const r = await estado(
            client
                .get('/api/v1/routers/estado-red')
                .qs({ limit: 200, ...(cursor ? { cursor } : {}) })
                .bearerToken(token),
            200,
        )
        const cuerpo = r.body() as { data: Fila[]; nextCursor: string | null }
        for (const f of cuerpo.data) filas.set(f.router_id, f)
        cursor = cuerpo.nextCursor
    } while (cursor)
    return filas
}

test.group('network · estado de red de los routers en una llamada', () => {
    test('mismas cifras que resumen-sesiones y direccionamiento', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const { routerId, cidr, gestion } = await escenario()

        const todo = await leerTodo(client, token)
        const fila = todo.get(routerId)!
        assert.deepEqual(fila.sesiones, { servicios: 2, con_sesion_activa: 1, sesiones_activas: 2 })
        assert.deepEqual(
            fila.redes_ipv4.map((r) => [r.cidr, r.uso]).sort(),
            [
                [cidr, 'clientes'],
                [gestion, 'gestion'],
            ].sort(),
        )

        const respuestaResumen = await estado(
            client
                .get(`/api/v1/routers/${routerId}/resumen-sesiones`)
                .qs({ desde: new Date().toISOString() })
                .bearerToken(token),
            200,
        )
        const resumen = respuestaResumen.body() as Record<string, number>
        assert.equal(fila.sesiones!.servicios, resumen.servicios)
        assert.equal(fila.sesiones!.con_sesion_activa, resumen.con_sesion_activa)
        assert.equal(fila.sesiones!.sesiones_activas, resumen.sesiones_activas)

        const respuestaDir = await estado(
            client.get(`/api/v1/routers/${routerId}/direccionamiento`).bearerToken(token),
            200,
        )
        const direccionamiento = respuestaDir.body() as { ocupacion: { ipv4: unknown } }
        assert.deepEqual(fila.ocupacion_ipv4, direccionamiento.ocupacion.ipv4)
    })

    test('alcance: solo los routers de routers.ver; sesiones null sin sesiones.ver', async ({
        client,
        assert,
    }) => {
        const { routerId } = await escenario()
        const { routerId: otro } = await escenario()

        // Técnico acotado al primer router: no ve el otro.
        const { usuario, token: acotado } = await usuarioConRoles([])
        const tecnico = (await db.from('core.roles').where('nombre', 'tecnico').select('id').first()) as {
            id: number
        }
        await db.table('core.usuarios_roles').insert({
            usuario_id: usuario.id,
            role_id: tecnico.id,
            alcance_tipo: 'router',
            alcance_id: routerId,
        })
        const visibles = await leerTodo(client, acotado)
        assert.deepEqual([...visibles.keys()], [routerId])
        assert.isNotNull(visibles.get(routerId)!.sesiones)

        // Rol con routers.ver y sin sesiones.ver: ocupación sí, sesiones null.
        const [rol] = (await db
            .table('core.roles')
            .insert({ nombre: unico('solo_routers'), descripcion: 'Solo ver routers' })
            .returning('id')) as Array<{ id: number }>
        await db.rawQuery(
            `INSERT INTO core.roles_permisos (role_id, permiso_id) SELECT ?, id FROM core.permisos WHERE nombre = 'routers.ver'`,
            [rol!.id],
        )
        const { usuario: lector, token: tokenLector } = await usuarioConRoles([])
        await db.table('core.usuarios_roles').insert({ usuario_id: lector.id, role_id: rol!.id })
        const deLector = await leerTodo(client, tokenLector)
        const sinSesiones = deLector.get(otro)!
        assert.isNull(sinSesiones.sesiones)
        assert.isAbove(sinSesiones.ocupacion_ipv4.total, 0)

        const { token: sinPermiso } = await usuarioConRoles([])
        await estado(client.get('/api/v1/routers/estado-red').bearerToken(sinPermiso), 403)
    })
})
