// Q10 (directorio de clientes, contrato Iris §16.9): la marca por máquina con el servidor_uid.
// instalar.sh prepara la carpeta y `argosisp levantar` la escribe; `actualizar` la crea si falta (mismo
// servidor); `restaurar` pregunta si la base es una copia (--regenerar) o el mismo servidor movido
// (--adoptar) cuando la marca no coincide. psql y docker compose son sustitutos: la prueba nunca toca
// una base ni /etc. node --test infra/produccion/marca_instalacion.test.mjs (CI).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const leer = (archivo) => readFileSync(fileURLToPath(new URL(archivo, import.meta.url)), 'utf8')
const argosisp = leer('./argosisp')
const instalar = leer('./instalar.sh')
const compose = leer('./docker-compose.produccion.yml')

function funcion(nombre) {
    const m =
        new RegExp(`^${nombre}\\(\\) \\{\\n[\\s\\S]*?^\\}`, 'm').exec(argosisp) ??
        new RegExp(`^${nombre}\\(\\) \\{ .* \\}$`, 'm').exec(argosisp)
    assert.ok(m, `falta ${nombre} en argosisp`)
    return m[0]
}

const FUNCIONES = [
    'dir_marca',
    'archivo_marca',
    'leer_marca',
    'uid_base',
    'estado_marca',
    'servidor_uid_ace',
    'marcar_por_confirmar',
    'asegurar_marca_instalacion',
    'resolver_uid_restaurado',
]
const constante = /^MARCA_POR_CONFIRMAR=.*$/m.exec(argosisp)?.[0]

const UID = '019b5a3c-7e21-7c4d-9a8b-0123456789ab'
const OTRO = '019b5a3c-0000-7000-8000-ffffffffffff'
const NUEVO = '019b5a3c-1111-7111-8111-111111111111'

/**
 * Corre `orden` con las funciones de la marca y sustitutos: psql_principal responde con TABLA y
 * UID_BASE; dc_red anota la llamada y hace lo que haría `directorio:servidor_uid` en el contenedor
 * (escribir la marca en la carpeta montada en /marca-rw). Devuelve la marca, las llamadas y el registro.
 */
function correr(
    orden,
    { marca = null, uidBase = UID, tabla = 't', pgCaido = false, portal = false, falla = false } = {},
) {
    const dir = mkdtempSync(join(tmpdir(), 'marca-'))
    const carpeta = join(dir, 'etc-argosisp')
    try {
        if (marca !== null) {
            spawnSync('mkdir', ['-p', carpeta])
            writeFileSync(join(carpeta, 'instalacion'), marca)
        }
        const script = [
            'set -Eeuo pipefail',
            `es_nodo_portal() { ${portal ? 'return 0' : 'return 1'}; }`,
            'log() { printf "%s\\n" "$*" >> "$DIR/registro"; }',
            'morir() { log "ERROR: $*"; exit 1; }',
            'leer_env() { [ "$1" = ARGOSISP_MARCA_DIR ] && printf "%s" "$CARPETA"; return 0; }',
            'version_instalada() { echo 9.9.9; }',
            'psql_principal() {',
            '    [ "$PG_CAIDO" = 1 ] && return 1',
            '    case "$*" in *to_regclass*) echo "$TABLA" ;; *) echo "$UID_BASE" ;; esac',
            '}',
            'dc_red() {',
            '    echo "$*" >> "$DIR/llamadas"',
            '    [ "$FALLA" = 1 ] && return 1',
            '    case "$*" in',
            '        *--adoptar*) echo "$UID_BASE" > "$CARPETA/instalacion" ;;',
            '        *--regenerar*) echo "$NUEVO" > "$CARPETA/instalacion" ;;',
            '    esac',
            '}',
            constante,
            ...FUNCIONES.map(funcion),
            orden,
        ].join('\n')
        const r = spawnSync('bash', ['-c', script], {
            env: {
                PATH: process.env.PATH,
                DIR: dir,
                CARPETA: carpeta,
                UID_BASE: uidBase,
                TABLA: tabla,
                NUEVO,
                PG_CAIDO: pgCaido ? '1' : '0',
                FALLA: falla ? '1' : '0',
            },
        })
        const archivo = (n) => (existsSync(join(dir, n)) ? readFileSync(join(dir, n), 'utf8') : '')
        const marcaFinal = existsSync(join(carpeta, 'instalacion'))
            ? readFileSync(join(carpeta, 'instalacion'), 'utf8')
            : null
        return {
            codigo: r.status,
            salida: r.stdout.toString(),
            error: r.stderr.toString(),
            marca: marcaFinal,
            llamadas: archivo('llamadas'),
            registro: archivo('registro'),
            carpeta,
        }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

test('estado_marca: mismo criterio que estadoUidInstalacion (sin marca, confirmado, por confirmar)', () => {
    assert.equal(correr('estado_marca').salida.trim(), 'sin_marca')
    assert.equal(correr('estado_marca', { marca: `${UID.toUpperCase()}\n` }).salida.trim(), 'confirmado')
    assert.equal(correr('estado_marca', { marca: `${OTRO}\n` }).salida.trim(), 'por_confirmar')
    assert.equal(correr('estado_marca', { marca: '\n' }).salida.trim(), 'sin_marca')
    // versión anterior al directorio: no hay core.instalacion
    assert.equal(correr('estado_marca', { tabla: 'f' }).salida.trim(), 'sin_tabla')
    assert.notEqual(correr('estado_marca', { pgCaido: true }).codigo, 0)
})

test('asegurar (levantar, actualizar, instalación): sin marca la crea con --adoptar, 0644, en un contenedor de un uso', () => {
    const r = correr('asegurar_marca_instalacion')
    assert.equal(r.codigo, 0, r.error)
    assert.equal(r.marca, `${UID}\n`)
    assert.match(
        r.llamadas,
        /^9\.9\.9 run --rm -T --no-deps --user 0:0 -v \S+etc-argosisp:\/marca-rw -e ARGOSISP_MARCA_INSTALACION=\/marca-rw\/instalacion api node ace\.js directorio:servidor_uid --adoptar$/m,
    )
})

test('asegurar: nunca decide sobre una marca distinta (solo avisa) ni toca una que coincide', () => {
    const distinta = correr('asegurar_marca_instalacion', { marca: `${OTRO}\n` })
    assert.equal(distinta.codigo, 0)
    assert.equal(distinta.llamadas, '')
    assert.equal(distinta.marca, `${OTRO}\n`)
    assert.match(distinta.registro, /503 uid_por_confirmar.*servidor-uid --regenerar.*--adoptar/)
    const igual = correr('asegurar_marca_instalacion', { marca: `${UID}\n` })
    assert.equal(igual.llamadas, '')
    assert.equal(igual.registro, '')
})

test('asegurar: no rompe nada (versión sin directorio, base caída, comando que falla, nodo portal)', () => {
    for (const [nombre, op] of [
        ['sin tabla', { tabla: 'f' }],
        ['base caída', { pgCaido: true }],
        ['nodo portal', { portal: true }],
    ]) {
        const r = correr('asegurar_marca_instalacion; echo sigue', op)
        assert.equal(r.codigo, 0, nombre)
        assert.equal(r.salida.trim(), 'sigue', nombre)
        assert.equal(r.llamadas, '', nombre)
        assert.equal(r.marca, null, nombre)
    }
    const falla = correr('asegurar_marca_instalacion; echo sigue', { falla: true })
    assert.equal(falla.salida.trim(), 'sigue')
    assert.match(falla.registro, /argosisp servidor-uid --adoptar/)
})

test('restaurar: --copia regenera y --mismo-servidor adopta cuando la marca no coincide', () => {
    const copia = correr('resolver_uid_restaurado copia no', { marca: `${OTRO}\n` })
    assert.equal(copia.codigo, 0, copia.error)
    assert.match(copia.llamadas, /directorio:servidor_uid --regenerar$/m)
    assert.equal(copia.marca, `${NUEVO}\n`)
    const mismo = correr('resolver_uid_restaurado mismo no', { marca: `${OTRO}\n` })
    assert.match(mismo.llamadas, /directorio:servidor_uid --adoptar$/m)
    assert.equal(mismo.marca, `${UID}\n`)
    // sin marca también pregunta (puede ser una copia en una máquina nueva)
    const sinMarca = correr('resolver_uid_restaurado copia no')
    assert.match(sinMarca.llamadas, /--regenerar$/m)
})

test('restaurar: con la marca que coincide no hace nada aunque se pase --copia', () => {
    const r = correr('resolver_uid_restaurado copia no', { marca: `${UID}\n` })
    assert.equal(r.llamadas, '')
    assert.equal(r.marca, `${UID}\n`)
    assert.match(r.registro, /ya coincide/)
})

test('restaurar sin respuesta (--si o sin terminal): queda por confirmar y nunca se adopta solo después', () => {
    const distinta = correr('resolver_uid_restaurado "" no', { marca: `${OTRO}\n` })
    assert.equal(distinta.codigo, 0)
    assert.equal(distinta.llamadas, '')
    assert.equal(distinta.marca, `${OTRO}\n`)
    assert.match(distinta.registro, /por confirmar/)
    // sin marca: escribe «por-confirmar» (la API responde 503) para que levantar no la adopte a ciegas
    const sinMarca = correr('resolver_uid_restaurado "" no; asegurar_marca_instalacion; estado_marca')
    assert.equal(sinMarca.marca, 'por-confirmar\n')
    assert.equal(sinMarca.llamadas, '')
    assert.equal(sinMarca.salida.trim(), 'por_confirmar')
    // si el comando falla, la marca tampoco queda sin decidir
    const falla = correr('resolver_uid_restaurado mismo no', { falla: true })
    assert.equal(falla.codigo, 0)
    assert.equal(falla.marca, 'por-confirmar\n')
})

test('restaurar: --copia y --mismo-servidor se excluyen, y la decisión va después del libro y antes de abrir', () => {
    const cuerpo = funcion('cmd_restaurar')
    assert.match(cuerpo, /--copia \| --mismo-servidor\)/)
    assert.match(cuerpo, /elige solo una: --copia o --mismo-servidor/)
    const libro = cuerpo.indexOf('log "el libro cuadra"')
    const uid = cuerpo.indexOf('resolver_uid_restaurado "$uid_decision" "$interactivo"')
    const abrir = cuerpo.indexOf('levantar_version "$instalada"')
    assert.ok(libro > 0 && uid > libro && abrir > uid, 'orden: libro → servidor_uid → abrir')
    assert.match(cuerpo, /if hay_terminal && ! \$si; then interactivo=si; fi/)
})

test('levantar y actualizar aseguran la marca después de quedar sanos', () => {
    assert.match(
        funcion('cmd_levantar'),
        /levantar_version "\$\(version_instalada\)" \|\| morir[^\n]*\n\s+asegurar_marca_instalacion\n/,
    )
    assert.match(funcion('cmd_actualizar'), /limpiar_versiones\n\s+asegurar_marca_instalacion\n/)
})

test('servidor-uid: subcomando con --regenerar o --adoptar (uno solo) y desinstalar --borrar-datos quita la marca', () => {
    assert.match(argosisp, /\n\s+servidor-uid\) cmd_servidor_uid "\$@" ;;/)
    const cuerpo = funcion('cmd_servidor_uid')
    assert.match(cuerpo, /--regenerar \| --adoptar\)/)
    assert.match(cuerpo, /elige solo una: --regenerar o --adoptar/)
    assert.match(cuerpo, /servidor_uid_ace "\$modo"/)
    assert.match(funcion('cmd_desinstalar'), /rm -f "\$\(archivo_marca\)"/)
})

test('instalar.sh: carpeta de root 0755, descarta una marca anterior antes de levantar y lo deja en el .env', () => {
    assert.match(instalar, /\nMARCA_DIR="\$\{ARGOSISP_MARCA_DIR:-\/etc\/argosisp\}"\n/)
    assert.match(instalar, /\nARGOSISP_MARCA_DIR=\$MARCA_DIR\n/)
    const prep = instalar.indexOf('install -d -m 0755 -o root -g root "$MARCA_DIR"')
    const borrar = instalar.indexOf('rm -f "$MARCA_DIR/instalacion"')
    const levantar = instalar.indexOf('"$DIR/actual/argosisp" levantar < /dev/null')
    assert.ok(prep > 0 && borrar > prep && levantar > borrar, 'orden: carpeta → marca vieja fuera → levantar')
    assert.match(instalar.slice(levantar), /\[ -s "\$MARCA_DIR\/instalacion" \] \|\|\n\s+aviso/)
})

test('compose: la marca llega de solo lectura a api y api-portal, con la variable que lee la API', () => {
    assert.match(compose, /\n {2}ARGOSISP_MARCA_INSTALACION: \/etc\/argosisp\/instalacion\n/)
    const montajes =
        compose.match(/^\s+- \$\{ARGOSISP_MARCA_DIR:-\/etc\/argosisp\}:\/etc\/argosisp:ro$/gm) ?? []
    assert.equal(montajes.length, 2)
    for (const svc of ['api', 'api-portal']) {
        const bloque =
            new RegExp(`\\n {2}${svc}:\\n[\\s\\S]*?(?=\\n {2}[a-z-]+:\\n)`).exec(compose)?.[0] ?? ''
        assert.match(bloque, /:\/etc\/argosisp:ro/, svc)
    }
})
