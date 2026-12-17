import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import CrearRouter from '#network/actions/crear_router'
import CrearRedIpv4 from '#network/actions/crear_red_ipv4'
import CrearCliente from '#core/actions/crear_cliente'
import CrearEmpresa from '#core/actions/crear_empresa'
import { nitConVerificador } from '#operacion/demo/datos_gt'
import CrearPlantilla from '#billing/actions/crear_plantilla'
import { PLANTILLAS } from '#operacion/demo/plan'
import { BaseConDatos, EntornoProduccion } from '#operacion/demo/operacion'
import {
    RouterNoElegido,
    RouterSinRed,
    SISTEMA_DEMO_ROUTER,
    cargarDemoEnRouter,
    perfilDemo,
    resolverRouter,
    ultimoNumeroDemo,
    usuarioDemo,
    type OpcionesDemoRouter,
} from '#operacion/demo/router'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import { contextoPrueba, soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { sinIntegracionesReales } from '#tests/operacion/integraciones_demo'

/**
 * `demo:operacion --router` (`argosisp demo`): clientes y servicios de prueba sobre un router ya
 * agregado, por las acciones, con escalones (`--agregar`) y sus guardas. La base es compartida con
 * otras suites: las corridas van con `ignorarOtrosDatos` salvo la prueba de esa guarda.
 */

/**
 * Empresa propia de la suite: el libro de la empresa 1 trae los datos de todas las pruebas anteriores
 * (en la suite completa), así que `afirmarLibro` revisa solo lo que crea la demo, con todos sus
 * invariantes. Al terminar queda inactiva, como en las demás pruebas de multiempresa.
 */
let empresaId: number | undefined
async function empresaDePrueba(): Promise<number> {
    if (empresaId === undefined) {
        const nombre = unico('Demo router')
        const creada = await new CrearEmpresa().execute(
            {
                nit: nitConVerificador(5_000_000 + Math.floor(Math.random() * 3_000_000)),
                razon_social: `${nombre}, S.A.`,
                nombre_comercial: nombre,
            },
            contextoPrueba(),
        )
        empresaId = Number(creada.id)
    }
    return empresaId
}

async function routerDePrueba(conRed = true) {
    const nombre = unico('Router demo')
    // Red y NAS libres: en la suite completa otras pruebas ya crearon redes y routers, y una
    // elección al azar podía traslaparse (`red_traslapada`).
    let x = 0
    let y = 0
    for (let intento = 0; ; intento++) {
        x = 200 + Math.floor(Math.random() * 50)
        y = Math.floor(Math.random() * 250)
        const red = `100.${64 + (x % 50)}.${y}.0/24`
        const ocupada = await db.from('network.redes_ipv4').whereRaw('cidr && ?::cidr', [red]).first()
        const nas = await db.from('network.routers').where('nas_ip', `10.${x}.${y}.1`).first()
        if (!ocupada && !nas) break
        if (intento > 200) throw new Error('No hay una red libre para el router de prueba')
    }
    const ctx = contextoPrueba()
    const router = await new CrearRouter().execute(
        {
            nombre,
            host: `10.${x}.${y}.1`,
            nas_ip: `10.${x}.${y}.1`,
            api_usuario: 'argos',
            api_password: 'clave-api-de-prueba',
            radius_secret: 'secreto-radius-de-prueba',
            modo_seguridad: 'radius',
            tipo_conexion: 'pppoe',
            empresa_sugerida_id: await empresaDePrueba(),
        },
        ctx,
    )
    if (!conRed) return { id: Number(router.id), nombre }
    await new CrearRedIpv4().execute(
        {
            router_id: Number(router.id),
            cidr: `100.${64 + (x % 50)}.${y}.0/24`,
            tipo: 'estatico',
            gateway: `100.${64 + (x % 50)}.${y}.1`,
            nombre: 'Clientes',
            publica: false,
        },
        ctx,
    )
    return { id: Number(router.id), nombre }
}

/**
 * Plantilla propia (residencial día 1: limita con 1 vencida y corta con 2): en la suite completa la
 * base ya trae plantillas de otras pruebas y puede no haber ninguna por defecto.
 */
let plantillaId: number | undefined
async function plantilla(): Promise<number> {
    if (plantillaId === undefined) {
        const p = PLANTILLAS[0]
        const creada = await new CrearPlantilla().execute(
            { nombre: unico('Demo router'), ...p.datos },
            contextoPrueba(),
        )
        plantillaId = Number(creada.id)
    }
    return plantillaId
}

function opciones(router: string, extra: Partial<OpcionesDemoRouter> = {}): OpcionesDemoRouter {
    return {
        plantillaId,
        router,
        clientes: 20,
        meses: 3,
        agregar: false,
        permitirProduccion: false,
        concurrencia: 4,
        semilla: 7,
        ignorarOtrosDatos: true,
        ...extra,
    }
}

test.group('operacion · demo sobre un router (argosisp demo)', (group) => {
    // la base es compartida: lo real que dejaron otras suites (FEL, correo, Iris…) detendría la demo
    group.each.setup(() => sinIntegracionesReales())
    group.teardown(() => soloEmpresaPrincipal())

    test('carga clientes demo en el router, los suma por escalones y se niega sin --agregar', async ({
        assert,
    }) => {
        const router = await routerDePrueba()
        await plantilla()
        // la numeración sigue a lo que ya haya en la base (en la suite, otras pruebas pueden tener demo-…)
        const previo = await ultimoNumeroDemo()
        const r = await cargarDemoEnRouter(opciones(router.nombre))

        assert.equal(r.router.id, router.id)
        // la empresa sugerida del router (activa)
        assert.equal(r.empresa_id, await empresaDePrueba())
        assert.deepEqual(r.errores, { total: 0, por_accion: {}, ejemplos: [] })
        assert.equal(r.creados.clientes, 20)
        assert.equal(r.creados.servicios, 20)
        assert.equal(r.total_en_router, 20)
        assert.equal(r.usuarios_ppp.primero, usuarioDemo(previo + 1))
        assert.equal(r.usuarios_ppp.ultimo, usuarioDemo(previo + 20))
        // el router no tenía planes: se implementaron los de la demo
        assert.deepEqual(r.planes, ['Demo 10 Mb', 'Demo 25 Mb'])
        assert.isAtLeast(r.creados.facturas, 20 * 2)
        assert.isAbove(r.creados.pagos, 0)

        const servicios = (await db
            .from('core.servicios as s')
            .join('core.ids_externos as x', 'x.entidad_id', 's.id')
            .where({ 'x.sistema': SISTEMA_DEMO_ROUTER, 'x.entidad_tipo': 'servicio' })
            .where('s.router_id', router.id)
            .select('s.id', 's.user_ppp', 's.estado', 's.pass_ppp', 'x.externo_id')) as Array<{
            id: number
            user_ppp: string
            estado: string
            pass_ppp: string
            externo_id: string
        }>
        assert.lengthOf(servicios, 20)
        for (const s of servicios) {
            const n = Number(s.externo_id.slice(2))
            assert.equal(s.user_ppp, usuarioDemo(n))
            // contraseña cifrada (v1), nunca en claro
            assert.match(s.pass_ppp, /^v1\./)
            // al día → activo; los que deben dos periodos ya no están activos
            if (perfilDemo(n) === 0) assert.equal(s.estado, 'activo', s.user_ppp)
            if (perfilDemo(n) === 2) assert.notEqual(s.estado, 'activo', s.user_ppp)
        }
        // los clientes no tienen correo ni teléfono: notify no escribe a nadie real
        const conContacto = await db
            .from('core.clientes as c')
            .join('core.ids_externos as x', 'x.entidad_id', 'c.id')
            .where({ 'x.sistema': SISTEMA_DEMO_ROUTER, 'x.entidad_tipo': 'cliente' })
            .where((q) => q.whereNotNull('c.email').orWhereNotNull('c.movil').orWhereNotNull('c.telefono'))
            .count('* as n')
            .first()
        assert.equal(Number(conContacto!.n), 0)
        // todo por las acciones: auditoría de cada alta
        const auditadas = await db
            .from('audit.acciones')
            .where('accion', 'servicios.crear')
            .whereIn(
                'entidad_id',
                servicios.map((s) => Number(s.id)),
            )
            .count('* as n')
            .first()
        assert.equal(Number(auditadas!.n), 20)
        await afirmarLibro(assert, r.empresa_id)

        // sin --agregar se niega; con --agregar sigue la numeración
        await assert.rejects(() => cargarDemoEnRouter(opciones(router.nombre, { clientes: 2 })), BaseConDatos)
        const r2 = await cargarDemoEnRouter(opciones(String(router.id), { clientes: 3, agregar: true }))
        assert.equal(r2.creados.servicios, 3)
        assert.equal(r2.usuarios_ppp.primero, usuarioDemo(previo + 21))
        assert.equal(r2.usuarios_ppp.ultimo, usuarioDemo(previo + 23))
        assert.equal(r2.total_en_router, 23)
        // los planes ya implementados se reutilizan
        assert.deepEqual(r2.planes, ['Demo 10 Mb', 'Demo 25 Mb'])
        // el libro de la empresa sigue cuadrado con el escalón sumado
        await afirmarLibro(assert, r2.empresa_id)
    }).timeout(300_000)

    test('se niega si la base tiene clientes que no son de la demo', async ({ assert }) => {
        const router = await routerDePrueba()
        await new CrearCliente().execute({ nombre: unico('Cliente real'), nit_cui: 'CF' }, contextoPrueba())
        await assert.rejects(
            () => cargarDemoEnRouter(opciones(router.nombre, { ignorarOtrosDatos: false, agregar: true })),
            BaseConDatos,
        )
    })

    test('router sin redes IPv4: se niega antes de crear nada', async ({ assert }) => {
        const router = await routerDePrueba(false)
        const contar = async () => {
            const fila = (await db
                .from('core.ids_externos')
                .where({ sistema: SISTEMA_DEMO_ROUTER, entidad_tipo: 'cliente' })
                .count('* as n')
                .first()) as { n: string }
            return Number(fila.n)
        }
        const antes = await contar()
        await assert.rejects(
            () => cargarDemoEnRouter(opciones(router.nombre, { agregar: true })),
            RouterSinRed,
        )
        assert.equal(await contar(), antes)
    })

    test('router desconocido: error con la lista para elegir', async ({ assert }) => {
        try {
            await resolverRouter('no-existe-este-router')
            assert.fail('debió fallar')
        } catch (error) {
            assert.instanceOf(error, RouterNoElegido)
            assert.isAbove((error as RouterNoElegido).routers.length, 0)
        }
    })

    test('con NODE_ENV=production solo con permitirProduccion', async ({ assert }) => {
        const antes = process.env.NODE_ENV
        process.env.NODE_ENV = 'production'
        try {
            await assert.rejects(() => cargarDemoEnRouter(opciones('cualquiera')), EntornoProduccion)
            // con la marca pasa la guarda (y falla después por el router, que no existe)
            await assert.rejects(
                () => cargarDemoEnRouter(opciones('no-existe', { permitirProduccion: true })),
                RouterNoElegido,
            )
        } finally {
            process.env.NODE_ENV = antes
        }
    })
})
