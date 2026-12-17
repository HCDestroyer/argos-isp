import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import CrearEmpresa from '#core/actions/crear_empresa'
import CrearRouter from '#network/actions/crear_router'
import EliminarRouter from '#network/actions/eliminar_router'
import { nitConVerificador } from '#operacion/demo/datos_gt'
import { cargarOperacionDemo, type OpcionesDemo } from '#operacion/demo/operacion'
import { cargarDemoEnRouter } from '#operacion/demo/router'
import {
    FelRealEnEmpresaDemo,
    IntegracionesReales,
    exigirFelDeLaboratorio,
    exigirSinIntegracionesReales,
    mensajeIntegracionesReales,
    nombreInstalacion,
    revisarIntegracionesReales,
    smtpDeLaboratorio,
} from '#operacion/demo/integraciones_reales'
import { contextoPrueba, soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { sinIntegracionesReales } from '#tests/operacion/integraciones_demo'

/**
 * Revisión de integraciones reales de la demo (16 dic 2026: la demo mandó más de 4 800 facturas a
 * INFILE). La base es compartida: cada prueba parte de una instalación «de laboratorio»
 * (`sinIntegracionesReales`) y deja todo como estaba.
 */

/** empresas de esta suite: al terminar quedan sin FEL (no dejar INFILE a las demás suites) */
const creadas: number[] = []

async function empresaDePrueba(): Promise<number> {
    const nombre = unico('Demo FEL')
    const creada = await new CrearEmpresa().execute(
        {
            nit: nitConVerificador(3_000_000 + Math.floor(Math.random() * 1_000_000)),
            razon_social: `${nombre}, S.A.`,
            nombre_comercial: nombre,
        },
        contextoPrueba(),
    )
    creadas.push(Number(creada.id))
    return Number(creada.id)
}

/** FEL de la empresa con este certificador (fixture directo: `fiscal.*` no es libro ni auditoría). */
async function fijarFel(
    empresaId: number,
    proveedor: 'infile' | 'falso',
    ambiente: 'pruebas' | 'produccion',
) {
    await db.rawQuery(
        `INSERT INTO fiscal.fel_configuracion (empresa_id, proveedor, ambiente, modo)
         VALUES (?, ?, ?, 'obligatoria')
         ON CONFLICT (empresa_id) DO UPDATE SET proveedor = EXCLUDED.proveedor, ambiente = EXCLUDED.ambiente, modo = EXCLUDED.modo`,
        [empresaId, proveedor, ambiente],
    )
}

/** Lo que una demo detenida no debe haber creado ni encolado. */
async function foto() {
    const n = async (sql: string) =>
        Number(((await db.rawQuery(sql)) as { rows: Array<{ n: string }> }).rows[0]!.n)
    return {
        clientes: await n('SELECT count(*) AS n FROM core.clientes'),
        servicios: await n('SELECT count(*) AS n FROM core.servicios'),
        empresas: await n('SELECT count(*) AS n FROM core.empresas'),
        facturas: await n('SELECT count(*) AS n FROM billing.facturas'),
        dte: await n('SELECT count(*) AS n FROM fiscal.dte'),
        outbox: await n('SELECT coalesce(max(id), 0) AS n FROM audit.outbox'),
        acciones: await n('SELECT coalesce(max(id), 0) AS n FROM audit.acciones'),
    }
}

function opcionesDemo(dir: string, extra: Partial<OpcionesDemo> = {}): OpcionesDemo {
    return {
        clientes: 5,
        empresas: 1,
        semilla: 99,
        meses: 2,
        concurrencia: 2,
        forzar: true,
        reanudar: false,
        enviar: false,
        aislar: `r${Date.now().toString(36)}`,
        archivoAvance: join(dir, 'avance.json'),
        ...extra,
    }
}

/**
 * Los routers inventados de una corrida quedan inactivos al terminar: tienen API con hosts
 * inalcanzables, y lo que reconcilia todos los routers (`portal.config_cambiada` en
 * `tests/portal/portal_corte.spec.ts`) esperaría el timeout de cada uno.
 */
async function apagarRoutersDeLaDemo(sistema: string) {
    await db
        .from('network.routers')
        .whereIn(
            'id',
            db.from('core.ids_externos').where({ sistema, entidad_tipo: 'router' }).select('entidad_id'),
        )
        .update({ activo: false })
}

async function existe(ruta: string): Promise<boolean> {
    return stat(ruta).then(
        () => true,
        () => false,
    )
}

test.group('operacion · demo e integraciones reales', (group) => {
    group.each.setup(() => sinIntegracionesReales())
    group.teardown(async () => {
        if (creadas.length > 0) {
            await db
                .from('fiscal.fel_configuracion')
                .whereIn('empresa_id', creadas)
                .update({ proveedor: null, modo: 'desactivada', ambiente: 'pruebas' })
        }
        await soloEmpresaPrincipal()
    })

    for (const ambiente of ['pruebas', 'produccion'] as const) {
        test(`se detiene con FEL INFILE en ${ambiente} sin crear ni encolar nada`, async ({ assert }) => {
            const empresaId = await empresaDePrueba()
            await fijarFel(empresaId, 'infile', ambiente)
            const dir = await mkdtemp(join(tmpdir(), 'demo-reales-'))
            try {
                const antes = await foto()
                const error = await cargarOperacionDemo(opcionesDemo(dir)).catch((e: unknown) => e)
                assert.instanceOf(error, IntegracionesReales)
                const e = error as IntegracionesReales
                assert.deepEqual(
                    e.hallazgos.map((h) => [h.tipo, h.empresa_id]),
                    [['fel', empresaId]],
                )
                assert.include(e.message, 'La demo NO se cargó')
                assert.include(e.message, 'INFILE')
                assert.include(e.message, ambiente === 'produccion' ? 'PRODUCCIÓN' : 'en pruebas')
                assert.include(e.message, 'instalación de pruebas')
                assert.include(e.message, '--acepto-integraciones-reales')
                assert.deepEqual(await foto(), antes)
                assert.isFalse(await existe(join(dir, 'avance.json')), 'ni el archivo de avance')

                // la demo sobre un router también, antes de buscar el router
                const errorRouter = await cargarDemoEnRouter({
                    router: 'no-existe',
                    clientes: 1,
                    meses: 1,
                    agregar: true,
                    permitirProduccion: false,
                    concurrencia: 1,
                    semilla: 1,
                    ignorarOtrosDatos: true,
                }).catch((x: unknown) => x)
                assert.instanceOf(errorRouter, IntegracionesReales)
                assert.deepEqual(await foto(), antes)
            } finally {
                await rm(dir, { recursive: true, force: true })
            }
        })
    }

    test('sin FEL o con el certificador falso no hay nada real', async ({ assert }) => {
        assert.deepEqual(await exigirSinIntegracionesReales({ modo: 'operacion', routers: false }), [])
        const empresaId = await empresaDePrueba()
        await fijarFel(empresaId, 'falso', 'pruebas')
        assert.deepEqual(await revisarIntegracionesReales('operacion', { routers: false }), [])
        await exigirFelDeLaboratorio([empresaId])
    })

    test('aceptar exige escribir el nombre de la instalación', async ({ assert }) => {
        const empresaId = await empresaDePrueba()
        await fijarFel(empresaId, 'infile', 'pruebas')
        const nombre = await nombreInstalacion()

        const mal = await exigirSinIntegracionesReales({
            modo: 'operacion',
            routers: false,
            aceptar: { confirmacion: 'si' },
        }).catch((e: unknown) => e)
        assert.instanceOf(mal, IntegracionesReales)
        assert.isTrue((mal as IntegracionesReales).confirmacionErronea)
        assert.include((mal as IntegracionesReales).message, 'no coincide')

        // mayúsculas, tildes y espacios de más no importan
        const bien = await exigirSinIntegracionesReales({
            modo: 'operacion',
            routers: false,
            aceptar: { confirmacion: `  ${nombre.toUpperCase()} ` },
        })
        assert.deepEqual(
            bien.map((h) => h.tipo),
            ['fel'],
        )
    })

    test('aceptando, la demo carga y nada va al certificador real', async ({ assert }) => {
        const empresaInfile = await empresaDePrueba()
        await fijarFel(empresaInfile, 'infile', 'produccion')
        const dir = await mkdtemp(join(tmpdir(), 'demo-reales-'))
        const op = opcionesDemo(dir)
        try {
            const dteAntes = Number(
                ((await db.from('fiscal.dte').max('id as n').first()) as { n: string | null }).n ?? 0,
            )
            const resumen = await cargarOperacionDemo({
                ...op,
                aceptarIntegracionesReales: { confirmacion: await nombreInstalacion() },
            })
            assert.isAbove(resumen.mundo.servicios, 0)
            const demo = (await db
                .from('core.empresas')
                .where('nombre_comercial', `Conecta Altiplano · ${op.aislar}`)
                .select('id')
                .firstOrFail()) as { id: number }
            assert.notEqual(Number(demo.id), empresaInfile)
            const fel = (await db.from('fiscal.fel_configuracion').where('empresa_id', demo.id).first()) as {
                proveedor: string
                ambiente: string
            }
            assert.equal(fel.proveedor, 'falso')
            assert.equal(fel.ambiente, 'pruebas')
            // ningún DTE nuevo de un certificador real, y la empresa con INFILE no recibió facturas
            const reales = await db
                .from('fiscal.dte')
                .where('id', '>', dteAntes)
                .whereNot('proveedor', 'falso')
            assert.lengthOf(reales, 0)
            const facturas = await db.from('billing.facturas').where('empresa_id', empresaInfile)
            assert.lengthOf(facturas, 0)
        } finally {
            await apagarRoutersDeLaDemo(`demo_${op.aislar}`)
            await soloEmpresaPrincipal()
            await rm(dir, { recursive: true, force: true })
        }
    }).timeout(600_000)

    test('FEL real en la empresa del router: se detiene aunque se acepte', async ({ assert }) => {
        const empresaId = await empresaDePrueba()
        await fijarFel(empresaId, 'infile', 'pruebas')
        let x = 0
        let y = 0
        for (let i = 0; ; i++) {
            x = 200 + Math.floor(Math.random() * 50)
            y = Math.floor(Math.random() * 250)
            if (!(await db.from('network.routers').where('nas_ip', `10.${x}.${y}.1`).first())) break
            if (i > 200) throw new Error('sin NAS libre')
        }
        const router = await new CrearRouter().execute(
            {
                nombre: unico('Router FEL'),
                host: `10.${x}.${y}.1`,
                nas_ip: `10.${x}.${y}.1`,
                api_usuario: 'argos',
                api_password: 'clave-api-de-prueba',
                radius_secret: 'secreto-radius-de-prueba',
                modo_seguridad: 'radius',
                tipo_conexion: 'pppoe',
                empresa_sugerida_id: empresaId,
            },
            contextoPrueba(),
        )
        const antes = await foto()
        const error = await cargarDemoEnRouter({
            router: String(router.id),
            clientes: 1,
            meses: 1,
            agregar: true,
            permitirProduccion: false,
            concurrencia: 1,
            semilla: 1,
            ignorarOtrosDatos: true,
            aceptarIntegracionesReales: { confirmacion: await nombreInstalacion() },
        }).catch((e: unknown) => e)
        assert.instanceOf(error, FelRealEnEmpresaDemo)
        assert.include((error as Error).message, 'no se puede saltar')
        assert.deepEqual(await foto(), antes)
        await assert.rejects(() => exigirFelDeLaboratorio([empresaId]), FelRealEnEmpresaDemo)
        // sin historial: se elimina (no dejar un router inalcanzable con API a las demás suites)
        await new EliminarRouter().execute(
            { id: Number(router.id), version: Number(router.version) },
            contextoPrueba(),
        )
    })

    test('correo, Telegram, Iris y Horus reales también la detienen; Mailpit no', async ({ assert }) => {
        assert.isTrue(smtpDeLaboratorio('mailpit'))
        assert.isTrue(smtpDeLaboratorio('127.0.0.1'))
        assert.isTrue(smtpDeLaboratorio('argosisp-mailpit-1'))
        assert.isFalse(smtpDeLaboratorio('smtp.gmail.com'))

        const empresaId = await empresaDePrueba()
        const fila = (await db
            .table('notify.configuracion_canales')
            .insert({
                empresa_id: empresaId,
                hereda: false,
                correo_activo: true,
                smtp_host: 'smtp.gmail.com',
                smtp_puerto: 587,
                telegram_clientes_activo: true,
                telegram_alertas_activo: true,
                telegram_token_cifrado: 'cifrado-de-prueba',
                telegram_bot_id: '123456',
            })
            .returning('id')) as Array<{ id: number }>
        const iris = (await db.from('integraciones.iris_conector').where('id', 1).first()) as Record<
            string,
            unknown
        > | null
        const horus = (await db.from('integraciones.horus_conector').where('id', 1).first()) as Record<
            string,
            unknown
        > | null
        const campos = ['activo', 'url_base', 'token_cifrado', 'webhook_salida_url'] as const
        const encender = async (tabla: string, previa: Record<string, unknown> | null, url: string) => {
            const datos = {
                activo: true,
                url_base: url,
                token_cifrado: 'cifrado-de-prueba',
                webhook_salida_url: `${url}/w`,
            }
            if (previa) await db.from(tabla).where('id', 1).update(datos)
            else await db.table(tabla).insert({ id: 1, ...datos })
        }
        const restaurar = async (tabla: string, previa: Record<string, unknown> | null) => {
            if (!previa) return db.from(tabla).where('id', 1).delete()
            const previo: Record<string, unknown> = {}
            for (const c of campos) previo[c] = previa[c] ?? null
            // primero apagado (la restricción exige url y token con activo)
            await db
                .from(tabla)
                .where('id', 1)
                .update({ ...previo, activo: false })
            await db.from(tabla).where('id', 1).update(previo)
        }
        try {
            if (iris?.desconectado_en) {
                await db
                    .from('integraciones.iris_conector')
                    .where('id', 1)
                    .update({ desconectado_en: null, motivo_desconexion: null })
            }
            await encender('integraciones.iris_conector', iris, 'https://iris.ejemplo.test')
            await encender('integraciones.horus_conector', horus, 'https://horus.ejemplo.test')
            const hallazgos = await revisarIntegracionesReales('operacion', { routers: false })
            assert.sameMembers(
                hallazgos.map((h) => h.tipo),
                ['correo', 'telegram', 'iris', 'horus'],
            )
            const correo = hallazgos.find((h) => h.tipo === 'correo')!
            assert.equal(correo.empresa_id, empresaId)
            assert.include(correo.titulo, 'smtp.gmail.com')
            await assert.rejects(() => cargarOperacionDemo(opcionesDemo(tmpdir())), IntegracionesReales)
            const texto = mensajeIntegracionesReales(hallazgos, 'Mi ISP', { modo: 'operacion' })
            assert.include(texto, 'Configuración → Notificaciones')
            assert.include(texto, 'Configuración → Integraciones')
            assert.include(texto, '«Mi ISP»')
            assert.notInclude(texto, 'Configuración → FEL')
        } finally {
            await db.from('notify.configuracion_canales').where('id', fila[0]!.id).delete()
            await restaurar('integraciones.iris_conector', iris)
            if (iris?.desconectado_en) {
                await db.from('integraciones.iris_conector').where('id', 1).update({
                    desconectado_en: iris.desconectado_en,
                    motivo_desconexion: iris.motivo_desconexion,
                })
            }
            await restaurar('integraciones.horus_conector', horus)
        }
    })

    test('un router real en la red de los routers inventados la detiene', async ({ assert }) => {
        let n = 0
        for (let i = 0; ; i++) {
            n = 1 + Math.floor(Math.random() * 250)
            const ocupado = await db
                .from('network.routers')
                .where('host', `10.255.${n}.200`)
                .orWhere('nas_ip', `10.255.${n}.200`)
                .first()
            if (!ocupado) break
            if (i > 200) throw new Error('sin host libre')
        }
        const nombre = unico('Router real')
        const router = await new CrearRouter().execute(
            {
                nombre,
                host: `10.255.${n}.200`,
                nas_ip: `10.255.${n}.200`,
                api_usuario: 'argos',
                api_password: 'clave-api-de-prueba',
                radius_secret: 'secreto-radius-de-prueba',
                modo_seguridad: 'radius',
                tipo_conexion: 'pppoe',
            },
            contextoPrueba(),
        )
        const hallazgos = await revisarIntegracionesReales('operacion')
        const suyo = hallazgos.find((h) => h.tipo === 'routers' && h.titulo.includes(nombre))
        assert.exists(suyo)
        assert.include(suyo!.riesgo, 'CoA')
        // la demo sobre un router no lo revisa: ese router es el objetivo de la demo
        const enRouter = await revisarIntegracionesReales('router')
        assert.isUndefined(enRouter.find((h) => h.tipo === 'routers'))
        // una corrida aislada usa rangos libres: tampoco
        const aislada = await revisarIntegracionesReales('operacion', { routers: false })
        assert.isUndefined(aislada.find((h) => h.tipo === 'routers'))
        // eliminarlo (sin historial) para no dejarlo en la red de la demo
        await new EliminarRouter().execute(
            { id: Number(router.id), version: Number(router.version) },
            contextoPrueba(),
        )
    })
})
