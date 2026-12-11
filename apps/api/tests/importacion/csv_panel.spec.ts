import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import * as XLSX from 'xlsx'
import { procesarCorrida } from '#importacion/cola_corridas'
import { rutaAbsoluta, TABLA_CORRIDAS } from '#importacion/corridas'
import { ENTIDADES, COLUMNAS } from '#importacion/canonico'
import { leerCsv } from '#importacion/csv'
import { ARCHIVOS, TAMANO_MAXIMO_ARCHIVO_ENTIDAD } from '#importacion/origenes/csv'
import { estado, usuarioConRoles } from '#tests/ayudas'

/**
 * Importar desde «Otro sistema · Excel o CSV» en el panel (tableros `Pend1210ImportarCsv*`, PM 10 dic
 * 2026; `contratos/importar-otros.md` §7.2): un archivo por entidad (.csv o .xlsx, hasta 50 MB) al
 * almacenamiento compartido con su revisión, la corrida con `sistema` y el decimal por archivo, los
 * problemas de formato por fila, los sistemas ya usados y las plantillas en .zip.
 *
 * Datos: `scripts/importacion/ejemplo/` (redes 198.19.0.0/16 y NAS en 198.51.100.0/24, lejos de los
 * de otras suites). Las corridas reales van en una transacción que se revierte al final.
 */

const EJEMPLO = fileURLToPath(new URL('../../../../scripts/importacion/ejemplo/', import.meta.url))

const ejemplo = (archivo: string) => readFile(join(EJEMPLO, archivo))
const ejemploTexto = (archivo: string) => readFile(join(EJEMPLO, archivo), 'utf8')

/** El cuerpo de una respuesta con el status esperado. */
async function cuerpoDe(peticion: Parameters<typeof estado>[0], status: number) {
    const r = await estado(peticion, status)
    return r.body()
}

/** Un .xlsx con las filas del CSV en la hoja `hoja` (y otra hoja vacía delante). */
function xlsxDe(csv: string, hoja: string, numericas: string[] = []): Buffer {
    const filas = leerCsv(csv)
    const columnas = Object.keys(filas[0]!.valores)
    const aoa: unknown[][] = [
        columnas,
        ...filas.map((f) =>
            columnas.map((c) => {
                const v = f.valores[c] ?? ''
                if (v === '') return null
                return numericas.includes(c) ? Number(v.replace(/[^0-9.]/g, '')) : v
            }),
        ),
    ]
    const libro = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['notas']]), 'Notas')
    XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(aoa), hoja)
    return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

test.group('importacion · otro sistema por Excel o CSV desde el panel', (group) => {
    let admin: string
    let soporte: string

    group.setup(async () => {
        process.env.IMPORTACION_SIN_COLA = 'true'
        const a = await usuarioConRoles(['admin'])
        const so = await usuarioConRoles(['soporte'])
        admin = a.token
        soporte = so.token
        return () => {
            delete process.env.IMPORTACION_SIN_COLA
        }
    })
    group.each.setup(async () => {
        await db.from(TABLA_CORRIDAS).delete()
    })

    const subir = (
        client: any,
        contenido: Buffer,
        entidad: string,
        nombre: string,
        opciones: { token?: string; decimal?: string; tipo?: string } = {},
    ) =>
        client
            .post('/api/v1/importacion/archivos')
            .qs({
                tipo: opciones.tipo ?? 'csv',
                ...(entidad ? { entidad } : {}),
                ...(opciones.decimal ? { decimal: opciones.decimal } : {}),
            })
            .bearerToken(opciones.token ?? admin)
            .header('X-Empresa-Id', '1')
            .file('archivo', contenido, { filename: nombre })
    const correr = (client: any, cuerpo: object) =>
        client
            .post('/api/v1/importacion/corridas')
            .bearerToken(admin)
            .header('X-Empresa-Id', '1')
            .json(cuerpo)
    const ver = (client: any, id: number) =>
        client.get(`/api/v1/importacion/corridas/${id}`).bearerToken(admin).header('X-Empresa-Id', '1')

    /** Sube los archivos del ejemplo (routers como Excel) y devuelve entidad → id. */
    async function subirEjemplo(client: any, cambios: Record<string, Buffer> = {}) {
        const ids: Record<string, number> = {}
        const routers = xlsxDe(await ejemploTexto('routers.csv'), 'routers')
        const archivos: Record<string, [Buffer, string]> = {
            routers: [cambios.routers ?? routers, 'routers.xlsx'],
        }
        for (const entidad of ['redes', 'planes', 'clientes', 'servicios', 'facturas', 'saldos']) {
            archivos[entidad] = [cambios[entidad] ?? (await ejemplo(`${entidad}.csv`)), `${entidad}.csv`]
        }
        for (const [entidad, [contenido, nombre]] of Object.entries(archivos)) {
            const r = await estado(subir(client, contenido, entidad, nombre), 201)
            ids[entidad] = r.body().id
        }
        return ids
    }

    test('subir CSV y Excel: almacenamiento compartido, revisión de columnas y filas, y errores', async ({
        client,
        assert,
    }) => {
        await estado(
            subir(client, await ejemplo('clientes.csv'), 'clientes', 'clientes.csv', { token: soporte }),
            403,
        )

        const r = await estado(subir(client, await ejemplo('clientes.csv'), 'clientes', 'clientes.csv'), 201)
        const c = r.body()
        assert.containSubset(c, { tipo: 'csv', entidad: 'clientes', formato: 'csv', hoja: null, filas: 6 })
        const fila = await db.from('importacion.archivos').where('id', c.id).firstOrFail()
        assert.match(fila.ruta, /^1\/\d{4}\/\d{2}\/[0-9a-f-]+\.csv$/)
        assert.deepEqual(await readFile(rutaAbsoluta(fila.ruta)), await ejemplo('clientes.csv'))
        assert.deepEqual(
            fila.columnas,
            COLUMNAS.clientes.map((x) => x.nombre),
        )
        assert.containSubset(c.revision, {
            decimal: 'punto',
            filas: 6,
            columnas_faltantes: [],
            columnas_desconocidas: [],
            // 106 sin nombre no entra; 105 entra sin correo ni coordenadas
            filas_con_problemas: 1,
            filas_con_avisos: 1,
            montos_ambiguos: 0,
        })
        assert.deepInclude(c.revision.problemas, {
            archivo: 'clientes.csv',
            entidad: 'clientes',
            linea: 7,
            id_origen: '106',
            columna: 'nombre',
            valor: '',
            motivo: 'falta (es obligatoria)',
            codigo: 'falta_dato',
            omitida: true,
        })
        assert.deepInclude(c.revision.problemas, {
            archivo: 'clientes.csv',
            entidad: 'clientes',
            linea: 6,
            id_origen: '105',
            columna: 'email',
            valor: 'eva@',
            motivo: 'no es un correo; se importa vacío',
            codigo: 'correo_invalido',
            omitida: false,
        })

        // Excel: la hoja que se llama como la entidad (no la primera); celdas numéricas como texto
        const planes = await ejemploTexto('planes.csv')
        const x = await estado(
            subir(client, xlsxDe(planes, 'Planes', ['id', 'precio']), 'planes', 'planes.xlsx'),
            201,
        )
        assert.containSubset(x.body(), { formato: 'xlsx', hoja: 'Planes', filas: 3, entidad: 'planes' })
        assert.containSubset(x.body().revision, { filas_con_problemas: 0, columnas_faltantes: [] })
        const filaX = await db.from('importacion.archivos').where('id', x.body().id).firstOrFail()
        assert.match(filaX.ruta, /\.xlsx$/)
        // con coma decimal, el 1250.5 numérico de Excel sigue siendo 1250.50 (no se vuelve ambiguo)
        const coma = await estado(
            client
                .get(`/api/v1/importacion/archivos/${x.body().id}/revision`)
                .qs({ decimal: 'coma' })
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.containSubset(coma.body().revision, { decimal: 'coma', filas_con_problemas: 0 })

        // errores al subir: sin entidad, entidad en otro tipo, sin filas, .xls, sin el archivo
        const sinEntidad = await estado(subir(client, await ejemplo('planes.csv'), '', 'planes.csv'), 422)
        assert.equal(sinEntidad.body().errors[0].field, 'entidad')
        const entidadEnVolcado = await estado(
            subir(client, Buffer.from('-- sql'), 'planes', 'x.sql', { tipo: 'volcado' }),
            422,
        )
        assert.equal(entidadEnVolcado.body().errors[0].field, 'entidad')
        const vacio = await estado(subir(client, Buffer.from('id,nombre\n'), 'clientes', 'c.csv'), 422)
        assert.equal(vacio.body().errors[0].field, 'archivo')
        const xls = Buffer.concat([
            Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
            Buffer.alloc(64),
        ])
        const viejo = await estado(subir(client, xls, 'clientes', 'c.xls'), 422)
        assert.include(viejo.body().errors[0].message, '.xlsx')
        // un archivo que no es csv no se revisa como entidad
        const volcado = await estado(
            subir(client, Buffer.from('-- sql'), '', 'x.sql', { tipo: 'volcado' }),
            201,
        )
        assert.isNull(volcado.body().revision)
        await estado(
            client
                .get(`/api/v1/importacion/archivos/${volcado.body().id}/revision`)
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            404,
        )
    })

    test('columna o archivo obligatorio que falta: 422 importacion_incompleta y no se guarda nada', async ({
        client,
        assert,
    }) => {
        const sinNombre = Buffer.from('id,nombre_cliente,email\n1,Ana,ana@ejemplo.test\n')
        const r = await estado(subir(client, sinNombre, 'clientes', 'clientes.csv'), 201)
        assert.deepEqual(r.body().revision.columnas_faltantes, ['nombre'])
        assert.deepEqual(r.body().revision.columnas_desconocidas, ['nombre_cliente'])
        // las filas sin nombre no se cuentan como problema: ya lo dice la columna que falta
        assert.equal(r.body().revision.filas_con_problemas, 0)
        const ids = await subirEjemplo(client, { clientes: sinNombre })
        delete ids.servicios

        const antes = (await db.from(TABLA_CORRIDAS).count('* as n').first()) as { n: string }
        const p = await estado(
            correr(client, { origen: 'csv', sistema: 'gestion_pro', en_seco: true, archivos: ids }),
            422,
        )
        assert.equal(p.body().type, 'urn:argosisp:problema:importacion_incompleta')
        assert.sameDeepMembers(
            p.body().errors.map((e: { field: string; rule: string }) => [e.field, e.rule]),
            [
                ['archivos.clientes', 'columnas'],
                ['archivos.servicios', 'required'],
            ],
        )
        const despues = (await db.from(TABLA_CORRIDAS).count('* as n').first()) as { n: string }
        assert.equal(despues.n, antes.n)

        // sin sistema, con un archivo de otra entidad y con opciones de otro origen: 422 por campo
        const malos = await estado(
            correr(client, {
                origen: 'csv',
                en_seco: true,
                volcado_id: ids.routers,
                archivos: { ...ids, servicios: ids.planes },
            }),
            422,
        )
        assert.includeMembers(
            malos.body().errors.map((e: { field: string }) => e.field),
            ['sistema', 'volcado_id', 'archivos.servicios'],
        )
        const otroOrigen = await estado(
            correr(client, {
                origen: 'mikrowisp',
                en_seco: true,
                volcado_id: 1,
                archivos: ids,
                sistema: 'otro',
            }),
            422,
        )
        assert.includeMembers(
            otroOrigen.body().errors.map((e: { field: string }) => e.field),
            ['archivos', 'sistema'],
        )
        await estado(
            correr(client, { origen: 'csv', sistema: 'Gestión Pro', en_seco: true, archivos: ids }),
            422,
        )
    })

    test('monto ambiguo: no entra (nunca como 0) y con coma decimal en ese archivo sí', async ({
        client,
        assert,
    }) => {
        const facturas = Buffer.from(
            'id,cliente_id,servicio_id,periodo,total,pagado,vence\n' +
                '5001,101,1001,2026-09,150,,2026-09-15\n' +
                '5002,101,1001,2026-10,"1,50",,2026-10-15\n',
        )
        const r = await estado(subir(client, facturas, 'facturas', 'facturas.csv'), 201)
        assert.containSubset(r.body().revision, { montos_ambiguos: 1, filas_con_problemas: 1 })
        assert.containSubset(r.body().revision.problemas[0], {
            linea: 3,
            id_origen: '5002',
            columna: 'total',
            valor: '1,50',
            codigo: 'monto_ambiguo',
            omitida: true,
        })
        const coma = await estado(
            client
                .get(`/api/v1/importacion/archivos/${r.body().id}/revision`)
                .qs({ decimal: 'coma' })
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.containSubset(coma.body().revision, { montos_ambiguos: 0, filas_con_problemas: 0 })

        const ids = await subirEjemplo(client, { facturas })
        const enSeco = await estado(
            correr(client, { origen: 'csv', sistema: 'gestion_pro', en_seco: true, archivos: ids }),
            202,
        )
        assert.equal(await procesarCorrida(enSeco.body().id), 'terminada')
        const v = await cuerpoDe(ver(client, enSeco.body().id), 200)
        const ambiguo = v.resultado.problemas_formato.find((p: any) => p.codigo === 'monto_ambiguo')
        assert.deepEqual(ambiguo, {
            archivo: 'facturas.csv',
            entidad: 'facturas',
            linea: 3,
            id_origen: '5002',
            columna: 'total',
            valor: '1,50',
            motivo: ambiguo.motivo,
            codigo: 'monto_ambiguo',
            omitida: true,
        })
        assert.include(ambiguo.motivo, 'ambiguo')
        const fac = v.resultado.por_archivo.find((a: any) => a.archivo === 'facturas.csv')
        assert.containSubset(fac, {
            entidad: 'facturas',
            nombre: 'facturas.csv',
            leidas: 2,
            con_problemas: 1,
        })
        assert.isAtLeast(fac.omitidas, 1)
        // la factura ambigua nunca llega al núcleo (no entra con otro monto ni como 0)
        assert.equal(v.resultado.resumen.facturas.origen, 1)

        // con coma decimal solo en facturas.csv entra (1.50)
        const conComa = await estado(
            correr(client, {
                origen: 'csv',
                sistema: 'gestion_pro',
                en_seco: true,
                archivos: ids,
                decimal: { general: 'punto', archivos: { 'facturas.csv': 'coma', 'planes.csv': 'punto' } },
            }),
            202,
        )
        assert.equal(await procesarCorrida(conComa.body().id), 'terminada')
        const v2 = await cuerpoDe(ver(client, conComa.body().id), 200)
        assert.deepEqual(v2.decimal, { general: 'punto', archivos: { 'facturas.csv': 'coma' } })
        assert.isUndefined(v2.resultado.problemas_formato.find((p: any) => p.codigo === 'monto_ambiguo'))
        assert.equal(v2.resultado.por_archivo.find((a: any) => a.archivo === 'facturas.csv').con_problemas, 0)
    })

    test('en seco y real con el mismo núcleo; repetir con el mismo sistema no duplica; sistemas usados', async ({
        client,
        assert,
    }) => {
        const ids = await subirEjemplo(client)
        const cuerpo = {
            origen: 'csv',
            sistema: 'gestion_pro',
            sistema_nombre: '  Gestión Pro ',
            archivos: ids,
        }
        const serviciosAntes = (await db.from('core.servicios').count('* as n').first()) as { n: string }
        const enSeco = await estado(correr(client, { ...cuerpo, en_seco: true }), 202)
        assert.equal(await procesarCorrida(enSeco.body().id), 'terminada')
        const serviciosDespues = (await db.from('core.servicios').count('* as n').first()) as { n: string }
        assert.equal(serviciosDespues.n, serviciosAntes.n)

        const v = await cuerpoDe(ver(client, enSeco.body().id), 200)
        assert.containSubset(v, {
            origen: 'csv',
            sistema: 'gestion_pro',
            sistema_nombre: 'Gestión Pro',
            volcado: null,
            decimal: { general: 'punto', archivos: {} },
        })
        assert.equal(v.archivos.routers.nombre, 'routers.xlsx')
        assert.equal(v.archivos.routers.formato, 'xlsx')
        assert.notProperty(v.archivos, 'pagos')
        assert.equal(v.reporte.modo, 'en_seco')
        assert.match(v.reporte.request_id, /^importacion-gestion_pro-/)
        const routers = v.resultado.por_archivo.find((a: any) => a.archivo === 'routers.csv')
        assert.containSubset(routers, { entidad: 'routers', nombre: 'routers.xlsx', leidas: 2, entran: 2 })
        const clientes = v.resultado.por_archivo.find((a: any) => a.archivo === 'clientes.csv')
        assert.containSubset(clientes, { leidas: 6, con_problemas: 1, con_avisos: 1 })
        assert.equal(v.resultado.problemas_formato_cuantos, v.resultado.problemas_formato.length)
        assert.isAbove(v.resultado.problemas_formato_cuantos, 0)
        const enLista = await cuerpoDe(
            client
                .get('/api/v1/importacion/corridas')
                .qs({ sistema: 'gestion_pro' })
                .bearerToken(admin)
                .header('X-Empresa-Id', '1'),
            200,
        )
        assert.deepEqual(
            enLista.data.map((x: any) => x.id),
            [enSeco.body().id],
        )

        // real dos veces con el mismo sistema, en una transacción que se revierte
        const trx = await db.transaction()
        try {
            const real = await estado(correr(client, { ...cuerpo, en_seco: false }), 202)
            assert.equal(await procesarCorrida(real.body().id, { trx }), 'terminada')
            const r1 = await cuerpoDe(ver(client, real.body().id), 200)
            assert.equal(r1.reporte.modo, 'real')
            assert.isAbove(r1.reporte.resumen.servicios.creados, 0)
            assert.isAbove(r1.reporte.resumen.clientes.creados, 0)
            const creados = r1.reporte.resumen.servicios.creados
            const enArchivo = (await trx
                .from('importacion.filas_origen')
                .where('origen', 'gestion_pro')
                .where('tabla', 'routers.csv')
                .count('* as n')
                .first()) as { n: string }
            assert.equal(Number(enArchivo.n), 2)

            const otra = await estado(correr(client, { ...cuerpo, en_seco: false }), 202)
            assert.equal(await procesarCorrida(otra.body().id, { trx }), 'terminada')
            const r2 = await cuerpoDe(ver(client, otra.body().id), 200)
            assert.equal(r2.reporte.resumen.servicios.creados, 0)
            assert.equal(r2.reporte.resumen.clientes.creados, 0)
            assert.equal(r2.reporte.resumen.servicios.existentes, creados)

            const sistemas = await cuerpoDe(
                client.get('/api/v1/importacion/sistemas').bearerToken(admin).header('X-Empresa-Id', '1'),
                200,
            )
            assert.isNull(sistemas.nextCursor)
            const gp = sistemas.data.find((s: any) => s.sistema === 'gestion_pro')
            assert.containSubset(gp, {
                sistema: 'gestion_pro',
                nombre: 'Gestión Pro',
                importado: true,
                ultima_importacion: { corrida_id: otra.body().id, origen: 'csv' },
                ultima_vista_previa: { corrida_id: enSeco.body().id, origen: 'csv' },
            })
            await estado(
                client.get('/api/v1/importacion/sistemas').bearerToken(soporte).header('X-Empresa-Id', '1'),
                403,
            )
        } finally {
            await trx.rollback()
        }
    })

    test('tope de 50 MB por archivo: 413 y no queda nada', async ({ client, assert }) => {
        const antes = (await db.from('importacion.archivos').count('* as n').first()) as { n: string }
        const grande = Buffer.alloc(TAMANO_MAXIMO_ARCHIVO_ENTIDAD + 1, 'a')
        const r = await estado(subir(client, grande, 'facturas', 'facturas.csv'), 413)
        assert.equal(r.body().type, 'urn:argosisp:problema:archivo_muy_grande')
        const despues = (await db.from('importacion.archivos').count('* as n').first()) as { n: string }
        assert.equal(despues.n, antes.n)
    })

    test('plantillas: un .zip con un CSV por entidad y el LEEME', async ({ client, assert }) => {
        await estado(
            client.get('/api/v1/importacion/plantillas').bearerToken(soporte).header('X-Empresa-Id', '1'),
            403,
        )
        const peticion = client
            .get('/api/v1/importacion/plantillas')
            .bearerToken(admin)
            .header('X-Empresa-Id', '1')
        // el .zip en bytes (sin pasar por texto)
        peticion.request.responseType('blob')
        const r = await estado(peticion, 200)
        assert.include(r.header('content-type'), 'application/zip')
        assert.include(r.header('content-disposition'), 'plantillas-importacion.zip')
        assert.isTrue(Buffer.isBuffer(r.body()))
        const zip = XLSX.CFB.read(r.body() as Buffer, { type: 'buffer' })
        const archivo = (nombre: string) => {
            const e = XLSX.CFB.find(zip, nombre)
            assert.isOk(e, nombre)
            return Buffer.from(e!.content as Uint8Array).toString('utf8')
        }
        for (const entidad of ENTIDADES) {
            const filas = leerCsv(archivo(ARCHIVOS[entidad]))
            assert.lengthOf(filas, 1, entidad)
            assert.deepEqual(
                Object.keys(filas[0]!.valores),
                COLUMNAS[entidad].map((c) => c.nombre),
            )
        }
        const leeme = archivo('LEEME.md')
        assert.include(leeme, '## promesas.csv (opcional)')
        assert.include(leeme, 'En el panel')
    })
})
