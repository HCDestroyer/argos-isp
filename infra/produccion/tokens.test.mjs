// Auditoría de seguridad 2026-12 (INF-13 de A2 y NUC-5 de A1): `argosisp` genera AAA_REST_TOKEN si falta
// y regenera AAA_INTERNAL_TOKEN si falta, es el de ejemplo o es corto; nunca toca uno bueno.
// `instalar.sh` genera los dos. node --test infra/produccion/tokens.test.mjs (CI).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const argosisp = readFileSync(fileURLToPath(new URL('./argosisp', import.meta.url)), 'utf8')
const instalar = readFileSync(fileURLToPath(new URL('./instalar.sh', import.meta.url)), 'utf8')

function funcion(nombre) {
    const m = new RegExp(`^${nombre}\\(\\) \\{\\n[\\s\\S]*?^\\}`, 'm').exec(argosisp)
    assert.ok(m, `falta ${nombre} en argosisp`)
    return m[0]
}

/** Corre la función con leer_env y fijar_env simulados; devuelve lo que fijaría (o null). */
function correr(nombre, valor) {
    const script = [
        'es_nodo_portal() { return 1; }',
        'log() { :; }',
        'leer_env() { printf "%s" "$VALOR"; }',
        'fijar_env() { printf "%s=%s" "$1" "$2"; }',
        funcion(nombre),
        nombre,
    ].join('\n')
    const salida = execFileSync('bash', ['-c', script], { env: { ...process.env, VALOR: valor } }).toString()
    return salida || null
}

test('AAA_REST_TOKEN: se genera si falta (64 hex) y nunca se reemplaza uno existente', () => {
    const nuevo = correr('fijar_token_aaa', '')
    assert.match(nuevo, /^AAA_REST_TOKEN=[0-9a-f]{64}$/)
    assert.equal(correr('fijar_token_aaa', 'uno-que-ya-existe-y-no-se-toca-0123456789'), null)
})

test('AAA_INTERNAL_TOKEN: se regenera vacío, de ejemplo o corto; uno fuerte se conserva', () => {
    for (const debil of ['', 'marcador', 'token-interno-de-desarrollo', 'marcador-de-ejemplo-x', 'corto123']) {
        assert.match(correr('fijar_token_interno', debil), /^AAA_INTERNAL_TOKEN=[A-Za-z0-9]{48}$/, debil)
    }
    assert.equal(correr('fijar_token_interno', 'Qm9sYXNkZmFzZGZhc2RmYXNkZmFzZGZhc2RmYXNkZmFz'), null)
})

test('levantar y actualizar llaman a las dos funciones', () => {
    for (const cmd of ['cmd_levantar', 'cmd_actualizar']) {
        const cuerpo = funcion(cmd)
        assert.match(cuerpo, /\n\s+fijar_token_aaa\n/, `${cmd} sin fijar_token_aaa`)
        assert.match(cuerpo, /\n\s+fijar_token_interno\n/, `${cmd} sin fijar_token_interno`)
    }
})

test('instalar.sh genera AAA_REST_TOKEN y AAA_INTERNAL_TOKEN en el .env', () => {
    assert.match(instalar, /\nAAA_REST_TOKEN=\$\(openssl rand -hex 32/)
    assert.match(instalar, /\nAAA_INTERNAL_TOKEN=\$\(aleatorio 48\)/)
})

// INF-11: un token por servicio (aaa, coa, agente WireGuard)
test('fijar_tokens_servicio: genera los tres que faltan (48) y nunca reemplaza uno existente', () => {
    const correrTodos = (valor) => {
        const script = [
            'es_nodo_portal() { return 1; }',
            'log() { :; }',
            'leer_env() { printf "%s" "$VALOR"; }',
            'fijar_env() { printf "%s=%s\\n" "$1" "$2"; }',
            funcion('fijar_tokens_servicio'),
            'fijar_tokens_servicio',
        ].join('\n')
        return execFileSync('bash', ['-c', script], { env: { ...process.env, VALOR: valor } }).toString()
    }
    const nuevos = correrTodos('').trim().split('\n')
    assert.equal(nuevos.length, 3)
    for (const [i, v] of ['AAA', 'COA', 'WIREGUARD'].entries()) {
        assert.match(nuevos[i], new RegExp(`^INTERNAL_TOKEN_${v}=[A-Za-z0-9]{48}$`))
    }
    assert.equal(new Set(nuevos.map((l) => l.split('=')[1])).size, 3, 'distintos entre sí')
    assert.equal(correrTodos('uno-que-ya-existe-y-no-se-toca-0123456789'), '')
    for (const cmd of ['cmd_levantar', 'cmd_actualizar']) {
        assert.match(funcion(cmd), /\n\s+fijar_token_interno\n\s+fijar_tokens_servicio\n/, cmd)
    }
})

test('instalar.sh genera los tres tokens de servicio y los compose los pasan a cada servicio', () => {
    for (const v of ['AAA', 'COA', 'WIREGUARD']) {
        assert.match(instalar, new RegExp(`\\nINTERNAL_TOKEN_${v}=\\$\\(aleatorio 48\\)`))
    }
    const prod = readFileSync(fileURLToPath(new URL('./docker-compose.produccion.yml', import.meta.url)), 'utf8')
    assert.match(prod, /AAA_INTERNAL_TOKEN: \$\{INTERNAL_TOKEN_AAA:-\$\{AAA_INTERNAL_TOKEN\}\}/)
    assert.match(prod, /AAA_INTERNAL_TOKEN: \$\{INTERNAL_TOKEN_COA:-\$\{AAA_INTERNAL_TOKEN\}\}/)
    assert.match(prod, /INTERNAL_TOKEN: \$\{INTERNAL_TOKEN_WIREGUARD:-\$\{AAA_INTERNAL_TOKEN\}\}/)
    for (const v of ['AAA', 'COA', 'WIREGUARD']) assert.match(prod, new RegExp(`\\n  INTERNAL_TOKEN_${v}: \\$\\{INTERNAL_TOKEN_${v}:-\\}`))
})
