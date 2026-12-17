import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import {
    crearClienteFila,
    crearEmpresaFila,
    crearPlanFila,
    crearRouterFila,
    crearServicioFila,
    crearZonaFila,
    ipUnica,
    redUnica,
} from '#tests/core/fabricas'
import { escenario, unicoBd } from '#tests/billing/ayudas_billing'
import ImportarFacturaPendiente from '#billing/actions/importar_factura_pendiente'
import RegistrarPagoHistorico from '#billing/actions/registrar_pago_historico'
import { refrescarResumenes } from '#billing/reportes/resumenes'
import { ZONA_NEGOCIO, hoyGuatemala } from '#ledger/fechas'

/**
 * Datos del Inicio aprobado el 16 dic (`.claude/diseno/decisiones-pm.md`, «Dashboard», ◆): tendencia de
 * Cartera en `GET /dashboard/resumen`, servicios sin navegar y conectados por router en `GET /routers` y
 * el conteo por estado con `servicios.ver` en `GET /servicios/por-estado`. Cada prueba usa una empresa
 * propia (`X-Empresa-Id`): los conteos no se mezclan con los de otras suites.
 */

async function abrirSesion(servicioId: number, routerId: number) {
    await db.table('network.sesiones').insert({
        servicio_id: servicioId,
        router_id: routerId,
        nas_ip: ipUnica(),
        acct_session_id: unico('ses'),
        user_ppp: unico('ppp'),
    })
}

async function soporteConZona(zonaId: number) {
    const { token, usuario } = await usuarioConRoles([])
    const rol = await db.from('core.roles').where('nombre', 'soporte').firstOrFail()
    await db
        .table('core.usuarios_roles')
        .insert({ usuario_id: usuario.id, role_id: rol.id, alcance_tipo: 'zona', alcance_id: zonaId })
    return token
}

test.group('core · datos del Inicio (16 dic)', (group) => {
    // Las empresas propias de cada prueba se desactivan al terminar: con dos empresas activas, las
    // suites siguientes que dan de alta servicios sin `empresa_id` reciben 422.
    group.each.teardown(() => soloEmpresaPrincipal())

    test('GET /dashboard/resumen: vencido al cierre de cada mes desde el libro y mes_anterior', async ({
        client,
        assert,
    }) => {
        const empresaId = await crearEmpresaFila()
        const { servicioId, clienteId } = await escenario({
            fecha_instalacion: '2026-01-01',
            servicio: { empresa_id: empresaId },
        })
        const hoy = hoyGuatemala()
        const mes = DateTime.fromISO(hoy, { zone: ZONA_NEGOCIO }).startOf('month')
        const ctx = contextoPrueba()
        // facturas de hace dos meses y del mes pasado, cada una vence el día 10 de su mes
        for (const atras of [2, 1]) {
            const periodo = mes.minus({ months: atras }).toISODate()!
            await new ImportarFacturaPendiente().execute(
                {
                    clave_externa: await unicoBd('inicio-fact'),
                    servicio_id: servicioId,
                    periodo,
                    emitida_en: periodo,
                    vence_en: mes.minus({ months: atras }).set({ day: 10 }).toISODate()!,
                    total: '150.00',
                    hoy,
                },
                ctx,
            )
        }
        // hoy paga todo: el cierre de los meses pasados no cambia (es lo que se debía entonces)
        await new RegistrarPagoHistorico().execute(
            {
                historico: true,
                id_externo: await unicoBd('inicio-pago'),
                cliente_id: clienteId,
                metodo: 'deposito',
                monto: '300.00',
                fecha: hoy,
            },
            ctx,
        )
        await refrescarResumenes()

        const { token } = await usuarioConRoles(['contabilidad'])
        const respuesta = await estado(
            client
                .get('/api/v1/dashboard/resumen')
                .bearerToken(token)
                .header('X-Empresa-Id', String(empresaId)),
            200,
        )
        const resumen = respuesta.body()
        assert.lengthOf(resumen.series, 12)
        const vencidos = resumen.series.map((s: { vencido: string }) => s.vencido)
        // hace tres meses no había nada; al cierre de hace dos, la primera; al cierre del pasado, las dos
        assert.deepEqual(vencidos.slice(8), ['0.00', '150.00', '300.00', '0.00'])
        assert.deepEqual(vencidos.slice(0, 8), Array(8).fill('0.00'))
        assert.equal(resumen.cartera_vencida.mes_anterior, '300.00')
        // el mes en curso es la cartera de hoy (la vista), ya pagada
        assert.equal(resumen.cartera_vencida.monto, '0.00')
        assert.equal(resumen.series.at(-1).vencido, resumen.cartera_vencida.monto)

        // otra empresa no ve esa historia
        const otraId = await crearEmpresaFila()
        const otra = await estado(
            client.get('/api/v1/dashboard/resumen').bearerToken(token).header('X-Empresa-Id', String(otraId)),
            200,
        )
        assert.equal(otra.body().cartera_vencida.mes_anterior, '0.00')
        assert.isTrue(otra.body().series.every((s: { vencido: string }) => s.vencido === '0.00'))
    })

    test('GET /routers: servicios activos, PPPoE y conectados por router, por empresa y alcance', async ({
        client,
        assert,
    }) => {
        const empresaId = await crearEmpresaFila()
        const zonaA = await crearZonaFila()
        const zonaB = await crearZonaFila()
        const routerId = await crearRouterFila({ empresa_sugerida_id: empresaId })
        const vacioId = await crearRouterFila({ empresa_sugerida_id: empresaId })
        const enA = await crearClienteFila({ zona_id: zonaA })
        const enB = await crearClienteFila({ zona_id: zonaB })
        const servicio = (cliente: number, datos: Record<string, unknown>) =>
            crearServicioFila({ cliente_id: cliente, router_id: routerId, empresa_id: empresaId, ...datos })

        const conectado = await servicio(enA, { estado: 'activo', tipo_conexion: 'pppoe' })
        await abrirSesion(conectado, routerId)
        // sin PPPoE: necesita su IPv4 vigente al confirmar (restricción diferida)
        const red = (await db
            .table('network.redes_ipv4')
            .insert({ router_id: routerId, cidr: redUnica(), tipo: 'estatico' })
            .returning(['id', 'cidr'])) as Array<{ id: number; cidr: string }>
        await db.transaction(async (trx) => {
            const [fila] = (await trx
                .table('core.servicios')
                .insert({
                    cliente_id: enA,
                    router_id: routerId,
                    plan_id: await crearPlanFila(),
                    empresa_id: empresaId,
                    estado: 'activo',
                    tipo_conexion: 'ip_estatica',
                })
                .returning('id')) as Array<{ id: number }>
            await trx.table('network.ipv4_asignaciones').insert({
                servicio_id: fila!.id,
                red_id: red[0]!.id,
                ip: red[0]!.cidr.replace(/\.0\/24$/, '.10'),
            })
        })
        await servicio(enB, { estado: 'limitado', tipo_conexion: 'pppoe' })
        // cortado con sesión (al portal) y retirado: no navegan, no cuentan
        const cortado = await servicio(enB, { estado: 'suspendido', tipo_conexion: 'pppoe' })
        await abrirSesion(cortado, routerId)
        await servicio(enB, { estado: 'retirado', tipo_conexion: 'pppoe' })
        // un servicio de otra empresa en el mismo router no cuenta en esta
        const otraEmpresa = await crearEmpresaFila()
        await crearServicioFila({
            cliente_id: enA,
            router_id: routerId,
            estado: 'activo',
            empresa_id: otraEmpresa,
        })
        // una sesión cerrada no es «conectado ahora»
        const cerrado = await servicio(enB, { estado: 'activo', tipo_conexion: 'pppoe' })
        await db.table('network.sesiones').insert({
            servicio_id: cerrado,
            router_id: routerId,
            nas_ip: ipUnica(),
            acct_session_id: unico('ses'),
            user_ppp: unico('ppp'),
            fin: new Date(),
        })

        const leer = async (token: string) => {
            const respuesta = await estado(
                client
                    .get('/api/v1/routers')
                    .qs({ limit: 200 })
                    .bearerToken(token)
                    .header('X-Empresa-Id', String(empresaId)),
                200,
            )
            const data = respuesta.body().data as Array<Record<string, unknown>>
            const de = (id: number) => {
                const r = data.find((x) => x.id === id)!
                return [r.servicios_activos, r.servicios_pppoe_activos, r.servicios_conectados]
            }
            return { router: de(routerId), vacio: de(vacioId) }
        }

        const { token: admin } = await usuarioConRoles(['admin'])
        const todo = await leer(admin)
        assert.deepEqual(todo.router, [4, 3, 1])
        assert.deepEqual(todo.vacio, [0, 0, 0])

        // soporte con alcance por zona A: solo los servicios de los clientes de su zona
        const soporte = await soporteConZona(zonaA)
        const conAlcance = await leer(soporte)
        assert.deepEqual(conAlcance.router, [2, 1, 1])

        // el detalle y las acciones no los traen (solo el listado)
        const detalle = await estado(client.get(`/api/v1/routers/${routerId}`).bearerToken(admin), 200)
        assert.notProperty(detalle.body(), 'servicios_activos')

        const { construirOpenApi } = await import('#shared/openapi/documento')
        const documento = JSON.parse(await construirOpenApi())
        // `Router` no los lleva; el listado responde `RouterListado` (Router + conteos, obligatorios)
        const { Router: router, RouterListado: listado } = documento.components.schemas
        assert.deepEqual(listado.allOf[0], { $ref: '#/components/schemas/Router' })
        const conteos = listado.allOf[1]
        for (const campo of ['servicios_activos', 'servicios_pppoe_activos', 'servicios_conectados']) {
            assert.notProperty(router.properties, campo)
            assert.property(conteos.properties, campo)
            assert.include(conteos.required, campo)
        }
        const items =
            documento.paths['/api/v1/routers'].get.responses['200'].content['application/json'].schema
                .properties.data.items
        assert.deepEqual(items, { $ref: '#/components/schemas/RouterListado' })
    })

    test('GET /servicios/por-estado: conteos con servicios.ver, empresa activa y alcance, sin montos', async ({
        client,
        assert,
    }) => {
        const empresaId = await crearEmpresaFila()
        const zonaA = await crearZonaFila()
        const zonaB = await crearZonaFila()
        const enA = await crearClienteFila({ zona_id: zonaA })
        const otroA = await crearClienteFila({ zona_id: zonaA })
        const enB = await crearClienteFila({ zona_id: zonaB })
        const servicio = (cliente: number, estadoServicio: string) =>
            crearServicioFila({
                cliente_id: cliente,
                empresa_id: empresaId,
                estado: estadoServicio,
                ...(estadoServicio === 'pendiente_instalacion' ? { instalado_en: null } : {}),
            })
        await servicio(enA, 'activo')
        await servicio(enA, 'activo')
        await servicio(otroA, 'limitado')
        await servicio(enB, 'suspendido')
        await servicio(enB, 'retirado')
        await servicio(enB, 'pendiente_instalacion')
        // otra empresa: no cuenta
        await crearServicioFila({ cliente_id: enA, estado: 'activo', empresa_id: await crearEmpresaFila() })

        const leer = async (token: string, status = 200) =>
            estado(
                client
                    .get('/api/v1/servicios/por-estado')
                    .bearerToken(token)
                    .header('X-Empresa-Id', String(empresaId)),
                status,
            )

        const { token: tecnico } = await usuarioConRoles(['tecnico'])
        // el técnico no tiene reportes.ver: el resumen con montos le da 403
        await estado(client.get('/api/v1/dashboard/resumen').bearerToken(tecnico), 403)
        const respuestaTecnico = await leer(tecnico)
        const conteo = respuestaTecnico.body()
        assert.deepEqual(conteo, {
            servicios: {
                pendientes_instalacion: 1,
                activos: 2,
                limitados: 1,
                suspendidos: 1,
                retirados: 1,
            },
            clientes: { activos: 1, limitados: 1, cortados: 1 },
        })

        const soporte = await soporteConZona(zonaA)
        const respuestaSoporte = await leer(soporte)
        const conAlcance = respuestaSoporte.body()
        assert.deepEqual(conAlcance.servicios, {
            pendientes_instalacion: 0,
            activos: 2,
            limitados: 1,
            suspendidos: 0,
            retirados: 0,
        })

        // sin servicios.ver: 403
        const { token: sinPermiso } = await usuarioConRoles([])
        await leer(sinPermiso, 403)
    })
})
