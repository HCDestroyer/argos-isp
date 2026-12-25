import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { after, before, describe, it } from 'node:test'
import { Redis } from 'ioredis'
import { ColaAccountingBullmq } from '../src/accounting.ts'
import { leerConfig } from '../src/config.ts'

/**
 * INF-9 (auditoría de seguridad dic-2026): Redis con `requirepass`. `aaa` usa `REDIS_PASSWORD` en sus tres
 * conexiones (autorización, cola de accounting y eventos de clientes RADIUS) cuando está definida.
 */

describe('INF-9: REDIS_PASSWORD en aaa', () => {
    it('leerConfig la toma del entorno; vacía o ausente = sin contraseña', () => {
        assert.equal(leerConfig({ REDIS_PASSWORD: 'p4ss' }).redis.password, 'p4ss')
        assert.equal(leerConfig({ REDIS_PASSWORD: '' }).redis.password, undefined)
        assert.equal(leerConfig({}).redis.password, undefined)
    })

    it('index.ts pasa la contraseña a cada conexión de Redis (también la de BullMQ)', async () => {
        const fuente = await readFile(new URL('../src/index.ts', import.meta.url), 'utf8')
        const conexiones = fuente.split(/new Redis\(|new ColaAccountingBullmq\(/).slice(1)
        assert.equal(conexiones.length, 3, 'Redis de autorización, cola de accounting y Redis de eventos')
        for (const [i, trozo] of conexiones.entries()) {
            const bloque = trozo.slice(0, trozo.indexOf('})') + 2)
            assert.match(bloque, /password: config\.redis\.password/, `conexión ${i + 1} sin password`)
        }
    })
})

/** Un `redis-server` propio con `--requirepass` en un puerto libre (si el binario está). */
async function puertoLibre(): Promise<number> {
    return new Promise((resolver, rechazar) => {
        const s = createServer()
        s.listen(0, '127.0.0.1', () => {
            const p = (s.address() as { port: number }).port
            s.close(() => resolver(p))
        })
        s.on('error', rechazar)
    })
}

const sinRedisServer = spawnSync('redis-server', ['--version'], { stdio: 'ignore' }).status !== 0

describe('INF-9: aaa contra un Redis con requirepass', { skip: sinRedisServer ? 'sin redis-server' : false }, () => {
    const CLAVE = 'clave-de-redis-de-prueba-0123456789'
    let proceso: ChildProcess
    let puerto: number

    before(async () => {
        puerto = await puertoLibre()
        proceso = spawn(
            'redis-server',
            ['--port', String(puerto), '--bind', '127.0.0.1', '--requirepass', CLAVE, '--save', '', '--appendonly', 'no'],
            { stdio: 'ignore' },
        )
        const limite = Date.now() + 10_000
        for (;;) {
            const r = new Redis({ port: puerto, password: CLAVE, lazyConnect: true, maxRetriesPerRequest: 0 })
            r.on('error', () => {})
            const ok = await r.connect().then(
                () => r.ping().then((p) => p === 'PONG'),
                () => false,
            )
            r.disconnect()
            if (ok) break
            if (Date.now() > limite) throw new Error('redis-server no arrancó')
            await new Promise((res) => setTimeout(res, 100))
        }
    })

    after(() => {
        proceso?.kill()
    })

    it('la cola de accounting encola con la contraseña y falla sin ella', async () => {
        const config = leerConfig({ REDIS_PORT: String(puerto), REDIS_HOST: '127.0.0.1', REDIS_PASSWORD: CLAVE })
        const conClave = new ColaAccountingBullmq({
            conexion: { host: config.redis.host, port: config.redis.port, password: config.redis.password },
            prefijo: 'prueba-inf9',
        })
        await conClave.registrarNasDistinto({
            tipo: 'nas_distinto',
            user_ppp: 'u',
            nas_ip: '192.0.2.1',
            nas_router_id: 2,
            servicio_id: 1,
            router_id: 1,
            evento_en: new Date().toISOString(),
            modo: 'rechazar',
        })
        assert.equal(await conClave.cola.count(), 1)
        await conClave.cerrar()

        const sinClave = new ColaAccountingBullmq({
            conexion: { host: '127.0.0.1', port: puerto, connectTimeout: 1000, maxRetriesPerRequest: 0 },
            prefijo: 'prueba-inf9',
        })
        await assert.rejects(() =>
            Promise.race([
                sinClave.cola.count(),
                new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('sin respuesta')), 3000)),
            ]),
        )
        await sinClave.cerrar().catch(() => {})
    })
})
