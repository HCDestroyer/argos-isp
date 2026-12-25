// Auditoría de seguridad 2026-12, INF-10: `instalar.sh` y `argosisp actualizar` verifican la firma de minisign
// del paquete con la clave pública fija en el script, además del sha256. Con el marcador (clave aún sin poner)
// se cae en el camino «sin firma» (aviso y sigue), nunca en el de «firma inválida» (se detiene).
// node --test infra/produccion/firma_paquete.test.mjs (CI). Con el comando `minisign` instalado (CI lo
// instala) también se prueba una firma hecha por minisign de verdad.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const argosisp = readFileSync(fileURLToPath(new URL('./argosisp', import.meta.url)), 'utf8')
const instalar = readFileSync(fileURLToPath(new URL('./instalar.sh', import.meta.url)), 'utf8')

function funcion(texto, nombre) {
    const m = new RegExp(`^${nombre}\\(\\) \\{\\n[\\s\\S]*?^\\}`, 'm').exec(texto)
    assert.ok(m, `falta ${nombre}`)
    return m[0]
}

function constante(texto) {
    const m = /^CLAVE_FIRMA_PAQUETE="(.*)"$/m.exec(texto)
    assert.ok(m, 'falta CLAVE_FIRMA_PAQUETE')
    return m[1]
}

/** Par de claves en el formato de minisign (clave pública en base64: "Ed" + id de 8 bytes + 32 bytes). */
function parMinisign() {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const pk = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url')
    const id = randomBytes(8)
    return { privateKey, id, publica: Buffer.concat([Buffer.from('Ed'), id, pk]).toString('base64') }
}

/** Firma .minisig de `contenido`: prehash BLAKE2b-512 ("ED", el de minisign ≥ 0.10) o sin él ("Ed"). */
function firmaMinisign(par, contenido, { prehash = true, comentario = 'argosisp 9.9.9' } = {}) {
    const mensaje = prehash ? createHash('blake2b512').update(contenido).digest() : contenido
    const firma = sign(null, mensaje, par.privateKey)
    const global = sign(null, Buffer.concat([firma, Buffer.from(comentario)]), par.privateKey)
    const linea = Buffer.concat([Buffer.from(prehash ? 'ED' : 'Ed'), par.id, firma]).toString('base64')
    return `untrusted comment: firma de prueba\n${linea}\ntrusted comment: ${comentario}\n${global.toString('base64')}\n`
}

let dir
function preparar(contenido, minisig) {
    dir = mkdtempSync(join(tmpdir(), 'firma-paquete-'))
    writeFileSync(join(dir, 'p.tar.gz'), contenido)
    if (minisig !== null) writeFileSync(join(dir, 'p.tar.gz.minisig'), minisig)
    return dir
}

/** Corre verificar_firma_paquete del script con esa clave fija; devuelve el código (0, 1 o 2). */
function verificar(script, clave, carpeta) {
    const programa = [
        `CLAVE_FIRMA_PAQUETE=${JSON.stringify(clave)}`,
        funcion(script, 'verificar_firma_paquete'),
        `verificar_firma_paquete "${carpeta}/p.tar.gz" "${carpeta}/p.tar.gz.minisig"`,
    ].join('\n')
    return spawnSync('bash', ['-c', programa]).status
}

const SCRIPTS = { instalar, argosisp }
const contenido = Buffer.from('paquete de prueba\n'.repeat(100))

test('las dos copias de la verificación y la clave pública son idénticas', () => {
    assert.equal(funcion(instalar, 'verificar_firma_paquete'), funcion(argosisp, 'verificar_firma_paquete'))
    assert.equal(constante(instalar), constante(argosisp))
})

test('con el marcador actual, una firma (aunque sea de otra clave) cae en «sin firma» (2), no en «inválida» (1)', () => {
    const marcador = constante(instalar)
    const par = parMinisign()
    for (const [nombre, script] of Object.entries(SCRIPTS)) {
        const c = preparar(contenido, firmaMinisign(par, contenido))
        try {
            assert.equal(verificar(script, marcador, c), 2, nombre)
        } finally {
            rmSync(c, { recursive: true, force: true })
        }
    }
})

test('con clave real: firma buena 0 (con y sin prehash), alterada o de otra clave 1, sin .minisig 2', () => {
    const par = parMinisign()
    const otra = parMinisign()
    const casos = [
        ['prehash', contenido, firmaMinisign(par, contenido), 0],
        ['sin prehash', contenido, firmaMinisign(par, contenido, { prehash: false }), 0],
        ['paquete alterado', Buffer.concat([contenido, Buffer.from('x')]), firmaMinisign(par, contenido), 1],
        ['otra clave', contenido, firmaMinisign(otra, contenido), 1],
        [
            'comentario de confianza cambiado',
            contenido,
            firmaMinisign(par, contenido).replace(
                'trusted comment: argosisp 9.9.9',
                'trusted comment: argosisp 1.0.0',
            ),
            1,
        ],
        ['firma rota', contenido, 'untrusted comment: x\nno-es-base64\n', 1],
        ['sin firma', contenido, null, 2],
    ]
    for (const [nombre, script] of Object.entries(SCRIPTS)) {
        for (const [caso, datos, minisig, esperado] of casos) {
            const c = preparar(datos, minisig)
            try {
                assert.equal(verificar(script, par.publica, c), esperado, `${nombre}: ${caso}`)
            } finally {
                rmSync(c, { recursive: true, force: true })
            }
        }
    }
})

test('firma hecha por el comando minisign (la de CI) verifica', (t) => {
    if (spawnSync('minisign', ['-v']).error) {
        if (process.env.CI) assert.fail('CI instala minisign para esta prueba')
        t.skip('minisign no instalado')
        return
    }
    const c = preparar(contenido, null)
    try {
        execFileSync('minisign', ['-G', '-W', '-p', join(c, 'k.pub'), '-s', join(c, 'k.key')], {
            stdio: 'ignore',
        })
        execFileSync(
            'minisign',
            ['-S', '-s', join(c, 'k.key'), '-m', join(c, 'p.tar.gz'), '-t', 'argosisp 9.9.9'],
            {
                stdio: 'ignore',
            },
        )
        const publica = readFileSync(join(c, 'k.pub'), 'utf8').split('\n')[1]
        assert.equal(verificar(argosisp, publica, c), 0)
        writeFileSync(join(c, 'p.tar.gz'), Buffer.concat([contenido, Buffer.from('!')]))
        assert.equal(verificar(argosisp, publica, c), 1)
    } finally {
        rmSync(c, { recursive: true, force: true })
    }
})

test('argosisp: sin firma avisa y sigue; firma inválida detiene la descarga', () => {
    const par = parMinisign()
    const programa = (clave, carpeta) =>
        [
            'log() { printf "%s\\n" "$*"; }',
            `CLAVE_FIRMA_PAQUETE=${JSON.stringify(clave)}`,
            funcion(argosisp, 'verificar_firma_paquete'),
            funcion(argosisp, 'comprobar_firma_paquete'),
            `comprobar_firma_paquete "${carpeta}" p.tar.gz`,
        ].join('\n')
    let c = preparar(contenido, null)
    let r = spawnSync('bash', ['-c', programa(par.publica, c)], { encoding: 'utf8' })
    assert.equal(r.status, 0)
    assert.match(r.stdout, /AVISO: el paquete p\.tar\.gz no trae firma/)
    rmSync(c, { recursive: true, force: true })

    c = preparar(contenido, firmaMinisign(parMinisign(), contenido))
    r = spawnSync('bash', ['-c', programa(par.publica, c)], { encoding: 'utf8' })
    assert.equal(r.status, 1)
    assert.match(r.stdout, /NO verifica/)
    rmSync(c, { recursive: true, force: true })

    // descargar_version para si la comprobación falla (después del sha256)
    assert.match(
        funcion(argosisp, 'descargar_version'),
        /sha256sum -c[^\n]*\n\s+comprobar_firma_paquete "\$tmp" "\$paquete" \|\| \{ rm -rf "\$tmp"; morir/,
    )
})

test('instalar.sh: sin firma avisa y sigue; firma inválida se detiene', () => {
    const par = parMinisign()
    const programa = (clave, carpeta) =>
        [
            'log() { printf "%s\\n" "$*"; }',
            'aviso() { printf "aviso: %s\\n" "$*"; }',
            'morir() { printf "error: %s\\n" "$*"; exit 1; }',
            `tmp=${JSON.stringify(carpeta)}`,
            `CLAVE_FIRMA_PAQUETE=${JSON.stringify(clave)}`,
            funcion(instalar, 'verificar_firma_paquete'),
            funcion(instalar, 'comprobar_firma_paquete'),
            'comprobar_firma_paquete p.tar.gz',
            'echo SIGUE',
        ].join('\n')
    let c = preparar(contenido, firmaMinisign(par, contenido))
    let r = spawnSync('bash', ['-c', programa(par.publica, c)], { encoding: 'utf8' })
    assert.match(r.stdout, /firma del paquete verificada[\s\S]*SIGUE/)
    rmSync(c, { recursive: true, force: true })

    c = preparar(contenido, firmaMinisign(par, contenido))
    r = spawnSync('bash', ['-c', programa(constante(instalar), c)], { encoding: 'utf8' })
    assert.match(r.stdout, /aviso: el paquete p\.tar\.gz no trae firma[\s\S]*SIGUE/)
    rmSync(c, { recursive: true, force: true })

    c = preparar(contenido, firmaMinisign(parMinisign(), contenido))
    r = spawnSync('bash', ['-c', programa(par.publica, c)], { encoding: 'utf8' })
    assert.equal(r.status, 1)
    assert.doesNotMatch(r.stdout, /SIGUE/)
    rmSync(c, { recursive: true, force: true })

    // instalar.sh comprueba la firma justo después del sha256
    assert.match(
        instalar,
        /sha256sum -c --quiet "\$paquete\.sha256"\) \|\| morir[^\n]*\ncomprobar_firma_paquete "\$paquete"\n/,
    )
})
