import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { ApiClient } from '@japa/api-client'
import {
    contextoPrueba,
    estado,
    quitarPermisoDeTokens,
    soloEmpresaPrincipal,
    unico,
    usuarioConRoles,
} from '#tests/ayudas'
import { crearEmpresaFila } from '#tests/core/fabricas'
import {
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
} from '#tests/core/ayudas_directorio'
import { claveLimite } from '#core/limite_ventana'
import { redis } from '#shared/redis'
import { usuarioIris } from '#core/integraciones_iris'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import MigracionPermisosIris0200 from '#database/migrations/1798265053077_permisos_iris_0200'

/**
 * Directorio de clientes desde Iris y el panel (contrato Iris 0.20.0 §16.2, §16.3, §16.5 bis, §16.7 y
 * §16.8; pruebas 6, 9, 13 y 17 de §16.10): el orden de errores, la capacidad, los topes, los servidores del
 * alcance, la migración del permiso del token de Iris, la administración del alcance y el municipio de las
 * zonas.
 */

let iris: string

function buscar(
    client: ApiClient,
    actor: string | null,
    cuerpo: Record<string, unknown> = { q: 'Nadie Nunca' },
    token = iris,
) {
    const p = client.post('/api/v1/directorio/buscar').bearerToken(token).json(cuerpo)
    if (actor !== null) p.header('X-Iris-Actor', actor)
    return p
}

function servidores(client: ApiClient, actor: string | null, token = iris) {
    const p = client.get('/api/v1/directorio/servidores').bearerToken(token)
    if (actor !== null) p.header('X-Iris-Actor', actor)
    return p
}

async function diffsToken(tokenId: number): Promise<number> {
    const [fila] = await db
        .from('audit.cambios')
        .where('entidad_tipo', 'token_api')
        .where('entidad_id', tokenId)
        .count('* as n')
    return Number(fila!.n)
}

async function rechazo(peticion: PromiseLike<any>, status: number, codigo: string | null) {
    const r = await estado(peticion, status)
    if (codigo !== null && r.body().type !== `urn:argosisp:problema:${codigo}`) {
        throw new Error(`se esperaba ${codigo} y llegó ${JSON.stringify(r.body())}`)
    }
    return r
}

test.group('Directorio · Iris, capacidad, orden de errores y topes', (group) => {
    group.each.setup(async () => {
        modoLaboratorio()
        await limpiarDirectorio()
        await encenderDirectorio()
        iris = await irisDirectorio()
    })
    group.teardown(async () => {
        await limpiarDirectorio()
        await soloEmpresaPrincipal()
        await db.from('integraciones.iris_conector').delete()
    })

    test('capacidades.directorio_clientes en el estado de Iris sigue al rol encendido', async ({
        client,
        assert,
    }) => {
        const encendido = await estado(client.get('/api/v1/integraciones/iris/estado').bearerToken(iris), 200)
        assert.isTrue(encendido.body().capacidades.directorio_clientes)
        assert.equal(encendido.body().contrato, '0.20.0')
        await db.from('core.directorio_ajustes').where('id', 1).update({ activo: false })
        const apagado = await estado(client.get('/api/v1/integraciones/iris/estado').bearerToken(iris), 200)
        assert.isFalse(apagado.body().capacidades.directorio_clientes)
    })

    test('6 · orden de §16.3: cada comprobación quitada por separado, con su code y su auditoría', async ({
        client,
        assert,
    }) => {
        const op = await operadorIris()
        const propio = await servidorPropio()
        await darAlcance(op.usuario.id, [{ servidor_id: propio, empresa_id: 1 }])
        // todo permitido: 200
        await estado(buscar(client, op.actor), 200)

        // 400: falta X-Iris-Actor, mal formada, conversación mal formada
        await rechazo(buscar(client, null), 400, 'cabecera_iris_requerida')
        await rechazo(buscar(client, 'usuario con espacios'), 400, 'cabecera_iris_requerida')
        await rechazo(
            client
                .post('/api/v1/directorio/buscar')
                .bearerToken(iris)
                .header('X-Iris-Actor', op.actor)
                .header('X-Iris-Conversacion', 'mal formada!')
                .json({ q: 'abc' }),
            400,
            'cabecera_iris_requerida',
        )
        // 403: asistente e sistema (sistema también en POST)
        await rechazo(buscar(client, 'asistente_ia'), 403, 'actor_ia_no_permitido')
        await rechazo(buscar(client, 'sistema'), 403, 'actor_no_permitido')
        await rechazo(servidores(client, 'sistema'), 403, 'actor_no_permitido')

        // 409: conector preparado con enlace y apagado (antes que el vínculo)
        await db
            .from('integraciones.iris_conector')
            .where('id', 1)
            .update({ conectado_por_enlace_en: new Date(), token_argos_id: null })
        await rechazo(buscar(client, 'usuario:sin-vinculo-x'), 409, 'iris_apagado')
        await db.from('integraciones.iris_conector').where('id', 1).update({ conectado_por_enlace_en: null })

        // vínculo, activo, permiso, alcance
        await rechazo(buscar(client, 'usuario:sin-vinculo-x'), 403, 'actor_sin_vinculo')
        const sinPermiso = await operadorIris({ conPermiso: false })
        // sin vínculo gana aunque además le falte el permiso; sin permiso gana a sin alcance
        await rechazo(buscar(client, sinPermiso.actor), 403, 'actor_sin_permiso')
        const sinAlcance = await operadorIris()
        await rechazo(buscar(client, sinAlcance.actor), 403, 'sin_alcance_directorio')
        await rechazo(servidores(client, sinAlcance.actor), 403, 'sin_alcance_directorio')
        await db.from('core.usuarios').where('id', op.usuario.id).update({ activo: false })
        await rechazo(buscar(client, op.actor), 403, 'actor_inactivo')
        await db.from('core.usuarios').where('id', op.usuario.id).update({ activo: true })

        // capacidad apagada: 422 al final
        await db.from('core.directorio_ajustes').where('id', 1).update({ activo: false })
        await rechazo(buscar(client, op.actor), 422, 'capacidad_no_disponible')
        await rechazo(servidores(client, op.actor), 422, 'capacidad_no_disponible')
        await rechazo(
            client
                .post('/api/v1/directorio/clientes/leer')
                .bearerToken(iris)
                .header('X-Iris-Actor', op.actor)
                .json({}),
            422,
            'capacidad_no_disponible',
        )
        await db.from('core.directorio_ajustes').where('id', 1).update({ activo: true })

        // validación: q y limite con su regla
        const corta = await rechazo(buscar(client, op.actor, { q: ' ab ' }), 422, 'validacion')
        assert.deepInclude(corta.body().errors[0], { field: 'q', rule: 'min_length' })
        const larga = await rechazo(buscar(client, op.actor, { q: 'x'.repeat(101) }), 422, 'validacion')
        assert.deepInclude(larga.body().errors[0], { field: 'q', rule: 'max_length' })
        const limite = await rechazo(buscar(client, op.actor, { q: 'abc', limite: 21 }), 422, 'validacion')
        assert.equal(limite.body().errors[0].field, 'limite')

        // cada error dejó su fila, con el actor que ya se conocía y nunca el texto buscado
        const filas = await db
            .from('audit.acciones')
            .where('accion', 'directorio.buscar')
            .where('resultado', 'error')
            .orderBy('id', 'desc')
            .limit(30)
        const sinPerm = filas.find(
            (f) => f.error?.includes('directorio.buscar') && f.iris_actor === sinPermiso.actor,
        )
        assert.exists(sinPerm)
        const inactivo = filas.find((f) => f.iris_actor === op.actor && f.error?.includes('desactivado'))
        assert.exists(inactivo)
        const conAlcance = filas.find((f) => f.iris_actor === sinAlcance.actor)!
        assert.equal(Number(conAlcance.actor_id), sinAlcance.usuario.id)
        assert.isNotNull(conAlcance.via_token_id)
        assert.notInclude(JSON.stringify(filas), 'x'.repeat(101))
    })

    test('un conector < 0.20.0 recibe 403 aunque su token tenga el permiso; uno sin el permiso, 403', async ({
        client,
    }) => {
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: await servidorPropio(), empresa_id: 1 }])
        await db.from('integraciones.iris_conector').where('id', 1).update({ contrato: '0.19.0' })
        await rechazo(buscar(client, op.actor), 403, 'prohibido')
        await db.from('integraciones.iris_conector').where('id', 1).update({ contrato: '0.20.0' })
        await estado(buscar(client, op.actor), 200)
        const id = (await usuarioIris())!
        await quitarPermisoDeTokens(id, 'directorio.buscar')
        await estado(buscar(client, op.actor), 403)
    })

    test('9 · q igual al NIT o al CUI exacto no encuentra al cliente, y ninguna respuesta trae nit_cui', async ({
        client,
        assert,
    }) => {
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: await servidorPropio(), empresa_id: 1 }])
        const cui = `${Date.now()}`.padStart(13, '1').slice(-13)
        const nit = `${Date.now()}`.slice(-8) + 'K'
        const a = await clienteConServicio({ nombre: unico('Doc CUI'), nit_cui: cui })
        await clienteConServicio({ nombre: unico('Doc NIT'), nit_cui: nit })
        for (const q of [cui, nit]) {
            const r = await estado(buscar(client, op.actor, { q }), 200)
            assert.lengthOf(r.body().data, 0)
        }
        const ficha = await estado(
            client
                .post('/api/v1/directorio/clientes/leer')
                .bearerToken(iris)
                .header('X-Iris-Actor', op.actor)
                .json({
                    servidor_id: await servidorPropio(),
                    empresa_id: 1,
                    cliente_id: a,
                    nivel: 'servicios',
                }),
            200,
        )
        assert.notProperty(ficha.body().cliente, 'nit_cui')
        assert.notInclude(JSON.stringify(ficha.body()), cui)
    })

    test('teléfono y código: coincidencia exacta, primero que el nombre', async ({ client, assert }) => {
        const op = await operadorIris()
        await darAlcance(op.usuario.id, [{ servidor_id: await servidorPropio(), empresa_id: 1 }])
        const movil = `+502 5${String(Date.now()).slice(-3)}-${String(Date.now()).slice(-4)}`
        const t = await clienteConServicio({ nombre: unico('Telefono'), movil })
        const r = await estado(buscar(client, op.actor, { q: movil.replace(/\D/g, '').slice(-8) }), 200)
        assert.deepEqual(
            r.body().data.map((f: any) => [f.cliente_id, f.coincidencia]),
            [[t, 'telefono']],
        )
        const { codigo } = await db.from('core.clientes').where('id', t).first()
        const porCodigo = await estado(buscar(client, op.actor, { q: codigo.toLowerCase() }), 200)
        assert.equal(porCodigo.body().data[0].coincidencia, 'codigo')
        const fila = await db
            .from('audit.acciones')
            .where('accion', 'directorio.buscar')
            .where('resultado', 'ok')
            .orderBy('id', 'desc')
            .first()
        assert.equal(fila.entrada.tipo_q, 'codigo')
    })

    test('13 · tope por persona: la búsqueda 31 en un minuto es 429 con Retry-After y alcance persona; otra persona sigue', async ({
        client,
        assert,
    }) => {
        await encenderDirectorio({ busquedas_persona_minuto: 30 })
        const propio = await servidorPropio()
        const a = await operadorIris()
        const b = await operadorIris()
        await darAlcance(a.usuario.id, [{ servidor_id: propio, empresa_id: 1 }])
        await darAlcance(b.usuario.id, [{ servidor_id: propio, empresa_id: 1 }])
        // otra copia de la API ya contó 29 (el contador vive en Redis)
        const clave = claveLimite('directorio', 'busquedas', `iris:${a.actor}`)
        await redis().set(clave, '29', 'PX', 60_000)
        await estado(buscar(client, a.actor), 200)
        const r = await rechazo(buscar(client, a.actor), 429, 'limite_busquedas')
        assert.equal(r.body().extensions.alcance, 'persona')
        assert.isAtLeast(Number(r.header('retry-after')), 1)
        await estado(buscar(client, b.actor), 200)
        // tope del conector
        await encenderDirectorio({ busquedas_conector_minuto: 1 })
        await redis().del(clave)
        const c = await rechazo(buscar(client, b.actor), 429, 'limite_busquedas')
        assert.equal(c.body().extensions.alcance, 'conector')
    })

    test('17 · GET /directorio/servidores: solo el alcance, nivel efectivo y último estado sin llamar a nadie', async ({
        client,
        assert,
    }) => {
        const admin = await adminDirectorio()
        const sim = new DuenoSimulado('Sur')
        sim.nivel = 'basica'
        await sim.iniciar()
        try {
            const c = await estado(
                client
                    .post('/api/v1/directorio/conexiones')
                    .bearerToken(admin.token)
                    .json({ enlace: sim.enlace() }),
                201,
            )
            const otro = new DuenoSimulado('Fuera')
            await otro.iniciar()
            await estado(
                client
                    .post('/api/v1/directorio/conexiones')
                    .bearerToken(admin.token)
                    .json({ enlace: otro.enlace() }),
                201,
            )
            await otro.detener()
            const propio = await servidorPropio()
            const op = await operadorIris()
            await darAlcance(op.usuario.id, [
                { servidor_id: propio, empresa_id: 1, nivel: 'resultado' },
                { servidor_id: c.body().id, empresa_id: 1, nivel: 'servicios' },
            ])
            const antes = sim.peticiones.length
            const r = await estado(servidores(client, op.actor), 200)
            assert.equal(sim.peticiones.length, antes)
            assert.deepEqual(
                r.body().data.map((s: any) => [s.id, s.propio, s.nivel_maximo, s.estado]),
                [
                    [propio, true, 'resultado', null],
                    [c.body().id, false, 'basica', null],
                ],
            )
            // después de una búsqueda: el último estado
            await estado(buscar(client, op.actor), 200)
            const despues = await estado(servidores(client, op.actor), 200)
            assert.deepEqual(
                despues.body().data.map((s: any) => s.estado),
                ['ok', 'ok'],
            )
            // excluir el propio, y el tope de Iris (servicios) en el propio
            await db
                .table('core.directorio_alcance_opciones')
                .insert({ sujeto_tipo: 'usuario', sujeto_id: op.usuario.id, excluir_propio: true })
            const sinPropio = await estado(servidores(client, op.actor), 200)
            assert.deepEqual(
                sinPropio.body().data.map((s: any) => s.id),
                [c.body().id],
            )
            await db
                .from('core.directorio_alcance_opciones')
                .where({ sujeto_tipo: 'usuario', sujeto_id: op.usuario.id })
                .update({ excluir_propio: false })
            await db
                .from('core.directorio_alcances')
                .where({ sujeto_id: op.usuario.id, servidor_id: propio })
                .update({ nivel: 'servicios' })
            const tope = await estado(servidores(client, op.actor), 200)
            assert.equal(tope.body().data[0].nivel_maximo, 'servicios')
            // el panel también (persona = el usuario autenticado)
            const panel = await usuarioConRoles(['lectura'])
            await db
                .table('core.usuarios_roles')
                .insert({ usuario_id: panel.usuario.id, role_id: await rolBuscador() })
            await darAlcance(panel.usuario.id, [{ servidor_id: propio, empresa_id: 1, nivel: 'basica' }])
            const delPanel = await estado(
                client.get('/api/v1/directorio/servidores').bearerToken(panel.token),
                200,
            )
            assert.deepEqual(
                delPanel.body().data.map((s: any) => [s.id, s.nivel_maximo]),
                [[propio, 'basica']],
            )
        } finally {
            await sim.detener()
        }
    })
})

test.group('Directorio · administración, alcance por rol y usuario, migración y zonas', (group) => {
    group.each.setup(async () => {
        modoLaboratorio()
        await limpiarDirectorio()
        await encenderDirectorio()
    })
    group.teardown(async () => {
        await limpiarDirectorio()
        await soloEmpresaPrincipal()
    })

    test('nadie tiene directorio.buscar por defecto, ni admin; admin administra', async ({
        client,
        assert,
    }) => {
        const roles = await db
            .from('core.roles_permisos as rp')
            .join('core.permisos as p', 'p.id', 'rp.permiso_id')
            .join('core.roles as r', 'r.id', 'rp.role_id')
            .whereIn('r.nombre', ['admin', 'cajero', 'soporte', 'tecnico', 'contabilidad', 'lectura'])
            .whereIn('p.nombre', ['directorio.buscar', 'directorio.responder'])
        assert.lengthOf(roles, 0)
        const admin = await adminDirectorio()
        await estado(
            client.post('/api/v1/directorio/buscar').bearerToken(admin.token).json({ q: 'abc' }),
            403,
        )
        await estado(client.get('/api/v1/directorio/conexiones').bearerToken(admin.token), 200)
        // admin asigna `directorio.buscar` a un rol sin tenerlo (lo cubre `directorio.alcance`) y genera el token de Iris
        const rol = await estado(
            client
                .post('/api/v1/roles')
                .bearerToken(admin.token)
                .json({
                    nombre: unico('busca')
                        .replace(/[^a-z0-9_]/g, '_')
                        .toLowerCase(),
                    permisos: ['directorio.buscar'],
                }),
            201,
        )
        assert.include(rol.body().permisos, 'directorio.buscar')
        await estado(client.post('/api/v1/integraciones/iris/tokens').bearerToken(admin.token).json({}), 201)
        const cajero = await usuarioConRoles(['cajero'])
        await estado(client.get('/api/v1/directorio/conexiones').bearerToken(cajero.token), 403)
    })

    test('alcance por rol y por usuario: el usuario ajusta el rol, `ninguno` quita, versión 409', async ({
        client,
        assert,
    }) => {
        const admin = await adminDirectorio()
        const otra = await crearEmpresaFila()
        const propio = await servidorPropio()
        const rol = await rolBuscador()
        const persona = await usuarioConRoles(['lectura'])
        await db.table('core.usuarios_roles').insert({ usuario_id: persona.usuario.id, role_id: rol })
        await db.from('core.usuarios').where('id', persona.usuario.id).update({ alcance_global: true })
        const rolPut = await estado(
            client
                .put(`/api/v1/directorio/alcances/roles/${rol}`)
                .bearerToken(admin.token)
                .json({
                    excluir_propio: false,
                    pares: [
                        { servidor_id: propio, empresa_id: 1, nivel: 'basica' },
                        { servidor_id: propio, empresa_id: otra, nivel: 'servicios' },
                    ],
                    version: 0,
                }),
            200,
        )
        assert.equal(rolPut.body().version, 1)
        await estado(
            client
                .put(`/api/v1/directorio/alcances/roles/${rol}`)
                .bearerToken(admin.token)
                .json({ excluir_propio: false, pares: [], version: 0 }),
            409,
        )
        await estado(
            client
                .put(`/api/v1/directorio/alcances/roles/${rol}`)
                .bearerToken(admin.token)
                .json({
                    excluir_propio: false,
                    pares: [{ servidor_id: propio, empresa_id: 1, nivel: 'ninguno' }],
                    version: 1,
                }),
            422,
        )
        await estado(
            client
                .put(`/api/v1/directorio/alcances/usuarios/${persona.usuario.id}`)
                .bearerToken(admin.token)
                .json({
                    excluir_propio: null,
                    pares: [
                        { servidor_id: propio, empresa_id: 1, nivel: 'servicios' },
                        { servidor_id: propio, empresa_id: otra, nivel: 'ninguno' },
                    ],
                    version: 0,
                }),
            200,
        )
        const r = await estado(client.get('/api/v1/directorio/servidores').bearerToken(persona.token), 200)
        assert.deepEqual(
            r.body().data.map((s: any) => s.nivel_maximo),
            ['servicios'],
        )
        const nombre = unico('Ajuste')
        await clienteConServicio({ nombre }, 1)
        await clienteConServicio({ nombre }, otra)
        const b = await estado(
            client.post('/api/v1/directorio/buscar').bearerToken(persona.token).json({ q: nombre }),
            200,
        )
        assert.deepEqual(
            b.body().data.map((f: any) => f.empresa.id),
            [1],
        )
        // una empresa que el servidor no tiene
        await estado(
            client
                .put(`/api/v1/directorio/alcances/usuarios/${persona.usuario.id}`)
                .bearerToken(admin.token)
                .json({
                    excluir_propio: null,
                    pares: [{ servidor_id: propio, empresa_id: 999999, nivel: 'basica' }],
                    version: 1,
                }),
            422,
        )
        const cambios = await db
            .from('audit.cambios')
            .where('entidad_tipo', 'directorio_alcance_usuario')
            .where('entidad_id', persona.usuario.id)
        assert.isAbove(cambios.length, 0)
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'directorio.alcance_cambiado')
            .orderBy('id', 'desc')
            .first()
        assert.equal(evento.payload.usuario_id, persona.usuario.id)
    })

    test('migración 0.20.0: suma directorio.buscar a los tokens vigentes de Iris con su diff; idempotente', async ({
        assert,
    }) => {
        const vigente = await new GenerarTokenIris().execute({ nombre: unico('Iris') }, contextoPrueba())
        const id = (await usuarioIris())!
        await quitarPermisoDeTokens(id, 'directorio.buscar')
        const permisos = async () => {
            const fila = await db.from('core.tokens_api').where('id', vigente.datos.id).first()
            return fila.alcances.permisos as string[]
        }
        assert.notInclude(await permisos(), 'directorio.buscar')
        const antes = await diffsToken(vigente.datos.id)
        const migrar = () =>
            db.transaction((trx) => new MigracionPermisosIris0200(trx, 'permisos_iris_0200', false).execUp())
        await migrar()
        assert.include(await permisos(), 'directorio.buscar')
        const despues = await diffsToken(vigente.datos.id)
        assert.equal(despues, antes + 1)
        await migrar()
        const otra = await diffsToken(vigente.datos.id)
        assert.equal(otra, despues)
    })

    test('zonas: municipio opcional en la API y `catalogo.cambiado` con campos municipio', async ({
        client,
        assert,
    }) => {
        const admin = await adminDirectorio()
        const creada = await estado(
            client
                .post('/api/v1/zonas')
                .bearerToken(admin.token)
                .json({ nombre: unico('Zona'), municipio: 'Escuintla' }),
            201,
        )
        assert.equal(creada.body().municipio, 'Escuintla')
        const editada = await estado(
            client.put(`/api/v1/zonas/${creada.body().id}`).bearerToken(admin.token).json({
                nombre: creada.body().nombre,
                municipio: 'Masagua',
                version: creada.body().version,
            }),
            200,
        )
        assert.equal(editada.body().municipio, 'Masagua')
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'catalogo.cambiado')
            .orderBy('id', 'desc')
            .first()
        assert.deepEqual(evento.payload.campos, ['municipio'])
        assert.equal(evento.payload.id, creada.body().id)
    })

    test('ajustes y conexiones: encender, probar y dar de baja; nunca credenciales en la vista ni en la auditoría', async ({
        client,
        assert,
    }) => {
        const admin = await adminDirectorio()
        const ajustes = await estado(client.get('/api/v1/directorio/ajustes').bearerToken(admin.token), 200)
        const puesto = await estado(
            client
                .put('/api/v1/directorio/ajustes')
                .bearerToken(admin.token)
                .json({ activo: false, nombre_servidor: 'Norte', version: ajustes.body().version }),
            200,
        )
        assert.include(puesto.body(), { activo: false, nombre_servidor: 'Norte' })
        const sim = new DuenoSimulado('Sur')
        await sim.iniciar()
        try {
            const c = await estado(
                client
                    .post('/api/v1/directorio/conexiones')
                    .bearerToken(admin.token)
                    .json({ enlace: sim.enlace() }),
                201,
            )
            assert.include(c.body(), {
                credencial: '***',
                secreto_firma: '***',
                servidor_uid: sim.uid,
                nombre: 'Sur',
            })
            sim.modo = 'revocada'
            const p1 = await estado(
                client.post(`/api/v1/directorio/conexiones/${c.body().id}/probar`).bearerToken(admin.token),
                200,
            )
            assert.include(p1.body(), { estado: 'sin_acceso', motivo: 'credencial_revocada' })
            sim.modo = 'ok'
            const p2 = await estado(
                client.post(`/api/v1/directorio/conexiones/${c.body().id}/probar`).bearerToken(admin.token),
                200,
            )
            assert.include(p2.body(), { estado: 'ok' })
            assert.isNull(p2.body().servidor.sin_acceso_motivo)
            const baja = await estado(
                client.post(`/api/v1/directorio/conexiones/${c.body().id}/baja`).bearerToken(admin.token),
                200,
            )
            assert.isNotNull(baja.body().dado_de_baja_en)
            assert.isTrue(sim.peticiones.some((p) => p.ruta === '/conexion/revocar' && p.firmaValida))
            const filas = JSON.stringify(
                await db
                    .from('audit.acciones')
                    .where('accion', 'like', 'directorio.%')
                    .orderBy('id', 'desc')
                    .limit(20),
            )
            const cambios = JSON.stringify(
                await db
                    .from('audit.cambios')
                    .where('entidad_tipo', 'directorio_servidor')
                    .orderBy('id', 'desc')
                    .limit(20),
            )
            for (const secreto of [sim.credencial, sim.secreto]) {
                assert.notInclude(filas, secreto)
                assert.notInclude(cambios, secreto)
            }
        } finally {
            await sim.detener()
        }
    })
})
