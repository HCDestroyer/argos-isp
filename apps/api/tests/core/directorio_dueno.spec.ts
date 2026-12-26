import { test } from '@japa/runner'
import { mkdtemp, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { crearClienteFila, crearEmpresaFila, crearZonaFila } from '#tests/core/fabricas'
import {
    BASE_API,
    adminDirectorio,
    clienteConServicio,
    encenderDirectorio,
    limpiarDirectorio,
    columna,
    statusDe,
} from '#tests/core/ayudas_directorio'
import { cabecerasDirectorio, peticionHttp } from '#core/directorio/cliente_http'
import { uidInstalacion } from '#core/directorio/ajustes'
import CambiarServidorUid from '#core/directorio/actions/cambiar_servidor_uid'
import { uuidV7 } from '#shared/uuid_v7'
import { firmar, firmarV2 } from '#integraciones/horus/firma'

/**
 * Directorio de clientes, lado del servidor dueño (contrato Iris 0.20.0 §16.9; pruebas 5, 6 «segundo
 * candado», 8, 9, 10, 12 y 16 de §16.10) contra la API real de este Argos.
 */

async function codigoReal(client: any, token: string, datos: Record<string, unknown> = {}) {
    const r = await estado(
        client
            .post('/api/v1/directorio/exposicion/codigos')
            .bearerToken(token)
            .json({ empresas: [1], nivel_maximo: 'servicios', ...datos }),
        201,
    )
    return String(r.body().enlace).split('#')[1]!
}

async function canjear(client: any, codigo: string) {
    return client.post('/api/v1/directorio/conexion/canjear').json({
        codigo,
        directorio: {
            nombre: 'Central',
            url_base: 'https://central.example',
            version_argos: '1.50.0',
            contrato_directorio: '1.0.0',
        },
    })
}

async function credencialReal(client: any, datos: Record<string, unknown> = {}) {
    const admin = await adminDirectorio()
    const codigo = await codigoReal(client, admin.token, datos)
    const r = await estado(canjear(client, codigo), 201)
    return {
        ...(r.body() as {
            credencial: string
            secreto_firma: string
            conexion_id: number
            servidor: { servidor_uid: string }
        }),
        admin,
    }
}

const actor = { usuario_id: 9, nombre: 'Ana Operadora', via: { sistema: 'iris', actor: 'usuario:ana' } }

function llamar(
    ruta: string,
    cred: { credencial: string; secreto_firma: string },
    cuerpo?: unknown,
    ajustar?: (c: Record<string, string>, texto: string) => string | void,
) {
    const texto = cuerpo === undefined ? '' : JSON.stringify(cuerpo)
    const cabeceras = cabecerasDirectorio(cred.credencial, cred.secreto_firma, texto)
    const final = ajustar?.(cabeceras, texto) ?? texto
    return peticionHttp({
        url: `${BASE_API}/api/v1/directorio${ruta}`,
        metodo: cuerpo === undefined ? 'GET' : 'POST',
        cabeceras,
        cuerpo: cuerpo === undefined ? undefined : final,
        totalMs: 10_000,
    })
}

async function leerMarca(ruta: string): Promise<string> {
    const texto = await readFile(ruta, 'utf8')
    return texto.trim()
}

function tipo(r: { cuerpo: unknown }): string {
    return String((r.cuerpo as { type?: string })?.type ?? '').replace('urn:argosisp:problema:', '')
}

test.group('Directorio · servidor dueño (§16.9)', (group) => {
    group.each.setup(async () => {
        await limpiarDirectorio()
        await encenderDirectorio()
        delete process.env.ARGOSISP_MARCA_INSTALACION
    })
    group.teardown(async () => {
        await limpiarDirectorio()
        await soloEmpresaPrincipal()
        delete process.env.ARGOSISP_MARCA_INSTALACION
    })

    test('canje: usuario técnico con solo directorio.responder, por empresas; el código es de un solo uso', async ({
        client,
        assert,
    }) => {
        const admin = await adminDirectorio()
        const codigo = await codigoReal(client, admin.token, { limite_por_minuto: 50 })
        const r = await estado(canjear(client, codigo), 201)
        const c = r.body()
        assert.match(c.credencial, /^atk_/)
        assert.isAtLeast(c.secreto_firma.length, 16)
        assert.equal(c.servidor.servidor_uid, await uidInstalacion())
        assert.equal(r.header('x-directorio-servidor-uid'), await uidInstalacion())
        assert.deepEqual(
            c.empresas.map((e: { id: number }) => e.id),
            [1],
        )
        assert.include(c, { nivel_maximo: 'servicios', limite_por_minuto: 50 })
        const cred = await db.from('core.directorio_credenciales').where('id', c.conexion_id).firstOrFail()
        const usuario = await db.from('core.usuarios').where('id', cred.usuario_id).firstOrFail()
        assert.match(usuario.nombre, /^Directorio · Central/)
        assert.isFalse(usuario.alcance_global)
        const empresas = await db
            .from('core.usuarios_empresas')
            .where('usuario_id', cred.usuario_id)
            .select('empresa_id')
        assert.deepEqual(
            empresas.map((e) => Number(e.empresa_id)),
            [1],
        )
        const token = await db.from('core.tokens_api').where('id', cred.token_api_id).firstOrFail()
        assert.deepEqual(token.alcances.permisos, ['directorio.responder'])
        // nunca en la auditoría
        const filas = await db
            .from('audit.acciones')
            .where('accion', 'directorio.canjear_conexion')
            .orderBy('id', 'desc')
            .limit(1)
        const texto = JSON.stringify(filas)
        assert.notInclude(texto, c.credencial)
        assert.notInclude(texto, c.secreto_firma)
        assert.notInclude(texto, codigo)
        // un solo uso
        const otra = await estado(canjear(client, codigo), 410)
        assert.equal(otra.body().type, 'urn:argosisp:problema:codigo_no_valido')
    })

    test('firma: válida responde con el uid; cada alteración responde 401 y nunca datos', async ({
        client,
        assert,
    }) => {
        const cred = await credencialReal(client)
        const ok = await llamar('/servidor/version', cred)
        assert.equal(ok.status, 200)
        assert.equal(ok.cabeceras['x-directorio-servidor-uid'], await uidInstalacion())
        assert.include(ok.cuerpo as object, {
            servidor_uid: await uidInstalacion(),
            contrato_directorio: '1.1.0',
            expone: true,
        })

        await clienteConServicio({ nombre: 'Firmado Pérez' })
        const cuerpo = { q: 'Firmado', limite: 5, actor }
        // firma de otro secreto
        const mala = await llamar('/servidor/buscar', cred, cuerpo, (c, texto) => {
            c['x-directorio-firma'] = firmarV2(
                'otro-secreto-cualquiera',
                c['x-directorio-id']!,
                c['x-directorio-timestamp']!,
                texto,
            )
        })
        assert.equal(mala.status, 401)
        assert.equal(tipo(mala), 'firma_invalida')
        assert.notProperty(mala.cuerpo as object, 'data')
        // hora fuera de la ventana de ±5 min
        const vieja = await llamar('/servidor/buscar', cred, cuerpo, (c, texto) => {
            const ts = String(Math.floor(Date.now() / 1000) - 600)
            c['x-directorio-timestamp'] = ts
            c['x-directorio-firma'] = firmarV2(cred.secreto_firma, c['x-directorio-id']!, ts, texto)
        })
        assert.equal(vieja.status, 401)
        // actor alterado después de firmar
        const alterada = await llamar('/servidor/buscar', cred, cuerpo, (_c, texto) =>
            texto.replace('"usuario:ana"', '"usuario:otro"'),
        )
        assert.equal(alterada.status, 401)
        // solo una firma v1 válida (no cubre el id): no vale entre servidores
        const v1 = await llamar('/servidor/buscar', cred, cuerpo, (c, texto) => {
            c['x-directorio-firma'] = firmar(cred.secreto_firma, c['x-directorio-timestamp']!, texto)
        })
        assert.equal(v1.status, 401)
        // id repetido en 10 min
        const id = uuidV7()
        const primera = await llamar('/servidor/buscar', cred, cuerpo, (c, texto) => {
            c['x-directorio-id'] = id
            c['x-directorio-firma'] = firmarV2(cred.secreto_firma, id, c['x-directorio-timestamp']!, texto)
        })
        assert.equal(primera.status, 200)
        const repetida = await llamar('/servidor/buscar', cred, cuerpo, (c, texto) => {
            c['x-directorio-id'] = id
            c['x-directorio-firma'] = firmarV2(cred.secreto_firma, id, c['x-directorio-timestamp']!, texto)
        })
        assert.equal(repetida.status, 401)
        assert.equal(tipo(repetida), 'firma_repetida')
        assert.notProperty(repetida.cuerpo as object, 'data')
        // sin actor: 422
        const sinActor = await llamar('/servidor/buscar', cred, { q: 'Firmado', limite: 5 })
        assert.equal(sinActor.status, 422)
        // otra versión mayor del contrato
        const v2 = await llamar('/servidor/version', cred, undefined, (c) => {
            c['x-directorio-contrato'] = '2.0.0'
        })
        assert.equal(v2.status, 422)
        assert.equal(tipo(v2), 'contrato_incompatible')
    })

    test('recorte y segundo candado: empresa o nivel de más → 403 sin datos; NIT nunca coincide ni sale', async ({
        client,
        assert,
    }) => {
        const otra = await crearEmpresaFila()
        const cred = await credencialReal(client, { empresas: [1], nivel_maximo: 'basica' })
        const zona = await crearZonaFila()
        await db.from('core.zonas').where('id', zona).update({ municipio: 'Escuintla' })
        const nit = `${Date.now()}`.slice(-9) + '7'
        const nombre = unico('Recorte')
        const enUno = await clienteConServicio(
            { nombre, nit_cui: nit, zona_id: zona, movil: '+502 5512-3344', direccion: 'Calle 1' },
            1,
        )
        await clienteConServicio({ nombre }, otra)

        const r = await llamar('/servidor/buscar', cred, { q: nombre, limite: 20, actor })
        assert.equal(r.status, 200)
        const data = (r.cuerpo as { data: any[] }).data
        assert.deepEqual(
            data.map((f) => [f.cliente_id, f.empresa.id]),
            [[enUno, 1]],
        )
        const fila = data[0]
        assert.deepEqual(fila.zona, {
            id: zona,
            nombre: await columna(db.from('core.zonas').where('id', zona).first(), 'nombre'),
        })
        assert.include(fila, {
            municipio: 'Escuintla',
            telefono_final: '3344',
            coincidencia: 'nombre',
            huellas: null,
        })
        for (const prohibido of ['nit_cui', 'direccion', 'referencia', 'coordenadas', 'saldo', 'user_ppp']) {
            assert.notProperty(fila, prohibido)
        }
        assert.notInclude(JSON.stringify(r.cuerpo), nit)

        // segundo candado: el directorio pide una empresa o un nivel de más
        const empresa = await llamar('/servidor/buscar', cred, {
            q: nombre,
            empresas: [1, otra],
            limite: 20,
            actor,
        })
        assert.equal(empresa.status, 403)
        assert.equal(tipo(empresa), 'empresa_no_permitida')
        assert.notProperty(empresa.cuerpo as object, 'data')
        const nivel = await llamar('/servidor/clientes/leer', cred, {
            empresa_id: 1,
            cliente_id: enUno,
            nivel: 'servicios',
            actor,
        })
        assert.equal(nivel.status, 403)
        assert.equal(tipo(nivel), 'nivel_no_permitido')
        assert.notProperty(nivel.cuerpo as object, 'cliente')
        const fuera = await llamar('/servidor/clientes/leer', cred, {
            empresa_id: otra,
            cliente_id: enUno,
            nivel: 'basica',
            actor,
        })
        assert.equal(fuera.status, 403)
        assert.equal(tipo(fuera), 'empresa_no_permitida')

        // basica: con dirección, sin servicios ni documento
        const basica = await llamar('/servidor/clientes/leer', cred, {
            empresa_id: 1,
            cliente_id: enUno,
            nivel: 'basica',
            actor,
        })
        assert.equal(basica.status, 200)
        const ficha = basica.cuerpo as any
        assert.include(ficha.cliente, {
            id: enUno,
            direccion: 'Calle 1',
            movil: '+502 5512-3344',
            municipio: 'Escuintla',
        })
        assert.notProperty(ficha, 'servicios')
        assert.notProperty(ficha.cliente, 'nit_cui')
        assert.notInclude(JSON.stringify(ficha), nit)

        // q = NIT exacto: no lo encuentra por documento
        const porNit = await llamar('/servidor/buscar', cred, { q: nit, limite: 20, actor })
        assert.equal(porNit.status, 200)
        assert.lengthOf((porNit.cuerpo as { data: unknown[] }).data, 0)

        // auditoría del dueño: actor declarado, empresas y resultados; nunca el texto buscado
        const filas = await db
            .from('audit.acciones')
            .where('accion', 'directorio.responder_busqueda')
            .where('resultado', 'ok')
            .orderBy('id', 'desc')
            .limit(3)
        const ultima = filas.find((f) => f.entrada.resultados === 1)!
        assert.equal(ultima.canal, 'directorio')
        assert.equal(
            Number(ultima.actor_id),
            await columna(
                db.from('core.directorio_credenciales').where('id', cred.conexion_id).first(),
                'usuario_id',
            ),
        )
        assert.deepEqual(ultima.entrada.actor, { servidor: 'Central', ...actor })
        assert.deepEqual(ultima.entrada.empresas, [1])
        assert.notInclude(JSON.stringify(filas), nombre)
        assert.notInclude(JSON.stringify(filas), nit)
        // error de §16.7 también deja fila
        const errores = await db
            .from('audit.acciones')
            .where('accion', 'directorio.responder_lectura')
            .where('resultado', 'error')
            .count('* as n')
        assert.isAbove(Number(errores[0]!.n), 0)
    })

    test('0.20.1 · leer: cliente_no_encontrado solo si no existe; cliente_fuera_de_empresa si ya no está en esa empresa', async ({
        client,
        assert,
    }) => {
        const otra = await crearEmpresaFila()
        const cred = await credencialReal(client, { empresas: [1], nivel_maximo: 'servicios' })
        const nombre = unico('Movido')
        const movido = await clienteConServicio({ nombre, direccion: 'Calle 9' }, otra)
        const fuera = await llamar('/servidor/clientes/leer', cred, {
            empresa_id: 1,
            cliente_id: movido,
            nivel: 'servicios',
            actor,
        })
        assert.equal(fuera.status, 404)
        assert.equal(tipo(fuera), 'cliente_fuera_de_empresa')
        // nunca a qué empresa pasó ni datos del cliente
        for (const campo of ['cliente', 'empresa', 'servicios', 'extensions']) {
            assert.notProperty(fuera.cuerpo as object, campo)
        }
        assert.notInclude(JSON.stringify(fuera.cuerpo), nombre)
        assert.notInclude(JSON.stringify(fuera.cuerpo), 'Calle 9')
        const noExiste = await llamar('/servidor/clientes/leer', cred, {
            empresa_id: 1,
            cliente_id: 987654321,
            nivel: 'basica',
            actor,
        })
        assert.equal(noExiste.status, 404)
        assert.equal(tipo(noExiste), 'cliente_no_encontrado')
        // un cliente sin servicios sigue presente en la empresa
        const sinServicios = await crearClienteFila({ nombre: unico('Sin servicios') })
        const presente = await llamar('/servidor/clientes/leer', cred, {
            empresa_id: 1,
            cliente_id: sinServicios,
            nivel: 'basica',
            actor,
        })
        assert.equal(presente.status, 200)
    })

    test('exposición apagada → 403 directorio_no_expuesto; la versión dice expone false', async ({
        client,
        assert,
    }) => {
        const cred = await credencialReal(client)
        await db.from('core.directorio_ajustes').where('id', 1).update({ expone: false })
        const r = await llamar('/servidor/buscar', cred, { q: 'Nadie', limite: 1, actor })
        assert.equal(r.status, 403)
        assert.equal(tipo(r), 'directorio_no_expuesto')
        const v = await llamar('/servidor/version', cred)
        assert.equal(v.status, 200)
        assert.isFalse((v.cuerpo as { expone: boolean }).expone)
        // el canje tampoco
        await db.from('core.directorio_ajustes').where('id', 1).update({ expone: true })
        const admin = await adminDirectorio()
        const codigo = await codigoReal(client, admin.token)
        await db.from('core.directorio_ajustes').where('id', 1).update({ expone: false })
        const canje = await estado(canjear(client, codigo), 403)
        assert.equal(canje.body().type, 'urn:argosisp:problema:directorio_no_expuesto')
    })

    test('revocar: desde el panel del dueño (401 después) y desde el directorio (204, repetir 401)', async ({
        client,
        assert,
    }) => {
        const cred = await credencialReal(client)
        await estado(
            client
                .post(`/api/v1/directorio/exposicion/credenciales/${cred.conexion_id}/revocar`)
                .bearerToken(cred.admin.token),
            204,
        )
        assert.equal(await statusDe(llamar('/servidor/version', cred)), 401)

        const otra = await credencialReal(client)
        assert.equal(await statusDe(llamar('/conexion/revocar', otra, {})), 204)
        assert.equal(await statusDe(llamar('/conexion/revocar', otra, {})), 401)
        const fila = await db.from('core.directorio_credenciales').where('id', otra.conexion_id).firstOrFail()
        assert.equal(fila.motivo_revocacion, 'directorio')
        const lista = await estado(
            client.get('/api/v1/directorio/exposicion/credenciales').bearerToken(cred.admin.token),
            200,
        )
        assert.notInclude(JSON.stringify(lista.body()), otra.credencial)
        assert.notInclude(JSON.stringify(lista.body()), otra.secreto_firma)
        // ◆ 4: las empresas de cada credencial llegan con su nombre en este servidor
        const empresa1 = await db
            .from('core.empresas')
            .where('id', 1)
            .select('nombre_comercial')
            .firstOrFail()
        const deOtra = (lista.body().data as any[]).find((c) => c.id === otra.conexion_id)
        assert.deepEqual(deOtra.empresas, [{ id: 1, nombre: empresa1.nombre_comercial, es_demo: false }])
    })

    test('servidor_uid (§16.10-16): base restaurada en otra máquina → 503 hasta --adoptar o --regenerar', async ({
        client,
        assert,
    }) => {
        const cred = await credencialReal(client)
        const dir = await mkdtemp(join(tmpdir(), 'argos-marca-'))
        const marca = join(dir, 'instalacion')
        process.env.ARGOSISP_MARCA_INSTALACION = marca
        const uid = await uidInstalacion()
        // sin marca: vale la base
        assert.equal(await statusDe(llamar('/servidor/version', cred)), 200)
        // otra marca: por confirmar
        await writeFile(marca, `${uuidV7()}\n`)
        const r = await llamar('/servidor/buscar', cred, { q: 'Nadie', limite: 1, actor })
        assert.equal(r.status, 503)
        assert.equal(tipo(r), 'uid_por_confirmar')
        assert.equal(await statusDe(llamar('/servidor/version', cred)), 503)
        // adoptar: la marca toma el uid de la base
        const adoptado = await new CambiarServidorUid().execute({ modo: 'adoptar' }, contextoPrueba())
        assert.equal(adoptado.servidor_uid, uid)
        assert.equal(await leerMarca(marca), uid)
        assert.equal(await statusDe(llamar('/servidor/version', cred)), 200)
        // regenerar: uid nuevo, credenciales revocadas, marca reescrita
        await writeFile(marca, `${uuidV7()}\n`)
        const nuevo = await new CambiarServidorUid().execute({ modo: 'regenerar' }, contextoPrueba())
        assert.notEqual(nuevo.servidor_uid, uid)
        assert.isAtLeast(nuevo.credenciales_revocadas, 1)
        assert.equal(await uidInstalacion(), nuevo.servidor_uid)
        assert.equal(await leerMarca(marca), nuevo.servidor_uid)
        assert.equal(await statusDe(llamar('/servidor/version', cred)), 401)
        const auditadas = await db
            .from('audit.acciones')
            .where('accion', 'directorio.confirmar_servidor_uid')
            .count('* as n')
        assert.isAtLeast(Number(auditadas[0]!.n), 2)
    })
})
