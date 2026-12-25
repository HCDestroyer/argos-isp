// INF-7 de la auditoría de seguridad 2026-12: el respaldo remoto exige cifrado. `argosisp clave-respaldos`
// genera o carga la clave age (solo la pública queda en el .env), `levantar`, `actualizar` y `estado`
// avisan si hay remoto sin clave, e `instalar.sh` acepta --clave-respaldos y ofrece generarla.
// node --test infra/produccion/clave_respaldos.test.mjs (CI).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const argosisp = readFileSync(fileURLToPath(new URL('./argosisp', import.meta.url)), 'utf8')
const instalar = readFileSync(fileURLToPath(new URL('./instalar.sh', import.meta.url)), 'utf8')

// Clave pública de ejemplo con el formato de age-keygen (age1 + 58 bech32)
const PUBLICA = 'age12q7e4mewuhfkgzn4p9wfp8u4778ywtnzkw92vxgz3tnlerz9l35sxk8ezk'
const OTRA = 'age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p'
const PRIVADA = 'AGE-SECRET-KEY-10ZLCCPVYH8Z7Q6UR37ZUDTFJ7PV2A7U86QQZTHQ2Q90VDKJ9WQYQZRADLD'

function funcion(nombre, fuente = argosisp) {
    const m = new RegExp(`^${nombre}\\(\\) \\{[^\\n]*\\n[\\s\\S]*?^\\}`, 'm').exec(fuente)
    assert.ok(m, `falta ${nombre}`)
    return m[0]
}

/** Corre funciones reales de argosisp sobre un .env temporal; dc, bloquear y compañía simulados. */
function correr(env, ...comando) {
    const dir = mkdtempSync(join(tmpdir(), 'argos-clave-'))
    writeFileSync(join(dir, '.env'), env, { mode: 0o600 })
    const script = [
        `ARGOSISP_DIR='${dir}'`,
        'ENV_FILE="$ARGOSISP_DIR/.env"',
        'es_nodo_portal() { return 1; }',
        'requiere_instalacion() { :; }',
        'requiere_principal() { :; }',
        'bloquear() { :; }',
        'log() { printf "log: %s\\n" "$*"; }',
        'morir() { printf "morir: %s\\n" "$*"; exit 1; }',
        'dc() { printf "dc: %s\\n" "$*"; }',
        'dir_config_respaldos() { printf "/opt/argosisp/respaldos-config"; }',
        ...[
            'leer_env',
            'fijar_env',
            'es_clave_age_publica',
            'aviso_respaldo_remoto',
            'agregar_clave_age',
            'aplicar_clave_respaldos',
            'mostrar_clave_privada',
            'cmd_clave_respaldos',
        ].map((f) => funcion(f)),
        '"$@"',
    ].join('\n')
    const r = spawnSync('bash', ['-c', script, 'prueba', ...comando], { encoding: 'utf8' })
    const archivo = join(dir, '.env')
    return { ...r, env: readFileSync(archivo, 'utf8'), modo: statSync(archivo).mode & 0o777 }
}

test('es_clave_age_publica: acepta age1 + 58 bech32; rechaza la privada y lo malformado', () => {
    for (const ok of [PUBLICA, OTRA]) assert.equal(correr('', 'es_clave_age_publica', ok).status, 0, ok)
    for (const malo of [PRIVADA, '', 'age1', PUBLICA.toUpperCase(), `${PUBLICA}x`, PUBLICA.replace('q', 'b')]) {
        assert.notEqual(correr('', 'es_clave_age_publica', malo).status, 0, malo)
    }
})

test('una clave nueva de age-keygen pasa la validación (si age-keygen está instalado)', (t) => {
    const r = spawnSync('age-keygen', [], { encoding: 'utf8' })
    if (r.error) return t.skip('sin age-keygen')
    const publica = /^# public key: (\S+)$/m.exec(r.stdout)[1]
    assert.equal(correr('', 'es_clave_age_publica', publica).status, 0)
})

test('aviso: solo con destino remoto y sin clave', () => {
    const aviso = (env) => correr(env, 'aviso_respaldo_remoto').stdout
    assert.match(aviso('BACKUP_RCLONE_DESTINO=s3:resp\nBACKUP_AGE_RECIPIENTS=\n'), /no hay clave de cifrado.*clave-respaldos generar/)
    assert.equal(aviso(`BACKUP_RCLONE_DESTINO=s3:resp\nBACKUP_AGE_RECIPIENTS=${PUBLICA}\n`), '')
    assert.equal(aviso('BACKUP_RCLONE_DESTINO=\nBACKUP_AGE_RECIPIENTS=\n'), '')
})

test('cargar: agrega la pública sin repetir ni quitar las que había, el .env sigue en 600 y recrea backup', () => {
    const r = correr(`OTRA=1\nBACKUP_AGE_RECIPIENTS=${OTRA}\n`, 'cmd_clave_respaldos', 'cargar', PUBLICA)
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.env, new RegExp(`^BACKUP_AGE_RECIPIENTS=${OTRA} ${PUBLICA}$`, 'm'))
    assert.match(r.env, /^OTRA=1$/m)
    assert.match(r.stderr, /dc: up -d --no-deps --force-recreate backup/)
    assert.equal(r.modo, 0o600)

    const otra = correr(`BACKUP_AGE_RECIPIENTS=${PUBLICA}\n`, 'cmd_clave_respaldos', 'cargar', PUBLICA)
    assert.equal(otra.status, 0)
    assert.match(otra.stdout, /ya estaba/)
    assert.doesNotMatch(otra.stderr, /dc:/)
    assert.match(otra.env, new RegExp(`^BACKUP_AGE_RECIPIENTS=${PUBLICA}$`, 'm'))
})

test('cargar: una clave privada o mal escrita no toca el .env', () => {
    for (const malo of [PRIVADA, 'age1corta', '']) {
        const r = correr('BACKUP_AGE_RECIPIENTS=\n', 'cmd_clave_respaldos', 'cargar', malo)
        assert.equal(r.status, 1)
        assert.match(r.stdout, /clave PÚBLICA/)
        assert.equal(r.env, 'BACKUP_AGE_RECIPIENTS=\n')
    }
})

test('estado: dice si los respaldos van cifrados y si la copia remota está detenida', () => {
    const sin = correr('BACKUP_RCLONE_DESTINO=s3:resp\n', 'cmd_clave_respaldos', 'estado').stdout
    assert.match(sin, /SIN cifrar/)
    assert.match(sin, /detenida/)
    const con = correr(`BACKUP_RCLONE_DESTINO=s3:resp\nBACKUP_AGE_RECIPIENTS=${PUBLICA}\n`, 'cmd_clave_respaldos', 'estado').stdout
    assert.match(con, /cifrados con age para 1 clave/)
    assert.doesNotMatch(con, /detenida/)
})

test('generar: muestra la privada solo en la terminal, pide confirmación antes de tocar el .env y no la guarda', () => {
    const cuerpo = funcion('cmd_clave_respaldos')
    const generar = cuerpo.slice(cuerpo.indexOf('generar)'), cuerpo.indexOf('cargar)'))
    assert.match(generar, /hay_terminal \|\| morir/)
    assert.match(generar, /mostrar_clave_privada "\$privada" "\$publica" > \/dev\/tty/)
    const confirma = generar.indexOf('confirmar "Escribe GUARDADA')
    assert.ok(confirma > 0 && confirma < generar.indexOf('agregar_clave_age'), 'confirma antes de agregar')
    assert.doesNotMatch(generar, /fijar_env|>> |> "\$/, 'la privada no se escribe en ningún archivo')
    assert.doesNotMatch(funcion('generar_par_age'), /-o /, 'age-keygen sin archivo de salida')
    const texto = correr('', 'mostrar_clave_privada', PRIVADA, PUBLICA).stdout
    assert.match(texto, new RegExp(PRIVADA))
    assert.match(texto, /FUERA de este servidor/)
    assert.match(texto, /UNA sola vez/)
})

test('levantar, actualizar y estado avisan del remoto sin clave; el comando está en el despachador', () => {
    for (const cmd of ['cmd_levantar', 'cmd_actualizar', 'cmd_estado']) {
        assert.match(funcion(cmd), /aviso_respaldo_remoto/, cmd)
    }
    assert.match(funcion('principal'), /clave-respaldos\) cmd_clave_respaldos "\$@" ;;/)
})

test('instalar.sh: --clave-respaldos valida la pública, la escribe en el .env y sin ella ofrece generarla', () => {
    assert.match(instalar, /--clave-respaldos\) CLAVES_AGE=/)
    assert.match(instalar, /\nBACKUP_AGE_RECIPIENTS=\$CLAVES_AGE\n/)
    assert.match(instalar, /clave-respaldos generar < \/dev\/null/)
    // la validación de instalar.sh es la misma que la de argosisp
    const bucle = /for clave_age in \$CLAVES_AGE; do\n[\s\S]*?\ndone/.exec(instalar)[0]
    const validar = (claves) =>
        spawnSync('bash', ['-c', `morir() { echo "$*"; exit 1; }\nCLAVES_AGE="$1"\n${bucle}`, 'x', claves], {
            encoding: 'utf8',
        })
    assert.equal(validar(`${PUBLICA} ${OTRA}`).status, 0)
    assert.equal(validar(PRIVADA).status, 1)
    assert.equal(validar(`${PUBLICA} age1mala`).status, 1)
    execFileSync('bash', ['-n', fileURLToPath(new URL('./instalar.sh', import.meta.url))])
})
