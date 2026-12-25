// Pruebas del agente de respaldos (agente.mjs) y de lo que respaldar.sh hace para él (origen manual,
// bloqueo, estado del trabajo, retención y copia remota). pg_dump, pg_restore, psql, age y rclone son
// sustitutos en un PATH temporal: no hace falta Postgres.
//
//   node --test infra/backups/agente.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    utimesSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crearServidor, configuracion, horaDiaria, listarRespaldos, recuperarTrabajos } from './agente.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RESPALDAR = join(AQUI, 'respaldar.sh')
const TOKEN = 'x'.repeat(40)

function sustitutos() {
    const bin = mkdtempSync(join(tmpdir(), 'argos-bin-'))
    const escribir = (nombre, texto) => {
        writeFileSync(join(bin, nombre), `#!/bin/sh\n${texto}\n`)
        chmodSync(join(bin, nombre), 0o755)
    }
    // pg_dump --file=X → escribe un dump de juguete (PG_DUMP_LENTO segundos de espera opcional)
    escribir(
        'pg_dump',
        'for a in "$@"; do case "$a" in --file=*) f="${a#--file=}";; esac; done\nsleep "${PG_DUMP_LENTO:-0}"\n[ -z "${PG_DUMP_FALLA:-}" ] || exit 1\nprintf "dump de prueba" > "$f"',
    )
    escribir(
        'pg_restore',
        'case "$*" in *--list*) exit 0;; esac\nprintf "COPY core.clientes (id) FROM stdin;\\n1\\n2\\n\\\\.\\n"',
    )
    escribir('psql', 'echo 1797000000000_ultima')
    // age -r R -o SALIDA ENTRADA → copia con encabezado
    escribir(
        'age',
        'while [ $# -gt 2 ]; do case "$1" in -o) o="$2"; shift;; esac; shift; done\n{ echo age-encryption.org/v1; cat "$1"; } > "$o"',
    )
    // rclone copy ARCHIVO DESTINO (RCLONE_FALLA=1 la hace fallar); delete no hace nada
    escribir('rclone', 'echo "$*" >> "$RCLONE_REGISTRO"\n[ -z "${RCLONE_FALLA:-}" ] || exit 1')
    return bin
}

function respaldar(dir, bin, env = {}) {
    return spawnSync(RESPALDAR, [], {
        env: {
            PATH: `${bin}:${process.env.PATH}`,
            BACKUP_DIR: dir,
            BACKUP_BASE: 'argosisp',
            BACKUP_AGE_RECIPIENTS: 'age1prueba',
            RCLONE_REGISTRO: join(dir, '..', 'rclone.log'),
            ...env,
        },
        encoding: 'utf8',
    })
}

function carpeta() {
    const raiz = mkdtempSync(join(tmpdir(), 'argos-resp-'))
    const dir = join(raiz, 'respaldos')
    mkdirSync(dir)
    return dir
}

test('respaldar.sh manual: nombre -manual, .meta con origen y trabajo, estado listo y resultado', () => {
    const dir = carpeta()
    const bin = sustitutos()
    const resultado = join(dir, '..', 'resultado')
    const r = respaldar(dir, bin, {
        BACKUP_ORIGEN: 'manual',
        BACKUP_TRABAJO: 'm-7',
        BACKUP_RESULTADO: resultado,
    })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const clave = readFileSync(resultado, 'utf8').trim()
    assert.match(clave, /^argosisp-\d{8}T\d{6}Z-manual$/)
    assert.ok(existsSync(join(dir, `${clave}.dump.age`)))
    assert.ok(existsSync(join(dir, `${clave}.dump.age.sha256`)))
    const meta = JSON.parse(readFileSync(join(dir, `${clave}.dump.meta`), 'utf8'))
    assert.equal(meta.origen, 'manual')
    assert.equal(meta.trabajo, 'm-7')
    assert.equal(meta.verificado, true)
    const trabajo = JSON.parse(readFileSync(join(dir, '.trabajos', 'm-7.json'), 'utf8'))
    assert.equal(trabajo.estado, 'listo')
    assert.equal(trabajo.clave, clave)
    assert.equal(trabajo.origen, 'manual')
})

test('respaldar.sh fallido: estado fallido con la fase y sin archivos a medias', () => {
    const dir = carpeta()
    const bin = sustitutos()
    const r = respaldar(dir, bin, { BACKUP_TRABAJO: 'p-1', PG_DUMP_FALLA: '1' })
    assert.notEqual(r.status, 0)
    const trabajo = JSON.parse(readFileSync(join(dir, '.trabajos', 'p-1.json'), 'utf8'))
    assert.equal(trabajo.estado, 'fallido')
    assert.match(trabajo.causa, /pg_dump/)
    assert.equal(trabajo.origen, 'programado')
    assert.deepEqual(
        readdirSync(dir).filter((n) => !n.startsWith('.')),
        [],
    )
})

test('respaldar.sh: con otro respaldo en curso, no_esperar sale con 75', async () => {
    const dir = carpeta()
    const bin = sustitutos()
    // un respaldo lento en segundo plano tiene el bloqueo
    const { spawn } = await import('node:child_process')
    const lento = spawn(RESPALDAR, [], {
        env: {
            PATH: `${bin}:${process.env.PATH}`,
            BACKUP_DIR: dir,
            PG_DUMP_LENTO: '2',
            RCLONE_REGISTRO: '/dev/null',
        },
        stdio: 'ignore',
    })
    await new Promise((r) => setTimeout(r, 400))
    const r = respaldar(dir, bin, {
        BACKUP_BLOQUEO: 'no_esperar',
        BACKUP_ORIGEN: 'manual',
        BACKUP_TRABAJO: 'm-2',
    })
    assert.equal(r.status, 75, r.stdout + r.stderr)
    const trabajo = JSON.parse(readFileSync(join(dir, '.trabajos', 'm-2.json'), 'utf8'))
    assert.equal(trabajo.estado, 'fallido')
    assert.match(trabajo.causa, /en curso/)
    await new Promise((r) => lento.on('exit', r))
})

test('retención: borra automáticos viejos salvo los 3 más nuevos y nunca los manuales', () => {
    const dir = carpeta()
    const bin = sustitutos()
    const viejo = (nombre) => {
        writeFileSync(join(dir, nombre), 'x')
        const t = new Date(Date.now() - 40 * 86_400_000)
        utimesSync(join(dir, nombre), t, t)
    }
    for (const marca of ['20250101T000000Z', '20250102T000000Z', '20250103T000000Z', '20250104T000000Z']) {
        viejo(`argosisp-${marca}.dump.age`)
        viejo(`argosisp-${marca}.dump.age.sha256`)
    }
    viejo('argosisp-20250101T000000Z-manual.dump.age')
    const r = respaldar(dir, bin, { BACKUP_RETENCION_DIAS: '14' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const quedan = readdirSync(dir)
    // el nuevo + 2 viejos más nuevos = 3 automáticos conservados; el más viejo se fue
    assert.ok(!quedan.includes('argosisp-20250101T000000Z.dump.age'))
    assert.ok(!quedan.includes('argosisp-20250102T000000Z.dump.age'))
    assert.ok(quedan.includes('argosisp-20250103T000000Z.dump.age'))
    assert.ok(quedan.includes('argosisp-20250104T000000Z.dump.age.sha256'))
    assert.ok(quedan.includes('argosisp-20250101T000000Z-manual.dump.age'))
})

test('copia remota: si falla queda solo local con aviso y la siguiente corrida la reintenta', async () => {
    const dir = carpeta()
    const bin = sustitutos()
    const remoto = { BACKUP_RCLONE_DESTINO: 'prueba:respaldos' }
    const r1 = respaldar(dir, bin, { ...remoto, RCLONE_FALLA: '1', BACKUP_TRABAJO: 'p-a' })
    assert.equal(r1.status, 0, r1.stdout + r1.stderr)
    const t1 = JSON.parse(readFileSync(join(dir, '.trabajos', 'p-a.json'), 'utf8'))
    assert.equal(t1.estado, 'listo')
    assert.match(t1.aviso, /solo local/)
    const cfg = configuracion({ BACKUP_DIR: dir, ...remoto })
    let lista = await listarRespaldos(cfg)
    assert.equal(lista[0].ubicacion, 'solo_local')

    await new Promise((r) => setTimeout(r, 1100)) // otra marca de tiempo
    const r2 = respaldar(dir, bin, remoto)
    assert.equal(r2.status, 0, r2.stdout + r2.stderr)
    assert.match(r2.stdout, /copia remota reintentada/)
    lista = await listarRespaldos(cfg)
    assert.equal(lista.length, 2)
    assert.ok(lista.every((x) => x.ubicacion === 'local_y_remoto'))
})

test('INF-7: con destino remoto y sin clave age no se sube nada; queda solo local con aviso y motivo', async () => {
    const dir = carpeta()
    const bin = sustitutos()
    const log = join(dir, '..', 'rclone.log')
    const remoto = { BACKUP_RCLONE_DESTINO: 'prueba:respaldos', BACKUP_AGE_RECIPIENTS: '' }
    const r = respaldar(dir, bin, { ...remoto, BACKUP_TRABAJO: 'p-claro' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.stdout, /NO se copia a prueba:respaldos/)
    assert.ok(!existsSync(log), 'rclone no debe correr (ni copia ni retención remota)')
    // el respaldo local sigue completo
    assert.ok(readdirSync(dir).some((n) => /^argosisp-\d{8}T\d{6}Z\.dump$/.test(n)))
    const t = JSON.parse(readFileSync(join(dir, '.trabajos', 'p-claro.json'), 'utf8'))
    assert.equal(t.estado, 'listo')
    assert.match(t.aviso, /Sin clave de cifrado/)
    const cfg = configuracion({ BACKUP_DIR: dir, ...remoto })
    const [uno] = await listarRespaldos(cfg)
    assert.equal(uno.ubicacion, 'solo_local')
    assert.equal(uno.ubicacion_motivo, 'sin_cifrar')

    // Ya con clave: el viejo sin cifrar nunca sale; el nuevo (cifrado) sí, y sin archivos en claro
    await new Promise((res) => setTimeout(res, 1100))
    const r2 = respaldar(dir, bin, { BACKUP_RCLONE_DESTINO: 'prueba:respaldos' })
    assert.equal(r2.status, 0, r2.stdout + r2.stderr)
    assert.match(r2.stdout, /1 respaldo\(s\) anteriores sin cifrar/)
    const copias = readFileSync(log, 'utf8')
        .split('\n')
        .filter((l) => l.startsWith('copy '))
    assert.ok(copias.length > 0)
    for (const l of copias) {
        const archivo = l.split(' ')[1]
        assert.ok(!/\.dump$|\.dump\.sha256$|\.tar\.gz$/.test(archivo), `subió en claro: ${archivo}`)
        assert.ok(!archivo.includes(uno.clave), `subió el respaldo viejo sin cifrar: ${archivo}`)
    }
    const lista = await listarRespaldos(configuracion({ BACKUP_DIR: dir, BACKUP_RCLONE_DESTINO: 'prueba:respaldos' }))
    assert.deepEqual(
        lista.map((x) => [x.ubicacion, x.ubicacion_motivo]),
        [
            ['local_y_remoto', null],
            ['solo_local', 'sin_cifrar'],
        ],
    )
})

test('INF-7: copia remota fallida de un respaldo cifrado queda con motivo copia_pendiente', async () => {
    const dir = carpeta()
    const bin = sustitutos()
    const remoto = { BACKUP_RCLONE_DESTINO: 'prueba:respaldos' }
    const r = respaldar(dir, bin, { ...remoto, RCLONE_FALLA: '1' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const [uno] = await listarRespaldos(configuracion({ BACKUP_DIR: dir, ...remoto }))
    assert.equal(uno.ubicacion_motivo, 'copia_pendiente')
    const [local] = await listarRespaldos(configuracion({ BACKUP_DIR: dir }))
    assert.deepEqual([local.ubicacion, local.ubicacion_motivo], ['local', null])
})

test('INF-7: la salud del agente avisa remoto sin cifrar', async () => {
    await conAgente({ cifrado: false, remoto: 'prueba:respaldos' }, async ({ pedir }) => {
        const salud = await (await pedir('/salud')).json()
        assert.equal(salud.remoto_sin_cifrar, true)
    })
    await conAgente({ remoto: 'prueba:respaldos' }, async ({ pedir }) => {
        assert.equal((await (await pedir('/salud')).json()).remoto_sin_cifrar, false)
    })
})

async function conAgente(cfgExtra, fn) {
    const dir = carpeta()
    const bin = sustitutos()
    const cfg = {
        ...configuracion({ BACKUP_DIR: dir, BACKUP_AGENTE_TOKEN: TOKEN, BACKUP_AGE_RECIPIENTS: 'age1x' }),
        ...cfgExtra,
    }
    const previoPath = process.env.PATH
    process.env.PATH = `${bin}:${previoPath}`
    process.env.RCLONE_REGISTRO = join(dir, '..', 'rclone.log')
    // el agente pasa su entorno a respaldar.sh (en el contenedor, las variables del servicio)
    process.env.BACKUP_AGE_RECIPIENTS = 'age1x'
    const servidor = crearServidor(cfg)
    await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${servidor.address().port}`
    const pedir = (ruta, opciones = {}) =>
        fetch(url + ruta, {
            ...opciones,
            headers: { authorization: `Bearer ${TOKEN}`, ...(opciones.headers ?? {}) },
        })
    try {
        await fn({ dir, cfg, pedir, url })
    } finally {
        process.env.PATH = previoPath
        await new Promise((r) => servidor.close(r))
    }
}

async function esperarTrabajo(pedir, id) {
    for (let i = 0; i < 100; i++) {
        const { data } = await (await pedir('/trabajos')).json()
        const t = data.find((x) => x.id === id)
        if (t && t.estado !== 'en_curso') return t
        await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error(`el trabajo ${id} no terminó`)
}

test('agente: sin token 401, /vivo sin token, salud con cifrado', async () => {
    await conAgente({}, async ({ pedir, url }) => {
        assert.equal((await fetch(`${url}/respaldos`)).status, 401)
        assert.equal(
            (await fetch(`${url}/respaldos`, { headers: { authorization: 'Bearer otro' } })).status,
            401,
        )
        assert.equal((await fetch(`${url}/vivo`)).status, 200)
        const salud = await (await pedir('/salud')).json()
        assert.equal(salud.cifrado, true)
        assert.equal(salud.en_curso, null)
        assert.equal(salud.hora_diaria_utc, '03:13')
    })
})

test('agente: hora del diario igual que programar.sh (BACKUP_HORA, 03:13 por defecto)', () => {
    assert.equal(horaDiaria(undefined), '03:13')
    assert.equal(horaDiaria(''), '03:13')
    assert.equal(horaDiaria('05:40'), '05:40')
    assert.equal(horaDiaria('25:00'), null)
    assert.equal(horaDiaria('3:13'), null)
    assert.equal(configuracion({ BACKUP_HORA: '23:59' }).hora, '23:59')
})

test('agente: respaldo manual de punta a punta, idempotente, descarga por rango y borrado', async () => {
    await conAgente({}, async ({ dir, pedir }) => {
        const r = await pedir('/trabajos', { method: 'POST', body: JSON.stringify({ id: 'm-1' }) })
        assert.equal(r.status, 202)
        const t = await esperarTrabajo(pedir, 'm-1')
        assert.equal(t.estado, 'listo', JSON.stringify(t))
        // el mismo id otra vez: devuelve el trabajo, no respalda de nuevo
        const otra = await pedir('/trabajos', { method: 'POST', body: JSON.stringify({ id: 'm-1' }) })
        assert.equal(otra.status, 200)
        assert.equal((await otra.json()).trabajo.clave, t.clave)

        const { data } = await (await pedir('/respaldos')).json()
        assert.equal(data.length, 1)
        const resp = data[0]
        assert.equal(resp.clave, t.clave)
        assert.equal(resp.origen, 'manual')
        assert.equal(resp.cifrado, true)
        assert.equal(resp.verificado, true)
        assert.equal(resp.ubicacion, 'local')
        assert.match(resp.sha256, /^[0-9a-f]{64}$/)

        const completo = await pedir(`/respaldos/${resp.clave}/archivo`)
        assert.equal(completo.status, 200)
        assert.equal(completo.headers.get('x-sha256'), resp.sha256)
        const cuerpo = Buffer.from(await completo.arrayBuffer())
        assert.equal(cuerpo.length, resp.tamano_bytes)
        const parcial = await pedir(`/respaldos/${resp.clave}/archivo`, { headers: { range: 'bytes=4-' } })
        assert.equal(parcial.status, 206)
        assert.equal(parcial.headers.get('content-range'), `bytes 4-${cuerpo.length - 1}/${cuerpo.length}`)
        assert.deepEqual(Buffer.from(await parcial.arrayBuffer()), cuerpo.subarray(4))
        assert.equal(
            (await pedir(`/respaldos/${resp.clave}/archivo`, { headers: { range: 'bytes=999-' } })).status,
            416,
        )

        const borrado = await pedir(`/respaldos/${resp.clave}`, { method: 'DELETE' })
        assert.equal(borrado.status, 200)
        const b = await borrado.json()
        assert.ok(b.borrados.includes(`${resp.clave}.dump.age`))
        assert.equal(b.remoto, 'sin_remoto')
        assert.equal(readdirSync(dir).filter((n) => n.startsWith(resp.clave)).length, 0)
        assert.equal((await pedir(`/respaldos/${resp.clave}`, { method: 'DELETE' })).status, 404)
    })
})

test('agente: automáticos no se borran, sin cifrar no se descarga, rutas extrañas 404', async () => {
    await conAgente({}, async ({ dir, pedir }) => {
        writeFileSync(join(dir, 'argosisp-20261201T031300Z.dump'), 'plano')
        writeFileSync(join(dir, 'argosisp-20261201T031300Z.dump.conteos'), '')
        const auto = await pedir('/respaldos/argosisp-20261201T031300Z', { method: 'DELETE' })
        assert.equal(auto.status, 409)
        assert.equal((await auto.json()).codigo, 'automatico')
        const sinCifrar = await pedir('/respaldos/argosisp-20261201T031300Z/archivo')
        assert.equal(sinCifrar.status, 409)
        assert.equal((await sinCifrar.json()).codigo, 'sin_cifrar')
        assert.equal((await pedir('/respaldos/..%2Fetc%2Fpasswd/archivo')).status, 404)
        assert.equal((await pedir('/respaldos/argosisp-20261201T031300Z/archivo?parte=otra')).status, 422)
        const malo = await pedir('/trabajos', { method: 'POST', body: JSON.stringify({ id: '../x' }) })
        assert.equal(malo.status, 422)
    })
})

test('agente: con un respaldo en curso responde 409 ocupado; al arrancar marca interrumpidos', async () => {
    await conAgente({}, async ({ dir, pedir }) => {
        process.env.PG_DUMP_LENTO = '2'
        try {
            assert.equal(
                (await pedir('/trabajos', { method: 'POST', body: JSON.stringify({ id: 'm-10' }) })).status,
                202,
            )
            const ocupado = await pedir('/trabajos', { method: 'POST', body: JSON.stringify({ id: 'm-11' }) })
            assert.equal(ocupado.status, 409)
            const cuerpo = await ocupado.json()
            assert.equal(cuerpo.codigo, 'ocupado')
            assert.equal(cuerpo.en_curso, 'm-10')
            assert.equal((await esperarTrabajo(pedir, 'm-10')).estado, 'listo')
        } finally {
            delete process.env.PG_DUMP_LENTO
        }
        // un trabajo que quedó en_curso sin nadie con el bloqueo (el contenedor se reinició)
        mkdirSync(join(dir, '.trabajos'), { recursive: true })
        writeFileSync(
            join(dir, '.trabajos', 'm-12.json'),
            JSON.stringify({
                id: 'm-12',
                origen: 'manual',
                estado: 'en_curso',
                inicio: new Date().toISOString(),
            }),
        )
        assert.equal(await recuperarTrabajos(configuracion({ BACKUP_DIR: dir })), 1)
        const t = JSON.parse(readFileSync(join(dir, '.trabajos', 'm-12.json'), 'utf8'))
        assert.equal(t.estado, 'fallido')
        assert.match(t.causa, /Interrumpido/)
    })
})
