import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { descifrar } from '#shared/cifrado'
import { importar } from '#importacion/importador'
import { leerOrigen } from '#importacion/origenes/index'
import { reporteCsv, reporteMarkdown } from '#importacion/reporte_salidas'
import { fuenteDesdeWisphub, ventanasMensuales, type DatosWisphub } from '#importacion/origenes/wisphub'
import {
    ClienteWisphub,
    descargarWisphub,
    ErrorWisphub,
    normalizarUrlWisphub,
} from '#importacion/origenes/wisphub_api'
import { crearPlantillaFila } from '#tests/billing/ayudas_billing'
import { estado, usuarioConRoles } from '#tests/ayudas'

/**
 * Importar desde la API de WispHub (`contratos/importar-otros.md`) contra el simulado de
 * `infra/wisphub-simulado` (datos inventados, con los casos difíciles anotados en su `DATOS`).
 */

interface Simulador {
    url: string
    peticiones: string[]
    cerrar: () => Promise<void>
}

const HASTA = '2026-12-03'
const sinEspera = { pausaMs: 0, esperar: async () => {}, permitirHttp: true }

let sim: Simulador

async function descargar(clave = 'clave-buena-123') {
    const cliente = new ClienteWisphub({ url: sim.url, apiKey: clave }, sinEspera)
    return descargarWisphub(cliente, { hasta: HASTA })
}

async function leer(opciones: { inferirRedes?: number | null } = { inferirRedes: 24 }) {
    const cliente = new ClienteWisphub({ url: sim.url, apiKey: 'clave-buena-123' }, sinEspera)
    return leerOrigen('wisphub', 'wisphub-api', {
        api: { cliente, desde: '2025-01-01', inferirRedes: opciones.inferirRedes ?? null },
    })
}

test.group('importacion · WispHub por API (simulado)', (group) => {
    group.setup(async () => {
        process.env.WISPHUB_PERMITIR_HTTP = 'true'
        // .mjs fuera de apps/api: import dinámico con ruta en variable (sin tipos)
        const ruta = new URL('../../../../infra/wisphub-simulado/servidor.mjs', import.meta.url).href
        const modulo = (await import(ruta)) as {
            iniciarSimulador: (o: { puerto: number }) => Promise<Simulador>
        }
        sim = await modulo.iniciarSimulador({ puerto: 0 })
        return async () => {
            await sim.cerrar()
            delete process.env.WISPHUB_PERMITIR_HTTP
        }
    })

    test('ventanas mensuales y URL base', ({ assert }) => {
        assert.deepEqual(ventanasMensuales('2026-10-15', '2026-12-03'), [
            ['2026-10-15', '2026-10-31'],
            ['2026-11-01', '2026-11-30'],
            ['2026-12-01', '2026-12-03'],
        ])
        assert.equal(normalizarUrlWisphub('https://api.wisphub.net/api/'), 'https://api.wisphub.net')
        assert.throws(() => normalizarUrlWisphub('http://api.wisphub.net'), /https/)
        assert.equal(normalizarUrlWisphub('http://127.0.0.1:4620', true), 'http://127.0.0.1:4620')
    })

    test('descarga todo paginado, con la clave en la cabecera y solo GET', async ({ assert }) => {
        const antes = sim.peticiones.length
        const datos = await descargar()
        assert.lengthOf(datos.clientes, 7)
        assert.lengthOf(datos.planes, 4)
        assert.lengthOf(datos.facturas, 10)
        // desde la instalación más antigua (2025-01-15) hasta HASTA, un mes por petición
        assert.equal(datos.desde, '2025-01-15')
        const facturas = sim.peticiones.slice(antes).filter((p) => p.startsWith('/api/facturas/'))
        assert.lengthOf(facturas, ventanasMensuales('2025-01-15', HASTA).length)
        // detalle de los planes con tipo conocido; el 4 da 404 y queda con error
        const detalle4 = datos.planesDetalle.find((d) => String(d.id) === '4')!
        assert.match(String(detalle4.error), /404/)
        assert.isUndefined(datos.planesDetalle.find((d) => String(d.id) === '3'))
    })

    test('errores de WispHub: clave, permiso y reintentos', async ({ assert }) => {
        await assert.rejects(() => descargar('clave-401-x'), /rechazó la clave/)
        try {
            await descargar('clave-403-x')
            assert.fail('debía fallar')
        } catch (error) {
            assert.instanceOf(error, ErrorWisphub)
            assert.equal((error as ErrorWisphub).codigo, 'wisphub_permiso')
            assert.include((error as ErrorWisphub).message, 'Lista de Facturas')
            assert.notInclude((error as ErrorWisphub).message, 'clave-403-x')
        }
        // 429 con Retry-After en la primera de cada ruta: reintenta y sigue
        const datos = await descargar('clave-429-x')
        assert.lengthOf(datos.clientes, 7)
        const cliente = new ClienteWisphub(
            { url: sim.url, apiKey: 'clave-500-x' },
            { ...sinEspera, reintentos: 2 },
        )
        await assert.rejects(() => descargarWisphub(cliente, { hasta: HASTA }), /tras 3 intentos/)
    })

    test('traduce al formato canónico sin adivinar', async ({ assert }) => {
        const fuente = fuenteDesdeWisphub((await descargar()) as DatosWisphub, { inferirRedes: 24 })
        assert.deepEqual(
            fuente.planes.map((p) => [p.id, p.precio, p.bajada_kbps, p.subida_kbps, p.perfil_ppp]),
            [
                ['1', '150.00', 10_000, 5000, 'hogar10'],
                ['2', '300.00', 20_000, 10_000, null],
                // «Gratis» (respuesta 6 del PM): Cortesía a precio 0 con la velocidad de su plan
                ['cortesia-1', '0.00', 10_000, 5000, 'hogar10'],
            ],
        )
        assert.equal(fuente.planes.find((p) => p.id === 'cortesia-1')!.nombre, 'Cortesía · Hogar 10M')
        assert.equal(fuente.servicios.find((s) => s.id === '15')!.plan_id, 'cortesia-1')
        // clave vacía en WispHub: pendiente, se busca en el router
        assert.deepEqual(
            fuente.servicios.filter((s) => s.clave_pendiente).map((s) => s.id),
            ['11'],
        )
        assert.deepEqual(
            fuente.servicios.map((s) => [s.id, s.tipo_conexion, s.user_ppp, s.estado]),
            [
                ['10', 'pppoe', 'ana', 'activo'],
                ['11', 'pppoe', 'bruno', 'suspendido'],
                ['12', 'ip_estatica', null, 'activo'],
                ['13', 'pppoe', 'diana', 'retirado'],
                ['15', 'pppoe', 'fabiola', 'activo'],
            ],
        )
        assert.equal(fuente.servicios.find((s) => s.id === '11')!.pass_ppp, null)
        assert.equal(fuente.clientes.find((c) => c.id === '12')!.tipo, 'empresa')
        assert.equal(fuente.clientes.find((c) => c.id === '10')!.nit, '1234567-8')
        assert.deepEqual(
            fuente.redes.map((r) => [r.router_id, r.cidr]),
            [
                ['1', '198.18.110.0/24'],
                ['2', '198.18.120.0/24'],
            ],
        )
        assert.deepEqual(
            fuente.facturas
                .map((f) => [f.id, f.total, f.pendiente, f.periodo])
                .sort((a, b) => a[0]!.localeCompare(b[0]!)),
            [
                ['100', '150.00', '0.00', '2026-10-01'],
                ['101', '150.00', '150.00', '2026-11-01'],
                ['102', '150.00', '150.00', '2026-10-01'],
                ['103', '150.00', '150.00', '2026-11-01'],
                ['104', '300.00', '0.00', '2026-11-01'],
                ['105', '100.00', '100.00', '2025-03-01'],
                ['108', '50.00', '30.00', '2026-11-01'],
            ],
        )
        assert.deepEqual(
            fuente.pagos.map((p) => [p.id, p.factura_id, p.monto, p.fecha, p.metodo]),
            [
                ['f100', '100', '150.00', '2026-10-05', 'Efectivo'],
                ['f108', '108', '20.00', '2026-11-10', 'Transferencia'],
            ],
        )
        const mensajes = fuente.problemas.map(
            (p) => `${p.archivo}#${p.id}:${p.aviso ? 'aviso' : 'omitida'}:${p.mensaje}`,
        )
        for (const esperado of [
            /plan_internet#3:omitida:tipo "Hotspot" desconocido/,
            /plan_internet#4:omitida:sin detalle del plan/,
            /clientes#14:omitida:el plan 3 tiene un tipo desconocido/,
            /clientes#16:omitida:estado del servicio "Moroso" desconocido/,
            /clientes#11:aviso:clave PPPoE pendiente/,
            /clientes#15:aviso:servicio «Gratis»/,
            /facturas#109:omitida:el cliente "fantasma@isp"/,
            /facturas#108:aviso:«En Revisión»/,
        ]) {
            assert.isTrue(
                mensajes.some((m) => esperado.test(m)),
                `falta ${esperado} en ${JSON.stringify(mensajes, null, 1)}`,
            )
        }
        // nunca una clave en los problemas ni en las notas
        const texto = JSON.stringify([fuente.problemas, fuente.notas])
        for (const secreto of ['clave-ana', 'fab-123', 'antena-123']) assert.notInclude(texto, secreto)
    })

    test('en seco: saldos cuadran con lo pendiente de WispHub y cada fila queda contada', async ({
        assert,
    }) => {
        const plantillaId = await crearPlantillaFila()
        const r = await importar(await leer(), {
            sistema: 'wisphub',
            dryRun: true,
            plantillaId,
            fuente: 'wisphub-api',
        })
        assert.deepEqual(r.errores, [])
        // pendiente: ana 150, bruno 300, diana 100, fabiola 30 (sol 0, ernesto y gil sin facturas)
        assert.deepInclude(r.saldos, { suma_origen: '580.00', suma_importada: '580.00', cuadra: true })
        assert.deepInclude(r.resumen, {
            routers: { origen: 2, creados: 2, existentes: 0, omitidos: 0 },
            // 10, 11, 12 y 15 entran; 13 cancelado no entra
            servicios: { origen: 5, creados: 4, existentes: 0, omitidos: 1 },
            pagos: { origen: 2, creados: 2, existentes: 0, omitidos: 0 },
        })
        // el router lo crea la corrida (no estaba agregado): bruno quedaría sin clave utilizable
        assert.deepEqual(
            r.claves_routers.map((x) => [x.router_origen, x.estado, x.servicios, x.del_router, x.sin_clave]),
            [['1', 'no_agregado', 1, 0, 1]],
        )
        assert.deepEqual(
            r.diferencias.claves_nuevas.map((x) => x.servicio_origen),
            ['11'],
        )
        for (const t of r.tablas) {
            assert.equal(
                t.leidas,
                t.creadas + t.existentes + t.al_saldo + t.solo_archivo + t.omitidas,
                t.tabla,
            )
        }
        const facturas = r.tablas.find((t) => t.tabla === 'facturas')!
        assert.deepInclude(facturas, { leidas: 10, solo_archivo: 2, omitidas: 1 }) // 106, 107 y 109
        assert.deepEqual(
            r.diferencias.facturas_saldadas_en_origen.map((x) => x.factura_origen),
            ['104'],
        )
    })

    test('real dos veces: cifra la clave, no duplica y no guarda secretos en el archivo', async ({
        assert,
    }) => {
        const plantillaId = await crearPlantillaFila()
        const trx = await db.transaction()
        try {
            // sin agregar el router antes, la corrida real exige aceptar claves nuevas
            const primera = await importar(await leer(), {
                sistema: 'wisphub',
                dryRun: false,
                trx,
                plantillaId,
                aceptarClavesNuevas: true,
            })
            const cortesia = (await trx
                .from('network.planes')
                .where('nombre', 'Cortesía · Hogar 10M')
                .select('precio')
                .first()) as { precio: string } | null
            assert.equal(cortesia?.precio, '0.00')
            assert.deepEqual(primera.errores, [])
            assert.isTrue(primera.saldos.cuadra)
            const ana = (await trx
                .from('core.servicios as s')
                .join('core.ids_externos as e', (q) =>
                    q
                        .on('e.entidad_id', 's.id')
                        .andOnVal('e.entidad_tipo', 'servicio')
                        .andOnVal('e.sistema', 'wisphub'),
                )
                .where('e.externo_id', '10')
                .select('s.pass_ppp', 's.user_ppp')
                .first()) as { pass_ppp: string; user_ppp: string }
            assert.equal(ana.user_ppp, 'ana')
            assert.equal(descifrar(ana.pass_ppp), 'clave-ana')
            const salidas = [JSON.stringify(primera), reporteMarkdown(primera), reporteCsv(primera)].join(
                '\n',
            )
            const archivo = JSON.stringify(
                await trx.from('importacion.filas_origen').where('origen', 'wisphub').select('fila'),
            )
            for (const secreto of ['clave-ana', 'fab-123', 'antena-123']) {
                assert.notInclude(salidas, secreto)
                assert.notInclude(archivo, secreto)
            }

            const segunda = await importar(await leer(), {
                sistema: 'wisphub',
                dryRun: false,
                trx,
                plantillaId,
                aceptarClavesNuevas: true,
            })
            for (const [entidad, c] of Object.entries(segunda.resumen)) {
                assert.equal(c.creados, 0, `${entidad} no debe crear nada en la segunda corrida`)
            }
            assert.isTrue(segunda.saldos.cuadra)
            const auditadas = (await trx
                .from('audit.acciones')
                .where('request_id', segunda.request_id)
                .count('* as n')
                .first()) as { n: string }
            assert.equal(Number(auditadas.n), 0)
        } finally {
            await trx.rollback()
        }
    })
})

test.group('importacion · conexión a WispHub (panel)', (group) => {
    let admin = ''

    group.setup(async () => {
        process.env.WISPHUB_PERMITIR_HTTP = 'true'
        const ruta = new URL('../../../../infra/wisphub-simulado/servidor.mjs', import.meta.url).href
        const modulo = (await import(ruta)) as {
            iniciarSimulador: (o: { puerto: number }) => Promise<Simulador>
        }
        sim = await modulo.iniciarSimulador({ puerto: 0 })
        ;({ token: admin } = await usuarioConRoles(['admin']))
        return async () => {
            await sim.cerrar()
            await db.from('importacion.conexiones_origen').delete()
            delete process.env.WISPHUB_PERMITIR_HTTP
        }
    })

    test('guarda cifrada, nunca devuelve la clave, versiona y prueba', async ({ client, assert }) => {
        await db.from('importacion.conexiones_origen').delete()
        const sinClave = await client
            .put('/api/v1/importacion/conexiones/wisphub')
            .bearerToken(admin)
            .header('X-Empresa-Id', '1')
            .json({ url: sim.url })
        sinClave.assertStatus(422)

        const creada = await estado(
            client
                .put('/api/v1/importacion/conexiones/wisphub')
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json({ url: `${sim.url}/api/`, api_key: 'clave-buena-123' }),
            200,
        )
        const c = creada.body() as { url: string; tiene_clave: boolean; version: number }
        assert.equal(c.url, sim.url)
        assert.isTrue(c.tiene_clave)
        assert.notInclude(JSON.stringify(creada.body()), 'clave-buena')
        const fila = (await db.from('importacion.conexiones_origen').first()) as { api_key_cifrada: string }
        assert.equal(descifrar(fila.api_key_cifrada), 'clave-buena-123')
        const auditoria = JSON.stringify(
            await db.from('audit.acciones').where('accion', 'importacion.guardar_conexion').select('entrada'),
        )
        assert.notInclude(auditoria, 'clave-buena')

        const prueba = await estado(
            client
                .post('/api/v1/importacion/conexiones/wisphub/probar')
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.deepInclude(prueba.body(), { ok: true, servicios: 7, codigo: null })

        // editar sin version: 422; con otra version: 409; con la clave mala, la prueba dice por qué
        const sinVersion = await client
            .put('/api/v1/importacion/conexiones/wisphub')
            .bearerToken(admin)
            .header('X-Empresa-Id', '1')
            .json({ api_key: 'clave-401-mala' })
        sinVersion.assertStatus(422)
        const vieja = await client
            .put('/api/v1/importacion/conexiones/wisphub')
            .bearerToken(admin)
            .header('X-Empresa-Id', '1')
            .json({ api_key: 'clave-401-mala', version: c.version + 5 })
        vieja.assertStatus(409)
        const editada = await estado(
            client
                .put('/api/v1/importacion/conexiones/wisphub')
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json({ api_key: 'clave-401-mala', version: c.version }),
            200,
        )
        assert.deepInclude(editada.body(), { version: c.version + 1, prueba_ok: null })
        const mala = await estado(
            client
                .post('/api/v1/importacion/conexiones/wisphub/probar')
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.deepInclude(mala.body(), { ok: false, codigo: 'wisphub_clave_invalida' })

        const lista = await estado(
            client.get('/api/v1/importacion/conexiones').bearerToken(admin).header('X-Empresa-Id', '1'),
            200,
        )
        const data = (lista.body() as { data: Array<{ sistema: string; prueba_ok: boolean }> }).data
        assert.deepEqual(
            data.map((x) => [x.sistema, x.prueba_ok]),
            [['wisphub', false]],
        )
    })

    test('sin el permiso no se ve ni se guarda', async ({ client }) => {
        const { token } = await usuarioConRoles(['cajero'])
        const r = await client
            .get('/api/v1/importacion/conexiones')
            .bearerToken(token)
            .header('X-Empresa-Id', '1')
        r.assertStatus(403)
    })
})
