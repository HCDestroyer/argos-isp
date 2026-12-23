import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { generarMundo, PLANES } from '#operacion/demo/plan'
import { cuiDemo, esCuiDemo, esNitDemo, nitDemo } from '#operacion/demo/ficticios'
import { NOMBRE_TOKEN_IRIS_DEMO, prepararConectorIris } from '#operacion/demo/conector_iris'
import { revisarIntegracionesReales } from '#operacion/demo/integraciones_reales'
import {
    CAPACIDAD_TELEFONOS_DEMO,
    esCorreoDemo,
    esTelefonoDemo,
    motivoDestinoDemo,
    telefonoDemo,
} from '#notify/destinos_demo'
import { normalizarTelefono } from '#core/telefonos'
import { cuiValido, deducirTipoDocumento, nitValido, normalizarNitCui } from '#core/nit_cui'
import { usuarioIris } from '#core/integraciones_iris'
import { hashTokenApi } from '#core/auth/token_api_guard'
import { unico } from '#tests/ayudas'
import { sinIntegracionesReales } from '#tests/operacion/integraciones_demo'

/**
 * Demo de Argos para Iris (pedido del PM vía Iris, 23 dic 2026): el generador es determinista, los
 * datos de contacto y los documentos no pueden ser de una persona real (y pasan las validaciones),
 * el conector de Iris se crea por las acciones sin dejar el token en claro y nada sale de Argos.
 */

const opciones = { semilla: 20261203, clientes: 600, empresas: 2 as const, meses: 6, hoy: '2026-12-23' }

test.group('operacion · demo para Iris · generador', () => {
    test('misma semilla, mismo mundo; otra semilla, otro', ({ assert }) => {
        const a = generarMundo(opciones)
        const b = generarMundo(opciones)
        assert.deepEqual(a, b)
        assert.equal(JSON.stringify(a), JSON.stringify(b))
        const c = generarMundo({ ...opciones, semilla: opciones.semilla + 1 })
        assert.notDeepEqual(
            a.clientes.map((x) => x.nombre),
            c.clientes.map((x) => x.nombre),
        )
    })

    test('teléfonos, correos y documentos en los rangos de demostración y válidos para Argos', ({
        assert,
    }) => {
        const mundo = generarMundo(opciones)
        const telefonos = new Set<string>()
        const tipos = { cf: 0, nit: 0, cui: 0 }
        for (const c of mundo.clientes) {
            assert.isTrue(esCorreoDemo(c.email), c.email)
            assert.match(c.email, /@argos-demo\.invalid$/)
            assert.isTrue(esTelefonoDemo(c.telefono), c.telefono)
            assert.equal(normalizarTelefono(c.telefono), c.telefono, 'ya viene normalizado')
            telefonos.add(c.telefono)
            if (c.contacto) {
                assert.isTrue(esTelefonoDemo(c.contacto.telefono), c.contacto.telefono)
                assert.isNotNull(normalizarTelefono(c.contacto.telefono))
                telefonos.add(c.contacto.telefono)
            }
            if (c.nit_cui === 'CF') {
                tipos.cf++
                continue
            }
            // pasa la validación de Argos y está en el rango que no puede ser real
            assert.equal(normalizarNitCui(c.nit_cui), c.nit_cui)
            const tipo = deducirTipoDocumento(c.nit_cui)
            if (tipo === 'cui') {
                assert.isTrue(cuiValido(c.nit_cui))
                assert.isTrue(esCuiDemo(c.nit_cui), c.nit_cui)
                tipos.cui++
            } else {
                assert.equal(tipo, 'nit')
                assert.isTrue(nitValido(c.nit_cui))
                assert.isTrue(esNitDemo(c.nit_cui), c.nit_cui)
                assert.lengthOf(c.nit_cui, 12)
                tipos.nit++
            }
        }
        // un número por cliente y por contacto: nadie comparte teléfono
        const contactos = mundo.clientes.filter((c) => c.contacto).length
        assert.equal(telefonos.size, mundo.clientes.length + contactos)
        assert.isAbove(tipos.cf, 0)
        assert.isAbove(tipos.nit, 0)
        assert.isAbove(tipos.cui, 0)
    })

    test('reglas de los rangos: Ofcom, .invalid, NIT de 12 con 99 y CUI con municipio 99', ({ assert }) => {
        assert.equal(telefonoDemo(0), '+447700900000')
        assert.equal(telefonoDemo(1234), '+442079460234')
        assert.equal(telefonoDemo(CAPACIDAD_TELEFONOS_DEMO), telefonoDemo(0))
        assert.isTrue(esTelefonoDemo('+44 7700 900123'))
        assert.isTrue(esTelefonoDemo('0044 20 7946 0999'))
        assert.isFalse(esTelefonoDemo('+502 5512-3344'))
        assert.isFalse(esTelefonoDemo('+447700901000'))
        assert.isFalse(esTelefonoDemo('55123344'))
        assert.isTrue(esCorreoDemo('ana@argos-demo.invalid'))
        assert.isFalse(esCorreoDemo('ana@ejemplo.gt'))
        const nit = nitDemo(7)
        assert.isTrue(nitValido(nit))
        assert.match(nit, /^99\d{9}[0-9K]$/)
        const cui = cuiDemo(10_000_123, { depto_cui: '01' })
        assert.match(cui, /^\d{9}0199$/)
        assert.isTrue(cuiValido(cui))
    })

    test('hay estados mezclados, retiros, combos con cable y cable solo', ({ assert }) => {
        const mundo = generarMundo({ ...opciones, clientes: 2500, empresas: 1 })
        const servicios = mundo.clientes.flatMap((c) => c.servicios)
        assert.isAbove(servicios.filter((s) => s.retiro).length, 20)
        assert.isAbove(servicios.filter((s) => s.pendiente).length, 10)
        const tipo = (clave: string) => PLANES.find((p) => p.clave === clave)!.tipo_servicio
        assert.isAbove(servicios.filter((s) => tipo(s.plan) === 'mixto').length, 10)
        assert.isAbove(servicios.filter((s) => tipo(s.plan) === 'cable').length, 10)
        // el cable no lleva adicional de TV ni mejora temporal de velocidad
        for (const s of servicios.filter((x) => tipo(x.plan) !== 'internet')) {
            assert.isNull(s.adicional)
            assert.isFalse(s.plan_temporal)
        }
        assert.isAbove(servicios.filter((s) => s.adicional === 'IPTV').length, 10)
        assert.isAbove(mundo.clientes.filter((c) => c.contacto).length, 100)
    })
})

test.group('operacion · demo para Iris · envíos', (group) => {
    group.each.setup(() => sinIntegracionesReales())

    test('notify no manda correos .invalid a un SMTP real ni pide WhatsApp de teléfonos de ficción', async ({
        assert,
    }) => {
        const real = async () => 'smtp.proveedor-real.com'
        const laboratorio = async () => 'mailpit'
        const correo = {
            canal: 'correo',
            destino: 'ana.1@argos-demo.invalid',
            cliente_id: null,
            empresa_id: null,
        }
        assert.match((await motivoDestinoDemo(db.connection(), correo, real))!, /demostración/)
        // con Mailpit sí sale (se ve la demo); un correo normal sale siempre
        assert.isNull(await motivoDestinoDemo(db.connection(), correo, laboratorio))
        assert.isNull(
            await motivoDestinoDemo(db.connection(), { ...correo, destino: 'ana@isp.com.gt' }, real),
        )

        const [demo] = (await db
            .table('core.clientes')
            .insert({ nombre: unico('Demo'), movil: telefonoDemo(77), canal_preferido: 'whatsapp' })
            .returning('id')) as Array<{ id: number }>
        const [mixto] = (await db
            .table('core.clientes')
            .insert({
                nombre: unico('Mixto'),
                movil: telefonoDemo(78),
                telefono: '+502 2222-3344',
                canal_preferido: 'whatsapp',
            })
            .returning('id')) as Array<{ id: number }>
        const whatsapp = (clienteId: number) => ({
            canal: 'whatsapp',
            destino: '',
            cliente_id: clienteId,
            empresa_id: null,
        })
        assert.match((await motivoDestinoDemo(db.connection(), whatsapp(Number(demo!.id)), real))!, /ficción/)
        assert.isNull(await motivoDestinoDemo(db.connection(), whatsapp(Number(mixto!.id)), real))
    })

    test('revisión de integraciones reales: Nodo, SmartOLT y ACS encendidos detienen la demo', async ({
        assert,
    }) => {
        const empresa = (await db.from('core.empresas').orderBy('id').select('id').firstOrFail()) as {
            id: number
        }
        const antes = (await db
            .from('integraciones.nodo_conectores')
            .where('empresa_id', empresa.id)
            .first()) as Record<string, unknown> | undefined
        await db.rawQuery(
            `INSERT INTO integraciones.nodo_conectores (empresa_id, activo, url_base)
             VALUES (?, true, 'https://nodo.real.example')
             ON CONFLICT (empresa_id) DO UPDATE SET activo = true, url_base = EXCLUDED.url_base`,
            [empresa.id],
        )
        try {
            const hallazgos = await revisarIntegracionesReales('operacion', { routers: false })
            assert.include(
                hallazgos.map((h) => h.tipo),
                'nodo',
            )
        } finally {
            if (antes) {
                await db
                    .from('integraciones.nodo_conectores')
                    .where('empresa_id', empresa.id)
                    .update({ activo: antes.activo, url_base: antes.url_base })
            } else {
                await db.from('integraciones.nodo_conectores').where('empresa_id', empresa.id).delete()
            }
        }
        const despuesNodo = await revisarIntegracionesReales('operacion', { routers: false })
        assert.notInclude(
            despuesNodo.map((h) => h.tipo),
            'nodo',
        )
    })

    test('--conector-iris: usuario técnico y token por las acciones, sin el valor en la base ni envíos', async ({
        assert,
    }) => {
        const desdeAccion = Number(
            ((await db.from('audit.acciones').max('id as n').first()) as { n: string | null }).n ?? 0,
        )
        const desdeOutbox = Number(
            ((await db.from('audit.outbox').max('id as n').first()) as { n: string | null }).n ?? 0,
        )
        const primero = await prepararConectorIris()
        const segundo = await prepararConectorIris()

        assert.match(primero.token, /^atk_/)
        assert.equal(primero.usuario_id, await usuarioIris())
        assert.notEqual(primero.token_id, segundo.token_id)
        assert.isAtLeast(segundo.revocados, 1)
        // queda uno solo vivo con el nombre de la demo; Argos guarda solo la huella
        const vivos = await db
            .from('core.tokens_api')
            .where({ usuario_id: primero.usuario_id, nombre: NOMBRE_TOKEN_IRIS_DEMO })
            .whereNull('revocado_en')
            .select('id', 'hash')
        assert.lengthOf(vivos, 1)
        assert.equal(Number(vivos[0].id), segundo.token_id)
        assert.equal(vivos[0].hash, hashTokenApi(segundo.token))

        for (const token of [primero.token, segundo.token]) {
            const enTokens = await db
                .from('core.tokens_api as t')
                .whereRaw('row_to_json(t)::text LIKE ?', [`%${token}%`])
                .count('* as n')
                .first()
            assert.equal(Number(enTokens.n), 0)
            const enAuditoria = await db
                .from('audit.acciones as a')
                .where('a.id', '>', desdeAccion)
                .whereRaw('row_to_json(a)::text LIKE ?', [`%${token}%`])
                .count('* as n')
                .first()
            assert.equal(Number(enAuditoria.n), 0)
            const enOutbox = await db
                .from('audit.outbox as o')
                .where('o.id', '>', desdeOutbox)
                .whereRaw('row_to_json(o)::text LIKE ?', [`%${token}%`])
                .count('* as n')
                .first()
            assert.equal(Number(enOutbox.n), 0)
        }
        const auditadas = await db
            .from('audit.acciones')
            .where('id', '>', desdeAccion)
            .whereIn('accion', ['iris.generar_token', 'iris.revocar_token'])
            .select('accion')
        assert.includeMembers(
            auditadas.map((a) => a.accion),
            ['iris.generar_token', 'iris.revocar_token'],
        )
        // no toca el conector: sin URL de Iris no sale nada y la revisión de la demo no se detiene
        const conector = (await db.from('integraciones.iris_conector').where('id', 1).first()) as {
            activo: boolean
        } | null
        assert.isFalse(Boolean(conector?.activo))
        const despuesIris = await revisarIntegracionesReales('operacion', { routers: false })
        assert.notInclude(
            despuesIris.map((h) => h.tipo),
            'iris',
        )
    })
})
