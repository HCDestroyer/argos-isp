import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'
import db from '@adonisjs/lucid/services/db'
import { cifrar } from '#shared/cifrado'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEscenarioRouter } from '#tests/core/fabricas'
import { NodoSimulado, conectorListoEn, empresaNueva } from '#tests/integraciones/nodo_simulado'
import GenerarTokenIris from '#core/actions/generar_token_iris'
import { usuarioIris } from '#core/integraciones_iris'
import { procesarClaveNodo } from '#integraciones/nodo/envios'
import { procesarAprovisionamiento } from '#integraciones/equipos/cola'
import { payloadParaIris } from '#integraciones/iris/envios'
import { origenContrasenaIptv } from '#core/iptv'

/**
 * Paso Nodo de la activación de la instalación desde Iris (contrato Iris 0.17.0 §12.2,
 * `contratos/nodo-iptv.md` §7; N-A6): `aprovisionar` con `iptv { usuario?, contrasena? }`, el alta a Nodo
 * por la cola de A6 y el resultado leído de esos envíos (`listo`, `nodo_rechazo`, `nodo_no_disponible`),
 * el reintento solo del paso Nodo y la contraseña fuera del webhook, el outbox y la auditoría.
 */

let A = 0
const UUID = () => `iris:aprovisionar:${unico('o')}:1`

async function fijarConectorIris(contrato: string | null) {
    await db.from('integraciones.iris_conector').delete()
    if (contrato === null) return
    await db.table('integraciones.iris_conector').insert({
        id: 1,
        activo: true,
        url_base: 'http://127.0.0.1:9',
        token_cifrado: cifrar(`iris_pat_${'Qw7Er6Ty'.repeat(4)}`),
        contrato,
        vinculos_cargados: 0,
        vinculos_cargados_en: new Date(),
    })
}

async function tokenIris(empresas: number[]) {
    const { token } = await new GenerarTokenIris().execute({ nombre: unico('Iris') }, contextoPrueba())
    const id = (await usuarioIris())!
    await db.from('core.usuarios').where('id', id).update({ activo: true, alcance_global: false })
    await db.from('core.usuarios_empresas').where('usuario_id', id).delete()
    for (const empresaId of empresas) {
        await db.table('core.usuarios_empresas').insert({ usuario_id: id, empresa_id: empresaId })
    }
    return token
}

function macUnica() {
    const h = randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
    return h.match(/.{2}/g)!.join(':')
}

const cpe = (extra: Record<string, unknown> = {}) => ({
    equipo: { tipo: 'cpe_wireless', serie: null, mac: macUnica(), unidad_id: null, modelo: 'LiteBeam 5AC' },
    wireless: { ap: 'AP-Norte', sector: 'S2' },
    wifi: null,
    origen_tipo: 'iris_orden',
    origen_id: unico('orden'),
    ...extra,
})

async function estadoServicio(servicioId: number): Promise<string> {
    const fila = await db.from('core.servicios').where('id', servicioId).first()
    return fila.estado
}

async function usuarioTv(servicioId: number): Promise<string> {
    const fila = await db.from('core.servicios_iptv').where('servicio_id', servicioId).first()
    return fila.usuario
}

async function evento(servicioId: number, nombre: string) {
    const eventos = await outboxDe(servicioId)
    return eventos.find((e) => e.evento === nombre)!
}

const codigo = (cuerpo: { type: string }) => cuerpo.type.split(':').pop()

async function outboxDe(servicioId: number) {
    return (await db
        .from('audit.outbox')
        .whereRaw(`payload->>'servicio_id' = ?`, [String(servicioId)])
        .orderBy('id')) as Array<{ evento: string; payload: Record<string, any> }>
}

async function textoAuditoria(servicioId: number, aprovisionamientos: number[] = []) {
    const acciones = await db
        .from('audit.acciones')
        .where((q) =>
            q
                .where({ entidad_tipo: 'servicio', entidad_id: servicioId })
                .orWhere((w) =>
                    w.where('entidad_tipo', 'aprovisionamiento').whereIn('entidad_id', aprovisionamientos),
                ),
        )
    const cambios = await db.from('audit.cambios').where({ entidad_tipo: 'servicio', entidad_id: servicioId })
    return JSON.stringify([acciones, cambios])
}

test.group('Iris 0.17.0 · paso Nodo en la activación (N-A6)', (group) => {
    const nodo = new NodoSimulado()
    let admin = ''
    let iris = ''
    let routerId = 0
    let planId = 0

    group.setup(async () => {
        process.env.NODO_PERMITIR_HTTP = 'true'
        process.env.NODO_SIN_COLA = 'true'
        process.env.EQUIPOS_SIN_COLA = 'true'
        await nodo.iniciar()
        A = await empresaNueva(unico('TV Iris'))
        const usuarioAdmin = await usuarioConRoles(['admin'])
        admin = usuarioAdmin.token
        const escenario = await crearEscenarioRouter()
        routerId = escenario.routerId
        await conectorListoEn(A, nodo.url)
        return async () => {
            await nodo.detener()
            await db.from('integraciones.nodo_conectores').where('empresa_id', A).delete()
            await db.from('integraciones.iris_conector').delete()
            await soloEmpresaPrincipal()
            delete process.env.NODO_SIN_COLA
            delete process.env.NODO_PERMITIR_HTTP
            delete process.env.EQUIPOS_SIN_COLA
        }
    })
    group.each.setup(async () => {
        nodo.limpiar()
        await fijarConectorIris(null)
    })

    /** Plan IPTV sincronizado con Nodo (una vez) y token de Iris con la empresa A. */
    async function preparar(client: any) {
        if (!planId) {
            const r = await estado(
                client
                    .post('/api/v1/planes')
                    .bearerToken(admin)
                    .json({
                        nombre: unico('TV'),
                        precio: '90.00',
                        bajada_kbps: 10000,
                        subida_kbps: 2000,
                        bajada_limitada_kbps: 1000,
                        subida_limitada_kbps: 500,
                        tipo_servicio: 'iptv',
                        pantallas: 2,
                        grupos: ['g-basico'],
                        global: true,
                    }),
                201,
            )
            planId = r.body().id
            nodo.responder(`PUT /integracion/paquetes/${planId}`, () => ({ status: 200, cuerpo: {} }))
            await procesarClaveNodo(A, `plan:${planId}`)
        }
        iris = await tokenIris([A])
    }

    /**
     * Servicio con IPTV pendiente de instalación como lo deja una venta de Iris: el alta a Nodo con las
     * credenciales generadas por Argos ya salió y Nodo la aceptó.
     */
    async function servicioPendiente(client: any, nombre = 'Ana Morales') {
        const clienteId = await crearClienteFila({ nombre, telefono: '5555-0101' })
        const r = await estado(
            client.post('/api/v1/servicios').bearerToken(admin).header('X-Empresa-Id', String(A)).json({
                plantilla_facturacion_id: null,
                cliente_id: clienteId,
                empresa_id: A,
                router_id: routerId,
                plan_id: planId,
            }),
            201,
        )
        const servicioId = r.body().id as number
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 200, cuerpo: {} }))
        await procesarClaveNodo(A, `servicio:${servicioId}`)
        await db
            .from('core.servicios')
            .where('id', servicioId)
            .update({ estado: 'pendiente_instalacion', instalado_en: null })
        await db
            .from('core.servicios_iptv')
            .where('servicio_id', servicioId)
            .update({ estado_nodo: 'pendiente' })
        nodo.limpiar()
        return servicioId
    }

    function aprovisionar(client: any, servicioId: number, cuerpo: Record<string, unknown>, clave = UUID()) {
        return client
            .post(`/api/v1/servicios/${servicioId}/aprovisionar`)
            .bearerToken(iris)
            .header('X-Iris-Actor', 'usuario:57')
            .header('Idempotency-Key', clave)
            .json(cuerpo)
    }

    async function entregarANodo(servicioId: number) {
        await procesarClaveNodo(A, `servicio:${servicioId}`)
    }

    test('con credenciales de Iris: alta a Nodo, listo con el bloque iptv y la contraseña en ningún lado', async ({
        client,
        assert,
    }) => {
        await preparar(client)
        const servicioId = await servicioPendiente(client)
        const CLAVE = 'Tv!Secreta-9137'
        const usuario = unico('tv')
            .toLowerCase()
            .replace(/[^a-z0-9._-]/g, '')
            .slice(0, 30)
        const r = await estado(
            aprovisionar(client, servicioId, cpe({ iptv: { usuario, contrasena: CLAVE } })),
            202,
        )
        const id = r.body().aprovisionamiento_id as number

        // activa y deja encolada el alta: el aprovisionamiento sigue en_proceso esperando a Nodo
        assert.equal(await procesarAprovisionamiento(id), 'en_proceso')
        assert.equal(await estadoServicio(servicioId), 'activo')
        const fila = await db.from('integraciones.aprovisionamientos').where('id', id).first()
        assert.equal(fila.estado, 'en_proceso')
        assert.isNull(fila.iptv_contrasena_cifrada)
        assert.isAtLeast(fila.iptv.envios.length, 1)
        assert.equal(await procesarAprovisionamiento(id), 'esperando_nodo')

        // Nodo ya tenía el alta con las credenciales generadas: restablecer + PUT completo
        nodo.responder(`POST /integracion/abonados/${servicioId}/credenciales`, () => ({
            status: 200,
            cuerpo: {},
        }))
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 200, cuerpo: {} }))
        await entregarANodo(servicioId)
        const credenciales = nodo.de(`POST /integracion/abonados/${servicioId}/credenciales`)
        assert.lengthOf(credenciales, 1)
        assert.containsSubset(credenciales[0]!.json, { usuario, contrasena: CLAVE })
        const put = nodo.de(`PUT /integracion/abonados/${servicioId}`)
        assert.lengthOf(put, 1)
        assert.equal(put[0]!.json.estado, 'activo')

        assert.equal(await procesarAprovisionamiento(id), 'listo')
        const listo = await db.from('integraciones.aprovisionamientos').where('id', id).first()
        assert.equal(listo.estado, 'listo')
        assert.deepInclude(listo.pasos, { paso: 'iptv', estado: 'hecho', en: listo.pasos.at(-1).en })
        const eventos = await outboxDe(servicioId)
        const aprovisionada = eventos.find((e) => e.evento === 'instalacion.aprovisionada')!
        assert.containsSubset(aprovisionada.payload.iptv, { usuario, estado: 'activo', equipos: [] })
        assert.equal(aprovisionada.payload.tipo, 'instalacion')
        const webhook = await payloadParaIris('instalacion.aprovisionada', aprovisionada.payload)
        assert.deepEqual((webhook!.payload as any).iptv, { usuario, estado: 'activo', equipos: [] })
        assert.equal((webhook!.payload as any).tipo, 'instalacion')
        assert.isTrue(eventos.some((e) => e.evento === 'servicio.config_cambiada'))

        // GET del aprovisionamiento: bloque iptv sin contraseña
        const visto = await estado(
            client
                .get(`/api/v1/aprovisionamientos/${id}`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57'),
            200,
        )
        assert.containsSubset(visto.body(), { tipo: 'instalacion', codigo_nodo: null, iptv: { usuario } })

        // la contraseña: cifrada en servicios_iptv, `***` en la cola y nunca en outbox, webhook ni auditoría
        const tv = await db.from('core.servicios_iptv').where('servicio_id', servicioId).first()
        // la contraseña la escribió el técnico en Iris: origen `iris`, visible en la ficha
        assert.equal(tv.origen_contrasena, 'iris')
        assert.equal(await origenContrasenaIptv(db.connection(), servicioId), 'iris')
        const ficha = await estado(
            client
                .get(`/api/v1/servicios/${servicioId}/iptv`)
                .bearerToken(admin)
                .header('X-Empresa-Id', String(A)),
            200,
        )
        assert.equal(ficha.body().origen_contrasena, 'iris')
        assert.equal(tv.usuario, usuario)
        assert.notInclude(tv.contrasena_cifrada, CLAVE)
        const cola = await db.from('integraciones.nodo_envios').where('servicio_id', servicioId)
        assert.notInclude(JSON.stringify(cola), CLAVE)
        assert.notInclude(JSON.stringify(eventos), CLAVE)
        assert.notInclude(JSON.stringify(webhook), CLAVE)
        assert.notInclude(JSON.stringify(visto.body()), CLAVE)
        const auditoria = await textoAuditoria(servicioId, [id])
        assert.notInclude(auditoria, CLAVE)
        const accion = await db
            .from('audit.acciones')
            .where('accion', 'servicios.aprovisionar')
            .orderBy('id', 'desc')
            .first()
        assert.equal(accion.entrada.iptv.contrasena, '***')
        assert.equal(accion.entrada.iptv.usuario, usuario)
    })

    test('sin credenciales (Iris ≥ 0.17.0): paso Nodo con las de Argos; un Iris anterior sigue igual', async ({
        client,
        assert,
    }) => {
        await preparar(client)
        // Iris 0.16.x sin `iptv`: sin paso Nodo, listo al activar como antes
        await fijarConectorIris('0.16.1')
        const viejo = await servicioPendiente(client, 'Luis Pérez')
        const r1 = await estado(aprovisionar(client, viejo, cpe()), 202)
        assert.equal(await procesarAprovisionamiento(r1.body().aprovisionamiento_id), 'listo')
        const f1 = await db
            .from('integraciones.aprovisionamientos')
            .where('id', r1.body().aprovisionamiento_id)
            .first()
        assert.isNull(f1.iptv)
        assert.notInclude(
            f1.pasos.map((p: any) => p.paso),
            'iptv',
        )
        const ev1 = await evento(viejo, 'instalacion.aprovisionada')
        assert.notProperty(ev1.payload, 'iptv')

        // Iris 0.17.0 sin `iptv`: paso Nodo con el usuario que generó Argos (alta ya entregada: solo el PUT)
        await fijarConectorIris('0.17.0')
        const servicioId = await servicioPendiente(client, 'Marta Gómez')
        const generado = await usuarioTv(servicioId)
        const r = await estado(aprovisionar(client, servicioId, cpe()), 202)
        const id = r.body().aprovisionamiento_id as number
        assert.equal(await procesarAprovisionamiento(id), 'en_proceso')
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 200, cuerpo: {} }))
        await entregarANodo(servicioId)
        assert.lengthOf(nodo.de(`POST /integracion/abonados/${servicioId}/credenciales`), 0)
        const put = nodo.de(`PUT /integracion/abonados/${servicioId}`)
        assert.lengthOf(put, 1)
        assert.notProperty(put[0]!.json, 'credenciales')
        assert.equal(await procesarAprovisionamiento(id), 'listo')
        const ev = await evento(servicioId, 'instalacion.aprovisionada')
        assert.equal(ev.payload.iptv.usuario, generado)
        // sin contraseña de Iris el origen sigue siendo `argos` (con `entrega_credenciales: iris` la manda Argos)
        assert.equal(await origenContrasenaIptv(db.connection(), servicioId), 'argos')
        assert.isUndefined(await evento(servicioId, 'servicio.config_cambiada'))
    })

    test('validación: credenciales_invalidas, usuario ocupado, servicio_sin_iptv y clave_reutilizada', async ({
        client,
        assert,
    }) => {
        await preparar(client)
        const otro = await servicioPendiente(client, 'Carlos Ruiz')
        const tomado = await usuarioTv(otro)
        const servicioId = await servicioPendiente(client, 'Sofía Díaz')

        const formato = await estado(
            aprovisionar(client, servicioId, cpe({ iptv: { usuario: 'AB', contrasena: 'corta' } })),
            422,
        )
        assert.equal(codigo(formato.body()), 'credenciales_invalidas')
        assert.sameMembers(
            formato.body().errors.map((e: any) => e.field),
            ['iptv.usuario', 'iptv.contrasena'],
        )
        assert.notInclude(JSON.stringify(formato.body()), 'corta')

        const ocupado = await estado(
            aprovisionar(client, servicioId, cpe({ iptv: { usuario: tomado } })),
            422,
        )
        assert.equal(codigo(ocupado.body()), 'iptv_usuario_ocupado')
        assert.equal(ocupado.body().errors[0].field, 'iptv.usuario')

        // la misma clave con otras credenciales: 409 clave_reutilizada; con el mismo cuerpo, la misma respuesta
        const clave = UUID()
        const cuerpo: Record<string, any> = cpe({
            iptv: { usuario: unico('sofia').toLowerCase().slice(0, 30), contrasena: 'Primera-123' },
        })
        const primera = await estado(aprovisionar(client, servicioId, cuerpo, clave), 202)
        const repetida = await estado(aprovisionar(client, servicioId, cuerpo, clave), 202)
        assert.equal(repetida.body().aprovisionamiento_id, primera.body().aprovisionamiento_id)
        const otra = await estado(
            aprovisionar(
                client,
                servicioId,
                { ...cuerpo, iptv: { ...cuerpo.iptv, contrasena: 'Segunda-456' } },
                clave,
            ),
            409,
        )
        assert.equal(codigo(otra.body()), 'clave_reutilizada')
        // sin `iptv` en el cuerpo, la regla de siempre (§3.1): 422 idempotency_key_reutilizada
        const clave2 = UUID()
        const sinTv = await servicioPendiente(client, 'Pedro Sol')
        await estado(aprovisionar(client, sinTv, cpe(), clave2), 202)
        const r422 = await estado(aprovisionar(client, sinTv, cpe(), clave2), 422)
        assert.equal(codigo(r422.body()), 'idempotency_key_reutilizada')

        // `iptv` a un servicio sin IPTV: 422 servicio_sin_iptv
        const internet = await estado(
            client
                .post('/api/v1/planes')
                .bearerToken(admin)
                .json({
                    nombre: unico('Internet'),
                    precio: '150.00',
                    bajada_kbps: 10000,
                    subida_kbps: 2000,
                    bajada_limitada_kbps: 1000,
                    subida_limitada_kbps: 500,
                    global: true,
                }),
            201,
        )
        await db
            .from('core.servicios')
            .where('id', sinTv)
            .update({ plan_id: internet.body().id, tipo_servicio: 'internet' })
        await db.from('integraciones.aprovisionamientos').where('servicio_id', sinTv).delete()
        const sinIptv = await estado(
            aprovisionar(client, sinTv, cpe({ iptv: { usuario: 'pedro.sol' } })),
            422,
        )
        assert.equal(codigo(sinIptv.body()), 'servicio_sin_iptv')
    })

    test('Nodo caído: nodo_no_disponible reintentable y reintento solo del paso Nodo, sin repetir la activación', async ({
        client,
        assert,
    }) => {
        await preparar(client)
        const servicioId = await servicioPendiente(client, 'Elena Paz')
        const r = await estado(aprovisionar(client, servicioId, cpe({ iptv: {} })), 202)
        const id = r.body().aprovisionamiento_id as number
        assert.equal(await procesarAprovisionamiento(id), 'en_proceso')
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 503, cuerpo: {} }))
        await entregarANodo(servicioId)
        assert.equal(await procesarAprovisionamiento(id), 'esperando_nodo')
        // pasan los 10 min de §12.2 sin respuesta buena
        const fila = await db.from('integraciones.aprovisionamientos').where('id', id).first()
        await db
            .from('integraciones.aprovisionamientos')
            .where('id', id)
            .update({
                iptv: JSON.stringify({
                    ...fila.iptv,
                    desde: new Date(Date.now() - 11 * 60_000).toISOString(),
                }),
            })
        assert.equal(await procesarAprovisionamiento(id), 'fallido')
        const fallido = await db.from('integraciones.aprovisionamientos').where('id', id).first()
        assert.containsSubset(fallido, { estado: 'fallido', causa: 'nodo_no_disponible', reintentable: true })
        assert.equal(await estadoServicio(servicioId), 'activo')
        const evFallida = await evento(servicioId, 'instalacion.fallida')
        assert.containsSubset(evFallida.payload, { causa: 'nodo_no_disponible', reintentable: true })
        const webhook = await payloadParaIris('instalacion.fallida', evFallida.payload)
        assert.equal((webhook!.payload as any).causa, 'nodo_no_disponible')

        // un aprovisionar nuevo ya no sirve (servicio activo); el reintento solo del paso Nodo sí
        const comodatos = await db
            .from('audit.acciones')
            .where('accion', 'servicios.activar_instalacion')
            .where({ entidad_id: servicioId })
            .count('* as n')
        const reintentar = (
            cuerpo: Record<string, unknown>,
            clave = `iris:aprovisionar-iptv:${unico('o')}:2`,
        ) =>
            client
                .post(`/api/v1/aprovisionamientos/${id}/reintentar-iptv`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', clave)
                .json(cuerpo)
        nodo.limpiar()
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 200, cuerpo: {} }))
        const clave = `iris:aprovisionar-iptv:${unico('o')}:2`
        const re = await estado(reintentar({}, clave), 202)
        assert.equal(re.body().estado, 'en_proceso')
        const nuevo = re.body().aprovisionamiento_id as number
        assert.notEqual(nuevo, id)
        // otro reintento mientras este sigue: 409 aprovisionamiento_en_curso
        const enCurso = await estado(reintentar({}), 409)
        assert.equal(codigo(enCurso.body()), 'aprovisionamiento_en_curso')
        await entregarANodo(servicioId)
        // el envío viejo (503) salió ya, sin esperar su reintento, y luego el del reintento
        assert.isAtLeast(nodo.de(`PUT /integracion/abonados/${servicioId}`).length, 1)
        assert.equal(await procesarAprovisionamiento(nuevo), 'listo')
        const f = await db.from('integraciones.aprovisionamientos').where('id', nuevo).first()
        assert.containsSubset(f, { tipo: 'iptv', estado: 'listo' })
        assert.deepEqual(
            f.pasos.map((p: any) => [p.paso, p.estado]),
            [
                ['ip', 'no_aplica'],
                ['equipo', 'no_aplica'],
                ['wifi', 'no_aplica'],
                ['activacion', 'no_aplica'],
                ['iptv', 'hecho'],
            ],
        )
        // no se volvió a activar ni hubo otro comodato
        const despues = await db
            .from('audit.acciones')
            .where('accion', 'servicios.activar_instalacion')
            .where({ entidad_id: servicioId })
            .count('* as n')
        assert.equal(Number(despues[0].n), Number(comodatos[0].n))
        const todos = await outboxDe(servicioId)
        const evs = todos.filter((e) => e.evento === 'instalacion.aprovisionada')
        assert.lengthOf(evs, 1)
        assert.equal(evs[0]!.payload.aprovisionamiento_id, nuevo)
        assert.equal(evs[0]!.payload.tipo, 'iptv')
        const webhookIptv = await payloadParaIris('instalacion.aprovisionada', evs[0]!.payload)
        assert.equal((webhookIptv!.payload as any).tipo, 'iptv')
        assert.equal(evFallida.payload.tipo, 'instalacion')
        // repetir la misma clave: 200 con el estado final
        const replay = await estado(reintentar({}, clave), 200)
        assert.equal(replay.body().estado, 'listo')
        // el original ya no es reintentable por esta vía si el paso no falló: 409
        const r409 = await estado(
            client
                .post(`/api/v1/aprovisionamientos/${nuevo}/reintentar-iptv`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', UUID())
                .json({}),
            409,
        )
        assert.equal(codigo(r409.body()), 'reintento_iptv_no_aplica')
    })

    test('Nodo rechaza: nodo_rechazo definitiva con el code de Nodo; el reintento con otro usuario sale bien', async ({
        client,
        assert,
    }) => {
        await preparar(client)
        const servicioId = await servicioPendiente(client, 'Raúl Lima')
        const r = await estado(
            aprovisionar(
                client,
                servicioId,
                cpe({ iptv: { usuario: unico('raul').toLowerCase().slice(0, 30) } }),
            ),
            202,
        )
        const id = r.body().aprovisionamiento_id as number
        assert.equal(await procesarAprovisionamiento(id), 'en_proceso')
        nodo.responder(`POST /integracion/abonados/${servicioId}/credenciales`, () => ({
            status: 422,
            cuerpo: { type: 'about:blank', title: 'Ocupado', status: 422, code: 'iptv_usuario_ocupado' },
        }))
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 200, cuerpo: {} }))
        await entregarANodo(servicioId)
        assert.equal(await procesarAprovisionamiento(id), 'fallido')
        const f = await db.from('integraciones.aprovisionamientos').where('id', id).first()
        assert.containsSubset(f, {
            estado: 'fallido',
            causa: 'nodo_rechazo',
            reintentable: false,
            codigo_nodo: 'iptv_usuario_ocupado',
        })
        const ev = await evento(servicioId, 'instalacion.fallida')
        const webhook = await payloadParaIris('instalacion.fallida', ev.payload)
        assert.containsSubset(webhook!.payload, {
            causa: 'nodo_rechazo',
            codigo_nodo: 'iptv_usuario_ocupado',
        })

        nodo.limpiar()
        nodo.responder(`POST /integracion/abonados/${servicioId}/credenciales`, () => ({
            status: 200,
            cuerpo: {},
        }))
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 200, cuerpo: {} }))
        const otroUsuario = unico('raul2').toLowerCase().slice(0, 30)
        const re = await estado(
            client
                .post(`/api/v1/aprovisionamientos/${id}/reintentar-iptv`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar-iptv:${unico('o')}:2`)
                .json({ iptv: { usuario: otroUsuario, contrasena: 'Nueva-Clave-77' } }),
            202,
        )
        await entregarANodo(servicioId)
        assert.containsSubset(nodo.de(`POST /integracion/abonados/${servicioId}/credenciales`)[0]!.json, {
            usuario: otroUsuario,
        })
        assert.equal(await procesarAprovisionamiento(re.body().aprovisionamiento_id), 'listo')
        assert.notInclude(JSON.stringify(await outboxDe(servicioId)), 'Nueva-Clave-77')
        assert.notInclude(
            await textoAuditoria(servicioId, [id, re.body().aprovisionamiento_id]),
            'Nueva-Clave-77',
        )
    })

    test('activar-instalacion con iptv guarda las credenciales y encola el alta completa', async ({
        client,
        assert,
    }) => {
        await preparar(client)
        const servicioId = await servicioPendiente(client, 'Nora Ríos')
        const usuario = unico('nora').toLowerCase().slice(0, 30)
        const r = await estado(
            client
                .post(`/api/v1/servicios/${servicioId}/activar-instalacion`)
                .bearerToken(admin)
                .header('Idempotency-Key', unico('k'))
                .json({ iptv: { usuario, contrasena: 'Clave-De-Nora-1' } }),
            200,
        )
        assert.equal(r.body().estado, 'activo')
        assert.notInclude(JSON.stringify(r.body()), 'Clave-De-Nora-1')
        // desde el panel: aprovisionamiento del paso Nodo `argos_panel` (sin webhooks a Iris), origen `argos`
        const panel = await db
            .from('integraciones.aprovisionamientos')
            .where('id', r.body().aprovisionamiento_id)
            .first()
        assert.containsSubset(panel, { tipo: 'iptv', origen_tipo: 'argos_panel', estado: 'en_proceso' })
        assert.equal(await origenContrasenaIptv(db.connection(), servicioId), 'argos')
        const cola = await db
            .from('integraciones.nodo_envios')
            .where('servicio_id', servicioId)
            .where('estado', 'pendiente')
            .orderBy('id')
        assert.deepEqual(
            cola.map((e) => e.operacion),
            ['abonado_credenciales', 'abonado_guardar'],
        )
        assert.equal(await usuarioTv(servicioId), usuario)
        assert.notInclude(await textoAuditoria(servicioId), 'Clave-De-Nora-1')
    })

    test('activar-instalacion desde Iris con iptv: aprovisionamiento tipo iptv, su instalacion.* y reintento', async ({
        client,
        assert,
    }) => {
        await preparar(client)
        const servicioId = await servicioPendiente(client, 'Olga Vega')
        const usuario = unico('olga').toLowerCase().slice(0, 30)
        const r = await estado(
            client
                .post(`/api/v1/servicios/${servicioId}/activar-instalacion`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:instalacion:${unico('o')}`)
                .json({
                    origen_tipo: 'iris_orden',
                    origen_id: '7788',
                    iptv: { usuario, contrasena: 'Clave-De-Olga-2' },
                }),
            200,
        )
        assert.equal(r.body().estado, 'activo')
        const id = r.body().aprovisionamiento_id as number
        assert.isNumber(id)
        const fila = await db.from('integraciones.aprovisionamientos').where('id', id).first()
        assert.containsSubset(fila, {
            tipo: 'iptv',
            origen_tipo: 'iris_orden',
            origen_id: '7788',
            estado: 'en_proceso',
        })
        assert.equal(await origenContrasenaIptv(db.connection(), servicioId), 'iris')

        // Nodo rechaza: instalacion.fallida tipo iptv y el reintento solo del paso sale bien
        nodo.responder(`POST /integracion/abonados/${servicioId}/credenciales`, () => ({
            status: 422,
            cuerpo: { type: 'about:blank', title: 'Rechazo', status: 422, code: 'abonado_invalido' },
        }))
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 200, cuerpo: {} }))
        await entregarANodo(servicioId)
        assert.equal(await procesarAprovisionamiento(id), 'fallido')
        const fallida = await evento(servicioId, 'instalacion.fallida')
        assert.containsSubset(fallida.payload, {
            aprovisionamiento_id: id,
            tipo: 'iptv',
            causa: 'nodo_rechazo',
        })
        const webhook = await payloadParaIris('instalacion.fallida', fallida.payload)
        assert.containsSubset(webhook!.payload, {
            tipo: 'iptv',
            codigo_nodo: 'abonado_invalido',
            origen_id: '7788',
        })

        nodo.limpiar()
        nodo.responder(`POST /integracion/abonados/${servicioId}/credenciales`, () => ({
            status: 200,
            cuerpo: {},
        }))
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 200, cuerpo: {} }))
        const re = await estado(
            client
                .post(`/api/v1/aprovisionamientos/${id}/reintentar-iptv`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar-iptv:${unico('o')}:2`)
                .json({ iptv: { contrasena: 'Clave-De-Olga-3' } }),
            202,
        )
        await entregarANodo(servicioId)
        assert.equal(await procesarAprovisionamiento(re.body().aprovisionamiento_id), 'listo')
        const lista = await evento(servicioId, 'instalacion.aprovisionada')
        assert.containsSubset(lista.payload, { tipo: 'iptv', iptv: { usuario } })
        const todo = JSON.stringify(await outboxDe(servicioId))
        assert.notInclude(todo, 'Clave-De-Olga-2')
        assert.notInclude(todo, 'Clave-De-Olga-3')
        assert.notInclude(
            await textoAuditoria(servicioId, [id, re.body().aprovisionamiento_id]),
            'Clave-De-Olga',
        )
    })

    test('reintentar-iptv sin contraseña reusa la de Iris: no genera otra y origen_contrasena sigue en iris', async ({
        client,
        assert,
    }) => {
        await preparar(client)
        const servicioId = await servicioPendiente(client, 'Iván Soto')
        const CLAVE = 'Clave-Ivan-55'
        const r = await estado(aprovisionar(client, servicioId, cpe({ iptv: { contrasena: CLAVE } })), 202)
        const id = r.body().aprovisionamiento_id as number
        assert.equal(await procesarAprovisionamiento(id), 'en_proceso')
        nodo.responder(`POST /integracion/abonados/${servicioId}/credenciales`, () => ({
            status: 503,
            cuerpo: {},
        }))
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 503, cuerpo: {} }))
        await entregarANodo(servicioId)
        const fila = await db.from('integraciones.aprovisionamientos').where('id', id).first()
        await db
            .from('integraciones.aprovisionamientos')
            .where('id', id)
            .update({
                iptv: JSON.stringify({
                    ...fila.iptv,
                    desde: new Date(Date.now() - 11 * 60_000).toISOString(),
                }),
            })
        assert.equal(await procesarAprovisionamiento(id), 'fallido')
        const antes = await db.from('core.servicios_iptv').where('servicio_id', servicioId).first()
        assert.equal(antes.origen_contrasena, 'iris')

        const reintentar = (cuerpo: Record<string, unknown>) =>
            client
                .post(`/api/v1/aprovisionamientos/${id}/reintentar-iptv`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar-iptv:${unico('o')}:2`)
                .json(cuerpo)
        // primero `{}` (falla otra vez por Nodo) y luego `{ iptv: { usuario } }`: nunca otra contraseña
        nodo.limpiar()
        nodo.responder(`POST /integracion/abonados/${servicioId}/credenciales`, () => ({
            status: 200,
            cuerpo: {},
        }))
        nodo.responder(`PUT /integracion/abonados/${servicioId}`, () => ({ status: 200, cuerpo: {} }))
        const otroUsuario = unico('ivan').toLowerCase().slice(0, 30)
        const re = await estado(reintentar({ iptv: { usuario: otroUsuario } }), 202)
        await entregarANodo(servicioId)
        assert.equal(await procesarAprovisionamiento(re.body().aprovisionamiento_id), 'listo')
        const despues = await db.from('core.servicios_iptv').where('servicio_id', servicioId).first()
        assert.equal(despues.origen_contrasena, 'iris')
        assert.equal(despues.usuario, otroUsuario)
        assert.equal(await origenContrasenaIptv(db.connection(), servicioId), 'iris')
        // Nodo recibió la misma contraseña que escribió el técnico
        const enviadas = [
            ...nodo
                .de(`POST /integracion/abonados/${servicioId}/credenciales`)
                .map((p) => p.json?.contrasena),
            ...nodo
                .de(`PUT /integracion/abonados/${servicioId}`)
                .map((p) => p.json?.credenciales?.contrasena),
        ].filter(Boolean)
        assert.isAtLeast(enviadas.length, 1)
        assert.isTrue(enviadas.every((c) => c === CLAVE))

        // con `{}` tampoco cambia: sigue `iris` y la misma contraseña cifrada
        await db
            .from('integraciones.aprovisionamientos')
            .where('id', re.body().aprovisionamiento_id)
            .update({ estado: 'fallido', causa: 'nodo_no_disponible', proximo_intento_en: null })
        const vacio = await estado(
            client
                .post(`/api/v1/aprovisionamientos/${re.body().aprovisionamiento_id}/reintentar-iptv`)
                .bearerToken(iris)
                .header('X-Iris-Actor', 'usuario:57')
                .header('Idempotency-Key', `iris:aprovisionar-iptv:${unico('o')}:3`)
                .json({}),
            202,
        )
        assert.isNumber(vacio.body().aprovisionamiento_id)
        const final = await db.from('core.servicios_iptv').where('servicio_id', servicioId).first()
        assert.equal(final.origen_contrasena, 'iris')
        assert.equal(final.contrasena_cifrada, despues.contrasena_cifrada)
    })
})
