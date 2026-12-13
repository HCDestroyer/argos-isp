import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compararVersiones, construirMeta, evaluarMeta, filasPorSchema, huellaDeClave } from './meta.mjs'

const CLAVE = Buffer.alloc(32, 7).toString('base64')
const CONTEOS = 'billing.facturas\t10\ncore.clientes\t5\ncore.servicios\t7\nledger.asientos\t3\n'

test('filas por schema y total', () => {
    const r = filasPorSchema(CONTEOS)
    assert.deepEqual(r.porSchema, { billing: 10, core: 12, ledger: 3 })
    assert.equal(r.total, 25)
})

test('la huella no contiene la clave y cambia con ella', () => {
    const h = huellaDeClave(CLAVE)
    assert.match(h, /^[0-9a-f]{32}$/)
    assert.ok(!h.includes(CLAVE))
    assert.notEqual(h, huellaDeClave(Buffer.alloc(32, 8).toString('base64')))
    assert.equal(huellaDeClave(''), null)
})

test('compararVersiones', () => {
    assert.equal(compararVersiones('1.33.1', '1.33.1'), 0)
    assert.equal(compararVersiones('1.34.0', '1.33.9'), 1)
    assert.equal(compararVersiones('1.9.0', '1.10.0'), -1)
    assert.equal(compararVersiones('1.2.3-rc.1', '1.2.3'), 0)
    assert.equal(compararVersiones('desarrollo', '1.2.3'), null)
})

test('un respaldo de versión más nueva se rechaza; uno más viejo pide migraciones', () => {
    const meta = construirMeta({
        base: 'argosisp',
        version: '1.34.0',
        migracion: 'x',
        conteos: CONTEOS,
        clave: CLAVE,
    })
    assert.equal(evaluarMeta(meta, { version: '1.33.1', clave: CLAVE }).codigo, 10)
    assert.equal(evaluarMeta(meta, { version: '1.34.0', clave: CLAVE }).estado, 'igual')
    const r = evaluarMeta(meta, { version: '1.35.0', clave: CLAVE })
    assert.equal(r.codigo, 0)
    assert.equal(r.estado, 'anterior')
    assert.equal(evaluarMeta(meta, { version: 'desarrollo', clave: CLAVE }).estado, 'sin-comparar')
})

test('clave distinta o ausente se rechaza; --sin-clave la omite', () => {
    const meta = construirMeta({
        base: 'argosisp',
        version: '1.0.0',
        migracion: 'x',
        conteos: CONTEOS,
        clave: CLAVE,
    })
    const otra = Buffer.alloc(32, 9).toString('base64')
    assert.equal(evaluarMeta(meta, { version: '1.0.0', clave: otra }).codigo, 11)
    assert.equal(evaluarMeta(meta, { version: '1.0.0', clave: '' }).codigo, 11)
    assert.equal(evaluarMeta(meta, { version: '1.0.0', clave: otra, exigirClave: false }).codigo, 0)
    const sinHuella = construirMeta({
        base: 'argosisp',
        version: '1.0.0',
        migracion: 'x',
        conteos: CONTEOS,
        clave: '',
    })
    assert.equal(evaluarMeta(sinHuella, { version: '1.0.0', clave: otra }).codigo, 0)
})

test('CLI: escribir y comprobar de punta a punta, sin la clave en el archivo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'meta-'))
    const conteos = join(dir, 'c')
    const salida = join(dir, 'r.dump.meta')
    writeFileSync(conteos, CONTEOS)
    const script = new URL('./meta.mjs', import.meta.url).pathname
    execFileSync(
        'node',
        [
            script,
            'escribir',
            '--base',
            'argosisp',
            '--version',
            '1.33.1',
            '--migracion',
            '1792_x',
            '--conteos',
            conteos,
            '--salida',
            salida,
        ],
        {
            env: { ...process.env, AAA_PPP_KEY: CLAVE },
        },
    )
    const texto = readFileSync(salida, 'utf8')
    assert.ok(!texto.includes(CLAVE))
    assert.equal(JSON.parse(texto).ultima_migracion, '1792_x')
    const ok = spawnSync('node', [script, 'comprobar', '--meta', salida, '--version', '1.33.1'], {
        env: { ...process.env, AAA_PPP_KEY: CLAVE },
    })
    assert.equal(ok.status, 0)
    const nueva = spawnSync('node', [script, 'comprobar', '--meta', salida, '--version', '1.30.0'], {
        env: { ...process.env, AAA_PPP_KEY: CLAVE },
    })
    assert.equal(nueva.status, 10)
    const mala = spawnSync('node', [script, 'comprobar', '--meta', salida, '--version', '1.33.1'], {
        env: { ...process.env, AAA_PPP_KEY: Buffer.alloc(32, 1).toString('base64') },
    })
    assert.equal(mala.status, 11)
})

test('origen y trabajo (fase E): manual con su trabajo; por defecto programado; verificado', () => {
    const manual = construirMeta({
        base: 'argosisp',
        version: '1.38.0',
        conteos: CONTEOS,
        origen: 'manual',
        trabajo: 'm-3',
    })
    assert.equal(manual.origen, 'manual')
    assert.equal(manual.trabajo, 'm-3')
    assert.equal(manual.verificado, true)
    const defecto = construirMeta({ base: 'argosisp', version: '1.38.0', conteos: CONTEOS, origen: 'otro' })
    assert.equal(defecto.origen, 'programado')
    assert.equal(defecto.trabajo, null)
})
