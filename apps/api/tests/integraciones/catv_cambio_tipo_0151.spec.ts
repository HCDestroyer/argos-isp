import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { contextoPrueba, estado, usuarioConRoles } from '#tests/ayudas'
import { crearClienteFila, crearEscenarioRouter, crearPlanFila } from '#tests/core/fabricas'
import {
    Simulado,
    configurarEquipos,
    limpiarEquipos,
    type Peticion,
} from '#tests/integraciones/equipos_simulado'
import { fijarEsperaReintentos } from '#integraciones/equipos/http'
import { limpiarPresupuestos } from '#integraciones/equipos/smartolt'
import { procesarCatv } from '#integraciones/equipos/cola'
import { MAX_INTENTOS_CATV } from '#integraciones/equipos/catv'
import CambiarTipoServicio from '#core/actions/cambiar_tipo_servicio'

/**
 * Contrato Iris 0.15.1 §13.4: `cambiar-tipo` enciende el CATV al agregar el cable y lo apaga al quitarlo,
 * con una orden explícita del motor de CATV (origen `cambio_tipo`), aunque el servicio ya no tenga el
 * componente. Sin vía remota o si la orden falla, el respaldo de §13.2 (`servicio.corte_manual_solicitado`).
 */

const so = new Simulado()
/** CATV de cada ONU en el SmartOLT simulado. */
const catvOnu = new Map<string, string>()
/** ONU cuyas llamadas fallan siempre con 500. */
const fallan = new Set<string>()

const PLAN_CABLE = { tipo_servicio: 'cable', componentes: '{cable}', bajada_kbps: null, subida_kbps: null }
const PLAN_MIXTO = { tipo_servicio: 'mixto', componentes: '{cable,internet}' }

function rutasSmartOlt() {
    const suelto = (accion: 'Disabled' | 'Enabled') => (p: Peticion) => {
        const externo = decodeURIComponent(p.ruta.split('/').pop()!)
        if (fallan.has(externo)) return { status: 500, cuerpo: { status: false, error: 'Internal error' } }
        catvOnu.set(externo, accion)
        return {
            status: 200,
            cuerpo: { status: true, response: accion === 'Disabled' ? 'CATV disabled' : 'CATV enabled' },
        }
    }
    so.responder('POST /api/onu/disable_catv/*', suelto('Disabled')).responder(
        'POST /api/onu/enable_catv/*',
        suelto('Enabled'),
    )
}

async function procesar() {
    await db
        .from('integraciones.catv_ordenes')
        .whereIn('estado', ['pendiente', 'en_curso'])
        .update({ proximo_intento_en: new Date(Date.now() - 1000) })
    return procesarCatv()
}

const ordenes = (servicioId: number) =>
    db.from('integraciones.catv_ordenes').where('servicio_id', servicioId).orderBy('id')
const respaldos = (servicioId: number) =>
    db.from('integraciones.cortes_manuales').where('servicio_id', servicioId).orderBy('id')
const eventos = (servicioId: number, nombre: string) =>
    db
        .from('audit.outbox')
        .where('evento', nombre)
        .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [servicioId])
        .orderBy('id')

async function conOnu(servicioId: number, instanciaId: number, catv = 'Enabled') {
    const externo = `tipo${servicioId}`
    await db.table('integraciones.equipos_servicio').insert({
        servicio_id: servicioId,
        empresa_id: 1,
        tipo: 'ont',
        serie: `ZTEG${servicioId}`,
        smartolt_external_id: externo,
        smartolt_instancia_id: instanciaId,
    })
    catvOnu.set(externo, catv)
    return externo
}

test.group('CATV al cambiar el tipo de servicio (Iris 0.15.1 §13.4)', (group) => {
    let instanciaId = 0
    let token = ''
    let routerId = 0

    /** Servicio activo creado por la API (el alta normal, con su IP si usa router). */
    async function servicio(client: any, planId: number, conRouter: boolean) {
        const r = await estado(
            client
                .post('/api/v1/servicios')
                .bearerToken(token)
                .json({
                    plantilla_facturacion_id: null,
                    cliente_id: await crearClienteFila(),
                    ...(conRouter ? { router_id: routerId } : { tipo_servicio: 'cable' }),
                    plan_id: planId,
                }),
            201,
        )
        return r.body() as { id: number; version: number }
    }

    function cambiarTipo(
        s: { id: number; version: number },
        planId: number,
        extra: Record<string, unknown> = {},
    ) {
        return new CambiarTipoServicio().execute(
            {
                id: s.id,
                plan_id: planId,
                motivo: 'otro',
                motivo_texto: 'cambio de tipo',
                version: s.version,
                origen_tipo: 'iris_orden',
                origen_id: `orden-${s.id}`,
                ...extra,
            },
            contextoPrueba(),
        )
    }

    group.setup(async () => {
        process.env.EQUIPOS_PERMITIR_HTTP = 'true'
        process.env.EQUIPOS_SIN_COLA = 'true'
        fijarEsperaReintentos(0)
        await so.iniciar()
        const admin = await usuarioConRoles(['admin'])
        token = admin.token
        return async () => {
            await so.detener()
            delete process.env.EQUIPOS_PERMITIR_HTTP
            delete process.env.EQUIPOS_SIN_COLA
        }
    })
    group.each.setup(async () => {
        so.limpiar()
        catvOnu.clear()
        fallan.clear()
        rutasSmartOlt()
        await db.from('integraciones.catv_ordenes').delete()
        await db.from('integraciones.equipos_servicio').delete()
        await limpiarEquipos()
        await limpiarPresupuestos()
        const equipos = await configurarEquipos({ smartolt: { url: so.url } })
        instanciaId = equipos.instanciaId!
        const escenario = await crearEscenarioRouter()
        routerId = escenario.routerId
    })
    group.each.teardown(async () => {
        await db.from('integraciones.catv_ordenes').delete()
        await db.from('integraciones.equipos_servicio').delete()
        await limpiarEquipos()
    })

    test('quitar el cable (mixto a internet): orden explícita de apagar por SmartOLT aunque ya no tenga cable', async ({
        client,
        assert,
    }) => {
        const s = await servicio(client, await crearPlanFila(PLAN_MIXTO), true)
        const externo = await conOnu(s.id, instanciaId)
        const r = await cambiarTipo(s, await crearPlanFila())
        assert.equal(r.tipo_servicio, 'internet')

        const [orden] = await ordenes(s.id)
        assert.include(orden, {
            accion: 'cortar',
            origen: 'cambio_tipo',
            via: 'smartolt',
            estado: 'pendiente',
        })
        await procesar()
        assert.equal(catvOnu.get(externo), 'Disabled')
        assert.include(so.peticiones.at(-1)!, { metodo: 'POST' })
        assert.include(so.peticiones.at(-1)!.ruta, `/api/onu/disable_catv/${externo}`)
        const [aplicada] = await ordenes(s.id)
        assert.equal(aplicada.estado, 'aplicado')
        const [cambio] = await eventos(s.id, 'catv.estado_cambiado')
        assert.include(cambio.payload, { a: 'deshabilitado', via: 'smartolt' })
        assert.lengthOf(await respaldos(s.id), 0)
    })

    test('agregar el cable (internet a mixto): orden de encender aunque Argos no lo haya cortado', async ({
        client,
        assert,
    }) => {
        const s = await servicio(client, await crearPlanFila(), true)
        const externo = await conOnu(s.id, instanciaId, 'Disabled')
        await cambiarTipo(s, await crearPlanFila(PLAN_MIXTO))
        const [orden] = await ordenes(s.id)
        assert.include(orden, { accion: 'reconectar', origen: 'cambio_tipo', estado: 'pendiente' })
        await procesar()
        assert.equal(catvOnu.get(externo), 'Enabled')
        const [cambio] = await eventos(s.id, 'catv.estado_cambiado')
        assert.include(cambio.payload, { a: 'habilitado' })
    })

    test('sin ONU: sin orden y respaldo a Iris (corte de un servicio que perdió el cable, sin_onu)', async ({
        client,
        assert,
    }) => {
        const s = await servicio(client, await crearPlanFila(PLAN_CABLE), false)
        const r = await cambiarTipo(s, await crearPlanFila(), { router_id: routerId })
        assert.equal(r.tipo_servicio, 'internet')
        assert.lengthOf(await ordenes(s.id), 0)
        const [respaldo] = await respaldos(s.id)
        assert.include(respaldo, { accion: 'corte', causa: 'sin_onu' })
        const [solicitado] = await eventos(s.id, 'servicio.corte_manual_solicitado')
        assert.include(solicitado.payload, { accion: 'corte', componente: 'cable' })

        // agregar el cable a un internet sin ONU pide la reconexión manual
        const otro = await servicio(client, await crearPlanFila(), true)
        await cambiarTipo(otro, await crearPlanFila(PLAN_MIXTO))
        const [reconexion] = await respaldos(otro.id)
        assert.include(reconexion, { accion: 'reconexion', causa: 'sin_onu' })
    })

    test('SmartOLT falla hasta agotar los intentos: catv.fallido y respaldo smartolt_fallo del corte', async ({
        client,
        assert,
    }) => {
        const s = await servicio(client, await crearPlanFila(PLAN_MIXTO), true)
        const externo = await conOnu(s.id, instanciaId)
        fallan.add(externo)
        await cambiarTipo(s, await crearPlanFila())
        for (let i = 0; i < MAX_INTENTOS_CATV; i++) await procesar()
        const [orden] = await ordenes(s.id)
        assert.equal(orden.estado, 'fallido')
        assert.lengthOf(await eventos(s.id, 'catv.fallido'), 1)
        const [respaldo] = await respaldos(s.id)
        assert.include(respaldo, { accion: 'corte', causa: 'smartolt_fallo' })
        assert.equal(Number(respaldo.catv_orden_id), Number(orden.id))
    })

    test('un cambio de tipo que no toca el cable no crea órdenes', async ({ client, assert }) => {
        const s = await servicio(client, await crearPlanFila(PLAN_CABLE), false)
        await conOnu(s.id, instanciaId)
        await cambiarTipo(s, await crearPlanFila(PLAN_MIXTO), { router_id: routerId })
        assert.lengthOf(await ordenes(s.id), 0)
        assert.lengthOf(await respaldos(s.id), 0)
    })
})
