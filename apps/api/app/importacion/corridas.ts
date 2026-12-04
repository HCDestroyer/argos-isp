import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rm, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Readable } from 'node:stream'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import env from '#start/env'
import { directorioComprobantes } from '#billing/comprobantes_archivos'
import { NoEncontrado, Problema } from '#shared/errores'
import { paginar, type Pagina } from '#shared/paginacion'
import { ARCHIVO_SALDOS_A_FAVOR } from '#importacion/origenes/wisphub'
import type { ReporteImportacion } from '#importacion/reporte'

/**
 * Importar desde el panel (`contratos/importar-otros.md` §7; tableros `Pend1203Importar*`, PM 3 dic
 * 2026): archivos subidos y corridas.
 *
 * **Almacenamiento compartido (CLAUDE.md §14).** El volcado SQL y el CSV de saldos a favor se guardan
 * en la misma carpeta compartida que los comprobantes y los sorteos (`COMPROBANTES_DIR`), subcarpeta
 * `importacion/<empresa>/`, montada en la API y en `importacion-worker`; nunca en la base. La fila de
 * `importacion.archivos` guarda la ruta relativa, el tamaño y el sha256.
 */

export const TIPOS_ARCHIVO = ['volcado', 'saldos_a_favor'] as const
export type TipoArchivo = (typeof TIPOS_ARCHIVO)[number]

export const ORIGENES_PANEL = ['mikrowisp', 'smartisp', 'wisphub'] as const
export type OrigenPanel = (typeof ORIGENES_PANEL)[number]

export const ESTADOS_CORRIDA = ['en_cola', 'corriendo', 'terminada', 'fallida'] as const
export type EstadoCorrida = (typeof ESTADOS_CORRIDA)[number]

/** Fases de una corrida, en orden (las del importador más la lectura del origen). */
export const FASES_CORRIDA = [
    'leyendo',
    'routers',
    'redes',
    'planes',
    'zonas',
    'clientes',
    'servicios',
    'facturas',
    'pagos',
    'saldos',
    'promesas',
    'cuadre',
] as const

/** Tamaño máximo del CSV de saldos a favor. */
export const TAMANO_MAXIMO_SALDOS = 5 * 1024 * 1024

/** Tamaño máximo de un volcado (`IMPORTACION_VOLCADO_MAX_MB`, 2048 por defecto). */
export function tamanoMaximoVolcado(): number {
    return (env.get('IMPORTACION_VOLCADO_MAX_MB') ?? 2048) * 1024 * 1024
}

export function tamanoMaximo(tipo: TipoArchivo): number {
    return tipo === 'volcado' ? tamanoMaximoVolcado() : TAMANO_MAXIMO_SALDOS
}

// ── Almacenamiento ────────────────────────────────────────────────────────────────────────────

/** Carpeta raíz de los archivos de importación (absoluta), dentro del almacenamiento compartido. */
export function directorioImportacion(): string {
    return join(directorioComprobantes(), 'importacion')
}

/** Ruta absoluta de un archivo guardado; rechaza rutas que salgan de la carpeta. */
export function rutaAbsoluta(ruta: string): string {
    const raiz = resolve(directorioImportacion())
    const destino = resolve(raiz, ruta)
    const rel = relative(raiz, destino)
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
        throw new NoEncontrado('El archivo de la importación no existe')
    }
    return destino
}

export interface ArchivoGuardado {
    ruta: string
    tamano: number
    sha256: string
}

/** 413 `archivo_muy_grande`. */
export class ArchivoMuyGrande extends Problema {
    constructor(maximo: number) {
        super(
            413,
            'archivo_muy_grande',
            'Archivo muy grande',
            `El archivo pasa del máximo de ${Math.round(maximo / 1024 / 1024)} MB`,
        )
    }
}

/**
 * Escribe un archivo subido en el almacenamiento compartido mientras llega (sin cargarlo en memoria),
 * con su sha256. Pasado `maximo` corta y borra lo escrito (413).
 */
export async function guardarEnAlmacenamiento(
    contenido: Readable,
    empresaId: number,
    tipo: TipoArchivo,
    maximo = tamanoMaximo(tipo),
): Promise<ArchivoGuardado> {
    const ahora = new Date()
    const ruta = `${empresaId}/${ahora.getUTCFullYear()}/${String(ahora.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${tipo === 'volcado' ? 'sql' : 'csv'}`
    const destino = rutaAbsoluta(ruta)
    await mkdir(dirname(destino), { recursive: true })
    const hash = createHash('sha256')
    let tamano = 0
    const contar = new Transform({
        transform(trozo: Buffer, _codificacion, listo) {
            tamano += trozo.length
            if (tamano > maximo) return listo(new ArchivoMuyGrande(maximo))
            hash.update(trozo)
            listo(null, trozo)
        },
    })
    try {
        await pipeline(contenido, contar, createWriteStream(destino))
    } catch (error) {
        await rm(destino, { force: true })
        throw error
    }
    return { ruta, tamano, sha256: hash.digest('hex') }
}

export async function borrarDelAlmacenamiento(ruta: string): Promise<void> {
    await rm(rutaAbsoluta(ruta), { force: true })
}

export async function leerDelAlmacenamiento(ruta: string): Promise<string> {
    return readFile(rutaAbsoluta(ruta), 'utf8')
}

/** ¿El archivo sigue en el almacenamiento? (un volumen mal montado en el worker se ve aquí) */
export async function existeEnAlmacenamiento(ruta: string): Promise<boolean> {
    try {
        const info = await stat(rutaAbsoluta(ruta))
        return info.isFile()
    } catch {
        return false
    }
}

// ── Archivos ──────────────────────────────────────────────────────────────────────────────────

export const TABLA_ARCHIVOS = 'importacion.archivos'
export const TABLA_CORRIDAS = 'importacion.corridas'

export interface FilaArchivo {
    id: number
    empresa_id: number
    tipo: TipoArchivo
    nombre: string
    ruta: string
    tamano: number | string
    sha256: string
    subido_por: number | null
    created_at: Date | string
}

export interface VistaArchivo {
    id: number
    tipo: TipoArchivo
    nombre: string
    tamano: number
    sha256: string
    subido_en: string
}

export function vistaArchivo(f: FilaArchivo): VistaArchivo {
    return {
        id: Number(f.id),
        tipo: f.tipo,
        nombre: f.nombre,
        tamano: Number(f.tamano),
        sha256: f.sha256,
        subido_en: new Date(f.created_at).toISOString(),
    }
}

export async function leerArchivo(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<FilaArchivo | null> {
    return ((await cliente.from(TABLA_ARCHIVOS).where('id', id).first()) ?? null) as FilaArchivo | null
}

// ── Corridas ──────────────────────────────────────────────────────────────────────────────────

export interface FilaCorrida {
    id: number
    empresa_id: number
    origen: OrigenPanel
    en_seco: boolean
    desde: string | Date | null
    inferir_redes: number | null
    aceptar_claves_nuevas: boolean
    volcado_id: number | null
    saldos_a_favor_id: number | null
    estado: EstadoCorrida
    fase: string | null
    fase_detalle: string | null
    fase_hechos: number | null
    fase_total: number | null
    avance_en: Date | string | null
    reporte: ReporteImportacion | null
    error_codigo: string | null
    error: string | null
    creada_por: number | null
    request_id: string | null
    iniciada_en: Date | string | null
    terminada_en: Date | string | null
    created_at: Date | string
    updated_at: Date | string
}

export async function leerCorrida(
    id: number,
    cliente: QueryClientContract = db.connection(),
): Promise<FilaCorrida | null> {
    return ((await cliente.from(TABLA_CORRIDAS).where('id', id).first()) ?? null) as FilaCorrida | null
}

/** Entero de una columna `bigint`/`integer` (Postgres los devuelve como texto) o null. */
export function aEntero(v: number | string | null | undefined): number | null {
    return v === null || v === undefined ? null : Number.parseInt(String(v), 10)
}

const iso = (v: Date | string | null) => (v === null ? null : new Date(v).toISOString())
const fecha = (v: Date | string | null) =>
    v === null ? null : typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10)

/** Grupo de clientes del origen con el mismo DPI o NIT (se unen a mano; respuesta 3 del PM). */
export interface GrupoDocumento {
    tipo: 'dpi' | 'nit'
    documento: string
    clientes_origen: string[]
}

/** Fila del CSV de saldos a favor con problema (no se usó o se usó con aviso). */
export interface ErrorCsv {
    linea: number
    cliente_origen: string | null
    mensaje: string
    /** true: la fila se usó con aviso; false: no se usó */
    aviso: boolean
}

/** Lo que el panel pinta del reporte (pestañas de `Pend1203ImportarRevisar` y el resultado). */
export interface ResultadoPanel {
    resumen: ReporteImportacion['resumen']
    saldos: ReporteImportacion['saldos']
    dinero: ReporteImportacion['dinero']
    claves_routers: ReporteImportacion['claves_routers']
    claves_nuevas: ReporteImportacion['diferencias']['claves_nuevas']
    claves_fijadas: number
    claves_por_fijar: ReporteImportacion['diferencias']['claves_por_fijar']
    /** servicios que quedarían (o quedaron) con clave PPPoE nueva por routers no `listo` */
    sin_clave: number
    mismo_documento: GrupoDocumento[]
    errores_csv: ErrorCsv[]
    errores: ReporteImportacion['errores']
}

/** Los grupos con el mismo DPI o NIT: los que agrupa el adaptador y los NIT repetidos del núcleo. */
export function gruposDocumento(r: ReporteImportacion): GrupoDocumento[] {
    const grupos: GrupoDocumento[] = [...(r.diferencias.documentos_compartidos ?? [])]
    const vistos = new Set(grupos.map((g) => [...g.clientes_origen].sort().join('|')))
    for (const x of r.diferencias.clientes_nit_duplicado ?? []) {
        const clave = [...x.clientes_origen].sort().join('|')
        if (vistos.has(clave)) continue
        vistos.add(clave)
        grupos.push({ tipo: 'nit', documento: x.nit, clientes_origen: x.clientes_origen })
    }
    return grupos
}

export function resultadoPanel(r: ReporteImportacion): ResultadoPanel {
    return {
        resumen: r.resumen,
        saldos: r.saldos,
        dinero: r.dinero,
        claves_routers: r.claves_routers,
        claves_nuevas: r.diferencias.claves_nuevas,
        claves_fijadas: r.diferencias.claves_fijadas.length,
        claves_por_fijar: r.diferencias.claves_por_fijar,
        sin_clave: r.claves_routers.reduce((n, x) => n + (x.estado === 'listo' ? 0 : x.sin_clave), 0),
        mismo_documento: gruposDocumento(r),
        errores_csv: r.formato
            .filter(
                (p) =>
                    p.archivo === ARCHIVO_SALDOS_A_FAVOR ||
                    p.archivo.startsWith(`${ARCHIVO_SALDOS_A_FAVOR}:`),
            )
            .map((p) => ({ linea: p.linea, cliente_origen: p.id, mensaje: p.mensaje, aviso: p.aviso })),
        errores: r.errores,
    }
}

export interface VistaCorrida {
    id: number
    empresa_id: number
    origen: OrigenPanel
    en_seco: boolean
    desde: string | null
    inferir_redes: number | null
    aceptar_claves_nuevas: boolean
    volcado: VistaArchivo | null
    saldos_a_favor: VistaArchivo | null
    estado: EstadoCorrida
    fase: string | null
    fase_detalle: string | null
    /** hechos de la fase en curso */
    fase_hechos: number | null
    /** cuántos trae la fase en curso; null = no se sabe (barra indeterminada) */
    fase_total: number | null
    avance_en: string | null
    error: { codigo: string; mensaje: string } | null
    creada_por: number | null
    creada_en: string
    iniciada_en: string | null
    terminada_en: string | null
    resultado: ResultadoPanel | null
    /** solo WispHub: si la empresa tiene la clave de API guardada (nunca la clave); null en otros orígenes */
    wisphub: { clave_guardada: boolean } | null
}

async function archivosDe(ids: number[]): Promise<Map<number, VistaArchivo>> {
    if (ids.length === 0) return new Map()
    const filas = (await db.from(TABLA_ARCHIVOS).whereIn('id', ids)) as FilaArchivo[]
    return new Map(filas.map((f) => [Number(f.id), vistaArchivo(f)]))
}

/** Empresas (de las dadas) con la clave de API de WispHub guardada. */
async function empresasConClaveWisphub(empresas: number[]): Promise<Set<number>> {
    if (empresas.length === 0) return new Set()
    const filas = (await db
        .from('importacion.conexiones_origen')
        .where('sistema', 'wisphub')
        .whereIn('empresa_id', empresas)
        .whereNotNull('api_key_cifrada')
        .select('empresa_id')) as Array<{ empresa_id: number }>
    return new Set(filas.map((f) => Number(f.empresa_id)))
}

export function vistaCorrida(
    f: FilaCorrida,
    archivos: Map<number, VistaArchivo>,
    conClaveWisphub: Set<number> = new Set(),
): VistaCorrida {
    return {
        id: Number(f.id),
        empresa_id: Number(f.empresa_id),
        origen: f.origen,
        en_seco: f.en_seco,
        desde: fecha(f.desde),
        inferir_redes: f.inferir_redes === null ? null : Number(f.inferir_redes),
        aceptar_claves_nuevas: f.aceptar_claves_nuevas,
        volcado: f.volcado_id === null ? null : (archivos.get(aEntero(f.volcado_id)!) ?? null),
        saldos_a_favor:
            f.saldos_a_favor_id === null ? null : (archivos.get(aEntero(f.saldos_a_favor_id)!) ?? null),
        estado: f.estado,
        fase: f.fase,
        fase_detalle: f.fase_detalle,
        fase_hechos: aEntero(f.fase_hechos),
        fase_total: aEntero(f.fase_total),
        avance_en: iso(f.avance_en),
        error:
            f.estado === 'fallida'
                ? { codigo: f.error_codigo ?? 'error', mensaje: f.error ?? 'La corrida falló' }
                : null,
        creada_por: f.creada_por === null ? null : Number(f.creada_por),
        creada_en: new Date(f.created_at).toISOString(),
        iniciada_en: iso(f.iniciada_en),
        terminada_en: iso(f.terminada_en),
        resultado: f.reporte ? resultadoPanel(f.reporte) : null,
        wisphub:
            f.origen === 'wisphub' ? { clave_guardada: conClaveWisphub.has(Number(f.empresa_id)) } : null,
    }
}

/** Una corrida de la empresa activa, con el reporte completo. 404 si es de otra empresa. */
export async function verCorrida(
    id: number,
    empresaId: number,
): Promise<VistaCorrida & { reporte: ReporteImportacion | null }> {
    const f = await leerCorrida(id)
    if (!f || Number(f.empresa_id) !== empresaId) throw new NoEncontrado(`La corrida ${id} no existe`)
    const archivos = await archivosDe(
        [f.volcado_id, f.saldos_a_favor_id].filter((x): x is number => x !== null).map(Number),
    )
    const claves = await empresasConClaveWisphub(f.origen === 'wisphub' ? [Number(f.empresa_id)] : [])
    return { ...vistaCorrida(f, archivos, claves), reporte: f.reporte }
}

/** Corridas de la empresa activa, la más nueva primero (sin el reporte completo). */
export async function listarCorridas(
    empresaId: number,
    opciones: { cursor?: string | null; limit?: number | null; estado?: EstadoCorrida | null },
): Promise<Pagina<VistaCorrida>> {
    const q = db.from(TABLA_CORRIDAS).where('empresa_id', empresaId)
    if (opciones.estado) q.where('estado', opciones.estado)
    const pagina = await paginar<FilaCorrida>(q as never, opciones)
    const ids = pagina.data
        .flatMap((f) => [f.volcado_id, f.saldos_a_favor_id])
        .filter((x): x is number => x !== null)
        .map(Number)
    const archivos = await archivosDe(ids)
    const claves = await empresasConClaveWisphub(
        pagina.data.some((f) => f.origen === 'wisphub') ? [empresaId] : [],
    )
    return { data: pagina.data.map((f) => vistaCorrida(f, archivos, claves)), nextCursor: pagina.nextCursor }
}

/**
 * Avance de una corrida (telemetría para la isla del panel, no una acción de nadie; CLAUDE.md §9):
 * escribe `fase`, `fase_detalle`, `fase_hechos` y `fase_total` como mucho una vez por `cadaMs` o al cambiar de
 * fase, fuera de la transacción de la importación (que no se ve hasta terminar).
 */
export class AvanceCorrida {
    #ultimo = 0
    #fase: string | null = null
    #pendiente: {
        fase: string
        detalle: string | null
        hechos: number | null
        cuantos: number | null
    } | null = null
    #cadena: Promise<void> = Promise.resolve()

    constructor(
        readonly id: number,
        readonly cadaMs = 1000,
    ) {}

    avanzar(fase: string, hechos: number | null, cuantos: number | null, detalle: string | null = null) {
        this.#pendiente = { fase, detalle, hechos, cuantos }
        observadorAvance?.({ id: this.id, fase, hechos, cuantos, detalle })
        const ahora = Date.now()
        if (fase === this.#fase && ahora - this.#ultimo < this.cadaMs) return
        this.#fase = fase
        this.#ultimo = ahora
        this.#escribir()
    }

    #escribir() {
        const p = this.#pendiente
        if (!p) return
        this.#pendiente = null
        this.#cadena = this.#cadena
            .then(async () => {
                await db.from(TABLA_CORRIDAS).where('id', this.id).where('estado', 'corriendo').update({
                    fase: p.fase,
                    fase_detalle: p.detalle,
                    fase_hechos: p.hechos,
                    fase_total: p.cuantos,
                    avance_en: new Date(),
                })
            })
            .catch(() => {})
    }

    /** Escribe lo último y espera a que todo quede escrito. */
    async fin(): Promise<void> {
        this.#escribir()
        await this.#cadena
    }
}

let observadorAvance:
    | ((a: {
          id: number
          fase: string
          hechos: number | null
          cuantos: number | null
          detalle: string | null
      }) => void)
    | null = null

/** Pruebas: ver cada avance sin esperar a la escritura en la base. */
export function observarAvance(fn: typeof observadorAvance) {
    observadorAvance = fn
}
