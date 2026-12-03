import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { descifrar } from '#shared/cifrado'
import { contextoSistema } from '#shared/contexto'
import CrearRouter from '#network/actions/crear_router'
import { RouterOSFalso } from '#network/routeros/falso'
import { ClavesPendientes, importar } from '#importacion/importador'
import { leerOrigen } from '#importacion/origenes/index'
import { estadoClave } from '#importacion/origenes/claves'
import { leerSaldosAFavor } from '#importacion/origenes/wisphub'
import { ClienteWisphub } from '#importacion/origenes/wisphub_api'
import { reporteCsv, reporteMarkdown } from '#importacion/reporte_salidas'
import { formatearReporte } from '#importacion/reporte'
import { crearPlantillaFila } from '#tests/billing/ayudas_billing'
import { archivoSintetico } from '#tests/importacion/ayudas_importacion'

/**
 * Respuestas del PM (2026-12-03, `contratos/importar-otros.md` §9): la clave PPPoE que el origen no
 * da en claro se toma del `/ppp secret` del router ya agregado a ArgosIsp; si el router no está
 * agregado, la vista previa avisa y la corrida real se detiene; el modo del router no cambia nunca.
 * También el CSV de saldos a favor de WispHub.
 */

/** Como el ejemplo de la API pública de SmartISP: base64 de 88 caracteres. */
const CIFRADA = 'Iu8laQXSAMyHQFlzaPnUbpQMvI0T1aflYS5IMYSisoikdXc+B/D0XK51VaNZoDo1jt6l9YPzbHP4hAexuYnnNA=='

/** El volcado sintético de SmartISP con la clave del servicio 2 (`si.llave`) cifrada. */
async function volcadoConClaveCifrada(): Promise<string> {
    const original = await readFile(await archivoSintetico('smartisp'), 'utf8')
    const cambiado = original.replace("'si.llave', 'clave-si-2'", `'si.llave', '${CIFRADA}'`)
    if (cambiado === original) throw new Error('no se encontró el servicio 2 en el volcado sintético')
    const dir = await mkdtemp(join(tmpdir(), 'argos-smartisp-cifrada-'))
    const ruta = join(dir, 'smartisp-cifrada.sql')
    await writeFile(ruta, cambiado)
    return ruta
}

test.group('importacion · claves PPPoE desde el /ppp secret del router', (group) => {
    let falso: RouterOSFalso
    let volcado: string

    group.setup(async () => {
        volcado = await volcadoConClaveCifrada()
    })
    group.each.setup(async () => {
        falso = new RouterOSFalso()
        await falso.levantar()
        return () => falso.cerrar()
    })

    test('reconoce claves vacías, enmascaradas y cifradas', ({ assert }) => {
        assert.equal(estadoClave('clave-si-1'), 'ok')
        assert.equal(estadoClave(''), 'vacia')
        assert.equal(estadoClave('****'), 'enmascarada')
        assert.equal(estadoClave(CIFRADA), 'cifrada')
    })

    test('la clave cifrada de SmartISP se reemplaza con la del /ppp secret del router agregado', async ({
        assert,
    }) => {
        const fuente = await leerOrigen('smartisp', volcado)
        const llave = fuente.servicios.find((s) => s.id === '2')!
        assert.isTrue(llave.clave_pendiente)
        assert.isNull(llave.pass_ppp)
        assert.notInclude(JSON.stringify(fuente.problemas), CIFRADA)

        // el router simulado tiene el secret, con otra capitalización
        falso.tabla('/ppp/secret').push({ '.id': '*A1', name: 'SI.Llave', password: 'clave-real-llave' })
        const plantillaId = await crearPlantillaFila()
        const trx = await db.transaction()
        try {
            // 1. el router se agrega primero a ArgosIsp (API REST); el administrador eligió `api`
            const router = await new CrearRouter().execute(
                {
                    nombre: 'SI Torre Norte',
                    host: '127.0.0.1',
                    api_url: falso.url,
                    api_usuario: falso.usuario,
                    api_password: falso.password,
                    modo_seguridad: 'api',
                },
                contextoSistema('consola'),
                { trx },
            )
            // 2. se importa: la clave sale del router
            const r = await importar(fuente, { sistema: 'smartisp', dryRun: false, trx, plantillaId })
            assert.deepEqual(r.errores, [])
            assert.deepEqual(
                r.claves_routers.map((x) => [
                    x.router_origen,
                    x.router_id,
                    x.estado,
                    x.del_router,
                    x.sin_clave,
                ]),
                [['1', router.id, 'listo', 1, 0]],
            )
            assert.deepEqual(r.diferencias.claves_nuevas, [])
            const servicio = (await trx
                .from('core.servicios as s')
                .join('core.ids_externos as e', (q) =>
                    q
                        .on('e.entidad_id', 's.id')
                        .andOnVal('e.entidad_tipo', 'servicio')
                        .andOnVal('e.sistema', 'smartisp'),
                )
                .where('e.externo_id', '2')
                .select('s.pass_ppp', 's.router_id')
                .first()) as { pass_ppp: string; router_id: number }
            assert.equal(Number(servicio.router_id), router.id)
            assert.equal(descifrar(servicio.pass_ppp), 'clave-real-llave')
            // 3. el modo del router es el que eligió el administrador: la importación no lo toca
            const modo = (await trx
                .from('network.routers')
                .where('id', router.id)
                .select('modo_seguridad')
                .first()) as {
                modo_seguridad: string
            }
            assert.equal(modo.modo_seguridad, 'api')
            // solo lecturas al router; ninguna clave en el reporte
            assert.isTrue(falso.peticiones.every((p) => p.metodo === 'GET'))
            const salidas = [JSON.stringify(r), reporteMarkdown(r), reporteCsv(r), formatearReporte(r)].join(
                '\n',
            )
            for (const secreto of ['clave-real-llave', CIFRADA]) assert.notInclude(salidas, secreto)
            assert.notMatch(salidas, /RADIUS para|pasar a RADIUS|migrar a RADIUS/i)
        } finally {
            await trx.rollback()
        }
    })

    test('router sin agregar: la vista previa avisa por router y la corrida real no crea nada', async ({
        assert,
    }) => {
        const fuente = await leerOrigen('smartisp', volcado)
        const plantillaId = await crearPlantillaFila()
        const routersAntes = (await db.from('network.routers').count('* as n').first()) as { n: string }

        const seco = await importar(fuente, { sistema: 'smartisp', dryRun: true, plantillaId, fuente: 'x' })
        assert.deepEqual(
            seco.claves_routers.map((x) => [x.router_origen, x.estado, x.servicios, x.sin_clave]),
            [['1', 'no_agregado', 1, 1]],
        )
        const texto = formatearReporte(seco)
        assert.include(texto, 'no está agregado a ArgosIsp')
        assert.include(texto, '1 de 1 servicios quedarían sin clave PPPoE utilizable')
        assert.notMatch(texto, /RADIUS para|pasar a RADIUS|migrar a RADIUS/i)
        const lineas = reporteCsv(seco)
        assert.include(lineas, 'claves_pendientes')

        await assert.rejects(
            () => importar(fuente, { sistema: 'smartisp', dryRun: false, plantillaId }),
            ClavesPendientes,
        )
        const routersDespues = (await db.from('network.routers').count('* as n').first()) as { n: string }
        assert.equal(routersDespues.n, routersAntes.n)
    })

    test('router agregado que no responde: aviso con el motivo', async ({ assert }) => {
        const fuente = await leerOrigen('smartisp', volcado)
        const plantillaId = await crearPlantillaFila()
        const trx = await db.transaction()
        try {
            await new CrearRouter().execute(
                {
                    nombre: 'SI Torre Norte',
                    host: '127.0.0.1',
                    api_url: falso.url,
                    api_usuario: falso.usuario,
                    api_password: falso.password,
                    nas_ip: '198.18.70.1',
                    radius_secret: 'secreto-de-prueba',
                },
                contextoSistema('consola'),
                { trx },
            )
            await falso.caer()
            const r = await importar(fuente, {
                sistema: 'smartisp',
                dryRun: true,
                trx,
                plantillaId,
                fuente: 'x',
            })
            const fila = r.claves_routers[0]!
            assert.equal(fila.estado, 'inalcanzable')
            assert.equal(fila.sin_clave, 1)
            assert.include(formatearReporte(r), 'no se pudo leer su /ppp secret')
        } finally {
            await trx.rollback()
        }
    })
})

test.group('importacion · WispHub: saldos a favor del CSV del ISP', (group) => {
    interface Simulador {
        url: string
        cerrar: () => Promise<void>
    }
    let sim: Simulador

    group.setup(async () => {
        process.env.WISPHUB_PERMITIR_HTTP = 'true'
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

    test('entran como saldo inicial a favor y el saldo cuadra con el origen', async ({ assert }) => {
        const saldosAFavor = leerSaldosAFavor(
            'cliente_id;saldo_a_favor\n10;200.00\n12;40\n99;10.00\n12;5.00\n15;abc\n',
        )
        assert.lengthOf(saldosAFavor, 5)
        const cliente = new ClienteWisphub(
            { url: sim.url, apiKey: 'clave-buena-123' },
            { pausaMs: 0, esperar: async () => {}, permitirHttp: true },
        )
        const fuente = await leerOrigen('wisphub', 'wisphub-api', {
            api: { cliente, desde: '2025-01-01', inferirRedes: 24, saldosAFavor },
        })
        // ana: 150 pendiente − 200 a favor; sol: 0 − 40
        assert.deepEqual(
            fuente.saldos.map((x) => [x.cliente_id, x.saldo]),
            [
                ['10', '-50.00'],
                ['12', '-40.00'],
            ],
        )
        const omitidas = fuente.problemas
            .filter((p) => p.archivo.startsWith('saldos_a_favor.csv') && !p.aviso)
            .map((p) => p.linea)
        assert.deepEqual(omitidas, [4, 5, 6]) // cliente 99, 12 repetido, monto ilegible

        const plantillaId = await crearPlantillaFila()
        const r = await importar(fuente, {
            sistema: 'wisphub',
            dryRun: true,
            plantillaId,
            fuente: 'wisphub-api',
        })
        assert.deepEqual(r.errores, [])
        // 580 pendiente − 240 a favor
        assert.deepInclude(r.saldos, { suma_origen: '340.00', suma_importada: '340.00', cuadra: true })
        assert.equal(r.resumen.saldos.creados, 2)
    })
})
