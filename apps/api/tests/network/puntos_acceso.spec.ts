import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearPlanFila, crearRouterFila, redUnica } from '#tests/core/fabricas'
import { procesarMovimiento } from '#network/red_acceso/cola_movimientos'
import { marcarPendiente, quitarPendiente } from '#network/routeros/dispatcher'
import { tokenIris } from '#tests/core/ayudas_iris_0100'

/**
 * Puntos de acceso (`contratos/antenas.md`): el puerto PON y la antena con el mismo mecanismo; rango de
 * IPv4 por punto; cambiar el punto de un servicio; mover un punto a otro router (job con historial);
 * IP pública al cambiar de router (decisión del PM, 3 dic 2026).
 */

type Cliente = any

let contadorNas = 0
/** Router con `nas_ip` en 10.251.x.y (fuera de los rangos de las otras suites). */
function router() {
    contadorNas += 1
    return crearRouterFila({ nas_ip: `10.251.${Math.floor(contadorNas / 256) % 256}.${contadorNas % 256}` })
}

/** Red del router: `/24` única, o un trozo `/30`, `/29` de una única. Sin gateway: la 1.ª IP es el gateway. */
async function red(routerId: number, opciones: { mascara?: number; publica?: boolean } = {}) {
    const cidr = redUnica().replace('/24', `/${opciones.mascara ?? 24}`)
    const [fila] = (await db
        .table('network.redes_ipv4')
        .insert({ router_id: routerId, cidr, tipo: 'estatico', publica: opciones.publica ?? false })
        .returning('id')) as Array<{ id: number }>
    return { id: Number(fila!.id), base: cidr.replace(/\.0\/\d+$/, '') }
}

async function crearAntena(
    client: Cliente,
    token: string,
    routerId: number,
    datos: Record<string, unknown> = {},
) {
    const r = await estado(
        client
            .post('/api/v1/antenas')
            .bearerToken(token)
            .json({ router_id: routerId, nombre: unico('Sector'), tipo_antena: 'sectorial', ...datos }),
        201,
    )
    return r.body()
}

async function crearServicio(
    client: Cliente,
    token: string,
    routerId: number,
    datos: Record<string, unknown> = {},
    status = 201,
) {
    const r = await estado(
        client
            .post('/api/v1/servicios')
            .bearerToken(token)
            .json({
                plantilla_facturacion_id: null,
                cliente_id: await crearClienteFila(),
                router_id: routerId,
                plan_id: (datos.plan_id as number | undefined) ?? (await crearPlanFila({ dual_stack: 'v4' })),
                ipv6_modo: 'ninguno',
                ...datos,
            }),
        status,
    )
    return r.body()
}

async function leerFila(tabla: string, id: number) {
    const f = await db.from(tabla).where('id', id).first()
    return f as Record<string, any>
}

async function routerDelServicio(id: number) {
    const f = await leerFila('core.servicios', id)
    return Number(f.router_id)
}

const enRed = (ip: string, base: string) => ip.startsWith(`${base}.`)

const eventos = (evento: string, campo: string, id: number) =>
    db
        .from('audit.outbox')
        .where('evento', evento)
        .whereRaw(`(payload->>'${campo}')::bigint = ?`, [id])
        .orderBy('id') as Promise<Array<{ payload: Record<string, any> }>>

test.group('Puntos de acceso · vista de compatibilidad de los puertos PON', () => {
    test('la vista olt_puertos_pon acepta insert con returning, update, delete y la cascada de la OLT', async ({
        assert,
    }) => {
        const [olt] = (await db
            .table('network.olts')
            .insert({ nombre: unico('OLT') })
            .returning('id')) as Array<{
            id: number
        }>
        const [p] = (await db
            .table('network.olt_puertos_pon')
            .insert({ olt_id: olt!.id, identificador: '0/1/1' })
            .returning('id')) as Array<{ id: number }>
        const fila = await db.from('network.puntos_acceso').where('id', p!.id).first()
        assert.equal(fila.tipo, 'pon')
        await db.from('network.olt_puertos_pon').where('id', p!.id).update({ descripcion: 'x' })
        const editada = await leerFila('network.puntos_acceso', p!.id)
        assert.equal(editada.descripcion, 'x')
        const [p2] = (await db
            .table('network.olt_puertos_pon')
            .insert({ olt_id: olt!.id, identificador: '0/1/2' })
            .returning('id')) as Array<{ id: number }>
        await db.from('network.olt_puertos_pon').where('id', p!.id).delete()
        assert.isNull(await db.from('network.puntos_acceso').where('id', p!.id).first())
        await db.from('network.olts').where('id', olt!.id).delete()
        assert.isNull(await db.from('network.puntos_acceso').where('id', p2!.id).first())
    })

    test('una antena no aparece en la vista de puertos PON', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['tecnico'])
        const antena = await crearAntena(client, token, await router())
        assert.isNull(await db.from('network.olt_puertos_pon').where('id', antena.id).first())
    })
})

test.group('Puntos de acceso · antenas', (group) => {
    let tecnico: string
    group.setup(async () => {
        ;({ token: tecnico } = await usuarioConRoles(['tecnico']))
    })

    test('crear con rango, listar con ocupación, duplicados y una red para un solo punto', async ({
        client,
        assert,
    }) => {
        const routerId = await router()
        const r1 = await red(routerId, { mascara: 29 })
        const antena = await crearAntena(client, tecnico, routerId, {
            nombre: 'Cerro Norte S1',
            marca: 'Ubiquiti',
            modelo: 'Rocket 5AC',
            azimut_grados: 120,
            frecuencia_mhz: 5800,
            ip_gestion: '10.9.9.2',
            coordenadas: '14.6349,-90.5069',
            redes_ipv4_ids: [r1.id],
        })
        assert.equal(antena.tipo, 'antena')
        assert.equal(antena.etiqueta, 'Cerro Norte S1')
        assert.containsSubset(antena.antena, {
            marca: 'Ubiquiti',
            azimut_grados: 120,
            ip_gestion: '10.9.9.2',
        })
        assert.deepEqual(
            antena.redes_ipv4.map((r: { id: number }) => r.id),
            [r1.id],
        )
        // /29: 6 utilizables, la primera es el gateway derivado → 5 libres
        assert.containsSubset(antena.ocupacion, { total: 6, libres: 5, asignadas: 0 })
        assert.isFalse(antena.solo_lectura)
        assert.equal(antena.origen, 'argos')

        const lista = await estado(
            client.get(`/api/v1/antenas?router_id=${routerId}&q=cerro`).bearerToken(tecnico),
            200,
        )
        assert.lengthOf(lista.body().data, 1)
        assert.equal(lista.body().data[0].servicios, 0)

        const dup = await client
            .post('/api/v1/antenas')
            .bearerToken(tecnico)
            .json({ router_id: routerId, nombre: 'cerro norte s1', tipo_antena: 'ptmp' })
        dup.assertStatus(409)
        assert.include(dup.body().type, 'punto_duplicado')

        // una red no puede ser el rango de dos antenas
        const otra = await client
            .post('/api/v1/antenas')
            .bearerToken(tecnico)
            .json({ router_id: routerId, nombre: unico('S2'), tipo_antena: 'ptmp', redes_ipv4_ids: [r1.id] })
        otra.assertStatus(409)
        assert.include(otra.body().type, 'red_de_otro_punto')

        const ev = await eventos('red_acceso.cambiada', 'entidad_id', antena.id)
        assert.containsSubset(ev[0]!.payload, { entidad: 'antena', accion: 'creada', router_id: routerId })
        const diff = await db.from('audit.cambios').where({ entidad_tipo: 'antena', entidad_id: antena.id })
        assert.isAbove(diff.length, 0)
    })

    test('editar con version, desactivar, permisos y eliminar sin historial', async ({ client, assert }) => {
        const routerId = await router()
        const antena = await crearAntena(client, tecnico, routerId)
        const editada = await estado(
            client
                .put(`/api/v1/antenas/${antena.id}`)
                .bearerToken(tecnico)
                .json({ version: antena.version, ssid: 'WISP-NORTE', azimut_grados: 90 }),
            200,
        )
        assert.containsSubset(editada.body().antena, { ssid: 'WISP-NORTE', azimut_grados: 90 })
        const conflicto = await client
            .put(`/api/v1/antenas/${antena.id}`)
            .bearerToken(tecnico)
            .json({ version: antena.version, ssid: 'otra' })
        conflicto.assertStatus(409)
        const ev = await eventos('red_acceso.cambiada', 'entidad_id', antena.id)
        assert.sameMembers(ev.at(-1)!.payload.campos, ['ssid', 'azimut_grados'])

        const { token: cajero } = await usuarioConRoles(['cajero'])
        await estado(
            client
                .post('/api/v1/antenas')
                .bearerToken(cajero)
                .json({ router_id: routerId, nombre: 'x', tipo_antena: 'omni' }),
            403,
        )

        const desactivada = await estado(
            client
                .post(`/api/v1/antenas/${antena.id}/desactivar`)
                .bearerToken(tecnico)
                .json({ version: editada.body().version }),
            200,
        )
        assert.isFalse(desactivada.body().activo)
        // desactivada: no se ofrece a un servicio nuevo
        const r = await red(routerId)
        assert.isAbove(r.id, 0)
        const svc = await crearServicio(client, tecnico, routerId, { punto_acceso_id: antena.id }, 422)
        assert.equal(svc.errors[0].rule, 'punto_inactivo')

        await estado(client.delete(`/api/v1/antenas/${antena.id}`).bearerToken(tecnico), 204)
        await estado(client.get(`/api/v1/antenas/${antena.id}`).bearerToken(tecnico), 404)
    })

    test('una antena con servicios no se elimina (422 punto_con_historial)', async ({ client, assert }) => {
        const routerId = await router()
        await red(routerId)
        const antena = await crearAntena(client, tecnico, routerId)
        await crearServicio(client, tecnico, routerId, { punto_acceso_id: antena.id })
        const r = await client.delete(`/api/v1/antenas/${antena.id}`).bearerToken(tecnico)
        r.assertStatus(422)
        assert.include(r.body().type, 'punto_con_historial')
    })

    test('una VLAN puede colgar de una antena del mismo router, no de otro', async ({ client, assert }) => {
        const routerId = await router()
        const antena = await crearAntena(client, tecnico, routerId)
        const vlan = await estado(
            client
                .post(`/api/v1/routers/${routerId}/vlans`)
                .bearerToken(tecnico)
                .json({ interfaz_padre: 'ether2', vlan_id: 300, punto_acceso_id: antena.id }),
            201,
        )
        assert.containsSubset(vlan.body(), {
            punto_acceso_id: antena.id,
            puerto_pon_id: null,
            punto_acceso: { id: antena.id, tipo: 'antena' },
        })
        const otroRouter = await router()
        const mal = await client
            .post(`/api/v1/routers/${otroRouter}/vlans`)
            .bearerToken(tecnico)
            .json({ interfaz_padre: 'ether2', vlan_id: 301, punto_acceso_id: antena.id })
        mal.assertStatus(422)
        const punto = await estado(client.get(`/api/v1/puntos-acceso/${antena.id}`).bearerToken(tecnico), 200)
        assert.lengthOf(punto.body().vlans, 1)
        const arbol = await estado(
            client.get(`/api/v1/routers/${routerId}/red-acceso`).bearerToken(tecnico),
            200,
        )
        assert.isTrue(arbol.body().antenas.some((a: { id: number }) => a.id === antena.id))
    })
})

test.group('Puntos de acceso · IPAM con rango', (group) => {
    let tecnico: string
    group.setup(async () => {
        ;({ token: tecnico } = await usuarioConRoles(['tecnico']))
    })

    test('la IPv4 sale del rango de la antena y no de las redes generales', async ({ client, assert }) => {
        const routerId = await router()
        const general = await red(routerId)
        const rango = await red(routerId, { mascara: 29 })
        const antena = await crearAntena(client, tecnico, routerId, { redes_ipv4_ids: [rango.id] })
        const svc = await crearServicio(client, tecnico, routerId, { punto_acceso_id: antena.id })
        assert.isTrue(enRed(svc.ipv4, rango.base), svc.ipv4)
        assert.containsSubset(svc.punto_acceso, { id: antena.id, tipo: 'antena' })
        // sin punto: nunca de la red reservada para la antena
        const sin = await crearServicio(client, tecnico, routerId)
        assert.isTrue(enRed(sin.ipv4, general.base), sin.ipv4)
        // una IP a mano fuera del rango → 422
        const mal = await crearServicio(
            client,
            tecnico,
            routerId,
            { punto_acceso_id: antena.id, ipv4: `${general.base}.50` },
            422,
        )
        assert.equal(mal.errors[0].rule, 'ip_fuera_del_punto')
    })

    test('rango lleno: 409 punto_sin_ipv4 con el nombre de la antena, nunca otra red', async ({
        client,
        assert,
    }) => {
        const routerId = await router()
        await red(routerId)
        const rango = await red(routerId, { mascara: 30 }) // 2 utilizables, una es el gateway → 1 libre
        const antena = await crearAntena(client, tecnico, routerId, {
            nombre: unico('Lleno'),
            redes_ipv4_ids: [rango.id],
        })
        const primero = await crearServicio(client, tecnico, routerId, { punto_acceso_id: antena.id })
        assert.isTrue(enRed(primero.ipv4, rango.base))
        const lleno = await crearServicio(client, tecnico, routerId, { punto_acceso_id: antena.id }, 409)
        assert.include(lleno.type, 'punto_sin_ipv4')
        assert.include(lleno.detail, antena.nombre)
        const lista = await estado(client.get(`/api/v1/puntos-acceso/${antena.id}`).bearerToken(tecnico), 200)
        assert.containsSubset(lista.body().ocupacion, { libres: 0, asignadas: 1 })
    })

    test('antena sin rango (bridge): la IPv4 sale de las redes del router que no son de ningún punto', async ({
        client,
        assert,
    }) => {
        const routerId = await router()
        const reservada = await red(routerId, { mascara: 29 })
        await crearAntena(client, tecnico, routerId, { redes_ipv4_ids: [reservada.id] })
        const general = await red(routerId)
        const bridge = await crearAntena(client, tecnico, routerId)
        const svc = await crearServicio(client, tecnico, routerId, { punto_acceso_id: bridge.id })
        assert.isTrue(enRed(svc.ipv4, general.base), svc.ipv4)
    })

    test('cambiar de antena mueve la IP al rango nuevo (ips); entre antenas en bridge solo punto_acceso', async ({
        client,
        assert,
    }) => {
        const routerId = await router()
        const general = await red(routerId)
        const ra = await red(routerId, { mascara: 29 })
        const rb = await red(routerId, { mascara: 29 })
        const a = await crearAntena(client, tecnico, routerId, { redes_ipv4_ids: [ra.id] })
        const b = await crearAntena(client, tecnico, routerId, { redes_ipv4_ids: [rb.id] })
        const c = await crearAntena(client, tecnico, routerId)
        const d = await crearAntena(client, tecnico, routerId)
        const svc = await crearServicio(client, tecnico, routerId, { punto_acceso_id: a.id })
        assert.isTrue(enRed(svc.ipv4, ra.base))

        const aB = await estado(
            client
                .put(`/api/v1/servicios/${svc.id}`)
                .bearerToken(tecnico)
                .json({ version: svc.version, punto_acceso_id: b.id }),
            200,
        )
        assert.isTrue(enRed(aB.body().ipv4, rb.base), aB.body().ipv4)
        let ev = await eventos('servicio.config_cambiada', 'servicio_id', svc.id)
        assert.sameMembers(ev.at(-1)!.payload.campos, ['punto_acceso', 'ips'])

        // a una antena en bridge: la IP de la red reservada de B tiene que salir a una red general
        const aC = await estado(
            client
                .put(`/api/v1/servicios/${svc.id}`)
                .bearerToken(tecnico)
                .json({ version: aB.body().version, punto_acceso_id: c.id }),
            200,
        )
        assert.isTrue(enRed(aC.body().ipv4, general.base), aC.body().ipv4)

        // de bridge a bridge: la IP sigue válida, solo inventario (sin `ips`: no desconecta)
        const aD = await estado(
            client
                .put(`/api/v1/servicios/${svc.id}`)
                .bearerToken(tecnico)
                .json({ version: aC.body().version, punto_acceso_id: d.id }),
            200,
        )
        assert.equal(aD.body().ipv4, aC.body().ipv4)
        ev = await eventos('servicio.config_cambiada', 'servicio_id', svc.id)
        assert.deepEqual(ev.at(-1)!.payload.campos, ['punto_acceso'])
        const diff = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'servicio', entidad_id: svc.id, campo: 'punto_acceso_id' })
        // el alta y los tres cambios de punto
        assert.lengthOf(diff, 4)

        // editar otro dato no mueve la IP
        const dato = await estado(
            client
                .put(`/api/v1/servicios/${svc.id}`)
                .bearerToken(tecnico)
                .json({ version: aD.body().version, direccion: 'Km 12' }),
            200,
        )
        assert.equal(dato.body().ipv4, aD.body().ipv4)
    })

    test('un punto de otro router: 422 punto_de_otro_router', async ({ client, assert }) => {
        const routerId = await router()
        await red(routerId)
        const otra = await crearAntena(client, tecnico, await router())
        const r = await crearServicio(client, tecnico, routerId, { punto_acceso_id: otra.id }, 422)
        assert.equal(r.errors[0].rule, 'punto_de_otro_router')
    })

    test('plan con IP pública: conserva la pública aunque la antena tenga rango, con aviso', async ({
        client,
        assert,
    }) => {
        const routerId = await router()
        const publica = await red(routerId, { mascara: 29, publica: true })
        const rango = await red(routerId, { mascara: 29 })
        const antena = await crearAntena(client, tecnico, routerId, { redes_ipv4_ids: [rango.id] })
        const plan = await crearPlanFila({ dual_stack: 'v4', tipo: 'empresarial', incluye_ip_publica: true })
        const svc = await crearServicio(client, tecnico, routerId, {
            punto_acceso_id: antena.id,
            plan_id: plan,
        })
        assert.isTrue(enRed(svc.ipv4, publica.base), svc.ipv4)
        assert.isTrue(svc.warnings.some((w: { codigo: string }) => w.codigo === 'punto_rango_no_usado'))
    })
})

test.group('Puntos de acceso · mover a otro router', (group) => {
    let tecnico: string
    group.setup(async () => {
        ;({ token: tecnico } = await usuarioConRoles(['tecnico']))
    })

    async function escenario(client: Cliente, servicios = 2, opciones: { mascaraNueva?: number } = {}) {
        const r1 = await router()
        const r2 = await router()
        const rango1 = await red(r1, { mascara: 29 })
        const rango2 = await red(r2, { mascara: opciones.mascaraNueva ?? 29 })
        const antena = await crearAntena(client, tecnico, r1, { redes_ipv4_ids: [rango1.id] })
        const svcs = []
        for (let i = 0; i < servicios; i++) {
            svcs.push(await crearServicio(client, tecnico, r1, { punto_acceso_id: antena.id }))
        }
        return { r1, r2, rango1, rango2, antena, svcs }
    }

    async function mover(
        client: Cliente,
        antena: { id: number; version: number },
        routerId: number,
        extra = {},
    ) {
        return client
            .post(`/api/v1/puntos-acceso/${antena.id}/mover-router`)
            .bearerToken(tecnico)
            .json({ version: antena.version, router_id: routerId, motivo: 'cambio de torre', ...extra })
    }

    test('router anterior en línea: cada servicio pasa al router nuevo con su diff, eventos e historial', async ({
        client,
        assert,
    }) => {
        const { r1, r2, rango2, antena, svcs } = await escenario(client)
        const r = await mover(client, antena, r2)
        r.assertStatus(202)
        assert.containsSubset(r.body(), {
            estado: 'en_curso',
            total: 2,
            pendientes: 2,
            a_router_id: r2,
            de_router_id: r1,
        })
        const movId = r.body().id

        // el punto ya está en el router nuevo y su rango es la red libre del router nuevo
        const punto = await estado(client.get(`/api/v1/puntos-acceso/${antena.id}`).bearerToken(tecnico), 200)
        assert.equal(punto.body().router_id, r2)
        assert.deepEqual(
            punto.body().redes_ipv4.map((x: { id: number }) => x.id),
            [rango2.id],
        )
        assert.equal(punto.body().movimiento_en_curso_id, movId)
        // un segundo movimiento mientras tanto: 409
        const otro = await mover(client, punto.body(), r1)
        otro.assertStatus(409)

        const resultado = await procesarMovimiento(movId)
        assert.containsSubset(resultado, { estado: 'terminado', movidos: 2, fallidos: 0 })
        const mov = await estado(
            client.get(`/api/v1/puntos-acceso/movimientos/${movId}`).bearerToken(tecnico),
            200,
        )
        assert.containsSubset(mov.body(), { estado: 'terminado', movidos: 2, fallidos: 0, pendientes: 0 })

        for (const s of svcs) {
            const ahora = await estado(client.get(`/api/v1/servicios/${s.id}`).bearerToken(tecnico), 200)
            assert.equal(ahora.body().router_id, r2)
            assert.isTrue(enRed(ahora.body().ipv4, rango2.base), ahora.body().ipv4)
            // cada servicio auditado: su acción, su diff de router e IP y sus eventos
            const accion = await db
                .from('audit.acciones')
                .where({ accion: 'servicios.editar', entidad_tipo: 'servicio', entidad_id: s.id })
            assert.lengthOf(accion, 1)
            const filasCambios = (await db
                .from('audit.cambios')
                .where({ entidad_tipo: 'servicio', entidad_id: s.id })
                .select('campo')) as Array<{ campo: string }>
            const campos = filasCambios.map((c) => c.campo)
            assert.include(campos, 'router_id')
            assert.include(campos, 'ipv4')
            const ev = await eventos('servicio.config_cambiada', 'servicio_id', s.id)
            assert.includeMembers(ev.at(-1)!.payload.campos, ['router', 'ips'])
            assert.lengthOf(await eventos('asignacion.cambiada', 'servicio_id', s.id), 2)
        }
        const movido = await eventos('punto_acceso.movido', 'movimiento_id', movId)
        assert.lengthOf(movido, 1)
        assert.containsSubset(movido[0]!.payload, {
            de_router_id: r1,
            a_router_id: r2,
            movidos: 2,
            estado: 'terminado',
        })
        const cambiada = await eventos('red_acceso.cambiada', 'entidad_id', antena.id)
        assert.isTrue(cambiada.some((e) => e.payload.accion === 'movida' && e.payload.router_id === r2))
        assert.isTrue(cambiada.some((e) => e.payload.accion === 'movida' && e.payload.router_id === r1))

        // historial: el tramo del alta cerrado y el del movimiento abierto
        const historial = await estado(
            client.get(`/api/v1/puntos-acceso/${antena.id}/historial`).bearerToken(tecnico),
            200,
        )
        assert.lengthOf(historial.body(), 2)
        assert.containsSubset(historial.body()[0], {
            router_id: r2,
            hasta: null,
            movimiento_id: movId,
            motivo: 'cambio de torre',
        })
        assert.containsSubset(historial.body()[1], { router_id: r1, motivo: 'alta' })
        assert.isNotNull(historial.body()[1].hasta)

        // volver a correrlo no duplica nada
        await procesarMovimiento(movId)
        for (const s of svcs) {
            assert.lengthOf(
                await db
                    .from('audit.acciones')
                    .where({ accion: 'servicios.editar', entidad_tipo: 'servicio', entidad_id: s.id }),
                1,
            )
        }
        assert.lengthOf(await eventos('punto_acceso.movido', 'movimiento_id', movId), 1)
    })

    test('router anterior caído: el movimiento no se detiene y queda la limpieza pendiente', async ({
        client,
        assert,
    }) => {
        const { r1, r2, antena } = await escenario(client, 1)
        await marcarPendiente(r1)
        try {
            const r = await mover(client, antena, r2)
            r.assertStatus(202)
            const resultado = await procesarMovimiento(r.body().id)
            assert.containsSubset(resultado, { estado: 'terminado', movidos: 1 })
            const mov = await estado(
                client.get(`/api/v1/puntos-acceso/movimientos/${r.body().id}`).bearerToken(tecnico),
                200,
            )
            assert.deepEqual(mov.body().limpieza_pendiente, [r1])
        } finally {
            await quitarPendiente(r1)
        }
    })

    test('rango elegido a mano: red del router nuevo', async ({ client, assert }) => {
        const { r2, antena, svcs } = await escenario(client, 1)
        const elegida = await red(r2, { mascara: 29 })
        const r = await mover(client, antena, r2, { rango: 'red', red_id: elegida.id })
        r.assertStatus(202)
        assert.deepEqual(r.body().rango, { modo: 'red', red_ids: [elegida.id] })
        await procesarMovimiento(r.body().id)
        const ahora = await estado(client.get(`/api/v1/servicios/${svcs[0].id}`).bearerToken(tecnico), 200)
        assert.isTrue(enRed(ahora.body().ipv4, elegida.base), ahora.body().ipv4)
        const sinRed = await mover(client, { id: antena.id, version: antena.version + 1 }, r2, {
            rango: 'red',
        })
        assert.oneOf(sinRed.status(), [409, 422])
    })

    test('el rango del router nuevo no alcanza: 422 con los números y nada cambia', async ({
        client,
        assert,
    }) => {
        const { r1, r2, rango1, antena, svcs } = await escenario(client, 2, { mascaraNueva: 30 })
        const r = await mover(client, antena, r2)
        r.assertStatus(422)
        assert.include(r.body().type, 'rango_insuficiente')
        assert.includeMembers(
            r.body().errors.map((e: { field: string; message: string }) => `${e.field}=${e.message}`),
            ['servicios=2', 'libres=1'],
        )
        const punto = await estado(client.get(`/api/v1/puntos-acceso/${antena.id}`).bearerToken(tecnico), 200)
        assert.equal(punto.body().router_id, r1)
        assert.deepEqual(
            punto.body().redes_ipv4.map((x: { id: number }) => x.id),
            [rango1.id],
        )
        assert.lengthOf(
            await db.from('network.puntos_acceso_movimientos').where('punto_acceso_id', antena.id),
            0,
        )
        for (const s of svcs) {
            assert.equal(await routerDelServicio(s.id), r1)
        }
    })

    test('se reanuda tras un fallo parcial sin duplicar nada', async ({ client, assert }) => {
        const { r2, antena, svcs } = await escenario(client, 2)
        // el router nuevo tiene dos servidores PPPoE: hay que elegir y los servicios fallan
        const [rn] = (await db.from('network.redes_ipv4').where('router_id', r2).select('id')) as Array<{
            id: number
        }>
        const servidores = []
        for (const n of ['a', 'b']) {
            const [s] = (await db
                .table('network.servidores_pppoe')
                .insert({
                    router_id: r2,
                    nombre: unico(`srv-${n}`),
                    interfaz: `ether-${n}`,
                    service_name: n,
                    red_ipv4_id: rn!.id,
                })
                .returning('id')) as Array<{ id: number }>
            servidores.push(s!.id)
        }
        const r = await mover(client, antena, r2)
        r.assertStatus(202)
        const primero = await procesarMovimiento(r.body().id)
        assert.containsSubset(primero, { estado: 'con_fallos', fallidos: 2 })
        const mov = await estado(
            client.get(`/api/v1/puntos-acceso/movimientos/${r.body().id}`).bearerToken(tecnico),
            200,
        )
        assert.isTrue(
            mov
                .body()
                .servicios.every(
                    (s: { resultado: string; motivo: string }) => s.resultado === 'fallido' && s.motivo,
                ),
        )
        assert.lengthOf(await eventos('punto_acceso.movido', 'movimiento_id', r.body().id), 1)

        // se quita un servidor y se reintenta: pasan, y correrlo otra vez no duplica nada
        await db.from('network.servidores_pppoe').where('id', servidores[1]!).delete()
        await estado(
            client.post(`/api/v1/puntos-acceso/movimientos/${r.body().id}/reintentar`).bearerToken(tecnico),
            200,
        )
        const segundo = await procesarMovimiento(r.body().id)
        assert.containsSubset(segundo, { estado: 'terminado', movidos: 2, fallidos: 0 })
        await procesarMovimiento(r.body().id)
        for (const s of svcs) {
            assert.equal(await routerDelServicio(s.id), r2)
            // una sola edición buena por servicio (los intentos fallidos quedan auditados como error)
            assert.lengthOf(
                await db
                    .from('audit.acciones')
                    .where({ accion: 'servicios.editar', entidad_tipo: 'servicio', entidad_id: s.id })
                    .whereNull('error'),
                1,
            )
            assert.lengthOf(await eventos('servicio.creado', 'servicio_id', s.id), 1)
            const configs = await eventos('servicio.config_cambiada', 'servicio_id', s.id)
            assert.lengthOf(
                configs.filter((e) => e.payload.campos.includes('router')),
                1,
            )
        }
        assert.lengthOf(await eventos('punto_acceso.movido', 'movimiento_id', r.body().id), 2)
    })
})

test.group('Puntos de acceso · IP pública al cambiar de router', (group) => {
    let tecnico: string
    group.setup(async () => {
        ;({ token: tecnico } = await usuarioConRoles(['tecnico']))
    })

    async function conPublica(client: Cliente, opciones: { publicaEnRango: boolean }) {
        const r1 = await router()
        const r2 = await router()
        const publica1 = await red(r1, { mascara: 29, publica: true })
        const rango1 = await red(r1, { mascara: 29 })
        await red(r2)
        const antena = await crearAntena(client, tecnico, r1, {
            redes_ipv4_ids: opciones.publicaEnRango ? [rango1.id, publica1.id] : [rango1.id],
        })
        const plan = await crearPlanFila({ dual_stack: 'v4', tipo: 'empresarial', incluye_ip_publica: true })
        const svc = await crearServicio(client, tecnico, r1, { punto_acceso_id: antena.id, plan_id: plan })
        return { r1, r2, publica1, antena, svc }
    }

    test('mismo pool público (la red pasa con el punto): conserva la IP', async ({ client, assert }) => {
        const { r2, publica1, antena, svc } = await conPublica(client, { publicaEnRango: true })
        assert.isTrue(enRed(svc.ipv4, publica1.base))
        const r = await client
            .post(`/api/v1/puntos-acceso/${antena.id}/mover-router`)
            .bearerToken(tecnico)
            .json({ version: antena.version, router_id: r2, rango: 'mover_red', motivo: 'torre nueva' })
        r.assertStatus(202)
        await procesarMovimiento(r.body().id)
        const ahora = await estado(client.get(`/api/v1/servicios/${svc.id}`).bearerToken(tecnico), 200)
        assert.equal(ahora.body().router_id, r2)
        assert.equal(ahora.body().ipv4, svc.ipv4)
        assert.isNull(ahora.body().ip_publica_pendiente_desde)
    })

    test('otro pool público: se reasigna una IP pública del router nuevo', async ({ client, assert }) => {
        const { r2, antena, svc } = await conPublica(client, { publicaEnRango: false })
        const publica2 = await red(r2, { mascara: 29, publica: true })
        const r = await client
            .post(`/api/v1/puntos-acceso/${antena.id}/mover-router`)
            .bearerToken(tecnico)
            .json({ version: antena.version, router_id: r2, motivo: 'torre nueva' })
        r.assertStatus(202)
        await procesarMovimiento(r.body().id)
        const ahora = await estado(client.get(`/api/v1/servicios/${svc.id}`).bearerToken(tecnico), 200)
        assert.isTrue(enRed(ahora.body().ipv4, publica2.base), ahora.body().ipv4)
        const ev = await eventos('servicio.config_cambiada', 'servicio_id', svc.id)
        assert.includeMembers(ev.at(-1)!.payload.campos, ['router', 'ips'])
    })

    test('sin IP pública libre: se mueve igual, conserva la anterior, queda pendiente y avisa; el job termina', async ({
        client,
        assert,
    }) => {
        const { r2, antena, svc } = await conPublica(client, { publicaEnRango: false })
        // y otro servicio privado en la misma antena, para ver que el job sigue
        const privado = await crearServicio(client, tecnico, (svc as { router_id: number }).router_id, {
            punto_acceso_id: antena.id,
        })
        const r = await client
            .post(`/api/v1/puntos-acceso/${antena.id}/mover-router`)
            .bearerToken(tecnico)
            .json({ version: antena.version, router_id: r2, motivo: 'torre nueva' })
        r.assertStatus(202)
        const resultado = await procesarMovimiento(r.body().id)
        assert.containsSubset(resultado, { estado: 'terminado', movidos: 2, fallidos: 0 })

        const ahora = await estado(client.get(`/api/v1/servicios/${svc.id}`).bearerToken(tecnico), 200)
        assert.equal(ahora.body().router_id, r2)
        assert.equal(ahora.body().ipv4, svc.ipv4)
        assert.isNotNull(ahora.body().ip_publica_pendiente_desde)
        const pendiente = await eventos('servicio.ip_publica_pendiente', 'servicio_id', svc.id)
        assert.lengthOf(pendiente, 1)
        assert.containsSubset(pendiente[0]!.payload, { router_id: r2, motivo: 'sin_ip_publica_libre' })

        const mov = await estado(
            client.get(`/api/v1/puntos-acceso/movimientos/${r.body().id}`).bearerToken(tecnico),
            200,
        )
        assert.equal(mov.body().ip_publica_pendiente, 1)
        const fila = mov.body().servicios.find((s: { servicio_id: number }) => s.servicio_id === svc.id)
        assert.isTrue(fila.ip_publica_pendiente)
        const movido = await eventos('punto_acceso.movido', 'movimiento_id', r.body().id)
        assert.equal(movido[0]!.payload.ip_publica_pendiente, 1)
        assert.equal(await routerDelServicio(privado.id), r2)

        // el aviso se ve al editar el servicio
        const editado = await estado(
            client
                .put(`/api/v1/servicios/${svc.id}`)
                .bearerToken(tecnico)
                .json({ version: ahora.body().version, direccion: 'x' }),
            200,
        )
        assert.isTrue(
            editado.body().warnings.some((w: { codigo: string }) => w.codigo === 'ip_publica_pendiente'),
        )
        // y en el Registro de fallos, como advertencia
        const admin = await usuarioConRoles(['admin'])
        const registro = await estado(
            client.get('/api/v1/sistema/registro?nivel=advertencia').bearerToken(admin.token),
            200,
        )
        assert.isTrue(registro.body().data.some((e: { titulo: string }) => e.titulo.includes('IP pública')))
    })
})

test.group('Puntos de acceso · movimientos del punto y IP pública pendiente (panel, 3 dic)', (group) => {
    let tecnico: string
    group.setup(async () => {
        ;({ token: tecnico } = await usuarioConRoles(['tecnico']))
    })

    async function moverYProcesar(client: Cliente, antenaId: number, routerId: number, motivo: string) {
        const actual = await estado(client.get(`/api/v1/antenas/${antenaId}`).bearerToken(tecnico), 200)
        const r = await estado(
            client
                .post(`/api/v1/puntos-acceso/${antenaId}/mover-router`)
                .bearerToken(tecnico)
                .json({ version: actual.body().version, router_id: routerId, motivo }),
            202,
        )
        await procesarMovimiento(r.body().id)
        return Number(r.body().id)
    }

    test('GET /puntos-acceso/:id/movimientos: el más reciente primero, con cuentas, nombres y cursor', async ({
        client,
        assert,
    }) => {
        const r1 = await router()
        const r2 = await router()
        await red(r1)
        await red(r2)
        const antena = await crearAntena(client, tecnico, r1)
        const s1 = await crearServicio(client, tecnico, r1, { punto_acceso_id: antena.id })
        await crearServicio(client, tecnico, r1, { punto_acceso_id: antena.id })

        const m1 = await moverYProcesar(client, antena.id, r2, 'torre nueva')
        const m2 = await moverYProcesar(client, antena.id, r1, 'vuelve a la torre vieja')
        const m3 = await moverYProcesar(client, antena.id, r2, 'otra vez')

        const p1 = await estado(
            client.get(`/api/v1/puntos-acceso/${antena.id}/movimientos?limit=2`).bearerToken(tecnico),
            200,
        )
        assert.deepEqual(
            p1.body().data.map((m: { id: number }) => m.id),
            [m3, m2],
        )
        assert.isString(p1.body().nextCursor)
        const fila1 = await leerFila('network.routers', r1)
        const fila2 = await leerFila('network.routers', r2)
        const nombre1 = fila1.nombre
        const nombre2 = fila2.nombre
        assert.containsSubset(p1.body().data[0], {
            punto_acceso_id: antena.id,
            de_router_id: r1,
            de_router_nombre: nombre1,
            a_router_id: r2,
            a_router_nombre: nombre2,
            motivo: 'otra vez',
            estado: 'terminado',
            total: 2,
            movidos: 2,
            fallidos: 0,
            pendientes: 0,
            ip_publica_pendiente: 0,
        })
        assert.isNotNull(p1.body().data[0].iniciado_por)
        assert.isString(p1.body().data[0].iniciado_por_nombre)
        assert.notProperty(p1.body().data[0], 'servicios')

        const p2 = await estado(
            client
                .get(`/api/v1/puntos-acceso/${antena.id}/movimientos`)
                .qs({ limit: 2, cursor: p1.body().nextCursor })
                .bearerToken(tecnico),
            200,
        )
        assert.deepEqual(
            p2.body().data.map((m: { id: number }) => m.id),
            [m1],
        )
        assert.isNull(p2.body().nextCursor)

        // el historial lleva al movimiento: el id del tramo coincide con uno de la lista
        const historial = await estado(
            client.get(`/api/v1/puntos-acceso/${antena.id}/historial`).bearerToken(tecnico),
            200,
        )
        assert.equal(historial.body()[0].movimiento_id, m3)
        assert.isString(historial.body()[0].movido_por_nombre)
        assert.equal(historial.body()[0].movido_por_nombre, p1.body().data[0].iniciado_por_nombre)

        // el detalle trae el código, el cliente y la IPv4 de antes y la de después de cada servicio
        const detalle1 = await estado(
            client.get(`/api/v1/puntos-acceso/movimientos/${m1}`).bearerToken(tecnico),
            200,
        )
        const svc1 = detalle1.body().servicios.find((x: { servicio_id: number }) => x.servicio_id === s1.id)
        const cliente1 = await leerFila('core.clientes', s1.cliente_id)
        assert.containsSubset(svc1, {
            codigo: s1.codigo,
            cliente_id: s1.cliente_id,
            cliente_nombre: cliente1.nombre,
            ipv4_anterior: s1.ipv4,
            resultado: 'movido',
        })
        const ahora1 = await estado(client.get(`/api/v1/servicios/${s1.id}`).bearerToken(tecnico), 200)
        const detalle3 = await estado(
            client.get(`/api/v1/puntos-acceso/movimientos/${m3}`).bearerToken(tecnico),
            200,
        )
        const svc3 = detalle3.body().servicios.find((x: { servicio_id: number }) => x.servicio_id === s1.id)
        assert.equal(svc3.ipv4_nueva, ahora1.body().ipv4)
        assert.notEqual(svc1.ipv4_nueva, svc1.ipv4_anterior)
        // cada movimiento parte de la IPv4 con la que quedó el anterior
        const detalle2 = await estado(
            client.get(`/api/v1/puntos-acceso/movimientos/${m2}`).bearerToken(tecnico),
            200,
        )
        const svc2 = detalle2.body().servicios.find((x: { servicio_id: number }) => x.servicio_id === s1.id)
        assert.equal(svc2.ipv4_anterior, svc1.ipv4_nueva)
        assert.equal(svc3.ipv4_anterior, svc2.ipv4_nueva)

        // filtro por estado
        const conFallos = await estado(
            client
                .get(`/api/v1/puntos-acceso/${antena.id}/movimientos?estado=con_fallos`)
                .bearerToken(tecnico),
            200,
        )
        assert.lengthOf(conFallos.body().data, 0)
    })

    test('movimientos: 404 de un punto que no existe, 401 sin token y 403 sin red_acceso.ver', async ({
        client,
    }) => {
        await estado(client.get('/api/v1/puntos-acceso/999999999/movimientos').bearerToken(tecnico), 404)
        await estado(client.get('/api/v1/puntos-acceso/1/movimientos'), 401)
        const { token: cajero } = await usuarioConRoles(['cajero'])
        const antena = await crearAntena(client, tecnico, await router())
        await estado(client.get(`/api/v1/puntos-acceso/${antena.id}/movimientos`).bearerToken(cajero), 403)
    })

    test('IP pública pendiente: filtro en GET /servicios y contador por router', async ({
        client,
        assert,
    }) => {
        const r1 = await router()
        const r2 = await router()
        await red(r1, { mascara: 29, publica: true })
        const rango1 = await red(r1, { mascara: 29 })
        await red(r2)
        const antena = await crearAntena(client, tecnico, r1, { redes_ipv4_ids: [rango1.id] })
        const plan = await crearPlanFila({ dual_stack: 'v4', tipo: 'empresarial', incluye_ip_publica: true })
        const publico = await crearServicio(client, tecnico, r1, {
            punto_acceso_id: antena.id,
            plan_id: plan,
        })
        const privado = await crearServicio(client, tecnico, r1, { punto_acceso_id: antena.id })
        const conPublica = await estado(
            client.get(`/api/v1/puntos-acceso/${antena.id}`).bearerToken(tecnico),
            200,
        )
        assert.containsSubset(conPublica.body(), { servicios: 2, servicios_ip_publica: 1 })

        const antes = await estado(
            client.get(`/api/v1/servicios/ip-publica-pendiente/resumen?router_id=${r2}`).bearerToken(tecnico),
            200,
        )
        assert.deepEqual(antes.body(), { total: 0, desde: null, por_router: [] })

        await moverYProcesar(client, antena.id, r2, 'torre nueva')

        const lista = await estado(
            client.get(`/api/v1/servicios?ip_publica_pendiente=true&router_id=${r2}`).bearerToken(tecnico),
            200,
        )
        assert.deepEqual(
            lista.body().data.map((s: { id: number }) => s.id),
            [publico.id],
        )
        const sin = await estado(
            client.get(`/api/v1/servicios?ip_publica_pendiente=false&router_id=${r2}`).bearerToken(tecnico),
            200,
        )
        assert.deepEqual(
            sin.body().data.map((s: { id: number }) => s.id),
            [privado.id],
        )

        const resumen = await estado(
            client.get(`/api/v1/servicios/ip-publica-pendiente/resumen?router_id=${r2}`).bearerToken(tecnico),
            200,
        )
        assert.equal(resumen.body().total, 1)
        assert.isString(resumen.body().desde)
        const filaR2 = await leerFila('network.routers', r2)
        assert.deepEqual(resumen.body().por_router, [
            { router_id: r2, router_nombre: filaR2.nombre, total: 1 },
        ])

        const movs = await estado(
            client.get(`/api/v1/puntos-acceso/${antena.id}/movimientos`).bearerToken(tecnico),
            200,
        )
        assert.equal(movs.body().data[0].ip_publica_pendiente, 1)

        // un retirado no cuenta
        const admin = await usuarioConRoles(['admin'])
        await estado(
            client
                .post(`/api/v1/servicios/${publico.id}/retirar`)
                .bearerToken(admin.token)
                .json({ motivo: 'baja', equipo_entregado: true }),
            200,
        )
        const despues = await estado(
            client.get(`/api/v1/servicios/ip-publica-pendiente/resumen?router_id=${r2}`).bearerToken(tecnico),
            200,
        )
        assert.equal(despues.body().total, 0)
        const listaDespues = await estado(
            client.get(`/api/v1/servicios?ip_publica_pendiente=true&router_id=${r2}`).bearerToken(tecnico),
            200,
        )
        assert.lengthOf(listaDespues.body().data, 0)
    })

    test('contador: alcance por router del usuario y 403 sin servicios.ver', async ({ client, assert }) => {
        const r1 = await router()
        const r2 = await router()
        await red(r1, { mascara: 29, publica: true })
        const rango1 = await red(r1, { mascara: 29 })
        await red(r2)
        const antena = await crearAntena(client, tecnico, r1, { redes_ipv4_ids: [rango1.id] })
        const plan = await crearPlanFila({ dual_stack: 'v4', tipo: 'empresarial', incluye_ip_publica: true })
        await crearServicio(client, tecnico, r1, { punto_acceso_id: antena.id, plan_id: plan })
        await moverYProcesar(client, antena.id, r2, 'torre nueva')

        const otro = await router()
        const { token: acotado, usuario } = await usuarioConRoles([])
        const rol = await db.from('core.roles').where('nombre', 'tecnico').firstOrFail()
        await db
            .table('core.usuarios_roles')
            .insert({ usuario_id: usuario.id, role_id: rol.id, alcance_tipo: 'router', alcance_id: otro })
        const r = await estado(
            client.get('/api/v1/servicios/ip-publica-pendiente/resumen').bearerToken(acotado),
            200,
        )
        assert.deepEqual(r.body(), { total: 0, desde: null, por_router: [] })

        const sinPermiso = await usuarioConRoles([])
        await estado(
            client.get('/api/v1/servicios/ip-publica-pendiente/resumen').bearerToken(sinPermiso.token),
            403,
        )
    })

    test('destinos: routers con su contacto, sus IPv4 libres y si caben los servicios', async ({
        client,
        assert,
    }) => {
        const r1 = await router()
        const r2 = await router()
        const r3 = await router()
        const rango1 = await red(r1, { mascara: 29 })
        await red(r2, { mascara: 29 })
        await red(r2, { mascara: 30 })
        await red(r2, { mascara: 29, publica: true })
        await db.table('network.routers_contacto').insert({
            router_id: r2,
            ultimo_contacto: new Date(),
            fuente: 'sondeo',
        })
        const antena = await crearAntena(client, tecnico, r1, { redes_ipv4_ids: [rango1.id] })
        await crearServicio(client, tecnico, r1, { punto_acceso_id: antena.id })
        await crearServicio(client, tecnico, r1, { punto_acceso_id: antena.id })

        const r = await estado(
            client.get(`/api/v1/puntos-acceso/${antena.id}/destinos`).bearerToken(tecnico),
            200,
        )
        assert.equal(r.body().necesitan, 2)
        type Destino = { router_id: number; [k: string]: unknown }
        const routers = r.body().routers as Destino[]
        assert.isUndefined(routers.find((d) => d.router_id === r1))
        const d2 = routers.find((d) => d.router_id === r2)!
        const d3 = routers.find((d) => d.router_id === r3)!
        assert.containsSubset(d2, { en_linea: true, cabe: true })
        assert.isString(d2.ultimo_contacto)
        // una /29 y una /30 privadas: la mejor red es la /29 y el total suma las dos
        assert.isAbove(d2.ipv4_libres as number, d2.ipv4_libres_mejor_red as number)
        assert.isAtLeast(d2.ipv4_libres_mejor_red as number, 2)
        assert.isAbove(d2.ipv4_publicas_libres as number, 0)
        assert.containsSubset(d3, {
            en_linea: null,
            ultimo_contacto: null,
            ipv4_libres: 0,
            ipv4_libres_mejor_red: 0,
            ipv4_publicas_libres: 0,
            cabe: false,
        })

        // cabe coincide con la acción: a r3 responde 422 rango_insuficiente
        const actual = await estado(client.get(`/api/v1/antenas/${antena.id}`).bearerToken(tecnico), 200)
        const rechazo = await client
            .post(`/api/v1/puntos-acceso/${antena.id}/mover-router`)
            .bearerToken(tecnico)
            .json({ version: actual.body().version, router_id: r3, motivo: 'prueba' })
        rechazo.assertStatus(422)

        const { token: cajero } = await usuarioConRoles(['cajero'])
        await estado(client.get(`/api/v1/puntos-acceso/${antena.id}/destinos`).bearerToken(cajero), 403)
    })
})

test.group('Puntos de acceso · clave de gestión de la antena (decisión del PM, 4 dic)', (group) => {
    let tecnico: string
    group.setup(async () => {
        ;({ token: tecnico } = await usuarioConRoles(['tecnico']))
    })

    const CLAVE = 'Torre#Norte-2026'

    async function fijar(client: Cliente, token: string, id: number, version: number, clave: string | null) {
        return client
            .post(`/api/v1/puntos-acceso/${id}/fijar-clave`)
            .bearerToken(token)
            .json({ version, clave })
    }

    test('guarda la clave cifrada, la vista solo dice tiene_clave y cada lectura queda auditada', async ({
        client,
        assert,
    }) => {
        const antena = await crearAntena(client, tecnico, await router(), {
            ip_gestion: '10.99.0.2',
            puerto_gestion: 8443,
            usuario_gestion: 'ubnt',
        })
        assert.containsSubset(antena.antena, {
            ip_gestion: '10.99.0.2',
            puerto_gestion: 8443,
            usuario_gestion: 'ubnt',
            tiene_clave: false,
        })

        const r = await fijar(client, tecnico, antena.id, antena.version, CLAVE)
        r.assertStatus(200)
        assert.isTrue(r.body().antena.tiene_clave)
        assert.equal(r.body().version, antena.version + 1)
        assert.notInclude(JSON.stringify(r.body()), CLAVE)

        // cifrada en reposo
        const fila = await db
            .from('network.puntos_acceso_antena')
            .where('punto_acceso_id', antena.id)
            .firstOrFail()
        assert.match(fila.contrasena_gestion, /^v1\./)
        assert.notInclude(fila.contrasena_gestion, CLAVE)

        // nunca en el detalle ni en la lista
        const detalle = await estado(client.get(`/api/v1/antenas/${antena.id}`).bearerToken(tecnico), 200)
        const lista = await estado(
            client.get(`/api/v1/puntos-acceso?q=${encodeURIComponent(antena.nombre)}`).bearerToken(tecnico),
            200,
        )
        assert.notInclude(JSON.stringify(detalle.body()), CLAVE)
        assert.notInclude(JSON.stringify(lista.body()), CLAVE)
        assert.isTrue(lista.body().data[0].antena.tiene_clave)

        // audit.cambios con ***
        const cambios = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'antena', entidad_id: antena.id, campo: 'contrasena_gestion' })
        assert.lengthOf(cambios, 1)
        assert.equal(JSON.stringify(cambios[0].despues), JSON.stringify('***'))

        const ver = await estado(
            client.post(`/api/v1/puntos-acceso/${antena.id}/ver-clave`).bearerToken(tecnico),
            200,
        )
        assert.deepEqual(ver.body(), {
            punto_acceso_id: antena.id,
            ip_gestion: '10.99.0.2',
            puerto_gestion: 8443,
            usuario_gestion: 'ubnt',
            clave: CLAVE,
        })
        await estado(client.post(`/api/v1/puntos-acceso/${antena.id}/ver-clave`).bearerToken(tecnico), 200)
        const lecturas = await db
            .from('audit.acciones')
            .where({ accion: 'puntos_acceso.ver_clave', entidad_tipo: 'antena', entidad_id: antena.id })
        assert.lengthOf(lecturas, 2)
        assert.isNotNull(lecturas[0].actor_id)

        // la clave no está en ningún rastro: acciones, cambios ni eventos
        const acciones = await db
            .from('audit.acciones')
            .where('entidad_id', antena.id)
            .whereIn('accion', ['puntos_acceso.ver_clave', 'puntos_acceso.fijar_clave'])
        const outbox = await db
            .from('audit.outbox')
            .whereRaw(`payload->>'entidad_id' = ?`, [String(antena.id)])
        const rastro = JSON.stringify([acciones, cambios, outbox])
        assert.notInclude(rastro, CLAVE)
        const fijada = acciones.find((a) => a.accion === 'puntos_acceso.fijar_clave')!
        assert.equal(fijada.entrada.clave, '***')
        assert.isTrue(
            outbox.some((e) => (e.payload.campos as string[] | undefined)?.includes('contrasena_gestion')),
        )

        // borrar
        const borrada = await fijar(client, tecnico, antena.id, antena.version + 1, null)
        borrada.assertStatus(200)
        assert.isFalse(borrada.body().antena.tiene_clave)
        const vacia = await estado(
            client.post(`/api/v1/puntos-acceso/${antena.id}/ver-clave`).bearerToken(tecnico),
            200,
        )
        assert.isNull(vacia.body().clave)

        // versión vieja: 409
        const vieja = await fijar(client, tecnico, antena.id, antena.version, CLAVE)
        vieja.assertStatus(409)
    })

    test('permisos: soporte 403, un rol a medida con ver_clave sí, el token de Iris 403, un PON 422', async ({
        client,
        assert,
    }) => {
        const antena = await crearAntena(client, tecnico, await router())
        await estado(fijar(client, tecnico, antena.id, antena.version, CLAVE), 200)

        const { token: soporte } = await usuarioConRoles(['soporte'])
        await estado(client.post(`/api/v1/puntos-acceso/${antena.id}/ver-clave`).bearerToken(soporte), 403)
        await estado(fijar(client, soporte, antena.id, antena.version + 1, 'otra'), 403)

        // asignable a otro rol (p. ej. IT)
        const nombre = unico('rol_it').replace('-', '_')
        const [rol] = (await db.table('core.roles').insert({ nombre }).returning('id')) as Array<{
            id: number
        }>
        const permisos = (await db
            .from('core.permisos')
            .whereIn('nombre', ['red_acceso.ver', 'puntos_acceso.ver_clave'])
            .select('id')) as Array<{ id: number }>
        assert.lengthOf(permisos, 2)
        await db
            .table('core.roles_permisos')
            .multiInsert(permisos.map((p) => ({ role_id: rol!.id, permiso_id: p.id })))
        const it = await usuarioConRoles([nombre])
        const visto = await estado(
            client.post(`/api/v1/puntos-acceso/${antena.id}/ver-clave`).bearerToken(it.token),
            200,
        )
        assert.equal(visto.body().clave, CLAVE)
        await estado(fijar(client, it.token, antena.id, antena.version + 1, 'otra'), 403)

        const iris = await tokenIris()
        await estado(client.post(`/api/v1/puntos-acceso/${antena.id}/ver-clave`).bearerToken(iris), 403)
        await estado(fijar(client, iris, antena.id, antena.version + 1, 'otra'), 403)

        // un puerto PON no guarda clave
        const [olt] = (await db
            .table('network.olts')
            .insert({ nombre: unico('OLT') })
            .returning('id')) as Array<{
            id: number
        }>
        const [pon] = (await db
            .table('network.olt_puertos_pon')
            .insert({ olt_id: olt!.id, identificador: '0/1/1' })
            .returning('id')) as Array<{ id: number }>
        const { token: admin } = await usuarioConRoles(['admin'])
        const r = await client.post(`/api/v1/puntos-acceso/${pon!.id}/ver-clave`).bearerToken(admin)
        r.assertStatus(422)
        assert.equal(r.body().type, 'urn:argosisp:problema:punto_sin_gestion')
        const f = await fijar(client, admin, pon!.id, 1, 'x')
        f.assertStatus(422)
    })
})
