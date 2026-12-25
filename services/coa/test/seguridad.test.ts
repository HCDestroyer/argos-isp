import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { crearLog, enmascarar } from '../src/log.ts'
import { scrapeAutorizado } from '../src/metricas.ts'

/** Auditoría de seguridad dic-2026 (`docs/seguridad/auditoria-2026-12/radius.md`, RADIUS-7 y RADIUS-8). */

describe('RADIUS-7: el log de coa enmascara secretos', () => {
    it('enmascarar: secret, password, token y authorization salen como ***, también anidados', () => {
        const r = enmascarar({
            nas: '192.0.2.1',
            secret: 'secreto-del-router',
            radius_secret: 'v1:abc',
            envio: { atributos: { 'User-Name': 'juan' }, secret: 'x' },
            lista: [{ password: 'p' }],
            authorization: 'Bearer t',
        }) as Record<string, unknown>
        assert.equal(r.nas, '192.0.2.1')
        assert.equal(r.secret, '***')
        assert.equal(r.radius_secret, '***')
        assert.deepEqual(r.envio, { atributos: { 'User-Name': 'juan' }, secret: '***' })
        assert.deepEqual(r.lista, [{ password: '***' }])
        assert.equal(r.authorization, '***')
    })

    it('crearLog no escribe el secret aunque alguien lo pase al log', () => {
        const lineas: string[] = []
        const original = console.log
        console.log = (l: string) => void lineas.push(l)
        try {
            crearLog('info').error({ nas: '192.0.2.1', secret: 'secreto-del-router' }, 'coa.fallido')
        } finally {
            console.log = original
        }
        assert.equal(lineas.length, 1)
        assert.ok(!lineas[0]!.includes('secreto-del-router'))
        assert.match(lineas[0]!, /"secret":"\*\*\*"/)
    })
})

describe('RADIUS-8: token de /metrics en tiempo constante', () => {
    it('acepta solo `Bearer <token>` exacto', () => {
        assert.equal(scrapeAutorizado(undefined, undefined), true)
        assert.equal(scrapeAutorizado('t0k3n', 'Bearer t0k3n'), true)
        assert.equal(scrapeAutorizado('t0k3n', 'Bearer t0k3nx'), false)
        assert.equal(scrapeAutorizado('t0k3n', 't0k3n'), false)
        assert.equal(scrapeAutorizado('t0k3n', undefined), false)
    })
})
