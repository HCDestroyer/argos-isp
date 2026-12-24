import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import CrearEmpresa from '#core/actions/crear_empresa'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import AsignarEmpresasUsuario from '#core/actions/asignar_empresas_usuario'
import { verUsuario } from '#core/consultas/acl'
import { cifrar } from '#shared/cifrado'
import { nitConVerificador } from '#operacion/demo/datos_gt'
import { cargarOperacionDemo, EntornoProduccion, type ResumenDemo } from '#operacion/demo/operacion'
import { cargarDemoEnRouter } from '#operacion/demo/router'
import MarcarCargaDemo from '#operacion/actions/marcar_carga_demo'
import { esEmpresaDemo, esHistoriaDemo, routerEsDemo, servicioEsDemo } from '#shared/empresa_demo'
import { afirmarLibro } from '#tests/contabilidad/verificar_libro'
import { contextoPrueba, soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { sinIntegracionesReales } from '#tests/operacion/integraciones_demo'

/**
 * `demo:operacion --empresa-demo` (decisión del PM vía Iris, 23 dic 2026): una instalación con una
 * empresa real y sus routers recibe 1 empresa demo y **queda idéntica en sus datos**; la carga se
 * repite sin duplicar; la empresa demo entra al alcance del conector de Iris que ya existe y su
 * historia queda marcada. Las guardas de cada salida están en `empresa_demo_guardas.spec.ts`.
 */

/** Tablas de datos «reales» que la demo no puede tocar (filas existentes antes de la carga). */
const TABLAS = [
    'core.empresas',
    'core.clientes',
    'core.servicios',
    'core.zonas',
    'core.roles',
    'core.adicionales',
    'network.routers',
    'network.planes',
    'network.planes_routers',
    'network.redes_ipv4',
    'network.ipv6_bloques',
    'network.ipv6_pools',
    'billing.plantillas_facturacion',
    'billing.facturas',
    'billing.pagos',
    'billing.cuentas_bancarias',
    'ledger.cajas',
    'ledger.asientos',
    'ledger.movimientos',
    'inventario.bodegas',
    'inventario.productos',
    'ledger.proveedores',
    'fiscal.fel_configuracion',
    'notify.configuracion_canales',
    'integraciones.iris_conector',
]

async function tieneId(tabla: string): Promise<boolean> {
    const [esquema, nombre] = tabla.split('.')
    const fila = await db
        .from('information_schema.columns')
        .where({ table_schema: esquema, table_name: nombre, column_name: 'id' })
        .first()
    return Boolean(fila)
}

/**
 * Huella de cada tabla: md5 de las filas existentes (id ≤ el máximo de antes) en texto completo, así
 * cualquier columna que cambie (también `updated_at` o `version`) cambia la huella. El usuario técnico
 * de Iris se excluye: la demo lo suma a su alcance a propósito (se revisa aparte).
 */
async function huella(irisId: number | null, maximos?: Record<string, number>) {
    const resultado: Record<string, { max: number; md5: string | null }> = {}
    for (const tabla of TABLAS) {
        // sin `id` (p. ej. `fiscal.fel_configuracion`, una fila por empresa): por `empresa_id`
        const columna = (await tieneId(tabla)) ? 'id' : 'empresa_id'
        const origen = columna === 'id' ? tabla : 'core.empresas'
        const max =
            maximos?.[tabla] ??
            Number(((await db.from(origen).max('id as n').first()) as { n: string | null }).n ?? 0)
        const { rows } = (await db.rawQuery(
            `SELECT md5(string_agg(t::text, '|' ORDER BY t::text)) AS md5 FROM ${tabla} t WHERE t.${columna} <= ?`,
            [max],
        )) as { rows: Array<{ md5: string | null }> }
        resultado[tabla] = { max, md5: rows[0]?.md5 ?? null }
    }
    // usuarios y sus empresas y roles, sin el usuario técnico de Iris
    const maxUsuario =
        maximos?.['core.usuarios'] ??
        Number(((await db.from('core.usuarios').max('id as n').first()) as { n: string | null }).n ?? 0)
    for (const [tabla, columna] of [
        ['core.usuarios', 'id'],
        ['core.usuarios_empresas', 'usuario_id'],
        ['core.usuarios_roles', 'usuario_id'],
    ] as const) {
        const { rows } = (await db.rawQuery(
            `SELECT md5(string_agg(t::text, '|' ORDER BY t::text)) AS md5 FROM ${tabla} t
              WHERE t.${columna} <= ? AND t.${columna} <> ?`,
            [maxUsuario, irisId ?? 0],
        )) as { rows: Array<{ md5: string | null }> }
        resultado[tabla] = { max: maxUsuario, md5: rows[0]?.md5 ?? null }
    }
    return resultado
}

function maximosDe(h: Awaited<ReturnType<typeof huella>>): Record<string, number> {
    return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, v.max]))
}

/** Una instalación «real»: empresa propia, su router con red, plan implementado, clientes y servicios con historia. */
async function instalacionReal() {
    const empresa = await new CrearEmpresa().execute(
        {
            nit: nitConVerificador(6_000_000 + Math.floor(Math.random() * 2_000_000)),
            razon_social: `${unico('Real')}, S.A.`,
            nombre_comercial: unico('ISP real'),
        },
        contextoPrueba(),
    )
    const empresaId = Number(empresa.id)
    let x = 0
    let y = 0
    for (let intento = 0; ; intento++) {
        x = 1 + Math.floor(Math.random() * 40)
        y = Math.floor(Math.random() * 250)
        const red = `100.${64 + x}.${y}.0/24`
        const ocupada = await db.from('network.redes_ipv4').whereRaw('cidr && ?::cidr', [red]).first()
        const nas = await db
            .from('network.routers')
            .where('nas_ip', `172.${16 + (x % 16)}.${y}.1`)
            .first()
        if (!ocupada && !nas) break
        if (intento > 200) throw new Error('No hay red libre para el router real')
    }
    const { default: CrearRouter } = await import('#network/actions/crear_router')
    const { default: CrearRedIpv4 } = await import('#network/actions/crear_red_ipv4')
    const router = await new CrearRouter().execute(
        {
            nombre: unico('Router real'),
            host: `172.${16 + (x % 16)}.${y}.1`,
            nas_ip: `172.${16 + (x % 16)}.${y}.1`,
            api_usuario: 'argos',
            api_password: 'clave-api-real',
            radius_secret: 'secreto-radius-real',
            modo_seguridad: 'radius',
            tipo_conexion: 'pppoe',
            empresa_sugerida_id: empresaId,
        },
        contextoPrueba(),
    )
    await new CrearRedIpv4().execute(
        {
            router_id: Number(router.id),
            cidr: `100.${64 + x}.${y}.0/24`,
            tipo: 'estatico',
            gateway: `100.${64 + x}.${y}.1`,
            nombre: 'Clientes',
            publica: false,
        },
        contextoPrueba(),
    )
    // clientes, servicios, facturas y pagos «reales» sobre ese router (por las acciones)
    const { default: CrearPlantilla } = await import('#billing/actions/crear_plantilla')
    const { PLANTILLAS } = await import('#operacion/demo/plan')
    const plantilla = await new CrearPlantilla().execute(
        { nombre: unico('Real día 1'), ...PLANTILLAS[0].datos },
        contextoPrueba(),
    )
    const r = await cargarDemoEnRouter({
        router: String(router.id),
        clientes: 6,
        meses: 2,
        // en la suite completa, `demo_router.spec.ts` ya dejó clientes de esa demo: se suman
        agregar: true,
        permitirProduccion: false,
        concurrencia: 2,
        semilla: 77,
        ignorarOtrosDatos: true,
        plantillaId: Number(plantilla.id),
        aceptarIntegracionesReales: null,
    })
    if (r.creados.servicios === 0) throw new Error('la instalación real quedó sin servicios')
    return { empresaId, routerId: Number(router.id) }
}

/** El conector de Iris de la instalación: encendido (en producción lo está) y su usuario técnico con alcance acotado. */
async function conectorIrisEncendido(empresaReal: number): Promise<number> {
    // encendido como en producción (con URL, token y receptor): la empresa demo no se detiene por esto
    const conector = {
        activo: true,
        url_base: 'https://iris.invalid',
        token_cifrado: cifrar(`iris_pat_${'Ab3Cd4Ef'.repeat(5)}`),
        webhook_salida_url: 'https://iris.invalid/api/v1/integraciones/argos/webhooks',
        webhook_salida_secreto_cifrado: cifrar('secreto-de-prueba-iris'),
    }
    const existe = await db.from('integraciones.iris_conector').where('id', 1).first()
    if (existe) await db.from('integraciones.iris_conector').where('id', 1).update(conector)
    else await db.table('integraciones.iris_conector').insert({ id: 1, ...conector })
    const creado = await new GenerarTokenIris().execute({ nombre: unico('Iris prueba') }, contextoPrueba())
    const usuarioId = Number(creado.usuario_id)
    const usuario = await verUsuario(usuarioId)
    await new AsignarEmpresasUsuario().execute(
        { id: usuarioId, version: usuario.version, alcance_global: false, empresas: [1, empresaReal] },
        contextoPrueba(),
    )
    return usuarioId
}

interface Cargada {
    resumen: ResumenDemo
    demoId: number
    real: { empresaId: number; routerId: number }
    irisId: number
    antes: Awaited<ReturnType<typeof huella>>
    inicioRed: number
    dir: string
}

let cargada: Cargada | null = null

let cargando: Promise<Cargada> | null = null

/** La carga corre una vez para todo el grupo (si falla, las demás pruebas fallan con el mismo error). */
function cargar() {
    cargando ??= cargarUnaVez()
    return cargando
}

async function cargarUnaVez(): Promise<Cargada> {
    const real = await instalacionReal()
    const irisId = await conectorIrisEncendido(real.empresaId)
    const antes = await huella(irisId)
    const inicioRed = Number(
        ((await db.from('audit.red').max('id as n').first()) as { n: string | null }).n ?? 0,
    )
    const dir = await mkdtemp(join(tmpdir(), 'empresa-demo-'))
    const resumen = await cargarOperacionDemo({
        clientes: 25,
        empresas: 1,
        semilla: 5151,
        meses: 2,
        concurrencia: 4,
        forzar: false,
        reanudar: false,
        enviar: true,
        empresaDemo: true,
        archivoAvance: join(dir, 'avance.json'),
    })
    const demoId = resumen.empresa_demo!.empresas[0]!.id
    cargada = { resumen, demoId, real, irisId, antes, inicioRed, dir }
    return cargada
}

test.group('operacion · empresa demo en una instalación real', (group) => {
    group.each.setup(() => sinIntegracionesReales())
    group.teardown(async () => {
        if (cargada) await rm(cargada.dir, { recursive: true, force: true })
        await soloEmpresaPrincipal()
    })
    group.each.timeout(600_000)

    test('agrega la empresa demo y la instalación real queda idéntica en sus datos', async ({ assert }) => {
        const c = await cargar()
        // la empresa demo: nueva, con la marca y el fin de la carga; su id en el resumen
        const empresa = (await db
            .from('core.empresas')
            .where('id', c.demoId)
            .select('es_demo', 'demo_cargada_en', 'nombre_comercial')
            .first()) as { es_demo: boolean; demo_cargada_en: Date | null; nombre_comercial: string }
        assert.isTrue(empresa.es_demo)
        assert.isNotNull(empresa.demo_cargada_en)
        assert.equal(empresa.nombre_comercial, 'Conecta Altiplano · Demo')
        assert.isFalse(c.resumen.empresa_demo!.ya_cargada)
        assert.isNotNull(c.resumen.empresa_demo!.empresas[0]!.demo_cargada_en)
        assert.match(c.resumen.empresa_demo!.permanente, /ledger/)
        assert.isTrue(await esEmpresaDemo(c.demoId))
        assert.isFalse(await esEmpresaDemo(c.real.empresaId))

        // lo existente, idéntico (cada fila, cada columna)
        const despues = await huella(c.irisId, maximosDe(c.antes))
        for (const tabla of Object.keys(c.antes)) {
            assert.equal(despues[tabla]!.md5, c.antes[tabla]!.md5, `la demo cambió filas de ${tabla}`)
        }
        // ningún equipo contactado (tampoco los de la empresa real)
        const red = await db.from('audit.red').where('id', '>', c.inicioRed).count('* as n').first()
        assert.equal(Number(red.n), 0)

        // catálogos propios: routers con la empresa demo como sugerida, planes solo en sus routers
        const routers = (await db
            .from('core.ids_externos as x')
            .join('network.routers as r', 'r.id', 'x.entidad_id')
            .where({ 'x.sistema': 'demo_demo', 'x.entidad_tipo': 'router' })
            .select('r.id', 'r.empresa_sugerida_id', 'r.radius_secret')) as Array<{
            id: number
            empresa_sugerida_id: number
            radius_secret: string
        }>
        assert.isNotEmpty(routers)
        for (const r of routers) {
            assert.equal(Number(r.empresa_sugerida_id), c.demoId)
            assert.isTrue(await routerEsDemo(r.id))
        }
        assert.isFalse(await routerEsDemo(c.real.routerId))
        const planes = (await db
            .from('core.ids_externos as x')
            .join('network.planes as p', 'p.id', 'x.entidad_id')
            .where({ 'x.sistema': 'demo_demo', 'x.entidad_tipo': 'plan' })
            .select('p.id', 'p.global')) as Array<{ id: number; global: boolean }>
        assert.isNotEmpty(planes)
        for (const p of planes) assert.isFalse(p.global, `plan ${p.id} global`)
        const enRealesDemo = await db
            .from('network.planes_routers')
            .whereIn(
                'plan_id',
                planes.map((p) => p.id),
            )
            .whereNotIn(
                'router_id',
                routers.map((r) => r.id),
            )
            .count('* as n')
            .first()
        assert.equal(Number(enRealesDemo.n), 0)
        // sin el rol global de la demo de laboratorio
        const rolDemo = await db.from('core.roles').where('nombre', 'cajero_elige_factura').first()
        if (rolDemo) assert.isAtMost(Number(rolDemo.id), c.antes['core.roles']!.max)

        // usuarios de la demo: solo ven la empresa demo
        const usuarios = (await db
            .from('core.usuarios as u')
            .where('u.id', '>', c.antes['core.usuarios']!.max)
            .whereNot('u.id', c.irisId)
            .select('u.id', 'u.alcance_global')) as Array<{ id: number; alcance_global: boolean }>
        assert.isNotEmpty(usuarios)
        for (const u of usuarios) {
            assert.isFalse(u.alcance_global, `usuario ${u.id}`)
            const empresas = (await db
                .from('core.usuarios_empresas')
                .where('usuario_id', u.id)
                .select('empresa_id')) as Array<{
                empresa_id: number
            }>
            assert.deepEqual(
                empresas.map((x) => Number(x.empresa_id)),
                [c.demoId],
            )
        }

        // servicios y libro de la demo: todos en su empresa, el libro cuadrado
        const servicios = (await db
            .from('core.ids_externos as x')
            .join('core.servicios as s', 's.id', 'x.entidad_id')
            .where({ 'x.sistema': 'demo_demo', 'x.entidad_tipo': 'servicio' })
            .select('s.id', 's.empresa_id')) as Array<{ id: number; empresa_id: number }>
        assert.isAbove(servicios.length, 20)
        for (const s of servicios) assert.equal(Number(s.empresa_id), c.demoId)
        assert.isTrue(await servicioEsDemo(servicios[0]!.id))
        await afirmarLibro(assert, c.demoId)
        for (const l of c.resumen.libro) assert.equal(l.debe, l.haber)
    })

    test('sin conector nuevo: la empresa demo entra al alcance del conector de Iris que ya existe', async ({
        assert,
    }) => {
        const c = await cargar()
        assert.deepEqual(c.resumen.empresa_demo!.alcance_iris, {
            usuario_id: c.irisId,
            resultado: 'agregada',
        })
        assert.isUndefined(c.resumen.conector_iris)
        const usuario = await verUsuario(c.irisId)
        assert.includeMembers(usuario.empresas, [1, c.real.empresaId, c.demoId])
        // un solo usuario técnico de Iris (no se creó otro)
        const tecnicos = await db
            .from('core.usuarios_roles as ur')
            .join('core.roles as r', 'r.id', 'ur.role_id')
            .where('r.nombre', 'integracion_iris')
            .countDistinct('ur.usuario_id as n')
            .first()
        assert.equal(Number(tecnicos.n), 1)
    })

    test('la historia de la carga queda antes de la marca; un evento nuevo, después', async ({ assert }) => {
        const c = await cargar()
        const historia = (await db
            .from('audit.outbox')
            .where('evento', 'factura.emitida')
            .whereRaw(`(payload->>'empresa_id')::bigint = ?`, [c.demoId])
            .select('id')
            .first()) as { id: number }
        assert.isTrue(await esHistoriaDemo(c.demoId, historia.id))
        // los consumidores internos sí procesan la historia (avisos programados de la demo)
        const programados = await db
            .from('notify.envios')
            .where('empresa_id', c.demoId)
            .count('* as n')
            .first()
        assert.isAbove(Number(programados.n), 0)
        // ninguno salió: notify los deja omitidos (o en cola) y nunca `enviado`
        const enviados = await db
            .from('notify.envios')
            .where('empresa_id', c.demoId)
            .where('estado', 'enviado')
            .count('* as n')
            .first()
        assert.equal(Number(enviados.n), 0)
    })

    test('volver a correrla con la misma semilla no duplica nada', async ({ assert }) => {
        const c = await cargar()
        const n = async (consulta: Promise<unknown>) => Number(((await consulta) as { n: string }).n)
        const contar = async () => ({
            empresas: await n(db.from('core.empresas').where('es_demo', true).count('* as n').first()),
            clientes: await n(db.from('core.clientes').count('* as n').first()),
            servicios: await n(db.from('core.servicios').count('* as n').first()),
            facturas: await n(db.from('billing.facturas').count('* as n').first()),
            pagos: await n(db.from('billing.pagos').count('* as n').first()),
            routers: await n(db.from('network.routers').count('* as n').first()),
        })
        const marcaDe = async () => {
            const fila = (await db
                .from('core.empresas')
                .where('id', c.demoId)
                .select('demo_cargada_en')
                .first()) as { demo_cargada_en: Date }
            return new Date(fila.demo_cargada_en).getTime()
        }
        const antes = await contar()
        const marca = await marcaDe()
        const otra = await cargarOperacionDemo({
            clientes: 25,
            empresas: 1,
            semilla: 5151,
            meses: 2,
            concurrencia: 4,
            forzar: false,
            reanudar: false,
            enviar: true,
            empresaDemo: true,
            archivoAvance: join(c.dir, 'otra.json'),
        })
        assert.isTrue(otra.empresa_demo!.ya_cargada)
        assert.equal(otra.empresa_demo!.empresas[0]!.id, c.demoId)
        assert.equal(otra.empresa_demo!.alcance_iris.resultado, 'ya_estaba')
        assert.deepEqual(await contar(), antes)
        // la marca de fin no se mueve
        assert.equal(await marcaDe(), marca)
    })

    test('la marca es_demo nunca cambia y solo se fija por consola', async ({ assert }) => {
        const c = await cargar()
        await assert.rejects(
            () => db.from('core.empresas').where('id', c.demoId).update({ es_demo: false }),
            /es_demo no cambia/,
        )
        await assert.rejects(
            () => db.from('core.empresas').where('id', c.real.empresaId).update({ es_demo: true }),
            /es_demo no cambia/,
        )
        await assert.rejects(
            () =>
                new CrearEmpresa().execute(
                    {
                        nit: nitConVerificador(8_100_000 + Math.floor(Math.random() * 500_000)),
                        razon_social: 'Panel, S.A.',
                        nombre_comercial: unico('Panel'),
                        es_demo: true,
                    },
                    { ...contextoPrueba(), canal: 'panel' },
                ),
            /por consola/,
        )
        // marcar la carga: solo en una empresa demo
        await assert.rejects(
            () =>
                new MarcarCargaDemo().execute(
                    { empresa_id: c.real.empresaId, estado: 'terminada' },
                    contextoPrueba(),
                ),
            /no es de demostración/,
        )
        // la API de empresas la muestra de solo lectura
        const { verEmpresaCompleta } = await import('#core/empresas')
        const vista = await verEmpresaCompleta(c.demoId)
        assert.isTrue(vista.es_demo)
        assert.isNotNull(vista.demo_cargada_en)
        const real = await verEmpresaCompleta(c.real.empresaId)
        assert.isFalse(real.es_demo)
        assert.isNull(real.demo_cargada_en)
    })

    test('en producción solo con el nombre de la instalación', async ({ assert }) => {
        const previo = process.env.NODE_ENV
        process.env.NODE_ENV = 'production'
        try {
            await assert.rejects(
                () =>
                    cargarOperacionDemo({
                        clientes: 5,
                        empresas: 1,
                        semilla: 1,
                        meses: 2,
                        concurrencia: 1,
                        forzar: false,
                        reanudar: false,
                        enviar: false,
                        empresaDemo: true,
                        confirmacionInstalacion: 'otra instalación',
                    }),
                EntornoProduccion,
            )
            // sin --empresa-demo, nunca en producción
            await assert.rejects(
                () =>
                    cargarOperacionDemo({
                        clientes: 5,
                        empresas: 1,
                        semilla: 1,
                        meses: 2,
                        concurrencia: 1,
                        forzar: false,
                        reanudar: false,
                        enviar: false,
                    }),
                EntornoProduccion,
            )
        } finally {
            process.env.NODE_ENV = previo
        }
        // --empresa-demo no usa el conector nuevo de Iris
        await assert.rejects(
            () =>
                cargarOperacionDemo({
                    clientes: 5,
                    empresas: 1,
                    semilla: 1,
                    meses: 2,
                    concurrencia: 1,
                    forzar: false,
                    reanudar: false,
                    enviar: false,
                    empresaDemo: true,
                    conectorIris: true,
                }),
            /conector-iris/,
        )
    })
})
