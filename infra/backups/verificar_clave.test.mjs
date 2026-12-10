// Prueba de verificar_clave.mjs: `node --test infra/backups/verificar_clave.test.mjs`
import assert from 'node:assert/strict'
import { createCipheriv, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('./verificar_clave.mjs', import.meta.url))
const claveA = randomBytes(32)
const claveB = randomBytes(32)

// Mismo formato que cifrar() de apps/api/app/shared/cifrado.ts
function cifrar(texto, clave) {
    const iv = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', clave, iv)
    const datos = Buffer.concat([c.update(texto, 'utf8'), c.final()])
    return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), datos.toString('base64url')].join('.')
}
function correr(clave, entrada, args = []) {
    const env = { PATH: process.env.PATH }
    if (clave) env.AAA_PPP_KEY = clave.toString('base64')
    return spawnSync('node', [SCRIPT, ...args], { input: entrada, env, encoding: 'utf8' })
}

test('la clave correcta descifra', () => {
    const r = correr(claveA, `${cifrar('uno', claveA)}\n${cifrar('dos', claveA)}\n\nno-cifrado\n`)
    assert.equal(r.status, 0)
    assert.equal(r.stdout.trim(), '2/2')
})
test('una clave distinta falla con código 1', () => {
    assert.equal(correr(claveB, cifrar('uno', claveA)).status, 1)
})
test('sin clave o con clave corta: código 3', () => {
    assert.equal(correr(null, '').status, 3)
    const r = spawnSync('node', [SCRIPT], { input: '', env: { PATH: process.env.PATH, AAA_PPP_KEY: 'corta' } })
    assert.equal(r.status, 3)
})
test('sin valores v1 para probar: código 4', () => {
    assert.equal(correr(claveA, 'texto\n').status, 4)
})
test('--solo-formato no lee valores', () => {
    assert.equal(correr(claveA, '', ['--solo-formato']).status, 0)
})
