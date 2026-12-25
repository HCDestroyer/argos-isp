import { test } from '@japa/runner'
import { construirOpenApi } from '#shared/openapi/documento'
import { estado, usuarioConRoles } from '#tests/ayudas'
import { contextoPrueba, unico } from '#tests/ayudas'
import { crearClienteFila, crearEscenarioRouter, crearPlanFila } from '#tests/core/fabricas'
import CrearAdicional from '#core/actions/crear_adicional'

/**
 * Semana 3, tarea 4: los esquemas de respuesta del núcleo declaran como obligatorio todo lo que la
 * API siempre envía (los nulables siguen nulables). Esta prueba compara cada `required` del
 * esquema con las respuestas reales: si un campo obligatorio falta, el OpenAPI miente.
 */

type Esquema = { required?: string[]; properties?: Record<string, unknown> }

async function esquemas(): Promise<Record<string, Esquema>> {
    return JSON.parse(await construirOpenApi()).components.schemas
}

function exigirCampos(assert: any, esquema: Esquema, valor: Record<string, unknown>, nombre: string) {
    for (const campo of esquema.required ?? []) {
        assert.property(valor, campo, `${nombre}.${campo} es obligatorio en el OpenAPI y la API no lo envía`)
    }
    // y nada de lo que la API envía queda fuera del esquema
    for (const campo of Object.keys(valor)) {
        assert.property(esquema.properties ?? {}, campo, `${nombre}.${campo} no está en el esquema`)
    }
}

/**
 * Propiedades opcionales de verdad (no siempre vienen). Todo lo demás que la API envía es
 * obligatorio en el esquema; ya no quedan pendientes por fixtures del panel.
 */
const OPCIONALES: Record<string, string[]> = {
    // `warnings` solo viene al crear o editar; `referencia` y el contacto en sitio (31 oct, Iris 0.5.0):
    // la API siempre los envía; obligatorios cuando las fixtures del panel los traigan (fila en `a1.md`)
    // `servidor_pppoe_id` y `local_address` (5 nov, red de acceso): igual, hasta las fixtures (fila en `a1.md`)
    Servicio: [
        'warnings',
        'referencia',
        'contacto_nombre',
        'contacto_telefono',
        'servidor_pppoe_id',
        'local_address',
        'local_address_derivado',
        // `codigo`, `nombre` y `precision_m` (21 nov, Iris 0.10.0 A45 y A43): igual, hasta las fixtures
        'codigo',
        'nombre',
        'precision_m',
        // `tipo_servicio`, `componentes` y `puntos` (26 nov, plan v3 T1): igual, hasta las fixtures
        'tipo_servicio',
        'componentes',
        'puntos',
        // `punto_acceso_id`, `punto_acceso` e `ip_publica_pendiente_desde` (3 dic, contratos/antenas.md):
        // igual, hasta las fixtures (fila en `a1.md`)
        'punto_acceso_id',
        'punto_acceso',
        'ip_publica_pendiente_desde',
        // `iptv`, `adicionales` y `nodo` (17 dic, nodo-iptv y diseño «Servicios del cliente» ◆2, ◆3): igual,
        // hasta las fixtures; `nodo` solo viene en las lecturas
        'iptv',
        'adicionales',
        'nodo',
    ],
    // `coincide_en` solo con el filtro `telefono` (Iris 0.6.0 §7.6)
    // `duplicado` (3 dic, respuesta 4 del PM): solo con `posibles_duplicados=true`, como `coincide_en`
    // búsqueda avanzada (16 dic): solo en la lista `GET /clientes` y nunca con el token de Iris;
    // `coincidencias` además solo con `q`
    Cliente: [
        'referencia',
        'coincide_en',
        'duplicado',
        'coincidencias',
        'servicios_resumen',
        'saldo',
        'deuda_dias',
    ],
    // `iris_actor` / `iris_conversacion` (5 nov, Iris 0.6.0 §7.1): la API siempre los envía;
    // obligatorios cuando las fixtures del panel los traigan (fila en `a1.md`); igual
    // `via_token_id` (10 nov, Iris 0.7.0 A23, actuación vinculada)
    AccionAuditoria: ['iris_actor', 'iris_conversacion', 'via_token_id'],
    // `modo` y `routers` (21 nov, Iris 0.10.0 A40): la API siempre los envía; hasta las fixtures
    // `incluye_ip_publica` (21 nov, decisión del PM 30): igual, hasta las fixtures
    // `tipo_servicio`, `componentes`, `precio_cable` y `precio_iptv` (26 nov, plan v3 T1): igual, hasta las fixtures
    Plan: [
        'warnings',
        'modo',
        'routers',
        'incluye_ip_publica',
        'tipo_servicio',
        'componentes',
        'precio_cable',
        'precio_iptv',
        // IPTV (17 dic, N-A3): igual, hasta las fixtures; `nodo` solo en las lecturas
        'pantallas',
        'equipos_max',
        'grupos',
        'nodo',
    ],
    PlanEfectivo: [
        'modo',
        'routers',
        'incluye_ip_publica',
        'tipo_servicio',
        'componentes',
        'precio_cable',
        'precio_iptv',
        'pantallas',
        'equipos_max',
        'grupos',
    ],
    // `ip_publica` (21 nov, decisión del PM 30): igual, hasta las fixtures
    AdicionalServicio: ['ip_publica'],
    // `csrf` solo con la sesión del panel por cookie
    Me: ['csrf'],
    // nuevos el 28 oct (`zona_id`, editar router), el 29 oct (`serial`, `unido_a_id`, routers
    // duplicados) y el 30 oct (`coordenadas`, Iris 0.3.1): la API siempre los envía; obligatorios
    // cuando las fixtures del panel (`apps/web/fixtures/routers`, A4) los traigan (fila en `a1.md`)
    // y `qos_perfil_id` (30 oct, QoS por clases, `contratos/qos.md`; fila en `a2.md`)
    // y `ipv6_desactivado` (17 dic, rediseño de Redes ◆4): igual, hasta las fixtures (fila en `a1.md`)
    // y `permitir_otros_nas` (25 dic, RADIUS-9 de la auditoría de seguridad): igual (fila en `a2.md`)
    Router: [
        'serial',
        'unido_a_id',
        'zona_id',
        'coordenadas',
        'qos_perfil_id',
        'ipv6_desactivado',
        'permitir_otros_nas',
    ],
}

test.group('OpenAPI estricto · núcleo', () => {
    test('los esquemas del núcleo no tienen propiedades opcionales', async ({ assert }) => {
        const todos = await esquemas()
        for (const nombre of [
            'Router',
            'Servicio',
            'Plan',
            'PlanRouter',
            'PlanEfectivo',
            'Cliente',
            'AccionAuditoria',
            'CambioAuditoria',
            'AdicionalServicio',
            'EmpresaGrupo',
            'Me',
            'SesionPanel',
            'Usuario',
        ]) {
            const e = todos[nombre]!
            const pendientes = OPCIONALES[nombre] ?? []
            assert.sameMembers(
                e.required!,
                Object.keys(e.properties!).filter((p) => !pendientes.includes(p)),
                `${nombre}: required = properties`,
            )
        }
        assert.include(todos.Servicio!.required, 'cliente_nombre')
        assert.include(todos.Servicio!.required, 'tipo_conexion')
        assert.include(todos.Servicio!.required, 'amarre_ip_mac')
        assert.include(todos.Router!.required, 'control_velocidad')
        assert.include(todos.Plan!.required, 'garantizado_pct')
        assert.include(todos.AccionAuditoria!.required, 'actor_nombre')
        assert.include(todos.CambioAuditoria!.required, 'actor_nombre')
    })

    test('las respuestas reales traen todos los campos obligatorios', async ({ client, assert }) => {
        const todos = await esquemas()
        const { token } = await usuarioConRoles(['admin'])
        const { routerId } = await crearEscenarioRouter()
        const planId = await crearPlanFila()

        const router = await estado(client.get(`/api/v1/routers/${routerId}`).bearerToken(token), 200)
        exigirCampos(assert, todos.Router!, router.body(), 'Router')

        const plan = await estado(client.get(`/api/v1/planes/${planId}`).bearerToken(token), 200)
        exigirCampos(assert, todos.Plan!, plan.body(), 'Plan')

        const impl = await estado(
            client
                .put(`/api/v1/planes/${planId}/routers/${routerId}`)
                .bearerToken(token)
                .json({ profile_ppp: 'argos-prueba' }),
            200,
        )
        exigirCampos(assert, todos.PlanRouter!, impl.body(), 'PlanRouter')

        const disponibles = await estado(
            client.get(`/api/v1/routers/${routerId}/planes`).bearerToken(token),
            200,
        )
        const efectivo = disponibles.body().find((p: { id: number }) => p.id === planId)
        exigirCampos(assert, todos.PlanEfectivo!, efectivo, 'PlanEfectivo')

        const creado = await estado(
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
        exigirCampos(assert, todos.Servicio!, creado.body(), 'Servicio (alta)')
        const servicioId = creado.body().id as number
        const visto = await estado(client.get(`/api/v1/servicios/${servicioId}`).bearerToken(token), 200)
        exigirCampos(assert, todos.Servicio!, visto.body(), 'Servicio')
        const lista = await estado(
            client.get('/api/v1/servicios').qs({ router_id: routerId }).bearerToken(token),
            200,
        )
        exigirCampos(assert, todos.Servicio!, lista.body().data[0], 'Servicio (lista)')
        const suspendido = await estado(
            client
                .post(`/api/v1/servicios/${servicioId}/suspender`)
                .bearerToken(token)
                .json({ motivo: 'prueba' }),
            200,
        )
        exigirCampos(assert, todos.Servicio!, suspendido.body(), 'Servicio (acción)')

        const cliente = await estado(
            client.get(`/api/v1/clientes/${creado.body().cliente_id}`).bearerToken(token),
            200,
        )
        exigirCampos(assert, todos.Cliente!, cliente.body(), 'Cliente')

        const acciones = await estado(
            client.get('/api/v1/bitacora/acciones').qs({ limit: 5 }).bearerToken(token),
            200,
        )
        exigirCampos(assert, todos.AccionAuditoria!, acciones.body().data[0], 'AccionAuditoria')
        const cambios = await estado(
            client
                .get('/api/v1/bitacora/cambios')
                .qs({ entidad_tipo: 'servicio', entidad_id: servicioId })
                .bearerToken(token),
            200,
        )
        exigirCampos(assert, todos.CambioAuditoria!, cambios.body().data[0], 'CambioAuditoria')

        const adicional = await new CrearAdicional().execute(
            { codigo: unico('EST').toUpperCase(), nombre: unico('Adicional') },
            contextoPrueba(),
        )
        const asignado = await estado(
            client
                .post(`/api/v1/servicios/${servicioId}/adicionales`)
                .bearerToken(token)
                .json({ adicional_id: adicional.id, modalidad: 'cobrado', precio: '25.00' }),
            201,
        )
        exigirCampos(assert, todos.AdicionalServicio!, asignado.body(), 'AdicionalServicio')
        const adicionales = await estado(
            client.get(`/api/v1/servicios/${servicioId}/adicionales`).bearerToken(token),
            200,
        )
        exigirCampos(
            assert,
            todos.AdicionalServicio!,
            adicionales.body().data[0],
            'AdicionalServicio (lista)',
        )

        const empresas = await estado(client.get('/api/v1/empresas').bearerToken(token), 200)
        exigirCampos(assert, todos.EmpresaGrupo!, empresas.body()[0], 'EmpresaGrupo (lista)')
        const empresa = await estado(client.get('/api/v1/empresas/1').bearerToken(token), 200)
        exigirCampos(assert, todos.EmpresaGrupo!, empresa.body(), 'EmpresaGrupo')
    })

    test('Me, Usuario y las sesiones traen todos los campos obligatorios', async ({ client, assert }) => {
        const todos = await esquemas()
        const { usuario, token, password } = await usuarioConRoles(['admin'])
        const me = await estado(client.get('/api/v1/me').bearerToken(token), 200)
        exigirCampos(assert, todos.Me!, me.body(), 'Me')

        const login = await estado(
            client.post('/api/v1/auth/login').json({ email: usuario.email, password }),
            200,
        )
        exigirCampos(assert, todos.Me!, login.body().usuario, 'SesionIniciada.usuario')
        assert.isString(login.body().usuario.expira_max_en)

        const panel = await estado(
            client
                .post('/api/v1/auth/sesion')
                .header('Origin', 'http://localhost:3000')
                .json({ email: usuario.email, password }),
            200,
        )
        exigirCampos(assert, todos.SesionPanel!, panel.body(), 'SesionPanel')
        exigirCampos(assert, todos.Me!, panel.body().usuario, 'SesionPanel.usuario')
        assert.equal(panel.body().usuario.expira_max_en, panel.body().expira_max_en)

        const visto = await estado(client.get(`/api/v1/usuarios/${usuario.id}`).bearerToken(token), 200)
        exigirCampos(assert, todos.Usuario!, visto.body(), 'Usuario')
        const lista = await estado(client.get('/api/v1/usuarios').bearerToken(token), 200)
        exigirCampos(assert, todos.Usuario!, lista.body().data[0], 'Usuario (lista)')
    })
})
