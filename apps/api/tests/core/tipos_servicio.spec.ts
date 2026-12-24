import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import AprovisionarServicio from '#integraciones/equipos/actions/aprovisionar_servicio'
import { capacidadesDe } from '#core/tipos_servicio'
import { contextoPrueba, estado, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEscenarioRouter, crearPlanFila, crearRouterFila } from '#tests/core/fabricas'

/**
 * Plan v3, lote T1 (`contratos/tipos-servicio.md`): tipo de servicio de los servicios, sus eventos y las
 * operaciones que no aplican a un servicio sin router (cable).
 */

async function eventos(requestId: string) {
    const filas = await db.from('audit.outbox').where('request_id', requestId).orderBy('id')
    return filas.map((f) => ({ evento: f.evento as string, payload: f.payload }))
}

/**
 * Servicio de cable: sin router. Fila directa (el alta de cable llega en T2); conserva las credenciales
 * porque el CHECK `servicios_credenciales_por_tipo` todavía las pide.
 */
async function servicioCable(estadoServicio = 'pendiente_instalacion') {
    const planCable = await crearPlanFila({
        tipo_servicio: 'cable',
        componentes: '{cable}',
        bajada_kbps: null,
        subida_kbps: null,
    })
    const clienteId = await crearClienteFila()
    const [fila] = (await db
        .table('core.servicios')
        .insert({
            cliente_id: clienteId,
            router_id: null,
            plan_id: planCable,
            tipo_servicio: 'cable',
            user_ppp: unico('cable'),
            pass_ppp: 'cifrada',
            estado: estadoServicio,
            ...(estadoServicio === 'pendiente_instalacion' ? { instalado_en: null } : {}),
        })
        .returning('id')) as Array<{ id: number }>
    return { id: fila!.id, planCable }
}

test.group('Tipos de servicio · capacidades', () => {
    test('tabla de capacidades de los cuatro tipos', ({ assert }) => {
        assert.deepEqual(capacidadesDe('internet'), {
            requiereRouter: true,
            requiereVelocidad: true,
            admiteLimitado: true,
            componentes: ['internet'],
            corteSmartolt: false,
        })
        assert.containsSubset(capacidadesDe('cable'), {
            requiereRouter: false,
            requiereVelocidad: false,
            admiteLimitado: false,
            corteSmartolt: true,
        })
        // IPTV nunca se limita: solo se corta o se activa
        assert.containsSubset(capacidadesDe('iptv'), {
            requiereRouter: true,
            requiereVelocidad: true,
            admiteLimitado: false,
            corteSmartolt: false,
        })
        // mixto: router siempre (tiene internet o IPTV); limitado solo con internet; SmartOLT solo con cable
        assert.containsSubset(capacidadesDe('mixto', ['internet', 'cable']), {
            requiereRouter: true,
            admiteLimitado: true,
            corteSmartolt: true,
        })
        assert.containsSubset(capacidadesDe('mixto', ['cable', 'iptv']), {
            requiereRouter: true,
            admiteLimitado: false,
            corteSmartolt: true,
        })
        assert.containsSubset(capacidadesDe('mixto', ['internet', 'iptv']), {
            admiteLimitado: true,
            corteSmartolt: false,
        })
    })
})

test.group('Servicios · tipo de servicio', () => {
    test('todo servicio existente es internet y GET trae tipo_servicio y componentes', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { routerId } = await crearEscenarioRouter()
        const clienteId = await crearClienteFila()
        const planId = await crearPlanFila()
        const [fila] = (await db
            .table('core.servicios')
            .insert({
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: planId,
                user_ppp: unico('p'),
                pass_ppp: 'x',
            })
            .returning('id')) as Array<{ id: number }>
        const visto = await estado(client.get(`/api/v1/servicios/${fila!.id}`).bearerToken(token), 200)
        assert.containsSubset(visto.body(), {
            tipo_servicio: 'internet',
            componentes: ['internet'],
            puntos: null,
        })
        const lista = await estado(
            client.get('/api/v1/servicios').qs({ cliente_id: clienteId }).bearerToken(token),
            200,
        )
        assert.containsSubset(lista.body().data[0], { tipo_servicio: 'internet', componentes: ['internet'] })
    })

    test('alta con plan IPTV: tipo del plan, componentes y servicio.creado con tipo_servicio y componentes', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const { routerId } = await crearEscenarioRouter()
        const planId = await crearPlanFila({
            tipo_servicio: 'iptv',
            componentes: '{iptv}',
            bajada_limitada_kbps: 1024,
            subida_limitada_kbps: 512,
        })
        const clienteId = await crearClienteFila()
        const requestId = unico('req')
        const creado = await estado(
            client.post('/api/v1/servicios').bearerToken(token).header('X-Request-Id', requestId).json({
                plantilla_facturacion_id: null,
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: planId,
                puntos: 3,
            }),
            201,
        )
        assert.containsSubset(creado.body(), { tipo_servicio: 'iptv', componentes: ['iptv'], puntos: 3 })
        const evs = await eventos(requestId)
        const evento = evs.find((e) => e.evento === 'servicio.creado')!
        assert.containsSubset(evento.payload, {
            servicio_id: creado.body().id,
            router_id: routerId,
            plan_id: planId,
            tipo_servicio: 'iptv',
            componentes: ['iptv'],
        })
    })

    test('tipo distinto al del plan: 422 y nada se crea', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const { routerId } = await crearEscenarioRouter()
        const planId = await crearPlanFila()
        const clienteId = await crearClienteFila()
        const rechazo = await estado(
            client.post('/api/v1/servicios').bearerToken(token).json({
                plantilla_facturacion_id: null,
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: planId,
                tipo_servicio: 'iptv',
            }),
            422,
        )
        assert.deepEqual(
            rechazo.body().errors.map((e: { field: string; rule: string }) => [e.field, e.rule]),
            [['tipo_servicio', 'tipo_servicio_distinto']],
        )
        const filas = await db.from('core.servicios').where('cliente_id', clienteId).count('* as n')
        assert.equal(Number(filas[0]!.n), 0)
        // y la base lo exige aunque se salte la API: el trigger responde check_violation
        await assert.rejects(
            () =>
                db.table('core.servicios').insert({
                    cliente_id: clienteId,
                    router_id: routerId,
                    plan_id: planId,
                    tipo_servicio: 'iptv',
                    user_ppp: unico('p'),
                    pass_ppp: 'x',
                }),
            /no coincide con el del plan/,
        )
    })

    test('alta de cable por la API sin router (T2): sin IP, PPPoE ni AAA; un router que llega se ignora', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const routerId = await crearRouterFila()
        const planCable = await crearPlanFila({
            tipo_servicio: 'cable',
            componentes: '{cable}',
            bajada_kbps: null,
            subida_kbps: null,
        })
        const clienteId = await crearClienteFila()
        const sinRouter = await estado(
            client.post('/api/v1/servicios').bearerToken(token).json({
                plantilla_facturacion_id: null,
                cliente_id: clienteId,
                router_id: null,
                plan_id: planCable,
                puntos: 2,
            }),
            201,
        )
        const s = sinRouter.body()
        assert.isNull(s.router_id)
        assert.equal(s.tipo_servicio, 'cable')
        assert.isNull(s.user_ppp)
        assert.isNull(s.ipv4)
        assert.isNull(s.prefijo_delegado_v6)
        assert.equal(s.puntos, 2)
        assert.deepEqual(s.warnings, [])
        const evs = await db.from('audit.outbox').whereRaw(`payload->>'servicio_id' = ?`, [String(s.id)])
        assert.deepEqual(
            evs.map((e) => e.evento),
            ['servicio.creado'],
        )
        assert.isNull(evs[0].payload.router_id)

        // omitido también vale; con router, se ignora con advertencia
        const conRouter = await estado(
            client.post('/api/v1/servicios').bearerToken(token).json({
                plantilla_facturacion_id: null,
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: planCable,
            }),
            201,
        )
        assert.isNull(conRouter.body().router_id)
        assert.deepEqual(
            conRouter.body().warnings.map((w: { codigo: string }) => w.codigo),
            ['router_ignorado_cable'],
        )

        // en otro tipo el router sigue siendo obligatorio
        const planInternet = await crearPlanFila()
        const falta = await estado(
            client.post('/api/v1/servicios').bearerToken(token).json({
                plantilla_facturacion_id: null,
                cliente_id: clienteId,
                plan_id: planInternet,
            }),
            422,
        )
        assert.equal(falta.body().errors[0].field, 'router_id')
    })

    test('filtro tipo_servicio en /servicios', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { routerId } = await crearEscenarioRouter()
        const planIptv = await crearPlanFila({ tipo_servicio: 'iptv', componentes: '{iptv}' })
        const planInternet = await crearPlanFila()
        const clienteId = await crearClienteFila()
        const insertar = async (plan_id: number, tipo_servicio: string) =>
            Number(
                (
                    (await db
                        .table('core.servicios')
                        .insert({
                            cliente_id: clienteId,
                            router_id: routerId,
                            plan_id,
                            tipo_servicio,
                            user_ppp: unico('p'),
                            pass_ppp: 'x',
                        })
                        .returning('id')) as Array<{ id: number }>
                )[0]!.id,
            )
        const iptv = await insertar(planIptv, 'iptv')
        const internet = await insertar(planInternet, 'internet')
        const { cable } = await servicioCable().then((c) => ({ cable: c.id }))
        const ids = async (tipo: string) => {
            const respuesta = await estado(
                client.get('/api/v1/servicios').qs({ tipo_servicio: tipo, limit: 200 }).bearerToken(token),
                200,
            )
            return respuesta.body().data.map((x: { id: number }) => x.id) as number[]
        }
        const iptvs = await ids('iptv')
        assert.include(iptvs, iptv)
        assert.notInclude(iptvs, internet)
        assert.include(await ids('internet'), internet)
        const cables = await ids('cable')
        assert.include(cables, cable)
        assert.notInclude(cables, iptv)
        // el alcance por router no ve el cable (no tiene router)
        const sin = await ids('mixto')
        assert.notInclude(sin, cable)
    })

    test('cambiar a un plan de otro tipo exige confirmar tipo_servicio y emite servicio.config_cambiada con tipo_servicio', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['soporte'])
        const { routerId } = await crearEscenarioRouter()
        const planInternet = await crearPlanFila({ bajada_limitada_kbps: 1024, subida_limitada_kbps: 512 })
        const planIptv = await crearPlanFila({
            tipo_servicio: 'iptv',
            componentes: '{iptv}',
            bajada_limitada_kbps: 1024,
            subida_limitada_kbps: 512,
        })
        const clienteId = await crearClienteFila()
        const creado = await estado(
            client.post('/api/v1/servicios').bearerToken(token).json({
                plantilla_facturacion_id: null,
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: planInternet,
            }),
            201,
        )
        const id = creado.body().id

        // sin confirmar el tipo: 422 y nada cambia
        const sin = await estado(
            client.put(`/api/v1/servicios/${id}`).bearerToken(token).json({ version: 1, plan_id: planIptv }),
            422,
        )
        assert.equal(sin.body().errors[0].rule, 'tipo_servicio_distinto')
        const fila = await db.from('core.servicios').where('id', id).firstOrFail()
        assert.equal(fila.plan_id, Number(planInternet))
        assert.equal(fila.tipo_servicio, 'internet')

        const requestId = unico('req')
        const editado = await estado(
            client
                .put(`/api/v1/servicios/${id}`)
                .bearerToken(token)
                .header('X-Request-Id', requestId)
                .json({ version: 1, plan_id: planIptv, tipo_servicio: 'iptv' }),
            200,
        )
        assert.containsSubset(editado.body(), {
            tipo_servicio: 'iptv',
            componentes: ['iptv'],
            plan_id: planIptv,
        })
        const emitidos = await eventos(requestId)
        const config = emitidos.find((e) => e.evento === 'servicio.config_cambiada')!
        assert.sameMembers(config.payload.campos, ['plan', 'tipo_servicio'])

        // tipo igual al actual pero distinto al del plan: 422
        await estado(
            client
                .put(`/api/v1/servicios/${id}`)
                .bearerToken(token)
                .json({ version: 2, tipo_servicio: 'internet' }),
            422,
        )
    })
})

test.group('Servicios · cable sin router (tipo_sin_router)', () => {
    async function sinEfectos(
        assert: { equal: (a: unknown, b: unknown) => void },
        id: number,
        antes: { version: number; plan_id: number },
    ) {
        const fila = await db.from('core.servicios').where('id', id).firstOrFail()
        assert.equal(fila.version, antes.version)
        assert.equal(Number(fila.plan_id), antes.plan_id)
        assert.equal(fila.router_id, null)
        const outbox = await db
            .from('audit.outbox')
            .whereRaw(`payload->>'servicio_id' = ?`, [String(id)])
            .count('* as n')
        assert.equal(Number(outbox[0]!.n), 0)
        const ips = await db.from('network.ipv4_asignaciones').where('servicio_id', id).count('* as n')
        assert.equal(Number(ips[0]!.n), 0)
    }

    test('reservar-ip responde 422 tipo_sin_router, sin efectos', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { id, planCable } = await servicioCable()
        const antes = { version: 1, plan_id: Number(planCable) }
        const rechazo = await estado(
            client
                .post(`/api/v1/servicios/${id}/reservar-ip`)
                .bearerToken(token)
                .header('Idempotency-Key', unico('k'))
                .json({ origen_tipo: 'panel', origen_id: unico('o') }),
            422,
        )
        assert.equal(rechazo.body().type, 'urn:argosisp:problema:tipo_sin_router')
        await sinEfectos(assert, id, antes)
    })

    // Iris 0.15.1 (§13.4): `cambiar-plan` ya no responde `tipo_sin_router`; cruza tipos y, si el plan
    // nuevo agrega internet a un cable sin `router_id`, responde `router_requerido` sin efectos
    test('cambiar-plan de cable a internet sin router_id: 422 router_requerido, sin efectos', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { id, planCable } = await servicioCable()
        const planInternet = await crearPlanFila()
        const rechazo = await estado(
            client
                .post(`/api/v1/servicios/${id}/cambiar-plan`)
                .bearerToken(token)
                .header('Idempotency-Key', unico('k'))
                .json({
                    plan_id: planInternet,
                    motivo: 'mas_velocidad',
                    origen_tipo: 'panel',
                    origen_id: unico('o'),
                }),
            422,
        )
        assert.equal(rechazo.body().type, 'urn:argosisp:problema:router_requerido')
        await sinEfectos(assert, id, { version: 1, plan_id: Number(planCable) })
    })

    test('aprovisionar responde 422 tipo_sin_router, sin efectos', async ({ assert }) => {
        const { id, planCable } = await servicioCable()
        await assert.rejects(
            () =>
                new AprovisionarServicio().execute(
                    { servicio_id: id, equipo: { tipo: 'ont', serie: unico('ONT') } },
                    contextoPrueba(),
                ),
            /no usa router/,
        )
        await sinEfectos(assert, id, { version: 1, plan_id: Number(planCable) })
        const aprov = await db
            .from('integraciones.aprovisionamientos')
            .where('servicio_id', id)
            .count('* as n')
        assert.equal(Number(aprov[0]!.n), 0)
    })

    test('editar un servicio de cable (T2): datos sí, sin router; un campo de red es 422 tipo_sin_router', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { id, planCable } = await servicioCable('activo')
        const rechazo = await estado(
            client
                .put(`/api/v1/servicios/${id}`)
                .bearerToken(token)
                .json({ version: 1, ipv4: '100.64.200.10' }),
            422,
        )
        assert.equal(rechazo.body().errors[0].field, 'ipv4')
        assert.equal(rechazo.body().errors[0].rule, 'tipo_sin_router')
        await sinEfectos(assert, id, { version: 1, plan_id: Number(planCable) })

        const editado = await estado(
            client
                .put(`/api/v1/servicios/${id}`)
                .bearerToken(token)
                .json({ version: 1, direccion: 'Zona 3', router_id: await crearRouterFila() }),
            200,
        )
        assert.containsSubset(editado.body(), {
            direccion: 'Zona 3',
            router_id: null,
            tipo_servicio: 'cable',
        })
        assert.deepInclude(
            editado.body().warnings.map((w: { codigo: string }) => w.codigo),
            'router_ignorado_cable',
        )
        const salida = await eventos(editado.header('x-request-id')!)
        assert.deepEqual(
            salida.map((e) => e.evento),
            ['servicio.datos_cambiados'],
        )
    })

    test('el servicio de cable se lee con router_id null y su plan sin velocidad', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { id } = await servicioCable()
        const visto = await estado(client.get(`/api/v1/servicios/${id}`).bearerToken(token), 200)
        assert.containsSubset(visto.body(), {
            router_id: null,
            tipo_servicio: 'cable',
            componentes: ['cable'],
        })
        const config = await estado(
            client.get(`/api/v1/servicios/${id}/configuracion-efectiva`).bearerToken(token),
            200,
        )
        assert.equal(config.body().plan.rate_limit, '')
    })
})

test.group('Servicios · pasar a cable y volver (T2)', () => {
    const planCableFila = () =>
        crearPlanFila({
            tipo_servicio: 'cable',
            componentes: '{cable}',
            bajada_kbps: null,
            subida_kbps: null,
        })

    async function servicioInternet(client: any, token: string) {
        const { routerId } = await crearEscenarioRouter()
        const planId = await crearPlanFila()
        const r = await estado(
            client
                .post('/api/v1/servicios')
                .bearerToken(token)
                .json({
                    plantilla_facturacion_id: null,
                    cliente_id: await crearClienteFila(),
                    router_id: routerId,
                    plan_id: planId,
                }),
            201,
        )
        return { servicio: r.body() as Record<string, any>, routerId, planId }
    }

    test('a cable: libera IPs y PPPoE, router null, eventos para coa y routeros', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { servicio } = await servicioInternet(client, token)
        assert.isNotNull(servicio.ipv4)
        assert.isNotNull(servicio.user_ppp)
        const planCable = await planCableFila()

        // sin confirmar el tipo: 422 tipo_servicio_distinto
        const sinConfirmar = await estado(
            client
                .put(`/api/v1/servicios/${servicio.id}`)
                .bearerToken(token)
                .json({ version: servicio.version, plan_id: planCable }),
            422,
        )
        assert.equal(sinConfirmar.body().errors[0].rule, 'tipo_servicio_distinto')

        const r = await estado(
            client
                .put(`/api/v1/servicios/${servicio.id}`)
                .bearerToken(token)
                .json({ version: servicio.version, plan_id: planCable, tipo_servicio: 'cable' }),
            200,
        )
        assert.containsSubset(r.body(), {
            router_id: null,
            tipo_servicio: 'cable',
            tipo_conexion: 'ip_estatica',
            user_ppp: null,
            ipv4: null,
            prefijo_enlace_v6: null,
            prefijo_delegado_v6: null,
            ipv6_modo: 'ninguno',
        })
        const vigentes4 = await db
            .from('network.ipv4_asignaciones')
            .where('servicio_id', servicio.id)
            .whereNull('fin')
            .count('* as n')
        assert.equal(Number(vigentes4[0]!.n), 0)
        const vigentes6 = await db
            .from('network.ipv6_asignaciones')
            .where('servicio_id', servicio.id)
            .whereNull('fin')
            .count('* as n')
        assert.equal(Number(vigentes6[0]!.n), 0)

        const salida = await eventos(r.header('x-request-id')!)
        const config = salida.find((e) => e.evento === 'servicio.config_cambiada')!
        assert.includeMembers(config.payload.campos, [
            'plan',
            'router',
            'ips',
            'tipo_servicio',
            'tipo_conexion',
        ])
        assert.equal(config.payload.router_anterior_id, servicio.router_id)
        const asignacion = salida.find((e) => e.evento === 'asignacion.cambiada')!
        assert.containsSubset(asignacion.payload, {
            servicio_id: servicio.id,
            ipv4: [],
            prefijo_enlace_v6: null,
            prefijo_delegado_v6: null,
        })
        const cambio = await db
            .from('audit.cambios')
            .where({ entidad_tipo: 'servicio', entidad_id: servicio.id, campo: 'router_id' })
            .orderBy('id', 'desc')
            .firstOrFail()
        assert.isNull(cambio.despues)
    })

    test('de cable a internet: pide router y asigna IP como en el alta', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const { servicio, routerId, planId } = await servicioInternet(client, token)
        const planCable = await planCableFila()
        const cable = await estado(
            client
                .put(`/api/v1/servicios/${servicio.id}`)
                .bearerToken(token)
                .json({ version: servicio.version, plan_id: planCable, tipo_servicio: 'cable' }),
            200,
        )

        const sinRouter = await estado(
            client
                .put(`/api/v1/servicios/${servicio.id}`)
                .bearerToken(token)
                .json({ version: cable.body().version, plan_id: planId, tipo_servicio: 'internet' }),
            422,
        )
        assert.equal(sinRouter.body().errors[0].field, 'router_id')

        const r = await estado(
            client.put(`/api/v1/servicios/${servicio.id}`).bearerToken(token).json({
                version: cable.body().version,
                plan_id: planId,
                tipo_servicio: 'internet',
                router_id: routerId,
            }),
            200,
        )
        assert.containsSubset(r.body(), {
            router_id: routerId,
            tipo_servicio: 'internet',
            tipo_conexion: 'pppoe',
        })
        assert.isNotNull(r.body().ipv4)
        assert.isNotNull(r.body().user_ppp)
        const salida = await eventos(r.header('x-request-id')!)
        const config = salida.find((e) => e.evento === 'servicio.config_cambiada')!
        assert.includeMembers(config.payload.campos, ['plan', 'router', 'ips', 'tipo_servicio'])
        assert.isDefined(salida.find((e) => e.evento === 'asignacion.cambiada'))
        // venía de cable: no tenía router
        assert.isNull(config.payload.router_anterior_id)
    })
})
