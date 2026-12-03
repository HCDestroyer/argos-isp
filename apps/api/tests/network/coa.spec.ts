import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { Redis } from 'ioredis'
import env from '#start/env'
import { cifrar } from '#shared/cifrado'
import { insertarEvento } from '#shared/outbox'
import { claveAaa, prefijoAaa } from '#core/aaa'
import { leerVelocidad, rateLimitServicio } from '#network/velocidad'
import CambiarEstadoServicio from '#core/actions/cambiar_estado_servicio'
import EditarServicio from '#core/actions/editar_servicio'
import IniciarSesion from '#network/sesiones/actions/iniciar_sesion'
import DesconectarSesion from '#network/sesiones/actions/desconectar_sesion'
import { contextoPrueba, unico } from '#tests/ayudas'
import EditarPlan from '#network/actions/editar_plan'
import { sincronizarPlan } from '#network/routeros/sincronizar'
import ReconciliarRouterOS from '#network/routeros/actions/reconciliar_router'
import { RouterOSFalso } from '#network/routeros/falso'
import { clienteDeRouter } from '#network/routeros/router'
import { bitacoraRed } from '#network/routeros/dispatcher'
import { claveDesdeTexto } from '#shared/cifrado'
import { crearClienteFila, crearPlanFila, crearRouterFila, crearServicioFila } from '#tests/core/fabricas'
import ConfigurarPortalCorte from '#portal/actions/configurar_portal_corte'
import { registrarContactoRouter } from '#network/contacto_router'
import { ejecutarCronRouterOS } from '#network/routeros/jobs'
import ReintentarCoaPendiente, {
    MOTIVO_COA_PENDIENTE,
} from '#network/sesiones/actions/reintentar_coa_pendiente'

/**
 * Tarea 6 de A2, de punta a punta con procesos reales:
 *
 *   CambiarEstadoServicio (A1) → audit.outbox → XADD al stream (lo que hará el relay de A1)
 *   → services/coa (proceso aparte, grupo `coa`) → NAS simulado por UDP (services/coa/test/nas_simulado.ts)
 *   → audit.red con la respuesta y, si no hubo ACK, coa.fallido en audit.outbox.
 *
 * La sesión abierta la crea `IniciarSesion` (accounting, tarea 4). Cada NAS simulado escucha en
 * su propia 127.0.0.x con el mismo puerto (coa usa un solo COA_NAS_PORT). Stream con prefijo propio.
 */

const SECRET = 'secreto-del-mikrotik-de-prueba'
const PUERTO_NAS = 20_000 + (process.pid % 20_000)
const RAIZ = app.makePath('../..')
const STREAM = `a2test-${randomUUID().slice(0, 8)}:argos:eventos`

interface PaqueteNas {
    codigo: string
    atributos: Record<string, string>
    firmaValida: boolean
    messageAuthenticator: boolean
    respondido: string | null
}

class Proceso {
    readonly lineas: string[] = []
    readonly hijo: ChildProcess

    constructor(args: string[], entorno: Record<string, string> = {}) {
        this.hijo = spawn(process.execPath, args, {
            cwd: RAIZ,
            env: { ...process.env, ...entorno },
            stdio: ['ignore', 'pipe', 'pipe'],
        })
        createInterface({ input: this.hijo.stdout! }).on('line', (l) => this.lineas.push(l))
        createInterface({ input: this.hijo.stderr! }).on('line', (l) => this.lineas.push(`stderr: ${l}`))
    }

    json<T>(): T[] {
        return this.lineas.filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as T)
    }

    detener() {
        this.hijo.kill('SIGTERM')
    }
}

/** NAS simulado como proceso. Devuelve los paquetes que recibió. */
function nasSimulado(ip: string, modo: 'ack' | 'nak') {
    return new Proceso([
        'services/coa/test/nas_simulado.ts',
        '--ip',
        ip,
        '--puerto',
        String(PUERTO_NAS),
        '--secret',
        SECRET,
        '--modo',
        modo,
    ])
}

async function esperarHasta<T>(
    fn: () => Promise<T | null | undefined | false> | T | null | undefined | false,
    ms = 8000,
): Promise<T> {
    const limite = Date.now() + ms
    for (;;) {
        const valor = await fn()
        if (valor) return valor
        if (Date.now() > limite) throw new Error(`No se cumplió la condición en ${ms} ms`)
        await new Promise((resolver) => setTimeout(resolver, 25))
    }
}

/** NAS con su router (secret cifrado v1), plan con velocidad limitada y servicio con sesión abierta. */
async function escenario(nasIp: string, plan: Record<string, unknown> = {}) {
    const routerId =
        (
            (await db.from('network.routers').whereRaw('nas_ip = ?::inet', [nasIp]).select('id').first()) as {
                id: number
            } | null
        )?.id ?? (await crearRouterFila({ nas_ip: nasIp, radius_secret: cifrar(SECRET) }))
    const planId = await crearPlanFila({
        subida_kbps: 5120,
        bajada_kbps: 20480,
        subida_limitada_kbps: 1024,
        bajada_limitada_kbps: 2048,
        ...plan,
    })
    const userPpp = unico('ppp')
    const servicioId = await crearServicioFila({
        cliente_id: await crearClienteFila(),
        router_id: routerId,
        plan_id: planId,
        user_ppp: userPpp,
        ipv6_modo: 'ninguno',
    })
    const acctSessionId = unico('81a0')
    await new IniciarSesion().execute(
        {
            tipo: 'Start',
            nas_ip: nasIp,
            acct_session_id: acctSessionId,
            user_ppp: userPpp,
            ipv4: '10.10.1.10',
            prefijo_enlace_v6: null,
            prefijo_delegado_v6: null,
            bytes_in: '0',
            bytes_out: '0',
            duracion_s: null,
            causa_fin: null,
            evento_en: new Date().toISOString(),
        },
        contextoPrueba(),
    )
    const sesion = (await db
        .from('network.sesiones')
        .where('acct_session_id', acctSessionId)
        .select('id')
        .firstOrFail()) as { id: number }
    return { servicioId, userPpp, acctSessionId, routerId, sesionId: Number(sesion.id) }
}

test.group('coa · de punta a punta (CambiarEstadoServicio → evento → CoA/Disconnect)', (group) => {
    let redis: Redis
    let coa: Proceso
    let nasAck: Proceso
    let nasNak: Proceso

    /** Lo que hará el relay de A1: publica en el stream las filas nuevas del outbox de un servicio. */
    async function relayar(servicioId: number, desdeId = 0): Promise<number[]> {
        const filas = (await db
            .from('audit.outbox')
            .whereIn('evento', [
                'servicio.estado_cambiado',
                'servicio.config_cambiada',
                'sesion.desconexion_solicitada',
                'sesion.velocidad_solicitada',
            ])
            .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [servicioId])
            .where('id', '>', desdeId)
            .orderBy('id')) as Array<{
            id: number
            evento: string
            payload: unknown
            request_id: string | null
        }>
        for (const f of filas) {
            await redis.xadd(
                STREAM,
                '*',
                'id',
                String(f.id),
                'evento',
                f.evento,
                'payload',
                JSON.stringify(f.payload),
                'request_id',
                f.request_id ?? '',
            )
        }
        return filas.map((f) => Number(f.id))
    }

    /** true cuando el grupo `coa` ya entregó y confirmó (XACK) la entrada `idStream`. */
    async function confirmado(idStream: string): Promise<boolean> {
        const grupos = (await redis.xinfo('GROUPS', STREAM)) as unknown[][]
        for (const g of grupos) {
            const info: Record<string, unknown> = {}
            for (let i = 0; i + 1 < g.length; i += 2) info[String(g[i])] = g[i + 1]
            if (info.name === 'coa') {
                return info['last-delivered-id'] === idStream && Number(info.pending) === 0
            }
        }
        return false
    }

    async function filasRed(eventoId: number) {
        return db
            .from('audit.red')
            .whereRaw(`comando->>'evento_id' = ?`, [String(eventoId)])
            .orderBy('id')
            .select('tipo', 'router_id', 'servicio_id', 'comando', 'respuesta', 'ok')
    }

    async function respuestaFinal(eventoId: number) {
        return esperarHasta(async () => {
            const filas = await filasRed(eventoId)
            const final = filas.find((f) => f.respuesta.final === true)
            return final ? { final, filas } : null
        })
    }

    async function cambiar(servicioId: number, nuevo: 'activo' | 'limitado' | 'suspendido') {
        const ultimo = (await db.from('audit.outbox').max('id as id').first()) as { id: number | null }
        await new CambiarEstadoServicio().execute(
            { servicioId, nuevo, motivo: 'prueba e2e' },
            contextoPrueba(),
        )
        const [eventoId] = await relayar(servicioId, Number(ultimo.id ?? 0))
        return eventoId!
    }

    group.setup(async () => {
        redis = new Redis({ host: env.get('REDIS_HOST') ?? '127.0.0.1', port: env.get('REDIS_PORT') ?? 6379 })
        nasAck = nasSimulado('127.0.0.2', 'ack')
        nasNak = nasSimulado('127.0.0.3', 'nak')
        await esperarHasta(() => nasAck.lineas.some((l) => l.includes('"listo"')))
        await esperarHasta(() => nasNak.lineas.some((l) => l.includes('"listo"')))
        // coa lee el modo de suspensión de la API (`GET internal/corte/configuracion`) al arrancar: estas
        // pruebas cubren el CoA de suspensión, así que la configuración guardada dice `coa` (fixture
        // directo, como `reiniciarFila` de tests/portal/portal_corte.spec.ts).
        await db
            .from('core.portal_corte')
            .where('id', 1)
            .update({ modo_suspension: 'coa', version: 1, updated_at: new Date() })
        coa = new Proceso(['services/coa/src/index.ts'], {
            PORT: '0',
            HOST: '127.0.0.1',
            LOG_LEVEL: 'info',
            REDIS_HOST: env.get('REDIS_HOST') ?? '127.0.0.1',
            REDIS_PORT: String(env.get('REDIS_PORT') ?? 6379),
            COA_STREAM: STREAM,
            // Solo respaldo si la API no respondiera (la fuente es la configuración del panel).
            COA_SUSPENDER: 'coa',
            COA_GRUPO_INICIO: '0',
            DB_HOST: env.get('DB_HOST'),
            DB_PORT: String(env.get('DB_PORT')),
            DB_USER: env.get('DB_USER'),
            DB_PASSWORD: env.get('DB_PASSWORD') ?? '',
            DB_DATABASE: env.get('DB_DATABASE'),
            AAA_PPP_KEY: env.get('AAA_PPP_KEY') ?? '',
            COA_NAS_PORT: String(PUERTO_NAS),
            // Donde la API publica aaa:user:* en pruebas: coa lee de ahí el rate-limit completo.
            // Sin esto coa usa su prefijo por defecto y cae al rate-limit de respaldo.
            AAA_REDIS_PREFIJO: prefijoAaa(),
            // Respaldo cuando falta aaa:user:*: la API de esta corrida (el servidor HTTP de Japa)
            API_INTERNAL_URL: `http://${env.get('HOST')}:${env.get('PORT')}/api/v1/`,
            AAA_INTERNAL_TOKEN: env.get('INTERNAL_TOKEN'),
            COA_API_TIMEOUT_MS: '2000',
            COA_API_REINTENTOS: '1',
            COA_API_ESPERA_MS: '50',
            // Holgado: con la máquina cargada un ACK puede tardar; solo la prueba del NAS mudo espera el timeout.
            COA_TIMEOUT_MS: '1500',
            COA_REINTENTOS: '1',
            COA_ESPERA_MS: '50',
        })
        await esperarHasta(() => coa.lineas.some((l) => l.includes('coa escuchando')))
        return async () => {
            await db.from('core.portal_corte').where('id', 1).update({
                portal_v4: null,
                portal_v6: null,
                portal_puerto: 80,
                modo_suspension: 'desconectar',
                version: 0,
                updated_by: null,
            })
            coa.detener()
            nasAck.detener()
            nasNak.detener()
            await redis.del(STREAM)
            redis.disconnect()
        }
    })

    test('suspender → CoA con el perfil de corte, ACK en audit.red en < 5 s, y el duplicado no reenvía', async ({
        assert,
    }) => {
        const e = await escenario('127.0.0.2')
        const inicio = Date.now()
        const eventoId = await cambiar(e.servicioId, 'suspendido')
        const { final, filas } = await respuestaFinal(eventoId)
        assert.isBelow(Date.now() - inicio, 5000)

        assert.lengthOf(filas, 1)
        assert.equal(final.tipo, 'coa')
        assert.isTrue(final.ok)
        assert.equal(Number(final.servicio_id), e.servicioId)
        assert.equal(Number(final.router_id), e.routerId)
        assert.equal(final.respuesta.resultado, 'ack')
        assert.equal(final.respuesta.codigo, 'CoA-ACK')
        assert.equal(final.comando.nas_ip, '127.0.0.2')
        assert.notProperty(
            final.comando,
            'nas_ip_sesion',
            'sesión normal: la IP del router es la de la sesión',
        )

        const paquete = await esperarHasta<PaqueteNas>(() =>
            nasAck.json<PaqueteNas>().find((p) => p.atributos?.['Acct-Session-Id'] === e.acctSessionId),
        )
        assert.equal(paquete.codigo, 'CoA-Request')
        assert.isTrue(paquete.firmaValida)
        assert.isTrue(paquete.messageAuthenticator)
        assert.deepEqual(paquete.atributos, {
            'User-Name': e.userPpp,
            'Acct-Session-Id': e.acctSessionId,
            'Mikrotik-Rate-Limit': '2M/2M',
            'Mikrotik-Address-List': 'suspendidos',
            'Filter-Id': 'argos-corte.in',
        })

        // El relay entrega al menos una vez: el mismo evento otra vez no vuelve al NAS.
        const fila = await db.from('audit.outbox').where('id', eventoId).firstOrFail()
        const idStream = await redis.xadd(
            STREAM,
            '*',
            'id',
            String(eventoId),
            'evento',
            fila.evento,
            'payload',
            JSON.stringify(fila.payload),
            'request_id',
            '',
        )
        await esperarHasta(() => confirmado(idStream!))
        assert.lengthOf(await filasRed(eventoId), 1)
        assert.lengthOf(
            nasAck.json<PaqueteNas>().filter((p) => p.atributos?.['Acct-Session-Id'] === e.acctSessionId),
            1,
        )
    })

    test('router registrado por el túnel con la sesión abierta: el CoA va a la IP del túnel con su secret, sin desconectar', async ({
        assert,
    }) => {
        // Router en la LAN (nadie escucha en 127.0.0.40) con una sesión abierta desde esa IP.
        const e = await escenario('127.0.0.40')
        // Lo que hace `aplicarRegistro` (A1) al registrarse por WireGuard: host y nas_ip = ip_tunel.
        // 127.0.0.41 hace de IP del túnel: ahí escucha el NAS (como el `/radius incoming` del router).
        const tunel = nasSimulado('127.0.0.41', 'ack')
        try {
            await esperarHasta(() => tunel.lineas.some((l) => l.includes('"listo"')))
            await db
                .from('network.routers')
                .where('id', e.routerId)
                .update({ host: '127.0.0.41', nas_ip: '127.0.0.41' })
            const sesion = await db.from('network.sesiones').where('id', e.sesionId).firstOrFail()
            assert.isNull(sesion.fin, 'nadie la desconectó')
            assert.equal(Number(sesion.router_id), e.routerId)

            const eventoId = await cambiar(e.servicioId, 'suspendido')
            const { final, filas } = await respuestaFinal(eventoId)
            assert.lengthOf(filas, 1)
            assert.equal(final.tipo, 'coa')
            assert.isTrue(final.ok)
            assert.equal(
                final.respuesta.resultado,
                'ack',
                'no sin_secret: el secret es el del router de la sesión',
            )
            assert.equal(Number(final.router_id), e.routerId)
            assert.equal(final.comando.nas_ip, '127.0.0.41')
            assert.equal(final.comando.nas_ip_sesion, '127.0.0.40')
            const paquete = await esperarHasta<PaqueteNas>(() =>
                tunel.json<PaqueteNas>().find((p) => p.atributos?.['Acct-Session-Id'] === e.acctSessionId),
            )
            assert.equal(paquete.codigo, 'CoA-Request')
            assert.isTrue(paquete.firmaValida)
            const fallidos = await db
                .from('audit.outbox')
                .where('evento', 'coa.fallido')
                .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [e.servicioId])
            assert.lengthOf(fallidos, 0)
        } finally {
            tunel.detener()
        }
    })

    test('sesión sin router (el NAS no estaba dado de alta al abrirla): se resuelve por su nas_ip', async ({
        assert,
    }) => {
        const e = await escenario('127.0.0.2')
        await db.from('network.sesiones').where('id', e.sesionId).update({ router_id: null })
        const eventoId = await cambiar(e.servicioId, 'suspendido')
        const { final } = await respuestaFinal(eventoId)
        assert.isTrue(final.ok)
        assert.equal(final.respuesta.resultado, 'ack')
        assert.equal(final.comando.nas_ip, '127.0.0.2')
        assert.equal(Number(final.router_id), e.routerId)
    })

    test('reactivar (suspendido → activo) → Disconnect-Request y Disconnect-ACK', async ({ assert }) => {
        const e = await escenario('127.0.0.2')
        await respuestaFinal(await cambiar(e.servicioId, 'suspendido'))
        const eventoId = await cambiar(e.servicioId, 'activo')
        const { final } = await respuestaFinal(eventoId)
        assert.equal(final.tipo, 'disconnect')
        assert.isTrue(final.ok)
        assert.equal(final.respuesta.codigo, 'Disconnect-ACK')
        const paquetes = nasAck
            .json<PaqueteNas>()
            .filter((p) => p.atributos?.['Acct-Session-Id'] === e.acctSessionId)
        assert.deepEqual(
            paquetes.map((p) => p.codigo),
            ['CoA-Request', 'Disconnect-Request'],
        )
        assert.deepEqual(paquetes[1]!.atributos, {
            'User-Name': e.userPpp,
            'Acct-Session-Id': e.acctSessionId,
        })
    })

    test('limitar y volver a activo → CoA con la velocidad limitada y luego la del plan, sin desconectar', async ({
        assert,
    }) => {
        const e = await escenario('127.0.0.2')
        await respuestaFinal(await cambiar(e.servicioId, 'limitado'))
        await respuestaFinal(await cambiar(e.servicioId, 'activo'))
        const paquetes = nasAck
            .json<PaqueteNas>()
            .filter((p) => p.atributos?.['Acct-Session-Id'] === e.acctSessionId)
        assert.deepEqual(
            paquetes.map((p) => [p.codigo, p.atributos['Mikrotik-Rate-Limit']]),
            [
                // rate-limit completo de `network/velocidad.ts` (A1): MIR, sin ráfaga, prioridad 8 y
                // limit-at = MIR con reuso 1
                ['CoA-Request', '1024k/2048k 0/0 0/0 0/0 8 1024k/2048k'],
                ['CoA-Request', '5120k/20480k 0/0 0/0 0/0 8 5120k/20480k'],
            ],
        )
    })

    test('sin aaa:user:* en Redis → coa pide el registro a la API y el CoA lleva la cadena completa', async ({
        assert,
    }) => {
        const plan = {
            reuso: 4,
            prioridad: 4,
            rafaga_bajada_kbps: 40000,
            rafaga_subida_kbps: 10000,
        }
        const e = await escenario('127.0.0.2', plan)
        const ultimo = (await db.from('audit.outbox').max('id as id').first()) as { id: number | null }
        await new CambiarEstadoServicio().execute(
            { servicioId: e.servicioId, nuevo: 'limitado', motivo: 'prueba e2e' },
            contextoPrueba(),
        )
        await redis.del(claveAaa(e.userPpp))
        const [limitar] = await relayar(e.servicioId, Number(ultimo.id ?? 0))
        await respuestaFinal(limitar!)
        // Vuelve a activo, también sin la clave: ráfaga, prioridad y limit-at del reuso.
        const ultimo2 = (await db.from('audit.outbox').max('id as id').first()) as { id: number | null }
        await new CambiarEstadoServicio().execute(
            { servicioId: e.servicioId, nuevo: 'activo', motivo: 'prueba e2e' },
            contextoPrueba(),
        )
        await redis.del(claveAaa(e.userPpp))
        const [activar] = await relayar(e.servicioId, Number(ultimo2.id ?? 0))
        const { final } = await respuestaFinal(activar!)
        assert.isTrue(final.ok)

        const fila = await db
            .from('network.planes')
            .whereIn('id', db.from('core.servicios').where('id', e.servicioId).select('plan_id'))
            .firstOrFail()
        const velocidad = leerVelocidad(fila)
        const esperado = [rateLimitServicio(velocidad, 'limitado'), rateLimitServicio(velocidad, 'activo')]
        assert.deepEqual(esperado, [
            '1024k/2048k 0/0 0/0 0/0 4 256k/512k',
            '5120k/20480k 10M/40M 3840k/15360k 16/16 4 1280k/5120k',
        ])
        const paquetes = nasAck
            .json<PaqueteNas>()
            .filter((p) => p.atributos?.['Acct-Session-Id'] === e.acctSessionId)
        assert.deepEqual(
            paquetes.map((p) => [p.codigo, p.atributos['Mikrotik-Rate-Limit']]),
            esperado.map((r) => ['CoA-Request', r]),
        )
    })

    test('cambio de prefijo IPv6 (servicio.config_cambiada) → Disconnect', async ({ assert }) => {
        const e = await escenario('127.0.0.2')
        const eventoId = await db.transaction((trx) =>
            insertarEvento(
                trx,
                'servicio.config_cambiada',
                { servicio_id: e.servicioId, empresa_id: 1, campos: ['prefijo_v6'] },
                null,
            ),
        )
        await relayar(e.servicioId, eventoId - 1)
        const { final } = await respuestaFinal(eventoId)
        assert.equal(final.tipo, 'disconnect')
        assert.isTrue(final.ok)
    })

    /** Edita las credenciales por la acción de A1 y relaya su `servicio.config_cambiada`. */
    async function editarCredenciales(servicioId: number, cambios: { user_ppp?: string; pass_ppp?: string }) {
        const ultimo = (await db.from('audit.outbox').max('id as id').first()) as { id: number | null }
        const fila = await db.from('core.servicios').where('id', servicioId).firstOrFail()
        await new EditarServicio().execute(
            { id: servicioId, version: fila.version, ...cambios },
            contextoPrueba(),
        )
        const config = await db
            .from('audit.outbox')
            .where('evento', 'servicio.config_cambiada')
            .where('id', '>', Number(ultimo.id ?? 0))
            .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [servicioId])
            .firstOrFail()
        if (!(config.payload.campos as string[]).includes('credenciales')) throw new Error('sin credenciales')
        await relayar(servicioId, Number(ultimo.id ?? 0))
        return Number(config.id)
    }

    test('cambio de contraseña (credenciales) → Disconnect a la sesión; el repetido no corta la sesión nueva', async ({
        assert,
    }) => {
        const e = await escenario('127.0.0.2')
        const eventoId = await editarCredenciales(e.servicioId, { pass_ppp: 'clave-nueva-123' })
        const { final, filas } = await respuestaFinal(eventoId)
        assert.lengthOf(filas, 1)
        assert.equal(final.tipo, 'disconnect')
        assert.isTrue(final.ok)
        assert.equal(Number(final.comando.sesion_id), e.sesionId)
        assert.notInclude(JSON.stringify(filas), 'clave-nueva-123')

        // El cliente reconecta con la clave nueva (sesión nueva) y el relay repite el evento:
        // ni la sesión vieja (ya procesada) ni la nueva (abierta después del cambio) reciben nada.
        await db
            .from('network.sesiones')
            .where('id', e.sesionId)
            .update({ fin: new Date(), causa_fin: 'Admin-Reset' })
        const nueva = unico('81a0')
        await new IniciarSesion().execute(
            {
                tipo: 'Start',
                nas_ip: '127.0.0.2',
                acct_session_id: nueva,
                user_ppp: e.userPpp,
                ipv4: '10.10.1.11',
                prefijo_enlace_v6: null,
                prefijo_delegado_v6: null,
                bytes_in: '0',
                bytes_out: '0',
                duracion_s: null,
                causa_fin: null,
                evento_en: new Date(Date.now() + 1000).toISOString(),
            },
            contextoPrueba(),
        )
        const fila = await db.from('audit.outbox').where('id', eventoId).firstOrFail()
        const idStream = await redis.xadd(
            STREAM,
            '*',
            'id',
            String(eventoId),
            'evento',
            fila.evento,
            'payload',
            JSON.stringify(fila.payload),
            'request_id',
            '',
        )
        await esperarHasta(() => confirmado(idStream!))
        assert.lengthOf(await filasRed(eventoId), 1)
        assert.lengthOf(
            nasAck.json<PaqueteNas>().filter((p) => p.atributos?.['Acct-Session-Id'] === nueva),
            0,
        )
    })

    test('cambio de usuario (credenciales) → Disconnect a la sesión del usuario viejo, buscada por servicio', async ({
        assert,
    }) => {
        const e = await escenario('127.0.0.2')
        const eventoId = await editarCredenciales(e.servicioId, { user_ppp: unico('nuevo') })
        const { final } = await respuestaFinal(eventoId)
        assert.equal(final.tipo, 'disconnect')
        assert.isTrue(final.ok)
        const paquete = await esperarHasta<PaqueteNas>(() =>
            nasAck
                .json<PaqueteNas>()
                .find(
                    (p) =>
                        p.codigo === 'Disconnect-Request' &&
                        p.atributos?.['Acct-Session-Id'] === e.acctSessionId,
                ),
        )
        assert.equal(paquete.atributos?.['User-Name'], e.userPpp)
    })

    test('NAK del NAS → audit.red con Error-Cause y coa.fallido por outbox', async ({ assert }) => {
        const e = await escenario('127.0.0.3')
        const eventoId = await cambiar(e.servicioId, 'suspendido')
        const { final, filas } = await respuestaFinal(eventoId)
        assert.lengthOf(filas, 1, 'un NAK no se reintenta')
        assert.isFalse(final.ok)
        assert.equal(final.respuesta.resultado, 'nak')
        assert.equal(final.respuesta.codigo, 'CoA-NAK')
        assert.equal(final.respuesta.atributos['Error-Cause'], 'Session-Context-Not-Found')

        const fallido = await esperarHasta(() =>
            db
                .from('audit.outbox')
                .where('evento', 'coa.fallido')
                .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [e.servicioId])
                .first(),
        )
        assert.deepEqual(fallido.payload, {
            servicio_id: e.servicioId,
            nas_ip: '127.0.0.3',
            tipo: 'coa',
            error: 'CoA-NAK: Session-Context-Not-Found',
        })
    })

    test('NAS que no responde → reintentos registrados y coa.fallido por timeout', async ({ assert }) => {
        const e = await escenario('127.0.0.4')
        const eventoId = await cambiar(e.servicioId, 'suspendido')
        const { filas } = await respuestaFinal(eventoId)
        assert.deepEqual(
            filas.map((f) => [f.comando.intento, f.respuesta.resultado, f.respuesta.final]),
            [
                [1, 'timeout', false],
                [2, 'timeout', true],
            ],
        )
        const fallido = await esperarHasta(() =>
            db
                .from('audit.outbox')
                .where('evento', 'coa.fallido')
                .whereRaw(`(payload->>'servicio_id')::bigint = ?`, [e.servicioId])
                .first(),
        )
        assert.equal(fallido.payload.error, 'timeout')
    })

    test('router caído: reintentos acotados, un coa.fallido, no se insiste y al volver un Disconnect por sesión', async ({
        assert,
    }) => {
        // Dos servicios del mismo router, que no contesta (nadie escucha en 127.0.0.5)
        const e1 = await escenario('127.0.0.5')
        const e2 = await escenario('127.0.0.5')
        const ev1 = await cambiar(e1.servicioId, 'suspendido')
        const r1 = await respuestaFinal(ev1)
        assert.deepEqual(
            r1.filas.map((f) => [f.comando.intento, f.respuesta.resultado, f.respuesta.final]),
            [
                [1, 'timeout', false],
                [2, 'timeout', true],
            ],
        )
        // el siguiente evento al mismo router no se envía: `nas_caido`, sin otro coa.fallido
        const ev2 = await cambiar(e2.servicioId, 'suspendido')
        const r2 = await respuestaFinal(ev2)
        assert.lengthOf(r2.filas, 1)
        assert.deepInclude(r2.final.respuesta, { resultado: 'nas_caido', final: true })
        assert.equal(r2.final.comando.intento, 0)
        assert.isFalse(r2.final.ok)
        const fallidos = await db
            .from('audit.outbox')
            .where('evento', 'coa.fallido')
            .whereRaw(`(payload->>'servicio_id')::bigint IN (?, ?)`, [e1.servicioId, e2.servicioId])
        assert.lengthOf(fallidos, 1)
        assert.equal(Number(fallidos[0].payload.servicio_id), e1.servicioId)

        // Mientras no dé señales, la recuperación no pide nada
        const ctx = contextoPrueba()
        const nada = await new ReintentarCoaPendiente().execute(
            { router_id: e1.routerId, origen: 'recuperado' },
            ctx,
        )
        assert.deepEqual(nada.sesiones, [])

        // El router vuelve: llega su accounting y contesta CoA
        const nasVuelto = nasSimulado('127.0.0.5', 'ack')
        try {
            await esperarHasta(() => nasVuelto.lineas.some((l) => l.includes('"listo"')))
            // (el Start de la sesión ya dejó un contacto; `registrarContactoRouter` lo actualiza como
            // mucho una vez por intervalo, así que el Interim que llega ahora se fecha un poco después)
            await registrarContactoRouter(
                db.connection(),
                { routerId: e1.routerId },
                'accounting',
                new Date(Date.now() + 3600_000),
            )
            const ultimo = (await db.from('audit.outbox').max('id as id').first()) as { id: number | null }
            await ejecutarCronRouterOS('recuperar')
            const pedidas = await db
                .from('audit.outbox')
                .where('evento', 'sesion.desconexion_solicitada')
                .where('id', '>', Number(ultimo.id ?? 0))
                .whereRaw(`payload->>'motivo' = ?`, [MOTIVO_COA_PENDIENTE])
            assert.sameMembers(
                pedidas.map((p) => Number(p.payload.sesion_id)),
                [e1.sesionId, e2.sesionId],
            )
            const auditada = await db
                .from('audit.acciones')
                .where('accion', 'sesiones.reintentar_coa')
                .where('entidad_id', e1.routerId)
            assert.lengthOf(auditada, 1)
            // una sola vez por sesión: otra pasada no pide nada
            const otra = await new ReintentarCoaPendiente().execute(
                { router_id: e1.routerId, origen: 'recuperado' },
                ctx,
            )
            assert.deepEqual(otra.sesiones, [])

            // coa manda el Disconnect y el router contesta: cada sesión reconecta con su perfil vigente
            for (const e of [e1, e2]) {
                const [eventoId] = await relayar(e.servicioId, Number(ultimo.id ?? 0))
                const { final } = await respuestaFinal(eventoId!)
                assert.equal(final.tipo, 'disconnect')
                assert.isTrue(final.ok)
                assert.equal(final.comando.razon, `manual: ${MOTIVO_COA_PENDIENTE}`)
                const paquete = await esperarHasta<PaqueteNas>(() =>
                    nasVuelto
                        .json<PaqueteNas>()
                        .find((p) => p.atributos?.['Acct-Session-Id'] === e.acctSessionId),
                )
                assert.equal(paquete.codigo, 'Disconnect-Request')
            }
        } finally {
            nasVuelto.detener()
        }
    })

    test('desconexión manual (DesconectarSesion) → Disconnect-Request a la sesión y audit.red con el motivo', async ({
        assert,
    }) => {
        const e = await escenario('127.0.0.2')
        const ultimo = (await db.from('audit.outbox').max('id as id').first()) as { id: number | null }
        await new DesconectarSesion().execute(
            { id: e.sesionId, motivo: 'reinicio pedido por el cliente' },
            contextoPrueba(),
        )
        const [eventoId] = await relayar(e.servicioId, Number(ultimo.id ?? 0))
        const inicio = Date.now()
        const { final, filas } = await respuestaFinal(eventoId!)
        assert.isBelow(Date.now() - inicio, 5000)
        assert.lengthOf(filas, 1)
        assert.equal(final.tipo, 'disconnect')
        assert.isTrue(final.ok)
        assert.equal(final.respuesta.codigo, 'Disconnect-ACK')
        assert.equal(Number(final.servicio_id), e.servicioId)
        assert.equal(final.comando.evento, 'sesion.desconexion_solicitada')
        assert.equal(final.comando.razon, 'manual: reinicio pedido por el cliente')
        const paquete = await esperarHasta<PaqueteNas>(() =>
            nasAck.json<PaqueteNas>().find((p) => p.atributos?.['Acct-Session-Id'] === e.acctSessionId),
        )
        assert.equal(paquete.codigo, 'Disconnect-Request')
        assert.isTrue(paquete.firmaValida)
    })

    test('sincronizar plan (cambió la velocidad) → CoA-Request con el rate-limit nuevo, sin Disconnect', async ({
        assert,
    }) => {
        const e = await escenario('127.0.0.2')
        const servicio = await db.from('core.servicios').where('id', e.servicioId).firstOrFail()
        const plan = await db.from('network.planes').where('id', servicio.plan_id).firstOrFail()
        const desde = (await db.from('audit.outbox').max('id as id').first()) as { id: number | null }
        // Editar la velocidad del plan: `plan.velocidad_cambiada` → el consumidor `routeros` sincroniza;
        // aquí se llama igual que él (actor sistema).
        await new EditarPlan().execute(
            { id: plan.id, version: plan.version, bajada_kbps: 40960, subida_kbps: 10240 },
            contextoPrueba(),
        )
        const r = await sincronizarPlan({ plan_id: plan.id }, contextoPrueba())
        const delRouter = r.routers.find((x) => x.router_id === e.routerId)!
        assert.equal(delRouter.sesiones_actualizadas, 1)
        const [eventoId] = await relayar(e.servicioId, Number(desde.id ?? 0))
        const { final } = await respuestaFinal(eventoId!)
        assert.equal(final.tipo, 'coa')
        assert.isTrue(final.ok)
        assert.equal(final.comando.evento, 'sesion.velocidad_solicitada')
        const nuevo = await db.from('network.planes').where('id', plan.id).firstOrFail()
        const esperado = rateLimitServicio(leerVelocidad(nuevo), 'activo')
        const paquete = await esperarHasta<PaqueteNas>(() =>
            nasAck
                .json<PaqueteNas>()
                .find(
                    (p) =>
                        p.atributos?.['Acct-Session-Id'] === e.acctSessionId &&
                        p.atributos?.['Mikrotik-Rate-Limit'] === esperado,
                ),
        )
        assert.equal(paquete.codigo, 'CoA-Request')
        // Nunca Disconnect: la sesión sigue abierta
        assert.isFalse(
            nasAck
                .json<PaqueteNas>()
                .some(
                    (p) =>
                        p.codigo === 'Disconnect-Request' &&
                        p.atributos?.['Acct-Session-Id'] === e.acctSessionId,
                ),
        )
        const sesion = await db.from('network.sesiones').where('id', e.sesionId).firstOrFail()
        assert.isNull(sesion.fin)
    })

    test('corte de punta a punta: el reconciliador deja el corte en un router virgen y el CoA de suspensión usa esos nombres', async ({
        assert,
    }) => {
        const falso = new RouterOSFalso()
        await falso.levantar()
        try {
            const e = await escenario('127.0.0.2')
            await db
                .from('network.routers')
                .where('id', e.routerId)
                .update({ host: falso.url, api_usuario: falso.usuario, api_password: cifrar(falso.password) })
            const opciones = {
                clientes: (router: Parameters<typeof clienteDeRouter>[0]) =>
                    clienteDeRouter(router, {
                        clave: claveDesdeTexto(env.get('AAA_PPP_KEY')),
                        bitacora: bitacoraRed,
                        timeoutMs: 500,
                        reintentos: 1,
                        esperaMs: 5,
                    }),
            }
            const r = await new ReconciliarRouterOS(opciones).execute(
                { router_id: e.routerId, motivo: 'manual' },
                contextoPrueba(),
            )
            assert.isNull(r.error)

            const eventoId = await cambiar(e.servicioId, 'suspendido')
            const { final } = await respuestaFinal(eventoId)
            assert.isTrue(final.ok)
            const paquete = await esperarHasta<PaqueteNas>(() =>
                nasAck
                    .json<PaqueteNas>()
                    .find(
                        (p) =>
                            p.atributos?.['Acct-Session-Id'] === e.acctSessionId &&
                            p.codigo === 'CoA-Request',
                    ),
            )
            // La lista y la cadena que nombra el CoA existen en el router (las dejó el reconciliador):
            const lista = paquete.atributos['Mikrotik-Address-List']!
            const cadena = paquete.atributos['Filter-Id']!.replace(/\.in$/, '')
            const filtro = falso.tabla('/ip/firewall/filter')
            assert.isTrue(filtro.some((o) => o['src-address-list'] === lista && o['jump-target'] === cadena))
            assert.isTrue(filtro.some((o) => o.chain === cadena && o.comment === 'argosisp: corte portal'))
            assert.isTrue(falso.tabla('/ip/firewall/address-list').some((o) => o.list === lista))
            assert.containsSubset(
                falso.tabla('/ppp/profile').find((p) => p.name === 'suspendido'),
                { 'address-list': lista, 'interface-list': lista },
            )
            assert.isTrue(falso.tabla('/ip/firewall/nat').some((o) => o['src-address-list'] === lista))
        } finally {
            await falso.cerrar()
        }
    })
    test('modo de suspensión desde el panel: coa → desconectar, portal.config_cambiada y la siguiente suspensión va por Disconnect', async ({
        assert,
    }) => {
        // Arrancó leyendo `coa` de la API (no del entorno).
        assert.isTrue(
            coa
                .json<{ msg: string; modo_suspension?: string; motivo?: string }>()
                .some(
                    (l) =>
                        l.msg === 'coa: modo de suspensión leído' &&
                        l.motivo === 'arranque' &&
                        l.modo_suspension === 'coa',
                ),
        )
        const leerVersion = async () =>
            Number(
                ((await db.from('core.portal_corte').where('id', 1).firstOrFail()) as { version: number })
                    .version,
            )
        const publicarPortal = async (desde: number) => {
            const filas = (await db
                .from('audit.outbox')
                .where('evento', 'portal.config_cambiada')
                .where('id', '>', desde)
                .orderBy('id')) as Array<{ id: number; evento: string; payload: unknown }>
            assert.lengthOf(filas, 1)
            return redis.xadd(
                STREAM,
                '*',
                'id',
                String(filas[0]!.id),
                'evento',
                filas[0]!.evento,
                'payload',
                JSON.stringify(filas[0]!.payload),
                'request_id',
                '',
            )
        }
        const configurar = async (modo: 'coa' | 'desconectar') => {
            const ultimo = (await db.from('audit.outbox').max('id as id').first()) as { id: number | null }
            await new ConfigurarPortalCorte().execute(
                { version: await leerVersion(), modo_suspension: modo },
                contextoPrueba(),
            )
            const idStream = await publicarPortal(Number(ultimo.id ?? 0))
            await esperarHasta(() => confirmado(idStream!))
        }

        await configurar('desconectar')
        try {
            assert.isTrue(
                coa
                    .json<{ msg: string; modo_suspension?: string }>()
                    .some(
                        (l) =>
                            l.msg === 'coa: modo de suspensión cambiado' &&
                            l.modo_suspension === 'disconnect',
                    ),
            )
            const e = await escenario('127.0.0.2')
            const eventoId = await cambiar(e.servicioId, 'suspendido')
            const { final } = await respuestaFinal(eventoId)
            assert.equal(final.tipo, 'disconnect')
            assert.isTrue(final.ok)
            assert.equal(final.respuesta.codigo, 'Disconnect-ACK')
            assert.match(String(final.comando.razon), /sin sus conexiones abiertas/)
        } finally {
            await configurar('coa')
        }
    })
})
