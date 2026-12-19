import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEscenarioRouter } from '#tests/core/fabricas'
import { NodoSimulado, conectorListoEn, empresaNueva } from '#tests/integraciones/nodo_simulado'
import { procesarClaveNodo } from '#integraciones/nodo/envios'
import { conciliarNodoProgramado } from '#integraciones/nodo/conciliacion'
import { descifrar } from '#shared/cifrado'
import { conNombres } from '#integraciones/nodo/nombres'

/**
 * Conciliación Argos → Nodo (`contratos/nodo-iptv.md` 0.4.5 §8): todo igual, estado distinto que se
 * reenvía, 404 que vuelve a dar el alta, contraseña puesta en Nodo, servicio de antes de las
 * credenciales de TV, dos instancias del cron a la vez y conector apagado. Contra el Nodo simulado.
 */

async function envios(servicioId: number) {
    return (await db
        .from('integraciones.nodo_envios')
        .where('servicio_id', servicioId)
        .orderBy('id')) as Array<Record<string, any>>
}

async function idsEnvios(servicioId: number) {
    const lista = await envios(servicioId)
    return lista.map((e) => Number(e.id))
}

async function ultimoEnvio(servicioId: number) {
    const lista = await envios(servicioId)
    return lista.at(-1)!
}

async function cuantosEnvios(servicioId: number) {
    const lista = await envios(servicioId)
    return lista.length
}

async function tokenDe(roles: string[]) {
    const usuario = await usuarioConRoles(roles)
    return usuario.token
}

async function routerDePrueba() {
    const escenario = await crearEscenarioRouter()
    return escenario.routerId
}

async function filasAuditoria(requestId: string) {
    return db.from('audit.acciones').where({ accion: 'nodo.conciliar', request_id: requestId })
}

test.group('Nodo · conciliación Argos → Nodo (§8)', (group) => {
    const nodo = new NodoSimulado()
    let admin = ''
    let soporte = ''
    let routerId = 0
    let planId = 0
    let E = 0
    const empresas: number[] = []

    /** Alta de un servicio IPTV en la empresa de la prueba, entregada a Nodo (Nodo la tiene). */
    async function servicioEntregado(
        client: any,
    ): Promise<{ id: number; cliente_id: number; nombre: string }> {
        if (!planId) planId = await planIptv(client)
        const nombre = `Ana ${unico('M').replace(/[^a-z]/gi, '')}`
        const clienteId = await crearClienteFila({ nombre, telefono: '5555-0101' })
        const r = await estado(
            client.post('/api/v1/servicios').bearerToken(admin).header('X-Empresa-Id', String(E)).json({
                plantilla_facturacion_id: null,
                cliente_id: clienteId,
                empresa_id: E,
                router_id: routerId,
                plan_id: planId,
            }),
            201,
        )
        const id = r.body().id as number
        nodo.responder(`PUT /integracion/abonados/${id}`, () => ({ status: 200, cuerpo: {} }))
        await procesarClaveNodo(E, `servicio:${id}`)
        const entregado = await ultimoEnvio(id)
        assert200(entregado.estado)
        return { id, cliente_id: clienteId, nombre }
    }

    /** Plan IPTV global, sincronizado con este Nodo (vale para todas las empresas que lo comparten). */
    async function planIptv(client: any): Promise<number> {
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
        const id = r.body().id as number
        nodo.responder(`PUT /integracion/paquetes/${id}`, () => ({ status: 200, cuerpo: {} }))
        await procesarClaveNodo(E, `plan:${id}`)
        return id
    }

    function assert200(estadoEnvio: string) {
        if (estadoEnvio !== 'enviado') throw new Error(`el alta no llegó a Nodo (${estadoEnvio})`)
    }

    /** Nodo responde el abonado como Argos lo dejó, con `cambios` encima. */
    function nodoTiene(
        s: { id: number; cliente_id: number; nombre: string },
        cambios: Record<string, unknown> = {},
    ) {
        nodo.responder(`GET /integracion/abonados/${s.id}`, () => ({
            status: 200,
            cuerpo: {
                servicio_id: s.id,
                cliente_id: s.cliente_id,
                empresa_id: E,
                nombre: s.nombre,
                plan_id: planId,
                estado: 'activo',
                aviso_mora: false,
                version: 1,
                equipos: [],
                ...cambios,
            },
        }))
    }

    function conciliar(client: any, token = admin, requestId = unico('req')) {
        return client
            .post('/api/v1/integraciones/nodo/conciliar')
            .bearerToken(token)
            .header('X-Empresa-Id', String(E))
            .header('Idempotency-Key', unico('conc'))
            .header('X-Request-Id', requestId)
    }

    group.setup(async () => {
        process.env.NODO_PERMITIR_HTTP = 'true'
        process.env.NODO_SIN_COLA = 'true'
        await nodo.iniciar()
        admin = await tokenDe(['admin'])
        soporte = await tokenDe(['soporte'])
        routerId = await routerDePrueba()
        return async () => {
            await nodo.detener()
            await db.from('integraciones.nodo_conectores').whereIn('empresa_id', empresas).delete()
            await soloEmpresaPrincipal()
            delete process.env.NODO_SIN_COLA
            delete process.env.NODO_PERMITIR_HTTP
        }
    })

    group.each.setup(async () => {
        nodo.limpiar()
        // solo la empresa de la prueba con el conector encendido (el cron recorre todas)
        await db.from('integraciones.nodo_conectores').update({ activo: false })
        E = await empresaNueva(unico('Conciliar'))
        empresas.push(E)
        await conectorListoEn(E, nodo.url)
    })

    test('todo igual: no reenvía nada, deja la corrida y no deja fila de auditoría', async ({
        client,
        assert,
    }) => {
        const s = await servicioEntregado(client)
        nodoTiene(s)
        const antes = await cuantosEnvios(s.id)
        const requestId = unico('req')
        const r = await estado(conciliar(client, admin, requestId), 200)
        assert.containsSubset(r.body(), {
            empresa_id: E,
            origen: 'manual',
            estado: 'completa',
            revisados: 1,
            iguales: 1,
            reenviados: 0,
            fallidos: 0,
            ejemplos: [],
        })
        assert.lengthOf(nodo.de(`GET /integracion/abonados/${s.id}`), 1)
        assert.lengthOf(await envios(s.id), antes)
        assert.lengthOf(await filasAuditoria(requestId), 0)

        // la lista de corridas la devuelve, la más nueva primero
        const lista = await estado(
            client
                .get('/api/v1/integraciones/nodo/conciliaciones?limit=5')
                .bearerToken(admin)
                .header('X-Empresa-Id', String(E)),
            200,
        )
        assert.equal(lista.body().data[0].id, r.body().id)
        assert.isNull(lista.body().nextCursor)
    })

    test('estado distinto en Nodo: reenvía el estado con version nueva y audita la corrida', async ({
        client,
        assert,
    }) => {
        const s = await servicioEntregado(client)
        nodoTiene(s, { estado: 'corte', aviso_mora: true })
        const requestId = unico('req')
        const r = await estado(conciliar(client, soporte, requestId), 200)
        assert.containsSubset(r.body(), {
            revisados: 1,
            iguales: 0,
            reenviados: 1,
            ejemplos: [{ servicio_id: s.id, resultado: 'reenviado', diferencias: ['estado', 'aviso_mora'] }],
        })
        const ultimo = await ultimoEnvio(s.id)
        assert.equal(ultimo.operacion, 'abonado_estado')
        assert.equal(ultimo.estado, 'pendiente')
        assert.deepEqual(JSON.parse(ultimo.cuerpo), { estado: 'activo', aviso_mora: false, version: 2 })
        assert.lengthOf(await filasAuditoria(requestId), 1)

        // plan distinto en Nodo: PUT completo (sin credenciales)
        nodo.responder(`POST /integracion/abonados/${s.id}/estado`, () => ({ status: 200, cuerpo: {} }))
        await procesarClaveNodo(E, `servicio:${s.id}`)
        nodoTiene(s, { plan_id: 999999 })
        const r2 = await estado(conciliar(client), 200)
        assert.containsSubset(r2.body(), { reenviados: 1, ejemplos: [{ diferencias: ['plan_id'] }] })
        const put = await ultimoEnvio(s.id)
        assert.equal(put.operacion, 'abonado_guardar')
        assert.isNull(put.contrasena_cifrada)
        assert.containsSubset(JSON.parse(put.cuerpo), { plan_id: planId, estado: 'activo', version: 3 })
        assert.notProperty(JSON.parse(put.cuerpo), 'credenciales')
    })

    test('Nodo no lo tiene (404): encola otra vez el alta con credenciales', async ({ client, assert }) => {
        const s = await servicioEntregado(client)
        // sin manejador: el simulado responde 404
        const r = await estado(conciliar(client), 200)
        assert.containsSubset(r.body(), {
            reenviados: 1,
            ejemplos: [{ servicio_id: s.id, resultado: 'reenviado', diferencias: ['no_existe'] }],
        })
        const alta = await ultimoEnvio(s.id)
        assert.equal(alta.operacion, 'abonado_guardar')
        assert.isNotNull(alta.contrasena_cifrada)
        const fila = await db.from('core.servicios_iptv').where('servicio_id', s.id).first()
        assert.equal(descifrar(alta.contrasena_cifrada), descifrar(fila.contrasena_cifrada))
        assert.containsSubset(JSON.parse(alta.cuerpo), {
            credenciales: { usuario: fila.usuario, contrasena: '***' },
        })
        assert.isTrue(fila.credenciales_enviadas)
    })

    test('contraseña puesta en Nodo: lo anota y no reenvía', async ({ client, assert }) => {
        const s = await servicioEntregado(client)
        await db
            .from('core.servicios_iptv')
            .where('servicio_id', s.id)
            .update({ origen_contrasena: 'nodo', contrasena_cifrada: null, abonado_id: 'nd-77' })
        const antes = await cuantosEnvios(s.id)
        const requestId = unico('req')
        const r = await estado(conciliar(client, admin, requestId), 200)
        assert.containsSubset(r.body(), {
            reenviados: 0,
            contrasena_en_nodo: 1,
            ejemplos: [{ servicio_id: s.id, resultado: 'contrasena_en_nodo' }],
        })
        assert.lengthOf(await envios(s.id), antes)
        assert.lengthOf(await filasAuditoria(requestId), 0)
    })

    test('servicio con IPTV de antes de las credenciales de TV: las crea y da el alta', async ({
        client,
        assert,
    }) => {
        const s = await servicioEntregado(client)
        await db.from('core.servicios_iptv').where('servicio_id', s.id).delete()
        const r = await estado(conciliar(client), 200)
        assert.containsSubset(r.body(), {
            revisados: 1,
            creados: 1,
            reenviados: 1,
            ejemplos: [{ servicio_id: s.id, resultado: 'creado' }],
        })
        // no lo lee en Nodo: no tenía credenciales que comparar
        assert.lengthOf(nodo.de(`GET /integracion/abonados/${s.id}`), 0)
        const fila = await db.from('core.servicios_iptv').where('servicio_id', s.id).first()
        assert.match(fila.usuario, /^[a-z0-9._-]{4,32}$/)
        assert.equal(fila.origen_contrasena, 'argos')
        const alta = await ultimoEnvio(s.id)
        assert.equal(alta.operacion, 'abonado_guardar')
        assert.equal(JSON.parse(alta.cuerpo).credenciales.usuario, fila.usuario)
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'servicio.config_cambiada')
            .whereRaw(`payload->>'servicio_id' = ?`, [String(s.id)])
            .whereRaw(`payload->'campos' @> '["credenciales_iptv"]'::jsonb`)
            .first()
        assert.exists(evento)
    })

    test('lectura fallida: corrida con fallos y auditada; con algo pendiente en la cola no se lee', async ({
        client,
        assert,
    }) => {
        const s = await servicioEntregado(client)
        const t = await servicioEntregado(client)
        nodo.responder(`GET /integracion/abonados/${s.id}`, () => ({ status: 500, cuerpo: {} }))
        // `t` tiene una llamada pendiente: la cola lo pone al día
        await db.from('integraciones.nodo_envios').where('servicio_id', t.id).update({ estado: 'pendiente' })
        const requestId = unico('req')
        const r = await estado(conciliar(client, admin, requestId), 200)
        assert.containsSubset(r.body(), { estado: 'con_fallos', revisados: 2, fallidos: 1, en_cola: 1 })
        assert.lengthOf(nodo.de(`GET /integracion/abonados/${t.id}`), 0)
        assert.lengthOf(await filasAuditoria(requestId), 1)
    })

    test('por lotes: varios lotes, cada uno en su transacción, dan los mismos contadores que uno solo', async ({
        client,
        assert,
    }) => {
        // 5 servicios: dos iguales, uno con estado distinto, uno con plan distinto y uno que Nodo no tiene
        const iguales = [await servicioEntregado(client), await servicioEntregado(client)]
        const estadoDistinto = await servicioEntregado(client)
        const planDistinto = await servicioEntregado(client)
        const sinNodo = await servicioEntregado(client)
        for (const s of iguales) nodoTiene(s)
        nodoTiene(estadoDistinto, { estado: 'corte' })
        nodoTiene(planDistinto, { plan_id: 999999 })
        const todos = [...iguales, estadoDistinto, planDistinto, sinNodo]
        const contadores = (c: Record<string, any>) => ({
            revisados: c.revisados,
            iguales: c.iguales,
            reenviados: c.reenviados,
            creados: c.creados,
            en_cola: c.en_cola,
            contrasena_en_nodo: c.contrasena_en_nodo,
            fallidos: c.fallidos,
            solo_en_nodo: c.solo_en_nodo,
            servicios: c.ejemplos.map((e: any) => [e.servicio_id, e.resultado, e.diferencias]),
        })
        /** Nodo recibe lo encolado (sigue respondiendo lo mismo en el GET: la diferencia se repite). */
        async function entregarTodo() {
            for (const s of todos) {
                nodo.responder(`POST /integracion/abonados/${s.id}/estado`, () => ({
                    status: 200,
                    cuerpo: {},
                }))
                await procesarClaveNodo(E, `servicio:${s.id}`)
            }
        }

        process.env.NODO_CONCILIAR_LOTE = '2'
        let enLotes: Record<string, any>
        const requestId = unico('req')
        try {
            const r = await estado(conciliar(client, admin, requestId), 200)
            enLotes = r.body()
        } finally {
            delete process.env.NODO_CONCILIAR_LOTE
        }
        assert.containsSubset(enLotes, {
            estado: 'completa',
            lotes: 3,
            // ◆5: la barra de avance sabe cuánto falta
            total: 5,
            lotes_total: 3,
            revisados: 5,
            iguales: 2,
            reenviados: 3,
            fallidos: 0,
        })
        assert.isNotNull(enLotes.terminada_en)
        // auditoría por lote que reenvió algo: [igual, igual] no deja fila; los otros dos lotes sí
        assert.lengthOf(await filasAuditoria(requestId), 2)

        await entregarTodo()
        const r2 = await estado(conciliar(client), 200)
        assert.equal(r2.body().lotes, 1)
        assert.deepEqual(contadores(r2.body()), contadores(enLotes))
    })

    test('dos instancias del cron a la vez: una sola corrida por empresa', async ({ client, assert }) => {
        const s = await servicioEntregado(client)
        nodo.responder(`GET /integracion/abonados/${s.id}`, async () => {
            await new Promise((r) => setTimeout(r, 400))
            return {
                status: 200,
                cuerpo: { servicio_id: s.id, estado: 'activo', aviso_mora: false, plan_id: planId },
            }
        })
        const [a, b] = await Promise.all([conciliarNodoProgramado(), conciliarNodoProgramado()])
        assert.sameMembers([a.omitido, b.omitido], [true, false])
        const corridas = await db.from('integraciones.nodo_conciliaciones').where('empresa_id', E)
        assert.lengthOf(corridas, 1)
        assert.containsSubset(corridas[0], { origen: 'programado', iguales: 1, reenviados: 0 })
        assert.lengthOf(nodo.de(`GET /integracion/abonados/${s.id}`), 1)

        // «Conciliar ahora» mientras corre otra: 409
        const lenta = conciliarNodoProgramado()
        await new Promise((r) => setTimeout(r, 150))
        const r = await estado(conciliar(client), 409)
        assert.match(r.body().type, /conciliacion_en_curso/)
        const fin = await lenta
        assert.isFalse(fin.omitido)
    })

    test('conector apagado: «Conciliar ahora» 503 y el cron no la toca', async ({ client, assert }) => {
        const s = await servicioEntregado(client)
        await db.from('integraciones.nodo_conectores').where('empresa_id', E).update({ activo: false })
        const r = await estado(conciliar(client), 503)
        assert.match(r.body().type, /nodo_no_configurado/)
        const programada = await conciliarNodoProgramado()
        assert.isFalse(programada.omitido)
        assert.notInclude(
            (programada.resultado ?? []).map((c) => c.empresa_id),
            E,
        )
        assert.lengthOf(nodo.de(`GET /integracion/abonados/${s.id}`), 0)
        assert.lengthOf(await db.from('integraciones.nodo_conciliaciones').where('empresa_id', E), 0)
    })

    test('Configuración de TV: nombres en ejemplos y envíos, varios estados y canales del catálogo', async ({
        client,
        assert,
    }) => {
        const s = await servicioEntregado(client)
        nodoTiene(s, { estado: 'corte' })
        const servicio = await db.from('core.servicios').where('id', s.id).first()
        const plan = await db.from('network.planes').where('id', planId).first()
        await db.from('core.servicios').where('id', s.id).update({ nombre: 'Casa' })

        // ◆2 en los ejemplos de la corrida (y en la lista de corridas); ◆5 total en la corrida
        const r = await estado(conciliar(client), 200)
        assert.containsSubset(r.body(), { total: 1, lotes_total: 1 })
        assert.deepInclude(r.body().ejemplos[0], {
            servicio_id: s.id,
            resultado: 'reenviado',
            servicio_codigo: servicio.codigo,
            servicio_nombre: 'Casa',
            cliente_id: s.cliente_id,
            cliente_nombre: s.nombre,
            plan_nombre: plan.nombre,
        })
        const corridas = await estado(
            client
                .get('/api/v1/integraciones/nodo/conciliaciones?limit=1')
                .bearerToken(admin)
                .header('X-Empresa-Id', String(E)),
            200,
        )
        assert.equal(corridas.body().data[0].ejemplos[0].servicio_codigo, servicio.codigo)
        // una corrida anterior a ◆5 (sin total) sale con null
        await db
            .from('integraciones.nodo_conciliaciones')
            .where('id', r.body().id)
            .update({ total: null, lotes_total: null })
        const vieja = await estado(
            client
                .get('/api/v1/integraciones/nodo/conciliaciones?limit=1')
                .bearerToken(admin)
                .header('X-Empresa-Id', String(E)),
            200,
        )
        assert.containsSubset(vieja.body().data[0], { total: null, lotes_total: null })

        // ◆3: «Por revisar» = rechazado y fallido en una sola consulta; ◆2 en cada envío
        const filasEnvio = await envios(s.id)
        const lista = filasEnvio.map((e) => Number(e.id))
        await db.from('integraciones.nodo_envios').where('id', lista[0]!).update({ estado: 'rechazado' })
        await db.from('integraciones.nodo_envios').where('id', lista.at(-1)!).update({ estado: 'fallido' })
        const listar = (consulta: string) =>
            client
                .get(`/api/v1/integraciones/nodo/envios?${consulta}`)
                .bearerToken(admin)
                .header('X-Empresa-Id', String(E))
        const porRevisar = await estado(listar(`estado=rechazado,fallido&servicio_id=${s.id}`), 200)
        assert.sameMembers(
            porRevisar.body().data.map((e: any) => e.estado),
            ['rechazado', 'fallido'],
        )
        assert.containsSubset(porRevisar.body().data[0], {
            servicio_codigo: servicio.codigo,
            servicio_nombre: 'Casa',
            cliente_nombre: s.nombre,
            plan_nombre: plan.nombre,
        })
        const soloUno = await estado(listar(`estado=fallido&servicio_id=${s.id}`), 200)
        assert.lengthOf(soloUno.body().data, 1)
        await estado(listar('estado=rechazado,otro'), 422)
        // también repitiendo el parámetro
        const repetido = await estado(listar(`estado=rechazado&estado=fallido&servicio_id=${s.id}`), 200)
        assert.lengthOf(repetido.body().data, 2)
        // un paquete (plan_id, sin servicio) trae el nombre de su plan
        const [paquete] = await conNombres([{ servicio_id: null, plan_id: planId }])
        assert.containsSubset(paquete, {
            servicio_codigo: null,
            cliente_nombre: null,
            plan_nombre: plan.nombre,
        })
        // reintentar devuelve el envío con sus nombres
        const reintento = await estado(
            client
                .post(`/api/v1/integraciones/nodo/envios/${lista[0]}/reintentar`)
                .bearerToken(admin)
                .header('X-Empresa-Id', String(E))
                .header('Idempotency-Key', unico('reint')),
            200,
        )
        assert.equal(reintento.body().cliente_nombre, s.nombre)

        // ◆6: cantidad de canales si Nodo la da (numérica o lista); si no, null
        nodo.responder('GET /integracion/grupos-canales', () => ({
            status: 200,
            cuerpo: {
                data: [
                    { id: 'g-basico', nombre: 'Básico', canales: 42 },
                    { id: 'g-cine', nombre: 'Cine', canales: [{ id: 1 }, { id: 2 }] },
                    { id: 'g-nuevo', nombre: 'Nuevo' },
                ],
            },
        }))
        const grupos = await estado(
            client
                .get('/api/v1/integraciones/nodo/grupos-canales')
                .bearerToken(admin)
                .header('X-Empresa-Id', String(E)),
            200,
        )
        assert.deepEqual(
            grupos.body().data.map((g: any) => [g.id, g.canales]),
            [
                ['g-basico', 42],
                ['g-cine', 2],
                ['g-nuevo', null],
            ],
        )
    })

    test('envíos: q busca por código o nombre del servicio, titular o plan, solo en la empresa activa', async ({
        client,
        assert,
    }) => {
        const s = await servicioEntregado(client)
        const nombreServicio = unico('Casa Q')
        await db.from('core.servicios').where('id', s.id).update({ nombre: nombreServicio })
        const servicio = await db.from('core.servicios').where('id', s.id).first()
        const plan = await db.from('network.planes').where('id', planId).first()
        const propios = await idsEnvios(s.id)
        assert.isNotEmpty(propios)
        const listar = (q: string, empresa = E) =>
            client
                .get(`/api/v1/integraciones/nodo/envios?q=${encodeURIComponent(q)}`)
                .bearerToken(admin)
                .header('X-Empresa-Id', String(empresa))
        const ids = (r: any) => r.body().data.map((e: any) => Number(e.id))
        const encontrados = async (q: string, empresa = E): Promise<number[]> =>
            ids(await estado(listar(q, empresa), 200))

        // código, nombre del servicio y titular (en minúsculas y a medias): solo los envíos del servicio
        for (const q of [servicio.codigo, nombreServicio.toLowerCase(), s.nombre.slice(4).toUpperCase()]) {
            const r = await estado(listar(q), 200)
            assert.sameMembers(ids(r), propios, `q=${q}`)
            assert.containsSubset(r.body().data[0], {
                servicio_codigo: servicio.codigo,
                servicio_nombre: nombreServicio,
                cliente_nombre: s.nombre,
            })
        }
        // nombre del plan: los del servicio (su plan actual) y los paquetes de ese plan
        const porPlan = await estado(listar(plan.nombre), 200)
        assert.includeMembers(ids(porPlan), propios)
        for (const e of porPlan.body().data) {
            assert.isTrue(e.servicio_id === s.id || e.plan_id === planId, JSON.stringify(e))
            assert.equal(e.plan_nombre, plan.nombre)
        }
        // se combina con los demás filtros
        const conEstado = await estado(
            client
                .get(
                    `/api/v1/integraciones/nodo/envios?q=${encodeURIComponent(nombreServicio)}&estado=rechazado`,
                )
                .bearerToken(admin)
                .header('X-Empresa-Id', String(E)),
            200,
        )
        assert.deepEqual(conEstado.body().data, [])

        // sin coincidencias; `%` y `_` se buscan literales
        for (const q of ['zz-no-existe-zz', '%', '_']) {
            const r = await estado(listar(q), 200)
            assert.deepEqual(r.body().data, [], `q=${q}`)
            assert.isNull(r.body().nextCursor)
        }
        await estado(listar('x'.repeat(101)), 422)

        // alcance por empresa: el titular de otra empresa no aparece en la activa, y al revés
        const primera = E
        E = await empresaNueva(unico('Conciliar B'))
        empresas.push(E)
        await conectorListoEn(E, nodo.url)
        const otro = await servicioEntregado(client)
        const deOtro = await idsEnvios(otro.id)
        assert.deepEqual(await encontrados(otro.nombre, primera), [])
        assert.sameMembers(await encontrados(otro.nombre, E), deOtro)
        assert.deepEqual(await encontrados(nombreServicio, E), [])
        const ana = await estado(listar('Ana', primera), 200)
        for (const e of ana.body().data) assert.equal(e.empresa_id, primera)
        assert.includeMembers(ids(ana), propios)
        assert.notIncludeMembers(ids(ana), deOtro)
    })

    test('permisos: lectura ve las corridas pero no concilia; técnico no ve ni concilia', async ({
        client,
        assert,
    }) => {
        const lectura = await tokenDe(['lectura'])
        const tecnico = await tokenDe(['tecnico'])
        await estado(conciliar(client, lectura), 403)
        await estado(conciliar(client, tecnico), 403)
        await estado(
            client
                .get('/api/v1/integraciones/nodo/conciliaciones')
                .bearerToken(lectura)
                .header('X-Empresa-Id', String(E)),
            200,
        )
        const r = await estado(
            client
                .get('/api/v1/integraciones/nodo/conciliaciones')
                .bearerToken(soporte)
                .header('X-Empresa-Id', String(E)),
            200,
        )
        assert.deepEqual(r.body().data, [])
    })
})
