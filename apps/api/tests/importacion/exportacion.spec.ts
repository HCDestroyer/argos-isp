import { test } from '@japa/runner'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import db from '@adonisjs/lucid/services/db'
import * as XLSX from 'xlsx'
import type { ApiClient } from '@japa/api-client'
import { ROLES_BASE } from '#core/permisos'
import { importar } from '#importacion/importador'
import { leerDumpMikrowisp } from '#importacion/origenes/mikrowisp'
import { ARCHIVOS, fuenteDeTablas, type TablaLeida } from '#importacion/origenes/csv'
import { leerCsvConEncabezado } from '#importacion/csv'
import { COLUMNAS, ENTIDADES, type Entidad } from '#importacion/canonico'
import { escribirExportacion, type ManifiestoExportacion } from '#importacion/exportacion/generador'
import { procesarExportacion } from '#importacion/exportacion/procesar'
import {
    directorioExportaciones,
    leerExportacion,
    rutaAbsolutaExportacion,
} from '#importacion/exportacion/registro'
import SolicitarExportacion from '#importacion/actions/solicitar_exportacion'
import { saldoCliente } from '#ledger/consultas'
import { saldoAnticipos } from '#billing/cobros'
import { D, aTexto, type Dec } from '#ledger/dinero'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEmpresaFila, crearPlanFila, crearRouterFila } from '#tests/core/fabricas'
import { crearPlantillaFila } from '#tests/billing/ayudas_billing'
import { archivoSintetico } from '#tests/importacion/ayudas_importacion'

/**
 * Exportación portable (fase X de `contratos/respaldos-y-migracion.md` §5.2): `POST /exportaciones`,
 * el worker que genera el .zip, la descarga auditada, los secretos fuera del archivo, multiempresa, la
 * retención y la **ida y vuelta** (exportar e importar el resultado deja el mismo saldo por cliente y los
 * mismos totales de dinero), que es el criterio de «hecho» del contrato.
 */

type Zip = ReturnType<typeof XLSX.CFB.read>

function leerZip(contenido: Buffer): Zip {
    return XLSX.CFB.read(contenido, { type: 'buffer' })
}

function texto(zip: Zip, nombre: string): string {
    const e = XLSX.CFB.find(zip, nombre)
    if (!e) throw new Error(`falta ${nombre} en el .zip`)
    return Buffer.from(e.content as Uint8Array).toString('utf8')
}

function tablas(zip: Zip): Partial<Record<Entidad, TablaLeida>> {
    return Object.fromEntries(ENTIDADES.map((e) => [e, leerCsvConEncabezado(texto(zip, ARCHIVOS[e]))]))
}

async function eventos(evento: string, exportacionId: number) {
    return (await db
        .from('audit.outbox')
        .where('evento', evento)
        .whereRaw(`(payload->>'exportacion_id')::bigint = ?`, [exportacionId])) as Array<{
        payload: Record<string, unknown>
    }>
}

function descargar(client: ApiClient, token: string, id: number, empresa = 1) {
    const peticion = client
        .get(`/api/v1/exportaciones/${id}/descarga`)
        .bearerToken(token)
        .header('X-Empresa-Id', String(empresa))
    peticion.request.responseType('blob')
    return peticion
}

test.group('importacion · exportación portable', (group) => {
    let admin: string
    group.setup(async () => {
        // la exportación la generan las pruebas con `procesarExportacion`, no el worker
        process.env.IMPORTACION_SIN_COLA = 'true'
        // los ids se reinician con la base de pruebas: un .zip de una corrida anterior con la misma
        // ruta haría fallar la escritura única (ArchivoExistente)
        await rm(directorioExportaciones(), { recursive: true, force: true })
        const usuario = await usuarioConRoles(['admin'])
        admin = usuario.token
        return () => {
            delete process.env.IMPORTACION_SIN_COLA
        }
    })
    group.each.teardown(async () => {
        // ninguna prueba deja una exportación activa para la siguiente
        await db
            .from('importacion.exportaciones')
            .whereIn('estado', ['en_cola', 'generando'])
            .update({ estado: 'fallida', error_codigo: 'prueba', error: 'fin de la prueba' })
        await soloEmpresaPrincipal()
    })

    test('exportar.datos es solo de admin; sin él 403', async ({ client, assert }) => {
        assert.include(ROLES_BASE.admin!.permisos, 'exportar.datos')
        for (const [rol, def] of Object.entries(ROLES_BASE)) {
            if (rol !== 'admin') assert.notInclude(def.permisos, 'exportar.datos', rol)
        }
        const { token } = await usuarioConRoles(['lectura'])
        await estado(
            client.post('/api/v1/exportaciones').bearerToken(token).header('X-Empresa-Id', '1').json({}),
            403,
        )
        await estado(client.get('/api/v1/exportaciones').bearerToken(token).header('X-Empresa-Id', '1'), 403)
    })

    test('pedirla, generarla y descargarla: CSV del formato canónico, sin contraseñas ni secretos', async ({
        client,
        assert,
    }) => {
        const marca = unico('x')
        const routerId = await crearRouterFila({
            nombre: `Router ${marca}`,
            api_usuario: 'argos',
            api_password: `clave-api-${marca}`,
            radius_secret: `secreto-radius-${marca}`,
        })
        const planId = await crearPlanFila({ nombre: `Plan ${marca}` })
        const clienteId = await crearClienteFila({ nombre: `Ana ${marca}`, telefono: '22223333' })
        const [servicio] = (await db
            .table('core.servicios')
            .insert({
                cliente_id: clienteId,
                router_id: routerId,
                plan_id: planId,
                empresa_id: 1,
                user_ppp: `ppp-${marca}`,
                pass_ppp: `clave-ppp-${marca}`,
                estado: 'limitado',
            })
            .returning('id')) as Array<{ id: number }>

        const r = await estado(
            client.post('/api/v1/exportaciones').bearerToken(admin).header('X-Empresa-Id', '1').json({}),
            202,
        )
        const pedida = r.body() as { id: number; estado: string; empresa_id: number; descargable: boolean }
        assert.include(pedida, { estado: 'en_cola', empresa_id: 1, descargable: false })

        // una a la vez por empresa
        const otra = await estado(
            client.post('/api/v1/exportaciones').bearerToken(admin).header('X-Empresa-Id', '1').json({}),
            409,
        )
        assert.equal(otra.body().type.split(':').at(-1), 'exportacion_en_curso')
        // no descargable mientras no está lista
        await estado(descargar(client, admin, pedida.id), 409)

        assert.equal(await procesarExportacion(pedida.id), 'lista')
        assert.equal(await procesarExportacion(pedida.id), 'lista', 'repetirla no cambia nada')

        const rVista = await estado(
            client.get(`/api/v1/exportaciones/${pedida.id}`).bearerToken(admin).header('X-Empresa-Id', '1'),
            200,
        )
        const vista = rVista.body() as {
            estado: string
            archivo: string
            sha256: string
            tamano_bytes: number
            filas: Record<Entidad, number>
            totales: Record<string, string>
            descargable: boolean
        }
        assert.include(vista, { estado: 'lista', descargable: true })
        assert.match(vista.archivo, new RegExp(`^argosisp-e1-\\d{8}T\\d{6}Z-${pedida.id}\\.zip$`))
        assert.isAtLeast(vista.filas.servicios, 1)
        assert.isAtLeast(vista.filas.routers, 1)
        assert.match(vista.totales.saldo_total!, /^-?\d+\.\d{2}$/)

        const rLista = await estado(
            client.get('/api/v1/exportaciones').bearerToken(admin).header('X-Empresa-Id', '1'),
            200,
        )
        const lista = rLista.body() as { data: Array<{ id: number }> }
        assert.equal(lista.data[0]!.id, pedida.id)

        // evento sin contenido, con auditoría de cada paso
        const generadas = await eventos('exportacion.generada', pedida.id)
        assert.lengthOf(generadas, 1)
        assert.deepInclude(generadas[0]!.payload, {
            exportacion_id: pedida.id,
            empresa_id: 1,
            formato: 'csv',
            entidades: [...ENTIDADES],
            tamano_bytes: vista.tamano_bytes,
        })
        assert.equal((generadas[0]!.payload.filas as Record<string, number>).servicios, vista.filas.servicios)
        for (const accion of ['exportar.datos', 'exportaciones.iniciar', 'exportaciones.terminar']) {
            const fila = await db
                .from('audit.acciones')
                .where({ accion, entidad_tipo: 'exportacion', entidad_id: pedida.id, resultado: 'ok' })
                .first()
            assert.isOk(fila, accion)
        }

        const d = await estado(descargar(client, admin, pedida.id), 200)
        const cuerpo = d.body() as Buffer
        assert.include(d.header('content-type'), 'application/zip')
        assert.include(d.header('content-disposition'), vista.archivo)
        assert.equal(d.header('x-sha256'), vista.sha256)
        assert.equal(createHash('sha256').update(cuerpo).digest('hex'), vista.sha256)
        assert.equal(cuerpo.length, vista.tamano_bytes)
        const descarga = await db
            .from('audit.acciones')
            .where({ accion: 'exportaciones.descargar', entidad_id: pedida.id, resultado: 'ok' })
            .first()
        assert.isOk(descarga)

        // ni las claves ni su forma cifrada están en ninguna parte del archivo
        const zip = leerZip(cuerpo)
        const todo = ENTIDADES.map((e) => texto(zip, ARCHIVOS[e])).join('\n') + texto(zip, 'LEEME.md')
        for (const secreto of [`clave-api-${marca}`, `secreto-radius-${marca}`, `clave-ppp-${marca}`]) {
            assert.notInclude(todo, secreto)
        }
        const t = tablas(zip)
        for (const e of ENTIDADES) {
            assert.deepEqual(
                t[e]!.columnas,
                COLUMNAS[e].map((c) => c.nombre),
                e,
            )
        }
        const router = t.routers!.filas.find((f) => f.valores.id === String(routerId))!
        assert.include(router.valores, {
            nombre: `Router ${marca}`,
            api_usuario: 'argos',
            api_password: '',
            radius_secret: '',
        })
        const s = t.servicios!.filas.find((f) => f.valores.id === String(servicio!.id))!
        assert.include(s.valores, {
            cliente_id: String(clienteId),
            plan_id: String(planId),
            user_ppp: `ppp-${marca}`,
            pass_ppp: '',
            estado: 'suspendido',
        })
        const manifiesto = JSON.parse(texto(zip, 'manifiesto.json')) as ManifiestoExportacion
        assert.include(manifiesto, {
            formato: 'argosisp-exportacion-csv',
            version: 1,
            sistema_sugerido: 'argosisp_e1',
        })
        assert.deepEqual(manifiesto.filas, vista.filas)
        assert.deepEqual(manifiesto.totales as unknown as Record<string, string>, vista.totales)
        for (const a of manifiesto.archivos) {
            const contenido = Buffer.from(XLSX.CFB.find(zip, a.nombre)!.content as Uint8Array)
            assert.equal(createHash('sha256').update(contenido).digest('hex'), a.sha256, a.nombre)
        }
        assert.include(texto(zip, 'LEEME.md'), 'Contraseñas PPPoE')
    })

    test('multiempresa: cada empresa ve y baja solo las suyas', async ({ client, assert }) => {
        const otra = await crearEmpresaFila()
        const { id } = await new SolicitarExportacion().execute(
            {},
            { ...contextoPrueba(), empresaId: otra, empresasPermitidas: null },
        )
        assert.equal(await procesarExportacion(id), 'lista')
        await estado(
            client.get(`/api/v1/exportaciones/${id}`).bearerToken(admin).header('X-Empresa-Id', '1'),
            404,
        )
        await estado(descargar(client, admin, id, 1), 404)
        const propia = await estado(descargar(client, admin, id, otra), 200)
        const manifiesto = JSON.parse(
            texto(leerZip(propia.body() as Buffer), 'manifiesto.json'),
        ) as ManifiestoExportacion
        assert.equal(manifiesto.empresa.id, otra)
        assert.equal(manifiesto.filas.servicios, 0)
        const rLista = await estado(
            client.get('/api/v1/exportaciones').bearerToken(admin).header('X-Empresa-Id', '1'),
            200,
        )
        const lista = rLista.body() as { data: Array<{ id: number }> }
        assert.notInclude(
            lista.data.map((x) => x.id),
            id,
        )
    })

    test('se conservan las 5 más nuevas por empresa: la sexta deja expirada la más vieja y borra su archivo', async ({
        assert,
    }) => {
        const empresa = await crearEmpresaFila()
        const ctx = { ...contextoPrueba(), empresaId: empresa, empresasPermitidas: null }
        const ids: number[] = []
        for (let i = 0; i < 6; i++) {
            const { id } = await new SolicitarExportacion().execute({}, ctx)
            assert.equal(await procesarExportacion(id, new Date(Date.UTC(2026, 11, 14, 10, 0, i))), 'lista')
            ids.push(id)
        }
        const primera = (await leerExportacion(ids[0]!))!
        assert.equal(primera.estado, 'expirada')
        assert.isFalse(existsSync(rutaAbsolutaExportacion(primera.ruta!)))
        for (const id of ids.slice(1)) {
            const f = (await leerExportacion(id))!
            assert.equal(f.estado, 'lista')
            assert.isTrue(existsSync(rutaAbsolutaExportacion(f.ruta!)))
        }
    })

    test('una que quedó generando sin worker se cierra fallida (interrumpida) y no deja archivo', async ({
        assert,
    }) => {
        const empresa = await crearEmpresaFila()
        const { id } = await new SolicitarExportacion().execute(
            {},
            { ...contextoPrueba(), empresaId: empresa, empresasPermitidas: null },
        )
        await db.from('importacion.exportaciones').where('id', id).update({ estado: 'generando' })
        assert.equal(await procesarExportacion(id), 'fallida')
        const f = (await leerExportacion(id))!
        assert.include(f, { estado: 'fallida', error_codigo: 'interrumpida', ruta: null })
        assert.lengthOf(await eventos('exportacion.generada', id), 0)
    })

    test('ida y vuelta: exportar e importar el resultado deja el mismo saldo por cliente y los mismos totales', async ({
        assert,
    }) => {
        const empresa = await crearEmpresaFila({ nombre_comercial: 'Fibra Ida y Vuelta' })
        const plantillaId = await crearPlantillaFila()
        const fuente = await leerDumpMikrowisp(await archivoSintetico('mikrowisp'))
        const destino = join(await mkdtemp(join(tmpdir(), 'argos-exportacion-')), 'exportacion.zip')

        // 1. La instalación de origen: el volcado de Mikrowisp importado en la empresa, y su exportación
        const saldosOrigen = new Map<string, string>()
        let manifiesto: ManifiestoExportacion
        const origen = await db.transaction()
        try {
            const r = await importar(fuente, {
                sistema: 'mikrowisp',
                dryRun: false,
                trx: origen,
                plantillaId,
                empresa: String(empresa),
                secretosPpp: null,
                aceptarClavesNuevas: true,
            })
            assert.isAbove(r.resumen.servicios.creados, 0)
            ;({ manifiesto } = await escribirExportacion(origen, empresa, destino))
            // todos los clientes con algo en la empresa: servicios, facturas, pagos o saldo
            const clientes = (await origen
                .from('core.servicios')
                .where('empresa_id', empresa)
                .select('cliente_id')
                .union((q) => q.from('billing.facturas').where('empresa_id', empresa).select('cliente_id'))
                .union((q) =>
                    q.from('billing.pagos').where('empresa_id', empresa).select('cliente_id'),
                )) as Array<{
                cliente_id: number
            }>
            assert.equal(manifiesto.filas.clientes, clientes.length)
            for (const { cliente_id: id } of clientes) {
                const cxc = await saldoCliente(Number(id), origen, empresa)
                const saldo = cxc.minus(await saldoAnticipos(origen, Number(id), empresa))
                saldosOrigen.set(String(id), aTexto(saldo))
            }
        } finally {
            await origen.rollback()
        }
        assert.isAbove(manifiesto.filas.facturas, 0)
        assert.isAbove(manifiesto.filas.pagos, 0)
        assert.isTrue(
            [...saldosOrigen.values()].some((s) => s !== '0.00'),
            'hay clientes con saldo',
        )

        // 2. La instalación nueva (la base sin lo de arriba): importar los CSV del .zip
        const zip = leerZip(await readFile(destino))
        const t = tablas(zip)
        const saldosCsv = new Map(t.saldos!.filas.map((f) => [f.valores.cliente_id!, f.valores.saldo!]))
        for (const [id, saldo] of saldosOrigen) {
            assert.equal(saldosCsv.get(id), saldo, `saldo.csv del cliente ${id}`)
        }

        const nueva = await db.transaction()
        try {
            const r = await importar(fuenteDeTablas(t), {
                sistema: manifiesto.sistema_sugerido,
                dryRun: false,
                trx: nueva,
                plantillaId,
                empresa: String(empresa),
                secretosPpp: null,
                aceptarClavesNuevas: true,
            })
            assert.isTrue(r.saldos.cuadra, 'el cuadre de saldos del importador')
            const mapa = new Map(
                (
                    (await nueva
                        .from('core.ids_externos')
                        .where({ sistema: manifiesto.sistema_sugerido, entidad_tipo: 'cliente' })
                        .select('externo_id', 'entidad_id')) as Array<{
                        externo_id: string
                        entidad_id: number
                    }>
                ).map((f) => [f.externo_id, Number(f.entidad_id)]),
            )
            let total: Dec = new D(0)
            for (const [idOrigen, saldo] of saldosOrigen) {
                const idNuevo = mapa.get(idOrigen)
                assert.isDefined(idNuevo, `cliente ${idOrigen} importado`)
                const cxc = await saldoCliente(idNuevo!, nueva, empresa)
                const ahora = cxc.minus(await saldoAnticipos(nueva, idNuevo!, empresa))
                assert.equal(aTexto(ahora), saldo, `saldo del cliente ${idOrigen}`)
                total = total.plus(ahora)
            }
            assert.equal(aTexto(total), manifiesto.totales.saldo_total)

            // 3. Exportar la instalación nueva da los mismos totales de dinero y las mismas filas
            const otra = join(await mkdtemp(join(tmpdir(), 'argos-exportacion-')), 'vuelta.zip')
            const vuelta = await escribirExportacion(nueva, empresa, otra)
            assert.deepEqual(vuelta.manifiesto.totales, manifiesto.totales)
            for (const e of ['routers', 'planes', 'clientes', 'servicios', 'facturas', 'saldos'] as const) {
                assert.equal(vuelta.manifiesto.filas[e], manifiesto.filas[e], e)
            }
        } finally {
            await nueva.rollback()
        }
    }).timeout(180_000)
})
