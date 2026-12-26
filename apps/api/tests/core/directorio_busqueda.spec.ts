import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { ApiClient } from '@japa/api-client'
import { estado, soloEmpresaPrincipal, unico } from '#tests/ayudas'
import { crearEmpresaFila, crearZonaFila } from '#tests/core/fabricas'
import {
    BASE_API,
    DuenoSimulado,
    adminDirectorio,
    clienteConServicio,
    darAlcance,
    encenderDirectorio,
    irisDirectorio,
    limpiarDirectorio,
    modoLaboratorio,
    operadorIris,
    rolBuscador,
    servidorPropio,
    columna,
    maxAccion,
} from '#tests/core/ayudas_directorio'
import { clavePausa } from '#core/directorio/circuito'
import { redis } from '#shared/redis'
import { uidInstalacion } from '#core/directorio/ajustes'

/**
 * Directorio de clientes, lado del Argos directorio (contrato Iris 0.20.0 §16.4, §16.5 y §16.9; pruebas
 * 1, 2, 3, 4, 5, 6, 7 (CF), 8, 10, 11, 14, 15 y 16 de §16.10) con servidores dueños simulados en el mismo
 * proceso y, en la de auditoría, este mismo Argos como dueño por la interfaz local.
 */

const NIVELES_FILA = [
    'servidor_id',
    'servidor_uid',
    'empresa',
    'cliente_id',
    'codigo',
    'nombre',
    'tipo',
    'estado_general',
    'servicios_total',
    'servicios_total_cliente',
    'zona',
    'municipio',
    'telefono_final',
    'coincidencia',
    'grupo',
    'grupo_tipo',
].sort()

let admin: { token: string; usuario: { id: number } }
let iris: string
const duenos: DuenoSimulado[] = []

async function dueno(nombre: string, uid?: string): Promise<DuenoSimulado> {
    const d = new DuenoSimulado(nombre, uid)
    await d.iniciar()
    duenos.push(d)
    return d
}

async function conectar(client: ApiClient, d: DuenoSimulado, esperado = 201) {
    const r = await estado(
        client.post('/api/v1/directorio/conexiones').bearerToken(admin.token).json({ enlace: d.enlace() }),
        esperado,
    )
    return r.body() as { id: number; servidor_uid: string }
}

function buscar(client: ApiClient, actor: string, cuerpo: Record<string, unknown>) {
    return client
        .post('/api/v1/directorio/buscar')
        .bearerToken(iris)
        .header('X-Iris-Actor', actor)
        .header('X-Iris-Conversacion', 'wa:conv-dir')
        .json(cuerpo)
}

function leer(client: ApiClient, actor: string, cuerpo: Record<string, unknown>) {
    return client
        .post('/api/v1/directorio/clientes/leer')
        .bearerToken(iris)
        .header('X-Iris-Actor', actor)
        .json(cuerpo)
}

test.group('Directorio · buscar y leer en varios servidores', (group) => {
    group.each.setup(async () => {
        modoLaboratorio()
        await limpiarDirectorio()
        await encenderDirectorio()
        admin = await adminDirectorio()
        iris = await irisDirectorio()
    })
    group.each.teardown(async () => {
        for (const d of duenos.splice(0)) await d.detener()
    })
    group.teardown(async () => {
        await limpiarDirectorio()
        await soloEmpresaPrincipal()
    })

    test('1 · mismo cliente_id y empresa_id en dos servidores: dos filas, cada una con su uid; leer por el trío no se cruza', async ({
        client,
        assert,
    }) => {
        const norte = await dueno('Norte')
        const sur = await dueno('Sur')
        norte.filas = [
            {
                empresa: { id: 1, nombre: 'Internet Norte', es_demo: false },
                cliente_id: 5,
                codigo: 'C-5',
                nombre: 'Juan Pérez',
            },
        ]
        sur.filas = [
            {
                empresa: { id: 1, nombre: 'Internet Sur', es_demo: false },
                cliente_id: 5,
                codigo: 'C-5',
                nombre: 'Juana Pérez',
            },
        ]
        norte.fichas.set('1:5', {
            empresa: norte.empresas[0],
            cliente: { id: 5, nombre: 'Juan Pérez', codigo: 'C-5' },
        })
        sur.fichas.set('1:5', {
            empresa: sur.empresas[0],
            cliente: { id: 5, nombre: 'Juana Pérez', codigo: 'C-5' },
        })
        const n = await conectar(client, norte)
        const s = await conectar(client, sur)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [
            { servidor_id: n.id, empresa_id: 1 },
            { servidor_id: s.id, empresa_id: 1 },
        ])
        const r = await estado(buscar(client, op.actor, { q: 'Pérez' }), 200)
        const data = r.body().data as any[]
        assert.lengthOf(data, 2)
        assert.sameMembers(
            data.map((f) => f.servidor_uid),
            [norte.uid, sur.uid],
        )
        assert.isTrue(data.every((f) => f.grupo === null && f.grupo_tipo === null))
        for (const fila of data) assert.deepEqual(Object.keys(fila).sort(), NIVELES_FILA)
        assert.isTrue(r.body().completa)
        // las peticiones al dueño iban firmadas y con el actor declarado
        assert.isTrue(norte.peticiones.every((p) => p.firmaValida))
        assert.deepEqual(norte.peticiones[0]!.cuerpo.actor.via, { sistema: 'iris', actor: op.actor })

        const fichaSur = await estado(
            leer(client, op.actor, { servidor_uid: sur.uid, empresa_id: 1, cliente_id: 5, nivel: 'basica' }),
            200,
        )
        assert.equal(fichaSur.body().cliente.nombre, 'Juana Pérez')
        assert.equal(fichaSur.body().servidor_uid, sur.uid)
        const fichaNorte = await estado(
            leer(client, op.actor, { servidor_id: n.id, empresa_id: 1, cliente_id: 5, nivel: 'basica' }),
            200,
        )
        assert.equal(fichaNorte.body().cliente.nombre, 'Juan Pérez')
        // uno de dos
        const ambos = await estado(
            leer(client, op.actor, {
                servidor_uid: sur.uid,
                servidor_id: n.id,
                empresa_id: 1,
                cliente_id: 5,
                nivel: 'basica',
            }),
            422,
        )
        assert.deepInclude(ambos.body().errors[0], { field: 'servidor_uid', rule: 'uno_de_dos' })
        await estado(leer(client, op.actor, { empresa_id: 1, cliente_id: 5, nivel: 'basica' }), 422)
        const detallada = await estado(
            leer(client, op.actor, {
                servidor_uid: sur.uid,
                empresa_id: 1,
                cliente_id: 5,
                nivel: 'detallada',
            }),
            422,
        )
        assert.equal(detallada.body().errors[0].field, 'nivel')
    })

    test('2, 4 y 5 · caído, versión mayor, credencial revocada y no expuesto: 200 con el estado de cada uno', async ({
        client,
        assert,
    }) => {
        const bien = await dueno('Bien')
        const caido = await dueno('Caido')
        const version = await dueno('Version')
        const revocada = await dueno('Revocada')
        const oculto = await dueno('Oculto')
        bien.filas = [
            {
                empresa: { id: 1, nombre: 'E', es_demo: false },
                cliente_id: 1,
                codigo: 'C-1',
                nombre: 'Ana Caída',
            },
        ]
        const op = await operadorIris()
        for (const d of [bien, caido, version, revocada, oculto]) {
            const c = await conectar(client, d)
            await darAlcance(op.usuario.id, [{ servidor_id: c.id, empresa_id: 1 }])
        }
        caido.modo = 'error500'
        version.modo = 'otra_version'
        revocada.modo = 'revocada'
        oculto.modo = 'no_expuesto'
        const r = await estado(buscar(client, op.actor, { q: 'Ana' }), 200)
        const porNombre = new Map((r.body().servidores as any[]).map((s) => [s.nombre, s]))
        assert.include(porNombre.get('Bien'), { estado: 'ok', resultados: 1 })
        assert.include(porNombre.get('Caido'), { estado: 'sin_respuesta', motivo: 'error', resultados: null })
        assert.include(porNombre.get('Version'), { estado: 'incompatible', motivo: 'version' })
        assert.include(porNombre.get('Revocada'), { estado: 'sin_acceso', motivo: 'credencial_revocada' })
        assert.include(porNombre.get('Oculto'), { estado: 'sin_acceso', motivo: 'no_expuesto' })
        assert.isFalse(r.body().completa)
        assert.lengthOf(r.body().data, 1)
        // sin acceso no se reintenta en cada búsqueda
        const antes = revocada.peticiones.length
        await estado(buscar(client, op.actor, { q: 'Ana' }), 200)
        assert.equal(revocada.peticiones.length, antes)
        // caído del todo (sin conexión)
        await caido.detener()
        const r2 = await estado(
            buscar(client, op.actor, { q: 'Ana', servidores: [porNombre.get('Caido').id] }),
            200,
        )
        assert.include(r2.body().servidores[0], { estado: 'sin_respuesta', motivo: 'error' })
        assert.isFalse(r2.body().completa)
    })

    test('3 · servidor lento: timeout y la búsqueda responde en 2,5 s; tras 3 seguidos, en pausa y una sola prueba', async ({
        client,
        assert,
    }) => {
        const lento = await dueno('Lento')
        lento.modo = 'lento'
        const c = await conectar(client, lento)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: c.id, empresa_id: 1 }])
        for (let i = 0; i < 3; i++) {
            const inicio = Date.now()
            const r = await estado(buscar(client, op.actor, { q: 'Lento' }), 200)
            assert.isBelow(Date.now() - inicio, 2_600)
            assert.include(r.body().servidores[0], { estado: 'sin_respuesta', motivo: 'timeout' })
        }
        const antes = lento.peticiones.length
        const pausa = await estado(buscar(client, op.actor, { q: 'Lento' }), 200)
        assert.include(pausa.body().servidores[0], { estado: 'en_pausa', motivo: 'circuito_abierto' })
        assert.equal(lento.peticiones.length, antes)
        // pasan los 30 s: una sola petición de prueba aunque lleguen dos búsquedas a la vez
        await redis().del(clavePausa(c.id))
        lento.modo = 'ok'
        lento.demoraMs = 800
        const [a, b] = await Promise.all([
            buscar(client, op.actor, { q: 'Lento' }),
            buscar(client, op.actor, { q: 'Lento' }),
        ])
        assert.equal(lento.peticiones.length, antes + 1)
        assert.sameMembers([a.body().servidores[0].estado, b.body().servidores[0].estado], ['ok', 'en_pausa'])
    }).timeout(30_000)

    test('6 · alcance: servidor y empresa fuera, empresa no expuesta, niveles y token de Iris', async ({
        client,
        assert,
    }) => {
        const otra = await crearEmpresaFila()
        const tercera = await crearEmpresaFila()
        const dentro = await dueno('Dentro')
        const fuera = await dueno('Fuera')
        dentro.empresas = [
            { id: 1, nombre: 'Uno', es_demo: false },
            { id: 2, nombre: 'Dos', es_demo: false },
        ]
        dentro.nivel = 'basica'
        dentro.filas = [
            {
                empresa: { id: 1, nombre: 'Uno', es_demo: false },
                cliente_id: 10,
                codigo: 'C-10',
                nombre: 'Alcance Uno',
            },
            {
                empresa: { id: 2, nombre: 'Dos', es_demo: false },
                cliente_id: 11,
                codigo: 'C-11',
                nombre: 'Alcance Dos',
            },
        ]
        dentro.fichas.set('1:10', { empresa: dentro.empresas[0], cliente: { id: 10, nombre: 'Alcance Uno' } })
        const d = await conectar(client, dentro)
        const f = await conectar(client, fuera)
        const propio = await servidorPropio()
        const nombre = unico('Alcance')
        await clienteConServicio({ nombre }, otra)
        await clienteConServicio({ nombre }, tercera)
        // el token de Iris solo opera `otra`
        iris = await irisDirectorio('0.20.0', [otra])
        const op = await operadorIris()
        await db.from('core.usuarios').where('id', op.usuario.id).update({ alcance_global: true })
        await darAlcance(op.usuario.id, [
            { servidor_id: d.id, empresa_id: 1, nivel: 'servicios' },
            { servidor_id: propio, empresa_id: otra, nivel: 'resultado' },
            { servidor_id: propio, empresa_id: tercera, nivel: 'servicios' },
        ])
        const r = await estado(buscar(client, op.actor, { q: 'Alcance' }), 200)
        const ids = (r.body().servidores as any[]).map((s) => s.id)
        assert.notInclude(ids, f.id)
        assert.lengthOf(fuera.peticiones, 0)
        // la empresa 2 del dueño no está en el alcance: no se pide ni sale
        assert.deepEqual(dentro.peticiones.at(-1)!.cuerpo.empresas, [1])
        const data = r.body().data as any[]
        assert.isFalse(data.some((x) => x.cliente_id === 11))
        // propio: solo la empresa del token de Iris
        const propias = data.filter((x) => x.servidor_id === propio)
        assert.isTrue(propias.length > 0 && propias.every((x) => x.empresa.id === otra))

        const fueraPedido = await estado(buscar(client, op.actor, { q: 'Alcance', servidores: [f.id] }), 422)
        assert.deepInclude(fueraPedido.body().errors[0], {
            field: 'servidores',
            rule: 'servidor_no_disponible',
        })
        await estado(buscar(client, op.actor, { q: 'Alcance', servidores: [999999] }), 422)

        // nivel: el del dueño (basica) manda sobre el de la persona (servicios)
        const nivelDueno = await estado(
            leer(client, op.actor, { servidor_id: d.id, empresa_id: 1, cliente_id: 10, nivel: 'servicios' }),
            403,
        )
        assert.equal(nivelDueno.body().type, 'urn:argosisp:problema:nivel_no_permitido')
        await estado(
            leer(client, op.actor, { servidor_id: d.id, empresa_id: 1, cliente_id: 10, nivel: 'basica' }),
            200,
        )
        // nivel de la persona (resultado) en el propio
        const nivelPersona = await estado(
            leer(client, op.actor, {
                servidor_id: propio,
                empresa_id: otra,
                cliente_id: propias[0].cliente_id,
                nivel: 'basica',
            }),
            403,
        )
        assert.equal(nivelPersona.body().type, 'urn:argosisp:problema:nivel_no_permitido')
        // empresa del propio fuera del token de Iris
        const fueraToken = await estado(
            leer(client, op.actor, {
                servidor_id: propio,
                empresa_id: tercera,
                cliente_id: propias[0].cliente_id,
                nivel: 'basica',
            }),
            403,
        )
        assert.equal(fueraToken.body().type, 'urn:argosisp:problema:fuera_de_alcance')
        // empresa que el dueño dejó de exponer (2) aunque la persona la tenga: el segundo candado
        dentro.empresas = [dentro.empresas[0]!]
        await darAlcance(op.usuario.id, [{ servidor_id: d.id, empresa_id: 2 }])
        const noExpuesta = await estado(
            leer(client, op.actor, { servidor_id: d.id, empresa_id: 2, cliente_id: 11, nivel: 'basica' }),
            403,
        )
        assert.equal(noExpuesta.body().type, 'urn:argosisp:problema:fuera_de_alcance')
        // servidor fuera del alcance (uid desconocido o fuera)
        const sinAlcance = await estado(
            leer(client, op.actor, {
                servidor_uid: fuera.uid,
                empresa_id: 1,
                cliente_id: 1,
                nivel: 'basica',
            }),
            403,
        )
        assert.equal(sinAlcance.body().type, 'urn:argosisp:problema:fuera_de_alcance')
        // el tope de Iris (servicios) y `detallada` no tiene API
        await estado(
            leer(client, op.actor, { servidor_id: d.id, empresa_id: 1, cliente_id: 10, nivel: 'detallada' }),
            422,
        )
    })

    test('7, 8, 10 y 11 · CF homónimos sin grupo, zona y servicios para distinguir; nada de documentos, huellas ni montos', async ({
        client,
        assert,
    }) => {
        const propio = await servidorPropio()
        const zona1 = await crearZonaFila()
        const zona2 = await crearZonaFila()
        await db.from('core.zonas').where('id', zona1).update({ municipio: 'Escuintla' })
        const nombre = unico('Homonimo Pérez')
        const a = await clienteConServicio({
            nombre,
            tipo_documento_fiscal: 'cf',
            zona_id: zona1,
            direccion: 'Calle secreta 1',
        })
        const b = await clienteConServicio({
            nombre,
            tipo_documento_fiscal: 'cf',
            zona_id: zona2,
            referencia: 'Portón',
        })
        await clienteConServicio({ nombre: 'otro' }).then(async () => {
            await db.table('core.servicios').insert({
                cliente_id: b,
                router_id: await columna(db.from('network.routers').first(), 'id'),
                plan_id: await columna(db.from('network.planes').first(), 'id'),
                user_ppp: unico('ppp'),
                pass_ppp: 'x',
                empresa_id: 1,
            })
        })
        const remoto = await dueno('Remoto')
        remoto.filas = [
            {
                empresa: { id: 1, nombre: 'R', es_demo: false },
                cliente_id: 3,
                codigo: 'C-3',
                nombre,
                saldo: '150.00',
                nit_cui: '1234567',
                direccion: 'no debe pasar',
                huellas: { documento: [{ v: 1, h: 'abc' }], telefono: null },
            },
        ]
        const c = await conectar(client, remoto)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [
            { servidor_id: propio, empresa_id: 1 },
            { servidor_id: c.id, empresa_id: 1 },
        ])
        const r = await estado(buscar(client, op.actor, { q: nombre.toUpperCase() }), 200)
        const crudo = JSON.stringify(r.body())
        for (const prohibido of [
            'huellas',
            '"h"',
            '"v"',
            'nit_cui',
            'saldo',
            '150.00',
            'no debe pasar',
            'Calle secreta',
            'Portón',
            'coordenadas',
        ]) {
            assert.notInclude(crudo, prohibido)
        }
        const propias = (r.body().data as any[]).filter((x) => x.servidor_id === propio)
        const fa = propias.find((x) => x.cliente_id === a)
        const fb = propias.find((x) => x.cliente_id === b)
        assert.include(fa, { municipio: 'Escuintla', servicios_total_cliente: 1, grupo: null })
        assert.equal(fa.zona.id, zona1)
        assert.include(fb, { municipio: null, servicios_total_cliente: 2, grupo: null })
        for (const fila of r.body().data) assert.deepEqual(Object.keys(fila).sort(), NIVELES_FILA)
        // servicios: sin router, precios ni IPs
        const ficha = await estado(
            leer(client, op.actor, { servidor_id: propio, empresa_id: 1, cliente_id: b, nivel: 'servicios' }),
            200,
        )
        const texto = JSON.stringify(ficha.body())
        for (const prohibido of ['router', 'precio', 'user_ppp', 'pass_ppp', 'ipv4', 'nit_cui', 'saldo']) {
            assert.notInclude(texto, prohibido)
        }
        assert.lengthOf(ficha.body().servicios, 2)
        assert.deepEqual(Object.keys(ficha.body().servicios[0]).sort(), [
            'codigo',
            'desde',
            'direccion',
            'estado',
            'id',
            'plan',
            'tipo_servicio',
        ])
        assert.equal(ficha.body().cliente.referencia, 'Portón')
        // auditoría sin el texto buscado
        const filas = await db
            .from('audit.acciones')
            .whereIn('accion', ['directorio.buscar', 'directorio.leer_cliente'])
            .orderBy('id', 'desc')
            .limit(5)
        assert.notInclude(JSON.stringify(filas), nombre)
        assert.notInclude(JSON.stringify(filas).toLowerCase(), nombre.toLowerCase())
    })

    test('14 · el mismo cliente en dos empresas del mismo servidor: misma_ficha y filas juntas', async ({
        client,
        assert,
    }) => {
        const otra = await crearEmpresaFila()
        const propio = await servidorPropio()
        const nombre = unico('Ficha Doble')
        const id = await clienteConServicio({ nombre }, 1)
        await db.table('core.servicios').insert({
            cliente_id: id,
            router_id: await columna(db.from('network.routers').first(), 'id'),
            plan_id: await columna(db.from('network.planes').first(), 'id'),
            user_ppp: unico('ppp'),
            pass_ppp: 'x',
            empresa_id: otra,
            estado: 'suspendido',
        })
        const solo = await clienteConServicio({ nombre: `${nombre} B` }, 1)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [
            { servidor_id: propio, empresa_id: 1 },
            { servidor_id: propio, empresa_id: otra },
        ])
        await db.from('core.usuarios').where('id', op.usuario.id).update({ alcance_global: true })
        const r = await estado(buscar(client, op.actor, { q: nombre }), 200)
        const data = r.body().data as any[]
        const dobles = data.filter((x) => x.cliente_id === id)
        assert.lengthOf(dobles, 2)
        assert.equal(dobles[0].grupo, dobles[1].grupo)
        assert.equal(dobles[0].grupo_tipo, 'misma_ficha')
        assert.equal(Math.abs(data.indexOf(dobles[0]) - data.indexOf(dobles[1])), 1)
        assert.sameMembers(
            dobles.map((x) => x.estado_general),
            ['activo', 'suspendido'],
        )
        assert.isTrue(dobles.every((x) => x.servicios_total_cliente === 2))
        assert.isNull(data.find((x) => x.cliente_id === solo).grupo)
    })

    test('15 · auditoría con este Argos como dueño por la interfaz local: una fila en el directorio y una en el dueño', async ({
        client,
        assert,
    }) => {
        // este Argos se expone y se conecta a sí mismo como otro servidor
        const codigo = await estado(
            client
                .post('/api/v1/directorio/exposicion/codigos')
                .bearerToken(admin.token)
                .json({ empresas: [1], nivel_maximo: 'servicios' }),
            201,
        )
        const enlace = String(codigo.body().enlace).replace(/^https?:\/\/[^/]+/, BASE_API)
        const conectada = await client
            .post('/api/v1/directorio/conexiones')
            .bearerToken(admin.token)
            .json({ enlace, nombre: 'Local' })
        assert.equal(conectada.status(), 201, JSON.stringify(conectada.body()))
        const conexion = conectada
        assert.equal(conexion.body().servidor_uid, await uidInstalacion())
        const nombre = unico('Auditado')
        const cliente = await clienteConServicio({ nombre })
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: conexion.body().id, empresa_id: 1 }])
        const antes = await maxAccion()
        const r = await estado(buscar(client, op.actor, { q: nombre }), 200)
        assert.equal(r.body().data[0].cliente_id, cliente)
        assert.isTrue(r.body().completa)
        const filas = await db.from('audit.acciones').where('id', '>', antes).orderBy('id')
        const directorio = filas.filter((f) => f.accion === 'directorio.buscar')
        const delDueno = filas.filter((f) => f.accion === 'directorio.responder_busqueda')
        assert.lengthOf(directorio, 1)
        assert.lengthOf(delDueno, 1)
        assert.equal(Number(directorio[0].actor_id), op.usuario.id)
        assert.equal(directorio[0].iris_actor, op.actor)
        assert.equal(directorio[0].iris_conversacion, 'wa:conv-dir')
        assert.isNotNull(directorio[0].via_token_id)
        assert.deepEqual(directorio[0].entrada, {
            tipo_q: 'nombre',
            limite: 20,
            servidores: [{ id: conexion.body().id, estado: 'ok', motivo: null, resultados: 1 }],
        })
        assert.deepEqual(delDueno[0].entrada.actor.via, { sistema: 'iris', actor: op.actor })
        assert.notInclude(JSON.stringify(filas), nombre)
        // leer por el dueño local
        await estado(
            leer(client, op.actor, {
                servidor_id: conexion.body().id,
                empresa_id: 1,
                cliente_id: cliente,
                nivel: 'servicios',
            }),
            200,
        )
        const lectura = await db
            .from('audit.acciones')
            .where('accion', 'directorio.leer_cliente')
            .orderBy('id', 'desc')
            .first()
        assert.include(lectura.entrada, {
            empresa_id: 1,
            cliente_id: cliente,
            nivel: 'servicios',
            estado: 'ok',
        })
        // GET /directorio/servidores no deja fila
        const antesServ = await maxAccion()
        await estado(
            client.get('/api/v1/directorio/servidores').bearerToken(iris).header('X-Iris-Actor', op.actor),
            200,
        )
        assert.equal(await maxAccion(), antesServ)
    })

    test('16 · servidor_uid estable: baja y reconexión cambian el servidor_id, no el uid; uid cambiado y uid duplicado', async ({
        client,
        assert,
    }) => {
        const norte = await dueno('Norte')
        const sur = await dueno('Sur')
        sur.fichas.set('1:5', { empresa: sur.empresas[0], cliente: { id: 5, nombre: 'De Sur' } })
        const n1 = await conectar(client, norte)
        const s1 = await conectar(client, sur)
        await estado(client.post(`/api/v1/directorio/conexiones/${n1.id}/baja`).bearerToken(admin.token), 200)
        await estado(client.post(`/api/v1/directorio/conexiones/${s1.id}/baja`).bearerToken(admin.token), 200)
        const s2 = await conectar(client, sur)
        const n2 = await conectar(client, norte)
        assert.notEqual(s2.id, s1.id)
        assert.equal(s2.servidor_uid, sur.uid)
        assert.equal(n2.servidor_uid, norte.uid)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [
            { servidor_id: s2.id, empresa_id: 1 },
            { servidor_id: n2.id, empresa_id: 1 },
        ])
        const porUid = await estado(
            leer(client, op.actor, { servidor_uid: sur.uid, empresa_id: 1, cliente_id: 5, nivel: 'basica' }),
            200,
        )
        assert.equal(porUid.body().cliente.nombre, 'De Sur')
        const viejo = await estado(
            leer(client, op.actor, { servidor_id: s1.id, empresa_id: 1, cliente_id: 5, nivel: 'basica' }),
            403,
        )
        assert.equal(viejo.body().type, 'urn:argosisp:problema:fuera_de_alcance')
        // canje con un uid que ya tiene conexión viva
        const gemelo = await dueno('Gemelo', sur.uid)
        const dup = await estado(
            client
                .post('/api/v1/directorio/conexiones')
                .bearerToken(admin.token)
                .json({ enlace: gemelo.enlace() }),
            409,
        )
        assert.equal(dup.body().type, 'urn:argosisp:problema:servidor_uid_duplicado')
        assert.isTrue(gemelo.peticiones.some((p) => p.ruta === '/conexion/revocar'))
        // el dueño empieza a responder con otro uid: sin acceso, sin datos, y leer responde 503
        sur.modo = 'uid_cambiado'
        sur.filas = [
            {
                empresa: { id: 1, nombre: 'S', es_demo: false },
                cliente_id: 5,
                codigo: 'C-5',
                nombre: 'De Sur',
            },
        ]
        const r = await estado(buscar(client, op.actor, { q: 'De Sur' }), 200)
        const servidor = (r.body().servidores as any[]).find((x) => x.id === s2.id)
        assert.include(servidor, { estado: 'sin_acceso', motivo: 'uid_cambiado', resultados: null })
        assert.lengthOf(r.body().data, 0)
        const fila = await db.from('core.directorio_servidores').where('id', s2.id).firstOrFail()
        assert.equal(fila.sin_acceso_motivo, 'uid_cambiado')
        assert.isNotNull(fila.uid_rechazado)
        const l = await estado(
            leer(client, op.actor, { servidor_uid: sur.uid, empresa_id: 1, cliente_id: 5, nivel: 'basica' }),
            503,
        )
        assert.deepEqual(l.body().extensions.servidor, {
            id: s2.id,
            servidor_uid: sur.uid,
            estado: 'sin_acceso',
            motivo: 'uid_cambiado',
        })
        assert.notProperty(l.body(), 'cliente')
        // probar no limpia un uid cambiado
        const prueba = await estado(
            client.post(`/api/v1/directorio/conexiones/${s2.id}/probar`).bearerToken(admin.token),
            200,
        )
        assert.include(prueba.body(), { estado: 'sin_acceso', motivo: 'uid_cambiado' })
    })

    test('§16.9 · un 4xx de negocio del dueño no abre el circuito: tres clientes que no existen no lo pausan', async ({
        client,
        assert,
    }) => {
        const sur = await dueno('Sur')
        sur.filas = [
            {
                empresa: { id: 1, nombre: 'S', es_demo: false },
                cliente_id: 5,
                codigo: 'C-5',
                nombre: 'Rosa Sur',
            },
        ]
        const c = await conectar(client, sur)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: c.id, empresa_id: 1 }])
        for (let i = 0; i < 4; i++) {
            const r = await estado(
                leer(client, op.actor, {
                    servidor_id: c.id,
                    empresa_id: 1,
                    cliente_id: 900 + i,
                    nivel: 'basica',
                }),
                404,
            )
            assert.equal(r.body().type, 'urn:argosisp:problema:cliente_no_encontrado')
        }
        // un 403 de negocio del dueño (ya no expone la empresa) tampoco cuenta como caída
        await darAlcance(op.usuario.id, [{ servidor_id: c.id, empresa_id: 2 }])
        await db
            .from('core.directorio_servidores')
            .where('id', c.id)
            .update({ empresas: JSON.stringify([...sur.empresas, { id: 2, nombre: 'S2', es_demo: false }]) })
        for (let i = 0; i < 3; i++) {
            const r = await estado(
                leer(client, op.actor, { servidor_id: c.id, empresa_id: 2, cliente_id: 5, nivel: 'basica' }),
                403,
            )
            assert.equal(r.body().type, 'urn:argosisp:problema:fuera_de_alcance')
        }
        assert.equal(await redis().exists(clavePausa(c.id)), 0)
        const r = await estado(buscar(client, op.actor, { q: 'Rosa Sur' }), 200)
        assert.include(r.body().servidores[0], { estado: 'ok', motivo: null, resultados: 1 })
        const lista = await estado(
            client.get('/api/v1/directorio/servidores').bearerToken(iris).header('X-Iris-Actor', op.actor),
            200,
        )
        assert.equal((lista.body().data as any[]).find((s) => s.id === c.id).estado, 'ok')
        // un 5xx sí cuenta: tres seguidos lo pausan
        sur.modo = 'error500'
        for (let i = 0; i < 3; i++) {
            await estado(
                leer(client, op.actor, { servidor_id: c.id, empresa_id: 1, cliente_id: 5, nivel: 'basica' }),
                503,
            )
        }
        assert.equal(await redis().exists(clavePausa(c.id)), 1)
    })

    test('0.20.1 · leer: cliente_fuera_de_empresa si existe pero ya no está en esa empresa; nunca a cuál pasó', async ({
        client,
        assert,
    }) => {
        const sur = await dueno('Sur')
        sur.fueraDeEmpresa.add('1:5')
        const c = await conectar(client, sur)
        const otra = await crearEmpresaFila()
        const propio = await servidorPropio()
        const enOtra = await clienteConServicio({ nombre: unico('Paso') }, otra)
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [
            { servidor_id: c.id, empresa_id: 1 },
            { servidor_id: propio, empresa_id: 1 },
        ])
        // en otro servidor dueño: el código del dueño pasa tal cual
        const remoto = await estado(
            leer(client, op.actor, { servidor_id: c.id, empresa_id: 1, cliente_id: 5, nivel: 'basica' }),
            404,
        )
        assert.equal(remoto.body().type, 'urn:argosisp:problema:cliente_fuera_de_empresa')
        assert.notProperty(remoto.body(), 'cliente')
        const noExiste = await estado(
            leer(client, op.actor, { servidor_id: c.id, empresa_id: 1, cliente_id: 6, nivel: 'basica' }),
            404,
        )
        assert.equal(noExiste.body().type, 'urn:argosisp:problema:cliente_no_encontrado')
        // en el propio (en proceso): el cliente existe, pero su servicio está en otra empresa
        const local = await estado(
            leer(client, op.actor, {
                servidor_id: propio,
                empresa_id: 1,
                cliente_id: enOtra,
                nivel: 'basica',
            }),
            404,
        )
        assert.equal(local.body().type, 'urn:argosisp:problema:cliente_fuera_de_empresa')
        for (const campo of ['empresa', 'cliente', 'extensions']) assert.notProperty(local.body(), campo)
        const localNoExiste = await estado(
            leer(client, op.actor, {
                servidor_id: propio,
                empresa_id: 1,
                cliente_id: 987654321,
                nivel: 'basica',
            }),
            404,
        )
        assert.equal(localNoExiste.body().type, 'urn:argosisp:problema:cliente_no_encontrado')
        // un dueño < 1.1.0 no distingue los dos códigos: su cliente_no_encontrado llega como fuera_de_empresa
        const viejo = await dueno('Viejo')
        viejo.contrato = '1.0.0'
        const cv = await conectar(client, viejo)
        await darAlcance(op.usuario.id, [{ servidor_id: cv.id, empresa_id: 1 }])
        const deViejo = await estado(
            leer(client, op.actor, { servidor_id: cv.id, empresa_id: 1, cliente_id: 7, nivel: 'basica' }),
            404,
        )
        assert.equal(deViejo.body().type, 'urn:argosisp:problema:cliente_fuera_de_empresa')
        assert.isTrue(viejo.peticiones.some((p) => p.ruta === '/servidor/clientes/leer'))
        // con 1.1.0 el mismo caso sigue siendo cliente_no_encontrado (arriba, con Sur)
        // la auditoría del directorio guarda el código, sin datos del cliente
        const auditada = await db
            .from('audit.acciones')
            .where('accion', 'directorio.leer_cliente')
            .where('resultado', 'error')
            .orderBy('id', 'desc')
            .limit(4)
        assert.include(JSON.stringify(auditada), 'E_CLIENTE_FUERA_DE_EMPRESA')
    })

    test('0.20.1 · reconectar con el mismo servidor_uid devuelve los alcances por rol y por usuario; otro uid no hereda', async ({
        client,
        assert,
    }) => {
        const sur = await dueno('Sur')
        sur.fichas.set('1:5', { empresa: sur.empresas[0], cliente: { id: 5, nombre: 'De Sur' } })
        const s1 = await conectar(client, sur)
        const op = await operadorIris()
        const rol = await rolBuscador()
        await db.table('core.usuarios_roles').insert({ usuario_id: op.usuario.id, role_id: rol })
        await estado(
            client
                .put(`/api/v1/directorio/alcances/roles/${rol}`)
                .bearerToken(admin.token)
                .json({
                    excluir_propio: true,
                    pares: [{ servidor_id: s1.id, empresa_id: 1, nivel: 'basica' }],
                    version: 0,
                }),
            200,
        )
        await estado(
            client
                .put(`/api/v1/directorio/alcances/usuarios/${op.usuario.id}`)
                .bearerToken(admin.token)
                .json({
                    excluir_propio: null,
                    pares: [{ servidor_id: s1.id, empresa_id: 1, nivel: 'servicios' }],
                    version: 0,
                }),
            200,
        )
        const leerSur = () =>
            leer(client, op.actor, {
                servidor_uid: sur.uid,
                empresa_id: 1,
                cliente_id: 5,
                nivel: 'servicios',
            })
        await estado(leerSur(), 200)

        await estado(client.post(`/api/v1/directorio/conexiones/${s1.id}/baja`).bearerToken(admin.token), 200)
        await estado(leerSur(), 403)
        const s2 = await conectar(client, sur)
        assert.notEqual(s2.id, s1.id)
        // vuelven solos: la lectura por uid, los servidores del alcance y la vista de administración
        const ficha = await estado(leerSur(), 200)
        assert.equal(ficha.body().servidor_id, s2.id)
        const lista = await estado(
            client.get('/api/v1/directorio/servidores').bearerToken(iris).header('X-Iris-Actor', op.actor),
            200,
        )
        assert.deepEqual(
            (lista.body().data as any[]).map((s) => [s.id, s.nivel_maximo]),
            [[s2.id, 'servicios']],
        )
        const vistaRol = await estado(
            client.get(`/api/v1/directorio/alcances/roles/${rol}`).bearerToken(admin.token),
            200,
        )
        assert.deepEqual(vistaRol.body().pares, [{ servidor_id: s2.id, empresa_id: 1, nivel: 'basica' }])
        const vistaUsuario = await estado(
            client.get(`/api/v1/directorio/alcances/usuarios/${op.usuario.id}`).bearerToken(admin.token),
            200,
        )
        assert.deepEqual(vistaUsuario.body().pares, [
            { servidor_id: s2.id, empresa_id: 1, nivel: 'servicios' },
        ])
        // fijar de nuevo con lo que muestra la vista no duplica nada
        await estado(
            client.put(`/api/v1/directorio/alcances/roles/${rol}`).bearerToken(admin.token).json({
                excluir_propio: true,
                pares: vistaRol.body().pares,
                version: vistaRol.body().version,
            }),
            200,
        )
        const filas = await db.from('core.directorio_alcances').where({ sujeto_tipo: 'rol', sujeto_id: rol })
        assert.deepEqual(
            filas.map((f) => [Number(f.servidor_id), f.servidor_uid]),
            [[s2.id, sur.uid]],
        )

        // otro uid es otro servidor: no hereda ningún par y la persona se queda sin alcance
        await estado(client.post(`/api/v1/directorio/conexiones/${s2.id}/baja`).bearerToken(admin.token), 200)
        const otro = await dueno('Sur reinstalado')
        otro.fichas.set('1:5', { empresa: otro.empresas[0], cliente: { id: 5, nombre: 'Otro' } })
        const o1 = await conectar(client, otro)
        const sinAlcance = await estado(
            leer(client, op.actor, { servidor_id: o1.id, empresa_id: 1, cliente_id: 5, nivel: 'basica' }),
            403,
        )
        assert.equal(sinAlcance.body().type, 'urn:argosisp:problema:sin_alcance_directorio')
        const vistaOtro = await estado(
            client.get(`/api/v1/directorio/alcances/usuarios/${op.usuario.id}`).bearerToken(admin.token),
            200,
        )
        assert.notInclude(
            (vistaOtro.body().pares as any[]).map((p) => p.servidor_id),
            o1.id,
        )
    })
})
