import { createHash } from 'node:crypto'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { cifrar } from '#shared/cifrado'
import { contextoSistema } from '#shared/contexto'
import CrearRouter from '#network/actions/crear_router'
import { RouterOSFalso } from '#network/routeros/falso'
import { procesarCorrida, procesarPendientesImportacion } from '#importacion/cola_corridas'
import { gruposDocumento, observarAvance, rutaAbsoluta, TABLA_CORRIDAS } from '#importacion/corridas'
import type { ReporteImportacion } from '#importacion/reporte'
import { archivoSintetico } from '#tests/importacion/ayudas_importacion'
import { estado, usuarioConRoles } from '#tests/ayudas'

/**
 * Importar desde el panel (`contratos/importar-otros.md` §7; tableros `Pend1203Importar*`, PM 3 dic
 * 2026): subir el volcado o el CSV al almacenamiento compartido, pedir la corrida (en seco o real),
 * seguir su fase con `fase_hechos` y `fase_total`, y leer el resultado (claves por router, claves nuevas, mismo DPI o
 * NIT y errores del CSV). La corrida la corre el job (aquí `procesarCorrida`, como el worker).
 */

const CIFRADA = 'Iu8laQXSAMyHQFlzaPnUbpQMvI0T1aflYS5IMYSisoikdXc+B/D0XK51VaNZoDo1jt6l9YPzbHP4hAexuYnnNA=='

async function volcadoConClaveCifrada(): Promise<string> {
    const original = await readFile(await archivoSintetico('smartisp'), 'utf8')
    const cambiado = original.replace("'si.llave', 'clave-si-2'", `'si.llave', '${CIFRADA}'`)
    if (cambiado === original) throw new Error('no se encontró el servicio 2 en el volcado sintético')
    const dir = await mkdtemp(join(tmpdir(), 'argos-corridas-'))
    const ruta = join(dir, 'smartisp-cifrada.sql')
    await writeFile(ruta, cambiado)
    return ruta
}

/** El cuerpo de una respuesta con el status esperado. */
async function cuerpoDe(peticion: Parameters<typeof estado>[0], status: number) {
    const r = await estado(peticion, status)
    return r.body()
}

async function tokenDe(roles: string[]) {
    const u = await usuarioConRoles(roles)
    return u.token
}

interface Simulador {
    url: string
    cerrar: () => Promise<void>
}

test.group('importacion · corridas desde el panel', (group) => {
    let admin: string
    let volcado: string

    group.setup(async () => {
        process.env.IMPORTACION_SIN_COLA = 'true'
        admin = await tokenDe(['admin'])
        volcado = await volcadoConClaveCifrada()
        return () => {
            delete process.env.IMPORTACION_SIN_COLA
            observarAvance(null)
        }
    })
    group.each.setup(async () => {
        await db.from(TABLA_CORRIDAS).delete()
    })

    const subir = (client: any, ruta: string | Buffer, tipo: string, token = admin, nombre = 'origen.sql') =>
        client
            .post('/api/v1/importacion/archivos')
            .qs({ tipo })
            .bearerToken(token)
            .header('X-Empresa-Id', '1')
            .file('archivo', ruta, { filename: nombre })
    const correr = (client: any, cuerpo: object, token = admin) =>
        client
            .post('/api/v1/importacion/corridas')
            .bearerToken(token)
            .header('X-Empresa-Id', '1')
            .json(cuerpo)
    const ver = (client: any, id: number) =>
        client.get(`/api/v1/importacion/corridas/${id}`).bearerToken(admin).header('X-Empresa-Id', '1')

    test('en seco: el volcado va al almacenamiento compartido, la corrida avanza por fases y no guarda nada', async ({
        client,
        assert,
    }) => {
        const soporte = await usuarioConRoles(['soporte'])
        await estado(subir(client, volcado, 'volcado', soporte.token), 403)

        const r = await estado(subir(client, volcado, 'volcado'), 201)
        const archivo = r.body() as { id: number; tamano: number; sha256: string; nombre: string }
        const contenido = await readFile(volcado)
        assert.equal(archivo.tamano, contenido.length)
        assert.equal(archivo.sha256, createHash('sha256').update(contenido).digest('hex'))
        const fila = await db.from('importacion.archivos').where('id', archivo.id).firstOrFail()
        assert.match(fila.ruta, /^1\/\d{4}\/\d{2}\/[0-9a-f-]+\.sql$/)
        assert.deepEqual(await readFile(rutaAbsoluta(fila.ruta)), contenido)

        await estado(
            correr(client, { origen: 'smartisp', en_seco: true, volcado_id: archivo.id }, soporte.token),
            403,
        )
        const pedida = await estado(
            correr(client, { origen: 'smartisp', en_seco: true, volcado_id: archivo.id }),
            202,
        )
        const id = pedida.body().id as number
        assert.deepEqual(pedida.body(), { id, estado: 'en_cola' })
        const otra = await estado(
            correr(client, { origen: 'smartisp', en_seco: true, volcado_id: archivo.id }),
            409,
        )
        assert.equal(otra.body().type, 'urn:argosisp:problema:importacion_en_curso')

        const enCola = await estado(ver(client, id), 200)
        assert.deepInclude(enCola.body(), { estado: 'en_cola', fase: null, resultado: null, reporte: null })

        const avances: Array<{ fase: string; hechos: number | null; cuantos: number | null }> = []
        observarAvance((a) => {
            if (a.id === id) avances.push(a)
        })
        const serviciosAntes = (await db.from('core.servicios').count('* as n').first()) as { n: string }
        assert.equal(await procesarCorrida(id), 'terminada')
        observarAvance(null)
        const serviciosDespues = (await db.from('core.servicios').count('* as n').first()) as { n: string }
        assert.equal(serviciosDespues.n, serviciosAntes.n)

        const fases = [...new Set(avances.map((a) => a.fase))]
        assert.includeMembers(fases, ['leyendo', 'routers', 'clientes', 'servicios', 'facturas', 'cuadre'])
        assert.isBelow(fases.indexOf('leyendo'), fases.indexOf('servicios'))
        const servicios = avances.filter((a) => a.fase === 'servicios')
        assert.equal(servicios[0]!.hechos, 0)
        assert.equal(servicios.at(-1)!.hechos, servicios.at(-1)!.cuantos)
        assert.isAbove(servicios.at(-1)!.cuantos!, 0)

        const v = await cuerpoDe(ver(client, id), 200)
        assert.equal(v.estado, 'terminada')
        assert.equal(v.fase, 'cuadre')
        assert.isNull(v.error)
        assert.isNotNull(v.iniciada_en)
        assert.isNotNull(v.terminada_en)
        assert.equal(v.volcado.id, archivo.id)
        assert.equal(v.reporte.modo, 'en_seco')
        // el router del origen no está agregado: la clave cifrada quedaría nueva
        assert.deepEqual(
            v.resultado.claves_routers.map((x: any) => [x.router_origen, x.estado, x.sin_clave]),
            [['1', 'no_agregado', 1]],
        )
        assert.equal(v.resultado.sin_clave, 1)
        assert.deepEqual(
            v.resultado.claves_nuevas.map((x: any) => [x.servicio_origen, x.servicio_id, x.entrega]),
            [['2', null, 'visita']],
        )
        assert.isNull(v.wisphub)
        assert.isArray(v.resultado.mismo_documento)
        assert.deepEqual(v.resultado.errores_csv, [])
        assert.notInclude(JSON.stringify(v), CIFRADA)

        const lista = await estado(
            client.get('/api/v1/importacion/corridas').bearerToken(admin).header('X-Empresa-Id', '1'),
            200,
        )
        assert.equal(lista.body().data[0].id, id)
        assert.notProperty(lista.body().data[0], 'reporte')
        await estado(
            client.get('/api/v1/importacion/corridas').bearerToken(soporte.token).header('X-Empresa-Id', '1'),
            403,
        )

        const acciones = (await db
            .from('audit.acciones')
            .whereIn('accion', [
                'importacion.subir_archivo',
                'importacion.correr',
                'importacion.iniciar_corrida',
                'importacion.terminar_corrida',
            ])
            .where('resultado', 'ok')
            .select('accion')) as Array<{ accion: string }>
        assert.includeMembers(
            acciones.map((a) => a.accion),
            [
                'importacion.subir_archivo',
                'importacion.correr',
                'importacion.iniciar_corrida',
                'importacion.terminar_corrida',
            ],
        )
    })

    test('real: con routers sin agregar falla sin guardar; agregado el router, importa y nunca cambia su modo', async ({
        client,
        assert,
    }) => {
        const archivo = (await cuerpoDe(subir(client, volcado, 'volcado'), 201)) as { id: number }
        const routersAntes = (await db.from('network.routers').count('* as n').first()) as { n: string }
        const real = await estado(
            correr(client, { origen: 'smartisp', en_seco: false, volcado_id: archivo.id }),
            202,
        )
        assert.equal(await procesarCorrida(real.body().id), 'fallida')
        const fallida = await cuerpoDe(ver(client, real.body().id), 200)
        assert.equal(fallida.error.codigo, 'claves_pendientes')
        assert.isNull(fallida.resultado)
        const routersDespues = (await db.from('network.routers').count('* as n').first()) as { n: string }
        assert.equal(routersDespues.n, routersAntes.n)

        // «Importar igual» (aceptar_claves_nuevas): entra con clave nueva, su servicio y cómo llega al equipo.
        // Las reales de esta prueba corren en un savepoint que se revierte (no ensucian las otras suites).
        const trxAceptar = await db.transaction()
        try {
            const aceptada = await estado(
                correr(client, {
                    origen: 'smartisp',
                    en_seco: false,
                    volcado_id: archivo.id,
                    aceptar_claves_nuevas: true,
                }),
                202,
            )
            assert.equal(await procesarCorrida(aceptada.body().id, { trx: trxAceptar }), 'terminada')
            const va = await cuerpoDe(ver(client, aceptada.body().id), 200)
            assert.lengthOf(va.resultado.claves_nuevas, 1)
            const nueva = va.resultado.claves_nuevas[0]
            assert.deepInclude(nueva, { servicio_origen: '2', entrega: 'visita' })
            const servicio = await trxAceptar.from('core.servicios').where('id', nueva.servicio_id).first()
            assert.equal(servicio?.user_ppp, nueva.user_ppp)
        } finally {
            await trxAceptar.rollback()
        }

        // el administrador agrega el router (elige `api`) y vuelve a correr la real
        const falso = new RouterOSFalso()
        await falso.levantar()
        const trx = await db.transaction()
        try {
            falso.tabla('/ppp/secret').push({ '.id': '*A1', name: 'si.llave', password: 'clave-real-llave' })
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
            const otra = await estado(
                correr(client, { origen: 'smartisp', en_seco: false, volcado_id: archivo.id }),
                202,
            )
            assert.equal(await procesarCorrida(otra.body().id, { trx }), 'terminada')
            const v = await cuerpoDe(ver(client, otra.body().id), 200)
            assert.equal(v.reporte.modo, 'real')
            assert.deepEqual(
                v.resultado.claves_routers.map((x: any) => [x.router_id, x.estado, x.sin_clave]),
                [[router.id, 'listo', 0]],
            )
            assert.deepEqual(v.resultado.claves_nuevas, [])
            const modo = (await trx.from('network.routers').where('id', router.id).firstOrFail()) as {
                modo_seguridad: string
            }
            assert.equal(modo.modo_seguridad, 'api')
            assert.isTrue(falso.peticiones.every((p) => p.metodo === 'GET'))
            // quién importó: la persona del panel, por el worker
            const creado = await trx
                .from('audit.acciones')
                .where('request_id', v.reporte.request_id)
                .where('accion', 'servicios.crear')
                .first()
            assert.equal(creado?.canal, 'worker')
            assert.isNotNull(creado?.actor_id)
        } finally {
            await trx.rollback()
            await falso.cerrar()
        }
    })

    test('validaciones, corrida interrumpida y el barrido de pendientes', async ({ client, assert }) => {
        const sinVolcado = await estado(correr(client, { origen: 'mikrowisp', en_seco: true }), 422)
        assert.include(
            sinVolcado.body().errors.map((e: { field: string }) => e.field),
            'volcado_id',
        )
        const csv = (await cuerpoDe(
            subir(
                client,
                Buffer.from('cliente_id,saldo_a_favor\n10,25.00\n'),
                'saldos_a_favor',
                admin,
                's.csv',
            ),
            201,
        )) as { id: number }
        const tipoMalo = await estado(
            correr(client, { origen: 'smartisp', en_seco: true, volcado_id: csv.id }),
            422,
        )
        assert.equal(tipoMalo.body().errors[0].field, 'volcado_id')
        const desdeEnVolcado = await estado(
            correr(client, { origen: 'smartisp', en_seco: true, volcado_id: csv.id, desde: '2026-01-01' }),
            422,
        )
        assert.include(
            desdeEnVolcado.body().errors.map((e: { field: string }) => e.field),
            'desde',
        )
        const malCsv = await estado(
            subir(client, Buffer.from('a,b\n1,2\n'), 'saldos_a_favor', admin, 'm.csv'),
            422,
        )
        assert.equal(malCsv.body().errors[0].field, 'archivo')

        // en cola y nadie la corrió (Redis la perdió): el barrido la corre; corriendo sin dueño: interrumpida
        const archivo = (await cuerpoDe(subir(client, volcado, 'volcado'), 201)) as { id: number }
        const pedida = await estado(
            correr(client, { origen: 'smartisp', en_seco: true, volcado_id: archivo.id }),
            202,
        )
        assert.isAtLeast(await procesarPendientesImportacion(), 1)
        const barrida = await cuerpoDe(ver(client, pedida.body().id), 200)
        assert.equal(barrida.estado, 'terminada')

        const [colgada] = await db
            .table(TABLA_CORRIDAS)
            .insert({
                empresa_id: 1,
                origen: 'smartisp',
                sistema: 'smartisp',
                en_seco: true,
                volcado_id: archivo.id,
                estado: 'corriendo',
            })
            .returning('id')
        await procesarPendientesImportacion()
        const v = await cuerpoDe(ver(client, Number(colgada.id)), 200)
        assert.equal(v.estado, 'fallida')
        assert.equal(v.error.codigo, 'interrumpida')

        await estado(
            client.get('/api/v1/importacion/corridas/999999').bearerToken(admin).header('X-Empresa-Id', '1'),
            404,
        )
    })

    test('grupos con el mismo DPI o NIT: los del adaptador y los NIT repetidos, sin repetir', ({
        assert,
    }) => {
        const r = {
            diferencias: {
                documentos_compartidos: [
                    { tipo: 'dpi', documento: '2500123450101', clientes_origen: ['11', '16'] },
                ],
                clientes_nit_duplicado: [
                    { nit: '25001234501', clientes_origen: ['16', '11'] },
                    { nit: '12345678', clientes_origen: ['10', '12'] },
                ],
            },
        } as unknown as ReporteImportacion
        assert.deepEqual(gruposDocumento(r), [
            { tipo: 'dpi', documento: '2500123450101', clientes_origen: ['11', '16'] },
            { tipo: 'nit', documento: '12345678', clientes_origen: ['10', '12'] },
        ])
    })
})

test.group('importacion · corridas de WispHub desde el panel', (group) => {
    let sim: Simulador
    let admin: string

    group.setup(async () => {
        process.env.IMPORTACION_SIN_COLA = 'true'
        process.env.WISPHUB_PERMITIR_HTTP = 'true'
        const ruta = new URL('../../../../infra/wisphub-simulado/servidor.mjs', import.meta.url).href
        const modulo = (await import(ruta)) as {
            iniciarSimulador: (o: { puerto: number }) => Promise<Simulador>
        }
        sim = await modulo.iniciarSimulador({ puerto: 0 })
        admin = await tokenDe(['admin'])
        return async () => {
            await sim.cerrar()
            delete process.env.IMPORTACION_SIN_COLA
            delete process.env.WISPHUB_PERMITIR_HTTP
        }
    })
    group.each.setup(async () => {
        await db.from(TABLA_CORRIDAS).delete()
        await db.from('importacion.conexiones_origen').delete()
    })

    test('sin conexión 409; con ella, en seco con el CSV de saldos y sus errores por fila', async ({
        client,
        assert,
    }) => {
        const correr = (cuerpo: object) =>
            client
                .post('/api/v1/importacion/corridas')
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .json(cuerpo)
        const sin = await estado(correr({ origen: 'wisphub', en_seco: true }), 409)
        assert.equal(sin.body().type, 'urn:argosisp:problema:wisphub_sin_conexion')

        await db.table('importacion.conexiones_origen').insert({
            empresa_id: 1,
            sistema: 'wisphub',
            url: sim.url,
            api_key_cifrada: cifrar('clave-buena-123'),
        })
        const csv = (await cuerpoDe(
            client
                .post('/api/v1/importacion/archivos')
                .qs({ tipo: 'saldos_a_favor' })
                .bearerToken(admin)
                .header('X-Empresa-Id', '1')
                .file('archivo', Buffer.from('cliente_id,saldo_a_favor\n12,40.00\n999,10.00\n'), {
                    filename: 'saldos.csv',
                }),
            201,
        )) as { id: number }
        const conVolcado = await estado(correr({ origen: 'wisphub', en_seco: true, volcado_id: csv.id }), 422)
        assert.equal(conVolcado.body().errors[0].field, 'volcado_id')

        const pedida = await estado(
            correr({
                origen: 'wisphub',
                en_seco: true,
                desde: '2026-10-01',
                inferir_redes: 24,
                saldos_a_favor_id: csv.id,
            }),
            202,
        )
        const id = pedida.body().id as number
        assert.equal(await procesarCorrida(id), 'terminada')
        const v = await cuerpoDe(
            client.get(`/api/v1/importacion/corridas/${id}`).bearerToken(admin).header('X-Empresa-Id', '1'),
            200,
        )
        assert.deepInclude(v, { desde: '2026-10-01', inferir_redes: 24, en_seco: true })
        assert.equal(v.saldos_a_favor.id, csv.id)
        assert.deepEqual(v.wisphub, { clave_guardada: true })
        assert.deepEqual(
            v.resultado.errores_csv.map((e: any) => [e.linea, e.cliente_origen, e.aviso]),
            [[3, '999', false]],
        )
        // Bruno (11) entra con su clave pendiente: el router de WispHub no está agregado
        assert.equal(v.resultado.claves_routers[0].estado, 'no_agregado')
        assert.notInclude(JSON.stringify(v), 'clave-buena-123')
    })
})
