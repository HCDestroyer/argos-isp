import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import CrearCuenta from '#ledger/actions/crear_cuenta'

/**
 * `cuenta_ingreso` en el `POST`/`PUT` de planes y adicionales (pedido de A3 del 16 dic,
 * `contratos/cuentas-ingreso.md` §3): se asigna con `AsignarCuentasIngreso` en la misma transacción,
 * por componente en los combos, y cambiarla exige `libro.asignar_cuentas`. Postgres real.
 */

async function subcuenta(): Promise<{ id: number; codigo: string }> {
    const padre = await db.from('ledger.cuentas').where('codigo', '4.1').select('id').firstOrFail()
    const c = await new CrearCuenta().execute(
        { padre_id: Number(padre.id), nombre: unico('Ingresos por'), empresa_id: 1 },
        contextoPrueba(),
    )
    return { id: Number(c.id), codigo: c.codigo }
}

async function cuentasDe(ambito: 'plan' | 'adicional', referenciaId: number) {
    const filas = (await db
        .from('billing.cuentas_ingreso as ci')
        .leftJoin('ledger.cuentas as c', 'c.id', 'ci.cuenta_id')
        .where({ 'ci.empresa_id': 1, 'ci.ambito': ambito, 'ci.referencia_id': referenciaId })
        .orderBy('ci.componente')
        .select('ci.componente', 'c.codigo', 'ci.version')) as Array<{
        componente: string | null
        codigo: string | null
        version: number
    }>
    return filas.map((f) => [f.componente, f.codigo, Number(f.version)])
}

function cuerpoPlan(extra: Record<string, unknown> = {}) {
    return {
        nombre: unico('Plan cuenta'),
        precio: '300.00',
        bajada_kbps: 20480,
        subida_kbps: 5120,
        bajada_limitada_kbps: 2048,
        subida_limitada_kbps: 1024,
        ...extra,
    }
}

/** Usuario con un rol a medida (sin `libro.asignar_cuentas`). */
async function usuarioConPermisos(permisos: string[]) {
    const nombre = unico('rol_cuentas').replaceAll('-', '_')
    const [rol] = (await db.table('core.roles').insert({ nombre }).returning('id')) as Array<{ id: number }>
    const ids = (await db.from('core.permisos').whereIn('nombre', permisos).select('id')) as Array<{
        id: number
    }>
    await db
        .table('core.roles_permisos')
        .multiInsert(ids.map((p) => ({ role_id: rol!.id, permiso_id: p.id })))
    return usuarioConRoles([nombre])
}

test.group('Planes y adicionales · cuenta de ingreso en el formulario', (group) => {
    group.each.setup(() => soloEmpresaPrincipal())

    test('plan: crear con cuenta, cambiarla y volver a la de siempre, con evento y auditoría', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const propia = await subcuenta()
        const creado = await estado(
            client
                .post('/api/v1/planes')
                .bearerToken(token)
                .json(cuerpoPlan({ cuenta_ingreso: { cuenta_id: propia.id } })),
            201,
        )
        const planId = Number(creado.body().id)
        const requestId = String(creado.header('x-request-id'))
        assert.deepEqual(await cuentasDe('plan', planId), [['internet', propia.codigo, 1]])
        const evento = await db
            .from('audit.outbox')
            .where({ evento: 'libro.cuentas_ingreso_cambiadas', request_id: requestId })
            .firstOrFail()
        assert.containsSubset(evento.payload, {
            empresa_id: 1,
            ambito: 'plan',
            referencias: [{ id: planId, componente: 'internet', de: null, a: propia.codigo }],
        })
        // la anidada audita con el mismo request_id
        const acciones = await db.from('audit.acciones').where('request_id', requestId).select('accion')
        assert.includeMembers(
            acciones.map((a) => a.accion),
            ['planes.crear', 'libro.asignar_cuentas'],
        )

        // la misma cuenta: no cambia nada
        const igual = await estado(
            client
                .put(`/api/v1/planes/${planId}`)
                .bearerToken(token)
                .json({ version: creado.body().version, cuenta_ingreso: { cuenta_id: propia.id } }),
            200,
        )
        assert.deepEqual(await cuentasDe('plan', planId), [['internet', propia.codigo, 1]])

        await estado(
            client
                .put(`/api/v1/planes/${planId}`)
                .bearerToken(token)
                .json({ version: igual.body().version, cuenta_ingreso: { cuenta_id: null } }),
            200,
        )
        assert.deepEqual(await cuentasDe('plan', planId), [['internet', null, 2]])
    })

    test('combo: una por componente; un componente que el plan no trae es 422 y no guarda el plan', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const internet = await subcuenta()
        const cable = await subcuenta()
        const combo = cuerpoPlan({
            tipo_servicio: 'mixto',
            componentes: ['internet', 'cable'],
            precio_cable: '50.00',
        })
        const creado = await estado(
            client
                .post('/api/v1/planes')
                .bearerToken(token)
                .json({
                    ...combo,
                    cuenta_ingreso: {
                        componentes: [
                            { componente: 'internet', cuenta_id: internet.id },
                            { componente: 'cable', cuenta_id: cable.id },
                        ],
                    },
                }),
            201,
        )
        assert.deepEqual(await cuentasDe('plan', Number(creado.body().id)), [
            ['cable', cable.codigo, 1],
            ['internet', internet.codigo, 1],
        ])

        const nombre = unico('Plan sin iptv')
        const rechazo = await estado(
            client
                .post('/api/v1/planes')
                .bearerToken(token)
                .json({
                    ...combo,
                    nombre,
                    cuenta_ingreso: { componentes: [{ componente: 'iptv', cuenta_id: cable.id }] },
                }),
            422,
        )
        assert.equal(rechazo.body().errors[0].field, 'cuenta_ingreso.componentes.0.componente')
        assert.isNull(await db.from('network.planes').where('nombre', nombre).first())
    })

    test('cuenta no permitida (4.1.02 del sistema): 422 de A3 y no guarda el plan', async ({
        client,
        assert,
    }) => {
        const { token } = await usuarioConRoles(['admin'])
        const mora = await db.from('ledger.cuentas').where('codigo', '4.1.02').select('id').firstOrFail()
        const nombre = unico('Plan mora')
        const r = await estado(
            client
                .post('/api/v1/planes')
                .bearerToken(token)
                .json(cuerpoPlan({ nombre, cuenta_ingreso: { cuenta_id: Number(mora.id) } })),
            422,
        )
        assert.equal(r.body().type, 'urn:argosisp:problema:cuenta_no_permitida')
        assert.isNull(await db.from('network.planes').where('nombre', nombre).first())
    })

    test('sin libro.asignar_cuentas: 403 al cambiarla; sin cuenta o con la misma, guarda', async ({
        client,
        assert,
    }) => {
        const propia = await subcuenta()
        const { token } = await usuarioConPermisos(['planes.crear', 'planes.editar', 'planes.ver'])
        const nombre = unico('Plan sin permiso')
        await estado(
            client
                .post('/api/v1/planes')
                .bearerToken(token)
                .json(cuerpoPlan({ nombre, cuenta_ingreso: { cuenta_id: propia.id } })),
            403,
        )
        assert.isNull(await db.from('network.planes').where('nombre', nombre).first())
        // null = la de siempre, que ya es la que tiene: no pide permiso
        const creado = await estado(
            client
                .post('/api/v1/planes')
                .bearerToken(token)
                .json(cuerpoPlan({ cuenta_ingreso: { cuenta_id: null } })),
            201,
        )
        assert.deepEqual(await cuentasDe('plan', Number(creado.body().id)), [])
    })

    test('adicional: crear y editar con su cuenta (en su empresa)', async ({ client, assert }) => {
        const { token } = await usuarioConRoles(['admin'])
        const propia = await subcuenta()
        const otra = await subcuenta()
        const creado = await estado(
            client
                .post('/api/v1/adicionales')
                .bearerToken(token)
                .json({
                    codigo: unico('CTA').replaceAll('-', '_').toUpperCase().slice(0, 30),
                    nombre: 'Streaming con cuenta',
                    cuenta_ingreso: { cuenta_id: propia.id },
                }),
            201,
        )
        const id = Number(creado.body().id)
        assert.deepEqual(await cuentasDe('adicional', id), [[null, propia.codigo, 1]])
        await estado(
            client
                .put(`/api/v1/adicionales/${id}`)
                .bearerToken(token)
                .json({ version: creado.body().version, cuenta_ingreso: { cuenta_id: otra.id } }),
            200,
        )
        assert.deepEqual(await cuentasDe('adicional', id), [[null, otra.codigo, 2]])
    })
})
