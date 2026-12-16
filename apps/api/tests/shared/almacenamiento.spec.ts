import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import {
    almacenamiento,
    AlmacenamientoLocal,
    ArchivoExistente,
    ArchivoNoEncontrado,
    ClaveInvalida,
    fijarAlmacenamiento,
    type ControladorAlmacenamiento,
} from '#shared/almacenamiento/index'
import { migrarArchivos } from '#shared/almacenamiento/migrar'
import { NoEncontrado } from '#shared/errores'
import {
    borrarArchivoComprobante,
    guardarArchivoComprobante,
    leerArchivoComprobante,
    nuevaRutaComprobante,
} from '#billing/comprobantes_archivos'
import { directorioLogos, guardarArchivoLogo, leerArchivoLogo, nuevaRutaLogo } from '#core/logos'
import { guardarImagenAnuncio, leerImagenAnuncio, nuevaRutaImagen } from '#portal/anuncios_imagenes'
import { guardarArchivoInventario, leerArchivoInventario } from '#inventario/archivos'
import { procesarExportacion } from '#importacion/exportacion/procesar'
import { leerExportacion } from '#importacion/exportacion/registro'
import { procesarCorrida } from '#importacion/cola_corridas'
import { TABLA_CORRIDAS } from '#importacion/corridas'
import { categoriasObjetos } from '#monitoreo/almacenamiento'
import { archivoSintetico } from '#tests/importacion/ayudas_importacion'
import { estado, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { S3Falso, s3DePruebas } from '#tests/shared/s3_falso'

/**
 * Almacenamiento compartido (CLAUDE.md §14, `contratos/almacenamiento.md`): el mismo contrato con el
 * controlador `local` (carpeta) y el `s3` (servidor S3 falso en memoria, o un MinIO con
 * `S3_PRUEBAS_ENDPOINT`), la migración idempotente de local a S3 y los módulos que escriben
 * archivos (comprobantes, logos, anuncios, inventario, importación y exportación) contra S3.
 */

const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64, 7),
])
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')

async function* trozos(partes: Buffer[]) {
    for (const p of partes) yield p
}

async function leerTodo(flujo: Readable): Promise<Buffer> {
    const t: Buffer[] = []
    for await (const x of flujo) t.push(x as Buffer)
    return Buffer.concat(t)
}

async function listar(c: ControladorAlmacenamiento, prefijo = '') {
    const claves: string[] = []
    for await (const a of c.listar(prefijo)) claves.push(a.clave)
    return claves.sort()
}

const s3 = new S3Falso()
let n = 0
const controladores: Record<string, () => Promise<ControladorAlmacenamiento>> = {
    local: async () => new AlmacenamientoLocal(await mkdtemp(join(tmpdir(), 'argos-almacen-'))),
    s3: async () => s3DePruebas(s3, `contrato-${Date.now()}-${++n}`),
}

test.group('almacenamiento · contrato de los controladores', (group) => {
    group.setup(async () => {
        await s3.iniciar()
        return () => s3.detener()
    })

    for (const [nombre, crear] of Object.entries(controladores)) {
        test(`${nombre}: guardar, leer, rango, info, listar y borrar`, async ({ assert }) => {
            const c = await crear()
            assert.equal(c.nombre, nombre)
            assert.equal(await c.guardar('2026/12/a.png', PNG, { tipo: 'image/png' }), PNG.length)
            assert.deepEqual(await c.leer('2026/12/a.png'), PNG)

            // nunca reemplaza sin pedirlo (las rutas son únicas)
            await assert.rejects(() => c.guardar('2026/12/a.png', Buffer.from('otro')), ArchivoExistente)
            await c.guardar('2026/12/a.png', Buffer.from('nuevo'), { sobrescribir: true })
            assert.equal(String(await c.leer('2026/12/a.png')), 'nuevo')

            // flujo
            const partes = [Buffer.from('hola '), Buffer.from('mundo '), Buffer.alloc(1000, 0x61)]
            const total = Buffer.concat(partes)
            assert.equal(
                await c.guardar('logos/empresas/1/b.svg', Readable.from(trozos(partes))),
                total.length,
            )
            const completo = await c.leerFlujo('logos/empresas/1/b.svg')
            assert.equal(completo.tamano, total.length)
            assert.deepEqual(await leerTodo(completo.flujo), total)
            const rango = await c.leerFlujo('logos/empresas/1/b.svg', { inicio: 5, fin: 9 })
            assert.equal(rango.tamano, total.length)
            assert.equal(String(await leerTodo(rango.flujo)), 'mundo')

            const info = await c.info('logos/empresas/1/b.svg')
            assert.equal(info?.tamano, total.length)
            assert.instanceOf(info?.modificado, Date)
            assert.isNull(await c.info('logos/no-esta.png'))

            assert.deepEqual(await listar(c), ['2026/12/a.png', 'logos/empresas/1/b.svg'])
            assert.deepEqual(await listar(c, 'logos'), ['logos/empresas/1/b.svg'])

            const local = await c.aRutaLocal('logos/empresas/1/b.svg')
            assert.deepEqual(await readFile(local.ruta), total)
            await local.liberar()

            await c.borrar('logos/empresas/1/b.svg')
            await c.borrar('logos/empresas/1/b.svg') // ya no está: no falla
            await assert.rejects(() => c.leer('logos/empresas/1/b.svg'), ArchivoNoEncontrado)
            await assert.rejects(() => c.leerFlujo('logos/empresas/1/b.svg'), ArchivoNoEncontrado)
            await c.probar()
            assert.deepEqual(await listar(c), ['2026/12/a.png'])
        })

        test(`${nombre}: claves que salen de la carpeta y flujos que fallan no dejan nada`, async ({
            assert,
        }) => {
            const c = await crear()
            for (const mala of ['', '/etc/passwd', '../x', 'a/../../x', 'a//b', 'a\\b', './a']) {
                await assert.rejects(() => c.guardar(mala, PNG), ClaveInvalida)
                await assert.rejects(() => c.leer(mala), ClaveInvalida)
            }
            async function* roto() {
                yield Buffer.from('parte')
                throw new Error('se cayó el cliente')
            }
            await assert.rejects(() => c.guardar('importacion/1/roto.sql', Readable.from(roto())), /se cayó/)
            assert.isNull(await c.info('importacion/1/roto.sql'))
            assert.deepEqual(await listar(c), [])
        })
    }

    test('s3: una subida en flujo de más de una parte llega completa (multiparte)', async ({ assert }) => {
        const c = s3.controlador('pruebas', 'multiparte')
        const parte = Buffer.alloc(1024 * 1024, 0x62)
        const partes = Array.from({ length: 12 }, (_, i) => Buffer.concat([parte, Buffer.from([i])]))
        const total = Buffer.concat(partes)
        assert.equal(
            await c.guardar('exportaciones/1/grande.zip', Readable.from(trozos(partes))),
            total.length,
        )
        assert.equal(sha(await c.leer('exportaciones/1/grande.zip')), sha(total))
        assert.isTrue(s3.registro.some((r) => r.startsWith('POST multiparte/exportaciones/1/grande.zip')))
    })

    test('s3: preparar crea el bucket que falta solo si se permite', async ({ assert }) => {
        const c = s3.controlador('nuevo-bucket', null)
        s3.sinBucket.add('nuevo-bucket')
        await assert.rejects(() => c.asegurarBucket(false))
        assert.equal(await c.asegurarBucket(true), 'creado')
        assert.equal(await c.asegurarBucket(false), 'existe')
    })

    test('s3: el listado pagina y respeta el prefijo', async ({ assert }) => {
        const c = s3.controlador('pruebas', `pagina-${Date.now()}`)
        s3.maxClaves = 3
        try {
            for (let i = 0; i < 8; i++) await c.guardar(`anuncios/empresas/1/${i}.png`, PNG)
            await c.guardar('otra/x.png', PNG)
            assert.lengthOf(await listar(c, 'anuncios'), 8)
            assert.lengthOf(await listar(c), 9)
        } finally {
            s3.maxClaves = 1000
        }
    })
})

test.group('almacenamiento · migración de local a S3', (group) => {
    group.setup(async () => {
        await s3.iniciar()
        return () => s3.detener()
    })

    test('copia todo, es idempotente, no pisa archivos distintos y avisa', async ({ assert }) => {
        const dir = await mkdtemp(join(tmpdir(), 'argos-migrar-'))
        const local = new AlmacenamientoLocal(dir)
        const claves = [
            '2026/11/a.jpg',
            'logos/empresas/1/l.png',
            'exportaciones/1/e.zip',
            'sorteos/1/2/s.pdf',
        ]
        for (const [i, k] of claves.entries()) await local.guardar(k, Buffer.alloc(100 + i, i))
        // restos que no se copian: un `.parcial` de una exportación vieja y una marca de salud
        await writeFile(join(dir, 'exportaciones/1/vieja.zip.parcial'), 'x')
        await local.guardar('.salud/x', Buffer.from('ok'))

        const destino = s3DePruebas(s3, `migrar-${Date.now()}`)
        const simulacro = await migrarArchivos(local, destino, { simulacro: true })
        assert.equal(simulacro.copiados, 4)
        assert.deepEqual(await listar(destino), [])

        const primera = await migrarArchivos(local, destino)
        assert.include(primera, { revisados: 5, copiados: 4, omitidos: 1 })
        assert.deepEqual(primera.fallidos, [])
        assert.deepEqual(await listar(destino), [...claves].sort())
        for (const k of claves) assert.deepEqual(await destino.leer(k), await local.leer(k))

        // otra vez (con lo subido en medio): solo copia lo nuevo
        await local.guardar('2026/12/nuevo.png', PNG)
        const segunda = await migrarArchivos(local, destino, { verificar: true })
        assert.include(segunda, { copiados: 1, omitidos: 5 })
        assert.deepEqual(segunda.distintos, [])

        // un archivo distinto en el destino no se pisa
        await destino.guardar('2026/11/a.jpg', Buffer.from('otra cosa'), { sobrescribir: true })
        const tercera = await migrarArchivos(local, destino)
        assert.deepEqual(tercera.distintos, ['2026/11/a.jpg'])
        assert.equal(String(await destino.leer('2026/11/a.jpg')), 'otra cosa')

        // y de vuelta a local (revertir el cambio de controlador)
        const vuelta = new AlmacenamientoLocal(await mkdtemp(join(tmpdir(), 'argos-vuelta-')))
        const r = await migrarArchivos(destino, vuelta)
        assert.equal(r.copiados, 5)
        await rm(dir, { recursive: true, force: true })
    })
})

test.group('almacenamiento · los módulos con S3', (group) => {
    let destino: ControladorAlmacenamiento
    group.setup(async () => {
        await s3.iniciar()
        process.env.IMPORTACION_SIN_COLA = 'true'
        return async () => {
            delete process.env.IMPORTACION_SIN_COLA
            fijarAlmacenamiento()
            await s3.detener()
        }
    })
    group.each.setup(() => {
        destino = s3DePruebas(s3, `modulos-${Date.now()}`)
        fijarAlmacenamiento(destino)
        return () => fijarAlmacenamiento()
    })

    test('sin configurar nada el controlador es el local de COMPROBANTES_DIR', async ({ assert }) => {
        fijarAlmacenamiento()
        assert.equal(almacenamiento().nombre, 'local')
    })

    test('comprobantes, logos, anuncios e inventario van al bucket con sus mismas rutas', async ({
        assert,
    }) => {
        const ruta = nuevaRutaComprobante('image/png')
        await guardarArchivoComprobante(ruta, PNG)
        assert.deepEqual(await destino.leer(ruta), PNG)
        assert.deepEqual(await leerArchivoComprobante(ruta), PNG)
        await borrarArchivoComprobante(ruta)
        await assert.rejects(() => leerArchivoComprobante(ruta), NoEncontrado)
        await assert.rejects(() => leerArchivoComprobante('../../etc/passwd'), NoEncontrado)

        const logo = nuevaRutaLogo(1, 'image/png')
        await guardarArchivoLogo(logo, PNG)
        assert.deepEqual(await destino.leer(`logos/${logo}`), PNG)
        assert.deepEqual(await leerArchivoLogo(logo), PNG)

        const imagen = nuevaRutaImagen(1, 'image/png')
        await guardarImagenAnuncio(imagen, PNG)
        assert.deepEqual(await leerImagenAnuncio(imagen), PNG)
        assert.isNotNull(await destino.info(`anuncios/${imagen}`))

        const inv = await guardarArchivoInventario('firmas', 'image/png', PNG)
        assert.deepEqual(await leerArchivoInventario(inv, sha(PNG)), PNG)
        await assert.rejects(() => leerArchivoInventario(inv, sha(Buffer.from('x'))), NoEncontrado)

        // nada quedó en el disco local
        assert.isFalse(existsSync(join(directorioLogos(), logo)))

        const categorias = await categoriasObjetos(destino, Date.now() + 10_000)
        const de = (id: string) => categorias.find((c) => c.id === id)!
        assert.include(de('logos'), { estado: 'completo', archivos: 1, bytes: PNG.length })
        assert.include(de('anuncios'), { archivos: 1 })
        assert.include(de('inventario'), { archivos: 1 })
        assert.include(de('comprobantes'), { archivos: 0 })
    })

    test('importación: el volcado se sube al bucket en flujo y la corrida lo lee de ahí', async ({
        client,
        assert,
    }) => {
        await db.from(TABLA_CORRIDAS).delete()
        const { token } = await usuarioConRoles(['admin'])
        const volcado = await archivoSintetico('smartisp')
        const r = await estado(
            client
                .post('/api/v1/importacion/archivos')
                .qs({ tipo: 'volcado' })
                .bearerToken(token)
                .header('X-Empresa-Id', '1')
                .file('archivo', volcado, { filename: 'origen.sql' }),
            201,
        )
        const fila = await db.from('importacion.archivos').where('id', r.body().id).firstOrFail()
        assert.deepEqual(await destino.leer(`importacion/${fila.ruta}`), await readFile(volcado))

        const pedida = await estado(
            client
                .post('/api/v1/importacion/corridas')
                .bearerToken(token)
                .header('X-Empresa-Id', '1')
                .json({ origen: 'smartisp', en_seco: true, volcado_id: fila.id }),
            202,
        )
        assert.equal(await procesarCorrida(pedida.body().id), 'terminada')

        // si el archivo ya no está en el bucket, la corrida falla con archivo_no_disponible
        await destino.borrar(`importacion/${fila.ruta}`)
        const otra = await estado(
            client
                .post('/api/v1/importacion/corridas')
                .bearerToken(token)
                .header('X-Empresa-Id', '1')
                .json({ origen: 'smartisp', en_seco: true, volcado_id: fila.id }),
            202,
        )
        assert.equal(await procesarCorrida(otra.body().id), 'fallida')
        const c = await db.from(TABLA_CORRIDAS).where('id', otra.body().id).firstOrFail()
        assert.equal(c.error_codigo, 'archivo_no_disponible')
    })

    test('exportación: el .zip se genera en flujo al bucket y se descarga igual', async ({
        client,
        assert,
    }) => {
        await soloEmpresaPrincipal()
        const { token } = await usuarioConRoles(['admin'])
        const pedida = await estado(
            client.post('/api/v1/exportaciones').bearerToken(token).header('X-Empresa-Id', '1').json({}),
            202,
        )
        const id = pedida.body().id as number
        assert.equal(await procesarExportacion(id), 'lista')
        const fila = (await leerExportacion(id))!
        const objeto = await destino.leer(`exportaciones/${fila.ruta}`)
        assert.equal(objeto.length, Number(fila.tamano_bytes))
        assert.equal(sha(objeto), fila.sha256)

        const peticion = client
            .get(`/api/v1/exportaciones/${id}/descarga`)
            .bearerToken(token)
            .header('X-Empresa-Id', '1')
        peticion.request.responseType('blob')
        const descarga = await estado(peticion, 200)
        assert.equal(descarga.header('x-sha256'), fila.sha256)
        assert.equal(sha(descarga.body() as Buffer), fila.sha256)
    })
})
