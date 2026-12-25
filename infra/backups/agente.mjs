#!/usr/bin/env node
// Agente HTTP del servicio `backup` (fase E de `contratos/respaldos-y-migracion.md`). La API no tiene
// pg_dump ni ve la carpeta de respaldos (puede correr en otra máquina, regla 14): le pide el trabajo a
// este agente por URL con un token, y el agente es lo único que toca BACKUP_DIR.
//
//   GET    /vivo                               200 sin token (healthcheck del contenedor)
//   GET    /salud                              versión, cifrado (hay destinatarios age), remoto, retención,
//                                              hora del diario (HH:MM UTC), en curso
//   GET    /respaldos                          respaldos completos en BACKUP_DIR (lo mismo que respaldar.sh)
//   GET    /trabajos                           estado de los últimos trabajos (BACKUP_DIR/.trabajos)
//   POST   /trabajos {"id":"m-<n>"}            arranca un respaldo manual: 202, 200 si ese id ya existe
//                                              (idempotente) o 409 `ocupado` si hay otro en curso
//   GET    /respaldos/<clave>/archivo?parte=dump|comprobantes
//                                              el archivo en flujo, con Range (206) y X-Sha256. Solo .age:
//                                              409 `sin_cifrar` si el respaldo no está cifrado
//   DELETE /respaldos/<clave>                  borra un respaldo MANUAL (local y remoto); 409 `automatico`
//
// Todo menos /vivo exige `Authorization: Bearer <BACKUP_AGENTE_TOKEN>` (mínimo 32 caracteres). Escucha en
// la red interna del compose; no se publica ningún puerto. Un solo agente por carpeta de respaldos: el
// bloqueo de respaldar.sh (flock) decide quién respalda, así que tampoco pisa al respaldo diario.
//
// Variables: BACKUP_AGENTE_TOKEN, BACKUP_AGENTE_PUERTO (8790), BACKUP_DIR, BACKUP_BASE,
// BACKUP_AGE_RECIPIENTS, BACKUP_RCLONE_DESTINO, BACKUP_RETENCION_DIAS, BACKUP_HORA y ARGOSISP_VERSION (las del servicio).
import { createServer } from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, timingSafeEqual } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
export const RE_TRABAJO_MANUAL = /^m-[a-z0-9-]{1,62}$/
const RE_TRABAJO = /^[a-z0-9-]{1,64}$/
const TOKEN_MINIMO = 32
const TRABAJOS_GUARDADOS = 200

/**
 * Hora UTC del respaldo diario: la misma que usa `programar.sh` (BACKUP_HORA, por defecto 03:13). Si no es
 * HH:MM válido, `programar.sh` no arranca el diario y aquí es null.
 */
export function horaDiaria(valor) {
    const hora = (valor || '03:13').trim()
    return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(hora) ? hora : null
}

export function configuracion(env = process.env) {
    return {
        dir: env.BACKUP_DIR || '/backups',
        base: env.BACKUP_BASE || 'argosisp',
        token: env.BACKUP_AGENTE_TOKEN || '',
        puerto: Number(env.BACKUP_AGENTE_PUERTO || 8790),
        host: env.BACKUP_AGENTE_HOST || '0.0.0.0',
        respaldar: env.BACKUP_AGENTE_RESPALDAR || join(AQUI, 'respaldar.sh'),
        cifrado: Boolean((env.BACKUP_AGE_RECIPIENTS || '').trim()),
        remoto: (env.BACKUP_RCLONE_DESTINO || '').trim(),
        retencionDias: Number(env.BACKUP_RETENCION_DIAS || 14),
        hora: horaDiaria(env.BACKUP_HORA),
        version: env.ARGOSISP_VERSION || 'desarrollo',
        rclone: env.BACKUP_AGENTE_RCLONE || 'rclone',
        flock: env.BACKUP_AGENTE_FLOCK || 'flock',
    }
}

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const reClave = (base) => new RegExp(`^${escapar(base)}-(\\d{8}T\\d{6}Z)(-manual)?$`)
const reDump = (base) => new RegExp(`^(${escapar(base)}-\\d{8}T\\d{6}Z(?:-manual)?)\\.dump(\\.age)?$`)

function fechaDeMarca(m) {
    return `${m.slice(0, 4)}-${m.slice(4, 6)}-${m.slice(6, 8)}T${m.slice(9, 11)}:${m.slice(11, 13)}:${m.slice(13, 15)}Z`
}

async function leerSha(ruta) {
    try {
        return (await readFile(ruta, 'utf8')).trim().split(/\s+/)[0] || null
    } catch {
        return null
    }
}

async function tamano(ruta) {
    try {
        return (await stat(ruta)).size
    } catch {
        return null
    }
}

async function leerJson(ruta) {
    try {
        return JSON.parse(await readFile(ruta, 'utf8'))
    } catch {
        return null
    }
}

/**
 * Dónde está un respaldo. Con destino remoto y sin la marca `.dump.remoto`, queda `solo_local`: si no
 * está cifrado nunca se sube (`sin_cifrar`, INF-7 de la auditoría 2026-12); si lo está, la copia falló
 * y respaldar.sh la reintenta en la siguiente corrida (`copia_pendiente`).
 */
export function ubicacion(cfg, hay, clave, cifrado) {
    if (!cfg.remoto) return { ubicacion: 'local', motivo: null }
    if (hay.has(`${clave}.dump.remoto`)) return { ubicacion: 'local_y_remoto', motivo: null }
    return { ubicacion: 'solo_local', motivo: cifrado ? 'copia_pendiente' : 'sin_cifrar' }
}

/** Respaldos completos de la carpeta, del más nuevo al más viejo (los `.parcial` no cuentan). */
export async function listarRespaldos(cfg) {
    const nombres = await readdir(cfg.dir).catch(() => [])
    const hay = new Set(nombres)
    const re = reDump(cfg.base)
    const salida = []
    for (const nombre of nombres) {
        const m = re.exec(nombre)
        if (!m) continue
        const clave = m[1]
        const cifrado = Boolean(m[2])
        if (!cifrado && hay.has(`${nombre}.age`)) continue
        const marca = reClave(cfg.base).exec(clave)[1]
        const meta = await leerJson(join(cfg.dir, `${clave}.dump.meta`))
        const tar = [`${clave}.comprobantes.tar.gz.age`, `${clave}.comprobantes.tar.gz`].find((x) =>
            hay.has(x),
        )
        let comprobantes = null
        if (tar) {
            const conteo = Number.parseInt(
                await readFile(join(cfg.dir, `${clave}.comprobantes.conteo`), 'utf8').catch(() => ''),
                10,
            )
            comprobantes = {
                archivo: tar,
                tamano_bytes: await tamano(join(cfg.dir, tar)),
                cifrado: tar.endsWith('.age'),
                sha256: await leerSha(join(cfg.dir, `${tar}.sha256`)),
                archivos: Number.isFinite(conteo) ? conteo : null,
            }
        }
        const donde = ubicacion(cfg, hay, clave, cifrado)
        salida.push({
            clave,
            origen: clave.endsWith('-manual') ? 'manual' : 'programado',
            fecha: fechaDeMarca(marca),
            archivo: nombre,
            tamano_bytes: await tamano(join(cfg.dir, nombre)),
            cifrado,
            sha256: await leerSha(join(cfg.dir, `${nombre}.sha256`)),
            // respaldar.sh escribe los conteos (y el .meta) solo después de que pg_restore --list leyó el dump
            verificado: hay.has(`${clave}.dump.conteos`) || meta?.verificado === true,
            ubicacion: donde.ubicacion,
            // solo_local: `sin_cifrar` (no se sube en claro, INF-7) o `copia_pendiente` (falló, se reintenta)
            ubicacion_motivo: donde.motivo,
            version: typeof meta?.version === 'string' ? meta.version : null,
            ultima_migracion: typeof meta?.ultima_migracion === 'string' ? meta.ultima_migracion : null,
            filas_total: Number.isFinite(meta?.filas_total) ? meta.filas_total : null,
            trabajo: typeof meta?.trabajo === 'string' ? meta.trabajo : null,
            comprobantes,
        })
    }
    return salida.sort((a, b) =>
        a.fecha === b.fecha ? b.clave.localeCompare(a.clave) : a.fecha < b.fecha ? 1 : -1,
    )
}

const dirTrabajos = (cfg) => join(cfg.dir, '.trabajos')

/** Últimos trabajos (manuales `m-*` y programados `p-*`), del más nuevo al más viejo. */
export async function leerTrabajos(cfg, limite = TRABAJOS_GUARDADOS) {
    const nombres = await readdir(dirTrabajos(cfg)).catch(() => [])
    const trabajos = []
    for (const nombre of nombres) {
        if (nombre.startsWith('.') || !nombre.endsWith('.json')) continue
        const t = await leerJson(join(dirTrabajos(cfg), nombre))
        if (t && typeof t.id === 'string' && RE_TRABAJO.test(t.id)) trabajos.push(t)
    }
    trabajos.sort((a, b) => String(b.inicio ?? '').localeCompare(String(a.inicio ?? '')))
    return trabajos.slice(0, limite)
}

async function escribirTrabajo(cfg, trabajo) {
    await mkdir(dirTrabajos(cfg), { recursive: true })
    const tmp = join(dirTrabajos(cfg), `.${trabajo.id}.json.tmp`)
    await writeFile(tmp, `${JSON.stringify(trabajo)}\n`)
    await rename(tmp, join(dirTrabajos(cfg), `${trabajo.id}.json`))
}

async function podarTrabajos(cfg) {
    const todos = await leerTrabajos(cfg, Number.MAX_SAFE_INTEGER)
    for (const t of todos.slice(TRABAJOS_GUARDADOS)) {
        await rm(join(dirTrabajos(cfg), `${t.id}.json`), { force: true })
    }
}

/** ¿Hay un respaldo corriendo en esta carpeta? (el flock de respaldar.sh) */
export function bloqueoOcupado(cfg) {
    const r = spawnSync(cfg.flock, ['-n', join(cfg.dir, '.respaldo.bloqueo'), 'true'], { stdio: 'ignore' })
    if (r.error) return false
    return r.status !== 0
}

/**
 * Al arrancar: un trabajo que quedó `en_curso` sin nadie que tenga el bloqueo murió con el contenedor
 * (o con el agente). Se marca fallido para que la API lo vea y no espere para siempre.
 */
export async function recuperarTrabajos(cfg) {
    if (bloqueoOcupado(cfg)) return 0
    let n = 0
    for (const t of await leerTrabajos(cfg)) {
        if (t.estado !== 'en_curso') continue
        await escribirTrabajo(cfg, {
            ...t,
            estado: 'fallido',
            fin: new Date().toISOString(),
            causa: 'Interrumpido: el servicio de respaldos se reinició durante el respaldo',
        })
        n++
    }
    return n
}

function tokenValido(cfg, cabecera) {
    const m = /^Bearer (.+)$/.exec(cabecera ?? '')
    if (!m || !cfg.token) return false
    const a = createHash('sha256').update(m[1]).digest()
    const b = createHash('sha256').update(cfg.token).digest()
    return timingSafeEqual(a, b)
}

function json(res, status, cuerpo) {
    const texto = JSON.stringify(cuerpo)
    res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': Buffer.byteLength(texto),
    })
    res.end(texto)
}

async function leerCuerpo(req, maximo = 4096) {
    let texto = ''
    for await (const parte of req) {
        texto += parte
        if (texto.length > maximo) throw Object.assign(new Error('cuerpo demasiado grande'), { status: 413 })
    }
    try {
        return texto ? JSON.parse(texto) : {}
    } catch {
        throw Object.assign(new Error('JSON inválido'), { status: 400 })
    }
}

function ejecutar(comando, args) {
    return new Promise((resolve) => {
        const hijo = spawn(comando, args, { stdio: ['ignore', 'inherit', 'inherit'] })
        hijo.on('error', () => resolve(1))
        hijo.on('exit', (codigo) => resolve(codigo ?? 1))
    })
}

export function crearServidor(cfg) {
    /** trabajo manual que lanzó este proceso */
    let actual = null

    function lanzar(id) {
        const resultado = join(dirTrabajos(cfg), `.${id}.resultado`)
        const inicio = new Date().toISOString()
        const hijo = spawn(cfg.respaldar, [], {
            env: {
                ...process.env,
                BACKUP_DIR: cfg.dir,
                BACKUP_BASE: cfg.base,
                BACKUP_ORIGEN: 'manual',
                BACKUP_TRABAJO: id,
                BACKUP_BLOQUEO: 'no_esperar',
                BACKUP_RESULTADO: resultado,
            },
            stdio: ['ignore', 'inherit', 'inherit'],
        })
        actual = { id, hijo }
        const terminar = async (codigo, error) => {
            actual = null
            // respaldar.sh deja el estado final; si murió antes de escribirlo, lo pone el agente
            const t = await leerJson(join(dirTrabajos(cfg), `${id}.json`))
            if (!t || t.estado === 'en_curso') {
                const clave = (await readFile(resultado, 'utf8').catch(() => '')).trim() || null
                await escribirTrabajo(cfg, {
                    id,
                    origen: 'manual',
                    estado: codigo === 0 && clave ? 'listo' : 'fallido',
                    inicio: t?.inicio ?? inicio,
                    fin: new Date().toISOString(),
                    clave: codigo === 0 ? clave : null,
                    causa:
                        codigo === 0 && clave
                            ? null
                            : error
                              ? `No se pudo ejecutar respaldar.sh: ${error.code ?? 'error'}`
                              : `respaldar.sh terminó con código ${codigo ?? 'desconocido'}`,
                    aviso: null,
                }).catch(() => {})
            }
            await rm(resultado, { force: true })
            await podarTrabajos(cfg).catch(() => {})
        }
        hijo.on('error', (e) => void terminar(null, e))
        hijo.on('exit', (codigo) => void terminar(codigo, null))
    }

    async function atender(req, res) {
        const url = new URL(req.url ?? '/', 'http://agente')
        const ruta = url.pathname.split('/').filter(Boolean)

        if (req.method === 'GET' && url.pathname === '/vivo') {
            res.writeHead(200, { 'content-type': 'text/plain' })
            return res.end('ok')
        }
        if (!tokenValido(cfg, req.headers.authorization)) {
            return json(res, 401, { codigo: 'no_autorizado', detalle: 'Token del agente inválido' })
        }

        if (req.method === 'GET' && url.pathname === '/salud') {
            return json(res, 200, {
                version: cfg.version,
                cifrado: cfg.cifrado,
                remoto: Boolean(cfg.remoto),
                // hay destino remoto y no hay clave age: no se sube nada (INF-7)
                remoto_sin_cifrar: Boolean(cfg.remoto) && !cfg.cifrado,
                retencion_dias: cfg.retencionDias,
                hora_diaria_utc: cfg.hora,
                en_curso: actual ? actual.id : bloqueoOcupado(cfg) ? 'otro' : null,
            })
        }
        if (req.method === 'GET' && url.pathname === '/respaldos') {
            return json(res, 200, { data: await listarRespaldos(cfg) })
        }
        if (req.method === 'GET' && url.pathname === '/trabajos') {
            return json(res, 200, { data: await leerTrabajos(cfg) })
        }
        if (req.method === 'POST' && url.pathname === '/trabajos') {
            const cuerpo = await leerCuerpo(req)
            const id = typeof cuerpo.id === 'string' ? cuerpo.id : ''
            if (!RE_TRABAJO_MANUAL.test(id)) {
                return json(res, 422, {
                    codigo: 'id_invalido',
                    detalle: 'id debe ser m-<minúsculas, dígitos o ->',
                })
            }
            const existente = await leerJson(join(dirTrabajos(cfg), `${id}.json`))
            if (existente) return json(res, 200, { trabajo: existente })
            if (actual || bloqueoOcupado(cfg)) {
                return json(res, 409, {
                    codigo: 'ocupado',
                    detalle: 'Ya hay un respaldo en curso',
                    en_curso: actual?.id ?? null,
                })
            }
            const trabajo = {
                id,
                origen: 'manual',
                estado: 'en_curso',
                inicio: new Date().toISOString(),
                fin: null,
                clave: null,
                causa: null,
                aviso: null,
            }
            await escribirTrabajo(cfg, trabajo)
            lanzar(id)
            return json(res, 202, { trabajo })
        }

        if (ruta[0] === 'respaldos' && ruta.length >= 2) {
            const clave = decodeURIComponent(ruta[1])
            if (!reClave(cfg.base).test(clave))
                return json(res, 404, { codigo: 'no_existe', detalle: 'No existe' })

            if (
                (req.method === 'GET' || req.method === 'HEAD') &&
                ruta.length === 3 &&
                ruta[2] === 'archivo'
            ) {
                const parte = url.searchParams.get('parte') ?? 'dump'
                if (parte !== 'dump' && parte !== 'comprobantes') {
                    return json(res, 422, { codigo: 'parte_invalida', detalle: 'parte: dump o comprobantes' })
                }
                const r = (await listarRespaldos(cfg)).find((x) => x.clave === clave)
                const archivo = parte === 'dump' ? r?.archivo : r?.comprobantes?.archivo
                if (!r || !archivo) return json(res, 404, { codigo: 'no_existe', detalle: 'No existe' })
                if (!archivo.endsWith('.age')) {
                    return json(res, 409, {
                        codigo: 'sin_cifrar',
                        detalle: 'El respaldo no está cifrado con age',
                    })
                }
                return enviarArchivo(req, res, join(cfg.dir, archivo), {
                    archivo,
                    sha256: parte === 'dump' ? r.sha256 : r.comprobantes.sha256,
                })
            }

            if (req.method === 'DELETE' && ruta.length === 2) {
                if (!clave.endsWith('-manual')) {
                    return json(res, 409, {
                        codigo: 'automatico',
                        detalle: 'Los respaldos automáticos los borra la retención, no se borran a mano',
                    })
                }
                const nombres = (await readdir(cfg.dir).catch(() => [])).filter((n) =>
                    n.startsWith(`${clave}.`),
                )
                if (nombres.length === 0) return json(res, 404, { codigo: 'no_existe', detalle: 'No existe' })
                for (const n of nombres) await rm(join(cfg.dir, n), { force: true })
                let remoto = 'sin_remoto'
                if (cfg.remoto) {
                    const codigo = await ejecutar(cfg.rclone, [
                        'delete',
                        cfg.remoto,
                        '--include',
                        `${clave}.*`,
                    ])
                    remoto = codigo === 0 ? 'borrado' : 'fallo'
                }
                return json(res, 200, { borrados: nombres.sort(), remoto })
            }
        }
        return json(res, 404, { codigo: 'no_existe', detalle: 'Ruta desconocida' })
    }

    return createServer((req, res) => {
        atender(req, res).catch((e) => {
            if (res.headersSent) return res.destroy()
            json(res, e.status ?? 500, { codigo: 'error', detalle: e.message })
        })
    })
}

async function enviarArchivo(req, res, ruta, { archivo, sha256 }) {
    const total = (await stat(ruta)).size
    const cabeceras = {
        'content-type': 'application/octet-stream',
        'accept-ranges': 'bytes',
        'x-archivo': archivo,
        'x-sha256': sha256 ?? '',
        'cache-control': 'no-store',
    }
    let inicio = 0
    let fin = total - 1
    let status = 200
    const rango = req.headers.range
    if (rango) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(rango.trim())
        if (m && (m[1] || m[2])) {
            if (m[1]) {
                inicio = Number(m[1])
                fin = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1
            } else {
                inicio = Math.max(total - Number(m[2]), 0)
            }
        }
        if (!m || (!m[1] && !m[2]) || inicio > fin || inicio >= total) {
            res.writeHead(416, { 'content-range': `bytes */${total}` })
            return res.end()
        }
        status = 206
        cabeceras['content-range'] = `bytes ${inicio}-${fin}/${total}`
    }
    cabeceras['content-length'] = total === 0 ? 0 : fin - inicio + 1
    res.writeHead(status, cabeceras)
    if (req.method === 'HEAD' || total === 0) return res.end()
    await pipeline(createReadStream(ruta, { start: inicio, end: fin }), res)
}

async function principal() {
    const cfg = configuracion()
    if (cfg.token.length < TOKEN_MINIMO) {
        process.stderr.write(`agente: BACKUP_AGENTE_TOKEN debe tener al menos ${TOKEN_MINIMO} caracteres\n`)
        process.exit(2)
    }
    await mkdir(cfg.dir, { recursive: true })
    const recuperados = await recuperarTrabajos(cfg)
    if (recuperados > 0)
        process.stderr.write(`agente: ${recuperados} trabajo(s) interrumpido(s) marcados fallidos\n`)
    const servidor = crearServidor(cfg)
    servidor.listen(cfg.puerto, cfg.host, () => {
        process.stdout.write(`agente: escuchando en ${cfg.host}:${cfg.puerto} (respaldos en ${cfg.dir})\n`)
    })
    const parar = () => servidor.close(() => process.exit(0))
    process.once('SIGTERM', parar)
    process.once('SIGINT', parar)
}

if (import.meta.url === `file://${process.argv[1]}`) await principal()
