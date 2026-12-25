import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ColaAccounting, RegistroAccounting } from '../src/accounting.ts'
import { crearApp, LIMITE_CUERPO } from '../src/app.ts'
import { credencialValida, identificadorValido, leerTokenRest } from '../src/autenticacion.ts'
import { renderCliente } from '../src/clientes/generar.ts'
import { leerConfig } from '../src/config.ts'
import type { ResolutorServicios } from '../src/fuentes.ts'
import { CLAVE, cuerpoRest, PERFIL, servicio } from './ayudas.ts'

/**
 * Auditoría de seguridad dic-2026 (`docs/seguridad/auditoria-2026-12/radius.md`, RADIUS-1 a RADIUS-4).
 * Sin Redis ni API: el resolutor es falso y cuenta las llamadas, así se ve que una petición rechazada
 * ni siquiera llega a buscar el servicio.
 */

const TOKEN = 'a'.repeat(16) + '0123456789abcdef0123456789abcdef'

function resolutorFalso() {
    const llamadas: string[] = []
    const resolutor = {
        resolver: async (usuario: string) => {
            llamadas.push(usuario)
            return {
                registro: servicio({ user_ppp: usuario }, 'clave-ppp-en-claro'),
                origen: 'redis' as const,
            }
        },
    } as unknown as ResolutorServicios
    return { resolutor, llamadas }
}

function colaFalsa() {
    const encolados: RegistroAccounting[] = []
    const cola: ColaAccounting = {
        encolar: async (r) => {
            encolados.push(r)
        },
    }
    return { cola, encolados }
}

function app(restToken?: string) {
    const r = resolutorFalso()
    const c = colaFalsa()
    const instancia = crearApp({
        resolutor: r.resolutor,
        claveSecretos: CLAVE,
        perfil: PERFIL,
        logLevel: 'silent',
        cola: c.cola,
        ...(restToken ? { restToken } : {}),
    })
    return { app: instancia, llamadas: r.llamadas, encolados: c.encolados }
}

const ACCT = {
    'Acct-Status-Type': 'Start',
    'NAS-IP-Address': '192.0.2.1',
    'Acct-Session-Id': '81a00001',
    'User-Name': 'cliente1',
    'Framed-IP-Address': '10.10.0.20',
}

describe('RADIUS-1/2: /aaa/* exige la credencial de FreeRADIUS (AAA_REST_TOKEN)', () => {
    it('authorize sin credencial: 401, sin contraseña y sin buscar el servicio', async () => {
        const { app: a, llamadas } = app(TOKEN)
        const res = await a.inject({
            method: 'POST',
            url: '/aaa/authorize',
            payload: cuerpoRest({ 'User-Name': 'cliente1' }),
        })
        assert.equal(res.statusCode, 401)
        assert.equal(res.headers['www-authenticate'], 'Bearer')
        assert.ok(!res.body.includes('clave-ppp-en-claro'))
        assert.deepEqual(llamadas, [])
        await a.close()
    })

    it('authorize con un token equivocado del mismo largo: 401', async () => {
        const { app: a, llamadas } = app(TOKEN)
        const res = await a.inject({
            method: 'POST',
            url: '/aaa/authorize',
            headers: { authorization: `Bearer ${'b'.repeat(TOKEN.length)}` },
            payload: cuerpoRest({ 'User-Name': 'cliente1' }),
        })
        assert.equal(res.statusCode, 401)
        assert.deepEqual(llamadas, [])
        await a.close()
    })

    it('authorize con la credencial: 200 con la contraseña (como antes)', async () => {
        const { app: a } = app(TOKEN)
        const res = await a.inject({
            method: 'POST',
            url: '/aaa/authorize',
            headers: { authorization: `Bearer ${TOKEN}` },
            payload: cuerpoRest({ 'User-Name': 'cliente1' }),
        })
        assert.equal(res.statusCode, 200)
        assert.equal(res.json()['control:Cleartext-Password'], 'clave-ppp-en-claro')
        await a.close()
    })

    it('accounting sin credencial: 401 y no se encola (no hay sesiones falsas)', async () => {
        const { app: a, encolados } = app(TOKEN)
        const res = await a.inject({ method: 'POST', url: '/aaa/accounting', payload: cuerpoRest(ACCT) })
        assert.equal(res.statusCode, 401)
        assert.equal(encolados.length, 0)
        const ok = await a.inject({
            method: 'POST',
            url: '/aaa/accounting',
            headers: { authorization: `Bearer ${TOKEN}` },
            payload: cuerpoRest(ACCT),
        })
        assert.equal(ok.statusCode, 204)
        assert.equal(encolados.length, 1)
        await a.close()
    })

    it('post-auth sin credencial: 401', async () => {
        const { app: a } = app(TOKEN)
        const res = await a.inject({ method: 'POST', url: '/aaa/post-auth', payload: cuerpoRest({}) })
        assert.equal(res.statusCode, 401)
        await a.close()
    })

    it('/health sigue abierto (healthcheck del compose y vigía)', async () => {
        const { app: a } = app(TOKEN)
        const res = await a.inject({ method: 'GET', url: '/health' })
        assert.equal(res.statusCode, 200)
        await a.close()
    })

    it('sin AAA_REST_TOKEN el comportamiento no cambia', async () => {
        const { app: a } = app()
        const res = await a.inject({
            method: 'POST',
            url: '/aaa/authorize',
            payload: cuerpoRest({ 'User-Name': 'cliente1' }),
        })
        assert.equal(res.statusCode, 200)
        await a.close()
    })

    it('AAA_REST_TOKEN: solo [A-Za-z0-9_-] y al menos 32 (va dentro de una cadena con xlat)', () => {
        assert.equal(leerTokenRest(undefined), undefined)
        assert.equal(leerTokenRest('  '), undefined)
        assert.equal(leerTokenRest(TOKEN), TOKEN)
        assert.throws(() => leerTokenRest('corto'))
        assert.throws(() => leerTokenRest(`${'a'.repeat(32)}%{User-Name}`))
        assert.throws(() => leerConfig({ AAA_REST_TOKEN: 'x' }))
        assert.equal(leerConfig({ AAA_REST_TOKEN: TOKEN }).restToken, TOKEN)
    })

    it('credencialValida: compara en tiempo constante y acepta solo `Bearer <token>`', () => {
        assert.equal(credencialValida(undefined, undefined), true)
        assert.equal(credencialValida(TOKEN, `Bearer ${TOKEN}`), true)
        assert.equal(credencialValida(TOKEN, TOKEN), false)
        assert.equal(credencialValida(TOKEN, undefined), false)
        assert.equal(credencialValida(TOKEN, `Bearer ${TOKEN}x`), false)
    })
})

describe('RADIUS-3: identificadores y cuerpo acotados', () => {
    it('authorize con User-Name de más de 253 bytes o con control: 404 sin buscar', async () => {
        const { app: a, llamadas } = app()
        for (const usuario of ['u'.repeat(254), 'cliente\n1', 'cli\u0000ente']) {
            const res = await a.inject({
                method: 'POST',
                url: '/aaa/authorize',
                payload: cuerpoRest({ 'User-Name': usuario }),
            })
            assert.equal(res.statusCode, 404, JSON.stringify(usuario.slice(0, 10)))
        }
        assert.deepEqual(llamadas, [])
        // 253 bytes justos sí se buscan (largo máximo de un atributo RADIUS).
        await a.inject({
            method: 'POST',
            url: '/aaa/authorize',
            payload: cuerpoRest({ 'User-Name': 'u'.repeat(253) }),
        })
        assert.equal(llamadas.length, 1)
        await a.close()
    })

    it('accounting con Acct-Session-Id o User-Name imposibles: se descarta sin encolar', async () => {
        const { app: a, encolados } = app()
        for (const extra of [
            { 'Acct-Session-Id': 's'.repeat(5000) },
            { 'User-Name': 'u'.repeat(254) },
            { 'Acct-Session-Id': 'a\rb' },
        ]) {
            const res = await a.inject({
                method: 'POST',
                url: '/aaa/accounting',
                payload: cuerpoRest({ ...ACCT, ...extra }),
            })
            assert.equal(res.statusCode, 204)
        }
        assert.equal(encolados.length, 0)
        await a.close()
    })

    it(`cuerpo de más de ${LIMITE_CUERPO} bytes: 413`, async () => {
        const { app: a, llamadas } = app()
        const res = await a.inject({
            method: 'POST',
            url: '/aaa/authorize',
            payload: cuerpoRest({ 'User-Name': 'cliente1', Relleno: 'x'.repeat(LIMITE_CUERPO) }),
        })
        assert.equal(res.statusCode, 413)
        assert.deepEqual(llamadas, [])
        await a.close()
    })

    it('identificadorValido', () => {
        assert.equal(identificadorValido('cliente@isp'), true)
        assert.equal(identificadorValido('ñ'.repeat(126)), true)
        assert.equal(identificadorValido('ñ'.repeat(127)), false)
        assert.equal(identificadorValido('a\tb'), false)
    })
})

describe('RADIUS-4: clients.d no acepta secrets que FreeRADIUS expandiría', () => {
    const router = { id: 7, nombre: 'Nodo ${x}', nas_ip: '192.0.2.7', radius_secret: null }

    it('rechaza `${…}` y `$ENV{…}` en el secret', () => {
        assert.throws(() => renderCliente(router, 'abc${nada}xyz'), /FreeRADIUS lo expandiría/)
        assert.throws(() => renderCliente(router, 'abc$ENV{AAA_PPP_KEY}'), /FreeRADIUS lo expandiría/)
    })

    it('un `$` suelto sigue valiendo y el nombre no mete `${` en el comentario', () => {
        const texto = renderCliente(router, 'clave$123segura')
        assert.match(texto, /secret = "clave\$123segura"/)
        assert.ok(!texto.includes('${'))
    })
})

describe('RADIUS-1: verificación de la configuración de FreeRADIUS', () => {
    it('cada llamada a `rest` de sites-enabled/default va precedida de la credencial', async () => {
        const { readFile } = await import('node:fs/promises')
        const sitio = await readFile(new URL('../freeradius/sites-enabled/default', import.meta.url), 'utf8')
        const lineas = sitio.split('\n').filter((l) => !l.trim().startsWith('#'))
        const llamadas = lineas
            .map((l, i) => ({ l: l.trim(), i }))
            .filter(({ l }) => l === 'rest' || l.startsWith('rest {'))
        assert.ok(llamadas.length >= 3, 'authorize, accounting y post-auth')
        for (const { i } of llamadas) {
            const previas = lineas.slice(Math.max(0, i - 6), i).join('\n')
            assert.match(
                previas,
                /&REST-HTTP-Header \+= "Authorization: Bearer \$ENV\{AAA_REST_TOKEN\}"/,
                `rest en la línea ${i + 1} sin Authorization`,
            )
        }
    })
})
