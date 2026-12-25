// Auditoría de seguridad 2026-12, INF-2: el proxy de producción pone las cabeceras de seguridad en la
// API y en el panel (el portal tiene las suyas en Nitro: apps/portal/server/utils/cabecerasSeguridad.ts).
// node --test infra/proxy/cabeceras.test.mjs (CI). Si CADDY apunta a un binario de caddy, además
// adapta el Caddyfile y comprueba las cabeceras en el JSON resultante.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const RUTA = fileURLToPath(new URL('../produccion/config/Caddyfile', import.meta.url))
const texto = readFileSync(RUTA, 'utf8')

/** Bloque de primer nivel `cabecera {` … hasta su `}` sin sangría (el Caddyfile va con tabuladores). */
function bloque(cabecera) {
    const inicio = texto.indexOf(`\n${cabecera} {\n`)
    assert.notEqual(inicio, -1, `falta el bloque ${cabecera}`)
    const fin = texto.indexOf('\n}\n', inicio + 1)
    assert.notEqual(fin, -1, `bloque ${cabecera} sin cerrar`)
    return texto.slice(inicio, fin + 2)
}

test('el snippet cabeceras_seguridad trae nosniff, X-Frame-Options, Referrer-Policy, HSTS y quita Server', () => {
    const snippet = bloque('(cabeceras_seguridad)')
    for (const linea of [
        '?X-Content-Type-Options nosniff',
        '?X-Frame-Options {args[0]}',
        '?Referrer-Policy strict-origin-when-cross-origin',
        '?Strict-Transport-Security "max-age={$ARGOSISP_HSTS_MAX_AGE:31536000}"',
        '-Server',
    ]) {
        assert.ok(snippet.includes(linea), `falta «${linea}» en (cabeceras_seguridad)`)
    }
})

test('la API (DENY) y el panel (SAMEORIGIN) importan las cabeceras', () => {
    assert.match(bloque('{$DOMINIO_API}'), /\n\timport cabeceras_seguridad DENY\n/)
    assert.match(bloque('{$DOMINIO_PANEL}'), /\n\timport cabeceras_seguridad SAMEORIGIN\n/)
})

test('/api/v1/internal/* no se publica: 404 fuera de ARGOSISP_INTERNO_PERMITIDOS (INF-8, NUC-5)', () => {
    const api = bloque('{$DOMINIO_API}')
    assert.match(api, /@internoExterno \{\n\t\tpath \/api\/v1\/internal \/api\/v1\/internal\/\*\n/)
    assert.match(api, /not client_ip \{\$ARGOSISP_INTERNO_PERMITIDOS:127\.0\.0\.1\/32\}/)
    // un handle propio, el primero del sitio: un respond suelto nunca correría (Caddy pone handle antes)
    assert.match(api, /handle @internoExterno \{\n\t\trespond 404\n\t\}/)
    assert.ok(api.indexOf('handle @internoExterno') < api.indexOf('\n\thandle @webhook'))
})

test('el Caddyfile de desarrollo y laboratorio (infra/proxy) también pone las cabeceras con HSTS de un año', () => {
    const dev = readFileSync(fileURLToPath(new URL('./Caddyfile', import.meta.url)), 'utf8')
    assert.ok(dev.includes('?Strict-Transport-Security "max-age={$ARGOSISP_HSTS_MAX_AGE:31536000}"'))
    assert.ok(!/Strict-Transport-Security[^\n]*(preload|includeSubDomains)/.test(dev), 'sin preload ni includeSubDomains')
    assert.match(dev, /\{\$PROXY_DOMINIO_API:api\.localhost\} \{\n\timport cabeceras_seguridad DENY\n/)
    assert.match(dev, /\{\$PROXY_DOMINIO_PANEL:panel\.localhost\} \{\n\timport cabeceras_seguridad SAMEORIGIN\n/)
})

test('caddy adapta el Caddyfile con las cabeceras (solo con CADDY)', { skip: !process.env.CADDY }, () => {
    const json = execFileSync(process.env.CADDY, ['adapt', '--config', RUTA], {
        env: {
            ...process.env,
            DOMINIO_API: 'api.ejemplo.test',
            DOMINIO_PANEL: 'panel.ejemplo.test',
            DOMINIO_PORTAL: 'portal.ejemplo.test',
            PROXY_TLS_GLOBAL: 'local_certs',
        },
        stdio: ['ignore', 'pipe', 'ignore'],
    }).toString()
    for (const valor of ['X-Frame-Options', 'DENY', 'SAMEORIGIN', 'X-Content-Type-Options', 'Referrer-Policy']) {
        assert.ok(json.includes(valor), `caddy adapt no trae ${valor}`)
    }
})
