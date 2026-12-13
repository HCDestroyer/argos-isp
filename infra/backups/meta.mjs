#!/usr/bin/env node
// Metadatos de un respaldo (R2): `<respaldo>.dump.meta`, un JSON junto al dump que dice de qué versión
// y de qué estado de la base es. NUNCA lleva la clave: solo su huella (sha256 con un prefijo fijo; la
// clave son 32 bytes al azar, no se adivina desde la huella).
//
//   meta.mjs escribir --base B --version V --migracion M --conteos ARCHIVO --salida OUT
//                     [--origen programado|manual] [--trabajo ID]
//       ARCHIVO = filas por tabla ("schema.tabla<TAB>filas", como conteos_dump.sh). La huella sale de
//       AAA_PPP_KEY (variable de entorno); sin ella queda null. `origen` (fase E): manual = pedido desde
//       el panel (no lo borra la retención); `trabajo`: id del trabajo del agente (agente.mjs) o null.
//       `verificado`: true siempre (el .meta se escribe después de que `pg_restore --list` leyó el dump).
//   meta.mjs comprobar --meta ARCHIVO --version INSTALADA [--sin-clave]
//       Antes de tocar la base. Sale con 0 (escribe `igual`, `anterior` o `sin-comparar` en stdout),
//       10 si el respaldo es de una versión MÁS NUEVA que la instalada (no se restaura hacia atrás) u
//       11 si su huella de clave no es la de AAA_PPP_KEY. Un respaldo sin .meta (anterior a R2) se
//       acepta con aviso: el llamador decide si el archivo existe.
//   meta.mjs mostrar --meta ARCHIVO
//       Resumen de una línea para listas (versión, fecha, última migración, filas).
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

export const FORMATO = 1
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/

export function huellaDeClave(clave) {
    if (!clave) return null
    return createHash('sha256').update(`argosisp-huella-aaa-ppp-key-v1:${clave}`).digest('hex').slice(0, 32)
}

/** Filas por schema a partir de "schema.tabla\tfilas" por línea. */
export function filasPorSchema(texto) {
    const porSchema = {}
    let total = 0
    for (const linea of texto.split('\n')) {
        if (!linea.trim()) continue
        const [tabla, n] = linea.split('\t')
        const schema = tabla.split('.')[0]
        const filas = Number(n)
        if (!Number.isFinite(filas)) continue
        porSchema[schema] = (porSchema[schema] ?? 0) + filas
        total += filas
    }
    return { porSchema, total }
}

export const ORIGENES = ['programado', 'manual']

export function construirMeta({
    base,
    version,
    migracion,
    conteos,
    clave,
    origen = 'programado',
    trabajo = null,
    ahora = new Date(),
}) {
    const { porSchema, total } = filasPorSchema(conteos)
    return {
        formato: FORMATO,
        base,
        fecha: ahora.toISOString(),
        origen: ORIGENES.includes(origen) ? origen : 'programado',
        trabajo: trabajo || null,
        verificado: true,
        version: version || 'desarrollo',
        ultima_migracion: migracion || null,
        filas_por_schema: porSchema,
        filas_total: total,
        huella_clave: huellaDeClave(clave),
    }
}

/** -1 si a < b, 0 si iguales, 1 si a > b, null si alguna no es una versión comparable ("desarrollo"). */
export function compararVersiones(a, b) {
    const ma = SEMVER.exec(a ?? '')
    const mb = SEMVER.exec(b ?? '')
    if (!ma || !mb) return null
    for (let i = 1; i <= 3; i++) {
        const d = Number(ma[i]) - Number(mb[i])
        if (d !== 0) return d < 0 ? -1 : 1
    }
    return 0
}

/**
 * Decide si un respaldo puede restaurarse con el código instalado.
 * @returns {{ codigo: number, estado: string, mensaje: string }}
 */
export function evaluarMeta(meta, { version, clave, exigirClave = true }) {
    if (meta.huella_clave && exigirClave) {
        if (!clave) {
            return {
                codigo: 11,
                estado: 'sin-clave',
                mensaje: 'AAA_PPP_KEY falta: el respaldo trae la huella de la clave que lo cifró',
            }
        }
        if (huellaDeClave(clave) !== meta.huella_clave) {
            return {
                codigo: 11,
                estado: 'clave-distinta',
                mensaje:
                    'la AAA_PPP_KEY de este servidor no es la que cifró el respaldo (la huella no coincide)',
            }
        }
    }
    const cmp = compararVersiones(meta.version, version)
    if (cmp === null) {
        return {
            codigo: 0,
            estado: 'sin-comparar',
            mensaje: `versión del respaldo ${meta.version}, instalada ${version || 'desconocida'}: no se puede comparar`,
        }
    }
    if (cmp > 0) {
        return {
            codigo: 10,
            estado: 'mas-nuevo',
            mensaje: `el respaldo es de la versión ${meta.version} y la instalada es ${version}: restaurar hacia atrás no está soportado. Instala ${meta.version} o una más nueva`,
        }
    }
    if (cmp < 0) {
        return {
            codigo: 0,
            estado: 'anterior',
            mensaje: `respaldo de ${meta.version}, instalada ${version}: hay que correr las migraciones`,
        }
    }
    return { codigo: 0, estado: 'igual', mensaje: `respaldo de la misma versión (${version})` }
}

function opciones(argv) {
    const o = {}
    for (let i = 0; i < argv.length; i++) {
        if (!argv[i].startsWith('--')) continue
        const k = argv[i].slice(2)
        const siguiente = argv[i + 1]
        if (siguiente === undefined || siguiente.startsWith('--')) o[k] = true
        else {
            o[k] = siguiente
            i++
        }
    }
    return o
}

function principal(argv) {
    const [orden, ...resto] = argv
    const o = opciones(resto)
    if (orden === 'escribir') {
        const meta = construirMeta({
            base: o.base,
            version: o.version,
            migracion: o.migracion,
            conteos: readFileSync(o.conteos, 'utf8'),
            clave: process.env.AAA_PPP_KEY,
            origen: typeof o.origen === 'string' ? o.origen : undefined,
            trabajo: typeof o.trabajo === 'string' ? o.trabajo : null,
        })
        writeFileSync(o.salida, `${JSON.stringify(meta, null, 2)}\n`)
        return 0
    }
    if (orden === 'comprobar') {
        let meta
        try {
            meta = JSON.parse(readFileSync(o.meta, 'utf8'))
        } catch (e) {
            process.stderr.write(`no se pudo leer ${o.meta}: ${e.message}\n`)
            return 12
        }
        const r = evaluarMeta(meta, {
            version: o.version,
            clave: process.env.AAA_PPP_KEY,
            exigirClave: !o['sin-clave'],
        })
        if (r.codigo === 0) process.stdout.write(`${r.estado}\n${r.mensaje}\n`)
        else process.stderr.write(`${r.mensaje}\n`)
        return r.codigo
    }
    if (orden === 'mostrar') {
        try {
            const m = JSON.parse(readFileSync(o.meta, 'utf8'))
            process.stdout.write(
                `v${m.version} · ${m.fecha} · migración ${m.ultima_migracion ?? '?'} · ${m.filas_total} filas\n`,
            )
        } catch {
            process.stdout.write('sin .meta (respaldo anterior a R2)\n')
        }
        return 0
    }
    process.stderr.write('uso: meta.mjs escribir|comprobar|mostrar (ver el encabezado del archivo)\n')
    return 2
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(principal(process.argv.slice(2)))
