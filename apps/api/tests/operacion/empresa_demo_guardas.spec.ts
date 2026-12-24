import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import EnviarNotificacion from '#notify/actions/enviar_notificacion'
import EnviarMensajeDirecto from '#notify/actions/enviar_mensaje_directo'
import { registrarCanal, reiniciarCanales } from '#notify/canales/registro'
import ConfigurarFel from '#fiscal/actions/configurar_fel'
import CertificarDte from '#fiscal/actions/certificar_dte'
import SolicitarCertificacion from '#fiscal/actions/solicitar_certificacion'
import { configuracionFel } from '#fiscal/fel/configuracion'
import { controlFelFalso } from '#fiscal/fel/falso'
import { llamarNodo, fijarFetchNodo } from '#integraciones/nodo/http'
import { insertarEnvioNodo, procesarClaveNodo } from '#integraciones/nodo/envios'
import { ErrorEquipos, llamar } from '#integraciones/equipos/http'
import ProcesarOrdenesCatv from '#integraciones/equipos/actions/procesar_ordenes_catv'
import { routerDispatcher } from '#network/routeros/consultas'
import AplicarRedServicio from '#network/routeros/actions/aplicar_red_servicio'
import ReconciliarRouterOS from '#network/routeros/actions/reconciliar_router'
import SondearRouters from '#network/routeros/actions/sondear_routers'
import SondearSesionesPpp from '#network/sesiones/actions/sondear_sesiones_ppp'
import type { FabricaClientes } from '#network/routeros/dispatcher'
import { construirRegistroAaa, valorRedis } from '#core/aaa'
import { resolverFuente } from '#billing/pasarelas/cuentas'
import { insertarEnvio, MOTIVO_HISTORIA_DEMO } from '#integraciones/webhooks_salientes'
import { cargarOperacionDemo } from '#operacion/demo/operacion'
import { DETALLE_EMPRESA_DEMO, MOTIVO_EMPRESA_DEMO } from '#shared/empresa_demo'
import { ErrorHorus, llamarHorus } from '#integraciones/horus/cliente'
import { consumoServicios, seguridadServicios, servicio360 } from '#integraciones/horus/consultas'
import AbrirEnHorus from '#integraciones/horus/actions/abrir_en_horus'
import { configHorus } from '#integraciones/horus/configuracion'
import { fijarConector, limpiarHorus } from '#tests/integraciones/horus_simulado'
import { crearCliente, crearServicio } from '#tests/notify/ayudas_notify'
import { contextoPrueba, soloEmpresaPrincipal, usuarioConRoles } from '#tests/ayudas'
import { CanalFalso } from '#tests/notify/ayudas_notify'
import { sinIntegracionesReales } from '#tests/operacion/integraciones_demo'

/**
 * Guardas de la empresa demo (`#shared/empresa_demo`): **nada sale a personas ni a equipos reales**
 * aunque la instalación tenga todo encendido. Cada salida se prueba con un transporte falso que cuenta
 * llamadas: con la empresa demo no se llama nunca y la omisión queda visible (`omitido`, `descartado` o
 * `empresa_demo`). `coa` (CoA y Disconnect) se prueba en `services/coa/test/dispatcher.test.ts`.
 */

interface Demo {
    empresaId: number
    routers: number[]
    servicios: Array<{
        id: number
        tipo_conexion: string
        estado: string
        user_ppp: string | null
        router_id: number | null
    }>
    dir: string
}

let cargando: Promise<Demo> | null = null

/** La empresa demo de `--empresa-demo` (la crea o la reusa si otra suite ya la cargó con la misma semilla). */
function demo(): Promise<Demo> {
    cargando ??= (async () => {
        const dir = await mkdtemp(join(tmpdir(), 'empresa-demo-guardas-'))
        const r = await cargarOperacionDemo({
            clientes: 25,
            empresas: 1,
            semilla: 5151,
            meses: 2,
            concurrencia: 4,
            forzar: false,
            reanudar: false,
            enviar: false,
            empresaDemo: true,
            archivoAvance: join(dir, 'avance.json'),
        })
        const empresaId = r.empresa_demo!.empresas[0]!.id
        // otra suite pudo dejarla inactiva (`soloEmpresaPrincipal`); al terminar vuelve a quedar así
        await db.from('core.empresas').where('id', empresaId).update({ activa: true })
        const routers = (await db
            .from('network.routers')
            .where('empresa_sugerida_id', empresaId)
            .orderBy('id')
            .select('id')) as Array<{ id: number }>
        const servicios = (await db
            .from('core.servicios')
            .where('empresa_id', empresaId)
            .orderBy('id')
            .select('id', 'tipo_conexion', 'estado', 'user_ppp', 'router_id')) as Demo['servicios']
        return { empresaId, routers: routers.map((x) => Number(x.id)), servicios, dir }
    })()
    return cargando
}

/** Fábrica de clientes RouterOS que cuenta: con la empresa demo nunca se llama. */
function fabricaQueCuenta() {
    const contador = { llamadas: 0 }
    const fabrica: FabricaClientes = () => {
        contador.llamadas++
        throw new Error('un router de la empresa demo no se contacta')
    }
    return { contador, fabrica }
}

test.group('operacion · guardas de la empresa demo', (group) => {
    group.each.setup(() => sinIntegracionesReales())
    group.each.timeout(600_000)
    group.teardown(async () => {
        const d = await cargando?.catch(() => null)
        if (d) await rm(d.dir, { recursive: true, force: true })
        reiniciarCanales()
        fijarFetchNodo()
        await soloEmpresaPrincipal()
    })

    test('notify: ningún canal envía; el envío queda omitido con el motivo', async ({ assert }) => {
        const d = await demo()
        const correo = new CanalFalso('correo')
        const telegram = new CanalFalso('telegram')
        registrarCanal('correo', correo)
        registrarCanal('telegram', telegram)
        try {
            const ids: number[] = []
            for (const canal of ['correo', 'telegram', 'whatsapp'] as const) {
                const [fila] = (await db
                    .table('notify.envios')
                    .insert({
                        origen: `prueba-demo:${canal}:${Date.now()}`,
                        evento: 'factura.emitida',
                        cliente_id: null,
                        empresa_id: d.empresaId,
                        canal,
                        destino: canal === 'correo' ? 'alguien@ejemplo.com' : '12345',
                        asunto: 'Su factura',
                        cuerpo: 'Hola',
                        estado: 'encolado',
                        variables: JSON.stringify({}),
                    })
                    .returning('id')) as Array<{ id: number }>
                ids.push(Number(fila!.id))
            }
            for (const id of ids) {
                const r = await new EnviarNotificacion().execute(
                    { envioId: id, intento: 1, maxIntentos: 1 },
                    contextoPrueba(),
                )
                assert.equal(r.estado, 'omitido')
                const envio = (await db.from('notify.envios').where('id', id).first()) as {
                    estado: string
                    motivo: string
                }
                assert.equal(envio.estado, 'omitido')
                assert.equal(envio.motivo, DETALLE_EMPRESA_DEMO)
            }
            // el mensaje directo (2FA, avisos a mano) tampoco sale
            const directo = await new EnviarMensajeDirecto().execute(
                {
                    canal: 'correo',
                    destino: 'alguien@ejemplo.com',
                    motivo: 'prueba',
                    cuerpo: 'Hola',
                    cliente_id: null,
                    empresa_id: d.empresaId,
                },
                contextoPrueba(),
            )
            // como un canal apagado: la fila queda `omitido` con el motivo (no salió)
            const filaDirecto = (await db.from('notify.envios').where('id', directo.envio_id).first()) as {
                estado: string
                motivo: string
            }
            assert.deepEqual(
                { estado: filaDirecto.estado, motivo: filaDirecto.motivo },
                { estado: 'omitido', motivo: DETALLE_EMPRESA_DEMO },
            )
            assert.equal(correo.llamadas + telegram.llamadas, 0)
        } finally {
            reiniciarCanales()
        }
    })

    test('FEL: un DTE de la demo siempre va al certificador falso y la empresa no acepta otro', async ({
        assert,
    }) => {
        const d = await demo()
        const fel = await configuracionFel(d.empresaId)
        const rechazo = (await new ConfigurarFel()
            .execute(
                {
                    empresa_id: d.empresaId,
                    proveedor: 'infile',
                    ambiente: 'pruebas',
                    modo: 'opcional',
                    version: fel.version,
                },
                { ...contextoPrueba(), empresaId: d.empresaId },
            )
            .catch((e: unknown) => e)) as { status?: number; errores?: Array<{ rule: string }> }
        assert.equal(rechazo.status, 422)
        assert.equal(rechazo.errores?.[0]?.rule, MOTIVO_EMPRESA_DEMO)
        // una factura pagada de la demo se manda a certificar (`fel.certificar`)
        const factura = (await db
            .from('billing.facturas')
            .where('empresa_id', d.empresaId)
            .where('estado', 'pagada')
            // una mora sin IVA no es documento fiscal: solo facturas de servicio
            .whereNot('tipo', 'mora')
            .whereNotExists((q) =>
                q.from('fiscal.dte').whereRaw('fiscal.dte.documento_id = billing.facturas.id'),
            )
            .select('id')
            .first()) as { id: number }
        const solicitud = await new SolicitarCertificacion().execute(
            { factura_id: Number(factura.id) },
            { ...contextoPrueba(), empresaId: d.empresaId },
        )
        const dte = solicitud.dte
        assert.isNotNull(dte)
        // alguien lo dejó con INFILE (configurado a mano o de antes): igual va al falso
        await db.from('fiscal.dte').where('id', dte!.id).update({ proveedor: 'infile' })
        const antes = controlFelFalso.llamadas.certificar
        const r = await new CertificarDte().execute({ dte_id: Number(dte!.id) }, contextoPrueba())
        assert.equal(r.estado, 'certificado')
        assert.equal(controlFelFalso.llamadas.certificar, antes + 1)
        const intento = await db
            .from('fiscal.dte_intentos')
            .where({ dte_id: dte!.id, operacion: 'validar', resultado: 'empresa_demo' })
            .first()
        assert.isNotNull(intento)
    })

    test('Nodo: ni lecturas ni escrituras; la cola queda descartada', async ({ assert }) => {
        const d = await demo()
        let llamadas = 0
        fijarFetchNodo(async () => {
            llamadas++
            return new Response('{}', { status: 200 })
        })
        try {
            const r = await llamarNodo(
                {
                    empresaId: d.empresaId,
                    activo: true,
                    urlBase: 'https://nodo.invalid',
                    token: 'token',
                    secretoSalida: 'secreto',
                    secretoEntrada: null,
                    erroresCifrado: [],
                },
                { metodo: 'GET', ruta: '/integracion/grupos', cuerpo: null },
            )
            assert.deepEqual(r, { tipo: 'sin_conexion', error: DETALLE_EMPRESA_DEMO })
            const servicio = d.servicios[0]!.id
            const envio = await db.transaction((trx) =>
                insertarEnvioNodo(trx, {
                    empresaId: d.empresaId,
                    operacion: 'abonado_estado',
                    metodo: 'POST',
                    ruta: `/integracion/abonados/${servicio}/estado`,
                    claveOrden: `servicio:${servicio}`,
                    servicioId: servicio,
                    planId: null,
                    version: 1,
                    cuerpo: { estado: 'activo' },
                }),
            )
            const paso = await procesarClaveNodo(d.empresaId, `servicio:${servicio}`)
            assert.equal(paso.descartados, 1)
            const fila = (await db.from('integraciones.nodo_envios').where('id', envio.envio_id).first()) as {
                estado: string
                ultimo_error: string
            }
            assert.deepEqual(
                { estado: fila.estado, ultimo_error: fila.ultimo_error },
                { estado: 'descartado', ultimo_error: DETALLE_EMPRESA_DEMO },
            )
            assert.equal(llamadas, 0)
        } finally {
            fijarFetchNodo()
        }
    })

    test('SmartOLT, GenieACS y CATV: el equipo del servicio demo no se contacta', async ({ assert }) => {
        const d = await demo()
        const servicio = d.servicios[0]!.id
        for (const sistema of ['smartolt', 'genieacs'] as const) {
            const error = await llamar({
                sistema,
                metodo: 'POST',
                base: 'https://127.0.0.1:9',
                ruta: '/api/onu/reboot/argos1',
                servicioId: servicio,
            }).catch((e: unknown) => e)
            assert.instanceOf(error, ErrorEquipos)
            assert.equal((error as ErrorEquipos).tipo, MOTIVO_EMPRESA_DEMO)
            assert.isFalse((error as ErrorEquipos).transitorio)
            const red = (await db
                .from('audit.red')
                .where({ tipo: sistema, servicio_id: servicio })
                .orderBy('id', 'desc')
                .first()) as { ok: boolean; respuesta: { resultado: string; motivo: string } }
            assert.deepEqual(
                { ok: red.ok, resultado: red.respuesta.resultado, motivo: red.respuesta.motivo },
                { ok: false, resultado: 'omitido', motivo: MOTIVO_EMPRESA_DEMO },
            )
        }
        // orden de CATV (corte de cable) de un servicio demo: cancelada con el motivo, sin catv.fallido
        const [orden] = (await db
            .table('integraciones.catv_ordenes')
            .insert({
                empresa_id: d.empresaId,
                servicio_id: servicio,
                via: 'smartolt',
                onu_external_id: `argos${servicio}`,
                accion: 'cortar',
                origen: 'estado_cambiado',
                proximo_intento_en: new Date(Date.now() - 1000),
            })
            .returning('id')) as Array<{ id: number }>
        const salida = await new ProcesarOrdenesCatv().execute(
            { orden_ids: [Number(orden!.id)] },
            contextoPrueba(),
        )
        assert.equal(salida.procesadas, 1)
        assert.equal(salida.fallidas, 0)
        const fila = (await db.from('integraciones.catv_ordenes').where('id', orden!.id).first()) as {
            estado: string
            error: string
        }
        assert.deepEqual(
            { estado: fila.estado, error: fila.error },
            { estado: 'cancelada', error: DETALLE_EMPRESA_DEMO },
        )
        const fallido = await db
            .from('audit.outbox')
            .where('evento', 'catv.fallido')
            .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [servicio])
            .first()
        assert.isNull(fallido)
    })

    test('RouterOS: aplicar, reconciliar y los sondeos nunca contactan un router de la demo', async ({
        assert,
    }) => {
        const d = await demo()
        const routerId = d.routers[0]!
        const router = await routerDispatcher(routerId)
        assert.isTrue(router!.empresa_demo)
        assert.isFalse(router!.con_credenciales)
        assert.isNull(router!.api.api_usuario)
        assert.isNull(router!.api.api_password)

        const { contador, fabrica } = fabricaQueCuenta()
        // un servicio sin PPPoE (WISP o IP fija): normalmente escribe cola, lease y ARP en el router
        const wisp = d.servicios.find(
            (s) => s.tipo_conexion !== 'pppoe' && s.router_id !== null && s.estado !== 'retirado',
        )
        assert.isDefined(wisp, 'la demo trae servicios WISP')
        const aplicado = await new AplicarRedServicio({ clientes: fabrica }).execute(
            { servicio_id: wisp!.id },
            contextoPrueba(),
        )
        assert.isNotEmpty(aplicado.routers)
        for (const r of aplicado.routers) {
            assert.equal(r.omitido, MOTIVO_EMPRESA_DEMO)
            assert.include(r.avisos, DETALLE_EMPRESA_DEMO)
            assert.lengthOf(r.cambios, 0)
        }
        // queda en la auditoría (una omisión visible)
        const auditada = await db
            .from('audit.acciones')
            .where({ accion: 'routeros.aplicar_servicio', entidad_id: wisp!.id })
            .orderBy('id', 'desc')
            .first()
        assert.isNotNull(auditada)

        const reconciliado = await new ReconciliarRouterOS({ clientes: fabrica }).execute(
            { router_id: wisp!.router_id!, motivo: 'manual' },
            contextoPrueba(),
        )
        assert.isTrue(reconciliado.omitido)
        assert.equal(reconciliado.motivo_omitido, MOTIVO_EMPRESA_DEMO)

        const ppp = await new SondearSesionesPpp({ clientes: fabrica }).execute(
            { router_id: routerId },
            contextoPrueba(),
        )
        assert.isTrue(ppp.omitido)
        assert.equal(ppp.motivo_omitido, MOTIVO_EMPRESA_DEMO)

        const sondeo = await new SondearRouters({ clientes: fabrica }).execute(
            { sin_contacto_desde_s: 1, router_ids: d.routers },
            contextoPrueba(),
        )
        assert.lengthOf(sondeo.sondeados, 0)
        assert.includeMembers(sondeo.omitidos_empresa_demo ?? [], [routerId])
        assert.equal(contador.llamadas, 0)
    })

    test('RADIUS: /aaa/authorize rechaza los usuarios PPPoE de la demo (registro como retirado, lápida)', async ({
        assert,
    }) => {
        const d = await demo()
        const activo = d.servicios.find(
            (s) => s.tipo_conexion === 'pppoe' && s.estado === 'activo' && s.user_ppp,
        )
        assert.isDefined(activo)
        const registro = await construirRegistroAaa(activo!.user_ppp!)
        assert.equal(registro!.estado, 'retirado')
        const valor = valorRedis(registro!)
        assert.deepInclude(valor, { eliminado: true, user_ppp: activo!.user_ppp })
    })

    test('pasarelas y débito: la empresa demo cobra solo con la pasarela de laboratorio', async ({
        assert,
    }) => {
        const d = await demo()
        for (const uso of ['pago_en_linea', 'debito'] as const) {
            const fuente = await resolverFuente(db.connection(), d.empresaId, uso)
            assert.equal(fuente.proveedor, 'falsa')
            assert.isNull(fuente.cuenta)
            assert.equal(fuente.adaptador.nombre, 'falsa')
        }
    })

    test('Horus: la API no se llama por un servicio, cliente o router demo; queda el motivo', async ({
        assert,
    }) => {
        const d = await demo()
        const servicio = d.servicios[0]!.id
        const { cliente_id: clienteDemo } = (await db
            .from('core.servicios')
            .where('id', servicio)
            .select('cliente_id')
            .firstOrFail()) as { cliente_id: number }
        const real = await crearServicio(await crearCliente(), undefined, 1)

        // fetch falso que cuenta y guarda los cuerpos: la demo nunca llega a él
        const fetchOriginal = globalThis.fetch
        const cuerpos: string[] = []
        globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
            cuerpos.push(String(init?.body ?? ''))
            return new Response(JSON.stringify({ items: [], url: null }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            })
        }) as typeof fetch
        await fijarConector({ url_base: 'https://horus.invalid' })
        try {
            const config = await configHorus()
            // la puerta: llamarHorus con un servicio, cliente o router demo no sale ni abre pausa
            for (const de of [
                { servicioIds: [real, servicio] },
                { clienteId: clienteDemo },
                { routerId: d.routers[0]! },
            ]) {
                const error = await llamarHorus(
                    config,
                    'POST',
                    '/api/v1/integrations/ip-lookup',
                    {},
                    { de },
                ).then(
                    () => null,
                    (e: unknown) => e,
                )
                assert.instanceOf(error, ErrorHorus)
                assert.equal((error as ErrorHorus).tipo, MOTIVO_EMPRESA_DEMO)
                assert.equal((error as ErrorHorus).message, DETALLE_EMPRESA_DEMO)
                assert.isFalse((error as ErrorHorus).transitorio)
            }

            // consulta 360: sin llamada, con el motivo en `error`
            const l360 = await servicio360(servicio)
            assert.containsSubset(l360, { conector: 'activo', datos: null, error: DETALLE_EMPRESA_DEMO })

            // listas solo de la demo: sin llamada, cada ítem con `error: 'empresa_demo'`
            const consumo = await consumoServicios([servicio], {
                desde: '2026-11-01T06:00:00.000Z',
                hasta: '2026-12-01T06:00:00.000Z',
                granularidad: 'total',
            })
            assert.deepEqual(
                consumo.items.map((i) => [i.servicio_id, i.error]),
                [[servicio, MOTIVO_EMPRESA_DEMO]],
            )
            const seguridad = await seguridadServicios([servicio])
            assert.deepEqual(
                seguridad.items.map((i) => [i.servicio_id, i.error]),
                [[servicio, MOTIVO_EMPRESA_DEMO]],
            )

            // «Ver en Horus»: 422 con el motivo (auditado como error)
            const { usuario } = await usuarioConRoles(['admin'])
            for (const destino of [
                { tipo: 'servicio' as const, id_externo: String(servicio) },
                { tipo: 'cliente' as const, id_externo: String(clienteDemo) },
                { tipo: 'router' as const, id_externo: String(d.routers[0]!) },
            ]) {
                const ctx = contextoPrueba(usuario.id)
                const error = await new AbrirEnHorus().execute({ destino }, ctx).then(
                    () => null,
                    (e: unknown) => e as { status: number; detail?: string; message: string },
                )
                assert.equal(error?.status, 422)
                const auditada = (await db
                    .from('audit.acciones')
                    .where({ request_id: ctx.requestId, accion: 'horus.abrir' })
                    .first()) as { error: string | null } | null
                assert.include(auditada?.error ?? '', MOTIVO_EMPRESA_DEMO)
            }
            assert.lengthOf(cuerpos, 0, 'ninguna llamada de la demo llegó a Horus')

            // lista mixta: solo el servicio real viaja; el demo queda omitido
            const mixta = await seguridadServicios([servicio, real])
            assert.lengthOf(cuerpos, 1)
            assert.deepEqual(JSON.parse(cuerpos[0]!).items, [{ external_service_id: real }])
            assert.equal(mixta.items.find((i) => i.servicio_id === servicio)!.error, MOTIVO_EMPRESA_DEMO)
            assert.notEqual(mixta.items.find((i) => i.servicio_id === real)!.error, MOTIVO_EMPRESA_DEMO)
            // la omisión no abrió la pausa de la espera exponencial
            const salud = (await db.from('integraciones.horus_salud').where('id', 1).first()) as {
                fallos_seguidos: number
            } | null
            assert.equal(salud?.fallos_seguidos ?? 0, 0)
        } finally {
            globalThis.fetch = fetchOriginal
            await limpiarHorus()
        }
    })

    test('webhooks a Iris y Horus: la historia se descarta con constancia; lo nuevo y lo real salen', async ({
        assert,
    }) => {
        const d = await demo()
        const historia = (await db
            .from('audit.outbox')
            .whereRaw(`(payload->>'empresa_id')::bigint = ?`, [d.empresaId])
            .orderBy('id')
            .select('id', 'evento', 'payload')
            .first()) as { id: number; evento: string; payload: Record<string, unknown> }
        for (const tabla of ['integraciones.iris_envios', 'integraciones.horus_envios']) {
            const id = await insertarEnvio(tabla, {
                outboxId: historia.id,
                evento: historia.evento,
                empresaId: d.empresaId,
                payload: historia.payload,
            })
            const fila = (await db.from(tabla).where('id', id!).first()) as {
                estado: string
                ultimo_error: string
                proximo_intento_en: Date | null
            }
            assert.deepEqual(
                { estado: fila.estado, ultimo_error: fila.ultimo_error, proximo: fila.proximo_intento_en },
                { estado: 'descartado', ultimo_error: MOTIVO_HISTORIA_DEMO, proximo: null },
            )
        }
        // después de la marca: un hecho nuevo de la demo y uno de la empresa real salen (pendientes)
        for (const empresaId of [d.empresaId, 1]) {
            const [nuevo] = (await db
                .table('audit.outbox')
                .insert({
                    evento: 'cliente.actualizado',
                    payload: JSON.stringify({ empresa_id: empresaId, cliente_id: 1, campos: ['nombre'] }),
                })
                .returning('id')) as Array<{ id: number }>
            const id = await insertarEnvio('integraciones.iris_envios', {
                outboxId: nuevo!.id,
                evento: 'cliente.actualizado',
                empresaId,
                payload: { empresa_id: empresaId },
            })
            const fila = (await db.from('integraciones.iris_envios').where('id', id!).first()) as {
                estado: string
            }
            assert.equal(fila.estado, 'pendiente', `empresa ${empresaId}`)
        }
    })
})
