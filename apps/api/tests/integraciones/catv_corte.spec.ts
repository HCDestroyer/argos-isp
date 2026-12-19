import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { estado, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearPlanFila, crearServicioFila } from '#tests/core/fabricas'
import { servicioCable } from '#tests/integraciones/ayudas_iris_0150'
import {
    Simulado,
    configurarEquipos,
    limpiarEquipos,
    type Peticion,
} from '#tests/integraciones/equipos_simulado'
import { fijarEsperaReintentos } from '#integraciones/equipos/http'
import { limpiarPresupuestos } from '#integraciones/equipos/smartolt'
import { procesarCatv } from '#integraciones/equipos/cola'
import { ConsumidorCatv } from '#integraciones/equipos/consumidor_catv'
import { ConsumidorCortesManuales } from '#integraciones/equipos/consumidor_cortes'
import { causaParaIris } from '#integraciones/equipos/cortes_manuales'

/**
 * Lotes T3b y T3c (`contratos/tipos-servicio.md` §5 y §5 bis): corte y reconexión del CATV por SmartOLT
 * (`disable_catv` / `enable_catv`, lotes `bulk_*` con `async=1`, confirmación) y por el ACS (TR-069 con la
 * ruta del modelo), con el respaldo a Iris cuando ninguna vía puede. SmartOLT y GenieACS simulados.
 */

const so = new Simulado()
const acs = new Simulado()
const catv = new ConsumidorCatv()
const cortes = new ConsumidorCortesManuales()

const RUTA = 'InternetGatewayDevice.X_CATV.Enable'
const MODELO_ACS = 'HG8145X6'

/** CATV de cada ONU en el SmartOLT simulado (`Enabled` / `Disabled` / no soportado). */
const catvOnu = new Map<string, string>()
/** Respuesta forzada de `disable_catv` / `enable_catv` sueltos (una vez por ONU). */
const forzado = new Map<string, { status: number; cuerpo: unknown }>()
/** Parámetros del ACS simulado por dispositivo. */
const parametrosAcs = new Map<string, string>()

let outbox = 900_000_000

function rutasSmartOlt() {
    const suelto = (accion: 'Disabled' | 'Enabled') => (p: Peticion) => {
        const externo = decodeURIComponent(p.ruta.split('/').pop()!)
        const f = forzado.get(externo)
        if (f) {
            forzado.delete(externo)
            return { status: f.status, cuerpo: f.cuerpo }
        }
        if (catvOnu.get(externo) === 'CATV not supported by ONU-Type') {
            return {
                status: 400,
                cuerpo: { status: false, error: 'Invalid parameters: CATV not supported by ONU-Type' },
            }
        }
        catvOnu.set(externo, accion)
        return {
            status: 200,
            cuerpo: { status: true, response: accion === 'Disabled' ? 'CATV disabled' : 'CATV enabled' },
        }
    }
    const lote = (accion: 'Disabled' | 'Enabled') => (p: Peticion) => {
        const response: Record<string, string> = {}
        for (const id of (p.form.get('onus_external_ids') ?? '').split(',')) {
            if (catvOnu.get(id) === 'CATV not supported by ONU-Type') {
                response[id] = `ONU ${id}: CATV not supported by ONU-Type`
            } else {
                response[id] = 'The action was queued and is being processed.'
                catvOnu.set(id, accion)
            }
        }
        return { status: 200, cuerpo: { status: true, response_code: 'success', response } }
    }
    so.responder('POST /api/onu/disable_catv/*', suelto('Disabled'))
        .responder('POST /api/onu/enable_catv/*', suelto('Enabled'))
        .responder('POST /api/onu/bulk_disable_catv', lote('Disabled'))
        .responder('POST /api/onu/bulk_enable_catv', lote('Enabled'))
        .responder('POST /api/onu/check_bulk_task_status', (p) => {
            const response: Record<string, unknown> = {}
            for (const id of (p.form.get('onus_external_ids') ?? '').split(',')) {
                // la ONU «sinTarea» no tiene la tarea: Argos lee get_onus_catv_statuses
                response[id] = id.endsWith('sintarea')
                    ? { status: 'no_task' }
                    : {
                          status: 'succeeded',
                          action: catvOnu.get(id) === 'Disabled' ? 'disable_catv' : 'enable_catv',
                          attempts: 1,
                          error_message: null,
                      }
            }
            return { status: 200, cuerpo: { status: true, response_code: 'success', response } }
        })
        .responder('GET /api/onu/get_onus_catv_statuses', () => ({
            status: 200,
            cuerpo: {
                status: true,
                response: [...catvOnu].map(([id, s]) => ({ unique_external_id: id, catv_status: s })),
            },
        }))
}

function rutasAcs() {
    const doc = (id: string) => {
        const valor = parametrosAcs.get(id)
        return {
            _id: id,
            _deviceId: { _ProductClass: MODELO_ACS, _SerialNumber: id },
            ...(valor === undefined
                ? {}
                : {
                      InternetGatewayDevice: {
                          X_CATV: {
                              Enable: { _value: valor === 'true', _type: 'xsd:boolean', _writable: true },
                          },
                      },
                  }),
        }
    }
    acs.responder('GET /devices/', (p) => {
        const q = JSON.parse(p.consulta.get('query') ?? '{}') as Record<string, string>
        const id = q._id ?? [...parametrosAcs.keys()][0]
        return { status: 200, cuerpo: id && parametrosAcs.has(id) ? [doc(id)] : [] }
    }).responder('POST /devices/*', (p) => {
        const id = decodeURIComponent(p.ruta.split('/')[2]!)
        const tarea = p.json as { name: string; parameterValues?: Array<[string, string, string]> }
        if (tarea.name === 'setParameterValues') {
            for (const [ruta, valor] of tarea.parameterValues ?? []) {
                if (ruta === RUTA) parametrosAcs.set(id, valor === '1' || valor === 'true' ? 'true' : 'false')
            }
        }
        return { status: 200, cuerpo: { _id: 'tarea-1', name: tarea.name } }
    })
}

/** Pone el servicio en `a` y pasa `servicio.estado_cambiado` (id de outbox único) por los dos consumidores. */
async function cambiarEstado(servicioId: number, a: string, id = ++outbox) {
    await db.from('core.servicios').where('id', servicioId).update({ estado: a })
    const evento = {
        id,
        evento: 'servicio.estado_cambiado',
        payload: { servicio_id: servicioId, empresa_id: 1, de: 'activo', a, motivo: 'prueba' },
    }
    await catv.procesar(evento)
    await cortes.procesar(evento)
    return id
}

/** Lleva las órdenes vencidas (adelanta las esperas para no dormir en la prueba). */
async function procesar() {
    await db
        .from('integraciones.catv_ordenes')
        .whereIn('estado', ['pendiente', 'en_curso'])
        .update({ proximo_intento_en: new Date(Date.now() - 1000) })
    return procesarCatv()
}

const ordenes = (servicioId: number) =>
    db.from('integraciones.catv_ordenes').where('servicio_id', servicioId).orderBy('id')
async function ordenDe(servicioId: number, i = 0) {
    const lista = await ordenes(servicioId)
    return lista[i]
}
async function nombres(lista: Promise<Array<{ evento: string }>>) {
    const filas = await lista
    return filas.map((e) => e.evento)
}
async function cuerpoDe(peticion: Promise<{ body: () => any }>) {
    const r = await peticion
    return r.body()
}
const respaldos = (servicioId: number) =>
    db.from('integraciones.cortes_manuales').where('servicio_id', servicioId).orderBy('id')
const catvDe = async (servicioId: number) =>
    db
        .from('integraciones.equipos_servicio')
        .where('servicio_id', servicioId)
        .first()
        .then((f) => f?.catv_estado ?? null)
const eventosCatv = (servicioId: number) =>
    db
        .from('audit.outbox')
        .whereIn('evento', ['catv.estado_cambiado', 'catv.fallido'])
        .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [servicioId])
        .orderBy('id')

async function conOnu(servicioId: number, instanciaId: number, externo = `argos${servicioId}`) {
    await db.table('integraciones.equipos_servicio').insert({
        servicio_id: servicioId,
        empresa_id: 1,
        tipo: 'ont',
        serie: `ZTEG${servicioId}`,
        smartolt_external_id: externo,
        smartolt_instancia_id: instanciaId,
    })
    catvOnu.set(externo, 'Enabled')
    return externo
}

async function conEquipoAcs(servicioId: number, dispositivo = `DEV-${servicioId}`) {
    await db.table('integraciones.equipos_servicio').insert({
        servicio_id: servicioId,
        empresa_id: 1,
        tipo: 'ont',
        serie: `HWTC${servicioId}`,
        modelo: MODELO_ACS,
        acs_device_id: dispositivo,
    })
    parametrosAcs.set(dispositivo, 'true')
    return dispositivo
}

async function modeloAcs() {
    await db.table('integraciones.acs_modelos_catv').insert({
        empresa_id: 1,
        modelo: MODELO_ACS,
        ruta: RUTA,
        valor_encendido: '1',
        valor_apagado: '0',
        tipo_valor: 'xsd:boolean',
    })
}

test.group('CATV por SmartOLT y por el ACS (T3b, T3c)', (group) => {
    let instanciaId = 0
    let panel = ''

    group.setup(async () => {
        process.env.EQUIPOS_PERMITIR_HTTP = 'true'
        process.env.EQUIPOS_SIN_COLA = 'true'
        fijarEsperaReintentos(0)
        await so.iniciar()
        await acs.iniciar()
        const admin = await usuarioConRoles(['admin'])
        panel = admin.token
        return async () => {
            await so.detener()
            await acs.detener()
            delete process.env.EQUIPOS_PERMITIR_HTTP
            delete process.env.EQUIPOS_SIN_COLA
        }
    })
    group.each.setup(async () => {
        so.limpiar()
        acs.limpiar()
        catvOnu.clear()
        forzado.clear()
        parametrosAcs.clear()
        rutasSmartOlt()
        rutasAcs()
        await db.from('integraciones.catv_ordenes').delete()
        await db.from('integraciones.equipos_servicio').delete()
        await db.from('integraciones.acs_modelos_catv').delete()
        await limpiarEquipos()
        await limpiarPresupuestos()
        const r = await configurarEquipos({ smartolt: { url: so.url }, acs: { url: acs.url } })
        instanciaId = r.instanciaId!
    })
    group.each.teardown(async () => {
        await db.from('integraciones.catv_ordenes').delete()
        await db.from('integraciones.equipos_servicio').delete()
        await db.from('integraciones.acs_modelos_catv').delete()
        await limpiarEquipos()
    })

    test('SmartOLT: corta al suspender y reconecta al activar; confirma y emite catv.estado_cambiado', async ({
        assert,
    }) => {
        const cable = await servicioCable()
        const externo = await conOnu(cable.id, instanciaId)
        await cambiarEstado(cable.id, 'suspendido')
        let [orden] = await ordenes(cable.id)
        assert.include(orden, {
            via: 'smartolt',
            accion: 'cortar',
            estado: 'pendiente',
            onu_external_id: externo,
        })
        assert.lengthOf(await respaldos(cable.id), 0, 'gestionable: sin respaldo a Iris')

        await procesar()
        ;[orden] = await ordenes(cable.id)
        assert.include(orden, { estado: 'aplicado', tarea_smartolt: 'sincrona' })
        assert.equal(await catvDe(cable.id), 'deshabilitado')
        assert.lengthOf(so.de('/api/onu/disable_catv/'), 1)

        await cambiarEstado(cable.id, 'activo')
        await procesar()
        const lista = await ordenes(cable.id)
        assert.deepEqual(
            lista.map((o) => [o.accion, o.estado]),
            [
                ['cortar', 'aplicado'],
                ['reconectar', 'aplicado'],
            ],
        )
        assert.equal(await catvDe(cable.id), 'habilitado')
        const eventos = await eventosCatv(cable.id)
        assert.deepEqual(
            eventos.map((e) => [e.evento, e.payload.de, e.payload.a, e.payload.via]),
            [
                ['catv.estado_cambiado', null, 'deshabilitado', 'smartolt'],
                ['catv.estado_cambiado', 'deshabilitado', 'habilitado', 'smartolt'],
            ],
        )
        const red = await db.from('audit.red').where({ tipo: 'smartolt', servicio_id: cable.id })
        assert.lengthOf(red, 2, 'cada llamada a SmartOLT queda en audit.red')
        assert.notInclude(JSON.stringify(red), 'token-smartolt-secreto')
        const auditoria = await db.from('audit.acciones').where('accion', 'catv.procesar_ordenes').first()
        assert.isNotNull(auditoria)
    })

    test('limitado no toca el CATV; de suspendido a limitado reconecta', async ({ assert }) => {
        const cable = await servicioCable()
        await conOnu(cable.id, instanciaId)
        await cambiarEstado(cable.id, 'limitado')
        assert.lengthOf(await ordenes(cable.id), 0)
        await procesar()
        assert.lengthOf(so.peticiones, 0, 'limitado: cero llamadas a SmartOLT')

        await cambiarEstado(cable.id, 'suspendido')
        await procesar()
        await cambiarEstado(cable.id, 'limitado')
        await procesar()
        const pasos = await ordenes(cable.id)
        assert.deepEqual(
            pasos.map((o) => [o.accion, o.estado]),
            [
                ['cortar', 'aplicado'],
                ['reconectar', 'aplicado'],
            ],
        )
    })

    test('mixto: solo el componente cable va a SmartOLT; internet nunca', async ({ assert }) => {
        const planMixto = await crearPlanFila({
            tipo_servicio: 'mixto',
            componentes: ['internet', 'cable'],
            precio: '200.00',
            precio_cable: '50.00',
        })
        const mixto = await crearServicioFila({
            cliente_id: await crearClienteFila(),
            plan_id: planMixto,
            tipo_servicio: 'mixto',
            estado: 'activo',
        })
        await conOnu(mixto, instanciaId)
        const internet = await crearServicioFila({ cliente_id: await crearClienteFila(), estado: 'activo' })
        await conOnu(internet, instanciaId)

        await cambiarEstado(mixto, 'suspendido')
        await cambiarEstado(internet, 'suspendido')
        await procesar()
        assert.include(await ordenDe(mixto), { accion: 'cortar', estado: 'aplicado' })
        assert.lengthOf(await ordenes(internet), 0)
        assert.lengthOf(so.de(`/api/onu/disable_catv/argos${internet}`), 0)
    })

    test('idempotencia por origen_outbox_id; varias ONU van en un lote async y se confirman', async ({
        assert,
    }) => {
        const a = await servicioCable()
        const b = await servicioCable()
        const c = await servicioCable()
        await conOnu(a.id, instanciaId)
        await conOnu(b.id, instanciaId)
        await conOnu(c.id, instanciaId, `argos${c.id}sintarea`)
        const id = await cambiarEstado(a.id, 'suspendido')
        // el mismo evento otra vez: no crea otra orden
        await cambiarEstado(a.id, 'suspendido', id)
        assert.lengthOf(await ordenes(a.id), 1)
        await cambiarEstado(b.id, 'suspendido')
        await cambiarEstado(c.id, 'suspendido')

        await procesar()
        const lote = so.de('/api/onu/bulk_disable_catv')
        assert.lengthOf(lote, 1)
        assert.equal(lote[0]!.form.get('async'), '1')
        assert.lengthOf(so.de('/api/onu/disable_catv/'), 0)
        for (const s of [a, b, c]) {
            assert.include(await ordenDe(s.id), { estado: 'en_curso', tarea_smartolt: 'lote' })
        }

        await procesar()
        assert.lengthOf(so.de('/api/onu/check_bulk_task_status'), 1)
        assert.lengthOf(so.de('/api/onu/get_onus_catv_statuses'), 1, 'sin tarea: se lee el estado del CATV')
        for (const s of [a, b, c]) {
            assert.include(await ordenDe(s.id), { estado: 'aplicado' })
            assert.equal(await catvDe(s.id), 'deshabilitado')
        }
    })

    test('dos workers a la vez: la orden sale una sola vez', async ({ assert }) => {
        const cable = await servicioCable()
        await conOnu(cable.id, instanciaId)
        await cambiarEstado(cable.id, 'suspendido')
        await Promise.all([procesarCatv(), procesarCatv(), procesarCatv()])
        assert.lengthOf(so.de('/api/onu/disable_catv/'), 1)
        assert.include(await ordenDe(cable.id), { estado: 'aplicado' })
    })

    test('429 de SmartOLT: espera lo que pide sin contar el intento y después corta', async ({ assert }) => {
        const cable = await servicioCable()
        const externo = await conOnu(cable.id, instanciaId)
        forzado.set(externo, {
            status: 429,
            cuerpo: {
                status: false,
                error: 'Too many requests',
                error_code: 'rate_limit_exceeded',
                retry_after: 7,
            },
        })
        await cambiarEstado(cable.id, 'suspendido')
        await procesarCatv()
        let [orden] = await ordenes(cable.id)
        assert.include(orden, { estado: 'pendiente', intentos: 0 })
        const espera = new Date(orden.proximo_intento_en).getTime() - Date.now()
        assert.isAbove(espera, 4000)
        assert.isBelow(espera, 9000)
        // la cuenta quedó frenada: ninguna llamada mientras tanto
        await procesar()
        assert.lengthOf(so.de('/api/onu/disable_catv/'), 1)

        await limpiarPresupuestos()
        await procesar()
        ;[orden] = await ordenes(cable.id)
        assert.include(orden, { estado: 'aplicado', intentos: 0 })
    })

    test('no soportado sin ruta en el ACS: no_soportado, catv.fallido y respaldo a Iris', async ({
        assert,
    }) => {
        const cable = await servicioCable()
        const externo = await conOnu(cable.id, instanciaId)
        catvOnu.set(externo, 'CATV not supported by ONU-Type')
        await cambiarEstado(cable.id, 'suspendido')
        await procesar()
        const [orden] = await ordenes(cable.id)
        assert.include(orden, { estado: 'derivada' })
        assert.equal(await catvDe(cable.id), 'no_soportado')
        const [respaldo] = await respaldos(cable.id)
        assert.include(respaldo, { accion: 'corte', causa: 'catv_no_soportado', catv_orden_id: orden.id })
        assert.equal(Number(orden.corte_manual_id), Number(respaldo.id))
        assert.deepEqual(await nombres(eventosCatv(cable.id)), ['catv.estado_cambiado', 'catv.fallido'])
        // otra suspensión ya no llama a SmartOLT: el CATV no se puede cortar ahí
        await cambiarEstado(cable.id, 'activo')
        await cambiarEstado(cable.id, 'suspendido')
        await procesar()
        assert.lengthOf(so.de('/api/onu/disable_catv/'), 1)
    })

    test('no soportado en SmartOLT con la ruta del modelo en el ACS: pasa al ACS (cambio de vía)', async ({
        assert,
    }) => {
        const cable = await servicioCable()
        const externo = await conOnu(cable.id, instanciaId)
        catvOnu.set(externo, 'CATV not supported by ONU-Type')
        await db
            .from('integraciones.equipos_servicio')
            .where('servicio_id', cable.id)
            .update({ acs_device_id: 'DEV-X', smartolt_onu_tipo: MODELO_ACS })
        parametrosAcs.set('DEV-X', 'true')
        await modeloAcs()
        await cambiarEstado(cable.id, 'suspendido')
        await procesar()
        await procesar()
        const lista = await ordenes(cable.id)
        assert.deepEqual(
            lista.map((o) => [o.via, o.estado, o.origen]),
            [
                ['smartolt', 'derivada', 'estado_cambiado'],
                ['acs', 'aplicado', 'cambio_via'],
            ],
        )
        assert.equal(parametrosAcs.get('DEV-X'), 'false')
        assert.lengthOf(await respaldos(cable.id), 0)
    })

    test('ACS: corta y reconecta con la ruta del modelo y confirma leyendo el parámetro', async ({
        assert,
    }) => {
        await modeloAcs()
        const cable = await servicioCable()
        const dispositivo = await conEquipoAcs(cable.id)
        await cambiarEstado(cable.id, 'suspendido')
        await procesar()
        assert.include(await ordenDe(cable.id), { via: 'acs', estado: 'aplicado' })
        assert.equal(parametrosAcs.get(dispositivo), 'false')
        assert.equal(await catvDe(cable.id), 'deshabilitado')
        const tarea = acs.de('/devices/').find((p) => p.metodo === 'POST')!
        assert.deepEqual(tarea.json, {
            name: 'setParameterValues',
            parameterValues: [[RUTA, '0', 'xsd:boolean']],
        })

        await cambiarEstado(cable.id, 'activo')
        await procesar()
        assert.equal(parametrosAcs.get(dispositivo), 'true')
        assert.equal(await catvDe(cable.id), 'habilitado')
        assert.lengthOf(so.peticiones, 0, 'sin ONU en SmartOLT no se llama a SmartOLT')
        const red = await db.from('audit.red').where({ tipo: 'genieacs', servicio_id: cable.id })
        assert.isAtLeast(red.length, 4)
    })

    test('ACS sin la ruta del modelo: ninguna orden y respaldo acs_sin_parametro (a Iris como catv_no_soportado)', async ({
        assert,
    }) => {
        const cable = await servicioCable()
        await conEquipoAcs(cable.id)
        await cambiarEstado(cable.id, 'suspendido')
        await procesar()
        assert.lengthOf(await ordenes(cable.id), 0)
        assert.lengthOf(acs.peticiones, 0, 'sin ruta nunca se inventa un parámetro')
        const [respaldo] = await respaldos(cable.id)
        assert.include(respaldo, { accion: 'corte', causa: 'acs_sin_parametro' })
        assert.equal(causaParaIris('acs_sin_parametro'), 'catv_no_soportado')
        assert.equal(causaParaIris('acs_fallo'), 'smartolt_fallo')
        assert.equal(causaParaIris('acs_sin_parametro', true), 'acs_sin_parametro')
    })

    test('intentos agotados: fallido, catv.fallido, respaldo smartolt_fallo y reintentar por la API', async ({
        client,
        assert,
    }) => {
        const cable = await servicioCable()
        await conOnu(cable.id, instanciaId)
        so.responder('POST /api/onu/disable_catv/*', () => ({
            status: 400,
            cuerpo: { status: false, error: "Invalid parameters: OLT wasn't able to process the command" },
        }))
        await cambiarEstado(cable.id, 'suspendido')
        for (let i = 0; i < 4; i++) await procesar()
        const [orden] = await ordenes(cable.id)
        assert.include(orden, { estado: 'fallido', intentos: 4 })
        assert.include(await respaldos(cable.id).then((l) => l[0]), {
            accion: 'corte',
            causa: 'smartolt_fallo',
        })
        assert.deepEqual(await nombres(eventosCatv(cable.id)), ['catv.fallido'])

        const vista = await estado(client.get(`/api/v1/servicios/${cable.id}/catv`).bearerToken(panel), 200)
        assert.containsSubset(vista.body(), {
            servicio_id: cable.id,
            cable: true,
            via: 'smartolt',
            puede_reintentar: true,
            ultima_orden: { estado: 'fallido', via: 'smartolt', accion: 'cortar' },
            respaldo: { causa: 'smartolt_fallo' },
        })

        // la OLT vuelve: reintentar corta y cancela la solicitud a Iris
        rutasSmartOlt()
        const r = await estado(
            client
                .post(`/api/v1/servicios/${cable.id}/catv/reintentar`)
                .bearerToken(panel)
                .header('Idempotency-Key', `catv-${cable.id}`),
            200,
        )
        assert.containsSubset(r.body(), { ultima_orden: { estado: 'pendiente', origen: 'reintento' } })
        await procesar()
        assert.include(await ordenDe(cable.id, 1), { estado: 'aplicado' })
        const [respaldo] = await respaldos(cable.id)
        assert.isTrue(respaldo.estado === 'cancelada' || respaldo.cancelada_en !== null)
        // sin fallo no hay nada que reintentar
        await estado(client.post(`/api/v1/servicios/${cable.id}/catv/reintentar`).bearerToken(panel), 409)
    })

    test('catálogo de rutas TR-069 por modelo: crear, repetido, editar con versión, probar y quitar', async ({
        client,
        assert,
    }) => {
        const crear = (cuerpo: object) =>
            client.post('/api/v1/integraciones/acs/modelos-catv').bearerToken(panel).json(cuerpo)
        const base = {
            modelo: MODELO_ACS,
            ruta: RUTA,
            valor_encendido: '1',
            valor_apagado: '0',
            tipo_valor: 'xsd:boolean',
        }
        const creado = await cuerpoDe(estado(crear(base), 201))
        assert.include(creado, { modelo: MODELO_ACS, ruta: RUTA, version: 1, prueba_ok: null })
        await estado(crear({ ...base, modelo: MODELO_ACS.toLowerCase() }), 409)
        await estado(crear({ ...base, modelo: 'Otro', ruta: 'InternetGatewayDevice.*.Enable' }), 422)
        await estado(crear({ ...base, modelo: 'Otro', valor_apagado: '1' }), 422)

        // probar sin servicio: lee lo guardado de un equipo de esa clase
        const cable = await servicioCable()
        await conEquipoAcs(cable.id, 'DEV-P')
        const prueba = await cuerpoDe(
            estado(
                client
                    .post(`/api/v1/integraciones/acs/modelos-catv/${creado.id}/probar`)
                    .bearerToken(panel)
                    .json({}),
                200,
            ),
        )
        assert.include(prueba, { ok: true, valor: 'true', estado: 'encendido', en_vivo: false })
        assert.isTrue(prueba.modelo.prueba_ok)
        // en vivo con el servicio: getParameterValues y lectura
        const vivo = await cuerpoDe(
            estado(
                client
                    .post(`/api/v1/integraciones/acs/modelos-catv/${creado.id}/probar`)
                    .bearerToken(panel)
                    .json({ servicio_id: cable.id }),
                200,
            ),
        )
        assert.include(vivo, { ok: true, en_vivo: true, dispositivo: 'DEV-P' })
        assert.equal(acs.de('/devices/DEV-P/tasks').at(-1)!.json.name, 'getParameterValues')

        // editar la ruta borra la prueba; versión vieja: 409
        const editar = (cuerpo: object) =>
            client.put(`/api/v1/integraciones/acs/modelos-catv/${creado.id}`).bearerToken(panel).json(cuerpo)
        await estado(editar({ ...base, version: 99 }), 409)
        const editado = await cuerpoDe(
            estado(editar({ ...base, ruta: 'Device.X_CATV.RFEnable', version: 1 }), 200),
        )
        assert.include(editado, { ruta: 'Device.X_CATV.RFEnable', version: 2, prueba_ok: null })
        const lista = await cuerpoDe(
            estado(client.get('/api/v1/integraciones/acs/modelos-catv').bearerToken(panel), 200),
        )
        assert.lengthOf(lista.data, 1)
        const eventos = await db
            .from('audit.outbox')
            .where('evento', 'equipos.config_cambiada')
            .whereRaw(`payload->>'accion' = 'modelo_catv'`)
        assert.isAtLeast(eventos.length, 3)

        await estado(
            client.delete(`/api/v1/integraciones/acs/modelos-catv/${creado.id}`).bearerToken(panel),
            204,
        )
        assert.lengthOf(await db.from('integraciones.acs_modelos_catv'), 0)
        // soporte no edita el catálogo, pero sí reintenta
        const soporte = await usuarioConRoles(['soporte'])
        await estado(
            client.post('/api/v1/integraciones/acs/modelos-catv').bearerToken(soporte.token).json(base),
            403,
        )
    })

    test('Configuración de TV: probar una ruta sin guardarla, uso por modelo, modelos sin ruta y servicios por modelo', async ({
        client,
        assert,
    }) => {
        const base = {
            modelo: MODELO_ACS,
            ruta: RUTA,
            valor_encendido: '1',
            valor_apagado: '0',
            tipo_valor: 'xsd:boolean',
        }
        const cable = await servicioCable()
        await conEquipoAcs(cable.id, 'DEV-S')
        const probar = (cuerpo: object) =>
            client.post('/api/v1/integraciones/acs/modelos-catv/probar').bearerToken(panel).json(cuerpo)

        // ◆7: sin guardar, lee lo que guarda el ACS de la clase; nada queda en la tabla ni sale un evento
        const eventosAntes = await db.from('audit.outbox').where('evento', 'equipos.config_cambiada')
        const prueba = await cuerpoDe(estado(probar(base), 200))
        assert.include(prueba, { ok: true, valor: 'true', estado: 'encendido', en_vivo: false })
        assert.equal(prueba.clase_producto, MODELO_ACS)
        assert.notProperty(prueba, 'modelo')
        assert.lengthOf(await db.from('integraciones.acs_modelos_catv'), 0)
        // en vivo: solo getParameterValues, nunca setParameterValues
        const vivo = await cuerpoDe(estado(probar({ ...base, servicio_id: cable.id }), 200))
        assert.include(vivo, { ok: true, en_vivo: true, dispositivo: 'DEV-S' })
        const tareas = acs.de('/devices/DEV-S/tasks').map((p) => (p.json as { name: string }).name)
        assert.deepEqual([...new Set(tareas)], ['getParameterValues'])
        assert.equal(parametrosAcs.get('DEV-S'), 'true')
        const eventosDespues = await db.from('audit.outbox').where('evento', 'equipos.config_cambiada')
        assert.equal(eventosDespues.length, eventosAntes.length)
        // auditada con el permiso de probar
        const auditoria = await db
            .from('audit.acciones')
            .where('accion', 'acs.probar_modelo_catv')
            .orderBy('id', 'desc')
            .first()
        assert.equal(auditoria.resultado, 'ok')
        // ruta inválida, valores iguales y una ruta que el equipo no tiene
        await estado(probar({ ...base, ruta: 'InternetGatewayDevice.*.Enable' }), 422)
        await estado(probar({ ...base, valor_apagado: '1' }), 422)
        const sinParametro = await cuerpoDe(estado(probar({ ...base, ruta: 'Device.X_OTRO.Enable' }), 200))
        assert.isFalse(sinParametro.ok)
        assert.match(sinParametro.error, /no informó el parámetro/)
        // soporte no tiene el permiso de probar
        const soporte = await usuarioConRoles(['soporte'])
        await estado(
            client
                .post('/api/v1/integraciones/acs/modelos-catv/probar')
                .bearerToken(soporte.token)
                .json(base),
            403,
        )

        // ◆9: modelos del ACS sin ruta (sin mayúsculas), con sus servicios de cable
        acs.responder('GET /devices/', (p) => {
            const proyeccion = p.consulta.get('projection') ?? ''
            if (proyeccion.startsWith('_deviceId._ProductClass')) {
                return {
                    status: 200,
                    cuerpo: [
                        { _id: 'a', _deviceId: { _ProductClass: MODELO_ACS, _Manufacturer: 'Huawei' } },
                        { _id: 'b', _deviceId: { _ProductClass: 'F670L', _Manufacturer: 'ZTE' } },
                        { _id: 'c', _deviceId: { _ProductClass: 'F670L', _Manufacturer: 'ZTE' } },
                        { _id: 'd', _deviceId: { _ProductClass: 'EG8145V5', _Manufacturer: 'Huawei' } },
                        { _id: 'e', _deviceId: {} },
                    ],
                }
            }
            return { status: 200, cuerpo: [] }
        })
        const otro = await servicioCable()
        await db.table('integraciones.equipos_servicio').insert({
            servicio_id: otro.id,
            empresa_id: 1,
            tipo: 'ont',
            serie: `ZTEG${otro.id}`,
            modelo: 'f670l',
            acs_device_id: 'DEV-F',
        })
        const vistos = await cuerpoDe(
            estado(client.get('/api/v1/integraciones/acs/modelos-vistos').bearerToken(panel), 200),
        )
        assert.deepEqual(
            vistos.data.map((m: any) => [m.modelo, m.equipos, m.servicios_cable]),
            [
                ['F670L', 2, 1],
                [MODELO_ACS, 1, 1],
                ['EG8145V5', 1, 0],
            ],
        )
        assert.include(vistos, { leidos: 5, truncado: false })
        // al guardar la ruta del modelo, deja de salir y la lista cuenta sus servicios de cable
        await estado(
            client
                .post('/api/v1/integraciones/acs/modelos-catv')
                .bearerToken(panel)
                .json({ ...base, modelo: MODELO_ACS.toLowerCase() }),
            201,
        )
        const vistos2 = await cuerpoDe(
            estado(client.get('/api/v1/integraciones/acs/modelos-vistos').bearerToken(panel), 200),
        )
        assert.notInclude(
            vistos2.data.map((m: any) => m.modelo),
            MODELO_ACS,
        )
        const lista = await cuerpoDe(
            estado(client.get('/api/v1/integraciones/acs/modelos-catv').bearerToken(panel), 200),
        )
        assert.equal(lista.data[0].servicios_cable, 1)
        // un servicio retirado no cuenta
        await db.from('core.servicios').where('id', cable.id).update({ estado: 'retirado' })
        const lista2 = await cuerpoDe(
            estado(client.get('/api/v1/integraciones/acs/modelos-catv').bearerToken(panel), 200),
        )
        assert.equal(lista2.data[0].servicios_cable, 0)

        // ◆8: GET /servicios?modelo_onu= (sin mayúsculas) y tipo_servicio=cable
        const porModelo = await cuerpoDe(
            estado(
                client.get('/api/v1/servicios?modelo_onu=F670L&tipo_servicio=cable').bearerToken(panel),
                200,
            ),
        )
        assert.deepEqual(
            porModelo.data.map((x: any) => x.id),
            [otro.id],
        )
        const ninguno = await cuerpoDe(
            estado(client.get('/api/v1/servicios?modelo_onu=NOEXISTE').bearerToken(panel), 200),
        )
        assert.lengthOf(ninguno.data, 0)

        // ACS caído: 502 acs_no_responde; apagado: 409
        acs.responder('GET /devices/', () => ({ status: 500, cuerpo: { error: 'x' } }))
        const caido = await estado(
            client.get('/api/v1/integraciones/acs/modelos-vistos').bearerToken(panel),
            502,
        )
        assert.match(caido.body().type, /acs_no_responde/)
        await db.from('integraciones.acs_config').update({ activo: false })
        await estado(client.get('/api/v1/integraciones/acs/modelos-vistos').bearerToken(panel), 409)
        await estado(probar(base), 409)
    })
})
