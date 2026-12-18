import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, soloEmpresaPrincipal, unico, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEscenarioRouter, crearZonaFila } from '#tests/core/fabricas'
import { crearFactura } from '#tests/notify/ayudas_notify'
import { NodoSimulado, conectorListoEn, empresaNueva } from '#tests/integraciones/nodo_simulado'
import { firmar } from '#integraciones/horus/firma'
import { procesarClaveNodo } from '#integraciones/nodo/envios'
import { DomainAction, type Transaccion } from '#shared/domain_action'
import { descifrar } from '#shared/cifrado'
import GenerarTokenNodo from '#core/actions/generar_token_nodo'
import { PERMISOS_NODO } from '#core/integraciones_nodo'
import { raizUsuarioIptv } from '#core/iptv'

/**
 * IPTV con Nodo, lado de A1 (`contratos/nodo-iptv.md` 0.4.4; N-A2, N-A3, N-A4, N-A5): credenciales de TV
 * cifradas y únicas por Nodo, plan sincronizado antes de asignarse, llamadas a Nodo encoladas en la
 * misma transacción (alta, estado, mora, plan, restablecer), rutas firmadas `/iptv/*` con sus errores
 * definitivos, decodificadores como equipos del cliente y la contraseña fuera de logs, auditoría y outbox.
 */

const ENTRADA = 'whsec_secreto-de-argos-para-nodo'

/** Código del problema: `code` (rutas de Nodo) o el final de `type` (panel). */
const codigo = (cuerpo: { code?: string; type: string }) => cuerpo.code ?? cuerpo.type.split(':').pop()

let A = 0
let B = 0

/** Pide una ruta `/iptv/*` firmada como Nodo. */
function comoNodo(
    client: any,
    metodo: 'get' | 'post',
    ruta: string,
    token: string,
    empresa: number,
    cuerpo?: unknown,
    extra: Record<string, string> = {},
) {
    const texto = cuerpo === undefined ? '' : JSON.stringify(cuerpo)
    const ts = Math.floor(Date.now() / 1000)
    const r = client[metodo](`/api/v1${ruta}`)
        .bearerToken(token)
        .header('X-Empresa-Id', String(empresa))
        .header('X-Webhook-Id', unico('nodo'))
        .header('X-Webhook-Timestamp', String(ts))
        .header('X-Webhook-Signature', firmar(ENTRADA, ts, texto))
    for (const [k, v] of Object.entries(extra)) r.header(k, v)
    if (cuerpo !== undefined) r.header('content-type', 'application/json').json(cuerpo)
    return r
}

async function envios(servicioId: number) {
    return (await db
        .from('integraciones.nodo_envios')
        .where('servicio_id', servicioId)
        .orderBy('id')) as Array<Record<string, any>>
}

/** Plan IPTV por la API (encola el paquete) y entregado a Nodo. */
async function planIptvSincronizado(
    client: any,
    token: string,
    nodo: NodoSimulado,
    datos: Record<string, unknown> = {},
) {
    const r = await estado(
        client
            .post('/api/v1/planes')
            .bearerToken(token)
            .json({
                nombre: unico('TV'),
                precio: '90.00',
                bajada_kbps: 10000,
                subida_kbps: 2000,
                bajada_limitada_kbps: 1000,
                subida_limitada_kbps: 500,
                tipo_servicio: 'iptv',
                pantallas: 2,
                grupos: ['g-basico', 7],
                global: true,
                ...datos,
            }),
        201,
    )
    const planId = r.body().id as number
    nodo.responder(`PUT /integracion/paquetes/${planId}`, () => ({ status: 200, cuerpo: {} }))
    await procesarClaveNodo(A, `plan:${planId}`)
    return planId
}

async function altaIptv(
    client: any,
    token: string,
    planId: number,
    routerId: number,
    extra: Record<string, unknown> = {},
    empresa = A,
) {
    const clienteId = await crearClienteFila({ nombre: 'Ana Morales', telefono: '5555-0101' })
    return client
        .post('/api/v1/servicios')
        .bearerToken(token)
        .header('X-Empresa-Id', String(empresa))
        .json({
            plantilla_facturacion_id: null,
            cliente_id: clienteId,
            empresa_id: empresa,
            router_id: routerId,
            plan_id: planId,
            ...extra,
        })
}

async function altaOk(client: any, token: string, planId: number, routerId: number) {
    const r = await estado(altaIptv(client, token, planId, routerId), 201)
    return r.body()
}

class EmitirDePrueba extends DomainAction<{ evento: string; payload: Record<string, unknown> }, null> {
    readonly nombre = 'nodo.probar'
    protected async handle(input: { evento: string; payload: Record<string, unknown> }, t: Transaccion) {
        await t.emit(input.evento as never, input.payload as never)
        return null
    }
}

test.group('IPTV con Nodo · A1 (N-A2 a N-A5)', (group) => {
    const nodo = new NodoSimulado()
    let admin = ''
    let tokenNodo = ''
    let routerId = 0

    group.setup(async () => {
        process.env.NODO_PERMITIR_HTTP = 'true'
        process.env.NODO_SIN_COLA = 'true'
        await nodo.iniciar()
        A = await empresaNueva(unico('IPTV A'))
        B = await empresaNueva(unico('IPTV B'))
        const usuarioAdmin = await usuarioConRoles(['admin'])
        admin = usuarioAdmin.token
        const generado = await new GenerarTokenNodo().execute({}, contextoPrueba())
        tokenNodo = generado.token
        const escenario = await crearEscenarioRouter()
        routerId = escenario.routerId
        return async () => {
            await nodo.detener()
            await db.from('integraciones.nodo_conectores').whereIn('empresa_id', [A, B]).delete()
            await soloEmpresaPrincipal()
            delete process.env.NODO_SIN_COLA
            delete process.env.NODO_PERMITIR_HTTP
        }
    })
    group.each.setup(async () => {
        nodo.limpiar()
        await conectorListoEn(A, nodo.url)
        await db.from('integraciones.nodo_conectores').where('empresa_id', B).delete()
    })

    test('usuario de TV legible: raíz del nombre', ({ assert }) => {
        assert.equal(raizUsuarioIptv('Ana Morales', 7), 'amorales')
        assert.equal(raizUsuarioIptv('José', 31), 'jose')
        assert.equal(raizUsuarioIptv('Al', 31), 'al31')
        assert.match(raizUsuarioIptv('Ñandú Pérez-Ávila', 1), /^[a-z0-9._-]{4,32}$/)
    })

    test('plan con IPTV: pantallas y grupos, paquete encolado y estado de sincronización; sin sincronizar no se asigna', async ({
        client,
        assert,
    }) => {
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
                    pantallas: 3,
                    equipos_max: 5,
                    grupos: ['g-basico', 7],
                    global: true,
                }),
            201,
        )
        const plan = r.body()
        assert.containsSubset(plan, { pantallas: 3, equipos_max: 5, grupos: ['g-basico', 7] })
        const paquetes = await db.from('integraciones.nodo_envios').where({ plan_id: plan.id, empresa_id: A })
        assert.lengthOf(paquetes, 1)
        assert.containsSubset(JSON.parse(paquetes[0].cuerpo), {
            plan_id: plan.id,
            empresa_id: null,
            pantallas: 3,
            equipos_max: 5,
            grupos: ['g-basico', 7],
            activo: true,
        })

        // sin entregar: 422 iptv_plan_sin_sincronizar al asignarlo (empresa con conector)
        const rechazo = await estado(altaIptv(client, admin, plan.id, routerId), 422)
        assert.equal(codigo(rechazo.body()), 'iptv_plan_sin_sincronizar')
        const leido = await estado(
            client.get(`/api/v1/planes/${plan.id}`).bearerToken(admin).header('X-Empresa-Id', String(A)),
            200,
        )
        assert.containsSubset(leido.body().nodo, { estado: 'pendiente', sincronizado: false })

        nodo.responder(`PUT /integracion/paquetes/${plan.id}`, () => ({ status: 200, cuerpo: {} }))
        await procesarClaveNodo(A, `plan:${plan.id}`)
        const despues = await estado(
            client.get(`/api/v1/planes/${plan.id}`).bearerToken(admin).header('X-Empresa-Id', String(A)),
            200,
        )
        assert.containsSubset(despues.body().nodo, { estado: 'enviado', sincronizado: true })
        await estado(altaIptv(client, admin, plan.id, routerId), 201)

        // un plan sin IPTV no guarda pantallas ni grupos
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
                    pantallas: 4,
                    grupos: ['x'],
                }),
            201,
        )
        assert.containsSubset(internet.body(), { pantallas: null, equipos_max: null, grupos: [] })
        assert.isNull(internet.body().nodo ?? null)

        // «Reintentar»: vuelve a encolar el plan con otra version
        const otra = await estado(
            client.post(`/api/v1/planes/${plan.id}/sincronizar-nodo`).bearerToken(admin),
            200,
        )
        assert.isTrue(otra.body().encolado)
        // editar algo que Nodo usa lo encola; editar el precio no
        await estado(
            client
                .put(`/api/v1/planes/${plan.id}`)
                .bearerToken(admin)
                .json({ version: despues.body().version, precio: '95.00' }),
            200,
        )
        assert.lengthOf(
            await db.from('integraciones.nodo_envios').where({ plan_id: plan.id, empresa_id: A }),
            2,
        )
    })

    test('alta de un servicio IPTV: credenciales generadas y cifradas, alta a Nodo con ellas en la misma transacción, nunca en auditoría ni outbox', async ({
        client,
        assert,
    }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        const r = await estado(altaIptv(client, admin, planId, routerId), 201)
        const s = r.body()
        assert.match(s.iptv.usuario, /^amorales\d*$/)
        assert.equal(s.iptv.origen_contrasena, 'argos')

        const fila = await db.from('core.servicios_iptv').where('servicio_id', s.id).firstOrFail()
        assert.match(fila.contrasena_cifrada, /^v1\./)
        const contrasena = descifrar(fila.contrasena_cifrada)
        assert.match(contrasena, /^[!-~]{8,64}$/)

        const cola = await envios(s.id)
        assert.lengthOf(cola, 1)
        assert.equal(cola[0]!.operacion, 'abonado_guardar')
        const cuerpo = JSON.parse(cola[0]!.cuerpo)
        assert.containsSubset(cuerpo, {
            servicio_id: s.id,
            empresa_id: A,
            nombre: 'Ana Morales',
            plan_id: planId,
            estado: 'activo',
            aviso_mora: false,
            credenciales: { usuario: s.iptv.usuario, contrasena: '***' },
        })
        assert.equal(descifrar(cola[0]!.contrasena_cifrada), contrasena)

        // la contraseña no está en la auditoría ni en el outbox
        const auditoria = JSON.stringify(
            await db.from('audit.acciones').where('entidad_id', s.id).where('entidad_tipo', 'servicio'),
        )
        const cambios = JSON.stringify(
            await db.from('audit.cambios').where({ entidad_tipo: 'servicio', entidad_id: s.id }),
        )
        const outbox = JSON.stringify(
            await db.from('audit.outbox').whereRaw(`payload->>'servicio_id' = ?`, [String(s.id)]),
        )
        for (const texto of [auditoria, cambios, outbox, JSON.stringify(s)]) {
            assert.notInclude(texto, contrasena)
        }

        // Nodo lo recibe con la contraseña en claro (solo ahí)
        nodo.responder(`PUT /integracion/abonados/${s.id}`, () => ({ status: 200, cuerpo: {} }))
        await procesarClaveNodo(A, `servicio:${s.id}`)
        const recibido = nodo.de(`PUT /integracion/abonados/${s.id}`)[0]!
        assert.equal(recibido.json.credenciales.contrasena, contrasena)
        assert.equal(recibido.json.version, 1)
    })

    test('credenciales del alta: formato de §7 y usuario único en todas las empresas que comparten el Nodo', async ({
        client,
        assert,
    }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        const usuario = unico('tv')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .slice(0, 20)
        const ok = await estado(
            altaIptv(client, admin, planId, routerId, { iptv: { usuario, contrasena: 'Clave!Tv2026' } }),
            201,
        )
        assert.equal(ok.body().iptv.usuario, usuario)
        const fila = await db.from('core.servicios_iptv').where('servicio_id', ok.body().id).firstOrFail()
        assert.equal(descifrar(fila.contrasena_cifrada), 'Clave!Tv2026')

        const malo = await estado(
            altaIptv(client, admin, planId, routerId, { iptv: { usuario: 'AB', contrasena: 'con espacio' } }),
            422,
        )
        assert.equal(codigo(malo.body()), 'credenciales_invalidas')
        assert.sameMembers(
            malo.body().errors.map((e: { field: string }) => e.field),
            ['iptv.usuario', 'iptv.contrasena'],
        )

        // otra empresa con el mismo Nodo (misma URL): el usuario ya está ocupado
        await conectorListoEn(B, nodo.url)
        const ocupado = await estado(altaIptv(client, admin, planId, routerId, { iptv: { usuario } }, B), 422)
        assert.equal(codigo(ocupado.body()), 'iptv_usuario_ocupado')
        assert.equal(ocupado.body().errors[0].field, 'iptv.usuario')

        // la sugerencia evita el ocupado
        const clienteId = await crearClienteFila({ nombre: 'Ana Morales' })
        const sugerido = await estado(
            client
                .get(`/api/v1/iptv/usuario-sugerido?cliente_id=${clienteId}&empresa_id=${B}`)
                .bearerToken(admin),
            200,
        )
        assert.match(sugerido.body().usuario, /^amorales/)
        const revisado = await estado(
            client.get(`/api/v1/iptv/usuario-sugerido?usuario=${usuario}&empresa_id=${B}`).bearerToken(admin),
            200,
        )
        assert.containsSubset(revisado.body(), { libre: false, formato_valido: true })
    })

    test('estado y mora hacia Nodo: suspender manda corte; una factura vencida manda aviso_mora; datos del cliente mandan el PUT', async ({
        client,
        assert,
    }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        const s = await altaOk(client, admin, planId, routerId)

        await estado(
            client
                .post(`/api/v1/servicios/${s.id}/suspender`)
                .bearerToken(admin)
                .json({ motivo: 'prueba de corte' }),
            200,
        )
        let cola = await envios(s.id)
        assert.equal(cola.at(-1)!.operacion, 'abonado_estado')
        assert.deepInclude(JSON.parse(cola.at(-1)!.cuerpo), {
            estado: 'corte',
            aviso_mora: false,
            version: 2,
        })

        await estado(
            client.post(`/api/v1/servicios/${s.id}/reactivar`).bearerToken(admin).json({ motivo: 'prueba' }),
            200,
        )
        cola = await envios(s.id)
        assert.deepInclude(JSON.parse(cola.at(-1)!.cuerpo), { estado: 'activo', aviso_mora: false })

        // factura vencida → aviso_mora (el evento de A3 en su transacción)
        await crearFactura(s.cliente_id, s.id, { estado: 'vencida' })
        const antes = cola.length
        await new EmitirDePrueba().execute(
            {
                evento: 'factura.vencida',
                payload: {
                    factura_id: 1,
                    empresa_id: A,
                    servicio_id: s.id,
                    cliente_id: s.cliente_id,
                    total: '90.00',
                    vence: '2026-10-15',
                },
            },
            contextoPrueba(),
        )
        cola = await envios(s.id)
        assert.lengthOf(cola, antes + 1)
        assert.deepInclude(JSON.parse(cola.at(-1)!.cuerpo), { estado: 'activo', aviso_mora: true })
        // el mismo hecho otra vez no encola nada (nada cambió)
        await new EmitirDePrueba().execute(
            {
                evento: 'factura.vencida',
                payload: {
                    factura_id: 1,
                    empresa_id: A,
                    servicio_id: s.id,
                    cliente_id: s.cliente_id,
                    total: '90.00',
                    vence: '2026-10-15',
                },
            },
            contextoPrueba(),
        )
        assert.lengthOf(await envios(s.id), antes + 1)

        // cambia el nombre del cliente → PUT sin credenciales
        const cliente = await db.from('core.clientes').where('id', s.cliente_id).firstOrFail()
        await estado(
            client
                .put(`/api/v1/clientes/${s.cliente_id}`)
                .bearerToken(admin)
                .json({ version: cliente.version, nombre: 'Ana Morales López' }),
            200,
        )
        cola = await envios(s.id)
        const ultimo = JSON.parse(cola.at(-1)!.cuerpo)
        assert.equal(cola.at(-1)!.operacion, 'abonado_guardar')
        assert.equal(ultimo.nombre, 'Ana Morales López')
        assert.notProperty(ultimo, 'credenciales')
    })

    test('restablecer desde el panel: POST …/credenciales, config_cambiada con credenciales_iptv; ver contraseña auditada; cajero sin permiso', async ({
        client,
        assert,
    }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        const s = await altaOk(client, admin, planId, routerId)
        nodo.responder(`PUT /integracion/abonados/${s.id}`, () => ({ status: 200, cuerpo: {} }))
        await procesarClaveNodo(A, `servicio:${s.id}`)

        const r = await estado(
            client
                .post(`/api/v1/servicios/${s.id}/iptv/restablecer-credenciales`)
                .bearerToken(admin)
                .json({ contrasena: 'Nueva!Clave9' }),
            200,
        )
        assert.notProperty(r.body(), 'contrasena')
        const cola = await envios(s.id)
        assert.equal(cola.at(-1)!.operacion, 'abonado_credenciales')
        assert.deepInclude(JSON.parse(cola.at(-1)!.cuerpo), { usuario: s.iptv.usuario, contrasena: '***' })
        const evento = await db
            .from('audit.outbox')
            .where('evento', 'servicio.config_cambiada')
            .whereRaw(`payload->>'servicio_id' = ?`, [String(s.id)])
            .orderBy('id', 'desc')
            .firstOrFail()
        assert.deepEqual(evento.payload.campos, ['credenciales_iptv'])

        const ver = await estado(
            client.post(`/api/v1/servicios/${s.id}/iptv/ver-credenciales`).bearerToken(admin),
            200,
        )
        assert.equal(ver.body().contrasena, 'Nueva!Clave9')
        const auditado = await db
            .from('audit.acciones')
            .where({ accion: 'iptv.ver_credenciales', entidad_id: s.id })
            .firstOrFail()
        assert.notInclude(JSON.stringify(auditado), 'Nueva!Clave9')
        const cambios = JSON.stringify(
            await db.from('audit.cambios').where({ entidad_tipo: 'servicio', entidad_id: s.id }),
        )
        assert.notInclude(cambios, 'Nueva!Clave9')

        const { token: cajero } = await usuarioConRoles(['cajero'])
        await estado(client.post(`/api/v1/servicios/${s.id}/iptv/ver-credenciales`).bearerToken(cajero), 403)
        await estado(
            client
                .post(`/api/v1/servicios/${s.id}/iptv/restablecer-credenciales`)
                .bearerToken(cajero)
                .json({}),
            403,
        )

        const ficha = await estado(client.get(`/api/v1/servicios/${s.id}/iptv`).bearerToken(admin), 200)
        assert.containsSubset(ficha.body(), {
            usuario: s.iptv.usuario,
            origen_contrasena: 'argos',
            pantallas: 2,
            equipos: [],
        })
    })

    test('lecturas de servicios: iptv, adicionales y estado de Nodo (solo con nodo.ver)', async ({
        client,
        assert,
    }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        const s = await altaOk(client, admin, planId, routerId)
        const lista = await estado(
            client
                .get(`/api/v1/servicios?cliente_id=${s.cliente_id}`)
                .bearerToken(admin)
                .header('X-Empresa-Id', String(A)),
            200,
        )
        const fila = lista.body().data[0]
        assert.deepEqual(fila.adicionales, [])
        assert.equal(fila.iptv.usuario, s.iptv.usuario)
        assert.containsSubset(fila.nodo, { estado: 'pendiente', intentos: 0 })
        assert.isNumber(fila.nodo.envio_id)

        const { token: cajero } = await usuarioConRoles(['cajero'])
        const sinPermiso = await estado(
            client.get(`/api/v1/servicios/${s.id}`).bearerToken(cajero).header('X-Empresa-Id', String(A)),
            200,
        )
        assert.isNull(sinPermiso.body().nodo)
    })

    test('revocar un token de Nodo pide motivo (5 a 500) y lo guarda en la auditoría (◆4)', async ({
        client,
        assert,
    }) => {
        const generado = await new GenerarTokenNodo().execute({ nombre: 'Para revocar' }, contextoPrueba())
        const ruta = `/api/v1/integraciones/nodo/tokens/${generado.datos.id}/revocar`
        for (const cuerpo of [{}, { motivo: 'abc' }, { motivo: 'x'.repeat(501) }]) {
            const r = await estado(client.post(ruta).bearerToken(admin).json(cuerpo), 422)
            assert.equal(r.body().errors[0].field, 'motivo')
        }
        const r = await estado(
            client.post(ruta).bearerToken(admin).json({ motivo: 'Lo filtró un proveedor' }),
            200,
        )
        assert.isNotNull(r.body().revocado_en)
        const accion = await db
            .from('audit.acciones')
            .where({ accion: 'nodo.revocar_token', request_id: r.header('x-request-id')! })
            .firstOrFail()
        assert.equal(accion.entrada.motivo, 'Lo filtró un proveedor')
    })

    test('estado de Nodo sin envíos y con el conector apagado (pedido de A4 del 18 dic)', async ({
        client,
        assert,
    }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        const s = await altaOk(client, admin, planId, routerId)
        const leer = async () => {
            const r = await estado(
                client.get(`/api/v1/servicios/${s.id}`).bearerToken(admin).header('X-Empresa-Id', String(A)),
                200,
            )
            return r.body().nodo
        }
        // sin envíos todavía (la fila de la cola se borra solo para la prueba)
        await db.from('integraciones.nodo_envios').where('servicio_id', s.id).delete()
        assert.deepEqual(await leer(), {
            estado: 'sin_envios',
            envio_id: null,
            intentos: 0,
            proximo_intento_en: null,
            code: null,
            detail: null,
            actualizado_en: null,
        })
        // conector apagado: sin_conector
        await db.from('integraciones.nodo_conectores').where('empresa_id', A).update({ activo: false })
        try {
            assert.containsSubset(await leer(), { estado: 'sin_conector', envio_id: null })
        } finally {
            await db.from('integraciones.nodo_conectores').where('empresa_id', A).update({ activo: true })
        }
    })

    test('rutas de Nodo: conciliación con la forma de 0.4.4 y errores definitivos', async ({
        client,
        assert,
    }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        const zonaId = await crearZonaFila()
        const s = await altaOk(client, admin, planId, routerId)
        await db.from('core.clientes').where('id', s.cliente_id).update({ zona_id: zonaId })

        const r = await estado(comoNodo(client, 'get', '/iptv/abonados?limit=200', tokenNodo, A), 200)
        assert.property(r.body(), 'nextCursor')
        const elemento = r.body().data.find((d: { servicio_id: number }) => d.servicio_id === s.id)
        assert.containsSubset(elemento, {
            servicio_id: s.id,
            cliente_id: s.cliente_id,
            empresa_id: A,
            nombre: 'Ana Morales',
            plan_id: planId,
            estado: 'activo',
            aviso_mora: false,
            version: 1,
            usuario: s.iptv.usuario,
            abonado_id: null,
            plan_sincronizado: true,
        })
        assert.notProperty(elemento, 'credenciales')
        assert.notProperty(elemento, 'contrasena')

        // actualizado_desde en el futuro: nada
        const vacio = await estado(
            comoNodo(
                client,
                'get',
                `/iptv/abonados?actualizado_desde=${encodeURIComponent('2999-01-01T00:00:00Z')}`,
                tokenNodo,
                A,
            ),
            200,
        )
        assert.deepEqual(vacio.body(), { data: [], nextCursor: null })
        // empresa distinta a la cabecera
        const otra = await estado(comoNodo(client, 'get', `/iptv/abonados?empresa=${B}`, tokenNodo, A), 422)
        assert.equal(otra.body().code, 'servicio_no_coincide')
        // sin firma
        await estado(
            client.get('/api/v1/iptv/abonados').bearerToken(tokenNodo).header('X-Empresa-Id', String(A)),
            401,
        )

        const ahora = new Date().toISOString()
        const desconocido = await estado(
            comoNodo(client, 'post', '/iptv/abonados/999999999/primer-ingreso', tokenNodo, A, {
                ocurrido_en: ahora,
            }),
            404,
        )
        assert.equal(desconocido.body().code, 'servicio_desconocido')
        const noCoincide = await estado(
            comoNodo(client, 'post', `/iptv/abonados/${s.id}/primer-ingreso`, tokenNodo, A, {
                ocurrido_en: ahora,
                cliente_id: s.cliente_id + 1,
                campo_que_no_conoce: true,
            }),
            422,
        )
        assert.equal(noCoincide.body().code, 'servicio_no_coincide')

        // primer ingreso: una sola vez
        const primero = await estado(
            comoNodo(client, 'post', `/iptv/abonados/${s.id}/primer-ingreso`, tokenNodo, A, {
                ocurrido_en: '2026-12-17T10:00:00Z',
                cliente_id: s.cliente_id,
                empresa_id: A,
                extra: 'se ignora',
            }),
            200,
        )
        assert.isTrue(primero.body().nuevo)
        const segundo = await estado(
            comoNodo(client, 'post', `/iptv/abonados/${s.id}/primer-ingreso`, tokenNodo, A, {
                ocurrido_en: '2026-12-18T10:00:00Z',
            }),
            200,
        )
        assert.containsSubset(segundo.body(), { nuevo: false, primer_ingreso_en: '2026-12-17T10:00:00.000Z' })

        // servicio sin IPTV
        const internet = await db
            .from('core.servicios')
            .whereNot('tipo_servicio', 'iptv')
            .where('empresa_id', A)
            .first()
        if (internet) {
            const sin = await estado(
                comoNodo(client, 'post', `/iptv/abonados/${internet.id}/primer-ingreso`, tokenNodo, A, {
                    ocurrido_en: ahora,
                }),
                422,
            )
            assert.equal(sin.body().code, 'servicio_sin_iptv')
        }

        // retirado: 410
        await estado(
            client.post(`/api/v1/servicios/${s.id}/retirar`).bearerToken(admin).json({ motivo: 'baja' }),
            200,
        )
        const retirado = await estado(
            comoNodo(client, 'post', `/iptv/abonados/${s.id}/restablecer-credenciales`, tokenNodo, A, {}),
            410,
        )
        assert.equal(retirado.body().code, 'servicio_retirado')
        // y en la conciliación viene como baja
        const conBaja = await estado(comoNodo(client, 'get', '/iptv/abonados?limit=200', tokenNodo, A), 200)
        assert.equal(
            conBaja.body().data.find((d: { servicio_id: number }) => d.servicio_id === s.id).estado,
            'baja',
        )

        // el usuario de integración solo tiene sus tres permisos
        const tokenFila = await db
            .from('core.tokens_api')
            .orderBy('id', 'desc')
            .where('nombre', 'Nodo IPTV')
            .firstOrFail()
        assert.sameMembers(tokenFila.alcances.permisos, [...PERMISOS_NODO])
        await estado(
            client.get('/api/v1/clientes').bearerToken(tokenNodo).header('X-Empresa-Id', String(A)),
            403,
        )
    })

    test('Nodo pide restablecer: 202 y la contraseña nueva sale por la cola', async ({ client, assert }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        const s = await altaOk(client, admin, planId, routerId)
        nodo.responder(`PUT /integracion/abonados/${s.id}`, () => ({ status: 200, cuerpo: {} }))
        await procesarClaveNodo(A, `servicio:${s.id}`)
        const filaAntes = await db.from('core.servicios_iptv').where('servicio_id', s.id).firstOrFail()
        const antes = filaAntes.contrasena_cifrada

        const r = await estado(
            comoNodo(client, 'post', `/iptv/abonados/${s.id}/restablecer-credenciales`, tokenNodo, A, {
                solicitado_en: new Date().toISOString(),
                solicitado_por: 'operador nodo',
                cliente_id: s.cliente_id,
                empresa_id: A,
            }),
            202,
        )
        assert.deepEqual(r.body(), { servicio_id: s.id, estado: 'en_cola' })
        const fila = await db.from('core.servicios_iptv').where('servicio_id', s.id).firstOrFail()
        assert.notEqual(fila.contrasena_cifrada, antes)
        const cola = await envios(s.id)
        assert.equal(cola.at(-1)!.operacion, 'abonado_credenciales')

        nodo.responder(`POST /integracion/abonados/${s.id}/credenciales`, () => ({ status: 200, cuerpo: {} }))
        await procesarClaveNodo(A, `servicio:${s.id}`)
        const llegada = nodo.de(`POST /integracion/abonados/${s.id}/credenciales`)[0]!
        assert.equal(llegada.json.contrasena, descifrar(fila.contrasena_cifrada))
        const acciones = await db.from('audit.acciones').where('entidad_id', s.id).select('accion')
        assert.include(
            acciones.map((f) => f.accion),
            'iptv.solicitar_restablecimiento',
        )
    })

    test('decodificadores (N-A5): habilitado, configurado, fuera de orden y paso a otro abonado', async ({
        client,
        assert,
    }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        const s1 = await altaOk(client, admin, planId, routerId)
        const s2 = await altaOk(client, admin, planId, routerId)
        const equipoId = unico('stb')

        const habilitado = await estado(
            comoNodo(client, 'post', `/iptv/abonados/${s1.id}/equipos`, tokenNodo, A, {
                equipo_id: equipoId,
                mac: 'aa-bb-cc-dd-ee-01',
                serie: 'sn123',
                modo: 'stb',
                tipo: 'android_tv',
                accion: 'habilitado',
                ocurrido_en: '2026-12-17T10:00:00Z',
                cliente_id: s1.cliente_id,
                empresa_id: A,
            }),
            200,
        )
        assert.containsSubset(habilitado.body(), {
            resultado: 'aplicado',
            equipo: {
                equipo_id: equipoId,
                mac: 'AA:BB:CC:DD:EE:01',
                serie: 'SN123',
                modo: 'stb',
                estado: 'habilitado',
            },
        })
        const lista = await estado(
            client.get(`/api/v1/servicios/${s1.id}/equipos-cliente`).bearerToken(admin),
            200,
        )
        const deco = lista.body().data.find((e: { rol: string }) => e.rol === 'decodificador')
        assert.containsSubset(deco, {
            rol: 'decodificador',
            nodo: { equipo_id: equipoId, estado: 'habilitado' },
        })

        // aviso viejo: se ignora
        const viejo = await estado(
            comoNodo(client, 'post', `/iptv/abonados/${s1.id}/equipos`, tokenNodo, A, {
                equipo_id: equipoId,
                mac: null,
                modo: 'stb',
                accion: 'revocado',
                ocurrido_en: '2026-12-16T10:00:00Z',
            }),
            200,
        )
        assert.equal(viejo.body().resultado, 'ignorado')

        // una app sin MAC en el mismo servicio
        await estado(
            comoNodo(client, 'post', `/iptv/abonados/${s1.id}/equipos`, tokenNodo, A, {
                equipo_id: unico('app'),
                mac: null,
                modo: 'app',
                tipo: 'ios',
                accion: 'habilitado',
                ocurrido_en: '2026-12-17T11:00:00Z',
            }),
            200,
        )

        // pasa a otro abonado antes del revocado del anterior: se revoca solo
        const paso = await estado(
            comoNodo(client, 'post', `/iptv/abonados/${s2.id}/equipos`, tokenNodo, A, {
                equipo_id: equipoId,
                mac: 'AA:BB:CC:DD:EE:01',
                modo: 'stb',
                accion: 'habilitado',
                ocurrido_en: '2026-12-17T12:00:00Z',
            }),
            200,
        )
        assert.deepEqual(paso.body().revocado_en_servicios, [s1.id])
        const ficha1 = await estado(client.get(`/api/v1/servicios/${s1.id}/iptv`).bearerToken(admin), 200)
        assert.lengthOf(ficha1.body().equipos, 1)
        assert.equal(ficha1.body().equipos[0].modo, 'app')
        const ficha2 = await estado(client.get(`/api/v1/servicios/${s2.id}/iptv`).bearerToken(admin), 200)
        assert.equal(ficha2.body().equipos[0].equipo_id, equipoId)

        const eventos = await db
            .from('audit.outbox')
            .where('evento', 'servicio.equipos_cliente_cambiado')
            .whereRaw(`payload->>'servicio_id' IN (?, ?)`, [String(s1.id), String(s2.id)])
            .orderBy('id')
        assert.deepEqual(
            eventos.map((e) => [e.payload.servicio_id, e.payload.accion, e.payload.rol, e.payload.origen]),
            [
                [s1.id, 'agregado', 'decodificador', 'nodo'],
                [s1.id, 'agregado', 'decodificador', 'nodo'],
                [s1.id, 'revocado', 'decodificador', 'nodo'],
                [s2.id, 'agregado', 'decodificador', 'nodo'],
            ],
        )

        // el panel no agrega decodificadores a mano
        await estado(
            client
                .post(`/api/v1/servicios/${s1.id}/equipos-cliente`)
                .bearerToken(admin)
                .json({ rol: 'decodificador' }),
            422,
        )
    })

    test('vincular un abonado de Nodo (0.4.2): forma de la respuesta, errores definitivos e idempotencia', async ({
        client,
        assert,
    }) => {
        const planId = await planIptvSincronizado(client, admin, nodo)
        // conector apagado al crear: las credenciales de Argos nunca salieron
        await db.from('integraciones.nodo_conectores').where('empresa_id', A).update({ activo: false })
        const s = await altaOk(client, admin, planId, routerId)
        await db.from('integraciones.nodo_conectores').where('empresa_id', A).update({ activo: true })
        assert.lengthOf(await envios(s.id), 0)

        const usuario = unico('nodo')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .slice(0, 24)
        const cuerpo = {
            servicio_id: s.id,
            usuario,
            abonado_id: 'ab-77',
            nombre: 'ANA MORALES',
            contacto: { telefono: '1' },
        }
        const clave = unico('vincular')
        const r = await estado(
            comoNodo(client, 'post', '/iptv/vincular', tokenNodo, A, cuerpo, { 'Idempotency-Key': clave }),
            200,
        )
        assert.deepEqual(Object.keys(r.body()).toSorted(), [
            'aviso_mora',
            'cliente_id',
            'coincide_nombre',
            'contacto',
            'empresa_id',
            'estado',
            'nombre',
            'plan_id',
            'servicio_id',
            'version',
            'zona',
        ])
        assert.containsSubset(r.body(), {
            servicio_id: s.id,
            empresa_id: A,
            estado: 'activo',
            coincide_nombre: true,
        })
        assert.isAbove(r.body().version, 0)
        const ficha = await estado(client.get(`/api/v1/servicios/${s.id}/iptv`).bearerToken(admin), 200)
        assert.containsSubset(ficha.body(), { usuario, abonado_id: 'ab-77', origen_contrasena: 'nodo' })
        const ver = await estado(
            client.post(`/api/v1/servicios/${s.id}/iptv/ver-credenciales`).bearerToken(admin),
            200,
        )
        assert.isNull(ver.body().contrasena)
        // ligar no encola nada: Nodo aplica la respuesta
        assert.lengthOf(await envios(s.id), 0)

        // misma clave y cuerpo: la misma respuesta; otro cuerpo: 409 clave_reutilizada
        const repetida = await estado(
            comoNodo(client, 'post', '/iptv/vincular', tokenNodo, A, cuerpo, { 'Idempotency-Key': clave }),
            200,
        )
        assert.deepEqual(repetida.body(), r.body())
        const reutilizada = await estado(
            comoNodo(
                client,
                'post',
                '/iptv/vincular',
                tokenNodo,
                A,
                { ...cuerpo, abonado_id: 'otro' },
                { 'Idempotency-Key': clave },
            ),
            409,
        )
        assert.equal(reutilizada.body().code, 'clave_reutilizada')

        // otro abonado para el mismo servicio: 409 servicio_ya_vinculado
        const ya = await estado(
            comoNodo(client, 'post', '/iptv/vincular', tokenNodo, A, { ...cuerpo, abonado_id: 'ab-99' }),
            409,
        )
        assert.equal(ya.body().code, 'servicio_ya_vinculado')

        // un servicio con credenciales de Argos ya encoladas a Nodo: 409 servicio_ya_vinculado
        const otro = await altaOk(client, admin, planId, routerId)
        const conArgos = await estado(
            comoNodo(client, 'post', '/iptv/vincular', tokenNodo, A, {
                servicio_id: otro.id,
                usuario: 'libre1234',
                abonado_id: 'x1',
            }),
            409,
        )
        assert.equal(conArgos.body().code, 'servicio_ya_vinculado')

        // usuario de otro servicio del mismo Nodo: 409 iptv_usuario_ocupado
        await db.from('integraciones.nodo_conectores').where('empresa_id', A).update({ activo: false })
        const tercero = await altaOk(client, admin, planId, routerId)
        await db.from('integraciones.nodo_conectores').where('empresa_id', A).update({ activo: true })
        const ocupado = await estado(
            comoNodo(client, 'post', '/iptv/vincular', tokenNodo, A, {
                servicio_id: tercero.id,
                usuario,
                abonado_id: 'x2',
            }),
            409,
        )
        assert.equal(ocupado.body().code, 'iptv_usuario_ocupado')
        // formato inválido
        const formato = await estado(
            comoNodo(client, 'post', '/iptv/vincular', tokenNodo, A, {
                servicio_id: tercero.id,
                usuario: 'Con Espacio',
                abonado_id: 'x3',
            }),
            422,
        )
        assert.equal(formato.body().code, 'credenciales_invalidas')
        // nombre distinto: no rechaza
        const distinto = await estado(
            comoNodo(client, 'post', '/iptv/vincular', tokenNodo, A, {
                servicio_id: tercero.id,
                usuario: `${usuario}b`.slice(0, 32),
                abonado_id: 'x4',
                nombre: 'Otra Persona',
            }),
            200,
        )
        assert.isFalse(distinto.body().coincide_nombre)

        // restablecer después de ligar: la contraseña pasa a ser de Argos y sale por POST …/credenciales
        await estado(
            client
                .post(`/api/v1/servicios/${s.id}/iptv/restablecer-credenciales`)
                .bearerToken(admin)
                .json({}),
            200,
        )
        const cola = await envios(s.id)
        assert.equal(cola.at(-1)!.operacion, 'abonado_credenciales')
    })

    test('plan que pasa a tener IPTV: el servicio recibe credenciales y su alta a Nodo', async ({
        client,
        assert,
    }) => {
        const respuestaPlan = await estado(
            client
                .post('/api/v1/planes')
                .bearerToken(admin)
                .json({
                    nombre: unico('Plan'),
                    precio: '150.00',
                    bajada_kbps: 10000,
                    subida_kbps: 2000,
                    bajada_limitada_kbps: 1000,
                    subida_limitada_kbps: 500,
                    global: true,
                }),
            201,
        )
        const planInternet = respuestaPlan.body()
        const s = await altaOk(client, admin, planInternet.id, routerId)
        assert.isNull(s.iptv)
        const planMixto = await planIptvSincronizado(client, admin, nodo, {
            tipo_servicio: 'mixto',
            componentes: ['internet', 'iptv'],
            precio: '200.00',
            precio_iptv: '60.00',
        })
        await estado(
            client.put(`/api/v1/servicios/${s.id}`).bearerToken(admin).json({
                version: s.version,
                plan_id: planMixto,
                tipo_servicio: 'mixto',
            }),
            200,
        )
        const fila = await db.from('core.servicios_iptv').where('servicio_id', s.id).first()
        assert.exists(fila)
        const cola = await envios(s.id)
        assert.lengthOf(cola, 1)
        assert.equal(JSON.parse(cola[0]!.cuerpo).credenciales.contrasena, '***')
    })
})
