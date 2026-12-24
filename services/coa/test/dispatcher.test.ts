import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { decidir, EventoInvalido, leerEvento, type EventoServicio } from '../src/decision.ts'
import { leerConfig } from '../src/config.ts'
import { Dispatcher } from '../src/dispatcher.ts'
import { ClienteNasUdp } from '../src/nas.ts'
import {
    AlmacenMemoria,
    CLAVE,
    RATE_ACTIVO,
    RATE_LIMITADO,
    SECRET,
    servicio,
    sesion,
    silencio,
    SUSPENDIDO,
    TIMEOUT_ACK_MS,
    TIMEOUT_CORTO_MS,
} from './ayudas.ts'
import { NasSimulado } from './nas_simulado.ts'

function estado(de: string, a: string): EventoServicio {
    return leerEvento('servicio.estado_cambiado', { servicio_id: 101, de, a, motivo: 'prueba' })!
}

describe('decidir (tabla del PM, RouterOS 7.24.5)', () => {
    const casos: Array<[string, string, string, Record<string, string> | null]> = [
        [
            'activo',
            'suspendido',
            'coa',
            {
                'Mikrotik-Rate-Limit': '256k/256k',
                'Mikrotik-Address-List': 'suspendidos',
                'Filter-Id': 'argos-corte.in',
            },
        ],
        [
            'limitado',
            'suspendido',
            'coa',
            {
                'Mikrotik-Rate-Limit': '256k/256k',
                'Mikrotik-Address-List': 'suspendidos',
                'Filter-Id': 'argos-corte.in',
            },
        ],
        ['activo', 'limitado', 'coa', { 'Mikrotik-Rate-Limit': RATE_LIMITADO }],
        ['limitado', 'activo', 'coa', { 'Mikrotik-Rate-Limit': RATE_ACTIVO }],
        ['suspendido', 'activo', 'disconnect', null],
        ['suspendido', 'limitado', 'disconnect', null],
        ['activo', 'retirado', 'disconnect', null],
        ['suspendido', 'retirado', 'disconnect', null],
        // `contratos/instalacion.md`: el pendiente no tiene sesión (aaa lo rechaza); sin sesión no se envía nada.
        ['pendiente_instalacion', 'activo', 'disconnect', null],
        ['pendiente_instalacion', 'retirado', 'disconnect', null],
    ]
    for (const [de, a, accion, atributos] of casos) {
        it(`${de} → ${a}: ${accion}`, () => {
            const d = decidir(estado(de, a), servicio({ estado: a as never }), SUSPENDIDO)
            assert.equal(d.accion, accion)
            if (d.accion === 'coa') assert.deepEqual(d.atributos, atributos)
        })
    }

    it('la cadena de A1 tal cual (con override o ráfaga), sin recalcular', () => {
        const d = decidir(
            estado('limitado', 'activo'),
            servicio({ rate_limit: '5M/20M 10M/40M 4M/16M 16/16 8 1M/4M' }),
            SUSPENDIDO,
        )
        assert.deepEqual(d, {
            accion: 'coa',
            razon: 'velocidad: limitado → activo',
            atributos: { 'Mikrotik-Rate-Limit': '5M/20M 10M/40M 4M/16M 16/16 8 1M/4M' },
        })
    })

    it('sin la cadena de A1: CoA con error, nunca un rate-limit armado con kbps', () => {
        const d = decidir(
            estado('activo', 'limitado'),
            servicio({ estado: 'limitado', rate_limit_limitado: null, error_rate_limit: 'API caída' }),
            SUSPENDIDO,
        )
        assert.deepEqual(d, {
            accion: 'coa',
            razon: 'velocidad: activo → limitado',
            atributos: {},
            error: 'API caída',
        })
    })

    it('evento superado (el servicio ya cambió otra vez) o servicio inexistente: nada', () => {
        assert.equal(
            decidir(estado('activo', 'suspendido'), servicio({ estado: 'activo' }), SUSPENDIDO).accion,
            'nada',
        )
        assert.equal(decidir(estado('activo', 'suspendido'), null, SUSPENDIDO).accion, 'nada')
    })

    it('config: ips / prefijo_v6 / router → Disconnect; solo plan → CoA según el estado', () => {
        const config = (campos: string[]) =>
            leerEvento('servicio.config_cambiada', { servicio_id: 101, campos })!
        for (const c of ['ips', 'prefijo_v6', 'router', 'credenciales']) {
            assert.equal(decidir(config(['plan', c]), servicio(), SUSPENDIDO).accion, 'disconnect')
        }
        // Credenciales (cambió user_ppp o pass_ppp): Disconnect para que reconecte con las nuevas,
        // en cualquier estado (el suspendido vuelve a entrar con el perfil de corte).
        assert.deepEqual(decidir(config(['credenciales']), servicio(), SUSPENDIDO), {
            accion: 'disconnect',
            razon: 'cambió credenciales',
        })
        assert.equal(
            decidir(config(['credenciales']), servicio({ estado: 'suspendido' }), SUSPENDIDO).accion,
            'disconnect',
        )
        assert.deepEqual(
            leerEvento('servicio.config_cambiada', { servicio_id: 7, campos: ['credenciales'] }),
            {
                evento: 'servicio.config_cambiada',
                servicio_id: 7,
                campos: ['credenciales'],
            },
        )
        assert.deepEqual(decidir(config(['plan']), servicio({ estado: 'limitado' }), SUSPENDIDO), {
            accion: 'coa',
            razon: 'cambió el plan',
            atributos: { 'Mikrotik-Rate-Limit': RATE_LIMITADO },
        })
        assert.equal(decidir(config(['plan']), servicio({ estado: 'suspendido' }), SUSPENDIDO).accion, 'nada')
        // arbol_pcq: ni CoA de velocidad ni de plan (lo hacen las listas del árbol)
        assert.equal(
            decidir(config(['plan']), servicio({ control_velocidad: 'arbol_pcq' }), SUSPENDIDO).accion,
            'nada',
        )
        assert.equal(
            decidir(
                estado('activo', 'limitado'),
                servicio({ estado: 'limitado', control_velocidad: 'arbol_pcq' }),
                SUSPENDIDO,
            ).accion,
            'nada',
        )
        assert.equal(
            decidir(
                estado('activo', 'suspendido'),
                servicio({ estado: 'suspendido', control_velocidad: 'arbol_pcq' }),
                SUSPENDIDO,
            ).accion,
            'coa',
        )
        // Reuso en modo simple: el perfil PPP con la cola padre solo se asigna al conectar.
        assert.equal(
            decidir(config(['plan']), servicio({ reuso: 4, control_velocidad: 'simple' }), SUSPENDIDO).accion,
            'disconnect',
        )
        assert.equal(decidir(config([]), servicio(), SUSPENDIDO).accion, 'nada')
        // Estrategia por capas (control-velocidad.md §7): pcq_plan sin CoA de velocidad; perfil del
        // plan → Disconnect al cambiar de plan; radius_rate_limit sin perfil del plan → CoA.
        assert.equal(
            decidir(
                estado('activo', 'limitado'),
                servicio({ estado: 'limitado', aplicacion: 'pcq_plan' }),
                SUSPENDIDO,
            ).accion,
            'nada',
        )
        assert.equal(
            decidir(config(['plan']), servicio({ aplicacion: 'perfil_ppp', grupo: 'plan-3' }), SUSPENDIDO)
                .accion,
            'disconnect',
        )
        assert.equal(
            decidir(
                config(['plan']),
                servicio({ aplicacion: 'radius_rate_limit', grupo: null, reuso: 4 }),
                SUSPENDIDO,
            ).accion,
            'coa',
        )
        // PPPoE con colas simples (bug del PM, 5 nov): la cola estática la reescribe el dispatcher de
        // RouterOS; ni CoA de velocidad (limitar/activar) ni de plan. Suspender sigue siendo CoA.
        for (const [de, a] of [
            ['activo', 'limitado'],
            ['limitado', 'activo'],
        ] as const) {
            assert.equal(
                decidir(
                    estado(de, a),
                    servicio({ estado: a, aplicacion: 'cola_simple', grupo: null }),
                    SUSPENDIDO,
                ).accion,
                'nada',
            )
        }
        assert.equal(
            decidir(config(['plan']), servicio({ aplicacion: 'cola_simple', grupo: null }), SUSPENDIDO)
                .accion,
            'nada',
        )
        assert.equal(
            decidir(
                estado('activo', 'suspendido'),
                servicio({ estado: 'suspendido', aplicacion: 'cola_simple', grupo: null }),
                SUSPENDIDO,
            ).accion,
            'coa',
        )
    })

    it('config: router con motivo union_routers (mismo MikroTik) → nada; otro cambio de router sigue en Disconnect', () => {
        const config = (campos: string[], motivo?: string) =>
            leerEvento('servicio.config_cambiada', {
                servicio_id: 101,
                campos,
                ...(motivo ? { motivo } : {}),
            })!
        assert.deepEqual(decidir(config(['router'], 'union_routers'), servicio(), SUSPENDIDO), {
            accion: 'nada',
            razon: 'unión de routers: mismo equipo, la sesión sigue',
        })
        assert.equal(decidir(config(['router']), servicio(), SUSPENDIDO).accion, 'disconnect')
        assert.equal(
            decidir(config(['router'], 'plan_temporal'), servicio(), SUSPENDIDO).accion,
            'disconnect',
        )
        // La unión no cambia direcciones; si un evento las trajera, siguen reconectando.
        assert.equal(
            decidir(config(['router', 'ips'], 'union_routers'), servicio(), SUSPENDIDO).accion,
            'disconnect',
        )
    })

    it('config: credenciales con motivo clave_importada (la clave que ya usa el CPE) → nada; sin motivo sigue en Disconnect', () => {
        const config = (campos: string[], motivo?: string) =>
            leerEvento('servicio.config_cambiada', {
                servicio_id: 101,
                campos,
                ...(motivo ? { motivo } : {}),
            })!
        assert.deepEqual(decidir(config(['credenciales'], 'clave_importada'), servicio(), SUSPENDIDO), {
            accion: 'nada',
            razon: 'clave importada: es la que ya usa el CPE, la sesión sigue',
        })
        assert.equal(decidir(config(['credenciales']), servicio(), SUSPENDIDO).accion, 'disconnect')
        assert.equal(
            decidir(config(['credenciales'], 'union_routers'), servicio(), SUSPENDIDO).accion,
            'disconnect',
        )
        // si el mismo evento trajera otro cambio de red, sigue reconectando
        assert.equal(
            decidir(config(['credenciales', 'ips'], 'clave_importada'), servicio(), SUSPENDIDO).accion,
            'disconnect',
        )
    })

    it('leerEvento: ignora otros eventos y rechaza payloads fuera del catálogo', () => {
        assert.equal(leerEvento('pago.registrado', {}), null)
        assert.throws(() => leerEvento('servicio.estado_cambiado', { servicio_id: 'x' }), EventoInvalido)
        assert.throws(
            () => leerEvento('servicio.estado_cambiado', { servicio_id: 1, de: 'activo', a: 'cortado' }),
            EventoInvalido,
        )
    })
})

describe('Dispatcher (NAS simulado por UDP, almacén en memoria)', () => {
    const nas = new NasSimulado({ ip: '127.0.0.1', secret: SECRET })
    let almacen: AlmacenMemoria
    let dispatcher: Dispatcher

    before(() => nas.iniciar())
    after(() => nas.cerrar())

    beforeEach(() => {
        nas.modo = 'ack'
        nas.recibidos.length = 0
        almacen = new AlmacenMemoria()
        almacen.servicios.set(101, servicio({ estado: 'suspendido' }))
        almacen.sesiones.set(101, [sesion()])
        dispatcher = conTimeout(TIMEOUT_ACK_MS)
    })

    /** Dispatcher contra el NAS simulado; las pruebas de timeout usan uno corto. */
    function conTimeout(timeoutMs: number) {
        return new Dispatcher({
            almacen,
            nas: new ClienteNasUdp(),
            claveSecretos: CLAVE,
            suspendido: SUSPENDIDO,
            puertoNas: nas.puerto,
            timeoutMs,
            reintentos: 3,
            esperaMs: 10,
            log: silencio,
        })
    }

    const suspender = (id: number | string = 1) => ({
        id,
        evento: 'servicio.estado_cambiado',
        payload: { servicio_id: 101, de: 'activo', a: 'suspendido', motivo: 'corte' },
        requestId: 'req-1',
    })

    it('suspender → un CoA-Request a la sesión con el perfil de corte; ACK en audit.red', async () => {
        const r = await dispatcher.procesar(suspender())
        assert.deepEqual(r.sesiones, [{ sesion_id: 1, tipo: 'coa', resultado: 'ack', intentos: 1 }])
        assert.equal(nas.recibidos.length, 1)
        assert.equal(nas.recibidos[0]?.codigo, 'CoA-Request')
        assert.deepEqual(nas.recibidos[0]?.atributos, {
            'User-Name': 'cliente-101',
            'Acct-Session-Id': '81a00003',
            'Mikrotik-Rate-Limit': '256k/256k',
            'Mikrotik-Address-List': 'suspendidos',
            'Filter-Id': 'argos-corte.in',
        })
        assert.equal(almacen.red.length, 1)
        const fila = almacen.red[0]!
        assert.equal(fila.tipo, 'coa')
        assert.equal(fila.ok, true)
        assert.equal(fila.router_id, 1)
        assert.equal(fila.servicio_id, 101)
        assert.equal(fila.comando.evento_id, '1')
        assert.equal(fila.respuesta.codigo, 'CoA-ACK')
        assert.equal(almacen.outbox.length, 0)
    })

    it('el mismo evento dos veces (entrega al menos una vez) no reenvía', async () => {
        await dispatcher.procesar(suspender(7))
        const r = await dispatcher.procesar(suspender(7))
        assert.deepEqual(r.sesiones, [{ sesion_id: 1, tipo: 'coa', resultado: 'ya_procesado', intentos: 0 }])
        assert.equal(nas.recibidos.length, 1)
        assert.equal(almacen.red.length, 1)
    })

    it('reactivar → Disconnect-Request sin atributos de perfil', async () => {
        almacen.servicios.set(101, servicio({ estado: 'activo' }))
        const r = await dispatcher.procesar({
            id: 2,
            evento: 'servicio.estado_cambiado',
            payload: { servicio_id: 101, de: 'suspendido', a: 'activo', motivo: 'pago' },
        })
        assert.equal(r.sesiones[0]?.resultado, 'ack')
        assert.equal(nas.recibidos[0]?.codigo, 'Disconnect-Request')
        assert.deepEqual(nas.recibidos[0]?.atributos, {
            'User-Name': 'cliente-101',
            'Acct-Session-Id': '81a00003',
        })
        assert.equal(almacen.red[0]?.tipo, 'disconnect')
    })

    it('pasar a cable (T2): Disconnect a la sesión PPPoE vieja por su router aunque el servicio ya no tenga router; el limitado → activo posterior no deja coa.fallido', async () => {
        // A1 dejó router_id null y user_ppp null; la sesión sigue abierta en el router anterior (id 1).
        almacen.servicios.set(
            101,
            servicio({ estado: 'activo', rate_limit: null, rate_limit_limitado: null, sin_pppoe: true }),
        )
        const r = await dispatcher.procesar({
            id: 30,
            evento: 'servicio.config_cambiada',
            payload: {
                servicio_id: 101,
                empresa_id: 1,
                campos: [
                    'plan',
                    'router',
                    'tipo_conexion',
                    'tipo_servicio',
                    'servidor_pppoe',
                    'punto_acceso',
                    'ips',
                ],
            },
        })
        assert.equal(r.decision?.accion, 'disconnect')
        assert.deepEqual(r.sesiones, [{ sesion_id: 1, tipo: 'disconnect', resultado: 'ack', intentos: 1 }])
        assert.equal(nas.recibidos[0]?.codigo, 'Disconnect-Request')
        assert.equal(almacen.red[0]?.router_id, 1)
        // A3 reevalúa (el cable no se limita) antes de que llegue el Stop de la sesión vieja.
        const r2 = await dispatcher.procesar({
            id: 31,
            evento: 'servicio.estado_cambiado',
            payload: { servicio_id: 101, de: 'limitado', a: 'activo', motivo: 'tipo_servicio' },
        })
        assert.equal(r2.decision?.accion, 'nada')
        assert.equal(nas.recibidos.length, 1)
        assert.equal(almacen.red.length, 1)
        assert.equal(almacen.outbox.length, 0)
    })

    it('NAK: no reintenta, queda en audit.red y emite coa.fallido con el Error-Cause', async () => {
        nas.modo = 'nak'
        const r = await dispatcher.procesar(suspender(3))
        assert.equal(r.sesiones[0]?.resultado, 'nak')
        assert.equal(nas.recibidos.length, 1)
        assert.equal(almacen.red.length, 1)
        assert.equal(almacen.red[0]?.ok, false)
        assert.equal(almacen.red[0]?.respuesta.final, true)
        assert.deepEqual(almacen.outbox, [
            {
                payload: {
                    servicio_id: 101,
                    nas_ip: '127.0.0.1',
                    tipo: 'coa',
                    error: 'CoA-NAK: Session-Context-Not-Found',
                },
                requestId: 'req-1',
            },
        ])
    })

    it('timeout: 1 + 3 reintentos con backoff, cada intento en audit.red y coa.fallido al agotar', async () => {
        nas.modo = 'silencio'
        const r = await conTimeout(TIMEOUT_CORTO_MS).procesar(suspender(4))
        assert.deepEqual(r.sesiones, [{ sesion_id: 1, tipo: 'coa', resultado: 'timeout', intentos: 4 }])
        assert.equal(nas.recibidos.length, 4)
        assert.deepEqual(
            almacen.red.map((f) => [f.comando.intento, f.respuesta.resultado, f.respuesta.final]),
            [
                [1, 'timeout', false],
                [2, 'timeout', false],
                [3, 'timeout', false],
                [4, 'timeout', true],
            ],
        )
        assert.equal(almacen.outbox.length, 1)
        assert.equal(almacen.outbox[0]?.payload.error, 'timeout')
    })

    /** Dispatcher con la ventana de router caído y el tope del backoff (A1: mover APs de router). */
    function conVentana(timeoutMs: number, nasCaidoMs: number, esperaMaxMs?: number) {
        return new Dispatcher({
            almacen,
            nas: new ClienteNasUdp(),
            claveSecretos: CLAVE,
            suspendido: SUSPENDIDO,
            puertoNas: nas.puerto,
            timeoutMs,
            reintentos: 3,
            esperaMs: 10,
            esperaMaxMs,
            nasCaidoMs,
            log: silencio,
        })
    }

    const desconectarRouter = (id: number, servicioId: number) => ({
        id,
        evento: 'servicio.config_cambiada',
        payload: { servicio_id: servicioId, campos: ['router'] },
        requestId: `req-${id}`,
    })

    it('router caído: reintentos acotados, un coa.fallido y luego no se insiste mientras no vuelva', async () => {
        nas.modo = 'silencio'
        for (const id of [101, 102, 103]) {
            almacen.servicios.set(id, servicio({ servicio_id: id }))
            almacen.sesiones.set(id, [sesion({ id, user_ppp: `cliente-${id}` })])
        }
        const d = conVentana(TIMEOUT_CORTO_MS, 60_000)
        // primer Disconnect: 1 + 3 intentos, el último final, y un coa.fallido
        const r1 = await d.procesar(desconectarRouter(50, 101))
        assert.deepEqual(r1.sesiones, [
            { sesion_id: 101, tipo: 'disconnect', resultado: 'timeout', intentos: 4 },
        ])
        assert.equal(nas.recibidos.length, 4)
        assert.equal(almacen.outbox.length, 1)
        assert.deepEqual(
            {
                tipo: almacen.outbox[0]!.payload.tipo,
                error: almacen.outbox[0]!.payload.error,
                nas_ip: almacen.outbox[0]!.payload.nas_ip,
            },
            { tipo: 'disconnect', error: 'timeout', nas_ip: '127.0.0.1' },
        )

        // los siguientes del mismo router: ni un paquete más, ni otro coa.fallido; queda `nas_caido`
        const r2 = await d.procesar(desconectarRouter(51, 102))
        const r3 = await d.procesar(desconectarRouter(52, 103))
        assert.deepEqual(
            [...r2.sesiones, ...r3.sesiones].map((x) => [x.sesion_id, x.resultado, x.intentos]),
            [
                [102, 'nas_caido', 0],
                [103, 'nas_caido', 0],
            ],
        )
        assert.equal(nas.recibidos.length, 4)
        assert.equal(almacen.outbox.length, 1)
        const filas = almacen.red.slice(-2)
        assert.deepEqual(
            filas.map((f) => [f.respuesta.resultado, f.respuesta.final, f.ok, f.comando.intento]),
            [
                ['nas_caido', true, false, 0],
                ['nas_caido', true, false, 0],
            ],
        )
        // un evento repetido tampoco vuelve a enviar: la fila `nas_caido` es final
        const repetido = await d.procesar(desconectarRouter(51, 102))
        assert.equal(repetido.sesiones[0]?.resultado, 'ya_procesado')
        assert.equal(nas.recibidos.length, 4)
    })

    it('router caído: vuelve a intentar si el router dio señales (accounting) o pasó la ventana', async () => {
        nas.modo = 'silencio'
        almacen.servicios.set(102, servicio({ servicio_id: 102 }))
        almacen.sesiones.set(101, [sesion({ id: 101 })])
        almacen.sesiones.set(102, [sesion({ id: 102, user_ppp: 'cliente-102' })])
        const d = conVentana(TIMEOUT_CORTO_MS, 60_000)
        await d.procesar(desconectarRouter(60, 101))
        assert.equal(nas.recibidos.length, 4)
        // llegó accounting del router después del fallo: se envía de nuevo y responde
        almacen.contactos.set(1, new Date(Date.now() + 1))
        nas.modo = 'ack'
        const r = await d.procesar(desconectarRouter(61, 102))
        assert.deepEqual(r.sesiones, [{ sesion_id: 102, tipo: 'disconnect', resultado: 'ack', intentos: 1 }])
        assert.equal(almacen.outbox.length, 1)

        // sin ventana (0): cada evento intenta (comportamiento anterior)
        nas.modo = 'silencio'
        almacen.contactos.clear()
        const sinVentana = conVentana(TIMEOUT_CORTO_MS, 0)
        await sinVentana.procesar(desconectarRouter(62, 101))
        const otra = await sinVentana.procesar(desconectarRouter(63, 102))
        assert.equal(otra.sesiones[0]?.resultado, 'timeout')
        assert.equal(almacen.outbox.length, 3)
    })

    it('un NAK no abre la ventana: el router respondió', async () => {
        nas.modo = 'nak'
        almacen.servicios.set(102, servicio({ servicio_id: 102 }))
        almacen.sesiones.set(101, [sesion({ id: 101 })])
        almacen.sesiones.set(102, [sesion({ id: 102, user_ppp: 'cliente-102' })])
        const d = conVentana(TIMEOUT_CORTO_MS, 60_000)
        await d.procesar(desconectarRouter(70, 101))
        const r = await d.procesar(desconectarRouter(71, 102))
        assert.equal(r.sesiones[0]?.resultado, 'nak')
        assert.equal(nas.recibidos.length, 2)
    })

    it('backoff con tope: ninguna espera pasa de esperaMaxMs', async () => {
        nas.modo = 'silencio'
        const d = new Dispatcher({
            almacen,
            nas: new ClienteNasUdp(),
            claveSecretos: CLAVE,
            suspendido: SUSPENDIDO,
            puertoNas: nas.puerto,
            timeoutMs: 50,
            reintentos: 3,
            // sin tope serían 2 s + 4 s + 8 s
            esperaMs: 2000,
            esperaMaxMs: 20,
            log: silencio,
        })
        const inicio = Date.now()
        const r = await d.procesar(suspender(90))
        assert.equal(r.sesiones[0]?.intentos, 4)
        assert.ok(Date.now() - inicio < 1500, `tardó ${Date.now() - inicio} ms`)
    })

    it('timeout y luego ACK: un solo envío exitoso, sin coa.fallido', async () => {
        nas.modo = (n) => (n < 3 ? 'silencio' : 'ack')
        // Los dos primeros no responden (timeout corto); el tercero responde, pero con la máquina
        // cargada su ACK puede llegar tarde y salir en el cuarto: se afirma "al menos 3".
        const r = await conTimeout(400).procesar(suspender(5))
        assert.equal(r.sesiones[0]?.resultado, 'ack')
        assert.ok(r.sesiones[0]!.intentos >= 3)
        assert.equal(almacen.outbox.length, 0)
        assert.equal(almacen.red.length, r.sesiones[0]!.intentos)
        assert.deepEqual(
            almacen.red.slice(0, 2).map((f) => f.respuesta.resultado),
            ['timeout', 'timeout'],
        )
    })

    it('sin sesión activa o evento superado: no envía nada', async () => {
        almacen.sesiones.set(101, [])
        await dispatcher.procesar(suspender(6))
        almacen.sesiones.set(101, [sesion()])
        almacen.servicios.set(101, servicio({ estado: 'activo' }))
        const r = await dispatcher.procesar(suspender(8))
        assert.equal(r.decision?.accion, 'nada')
        assert.equal(nas.recibidos.length, 0)
        assert.equal(almacen.red.length, 0)
    })

    it('instalación activada (pendiente_instalacion → activo): evento válido; sin sesión no envía nada', async () => {
        almacen.servicios.set(101, servicio({ estado: 'activo' }))
        almacen.sesiones.set(101, [])
        const r = await dispatcher.procesar({
            id: 30,
            evento: 'servicio.estado_cambiado',
            payload: { servicio_id: 101, de: 'pendiente_instalacion', a: 'activo', motivo: 'instalacion' },
            requestId: 'req-instalacion',
        })
        assert.equal(r.decision?.accion, 'disconnect')
        assert.equal(nas.recibidos.length, 0)
        assert.equal(almacen.red.length, 0)
        assert.equal(almacen.outbox.length, 0)
    })

    it('unión de routers: con la sesión abierta no envía nada; un cambio de router normal sí desconecta', async () => {
        almacen.servicios.set(101, servicio({ estado: 'activo' }))
        const union = await dispatcher.procesar({
            id: 40,
            evento: 'servicio.config_cambiada',
            payload: { servicio_id: 101, empresa_id: 1, campos: ['router'], motivo: 'union_routers' },
            requestId: 'req-union',
        })
        assert.equal(union.decision?.accion, 'nada')
        assert.equal(nas.recibidos.length, 0)
        assert.equal(almacen.red.length, 0)
        assert.equal(almacen.outbox.length, 0)

        const cambio = await dispatcher.procesar({
            id: 41,
            evento: 'servicio.config_cambiada',
            payload: { servicio_id: 101, empresa_id: 1, campos: ['router'] },
            requestId: 'req-router',
        })
        assert.equal(cambio.decision?.accion, 'disconnect')
        assert.equal(nas.recibidos.length, 1)
        assert.equal(nas.recibidos[0]?.codigo, 'Disconnect-Request')
    })

    it('credenciales cambiadas: Disconnect a las sesiones del servicio (por servicio_id) abiertas antes; el duplicado no repite', async () => {
        almacen.servicios.set(101, servicio({ estado: 'activo' }))
        // Cambió el usuario: la sesión abierta sigue con el viejo y se encuentra por servicio_id.
        almacen.sesiones.set(101, [sesion({ user_ppp: 'usuario-viejo' })])
        const evento = {
            id: 77,
            evento: 'servicio.config_cambiada',
            payload: { servicio_id: 101, empresa_id: 1, campos: ['credenciales'] },
            requestId: 'req-cred',
        }
        const r = await dispatcher.procesar(evento)
        assert.equal(r.decision?.accion, 'disconnect')
        assert.equal(nas.recibidos.length, 1)
        assert.equal(nas.recibidos[0]?.codigo, 'Disconnect-Request')
        assert.deepEqual(almacen.pedidas.at(-1), { servicio_id: 101, antesDelEvento: '77' })
        assert.equal(almacen.red.at(-1)?.tipo, 'disconnect')
        assert.equal(almacen.red.at(-1)?.ok, true)
        // Entrega repetida: ya procesado para esa sesión, no vuelve a cortar.
        const otra = await dispatcher.procesar(evento)
        assert.equal(otra.sesiones[0]?.resultado, 'ya_procesado')
        assert.equal(nas.recibidos.length, 1)
        // Otros campos no filtran por la hora del evento.
        await dispatcher.procesar({ ...evento, id: 78, payload: { ...evento.payload, campos: ['ips'] } })
        assert.deepEqual(almacen.pedidas.at(-1), { servicio_id: 101 })
    })

    it('router sin secret: audit.red sin envío y coa.fallido', async () => {
        almacen.sesiones.set(101, [sesion({ radius_secret: null })])
        const r = await dispatcher.procesar(suspender(9))
        assert.equal(r.sesiones[0]?.resultado, 'sin_secret')
        assert.equal(nas.recibidos.length, 0)
        assert.equal(almacen.outbox[0]?.payload.error, 'router sin radius_secret válido')
    })

    it('empresa demo (servicio o router): ni CoA ni Disconnect; fila final `omitido` sin coa.fallido', async () => {
        almacen.demo.servicios.add(101)
        const r = await dispatcher.procesar(suspender(31))
        assert.deepEqual(r.sesiones, [{ sesion_id: 1, tipo: 'coa', resultado: 'omitido', intentos: 0 }])
        assert.equal(nas.recibidos.length, 0)
        assert.equal(almacen.outbox.length, 0)
        assert.deepEqual(
            almacen.red.map((f) => [f.respuesta.resultado, f.respuesta.motivo, f.respuesta.final, f.ok]),
            [['omitido', 'empresa_demo', true, false]],
        )
        // repetido: la fila es final, no se vuelve a evaluar
        const otra = await dispatcher.procesar(suspender(31))
        assert.equal(otra.sesiones[0]?.resultado, 'ya_procesado')
        // por el router (su empresa sugerida es demo), aunque el servicio no lo sea
        almacen.demo.servicios.clear()
        almacen.demo.routers.add(Number(sesion().router_id))
        const porRouter = await dispatcher.procesar(suspender(32))
        assert.equal(porRouter.sesiones[0]?.resultado, 'omitido')
        assert.equal(nas.recibidos.length, 0)
    })

    it('dos sesiones abiertas: envía a las dos', async () => {
        almacen.sesiones.set(101, [sesion(), sesion({ id: 2, acct_session_id: '81a00004' })])
        const r = await dispatcher.procesar(suspender(10))
        assert.deepEqual(
            r.sesiones.map((s) => s.resultado),
            ['ack', 'ack'],
        )
        assert.deepEqual(
            nas.recibidos.map((p) => p.atributos['Acct-Session-Id']),
            ['81a00003', '81a00004'],
        )
    })

    const desconexion = (id: number | string, sesionId = 5, servicioId: number | null = 101) => ({
        id,
        evento: 'sesion.desconexion_solicitada',
        payload: {
            sesion_id: sesionId,
            servicio_id: servicioId,
            nas_ip: '127.0.0.1',
            acct_session_id: '81a00009',
            user_ppp: 'cliente-101',
            motivo: 'cliente pidió reiniciar',
        },
        requestId: 'req-d',
    })

    it('desconexión manual → Disconnect-Request a esa sesión; audit.red con el motivo', async () => {
        almacen.abiertas.set(5, { ...sesion({ id: 5, acct_session_id: '81a00009' }), servicio_id: 101 })
        assert.equal(dispatcher.acepta('sesion.desconexion_solicitada'), true)
        const r = await dispatcher.procesar(desconexion(20))
        assert.deepEqual(r.sesiones, [{ sesion_id: 5, tipo: 'disconnect', resultado: 'ack', intentos: 1 }])
        assert.equal(nas.recibidos[0]?.codigo, 'Disconnect-Request')
        assert.deepEqual(nas.recibidos[0]?.atributos, {
            'User-Name': 'cliente-101',
            'Acct-Session-Id': '81a00009',
        })
        const fila = almacen.red[0]!
        assert.equal(fila.tipo, 'disconnect')
        assert.equal(fila.servicio_id, 101)
        assert.equal(fila.comando.razon, 'manual: cliente pidió reiniciar')
        assert.equal(fila.comando.evento, 'sesion.desconexion_solicitada')
        assert.equal(fila.respuesta.codigo, 'Disconnect-ACK')

        // duplicado: no se vuelve a desconectar
        const otra = await dispatcher.procesar(desconexion(20))
        assert.equal(otra.sesiones[0]?.resultado, 'ya_procesado')
        assert.equal(nas.recibidos.length, 1)
    })

    const velocidad = (id: number | string, estado: 'activo' | 'limitado' = 'activo') => ({
        id,
        evento: 'sesion.velocidad_solicitada',
        payload: {
            sesion_id: 5,
            servicio_id: 101,
            nas_ip: '127.0.0.1',
            acct_session_id: '81a00009',
            user_ppp: 'cliente-101',
            estado,
            rate_limit: '10M/40M 0/0 0/0 0/0 8 10M/40M',
            motivo: 'sincronizar plan 3',
        },
        requestId: 'req-v',
    })

    it('sincronizar plan: CoA-Request (nunca Disconnect) con el rate-limit del evento; el duplicado no repite', async () => {
        almacen.abiertas.set(5, { ...sesion({ id: 5, acct_session_id: '81a00009' }), servicio_id: 101 })
        almacen.servicios.set(101, servicio({ estado: 'activo' }))
        assert.equal(dispatcher.acepta('sesion.velocidad_solicitada'), true)
        const r = await dispatcher.procesar(velocidad(40))
        assert.deepEqual(r.sesiones, [{ sesion_id: 5, tipo: 'coa', resultado: 'ack', intentos: 1 }])
        assert.equal(nas.recibidos[0]?.codigo, 'CoA-Request')
        assert.equal(nas.recibidos[0]?.atributos['Mikrotik-Rate-Limit'], '10M/40M 0/0 0/0 0/0 8 10M/40M')
        assert.equal(almacen.red[0]?.comando.evento, 'sesion.velocidad_solicitada')
        assert.equal(almacen.red[0]?.comando.razon, 'velocidad: sincronizar plan 3')
        const otra = await dispatcher.procesar(velocidad(40))
        assert.equal(otra.sesiones[0]?.resultado, 'ya_procesado')
        assert.equal(nas.recibidos.length, 1)
    })

    it('sincronizar plan con el servicio ya en otro estado o la sesión cerrada: no envía nada', async () => {
        almacen.abiertas.set(5, { ...sesion({ id: 5 }), servicio_id: 101 })
        almacen.servicios.set(101, servicio({ estado: 'suspendido' }))
        assert.equal((await dispatcher.procesar(velocidad(41))).decision?.accion, 'nada')
        almacen.abiertas.delete(5)
        assert.equal((await dispatcher.procesar(velocidad(42))).decision?.accion, 'nada')
        assert.equal(nas.recibidos.length, 0)
        await assert.rejects(
            dispatcher.procesar({ ...velocidad(43), payload: { ...velocidad(43).payload, rate_limit: '' } }),
            EventoInvalido,
        )
    })

    it('desconexión manual de una sesión ya cerrada: no envía nada', async () => {
        const r = await dispatcher.procesar(desconexion(21, 99))
        assert.equal(r.decision?.accion, 'nada')
        assert.equal(nas.recibidos.length, 0)
        assert.equal(almacen.red.length, 0)
    })

    it('desconexión manual con NAK y sin servicio conocido: coa.fallido con servicio_id null', async () => {
        nas.modo = 'nak'
        almacen.abiertas.set(6, { ...sesion({ id: 6 }), servicio_id: null })
        const r = await dispatcher.procesar(desconexion(22, 6, null))
        assert.equal(r.sesiones[0]?.resultado, 'nak')
        assert.equal(almacen.red[0]?.servicio_id, null)
        assert.equal(almacen.outbox[0]?.payload.servicio_id, null)
        assert.equal(almacen.outbox[0]?.payload.tipo, 'disconnect')
        assert.match(almacen.outbox[0]?.payload.error ?? '', /^Disconnect-NAK/)
    })

    it('desconexión con payload inválido: EventoInvalido (se descarta)', async () => {
        await assert.rejects(
            dispatcher.procesar({
                id: 23,
                evento: 'sesion.desconexion_solicitada',
                payload: { sesion_id: 0 },
            }),
            EventoInvalido,
        )
    })

    it('suspender una sesión con IPv6: CoA por defecto; Disconnect con COA_SUSPENDER_CON_IPV6=disconnect', async () => {
        const conV6 = sesion({
            prefijo_enlace_v6: '2001:db8:101:1::/64',
            prefijo_delegado_v6: '2001:db8:300:100::/56',
        })
        const soloV4 = sesion({ id: 2, acct_session_id: '81a00004' })
        almacen.sesiones.set(101, [conV6, soloV4])

        const porDefecto = await dispatcher.procesar(suspender(30))
        assert.deepEqual(
            porDefecto.sesiones.map((x) => x.tipo),
            ['coa', 'coa'],
        )

        const conDisconnect = new Dispatcher({
            almacen,
            nas: new ClienteNasUdp(),
            claveSecretos: CLAVE,
            suspendido: SUSPENDIDO,
            suspenderConIpv6: 'disconnect',
            puertoNas: nas.puerto,
            timeoutMs: TIMEOUT_ACK_MS,
            reintentos: 0,
            esperaMs: 10,
            log: silencio,
        })
        nas.recibidos.length = 0
        const r = await conDisconnect.procesar(suspender(31))
        assert.deepEqual(
            r.sesiones.map((x) => [x.sesion_id, x.tipo, x.resultado]),
            [
                [1, 'disconnect', 'ack'],
                [2, 'coa', 'ack'],
            ],
        )
        assert.deepEqual(
            nas.recibidos.map((p) => p.codigo),
            ['Disconnect-Request', 'CoA-Request'],
        )
        const fila = almacen.red.find((f) => f.comando.evento_id === '31' && f.tipo === 'disconnect')!
        assert.match(String(fila.comando.razon), /sesión con IPv6/)

        // reactivar o cambiar velocidad no se ve afectado por el modo
        almacen.servicios.set(101, servicio({ estado: 'limitado' }))
        const limitar = await conDisconnect.procesar({
            id: 32,
            evento: 'servicio.estado_cambiado',
            payload: { servicio_id: 101, de: 'activo', a: 'limitado', motivo: 'mora' },
        })
        assert.deepEqual(
            limitar.sesiones.map((x) => x.tipo),
            ['coa', 'coa'],
        )
    })

    it('suspender con COA_SUSPENDER=disconnect: Disconnect a toda sesión (sale de FastTrack y entra al perfil de corte)', async () => {
        const conV6 = sesion({ prefijo_enlace_v6: '2001:db8:101:1::/64' })
        const soloV4 = sesion({ id: 2, acct_session_id: '81a00004' })
        almacen.sesiones.set(101, [conV6, soloV4])
        const todas = new Dispatcher({
            almacen,
            nas: new ClienteNasUdp(),
            claveSecretos: CLAVE,
            suspendido: SUSPENDIDO,
            suspender: 'disconnect',
            puertoNas: nas.puerto,
            timeoutMs: TIMEOUT_ACK_MS,
            reintentos: 0,
            esperaMs: 10,
            log: silencio,
        })
        nas.recibidos.length = 0
        const r = await todas.procesar(suspender(40))
        assert.deepEqual(
            r.sesiones.map((x) => [x.sesion_id, x.tipo, x.resultado]),
            [
                [1, 'disconnect', 'ack'],
                [2, 'disconnect', 'ack'],
            ],
        )
        assert.deepEqual(
            nas.recibidos.map((p) => p.codigo),
            ['Disconnect-Request', 'Disconnect-Request'],
        )
        const fila = almacen.red.find((f) => f.comando.evento_id === '40' && f.tipo === 'disconnect')!
        assert.match(String(fila.comando.razon), /sin sus conexiones abiertas/)
    })

    it('leerConfig: COA_SUSPENDER acepta disconnect (por defecto) | coa', () => {
        assert.equal(leerConfig({}).suspender, 'disconnect')
        assert.equal(leerConfig({ COA_SUSPENDER: 'coa' }).suspender, 'coa')
        assert.throws(() => leerConfig({ COA_SUSPENDER: 'otro' }), /COA_SUSPENDER/)
    })

    it('leerConfig: COA_SUSPENDER_CON_IPV6 acepta coa | disconnect', () => {
        assert.equal(leerConfig({}).suspenderConIpv6, 'disconnect')
        assert.equal(leerConfig({ COA_SUSPENDER_CON_IPV6: 'coa' }).suspenderConIpv6, 'coa')
        assert.equal(leerConfig({ COA_SUSPENDER_CON_IPV6: 'disconnect' }).suspenderConIpv6, 'disconnect')
        assert.throws(() => leerConfig({ COA_SUSPENDER_CON_IPV6: 'otro' }), /COA_SUSPENDER_CON_IPV6/)
    })
})
