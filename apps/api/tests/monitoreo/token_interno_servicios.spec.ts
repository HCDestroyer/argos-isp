import { test } from '@japa/runner'
import env from '#start/env'
import { avisosTokenCompartido, reiniciarAvisosTokenCompartido } from '#middleware/interno_middleware'
import { avisarTokensPorServicio } from '#monitoreo/token_interno'

/**
 * INF-11 de la auditoría de seguridad 2026-12: `aaa`, `coa` y el agente WireGuard tienen cada uno su
 * token para `/api/v1/internal/*` y cada token abre solo sus rutas. El compartido (`INTERNAL_TOKEN`)
 * sigue valiendo hasta la próxima versión, con aviso.
 */

const TOKENS = {
    INTERNAL_TOKEN_AAA: 'aaa-propio-Qm9sYXNkZmFzZGZhc2RmYXNkZmFzZGZh',
    INTERNAL_TOKEN_COA: 'coa-propio-c2RmYXNkZmFzZGZhc2RmYXNkZmFzZGZh',
    INTERNAL_TOKEN_WIREGUARD: 'wg-propio-ZmFzZGZhc2RmYXNkZmFzZGZhc2RmYXNk',
}

const RUTAS = {
    aaaServicio: ['get', '/api/v1/internal/aaa/servicio?user_ppp=no-existe-inf11'],
    aaaServicios: ['post', '/api/v1/internal/aaa/servicios'],
    corte: ['get', '/api/v1/internal/corte/configuracion'],
    peers: ['get', '/api/v1/internal/wireguard/peers'],
    nodos: ['get', '/api/v1/internal/nodos-portal'],
} as const

test.group('seguridad INF-11 · un token interno por servicio', (group) => {
    const previos: Record<string, string | undefined> = {}
    group.each.setup(() => {
        for (const [k, v] of Object.entries(TOKENS)) {
            previos[k] = process.env[k]
            process.env[k] = v
        }
        reiniciarAvisosTokenCompartido()
        return () => {
            for (const [k, v] of Object.entries(previos)) {
                if (v === undefined) delete process.env[k]
                else process.env[k] = v
            }
        }
    })

    async function status(client: any, ruta: keyof typeof RUTAS, token: string): Promise<number> {
        const [metodo, url] = RUTAS[ruta]
        const pedido = client[metodo](url).bearerToken(token)
        const r = metodo === 'post' ? await pedido.json({ user_ppp: ['no-existe-inf11'] }) : await pedido
        return r.status()
    }

    test('cada token abre solo las rutas de su servicio; en las demás, 403', async ({ client, assert }) => {
        const esperado: Record<string, Partial<Record<keyof typeof RUTAS, 'pasa' | 403>>> = {
            [TOKENS.INTERNAL_TOKEN_AAA]: {
                aaaServicio: 'pasa',
                aaaServicios: 'pasa',
                corte: 403,
                peers: 403,
                nodos: 403,
            },
            [TOKENS.INTERNAL_TOKEN_COA]: {
                aaaServicio: 'pasa',
                aaaServicios: 403,
                corte: 'pasa',
                peers: 403,
                nodos: 403,
            },
            [TOKENS.INTERNAL_TOKEN_WIREGUARD]: {
                aaaServicio: 403,
                aaaServicios: 403,
                corte: 403,
                peers: 'pasa',
                nodos: 403,
            },
        }
        for (const [token, rutas] of Object.entries(esperado)) {
            for (const [ruta, resultado] of Object.entries(rutas)) {
                const s = await status(client, ruta as keyof typeof RUTAS, token)
                if (resultado === 403) assert.equal(s, 403, `${token.slice(0, 4)} en ${ruta}`)
                else assert.notInclude([401, 403], s, `${token.slice(0, 4)} en ${ruta}`)
            }
        }
        assert.deepEqual(avisosTokenCompartido(), [])
    })

    test('el compartido sigue abriendo todo (consola incluida) y avisa una vez por ruta de servicio', async ({
        client,
        assert,
    }) => {
        const compartido = env.get('INTERNAL_TOKEN')
        for (const ruta of Object.keys(RUTAS) as Array<keyof typeof RUTAS>) {
            assert.notInclude([401, 403], await status(client, ruta, compartido), ruta)
        }
        await status(client, 'peers', compartido)
        assert.sameMembers(avisosTokenCompartido(), [
            'GET /api/v1/internal/aaa/servicio',
            'POST /api/v1/internal/aaa/servicios',
            'GET /api/v1/internal/corte/configuracion',
            'GET /api/v1/internal/wireguard/peers',
        ])
    })

    test('sin token, con uno inválido o con el de un servicio sin variable: 401', async ({
        client,
        assert,
    }) => {
        const sinToken = await client.get(RUTAS.peers[1])
        assert.equal(sinToken.status(), 401)
        assert.equal(await status(client, 'peers', 'otro-token-cualquiera-0123456789abcdef'), 401)
        delete process.env.INTERNAL_TOKEN_WIREGUARD
        assert.equal(await status(client, 'peers', TOKENS.INTERNAL_TOKEN_WIREGUARD), 401)
    })

    test('un token de servicio igual al compartido no recorta la consola', async ({ client, assert }) => {
        process.env.INTERNAL_TOKEN_AAA = env.get('INTERNAL_TOKEN')
        assert.notInclude([401, 403], await status(client, 'nodos', env.get('INTERNAL_TOKEN')))
    })

    test('aviso al arrancar: servicios sin token propio, débil o igual al compartido', ({ assert }) => {
        const base = { INTERNAL_TOKEN: 'compartido-Qm9sYXNkZmFzZGZhc2RmYXNkZmFzZGZh' }
        assert.deepEqual(avisarTokensPorServicio({ ...base, ...TOKENS }), [])
        assert.deepEqual(avisarTokensPorServicio(base), ['aaa', 'coa', 'wireguard'])
        assert.deepEqual(
            avisarTokensPorServicio({
                ...base,
                ...TOKENS,
                INTERNAL_TOKEN_COA: base.INTERNAL_TOKEN,
                INTERNAL_TOKEN_WIREGUARD: 'corto',
            }),
            ['coa', 'wireguard'],
        )
    })
})
