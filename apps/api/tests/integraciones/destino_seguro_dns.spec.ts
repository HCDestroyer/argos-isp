import { test } from '@japa/runner'
import type { LookupAddress } from 'node:dns'
import { createServer, get as httpGet, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import {
    crearFetchSeguro,
    DestinoProhibido,
    errorDestinoResuelto,
    fetchSeguro,
    fijarResolutorDns,
    lookupSeguro,
    MENSAJE_DESTINO_PROHIBIDO,
    resolverDestinoSeguro,
} from '#integraciones/destino_seguro'

/**
 * Auditoría de seguridad 2026-12, INF-16: `errorDestinoProhibido` solo miraba el literal del host, así
 * que un nombre que resuelve a 127.0.0.1, ::1 o 169.254.x.x pasaba (SSRF por DNS). Ahora se resuelve al
 * conectar, se rechaza si **alguna** dirección está prohibida y el socket va a la dirección validada
 * (sin segunda resolución: el rebinding de DNS no sirve). El DNS es simulado: nada depende de la red.
 */

const PUBLICA = '93.184.216.34'

/** Primera IPv4 no interna de la máquina: el servidor de prueba escucha ahí y no es un destino prohibido. */
function ipv4DeLaMaquina(): string | null {
    for (const lista of Object.values(networkInterfaces())) {
        for (const d of lista ?? []) {
            if (d.family === 'IPv4' && !d.internal) return d.address
        }
    }
    return null
}

function dns(tabla: Record<string, LookupAddress[]>, llamadas: string[] = []) {
    return async (host: string) => {
        llamadas.push(host)
        const r = tabla[host]
        if (!r) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' })
        return r
    }
}

const v4 = (address: string): LookupAddress => ({ address, family: 4 })
const v6 = (address: string): LookupAddress => ({ address, family: 6 })

async function servidor(manejar?: (url: string) => { status: number; location?: string }) {
    let visitas = 0
    const srv: Server = createServer((req, res) => {
        visitas++
        const r = manejar?.(req.url ?? '/') ?? { status: 200 }
        res.writeHead(r.status, {
            'content-type': 'application/json',
            ...(r.location ? { location: r.location } : {}),
        })
        res.end(JSON.stringify({ ok: true, host: req.headers.host }))
    })
    await new Promise<void>((ok) => srv.listen(0, '0.0.0.0', ok))
    return {
        puerto: (srv.address() as AddressInfo).port,
        visitas: () => visitas,
        cerrar: () => new Promise<void>((ok) => srv.close(() => ok())),
    }
}

async function rechazo(promesa: Promise<unknown>): Promise<unknown> {
    return promesa.then(
        () => null,
        (e: unknown) => e,
    )
}

test.group('destino seguro · resolución de DNS al conectar (INF-16)', (group) => {
    const banderas = ['INTEGRACIONES_DESTINO_LOCAL', 'HORUS_PERMITIR_HTTP']
    let previas: Record<string, string | undefined> = {}
    group.each.setup(() => {
        previas = Object.fromEntries(banderas.map((b) => [b, process.env[b]]))
        for (const b of banderas) delete process.env[b]
        return () => {
            fijarResolutorDns()
            for (const b of banderas) {
                if (previas[b] === undefined) delete process.env[b]
                else process.env[b] = previas[b]
            }
        }
    })

    test('un nombre que resuelve a loopback, ::1 o enlace local se rechaza', async ({ assert }) => {
        fijarResolutorDns(
            dns({
                'trampa.test': [v4('127.0.0.1')],
                'trampa6.test': [v6('::1')],
                'metadatos.test': [v4('169.254.169.254')],
                'mapeada.test': [v6('::ffff:127.0.0.1')],
                // basta una dirección prohibida entre varias
                'mixto.test': [v4(PUBLICA), v6('fe80::1')],
                'publico.test': [v4(PUBLICA), v6('2606:2800:220:1::1')],
                'lan.test': [v4('10.0.0.5')],
            }),
        )
        for (const host of ['trampa.test', 'trampa6.test', 'metadatos.test', 'mapeada.test', 'mixto.test']) {
            const error = await rechazo(resolverDestinoSeguro(host))
            assert.instanceOf(error, DestinoProhibido, host)
            assert.equal(await errorDestinoResuelto(host), MENSAJE_DESTINO_PROHIBIDO, host)
        }
        const publicas = await resolverDestinoSeguro('publico.test')
        assert.deepEqual(
            publicas.map((d) => d.address),
            [PUBLICA, '2606:2800:220:1::1'],
        )
        assert.deepEqual(await resolverDestinoSeguro('publico.test', 4), [v4(PUBLICA)])
        assert.isNull(await errorDestinoResuelto('publico.test'))
        // las redes privadas siguen permitidas (GenieACS o Nodo en la LAN)
        assert.isNull(await errorDestinoResuelto('lan.test'))
        // nombres reservados sin preguntar al DNS
        assert.instanceOf(await rechazo(resolverDestinoSeguro('api.localhost')), DestinoProhibido)
    })

    test('lookupSeguro: el socket de node:http no conecta a un nombre que resuelve a loopback', async ({
        assert,
    }) => {
        const srv = await servidor()
        try {
            fijarResolutorDns(dns({ 'trampa.test': [v4('127.0.0.1')] }))
            const error = await new Promise<unknown>((ok) => {
                const req = httpGet(
                    { host: 'trampa.test', port: srv.puerto, path: '/', lookup: lookupSeguro },
                    () => ok(null),
                )
                req.on('error', ok)
            })
            assert.instanceOf(error, DestinoProhibido)
            assert.equal(srv.visitas(), 0)
        } finally {
            await srv.cerrar()
        }
    })

    test('fetchSeguro rechaza el nombre trampa y la IP literal sin conectar', async ({ assert }) => {
        const srv = await servidor()
        try {
            fijarResolutorDns(dns({ 'trampa.test': [v4('127.0.0.1')] }))
            for (const url of [`http://trampa.test:${srv.puerto}/`, `http://127.0.0.1:${srv.puerto}/`]) {
                const error = (await rechazo(fetchSeguro(url))) as TypeError & { cause?: unknown }
                assert.instanceOf(error, TypeError, url)
                assert.instanceOf(error.cause, DestinoProhibido, url)
            }
            assert.equal(srv.visitas(), 0)
        } finally {
            await srv.cerrar()
        }
    })

    test('fetchSeguro conecta a la dirección validada, una sola resolución (sin rebinding)', async ({
        assert,
    }) => {
        const ip = ipv4DeLaMaquina()
        if (!ip) {
            assert.plan(0)
            return
        }
        const srv = await servidor()
        try {
            // un DNS de rebinding: primero una IP aceptable y después loopback
            const llamadas: string[] = []
            let n = 0
            fijarResolutorDns(async (host) => {
                llamadas.push(host)
                n++
                return n === 1 ? [v4(ip)] : [v4('127.0.0.1')]
            })
            // `publico.test` no existe en el DNS real: si responde, el socket usó la dirección validada
            const r = await fetchSeguro(`http://publico.test:${srv.puerto}/x`, {
                method: 'POST',
                body: '{"a":1}',
                headers: { 'content-type': 'application/json' },
                signal: AbortSignal.timeout(5000),
            })
            assert.equal(r.status, 200)
            assert.deepEqual(await r.json(), { ok: true, host: `publico.test:${srv.puerto}` })
            assert.deepEqual(llamadas, ['publico.test'])
            assert.equal(srv.visitas(), 1)
        } finally {
            await srv.cerrar()
        }
    })

    test('fetchSeguro revisa cada salto de una redirección', async ({ assert }) => {
        const ip = ipv4DeLaMaquina()
        if (!ip) {
            assert.plan(0)
            return
        }
        const srv = await servidor((url) =>
            url === '/salta' ? { status: 302, location: `http://trampa.test:${puerto}/` } : { status: 200 },
        )
        const puerto = srv.puerto
        try {
            fijarResolutorDns(dns({ 'publico.test': [v4(ip)], 'trampa.test': [v4('127.0.0.1')] }))
            const error = (await rechazo(fetchSeguro(`http://publico.test:${puerto}/salta`))) as TypeError & {
                cause?: unknown
            }
            assert.instanceOf(error.cause, DestinoProhibido)
            assert.equal(srv.visitas(), 1)
            const sinSeguir = (await rechazo(
                fetchSeguro(`http://publico.test:${puerto}/salta`, { redirect: 'error' }),
            )) as TypeError
            assert.instanceOf(sinSeguir, TypeError)
        } finally {
            await srv.cerrar()
        }
    })

    test('modo laboratorio de la integración: los simulados en 127.0.0.1 siguen funcionando', async ({
        assert,
    }) => {
        const srv = await servidor()
        try {
            const deHorus = crearFetchSeguro(() => process.env.HORUS_PERMITIR_HTTP === 'true')
            const prohibido = (await rechazo(deHorus(`http://127.0.0.1:${srv.puerto}/`))) as TypeError & {
                cause?: unknown
            }
            assert.instanceOf(prohibido.cause, DestinoProhibido)
            process.env.HORUS_PERMITIR_HTTP = 'true'
            const simulado = await deHorus(`http://127.0.0.1:${srv.puerto}/`)
            assert.equal(simulado.status, 200)
            assert.equal(srv.visitas(), 1)
        } finally {
            await srv.cerrar()
        }
    })

    test('con un fetch reemplazado (dobles de prueba) igual se valida el DNS', async ({ assert }) => {
        const original = globalThis.fetch
        let llamadas = 0
        globalThis.fetch = (async () => {
            llamadas++
            return new Response('{}', { status: 200 })
        }) as typeof fetch
        try {
            fijarResolutorDns(dns({ 'trampa.test': [v4('127.0.0.1')], 'publico.test': [v4(PUBLICA)] }))
            const error = (await rechazo(fetchSeguro('https://trampa.test/'))) as TypeError & {
                cause?: unknown
            }
            assert.instanceOf(error.cause, DestinoProhibido)
            assert.equal(llamadas, 0)
            const publico = await fetchSeguro('https://publico.test/')
            assert.equal(publico.status, 200)
            // un nombre que no resuelve lo decide el doble (las pruebas usan `*.invalid`)
            const sinDns = await fetchSeguro('https://horus.invalid/')
            assert.equal(sinDns.status, 200)
            assert.equal(llamadas, 2)
        } finally {
            globalThis.fetch = original
        }
    })
})
